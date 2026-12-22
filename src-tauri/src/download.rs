use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use sha1::Digest as Sha1Digest;

/// Upper bound for waiting on response *headers*. The body has no total limit —
/// large modpack/JAR downloads legitimately take minutes — only an idle one.
const RESPONSE_HEADER_TIMEOUT: Duration = Duration::from_secs(15);

/// How long the body may go without a single byte before the attempt fails.
const BODY_IDLE_TIMEOUT: Duration = Duration::from_secs(30);

/// A failed attempt that still added this much to the partial file doesn't use
/// up a retry, so a big file gets through a connection that keeps dropping.
const PROGRESS_KEEPS_RETRY: u64 = 1024 * 1024;

/// How often progress is reported while bytes are arriving.
const PROGRESS_TICK: Duration = Duration::from_secs(1);

/// Files at least this big, or this slow, get their own speed line in the log.
const LOG_FILE_BYTES: u64 = 5 * 1024 * 1024;
const LOG_FILE_TIME: Duration = Duration::from_secs(10);

/// Turns a growing byte count into a smoothed speed and a progress text.
struct SpeedMeter {
    last: u64,
    at: Instant,
    bytes_per_sec: f64,
}

impl SpeedMeter {
    fn new() -> Self {
        Self { last: 0, at: Instant::now(), bytes_per_sec: 0.0 }
    }

    fn update(&mut self, bytes: u64, now: Instant) {
        let secs = now.duration_since(self.at).as_secs_f64();
        if secs <= 0.0 {
            return;
        }
        let current = bytes.saturating_sub(self.last) as f64 / secs;
        self.bytes_per_sec = if self.last == 0 { current } else { self.bytes_per_sec * 0.6 + current * 0.4 };
        self.last = bytes;
        self.at = now;
    }

    /// "12.3 / 53.1 MB · 0.52 MB/s"; without a known total, "12.3 MB · 0.52 MB/s".
    fn text(&self, total: Option<u64>) -> String {
        let mb = |b: u64| b as f64 / 1e6;
        let size = match total {
            Some(t) if t > 0 => format!("{:.1} / {:.1} MB", mb(self.last.min(t)), mb(t)),
            _ => format!("{:.1} MB", mb(self.last)),
        };
        format!("{size} · {:.2} MB/s", self.bytes_per_sec / 1e6)
    }
}

/// Resolves once `flag` is set; never without a flag.
async fn cancelled(flag: Option<&AtomicBool>) {
    let Some(flag) = flag else {
        return std::future::pending().await;
    };
    while !flag.load(Ordering::SeqCst) {
        tokio::time::sleep(Duration::from_millis(150)).await;
    }
}

async fn next_chunk<S, B, E>(stream: &mut S, idle: Duration) -> Result<Option<B>, String>
where
    S: futures_util::Stream<Item = Result<B, E>> + Unpin,
    E: std::fmt::Display,
{
    use futures_util::StreamExt;
    tokio::time::timeout(idle, stream.next())
        .await
        .map_err(|_| format!("HTTP_STATUS:0 No data for {} s", idle.as_secs()))?
        .transpose()
        .map_err(|e| format!("HTTP_STATUS:0 Read error: {e}"))
}

/// Ends the stream with an error once it carried more than `max` bytes.
fn limited<S, B, E>(stream: S, max: Option<u64>) -> impl futures_util::Stream<Item = Result<B, String>>
where
    S: futures_util::Stream<Item = Result<B, E>>,
    B: AsRef<[u8]>,
    E: std::fmt::Display,
{
    use futures_util::StreamExt;
    let mut seen = 0;
    stream.map(move |chunk| {
        let chunk = chunk.map_err(|e| e.to_string())?;
        seen += chunk.as_ref().len() as u64;
        match max {
            Some(max) if seen > max => Err(format!("larger than the expected {max} bytes")),
            _ => Ok(chunk),
        }
    })
}

/// Configuration for batch downloads.
#[derive(Debug, Clone)]
pub struct DownloadConfig {
    /// Max concurrent downloads (default: 8).
    pub concurrency: usize,
    /// Max retries per file (default: 3).
    pub max_retries: u32,
}

impl Default for DownloadConfig {
    fn default() -> Self {
        Self {
            concurrency: 8,
            max_retries: 3,
        }
    }
}

/// A single file to download.
#[derive(Debug, Clone)]
pub struct DownloadItem {
    pub url: String,
    pub dest: PathBuf,
    pub expected_sha1: Option<String>,
    pub hashes: std::collections::HashMap<String, String>,
    pub label: String,
    /// Give up once the server has sent more than this.
    pub max_size: Option<u64>,
}

