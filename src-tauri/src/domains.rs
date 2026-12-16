//! Which domain the launcher talks to.
//!
//! Every Reality service is served under two domains with the same subdomain
//! layout: `notpumpkins.dev` (primary) and `catlabdesign.space` (backup), e.g.
//! `api.reality.notpumpkins.dev` and `api.reality.catlabdesign.space`.
//!
//! At startup (and every few minutes after) the launcher probes the primary
//! API's `/health`. If the primary does not answer with the expected JSON —
//! unreachable, or the domain lapsed and now serves a parking page — and the
//! backup does, every API call switches to the backup until the primary
//! answers again.

use once_cell::sync::Lazy;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

pub const PRIMARY_DOMAIN: &str = "notpumpkins.dev";
pub const BACKUP_DOMAIN: &str = "catlabdesign.space";

/// How long one `/health` probe may take before the domain counts as down.
const PROBE_TIMEOUT: Duration = Duration::from_secs(6);
/// How often the background task re-checks the primary domain.
const REPROBE_INTERVAL: Duration = Duration::from_secs(5 * 60);

static USE_BACKUP: AtomicBool = AtomicBool::new(false);
static PROBE_STARTED: AtomicBool = AtomicBool::new(false);
static FIRST_PROBE_DONE: AtomicBool = AtomicBool::new(false);

/// Waits (up to `max`) for the start-up probe, so a request made right after
/// launch doesn't go to a domain that is about to be switched away from.
pub async fn wait_first_probe(max: Duration) {
    let deadline = tokio::time::Instant::now() + max;
    while PROBE_STARTED.load(Ordering::SeqCst)
        && !FIRST_PROBE_DONE.load(Ordering::SeqCst)
        && tokio::time::Instant::now() < deadline
    {
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

/// The domain API calls currently go to.
pub fn active_domain() -> &'static str {
    if USE_BACKUP.load(Ordering::SeqCst) {
        BACKUP_DOMAIN
    } else {
        PRIMARY_DOMAIN
    }
}

/// `https://api.reality.<domain>` for a given domain.
pub fn api_url_for(domain: &str) -> String {
    format!("https://api.reality.{domain}")
}

/// Base URL of the Reality API on the currently active domain.
pub fn api_url() -> String {
    api_url_for(active_domain())
}

/// Formats as the API base on the active domain, so existing
/// `format!("{API_URL}/path")` call sites follow a domain switch.
#[derive(Clone, Copy)]
pub struct ApiUrl;

impl std::fmt::Display for ApiUrl {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "https://api.reality.{}", active_domain())
    }
}

pub const API_URL: ApiUrl = ApiUrl;

/// Every API base, active one first. Callers that must not fail on a single
/// domain (the update check) try them in this order.
pub fn api_urls() -> Vec<String> {
    let active = active_domain();
    let other = if active == PRIMARY_DOMAIN { BACKUP_DOMAIN } else { PRIMARY_DOMAIN };
    vec![api_url_for(active), api_url_for(other)]
}

/// Moves a URL on the inactive domain to the same subdomain on the active one,
/// in either direction. URLs saved or served with the old domain (CatSkinC
/// default, CDN links in release manifests, stored asset URLs) follow the
/// switch. Other URLs are returned unchanged.
pub fn rewrite_url(url: &str) -> String {
    let active = active_domain();
    let inactive = if active == PRIMARY_DOMAIN { BACKUP_DOMAIN } else { PRIMARY_DOMAIN };
    swap_domain(url, inactive, active)
}

/// Replaces `from` with `to` when it is the registrable domain of the URL's
/// host (the host is `from` or ends in `.from`). Path and query are kept.
fn swap_domain(url: &str, from: &str, to: &str) -> String {
    let Some(scheme_end) = url.find("://") else { return url.to_string() };
    let after = &url[scheme_end + 3..];
    let host_end = after.find(['/', '?', '#']).unwrap_or(after.len());
    let authority = &after[..host_end];
    if authority.contains('@') {
        return url.to_string();
    }
    let (host, port) = match authority.split_once(':') {
        Some((h, p)) => (h, Some(p)),
        None => (authority, None),
    };
    let lower = host.to_ascii_lowercase();
    let new_host = if lower == from {
        to.to_string()
    } else if let Some(sub) = lower.strip_suffix(&format!(".{from}")) {
        format!("{sub}.{to}")
    } else {
        return url.to_string();
    };
    let port = port.map(|p| format!(":{p}")).unwrap_or_default();
    format!("{}://{}{}{}", &url[..scheme_end], new_host, port, &after[host_end..])
}

