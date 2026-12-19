//! Instance export: the launcher's own `.rlpack`, a shareable `.mrpack` or a Prism-style `.zip` backup.

use crate::instances::{get_instance_dir, GameInstance, LoaderType};
use crate::modpack::{safe_instance_path, ModpackFile, MrpackIndex};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::Emitter;

/// Skipped at the top of the instance: launcher files, caches and logs.
const NEVER_AT_TOP: &[&str] = &[
    "logs", "crash-reports", "natives", "essential", "downloads", "instance.json", "icon.png",
    "classpath.txt", "usercache.json", "usernamecache.json", "command_history.txt",
];

/// Offered already ticked. Anything else, worlds and server lists included, is the player's call.
const TICKED: &[&str] = &[
    "mods", "config", "defaultconfigs", "resourcepacks", "shaderpacks", "datapacks", "kubejs",
    "scripts", "options.txt",
];

/// Folders whose files may be on Modrinth.
const LINKABLE: &[&str] = &["mods/", "resourcepacks/", "shaderpacks/"];

const MODRINTH_CDN: &str = "https://cdn.modrinth.com/";
const LOOKUP_CHUNK: usize = 500;

pub(crate) fn never_exported(rel: &str) -> bool {
    let lower = rel.to_lowercase();
    let mut parts = lower.split('/');
    if parts.clone().next().is_some_and(|top| NEVER_AT_TOP.contains(&top)) {
        return true;
    }
    // Written again for every launch, see `tab_badge.rs`.
    if lower == "resourcepacks/reality-badge.zip" {
        return true;
    }
    // Account switchers keep sign-in tokens in these.
    parts.any(|name| {
        name.starts_with('.') || name.ends_with(".log") || name == "ias.json" || name.contains("accounts.json")
    })
}

/// Calls `visit(relative path, path, size)` for every exportable file under `dir`.
fn walk(dir: &Path, rel: &str, parents: &mut Vec<PathBuf>, visit: &mut impl FnMut(String, PathBuf, u64)) {
    // Linked folders are followed, but a link back to a parent would never end.
    let Ok(real) = std::fs::canonicalize(dir) else { return };
    if parents.contains(&real) {
        return;
    }
    parents.push(real);
    for (name, path) in sorted_entries(dir) {
        let rel = if rel.is_empty() { name } else { format!("{rel}/{name}") };
        if never_exported(&rel) {
            continue;
        }
        match std::fs::metadata(&path) {
            Ok(meta) if meta.is_dir() => walk(&path, &rel, parents, visit),
            Ok(meta) if meta.is_file() => visit(rel, path, meta.len()),
            _ => {}
        }
    }
    parents.pop();
}

fn sorted_entries(dir: &Path) -> Vec<(String, PathBuf)> {
    let mut entries: Vec<(String, PathBuf)> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| Some((entry.file_name().to_str()?.to_string(), entry.path())))
        .collect();
    entries.sort_by_key(|(name, _)| name.to_lowercase());
    entries
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportNode {
    name: String,
    path: String,
    #[serde(rename = "type")]
    kind: &'static str,
    size: u64,
    ticked: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    children: Vec<ExportNode>,
}

/// What can be exported, two levels deep; a deeper folder stands for all it holds.
fn list_exportable(instance_dir: &Path) -> Vec<ExportNode> {
    nodes_in(instance_dir, "", 2)
}

fn nodes_in(dir: &Path, rel: &str, levels: u8) -> Vec<ExportNode> {
    sorted_entries(dir)
        .into_iter()
        .filter_map(|(name, path)| {
            let rel = if rel.is_empty() { name.clone() } else { format!("{rel}/{name}") };
            if never_exported(&rel) {
                return None;
            }
            let meta = std::fs::metadata(&path).ok()?;
            let mut size = meta.len();
            let mut children = Vec::new();
            if meta.is_dir() {
                (size, children) = if levels > 1 {
                    let children = nodes_in(&path, &rel, levels - 1);
                    (children.iter().map(|c| c.size).sum(), children)
                } else {
                    let mut total = 0;
                    walk(&path, &rel, &mut Vec::new(), &mut |_, _, len| total += len);
                    (total, Vec::new())
                };
                if size == 0 {
                    return None;
                }
            }
            let top = rel.split('/').next().unwrap_or(&rel);
            Some(ExportNode {
                ticked: TICKED.contains(&top),
                kind: if meta.is_dir() { "directory" } else { "file" },
                name,
                path: rel,
                size,
                children,
            })
        })
        .collect()
}