impl DownloadItem {
    pub fn new(url: String, dest: PathBuf) -> Self {
        let label = dest
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| url.clone());
        Self {
            url,
            dest,
            expected_sha1: None,
            hashes: std::collections::HashMap::new(),
            label,
            max_size: None,
        }
    }

    pub fn with_sha1(mut self, sha1: String) -> Self {
        self.expected_sha1 = Some(sha1);
        self
    }

    pub fn with_label(mut self, label: String) -> Self {
        self.label = label;
        self
    }
}

/// Outcome of a single file download attempt.
#[derive(Debug)]
pub enum DownloadOutcome {
    Succeeded(u64),
    FailedPermanent(String),
    FailedRetryable(String),
}

/// Result of a batch download.
#[derive(Debug, Default)]
pub struct BatchResult {
    pub succeeded: u32,
    pub failed: Vec<(String, String)>,
    pub missing_on_server: Vec<(String, String)>,
    pub bytes_downloaded: u64,
}

/// Download a batch of files concurrently.
///
/// `on_progress` gets (completed_count, total_count, detail) after each file and
/// about once a second while bytes arrive. `detail` is "12.3 MB · 0.52 MB/s".
/// Nothing is reported while no data arrives, so stall watchdogs still work.
/// Returns a `BatchResult` with per-file outcomes.
pub async fn download_batch(
    items: Vec<DownloadItem>,
    config: &DownloadConfig,
    cancel_flag: Option<Arc<AtomicBool>>,
    on_progress: impl Fn(u32, u32, &str),
) -> BatchResult {
    if items.is_empty() {
        return BatchResult::default();
    }

    let total = items.len() as u32;
    let client = crate::http_client::HTTP_CLIENT.clone();

    let sem = Arc::new(tokio::sync::Semaphore::new(config.concurrency));
    let mut handles = Vec::with_capacity(items.len());
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    let received = Arc::new(AtomicU64::new(0));
    let started = Instant::now();

    for item in &items {
        let client = client.clone();
        let sem = sem.clone();
        let tx = tx.clone();
        let item = item.clone();
        let max_retries = config.max_retries;
        let received = received.clone();
        let cancel_flag = cancel_flag.clone();

        handles.push(tokio::spawn(async move {
            let _permit = sem.acquire().await.map_err(|_| "Semaphore closed".to_string())?;

            if cancel_flag.as_ref().is_some_and(|f| f.load(Ordering::SeqCst)) {
                let _ = tx.send((item.label, Err("Cancelled".to_string())));
                return Err("Cancelled".to_string());
            }

            match download_file_with_retry(&client, &item, max_retries, cancel_flag.as_deref(), &received).await {
                Ok(size) => {
                    let _ = tx.send((item.label, Ok(size)));
                    Ok(size)
                }
                Err(e) => {
                    let _ = tx.send((item.label, Err(e.clone())));
                    Err("Failed".to_string())
                }
            }
        }));
    }

    drop(tx);

    let mut succeeded: u32 = 0;
    let mut bytes_total: u64 = 0;
    let mut missing: Vec<(String, String)> = Vec::new();
    let mut failed: Vec<(String, String)> = Vec::new();
    let mut completed: u32 = 0;

    let mut meter = SpeedMeter::new();
    let mut tick = tokio::time::interval(PROGRESS_TICK);
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    tick.tick().await; // the first one is immediate

    loop {
        let message = tokio::select! {
            message = rx.recv() => message,
            _ = tick.tick() => {
                let bytes = received.load(Ordering::Relaxed);
                let moved = bytes != meter.last;
                meter.update(bytes, Instant::now());
                if moved {
                    on_progress(completed, total, &meter.text(None));
                }
                continue;
            }
        };
        let Some((_label, result)) = message else { break };
        completed += 1;
        match result {
            Ok(size) => {
                succeeded += 1;
                bytes_total += size;
            }
            Err(e) => {
                if is_missing_on_server(&e) {
                    missing.push((_label, e));
                } else {
                    failed.push((_label, e));
                }
            }
        }
        let detail = if meter.last > 0 { meter.text(None) } else { String::new() };
        on_progress(completed, total, &detail);
    }

    for handle in handles {
        if let Err(e) = handle.await {
            log::error!("[download] task panicked: {e}");
        }
    }

    let secs = started.elapsed().as_secs_f64();
    log::info!(
        "[download] batch done: {succeeded}/{total} files, {:.1} MB in {secs:.1}s ({:.2} MB/s, {} at a time)",
        bytes_total as f64 / 1e6,
        bytes_total as f64 / 1e6 / secs.max(0.001),
        config.concurrency
    );

    BatchResult {
        succeeded,
        failed,
        missing_on_server: missing,
        bytes_downloaded: bytes_total,
    }
}

