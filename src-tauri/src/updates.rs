//! Tells which installed mods and packs have a newer version, for a whole list at once.
//!
//! Modrinth is asked about every file in one request by its SHA-1. Only files it does not
//! know (edited packs, folders) and CurseForge projects need a request of their own.

use futures_util::StreamExt;
use once_cell::sync::Lazy;
use serde::Deserialize;
use std::collections::HashMap;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use crate::domains::API_URL;
use crate::http_client::{RealityApi, HTTP_CLIENT};

const MODRINTH_API: &str = "https://api.modrinth.com/v2";
const CACHE_TTL: Duration = Duration::from_secs(10 * 60);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(20);
const HASHES_PER_REQUEST: usize = 100;
const PARALLEL_REQUESTS: usize = 6;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledItem {
    /// Name without `.disabled`.
    pub filename: String,
    pub world_name: Option<String>,
    pub version: Option<String>,
    pub installed_version_id: Option<String>,
    pub modrinth_project_id: Option<String>,
    pub curseforge_project_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
struct Latest {
    id: String,
    number: String,
    project_id: String,
    hashes: Vec<String>,
}

/// The newest compatible version, or `None` when nothing fits this instance.
type Lookup = Option<Latest>;

static LATEST: Lazy<Mutex<HashMap<String, (Instant, Lookup)>>> = Lazy::new(Default::default);
/// SHA-1 of packs, which `mod_meta` does not hash, by path, size and time.
static HASHES: Lazy<Mutex<HashMap<String, String>>> = Lazy::new(Default::default);

pub fn clear_cache() {
    LATEST.lock().unwrap().clear();
}

fn cached(key: &str) -> Option<Lookup> {
    let cache = LATEST.lock().unwrap();
    let (at, latest) = cache.get(key)?;
    (at.elapsed() < CACHE_TTL).then(|| latest.clone())
}

fn remember(key: String, latest: Lookup) {
    let mut cache = LATEST.lock().unwrap();
    cache.retain(|_, (at, _)| at.elapsed() < CACHE_TTL);
    cache.insert(key, (Instant::now(), latest));
}

fn text(value: &serde_json::Value) -> String {
    match value {
        serde_json::Value::String(s) => s.clone(),
        serde_json::Value::Number(n) => n.to_string(),
        _ => String::new(),
    }
}

fn modrinth_latest(version: &serde_json::Value) -> Latest {
    Latest {
        id: text(&version["id"]),
        number: text(&version["version_number"]),
        project_id: text(&version["project_id"]),
        hashes: version["files"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|f| f["hashes"]["sha1"].as_str().map(str::to_string))
            .collect(),
    }
}

fn curseforge_latest(file: &serde_json::Value) -> Latest {
    let name = text(&file["displayName"]);
    Latest {
        id: text(&file["id"]),
        number: if name.is_empty() { text(&file["fileName"]) } else { name },
        project_id: String::new(),
        hashes: Vec::new(),
    }
}

/// `v1.2.3+mc1.20` and `1.2.3` name the same release.
fn normalize_version(version: &str) -> String {
    let lower = version.to_lowercase();
    lower
        .strip_prefix('v')
        .unwrap_or(&lower)
        .split(|c: char| matches!(c, '+' | '-' | '_') || c.is_whitespace())
        .next()
        .unwrap_or_default()
        .to_string()
}

fn same_version(a: &str, b: &str) -> bool {
    let (a, b) = (normalize_version(a), normalize_version(b));
    !a.is_empty() && !b.is_empty() && (a.starts_with(&b) || b.starts_with(&a))
}

/// Compares by name, for files whose hash the site does not know.
fn outdated_by_name(item: &InstalledItem, latest: &Latest) -> bool {
    let is_latest_id = item.installed_version_id.as_deref().is_some_and(|id| id.trim() == latest.id);
    !is_latest_id && !same_version(&latest.number, item.version.as_deref().unwrap_or_default())
}

/// Compares by content. A second upload under the same version number is not an update.
fn outdated_by_hash(item: &InstalledItem, sha1: &str, latest: &Latest) -> bool {
    let same_number = item
        .version
        .as_deref()
        .is_some_and(|v| v.trim().eq_ignore_ascii_case(latest.number.trim()));
    !same_number && !latest.hashes.iter().any(|h| h == sha1)
}

/// The file on disk, switched on or off. `None` for folders and for names that leave the instance.
fn locate(instance_dir: &Path, content_type: &str, item: &InstalledItem) -> Option<PathBuf> {
    let plain = |name: &str| {
        let mut parts = Path::new(name).components();
        matches!((parts.next(), parts.next()), (Some(Component::Normal(_)), None))
    };
    let dir = match content_type {
        "mod" => instance_dir.join("mods"),
        "resourcepack" => instance_dir.join("resourcepacks"),
        "shader" => instance_dir.join("shaderpacks"),
        "datapack" => {
            let world = item.world_name.as_deref().filter(|w| plain(w))?;
            instance_dir.join("saves").join(world).join("datapacks")
        }
        _ => return None,
    };
    if !plain(&item.filename) {
        return None;
    }
    [item.filename.clone(), format!("{}.disabled", item.filename)]
        .into_iter()
        .map(|name| dir.join(name))
        .find(|path| path.is_file())
}

fn sha1_of(path: &Path) -> Option<String> {
    use sha1::Digest;
    let size = std::fs::metadata(path).ok()?.len();
    let key = crate::mod_meta::cache_key(path, size, &crate::mod_meta::mtime_iso(path));
    if let Some(hash) = crate::mod_meta::get_cached(&key).and_then(|m| m.hash) {
        return Some(hash);
    }
    if let Some(hash) = HASHES.lock().unwrap().get(&key) {
        return Some(hash.clone());
    }
    let mut file = std::fs::File::open(path).ok()?;
    let mut hasher = sha1::Sha1::new();
    let mut buffer = vec![0; 256 * 1024];
    loop {
        match file.read(&mut buffer).ok()? {
            0 => break,
            n => hasher.update(&buffer[..n]),
        }
    }
    let hash = hex::encode(hasher.finalize());
    HASHES.lock().unwrap().insert(key, hash.clone());
    Some(hash)
}

async fn json(request: reqwest::RequestBuilder) -> Result<serde_json::Value, String> {
    request
        .timeout(REQUEST_TIMEOUT)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())
}