/// The files behind the ticked paths, as relative path → path on disk.
fn collect(instance_dir: &Path, paths: &[String], destination: &Path) -> BTreeMap<String, PathBuf> {
    let mut files = BTreeMap::new();
    for rel in paths.iter().filter(|rel| !never_exported(rel)) {
        let Some(path) = safe_instance_path(instance_dir, rel) else { continue };
        if path.is_dir() {
            walk(&path, rel, &mut Vec::new(), &mut |rel, path, _| {
                files.insert(rel, path);
            });
        } else if path.is_file() {
            files.insert(rel.clone(), path);
        }
    }
    files.retain(|_, path| path != destination);
    files
}

/// A file Modrinth hosts.
pub(crate) struct Link {
    pub sha1: String,
    pub url: String,
    pub size: u64,
}

/// Reads `/version_files`: SHA-512 → the matching file of the matching version.
fn links_from(body: &serde_json::Value) -> HashMap<String, Link> {
    let Some(versions) = body.as_object() else { return HashMap::new() };
    versions
        .iter()
        .filter_map(|(sha512, version)| {
            let file = version["files"]
                .as_array()?
                .iter()
                .find(|f| f["hashes"]["sha512"].as_str() == Some(sha512))?;
            let url = file["url"].as_str().filter(|url| url.starts_with(MODRINTH_CDN))?;
            Some((
                sha512.clone(),
                Link {
                    sha1: file["hashes"]["sha1"].as_str()?.to_string(),
                    url: url.to_string(),
                    size: file["size"].as_u64()?,
                },
            ))
        })
        .collect()
}

async fn find_links(hashes: &[String]) -> Result<HashMap<String, Link>, String> {
    let mut links = HashMap::new();
    for chunk in hashes.chunks(LOOKUP_CHUNK) {
        let body: serde_json::Value = crate::http_client::HTTP_CLIENT
            .post("https://api.modrinth.com/v2/version_files")
            .json(&serde_json::json!({ "hashes": chunk, "algorithm": "sha512" }))
            .timeout(std::time::Duration::from_secs(30))
            .send()
            .await
            .and_then(|r| r.error_for_status())
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        links.extend(links_from(&body));
    }
    Ok(links)
}

/// `None` as soon as the player cancels, for waits that can't look at the flag themselves.
async fn until_cancelled<T>(flag: &AtomicBool, work: impl std::future::Future<Output = T>) -> Option<T> {
    let cancelled = async {
        while !flag.load(Ordering::SeqCst) {
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        }
    };
    tokio::select! {
        done = work => Some(done),
        () = cancelled => None,
    }
}

/// `options.txt` without the address of the last server joined, or `None` if it holds none.
fn without_last_server(options: &str) -> Option<String> {
    let private = |line: &str| line.starts_with("lastServer:") && line.trim() != "lastServer:";
    options
        .lines()
        .any(private)
        .then(|| options.lines().filter(|line| !private(line)).map(|line| format!("{line}\n")).collect())
}

/// A cleaned copy that is removed after the export.
struct Scratch(PathBuf);