/// Download a single file with retry, hash verification, and atomic write.
pub async fn download_file(
    client: &reqwest::Client,
    url: &str,
    dest: &PathBuf,
    expected_sha1: Option<&str>,
) -> Result<u64, String> {
    let mut item = DownloadItem::new(url.to_string(), dest.clone());
    if let Some(s) = expected_sha1 {
        item.expected_sha1 = Some(s.to_string());
    }
    download_file_with_retry(client, &item, 0, None, &AtomicU64::new(0)).await
}

/// Download one big file with retries, resuming and prompt cancel, reporting
/// (percent, detail) about once a second while bytes arrive. `size` is the
/// expected size, used for progress only.
pub async fn download_with_progress(
    item: &DownloadItem,
    size: u64,
    max_retries: u32,
    cancel_flag: Option<&AtomicBool>,
    on_progress: impl Fn(u32, &str),
) -> Result<u64, String> {
    let received = AtomicU64::new(0);
    let download = download_file_with_retry(&crate::http_client::HTTP_CLIENT, item, max_retries, cancel_flag, &received);
    tokio::pin!(download);
    let mut meter = SpeedMeter::new();
    let mut tick = tokio::time::interval(PROGRESS_TICK);
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        tokio::select! {
            result = &mut download => return result,
            _ = tick.tick() => {
                let bytes = received.load(Ordering::Relaxed);
                let moved = bytes != meter.last;
                meter.update(bytes, Instant::now());
                if moved {
                    let percent = if size > 0 { (bytes.saturating_mul(100) / size).min(100) as u32 } else { 0 };
                    on_progress(percent, &meter.text(Some(size)));
                }
            }
        }
    }
}

/// What earlier attempts of one download already have on disk.
struct Partial {
    file: std::fs::File,
    hasher: Option<Hasher>,
    len: u64,
    etag: Option<String>,
}

impl Partial {
    /// Continuing is safe when the server can tell us the file changed (strong
    /// ETag) or a hash over the whole file will.
    fn can_resume(&self) -> bool {
        self.len > 0 && (self.hasher.is_some() || self.etag.is_some())
    }
}

fn temp_path(dest: &std::path::Path) -> PathBuf {
    // Appended, not swapped in: `a.json` and `a.toml` may download at once.
    let mut name = dest.file_name().unwrap_or_default().to_os_string();
    name.push(".tmp");
    dest.with_file_name(name)
}

/// `received` counts the bytes on hand; it goes back down if a retry has to
/// start over.
async fn download_file_with_retry(
    client: &reqwest::Client,
    item: &DownloadItem,
    max_retries: u32,
    cancel_flag: Option<&AtomicBool>,
    received: &AtomicU64,
) -> Result<u64, String> {
    let result = tokio::select! {
        biased;
        _ = cancelled(cancel_flag) => Err("Cancelled".to_string()),
        result = attempts(client, item, max_retries, received) => result,
    };
    if result.is_err() {
        let _ = std::fs::remove_file(temp_path(&item.dest));
    }
    result
}

async fn attempts(
    client: &reqwest::Client,
    item: &DownloadItem,
    max_retries: u32,
    received: &AtomicU64,
) -> Result<u64, String> {
    let max = max_retries.max(1);
    let mut partial: Option<Partial> = None;
    let mut furthest = 0;
    let mut attempt = 1;
    let started = Instant::now();

    loop {
        let err = match download_file_once(client, item, &mut partial, received).await {
            Ok(size) => {
                let took = started.elapsed();
                if size >= LOG_FILE_BYTES || took >= LOG_FILE_TIME {
                    log::info!(
                        "[download] {} from {}: {:.1} MB in {:.1}s ({:.2} MB/s)",
                        item.label,
                        host_of(&item.url),
                        size as f64 / 1e6,
                        took.as_secs_f64(),
                        size as f64 / 1e6 / took.as_secs_f64().max(0.001)
                    );
                }
                return Ok(size);
            }
            Err(e) => e,
        };
        let have = partial.as_ref().map_or(0, |p| p.len);
        log::warn!(
            "[download] {} from {} attempt {attempt}/{max} failed at {:.1} MB: {err}",
            item.label,
            host_of(&item.url),
            have as f64 / 1e6
        );
        if is_permanent_http(&err) {
            return Err(err);
        }
        // `furthest` only grows, so this can't go on forever.
        if have >= furthest + PROGRESS_KEEPS_RETRY {
            furthest = have;
        } else {
            attempt += 1;
        }
        if attempt > max {
            return Err(err);
        }
        tokio::time::sleep(Duration::from_millis(attempt as u64 * 1000)).await;
    }
}