/// Newest compatible version for each hash that Modrinth knows.
async fn latest_by_hash(
    hashes: &[String],
    loaders: &[String],
    game_versions: &[String],
) -> Result<HashMap<String, Latest>, String> {
    let body = json(HTTP_CLIENT.post(format!("{MODRINTH_API}/version_files/update")).json(
        &serde_json::json!({
            "hashes": hashes,
            "algorithm": "sha1",
            "loaders": loaders,
            "game_versions": game_versions,
        }),
    ))
    .await?;
    Ok(body
        .as_object()
        .into_iter()
        .flatten()
        .map(|(hash, version)| (hash.clone(), modrinth_latest(version)))
        .collect())
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
enum Project {
    Modrinth(String),
    Curseforge(String),
}

async fn latest_of_project(
    project: &Project,
    loaders: &[String],
    game_versions: &[String],
) -> Result<Lookup, String> {
    match project {
        Project::Modrinth(id) => {
            let mut query = vec![("include_changelog", "false".to_string())];
            for (name, values) in [("loaders", loaders), ("game_versions", game_versions)] {
                if !values.is_empty() {
                    query.push((name, serde_json::json!(values).to_string()));
                }
            }
            let url = format!("{MODRINTH_API}/project/{}/version", urlencoding::encode(id));
            let body = json(HTTP_CLIENT.get(url).query(&query)).await?;
            Ok(body.get(0).map(modrinth_latest))
        }
        Project::Curseforge(id) => {
            let mut query = vec![("pageSize", "50".to_string()), ("index", "0".to_string())];
            query.extend(game_versions.iter().map(|v| ("gameVersion", v.clone())));
            let url = format!("{API_URL}/curseforge/project/{}/files", urlencoding::encode(id));
            let body = json(HTTP_CLIENT.get(url).query(&query).reality_api()).await?;
            Ok(body["data"].get(0).map(curseforge_latest))
        }
    }
}

/// One answer per item, in the same order: whether a newer compatible version exists.
/// A failed request answers `false` and is asked again next time.
#[tauri::command]
pub async fn content_check_updates(
    instance_id: String,
    content_type: String,
    items: Vec<InstalledItem>,
    minecraft_version: Option<String>,
    loader: Option<String>,
) -> Vec<bool> {
    // Resource packs, shaders and data packs have no mod loader to match.
    let loaders: Vec<String> = loader
        .map(|l| l.to_lowercase())
        .filter(|l| content_type == "mod" && !l.is_empty() && l != "vanilla")
        .into_iter()
        .collect();
    let game_versions: Vec<String> = minecraft_version.filter(|v| !v.is_empty()).into_iter().collect();
    let scope = format!("{}|{}", loaders.join(","), game_versions.join(","));

    let instance_dir = crate::instances::get_instance_dir(&instance_id);
    let to_hash = items.clone();
    let hashes: Vec<Option<String>> = tauri::async_runtime::spawn_blocking(move || {
        to_hash
            .iter()
            .map(|item| {
                item.modrinth_project_id.as_ref()?;
                sha1_of(&locate(&instance_dir, &content_type, item)?)
            })
            .collect()
    })
    .await
    .unwrap_or_else(|_| vec![None; items.len()]);

    let hash_key = |hash: &str| format!("{scope}|hash|{hash}");
    let mut unknown: Vec<String> =
        hashes.iter().flatten().filter(|h| cached(&hash_key(h)).is_none()).cloned().collect();
    unknown.sort();
    unknown.dedup();
    for chunk in unknown.chunks(HASHES_PER_REQUEST) {
        match latest_by_hash(chunk, &loaders, &game_versions).await {
            Ok(mut found) => {
                for hash in chunk {
                    remember(hash_key(hash), found.remove(hash));
                }
            }
            Err(e) => log::warn!("[Updates] Modrinth hash lookup failed: {e}"),
        }
    }

    // The hash answer counts only for the project this file is linked to.
    let by_hash = |item: &InstalledItem, hash: &Option<String>| {
        let hash = hash.as_deref()?;
        let latest = cached(&hash_key(hash))??;
        (Some(&latest.project_id) == item.modrinth_project_id.as_ref())
            .then(|| outdated_by_hash(item, hash, &latest))
    };
    let project_of = |item: &InstalledItem| match (&item.modrinth_project_id, &item.curseforge_project_id) {
        (Some(id), _) => Some(Project::Modrinth(id.clone())),
        (None, Some(id)) => Some(Project::Curseforge(id.clone())),
        (None, None) => None,
    };
    let project_key = |project: &Project| format!("{scope}|{project:?}");

    let answers: Vec<Option<bool>> =
        items.iter().zip(&hashes).map(|(item, hash)| by_hash(item, hash)).collect();
    let missing: std::collections::HashSet<Project> = items
        .iter()
        .zip(&answers)
        .filter(|(_, answer)| answer.is_none())
        .filter_map(|(item, _)| project_of(item))
        .filter(|project| cached(&project_key(project)).is_none())
        .collect();
    futures_util::stream::iter(missing)
        .for_each_concurrent(PARALLEL_REQUESTS, |project| {
            let (loaders, game_versions, key) = (&loaders, &game_versions, project_key(&project));
            async move {
                match latest_of_project(&project, loaders, game_versions).await {
                    Ok(latest) => remember(key, latest),
                    Err(e) => log::warn!("[Updates] {project:?} lookup failed: {e}"),
                }
            }
        })
        .await;

    items
        .iter()
        .zip(answers)
        .map(|(item, answer)| {
            answer.unwrap_or_else(|| {
                project_of(item)
                    .and_then(|project| cached(&project_key(&project))?)
                    .is_some_and(|latest| outdated_by_name(item, &latest))
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(version: &str, id: Option<&str>) -> InstalledItem {
        InstalledItem {
            filename: "a.jar".into(),
            world_name: None,
            version: Some(version.into()),
            installed_version_id: id.map(Into::into),
            modrinth_project_id: Some("P".into()),
            curseforge_project_id: None,
        }
    }

    fn latest(id: &str, number: &str) -> Latest {
        Latest { id: id.into(), number: number.into(), project_id: "P".into(), hashes: vec!["aa".into()] }
    }

    #[test]
    fn updates_by_name() {
        assert!(outdated_by_name(&item("1.0", None), &latest("x", "2.0")));
        assert!(!outdated_by_name(&item("v2.0+mc1.20", None), &latest("x", "2.0")));
        assert!(!outdated_by_name(&item("odd name", Some("x")), &latest("x", "2.0")));
        assert!(outdated_by_name(&item("", Some("old")), &latest("x", "2.0")));
    }

    #[test]
    fn updates_by_hash() {
        // The name rule reads both as "mc1.20.1"; the file content tells them apart.
        let old = item("mc1.20.1-0.4.10", None);
        assert!(outdated_by_hash(&old, "bb", &latest("x", "mc1.20.1-0.5.13")));
        assert!(!outdated_by_hash(&old, "aa", &latest("x", "mc1.20.1-0.5.13")));
        assert!(!outdated_by_hash(&item("2.0", None), "bb", &latest("x", "2.0")));
    }

    #[test]
    fn updates_locate_stays_in_instance() {
        let dir = std::env::temp_dir().join(format!("rl-updates-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("mods")).unwrap();
        std::fs::write(dir.join("mods/a.jar.disabled"), b"abc").unwrap();
        std::fs::write(dir.join("secret.jar"), b"x").unwrap();
        let found = locate(&dir, "mod", &item("1", None)).unwrap();
        assert_eq!(sha1_of(&found).unwrap(), "a9993e364706816aba3e25717850c26c9cd0d89d");
        let mut outside = item("1", None);
        outside.filename = "../secret.jar".into();
        assert!(locate(&dir, "mod", &outside).is_none());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// Talks to Modrinth: `cargo test updates_live -- --ignored`.
    #[tokio::test]
    #[ignore]
    async fn updates_live() {
        let versions = [String::from("1.20.1")];
        let fabric = [String::from("fabric")];
        let project = Project::Modrinth("AANobbMI".into());
        let newest = latest_of_project(&project, &fabric, &versions).await.unwrap().unwrap();
        let sha1 = newest.hashes[0].clone();
        let found = latest_by_hash(&[sha1.clone(), "0".repeat(40)], &fabric, &versions).await.unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[&sha1], newest);
    }
}