impl Scratch {
    fn write(content: &str) -> std::io::Result<Self> {
        let path = std::env::temp_dir().join(format!("reality-export-options-{}.txt", std::process::id()));
        std::fs::write(&path, content)?;
        Ok(Scratch(path))
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

fn sha512_of(path: &Path, cancel: &AtomicBool) -> Result<String, String> {
    use sha2::Digest;
    let mut file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut hasher = sha2::Sha512::new();
    let mut buffer = vec![0u8; 256 * 1024];
    loop {
        if cancel.load(Ordering::SeqCst) {
            return Err("cancelled".into());
        }
        match file.read(&mut buffer).map_err(|e| e.to_string())? {
            0 => break,
            read => hasher.update(&buffer[..read]),
        }
    }
    Ok(hex::encode(hasher.finalize()))
}

pub(crate) enum Source {
    File(PathBuf),
    Bytes(Vec<u8>),
}

/// Archive name → content.
pub(crate) type Entries = Vec<(String, Source)>;

pub(crate) struct PackInfo {
    pub name: String,
    pub version: String,
    pub minecraft: String,
    pub loader: LoaderType,
    /// The plain build, without a Minecraft prefix. `None` only for vanilla.
    pub loader_version: Option<String>,
    pub icon: Option<Vec<u8>>,
}

fn mrpack_entries(
    info: PackInfo,
    files: BTreeMap<String, PathBuf>,
    hashes: &BTreeMap<String, String>,
    links: &HashMap<String, Link>,
) -> Result<(Entries, usize), String> {
    let mut dependencies = HashMap::from([("minecraft".to_string(), info.minecraft)]);
    let loader_key = match info.loader {
        LoaderType::Fabric => Some("fabric-loader"),
        LoaderType::Quilt => Some("quilt-loader"),
        LoaderType::Forge => Some("forge"),
        LoaderType::Neoforge => Some("neoforge"),
        LoaderType::Vanilla => None,
    };
    dependencies.extend(loader_key.map(str::to_string).zip(info.loader_version));

    let mut linked = Vec::new();
    let mut entries = Vec::new();
    for (rel, path) in files {
        match hashes.get(&rel).and_then(|sha512| Some((sha512, links.get(sha512)?))) {
            Some((sha512, link)) => linked.push(ModpackFile {
                path: rel,
                downloads: vec![link.url.clone()],
                file_size: link.size,
                hashes: HashMap::from([
                    ("sha1".to_string(), link.sha1.clone()),
                    ("sha512".to_string(), sha512.clone()),
                ]),
                env: None,
            }),
            None => entries.push((format!("overrides/{rel}"), Source::File(path))),
        }
    }
    entries.extend(info.icon.map(|icon| ("overrides/icon.png".to_string(), Source::Bytes(icon))));

    let count = linked.len();
    let index = MrpackIndex {
        format_version: 1,
        game: "minecraft".into(),
        version_id: info.version,
        name: info.name,
        summary: None,
        files: linked,
        dependencies,
    };
    let index = serde_json::to_vec_pretty(&index).map_err(|e| e.to_string())?;
    entries.insert(0, ("modrinth.index.json".into(), Source::Bytes(index)));
    Ok((entries, count))
}

fn prism_entries(info: PackInfo, files: BTreeMap<String, PathBuf>) -> Result<Entries, String> {
    let mut components = vec![serde_json::json!({
        "uid": "net.minecraft", "version": info.minecraft, "important": true
    })];
    let uid = match info.loader {
        LoaderType::Fabric => Some("net.fabricmc.fabric-loader"),
        LoaderType::Quilt => Some("org.quiltmc.quilt-loader"),
        LoaderType::Forge => Some("net.minecraftforge"),
        LoaderType::Neoforge => Some("net.neoforged"),
        LoaderType::Vanilla => None,
    };
    if let Some((uid, version)) = uid.zip(info.loader_version) {
        components.push(serde_json::json!({ "uid": uid, "version": version }));
    }
    let pack = serde_json::json!({ "components": components, "formatVersion": 1 });
    let pack = serde_json::to_vec_pretty(&pack).map_err(|e| e.to_string())?;

    // Quoted, so a comma or semicolon in the name stays part of it.
    let name: String = info
        .name
        .chars()
        .filter(|c| !c.is_control())
        .map(|c| match c {
            '"' => '\'',
            '\\' => '/',
            c => c,
        })
        .collect();
    let mut cfg = format!("[General]\nConfigVersion=1.2\nInstanceType=OneSix\nname=\"{name}\"\n");
    if info.icon.is_some() {
        cfg.push_str("iconKey=icon\n");
    }

    let mut entries: Entries = vec![
        ("mmc-pack.json".into(), Source::Bytes(pack)),
        ("instance.cfg".into(), Source::Bytes(cfg.into_bytes())),
    ];
    entries.extend(info.icon.map(|icon| ("icon.png".to_string(), Source::Bytes(icon))));
    entries.extend(files.into_iter().map(|(rel, path)| (format!("minecraft/{rel}"), Source::File(path))));
    Ok(entries)
}

/// Already compressed, so deflating again only costs time.
fn is_packed(name: &str) -> bool {
    let name = name.trim_end_matches(".disabled").to_lowercase();
    [".jar", ".zip", ".png", ".jpg", ".ogg", ".mca", ".gz", ".dat"].iter().any(|ext| name.ends_with(ext))
}

/// Writes next to `destination` and renames at the end, so a failed or
/// cancelled export leaves nothing behind and an older file stays as it was.
pub(crate) fn write_zip(
    destination: &Path,
    entries: Entries,
    cancel: &AtomicBool,
    progress: impl FnMut(u64, u64),
) -> Result<(), String> {
    let mut part = destination.as_os_str().to_owned();
    part.push(".part");
    let part = PathBuf::from(part);
    let result = write_entries(&part, entries, cancel, progress)
        .and_then(|()| std::fs::rename(&part, destination).map_err(|e| e.to_string()));
    if result.is_err() {
        let _ = std::fs::remove_file(&part);
    }
    result
}

fn write_entries(
    part: &Path,
    entries: Entries,
    cancel: &AtomicBool,
    mut progress: impl FnMut(u64, u64),
) -> Result<(), String> {
    use zip::write::SimpleFileOptions;
    let size = |source: &Source| match source {
        Source::File(path) => std::fs::metadata(path).map(|m| m.len()).unwrap_or(0),
        Source::Bytes(bytes) => bytes.len() as u64,
    };
    let total = entries.iter().map(|(_, source)| size(source)).sum();
    let mut done = 0;

    let out = std::fs::File::create(part).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipWriter::new(std::io::BufWriter::new(out));
    let mut buffer = vec![0u8; 256 * 1024];
    for (name, source) in entries {
        let method = if is_packed(&name) { zip::CompressionMethod::Stored } else { zip::CompressionMethod::Deflated };
        let options = SimpleFileOptions::default()
            .compression_method(method)
            .large_file(size(&source) >= u64::from(u32::MAX) / 2);
        let named = |e: std::io::Error| format!("{name}: {e}");
        let mut reader: Box<dyn Read> = match source {
            Source::File(path) => Box::new(std::fs::File::open(path).map_err(named)?),
            Source::Bytes(bytes) => Box::new(std::io::Cursor::new(bytes)),
        };
        zip.start_file(name.as_str(), options).map_err(|e| format!("{name}: {e}"))?;
        loop {
            if cancel.load(Ordering::SeqCst) {
                return Err("cancelled".into());
            }
            let read = reader.read(&mut buffer).map_err(named)?;
            if read == 0 {
                break;
            }
            zip.write_all(&buffer[..read]).map_err(named)?;
            done += read as u64;
            progress(done, total);
        }
    }
    let mut out = zip.finish().map_err(|e| e.to_string())?;
    out.flush().map_err(|e| e.to_string())
}

/// The instance icon as PNG; it is often a WebP with a `.png` name.
fn icon_png(instance_dir: &Path) -> Option<Vec<u8>> {
    let bytes = std::fs::read(instance_dir.join("icon.png")).ok()?;
    let Ok(image) = image::load_from_memory(&bytes) else { return Some(bytes) };
    let mut png = std::io::Cursor::new(Vec::new());
    image.write_to(&mut png, image::ImageFormat::Png).ok()?;
    Some(png.into_inner())
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExportFormat {
    Rlpack,
    Mrpack,
    Zip,
}

impl ExportFormat {
    fn extension(self) -> &'static str {
        match self {
            ExportFormat::Rlpack => "rlpack",
            ExportFormat::Mrpack => "mrpack",
            ExportFormat::Zip => "zip",
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportOptions {
    instance_id: String,
    format: ExportFormat,
    paths: Vec<String>,
    destination: PathBuf,
    name: String,
    version: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    size: u64,
    /// Files left as Modrinth links instead of being packed.
    linked: usize,
    /// Modrinth could not be asked, so every file was packed.
    offline: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportProgress {
    instance_id: String,
    done: u64,
    total: u64,
}

/// The running export's cancel flag; one export runs at a time.
static ACTIVE: Mutex<Option<Arc<AtomicBool>>> = Mutex::new(None);

struct Running(Arc<AtomicBool>);

impl Running {
    fn start() -> Result<Self, String> {
        let mut active = ACTIVE.lock().unwrap_or_else(|e| e.into_inner());
        if active.is_some() {
            return Err("busy".into());
        }
        let flag = Arc::new(AtomicBool::new(false));
        *active = Some(flag.clone());
        Ok(Running(flag))
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        *ACTIVE.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }
}

#[tauri::command]
pub fn instance_export_cancel() {
    if let Some(flag) = &*ACTIVE.lock().unwrap_or_else(|e| e.into_inner()) {
        flag.store(true, Ordering::SeqCst);
    }
}

fn own_instance(id: &str) -> Result<GameInstance, String> {
    let instance = crate::instances::instances_get(id.to_string()).ok_or("not-found")?;
    if instance.cloud_id.is_some() {
        return Err("server-pack".into());
    }
    Ok(instance)
}

#[tauri::command]
pub async fn instance_export_files(instance_id: String) -> Result<Vec<ExportNode>, String> {
    own_instance(&instance_id)?;
    tokio::task::spawn_blocking(move || list_exportable(&get_instance_dir(&instance_id)))
        .await
        .map_err(|e| e.to_string())
}

/// The dialog's answer with the right extension. A name the dialog did not see
/// must not replace an existing file, because the player was never asked.
fn with_extension(path: PathBuf, extension: &str) -> PathBuf {
    if path.extension().is_some_and(|e| e.eq_ignore_ascii_case(extension)) {
        return path;
    }
    let base = path.to_string_lossy().to_string();
    let candidate = PathBuf::from(format!("{base}.{extension}"));
    if !candidate.exists() {
        return candidate;
    }
    (2..)
        .map(|n| PathBuf::from(format!("{base} ({n}).{extension}")))
        .find(|p| !p.exists())
        .unwrap_or(candidate)
}

#[tauri::command]
pub async fn browse_export_path(name: String, format: ExportFormat) -> Result<Option<String>, String> {
    let extension = format.extension();
    let name: String = name
        .chars()
        .map(|c| if "<>:\"/\\|?*".contains(c) || c.is_control() { '_' } else { c })
        .collect();
    tokio::task::spawn_blocking(move || {
        rfd::FileDialog::new()
            .add_filter(extension, &[extension])
            .set_file_name(format!("{}.{extension}", name.trim()))
            .save_file()
            .map(|path| with_extension(path, extension))
            .map(|path| dunce::simplified(&path).to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())
}

/// Rejects with `not-found`, `server-pack`, `busy`, `game-running`, `nothing-selected`,
/// `loader-version-unknown`, `cancelled` or a message.
#[tauri::command]
pub async fn instance_export(app: tauri::AppHandle, options: ExportOptions) -> Result<ExportResult, String> {
    let instance = own_instance(&options.instance_id)?;
    let _guard = crate::op_guard::OperationGuard::try_shared().ok_or("busy")?;
    if crate::launcher::is_game_running(Some(instance.id.clone())) {
        return Err("game-running".into());
    }
    let running = Running::start()?;
    let dir = get_instance_dir(&instance.id);
    let destination = options.destination;

    let mut files = {
        let (dir, destination) = (dir.clone(), destination.clone());
        tokio::task::spawn_blocking(move || collect(&dir, &options.paths, &destination))
            .await
            .map_err(|e| e.to_string())?
    };
    if files.is_empty() {
        return Err("nothing-selected".into());
    }

    // A backup is the player's own copy; the other formats are for sharing.
    let mut _scratch = None;
    if !matches!(options.format, ExportFormat::Zip) {
        let cleaned = files
            .get("options.txt")
            .and_then(|path| std::fs::read_to_string(path).ok())
            .and_then(|options| without_last_server(&options));
        if let Some(cleaned) = cleaned {
            let scratch = Scratch::write(&cleaned).map_err(|e| e.to_string())?;
            files.insert("options.txt".into(), scratch.0.clone());
            _scratch = Some(scratch);
        }
    }

    let resolved = until_cancelled(&running.0, crate::launcher::resolve_loader_version(instance)).await;
    let instance = resolved.ok_or("cancelled")?.map_err(|e| {
        log::warn!("[Export] Loader version not resolved: {e}");
        "loader-version-unknown".to_string()
    })?;
    let source = instance.clone();
    let prefix = format!("{}-", instance.minecraft_version);
    let info = PackInfo {
        name: options.name,
        version: options.version,
        loader_version: match instance.loader {
            LoaderType::Vanilla => None,
            _ => instance.loader_version.map(|v| v.strip_prefix(&prefix).unwrap_or(&v).to_string()),
        },
        minecraft: instance.minecraft_version,
        loader: instance.loader,
        icon: icon_png(&dir),
    };

    let mut offline = false;
    let (entries, linked) = match options.format {
        ExportFormat::Zip => (prism_entries(info, files)?, 0),
        ExportFormat::Mrpack | ExportFormat::Rlpack => {
            let linkable = |rel: &str| LINKABLE.iter().any(|dir| rel.starts_with(dir)) && is_packed(rel);
            // A .rlpack lists the hash of every file, not only of those that may be links.
            let every = matches!(options.format, ExportFormat::Rlpack);
            let hashed: Vec<(String, PathBuf)> = files
                .iter()
                .filter(|(rel, _)| every || linkable(rel))
                .map(|(rel, path)| (rel.clone(), path.clone()))
                .collect();
            let flag = running.0.clone();
            let hashes = tokio::task::spawn_blocking(move || {
                hashed
                    .into_iter()
                    .map(|(rel, path)| {
                        let sha512 = sha512_of(&path, &flag).map_err(|e| if e == "cancelled" { e } else { format!("{rel}: {e}") })?;
                        Ok((rel, sha512))
                    })
                    .collect::<Result<BTreeMap<_, _>, String>>()
            })
            .await
            .map_err(|e| e.to_string())??;
            let wanted: Vec<String> =
                hashes.iter().filter(|(rel, _)| linkable(rel)).map(|(_, sha512)| sha512.clone()).collect();
            let links = until_cancelled(&running.0, find_links(&wanted)).await.ok_or("cancelled")?.unwrap_or_else(|e| {
                log::warn!("[Export] Modrinth lookup failed, packing every file: {e}");
                offline = true;
                HashMap::new()
            });
            if every {
                crate::rlpack::entries(info, &source, files, &hashes, &links)?
            } else {
                mrpack_entries(info, files, &hashes, &links)?
            }
        }
    };

    let flag = running.0.clone();
    let target = destination.clone();
    tokio::task::spawn_blocking(move || {
        let mut shown = u64::MAX;
        write_zip(&target, entries, &flag, |done, total| {
            let percent = done * 100 / total.max(1);
            if percent != shown {
                shown = percent;
                let _ = app.emit(
                    "export-progress",
                    ExportProgress { instance_id: options.instance_id.clone(), done, total },
                );
            }
        })
    })
    .await
    .map_err(|e| e.to_string())??;

    let size = std::fs::metadata(&destination).map(|m| m.len()).unwrap_or(0);
    Ok(ExportResult { size, linked, offline })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicU32;

    struct Temp(PathBuf);

    impl Temp {
        fn with(files: &[&str]) -> Self {
            static NEXT: AtomicU32 = AtomicU32::new(0);
            let n = NEXT.fetch_add(1, Ordering::SeqCst);
            let dir = std::env::temp_dir().join(format!("reality-export-{}-{n}", std::process::id()));
            for file in files {
                let path = dir.join(file);
                std::fs::create_dir_all(path.parent().unwrap()).unwrap();
                std::fs::write(path, file).unwrap();
            }
            Temp(dir)
        }

        fn collect(&self, paths: &[&str]) -> Vec<String> {
            let paths: Vec<String> = paths.iter().map(|p| p.to_string()).collect();
            collect(&self.0, &paths, Path::new("/nowhere")).into_keys().collect()
        }
    }

    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn info() -> PackInfo {
        PackInfo {
            name: "แพ็ก \"A\", B".into(),
            version: "1.0.0".into(),
            minecraft: "1.20.1".into(),
            loader: LoaderType::Forge,
            loader_version: Some("47.4.32".into()),
            icon: Some(b"png".to_vec()),
        }
    }

    fn open(path: &Path) -> zip::ZipArchive<std::fs::File> {
        zip::ZipArchive::new(std::fs::File::open(path).unwrap()).unwrap()
    }

    const PRIVATE: &[&str] = &[
        "logs/latest.log", ".reality/boost.json", "essential/microsoft_accounts.json", "usercache.json",
        "config/ias.json", "config/switcher/accounts.json", "config/mod/debug.log", "instance.json",
        "crash-reports/crash.txt", "mods/.cache/x", "resourcepacks/reality-badge.zip",
    ];

    #[test]
    fn logs_and_account_files_are_never_listed_or_packed() {
        let mut files = PRIVATE.to_vec();
        files.push("config/mod/a.toml");
        let temp = Temp::with(&files);
        let listed = serde_json::to_string(&list_exportable(&temp.0)).unwrap();
        for file in PRIVATE {
            assert!(!listed.contains(file), "{file} listed");
        }
        // Asking for them by name, or through their folder, doesn't get them either.
        let mut asked = PRIVATE.to_vec();
        asked.extend(["config", "mods", "logs", "essential", "../"]);
        assert_eq!(temp.collect(&asked), ["config/mod/a.toml"]);
    }

    #[test]
    fn worlds_servers_and_screenshots_start_unticked() {
        let temp = Temp::with(&["mods/a.jar", "options.txt", "saves/W/level.dat", "servers.dat", "screenshots/a.png"]);
        let ticked: Vec<(String, bool)> = list_exportable(&temp.0).into_iter().map(|n| (n.path, n.ticked)).collect();
        let expect = |path: &str| ticked.iter().find(|(p, _)| p == path).unwrap().1;
        assert!(expect("mods") && expect("options.txt"));
        assert!(!expect("saves") && !expect("servers.dat") && !expect("screenshots"));
    }

    #[test]
    fn a_world_is_one_choice_and_holds_everything_in_it() {
        let temp = Temp::with(&["saves/W/level.dat", "saves/W/region/r.0.0.mca", "saves/V/level.dat"]);
        let nodes = list_exportable(&temp.0);
        let world = nodes[0].children.iter().find(|n| n.path == "saves/W").unwrap();
        assert!(world.children.is_empty());
        assert_eq!(world.size, ("saves/W/level.dat".len() + "saves/W/region/r.0.0.mca".len()) as u64);
        assert_eq!(temp.collect(&["saves/W"]), ["saves/W/level.dat", "saves/W/region/r.0.0.mca"]);
    }

    #[cfg(unix)]
    #[test]
    fn a_link_back_to_its_parent_ends() {
        let temp = Temp::with(&["config/a.toml"]);
        std::os::unix::fs::symlink(temp.0.join("config"), temp.0.join("config/loop")).unwrap();
        assert_eq!(temp.collect(&["config"]), ["config/a.toml"]);
    }

    #[test]
    fn only_the_matching_modrinth_file_is_linked() {
        let body = serde_json::json!({
            "aa": {"files": [
                {"hashes": {"sha1": "x", "sha512": "other"}, "url": "https://cdn.modrinth.com/sources.jar", "size": 1},
                {"hashes": {"sha1": "y", "sha512": "aa"}, "url": "https://cdn.modrinth.com/a.jar", "size": 2}
            ]},
            "bb": {"files": [{"hashes": {"sha1": "z", "sha512": "bb"}, "url": "https://evil.example/b.jar", "size": 3}]}
        });
        let links = links_from(&body);
        assert_eq!(links.len(), 1);
        assert_eq!((links["aa"].url.as_str(), links["aa"].sha1.as_str()), ("https://cdn.modrinth.com/a.jar", "y"));
    }

    #[test]
    fn mrpack_links_known_files_and_packs_the_rest() {
        let temp = Temp::with(&["mods/a.jar.disabled", "mods/b.jar", "options.txt"]);
        let paths = ["mods", "options.txt"].map(String::from);
        let files = collect(&temp.0, &paths, Path::new("/nowhere"));
        let hashes = BTreeMap::from([("mods/a.jar.disabled".to_string(), "aa".to_string())]);
        let link = Link { sha1: "s".into(), url: format!("{MODRINTH_CDN}a.jar"), size: 5 };
        let (entries, linked) = mrpack_entries(info(), files, &hashes, &HashMap::from([("aa".into(), link)])).unwrap();
        assert_eq!(linked, 1);
        let out = temp.0.join("out.mrpack");
        write_zip(&out, entries, &AtomicBool::new(false), |_, _| {}).unwrap();

        let mut zip = open(&out);
        let mut names: Vec<String> = zip.file_names().map(str::to_string).collect();
        names.sort();
        assert_eq!(names, ["modrinth.index.json", "overrides/icon.png", "overrides/mods/b.jar", "overrides/options.txt"]);
        let index: serde_json::Value = serde_json::from_reader(zip.by_name("modrinth.index.json").unwrap()).unwrap();
        assert_eq!(index["files"][0]["path"], "mods/a.jar.disabled");
        assert_eq!(index["files"][0]["hashes"], serde_json::json!({"sha1": "s", "sha512": "aa"}));
        assert_eq!(index["dependencies"], serde_json::json!({"minecraft": "1.20.1", "forge": "47.4.32"}));
        assert!(index.get("summary").is_none());
    }

    #[test]
    fn a_backup_can_be_read_by_the_importer() {
        let temp = Temp::with(&["mods/b.jar", "saves/W/level.dat"]);
        let paths = ["mods", "saves"].map(String::from);
        let out = temp.0.join("out.zip");
        let entries = prism_entries(info(), collect(&temp.0, &paths, &out)).unwrap();
        write_zip(&out, entries, &AtomicBool::new(false), |_, _| {}).unwrap();

        let pack = crate::modpack::read_prism_pack(&mut open(&out), "out.zip").unwrap();
        assert_eq!(pack.name, "แพ็ก 'A', B");
        assert_eq!(pack.minecraft_version, "1.20.1");
        assert_eq!((pack.loader, pack.loader_version.as_deref()), (LoaderType::Forge, Some("47.4.32")));
        assert_eq!(pack.icon_key.as_deref(), Some("icon"));
        assert!(open(&out).by_name("minecraft/saves/W/level.dat").is_ok());
    }

    #[test]
    fn a_failed_or_cancelled_export_leaves_the_old_file() {
        let temp = Temp::with(&["out.zip", "a.txt"]);
        let out = temp.0.join("out.zip");
        let entry = |path: &str| vec![(path.to_string(), Source::File(temp.0.join(path)))];
        let cancelled = write_zip(&out, entry("a.txt"), &AtomicBool::new(true), |_, _| {});
        assert_eq!(cancelled, Err("cancelled".into()));
        let missing = write_zip(&out, entry("gone.txt"), &AtomicBool::new(false), |_, _| {});
        assert!(missing.unwrap_err().starts_with("gone.txt: "));
        assert_eq!(std::fs::read_to_string(&out).unwrap(), "out.zip");
        assert!(!temp.0.join("out.zip.part").exists());
    }

    #[test]
    fn the_last_server_joined_is_not_shared() {
        let cleaned = without_last_server("fov:90\nlastServer:10.0.0.5:25565\nkey_a:b\n");
        assert_eq!(cleaned.as_deref(), Some("fov:90\nkey_a:b\n"));
        assert_eq!(without_last_server("fov:90\nlastServer:\n"), None);
    }

    #[tokio::test]
    async fn cancelling_ends_a_wait() {
        let never = std::future::pending::<()>();
        assert_eq!(until_cancelled(&AtomicBool::new(true), never).await, None);
        assert_eq!(until_cancelled(&AtomicBool::new(false), async { 1 }).await, Some(1));
    }

    #[test]
    fn one_export_at_a_time_and_cancel_only_reaches_the_running_one() {
        let first = Running::start().unwrap();
        assert!(Running::start().is_err());
        instance_export_cancel();
        assert!(first.0.load(Ordering::SeqCst));
        drop(first);
        instance_export_cancel();
        assert!(!Running::start().unwrap().0.load(Ordering::SeqCst));
    }

    #[test]
    fn a_name_without_extension_never_replaces_a_file() {
        let temp = Temp::with(&["pack.zip"]);
        assert_eq!(with_extension(temp.0.join("pack.zip"), "zip"), temp.0.join("pack.zip"));
        assert_eq!(with_extension(temp.0.join("pack"), "zip"), temp.0.join("pack (2).zip"));
        assert_eq!(with_extension(temp.0.join("v1.2"), "zip"), temp.0.join("v1.2.zip"));
    }
}