/// Host only: URLs can carry tokens.
fn host_of(url: &str) -> String {
    reqwest::Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(str::to_string))
        .unwrap_or_else(|| "unknown".into())
}

fn select_hash_algo(
    expected_sha1: Option<&str>,
    hashes: &std::collections::HashMap<String, String>,
) -> Option<(HashVariant, String)> {
    if let Some(sha1) = expected_sha1 {
        return Some((HashVariant::Sha1, sha1.to_string()));
    }
    if let Some(sha1) = hashes.get("sha1") {
        return Some((HashVariant::Sha1, sha1.clone()));
    }
    if let Some(sha256) = hashes.get("sha256") {
        return Some((HashVariant::Sha256, sha256.clone()));
    }
    if let Some(sha512) = hashes.get("sha512") {
        return Some((HashVariant::Sha512, sha512.clone()));
    }
    None
}

#[derive(Clone, Copy)]
enum HashVariant {
    Sha1,
    Sha256,
    Sha512,
}

enum Hasher {
    Sha1(sha1::Sha1),
    Sha256(sha2::Sha256),
    Sha512(sha2::Sha512),
}

impl Hasher {
    fn new(variant: HashVariant) -> Self {
        match variant {
            HashVariant::Sha1 => Self::Sha1(sha1::Sha1::new()),
            HashVariant::Sha256 => Self::Sha256(sha2::Sha256::new()),
            HashVariant::Sha512 => Self::Sha512(sha2::Sha512::new()),
        }
    }

    fn update(&mut self, bytes: &[u8]) {
        match self {
            Self::Sha1(h) => h.update(bytes),
            Self::Sha256(h) => h.update(bytes),
            Self::Sha512(h) => h.update(bytes),
        }
    }

    fn finish(self) -> (&'static str, String) {
        match self {
            Self::Sha1(h) => ("SHA1", hex::encode(h.finalize())),
            Self::Sha256(h) => ("sha256", hex::encode(h.finalize())),
            Self::Sha512(h) => ("sha512", hex::encode(h.finalize())),
        }
    }
}

fn strong_etag(resp: &reqwest::Response) -> Option<String> {
    let etag = resp.headers().get(reqwest::header::ETAG)?.to_str().ok()?;
    etag.starts_with('"').then(|| etag.to_string())
}

/// First byte of a `Content-Range: bytes 100-199/200` answer.
fn range_start(resp: &reqwest::Response) -> Option<u64> {
    let value = resp.headers().get(reqwest::header::CONTENT_RANGE)?.to_str().ok()?;
    value.strip_prefix("bytes ")?.split('-').next()?.trim().parse().ok()
}

/// Send a request with a deadline on response headers only. Bodies keep
/// streaming without a total timeout (see `HTTP_CLIENT`), so big files still work.
async fn send_with_timeout(
    req: reqwest::RequestBuilder,
    deadline: Duration,
) -> Result<reqwest::Response, String> {
    match tokio::time::timeout(deadline, req.send()).await {
        Ok(Ok(resp)) => Ok(resp),
        Ok(Err(e)) => Err(format!("HTTP_STATUS:0 Network error: {e}")),
        Err(_) => Err(format!(
            "HTTP_STATUS:0 No response headers within {:.0}s",
            deadline.as_secs_f64()
        )),
    }
}