static PROBE_CLIENT: Lazy<reqwest::Client> = Lazy::new(|| {
    reqwest::Client::builder()
        .user_agent("RealityLauncher/2.0")
        .timeout(PROBE_TIMEOUT)
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .expect("Failed to build probe client")
});

/// True when `https://api.reality.<domain>/health` answers `{"status":"ok"}`.
/// A redirect or any other body (registrar parking page) counts as down.
pub async fn probe(domain: &str) -> bool {
    let url = format!("{}/health", api_url_for(domain));
    let Ok(resp) = PROBE_CLIENT.get(&url).send().await else { return false };
    if !resp.status().is_success() {
        return false;
    }
    match resp.json::<serde_json::Value>().await {
        Ok(body) => body.get("status").and_then(|s| s.as_str()) == Some("ok"),
        Err(_) => false,
    }
}

/// Probes the primary, falling back to the backup. Returns true when the
/// active domain changed.
pub async fn refresh() -> bool {
    let before = USE_BACKUP.load(Ordering::SeqCst);
    let use_backup = if probe(PRIMARY_DOMAIN).await {
        false
    } else if probe(BACKUP_DOMAIN).await {
        true
    } else {
        // Neither answers (offline?): keep the current choice.
        before
    };
    USE_BACKUP.store(use_backup, Ordering::SeqCst);
    if use_backup != before {
        log::warn!("[Domains] API domain switched to {}", active_domain());
    }
    use_backup != before
}

/// Starts the background probe loop once. Emits `api-base-changed` with the
/// new base URL whenever the active domain changes.
pub fn start(app: tauri::AppHandle) {
    if PROBE_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        loop {
            let changed = refresh().await;
            FIRST_PROBE_DONE.store(true, Ordering::SeqCst);
            if changed {
                use tauri::Emitter;
                let _ = app.emit("api-base-changed", api_url());
            }
            tokio::time::sleep(REPROBE_INTERVAL).await;
        }
    });
}

/// Frontend: base URL of the Reality API on the active domain.
#[tauri::command]
pub fn get_api_base() -> String {
    api_url()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn swap_domain_moves_subdomains() {
        assert_eq!(
            swap_domain("https://cdn.reality.notpumpkins.dev/client/a.exe?x=1", PRIMARY_DOMAIN, BACKUP_DOMAIN),
            "https://cdn.reality.catlabdesign.space/client/a.exe?x=1"
        );
        assert_eq!(
            swap_domain("https://NotPumpkins.Dev", PRIMARY_DOMAIN, BACKUP_DOMAIN),
            "https://catlabdesign.space"
        );
        assert_eq!(
            swap_domain("https://cluster-0.notpumpkins.dev:8443/files", PRIMARY_DOMAIN, BACKUP_DOMAIN),
            "https://cluster-0.catlabdesign.space:8443/files"
        );
    }

    #[test]
    fn swap_domain_leaves_other_hosts() {
        for url in [
            "https://api.modrinth.com/v2/x",
            "https://evilnotpumpkins.dev/x",
            "https://notpumpkins.dev.evil.com/x",
            "https://a.notpumpkins.dev@evil.com/x",
            "https://api.reality.catlabdesign.space/x",
            "not a url",
        ] {
            assert_eq!(swap_domain(url, PRIMARY_DOMAIN, BACKUP_DOMAIN), url);
        }
    }

    #[test]
    fn rewrite_moves_inactive_domain_to_active() {
        // Primary active (default): old-domain URLs move to the primary.
        assert_eq!(
            rewrite_url(&format!("https://storage-skin.{BACKUP_DOMAIN}/x")),
            format!("https://storage-skin.{PRIMARY_DOMAIN}/x")
        );
        assert_eq!(
            rewrite_url(&format!("https://cdn.reality.{PRIMARY_DOMAIN}/a")),
            format!("https://cdn.reality.{PRIMARY_DOMAIN}/a")
        );
        assert_eq!(rewrite_url("https://api.modrinth.com/x"), "https://api.modrinth.com/x");
    }

    #[test]
    fn api_urls_lists_both_domains() {
        let urls = api_urls();
        assert_eq!(urls.len(), 2);
        assert!(urls.contains(&"https://api.reality.catlabdesign.space".to_string()));
        assert!(urls.contains(&"https://api.reality.notpumpkins.dev".to_string()));
    }
}