async fn download_file_once(
    client: &reqwest::Client,
    item: &DownloadItem,
    partial: &mut Option<Partial>,
    received: &AtomicU64,
) -> Result<u64, String> {
    if let Some(parent) = item.dest.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("Dir error: {e}"))?;
    }

    let tmp_path = temp_path(&item.dest);
    // Out of `partial` until this attempt knows it is still good.
    let drop_partial = |p: Partial| {
        received.fetch_sub(p.len, Ordering::Relaxed);
    };
    if let Some(p) = partial.take_if(|p| !p.can_resume()) {
        drop_partial(p);
    }

    let mut req = client
        .get(&item.url)
        .header("User-Agent", "RealityLauncher/2.0");
    if let Some(p) = partial.as_ref() {
        req = req.header(reqwest::header::RANGE, format!("bytes={}-", p.len));
        if let Some(etag) = &p.etag {
            req = req.header(reqwest::header::IF_RANGE, etag);
        }
    }
    let resp = send_with_timeout(req, RESPONSE_HEADER_TIMEOUT).await?;

    if resp.status() == reqwest::StatusCode::RANGE_NOT_SATISFIABLE {
        if let Some(p) = partial.take() {
            drop_partial(p);
        }
        return Err("Server refused to resume; starting over".into());
    }

    let status = resp.status();
    if !status.is_success() {
        // Keep the CDN breadcrumbs: an upstream "first byte timeout" is easy
        // to misread as a launcher bug without the edge that produced it.
        let host = resp.url().host_str().unwrap_or("unknown").to_string();
        let via = resp
            .headers()
            .get("via")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("-")
            .to_string();
        let served_by = resp
            .headers()
            .get("x-served-by")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("-")
            .to_string();
        let cache = resp
            .headers()
            .get("x-cache")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("-")
            .to_string();
        let body = match tokio::time::timeout(Duration::from_secs(5), resp.text()).await {
            Ok(Ok(b)) => b,
            Ok(Err(e)) => format!("<body read failed: {e}>"),
            Err(_) => "<body read timed out>".to_string(),
        };
        let snippet: String = body.chars().take(200).collect();
        log::warn!(
            "[download] {} — HTTP {} from {} (via={via}, x-served-by={served_by}, x-cache={cache})",
            item.label,
            status.as_u16(),
            host
        );
        return Err(format!("HTTP_STATUS:{} {}", status.as_u16(), snippet));
    }

    let expected = select_hash_algo(item.expected_sha1.as_deref(), &item.hashes);
    let is_jar = item.url.ends_with(".jar") || {
        let dest = item.dest.to_string_lossy();
        dest.ends_with(".jar") || dest.ends_with(".jar.disabled")
    };

    let etag = strong_etag(&resp);
    if status == reqwest::StatusCode::PARTIAL_CONTENT {
        let continues = partial.as_ref().is_some_and(|p| {
            range_start(&resp) == Some(p.len) && (p.etag.is_none() || etag.is_none() || p.etag == etag)
        });
        if !continues {
            if let Some(p) = partial.take() {
                drop_partial(p);
            }
            return Err("Server resumed at the wrong place; starting over".into());
        }
    } else if let Some(p) = partial.take() {
        // The whole file again: it changed, or the server has no range support.
        drop_partial(p);
    }
    if partial.is_none() {
        *partial = Some(Partial {
            file: std::fs::File::create(&tmp_path).map_err(|e| format!("Create error: {e}"))?,
            hasher: expected.as_ref().map(|(variant, _)| Hasher::new(*variant)),
            len: 0,
            etag,
        });
    }
    let p = partial.as_mut().expect("set above");

    let left = item.max_size.map(|max| max.saturating_sub(p.len));
    let mut stream = limited(resp.bytes_stream(), left);
    while let Some(chunk) = next_chunk(&mut stream, BODY_IDLE_TIMEOUT).await? {
        if let Err(e) = p.file.write_all(&chunk) {
            // Part of the chunk may be on disk, so its length is unknown.
            received.fetch_sub(p.len, Ordering::Relaxed);
            *partial = None;
            return Err(format!("Write error: {e}"));
        }
        if let Some(h) = p.hasher.as_mut() {
            h.update(&chunk);
        }
        p.len += chunk.len() as u64;
        received.fetch_add(chunk.len() as u64, Ordering::Relaxed);
    }

    // Complete: from here a failure means bad content, so start over.
    let Partial { file, hasher, len: size, .. } = partial.take().expect("set above");
    drop(file);
    let checked = verify_download(&tmp_path, hasher, expected.map(|(_, h)| h), is_jar);
    if let Err(e) = checked {
        received.fetch_sub(size, Ordering::Relaxed);
        let _ = std::fs::remove_file(&tmp_path);
        return Err(e);
    }

    if item.dest.exists() {
        std::fs::remove_file(&item.dest).ok();
    }
    std::fs::rename(&tmp_path, &item.dest).map_err(|e| format!("Rename error: {e}"))?;

    Ok(size)
}

fn verify_download(
    tmp_path: &std::path::Path,
    hasher: Option<Hasher>,
    expected: Option<String>,
    is_jar: bool,
) -> Result<(), String> {
    if let (Some(hasher), Some(expected)) = (hasher, expected) {
        let (name, actual) = hasher.finish();
        if !actual.eq_ignore_ascii_case(&expected) {
            return Err(format!("{name} mismatch: expected {expected}, got {actual}"));
        }
    }
    if is_jar {
        let f = std::fs::File::open(tmp_path).map_err(|e| format!("Open error: {e}"))?;
        if zip::ZipArchive::new(f).is_err() {
            return Err("Not a valid ZIP/JAR archive".into());
        }
    }
    Ok(())
}

fn is_permanent_http(err: &str) -> bool {
    if let Some(s) = err.strip_prefix("HTTP_STATUS:") {
        if let Ok(status) = s.split(' ').next().unwrap_or("").parse::<u16>() {
            return matches!(status, 400 | 401 | 403 | 404 | 410);
        }
    }
    false
}

fn is_missing_on_server(err: &str) -> bool {
    if let Some(s) = err.strip_prefix("HTTP_STATUS:") {
        if let Ok(status) = s.split(' ').next().unwrap_or("").parse::<u16>() {
            return matches!(status, 404 | 410);
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    #[tokio::test]
    async fn a_body_that_stops_sending_fails_instead_of_hanging() {
        use futures_util::{stream, StreamExt};
        let mut body = stream::iter([Ok::<_, String>(vec![1u8])]).chain(stream::pending());
        let idle = Duration::from_millis(50);
        assert_eq!(next_chunk(&mut body, idle).await, Ok(Some(vec![1u8])));
        let second = tokio::time::timeout(Duration::from_secs(2), next_chunk(&mut body, idle));
        let error = second.await.expect("still waiting").unwrap_err();
        assert!(!is_permanent_http(&error), "must be retried: {error}");
    }

    #[test]
    fn test_is_permanent_http_400_series() {
        assert!(is_permanent_http("HTTP_STATUS:400 Bad Request"));
        assert!(is_permanent_http("HTTP_STATUS:401 Unauthorized"));
        assert!(is_permanent_http("HTTP_STATUS:403 Forbidden"));
        assert!(is_permanent_http("HTTP_STATUS:404 Not Found"));
        assert!(is_permanent_http("HTTP_STATUS:410 Gone"));
    }

    #[test]
    fn test_is_permanent_http_retryable() {
        assert!(!is_permanent_http("HTTP_STATUS:429 Too Many Requests"));
        assert!(!is_permanent_http("HTTP_STATUS:500 Server Error"));
        assert!(!is_permanent_http("HTTP_STATUS:502 Bad Gateway"));
        assert!(!is_permanent_http("HTTP_STATUS:503 Service Unavailable"));
    }

    #[test]
    fn test_is_permanent_http_no_prefix() {
        assert!(!is_permanent_http("network error: connection reset"));
        assert!(!is_permanent_http(""));
    }

    #[test]
    fn test_is_missing_on_server() {
        assert!(is_missing_on_server("HTTP_STATUS:404 Not Found"));
        assert!(is_missing_on_server("HTTP_STATUS:410 Gone"));
        assert!(!is_missing_on_server("HTTP_STATUS:400 Bad Request"));
        assert!(!is_missing_on_server("HTTP_STATUS:403 Forbidden"));
        assert!(!is_missing_on_server("network error"));
    }

    #[test]
    fn test_select_hash_algo_priority() {
        let mut hashes = std::collections::HashMap::new();
        hashes.insert("sha1".into(), "abc".into());
        hashes.insert("sha256".into(), "def".into());
        hashes.insert("sha512".into(), "ghi".into());

        let r = select_hash_algo(Some("xyz"), &hashes);
        assert!(r.is_some());
        assert_eq!(r.unwrap().1, "xyz");

        let r = select_hash_algo(None, &hashes);
        assert_eq!(r.unwrap().1, "abc");

        let mut no_sha1 = std::collections::HashMap::new();
        no_sha1.insert("sha256".into(), "def".into());
        let r = select_hash_algo(None, &no_sha1);
        assert_eq!(r.unwrap().1, "def");

        let empty = std::collections::HashMap::new();
        assert!(select_hash_algo(None, &empty).is_none());
    }

    #[test]
    fn test_download_item_new() {
        let item =
            DownloadItem::new("https://example.com/file.jar".into(), PathBuf::from("/tmp/file.jar"));
        assert_eq!(item.url, "https://example.com/file.jar");
        assert_eq!(item.label, "file.jar");
        assert!(item.expected_sha1.is_none());
        assert!(item.hashes.is_empty());
    }

    #[test]
    fn test_download_item_builders() {
        let item = DownloadItem::new("https://example.com/f".into(), PathBuf::from("/tmp/f.jar"))
            .with_sha1("abc123".into())
            .with_label("my-label".into());
        assert_eq!(item.expected_sha1.unwrap(), "abc123");
        assert_eq!(item.label, "my-label");
    }

    #[test]
    fn test_download_config_default() {
        let cfg = DownloadConfig::default();
        assert_eq!(cfg.concurrency, 8);
        assert_eq!(cfg.max_retries, 3);
    }

    #[test]
    fn test_batch_result_default() {
        let r = BatchResult::default();
        assert_eq!(r.succeeded, 0);
        assert!(r.failed.is_empty());
        assert!(r.missing_on_server.is_empty());
        assert_eq!(r.bytes_downloaded, 0);
    }

    #[tokio::test]
    async fn header_deadline_aborts_a_server_that_never_sends_headers() {
        use tokio::io::AsyncWriteExt;

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let held = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            // Accept the request, then stall without sending a single header.
            tokio::time::sleep(Duration::from_millis(800)).await;
            let _ = socket.shutdown().await;
        });

        let client = reqwest::Client::new();
        let started = Instant::now();
        let err = send_with_timeout(
            client.get(format!("http://{addr}/stalled.jar")),
            Duration::from_millis(150),
        )
        .await
        .err()
        .expect("a stalled server must fail before the deadline");
        let elapsed = started.elapsed();

        assert!(err.contains("No response headers"), "unexpected error: {err}");
        assert!(
            elapsed < Duration::from_millis(700),
            "stalled request waited {elapsed:?}; expected a ~150ms abort"
        );
        held.abort();
    }

    #[tokio::test]
    async fn header_deadline_still_allows_a_fast_response() {
        use tokio::io::AsyncWriteExt;

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            socket
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nhi")
                .await
                .unwrap();
        });

        let client = reqwest::Client::new();
        let resp = send_with_timeout(
            client.get(format!("http://{addr}/ok.jar")),
            Duration::from_millis(1000),
        )
        .await
        .expect("a responsive server must succeed");
        assert_eq!(resp.status(), reqwest::StatusCode::OK);
        server.await.unwrap();
    }
}



#[cfg(test)]
mod limit_tests {
    use super::*;
    use futures_util::StreamExt;

    #[tokio::test]
    async fn a_download_ends_at_its_expected_size() {
        let chunks = || futures_util::stream::iter([Ok::<_, String>(vec![0u8; 4]), Ok(vec![0u8; 4])]);
        let count = |results: Vec<Result<Vec<u8>, String>>| results.iter().filter(|r| r.is_ok()).count();
        assert_eq!(count(limited(chunks(), Some(8)).collect().await), 2);
        assert_eq!(count(limited(chunks(), None).collect().await), 2);
        assert_eq!(count(limited(chunks(), Some(7)).collect().await), 1);
    }
}

#[cfg(test)]
mod resume_tests {
    use super::*;
    use sha2::Digest;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    const BODY: &[u8] = b"0123456789abcdefghij";

    /// Serves one canned answer per connection, then closes it; returns the
    /// request heads. An answer shorter than its Content-Length is a drop.
    async fn serve(answers: Vec<Vec<u8>>) -> (String, tokio::task::JoinHandle<Vec<String>>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/pack.zip?token=secret", listener.local_addr().unwrap());
        let task = tokio::spawn(async move {
            let mut heads = Vec::new();
            for answer in answers {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut head = Vec::new();
                while !head.ends_with(b"\r\n\r\n") {
                    head.push(socket.read_u8().await.unwrap());
                }
                heads.push(String::from_utf8(head).unwrap().to_lowercase());
                socket.write_all(&answer).await.unwrap();
                socket.shutdown().await.unwrap();
            }
            heads
        });
        (url, task)
    }

    fn answer(status: &str, headers: &str, length: usize, body: &[u8]) -> Vec<u8> {
        let mut out = format!("HTTP/1.1 {status}\r\nContent-Length: {length}\r\nConnection: close\r\n{headers}\r\n").into_bytes();
        out.extend_from_slice(body);
        out
    }

    fn item(name: &str, url: String) -> DownloadItem {
        let dir = std::env::temp_dir().join(format!("rl-resume-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        DownloadItem::new(url, dir.join("pack.zip"))
    }

    async fn run(item: &DownloadItem) -> (Result<u64, String>, u64) {
        let received = AtomicU64::new(0);
        let result = download_file_with_retry(&reqwest::Client::new(), item, 3, None, &received).await;
        (result, received.load(Ordering::Relaxed))
    }

    #[tokio::test]
    async fn a_dropped_download_continues_where_it_stopped() {
        let (url, server) = serve(vec![
            answer("200 OK", "ETag: \"v1\"\r\n", 20, &BODY[..8]),
            answer("206 Partial Content", "ETag: \"v1\"\r\nContent-Range: bytes 8-19/20\r\n", 12, &BODY[8..]),
        ])
        .await;
        let item = item("continue", url);
        assert_eq!(run(&item).await, (Ok(20), 20));
        assert_eq!(std::fs::read(&item.dest).unwrap(), BODY);
        assert!(!temp_path(&item.dest).exists());
        let heads = server.await.unwrap();
        assert!(!heads[0].contains("range:"));
        assert!(heads[1].contains("range: bytes=8-") && heads[1].contains("if-range: \"v1\""), "{}", heads[1]);
    }

    #[tokio::test]
    async fn a_file_that_changed_is_downloaded_from_the_start() {
        let (url, _server) = serve(vec![
            answer("200 OK", "ETag: \"v1\"\r\n", 20, b"OLD-OLD-"),
            answer("200 OK", "ETag: \"v2\"\r\n", 20, BODY),
        ])
        .await;
        let item = item("changed", url);
        assert_eq!(run(&item).await, (Ok(20), 20));
        assert_eq!(std::fs::read(&item.dest).unwrap(), BODY);
    }

    #[tokio::test]
    async fn the_hash_covers_both_halves_of_a_resumed_file() {
        let (url, server) = serve(vec![
            answer("200 OK", "", 20, &BODY[..8]),
            answer("206 Partial Content", "Content-Range: bytes 8-19/20\r\n", 12, &BODY[8..]),
        ])
        .await;
        let mut item = item("hash", url);
        item.hashes.insert("sha256".into(), hex::encode(sha2::Sha256::digest(BODY)));
        assert_eq!(run(&item).await.0, Ok(20));
        assert!(server.await.unwrap()[1].contains("range: bytes=8-"));
    }

    #[tokio::test]
    async fn without_an_etag_or_hash_nothing_is_resumed() {
        let (url, server) = serve(vec![
            answer("200 OK", "", 20, &BODY[..8]),
            answer("200 OK", "", 20, BODY),
        ])
        .await;
        let item = item("unsafe", url);
        assert_eq!(run(&item).await, (Ok(20), 20));
        assert!(!server.await.unwrap()[1].contains("range:"));
    }

    #[tokio::test]
    async fn an_answer_for_another_range_is_not_appended() {
        let (url, _server) = serve(vec![
            answer("200 OK", "ETag: \"v1\"\r\n", 20, &BODY[..8]),
            answer("206 Partial Content", "ETag: \"v1\"\r\nContent-Range: bytes 0-19/20\r\n", 20, BODY),
            answer("200 OK", "ETag: \"v1\"\r\n", 20, BODY),
        ])
        .await;
        let item = item("wrong-range", url);
        assert_eq!(run(&item).await, (Ok(20), 20));
        assert_eq!(std::fs::read(&item.dest).unwrap(), BODY);
    }

    #[tokio::test]
    async fn cancel_ends_a_download_that_receives_nothing() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/pack.zip", listener.local_addr().unwrap());
        let _held = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            socket.write_all(&answer("200 OK", "", 20, &BODY[..8])).await.unwrap();
            std::future::pending::<()>().await;
        });
        let item = item("cancel", url);
        let flag = AtomicBool::new(false);
        let received = AtomicU64::new(0);
        let started = Instant::now();
        let client = reqwest::Client::new();
        let (result, _) = tokio::join!(download_file_with_retry(&client, &item, 3, Some(&flag), &received), async {
            tokio::time::sleep(Duration::from_millis(300)).await;
            flag.store(true, Ordering::SeqCst);
        });
        assert_eq!(result, Err("Cancelled".into()));
        assert!(started.elapsed() < Duration::from_secs(3));
        assert!(!temp_path(&item.dest).exists());
    }

    #[test]
    fn progress_text_shows_size_and_speed() {
        let mut meter = SpeedMeter::new();
        meter.update(500_000, meter.at + Duration::from_secs(1));
        assert_eq!(meter.text(Some(53_100_000)), "0.5 / 53.1 MB · 0.50 MB/s");
        assert_eq!(meter.text(None), "0.5 MB · 0.50 MB/s");
    }

    #[test]
    fn logs_name_only_the_host() {
        assert_eq!(host_of("https://cdn.example.com/a.jar?token=secret"), "cdn.example.com");
    }
}
