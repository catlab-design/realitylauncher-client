use crate::http_client::RealityApi;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Read;
use std::path::PathBuf;
use std::sync::atomic::Ordering;

use crate::domains::API_URL;






pub(crate) const CANCELLED_SENTINEL: &str = "Cancelled";

#[tauri::command]
pub fn modpack_cancel_install() -> crate::cloud::SimpleResult {
    crate::op_guard::cancel_all_active();
    crate::cloud::SimpleResult {
        ok: true,
        error: None,
        message: None,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModpackFile {
    pub path: String,
    pub downloads: Vec<String>,
    pub file_size: u64,
    pub hashes: std::collections::HashMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub env: Option<std::collections::HashMap<String, String>>,
}

impl ModpackFile {
    fn wanted_on_client(&self) -> bool {
        let client = self.env.as_ref().and_then(|env| env.get("client"));
        client.map(String::as_str) != Some("unsupported")
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MrpackIndex {
    pub format_version: i32,
    pub game: String,
    pub version_id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    pub files: Vec<ModpackFile>,
    pub dependencies: std::collections::HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CfModLoader {
    pub id: String,
    pub primary: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CfMinecraft {
    pub version: String,
    pub mod_loaders: Option<Vec<CfModLoader>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CfFileEntry {
    // CurseForge's manifest.json uses uppercase `projectID`/`fileID`, which the
    // struct's camelCase rule (projectId/fileId) does NOT match — deserializing
    // failed with "missing field projectId". Pin the real CF keys explicitly.
    #[serde(rename = "projectID")]
    pub project_id: i32,
    #[serde(rename = "fileID")]
    pub file_id: i32,
    pub required: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CfManifest {
    pub minecraft: CfMinecraft,
    pub manifest_type: String,
    pub manifest_version: i32,
    pub name: String,
    pub version: Option<String>,
    pub author: Option<String>,
    pub files: Vec<CfFileEntry>,
    pub overrides: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModpackInstallResult {
    pub ok: bool,
    pub instance_id: Option<String>,
    
    
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instance: Option<crate::instances::GameInstance>,
    pub name: Option<String>,
    pub error: Option<String>,
    
    
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub failed_files: Vec<String>,
}

impl ModpackInstallResult {
    pub(crate) fn fail(error: impl Into<String>) -> Self {
        Self {
            ok: false,
            error: Some(error.into()),
            ..Default::default()
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreInstallResult {
    pub ok: bool,
    pub name: String,
    pub version: String,
    pub loaders: Vec<String>,
    pub files_count: u32,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileTreeNode {
    pub name: String,
    pub path: String,
    #[serde(rename = "type")]
    pub node_type: &'static str, // "directory" | "file" — matches FileSelectionTree.tsx's FileNode
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<FileTreeNode>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstancesListFilesResult {
    pub ok: bool,
    pub files: Option<Vec<FileTreeNode>>,
    pub error: Option<String>,
}




const EXPORT_TREE_SKIP_DIRS: &[&str] = &[
    "saves", "logs", "crash-reports", "screenshots", ".mixin.out", ".fabric",
    "versions", "libraries", "natives", "assets", "essential",
];
const EXPORT_TREE_MAX_DEPTH: u32 = 10;
const EXPORT_TREE_MAX_ENTRIES: usize = 5000;

fn build_file_tree(
    dir: &std::path::Path,
    relative_prefix: &str,
    depth: u32,
    budget: &mut usize,
) -> Vec<FileTreeNode> {
    let mut entries = Vec::new();
    if depth > EXPORT_TREE_MAX_DEPTH || *budget == 0 {
        return entries;
    }

    let Ok(read_dir) = fs::read_dir(dir) else { return entries };
    for entry in read_dir.flatten() {
        if *budget == 0 {
            break;
        }
        let path = entry.path();
        let file_name = entry.file_name().to_string_lossy().to_string();
        if file_name.starts_with('.') {
            continue;
        }
        let is_dir = path.is_dir();
        if is_dir && EXPORT_TREE_SKIP_DIRS.contains(&file_name.as_str()) {
            continue;
        }

        let relative = if relative_prefix.is_empty() {
            file_name.clone()
        } else {
            format!("{relative_prefix}/{file_name}")
        };

        *budget -= 1;
        if is_dir {
            let children = build_file_tree(&path, &relative, depth + 1, budget);
            entries.push(FileTreeNode {
                name: file_name,
                path: relative,
                node_type: "directory",
                size: None,
                children: Some(children),
            });
        } else {
            let size = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
            entries.push(FileTreeNode {
                name: file_name,
                path: relative,
                node_type: "file",
                size: Some(size),
                children: None,
            });
        }
    }

    entries.sort_by(|a, b| {
        (b.node_type == "directory")
            .cmp(&(a.node_type == "directory"))
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    entries
}

#[tauri::command]
pub async fn modpack_install(app: tauri::AppHandle, file_path: String) -> ModpackInstallResult {
    let _guard = match crate::op_guard::OperationGuard::try_shared() {
        Some(g) => g,
        None => return ModpackInstallResult::fail("Another operation (install or folder migration) is in progress. Try again when it finishes.".to_string()),
    };
    let path = std::path::Path::new(&file_path);
    if !path.exists() {
        return ModpackInstallResult::fail("File not found".to_string());
    }

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    match ext.as_str() {
        "rlpack" => crate::rlpack::install(&app, &file_path).await,
        "mrpack" => install_mrpack(&app, &file_path).await,
        "zip" if is_prism_zip(&file_path) => install_prism_instance(&app, &file_path).await,
        "zip" => install_cf_modpack(&app, &file_path).await,
        _ => ModpackInstallResult::fail(format!("Unsupported modpack format: .{ext}")),
    }
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct InstallProgress {
    stage: String,
    message: String,
    percent: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    current: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    total: Option<u32>,
}

pub(crate) fn emit_progress(app: &tauri::AppHandle, stage: &str, message: &str, percent: u32) {
    emit_progress_counted(app, stage, message, percent, None, None);
}




pub(crate) fn emit_progress_counted(
    app: &tauri::AppHandle,
    stage: &str,
    message: &str,
    percent: u32,
    current: Option<u32>,
    total: Option<u32>,
) {
    use tauri::Emitter;
    let _ = app.emit(
        "modpack-install-progress",
        InstallProgress {
            stage: stage.to_string(),
            message: message.to_string(),
            percent,
            current,
            total,
        },
    );
}




fn verify_hashes(
    bytes: &[u8],
    hashes: &std::collections::HashMap<String, String>,
) -> Result<(), String> {
    if let Some(expected) = hashes.get("sha1") {
        use sha1::{Digest, Sha1};
        let got = hex::encode(Sha1::digest(bytes));
        if !got.eq_ignore_ascii_case(expected) {
            return Err(format!("sha1 mismatch (expected {expected}, got {got})"));
        }
    } else if let Some(expected) = hashes.get("sha256") {
        use sha2::{Digest, Sha256};
        let got = hex::encode(Sha256::digest(bytes));
        if !got.eq_ignore_ascii_case(expected) {
            return Err("sha256 mismatch".to_string());
        }
    } else if let Some(expected) = hashes.get("sha512") {
        use sha2::{Digest, Sha512};
        let got = hex::encode(Sha512::digest(bytes));
        if !got.eq_ignore_ascii_case(expected) {
            return Err("sha512 mismatch".to_string());
        }
    }
    Ok(())
}




fn local_file_matches(target: &std::path::Path, mod_file: &ModpackFile) -> bool {
    let Ok(meta) = target.metadata() else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    if mod_file.file_size > 0 && meta.len() != mod_file.file_size {
        return false;
    }
    if mod_file.hashes.is_empty() {
        
        return mod_file.file_size > 0;
    }
    let Ok(bytes) = fs::read(target) else {
        return false;
    };
    verify_hashes(&bytes, &mod_file.hashes).is_ok()
}

async fn download_mrpack_file(
    client: &reqwest::Client,
    mod_file: &ModpackFile,
    instance_dir: &std::path::Path,
) -> Result<(), String> {
    use sha1::Digest as Sha1Digest;
    use std::io::Write;

    let target = safe_instance_path(instance_dir, &mod_file.path)
        .map(crate::cloud::honor_disabled)
        .ok_or("Unsafe file path")?;
    if local_file_matches(&target, mod_file) {
        return Ok(());
    }

    let url = mod_file
        .downloads
        .iter()
        .find(|u| u.starts_with("http"))
        .ok_or("No download URL")?;
    let resp = client
        .get(url)
        .header("User-Agent", "RealityLauncher/2.0")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }

    let tmp_path = target.with_extension("tmp");
    if tmp_path.exists() {
        let _ = std::fs::remove_file(&tmp_path);
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).ok();
    }

    let mut file = std::fs::File::create(&tmp_path).map_err(|e| e.to_string())?;
    let mut stream = resp.bytes_stream();
    let is_jar = mod_file.path.ends_with(".jar");
    let mut hash_algo = if let Some(s) = mod_file.hashes.get("sha1") {
        Some((HashState::Sha1(sha1::Sha1::new()), s.clone()))
    } else if let Some(s) = mod_file.hashes.get("sha256") {
        Some((HashState::Sha256(sha2::Sha256::new()), s.clone()))
    } else if let Some(s) = mod_file.hashes.get("sha512") {
        Some((HashState::Sha512(sha2::Sha512::new()), s.clone()))
    } else {
        None
    };

    use futures_util::StreamExt;
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| e.to_string())?;
        file.write_all(&chunk).map_err(|e| e.to_string())?;
        if let Some((ref mut state, _)) = hash_algo {
            match state {
                HashState::Sha1(h) => h.update(&chunk),
                HashState::Sha256(h) => h.update(&chunk),
                HashState::Sha512(h) => h.update(&chunk),
            }
        }
    }
    drop(file);

    if let Some((state, expected)) = hash_algo {
        let actual = match state {
            HashState::Sha1(h) => hex::encode(h.finalize()),
            HashState::Sha256(h) => hex::encode(h.finalize()),
            HashState::Sha512(h) => hex::encode(h.finalize()),
        };
        if !actual.eq_ignore_ascii_case(&expected) {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(format!("hash mismatch (expected {expected}, got {actual})"));
        }
    }

    if is_jar {
        let f = std::fs::File::open(&tmp_path).map_err(|e| e.to_string())?;
        if zip::ZipArchive::new(f).is_err() {
            let _ = std::fs::remove_file(&tmp_path);
            return Err("Not a valid ZIP/JAR archive".into());
        }
    }

    if target.exists() {
        let _ = std::fs::remove_file(&target);
    }
    std::fs::rename(&tmp_path, &target).map_err(|e| e.to_string())
}

enum HashState {
    Sha1(sha1::Sha1),
    Sha256(sha2::Sha256),
    Sha512(sha2::Sha512),
}


fn parse_mrpack_index(archive: &mut zip::ZipArchive<fs::File>) -> Result<MrpackIndex, String> {
    let mut entry = archive
        .by_name("modrinth.index.json")
        .map_err(|_| "Missing modrinth.index.json".to_string())?;
    let mut content = String::new();
    entry
        .read_to_string(&mut content)
        .map_err(|_| "Failed to read modrinth.index.json".to_string())?;
    serde_json::from_str::<MrpackIndex>(&content).map_err(|e| e.to_string())
}









/// Files of a pack that did not make it, as (name, error).
struct MrpackFailures {
    downloads: Vec<(String, String)>,
    overrides: Vec<(String, String)>,
}

fn names(failed: Vec<(String, String)>) -> impl Iterator<Item = String> {
    failed.into_iter().map(|(name, _)| name)
}

async fn apply_mrpack_to_dir(
    app: &tauri::AppHandle,
    archive: &mut zip::ZipArchive<fs::File>,
    index: &MrpackIndex,
    target_dir: &std::path::Path,
    cancel: &std::sync::atomic::AtomicBool,
) -> MrpackFailures {
    use futures_util::StreamExt;
    use std::sync::atomic::{AtomicUsize, Ordering};

    let client = crate::http_client::HTTP_CLIENT.clone();
    let total = index.files.len();
    let done = AtomicUsize::new(0);
    let target_dir_owned = target_dir.to_path_buf();

    
    
    
    
    
    
    
    
    
    let failed: Vec<(String, String)> = futures_util::stream::iter(index.files.clone())
        .map(|mod_file| {
            let client = client.clone();
            let target_dir = target_dir_owned.clone();
            let done = &done;
            async move {
                let label = mod_file
                    .path
                    .rsplit('/')
                    .next()
                    .unwrap_or(&mod_file.path)
                    .to_string();
                if cancel.load(Ordering::SeqCst) {
                    return None;
                }
                let result = download_mrpack_file(&client, &mod_file, &target_dir).await;
                let n = done.fetch_add(1, Ordering::Relaxed) + 1;
                let percent = if total > 0 { ((n * 90) / total) as u32 } else { 0 };
                emit_progress_counted(
                    app,
                    "downloading",
                    &format!("({n}/{total}) {label}"),
                    percent,
                    Some(n as u32),
                    Some(total as u32),
                );
                match result {
                    Ok(()) => None,
                    Err(e) => {
                        log::warn!("[Modpack] Skipping {label}: {e}");
                        Some((label, e))
                    }
                }
            }
        })
        .buffer_unordered(6)
        .filter_map(|x| async move { x })
        .collect()
        .await;

    if cancel.load(Ordering::SeqCst) {
        emit_progress(app, "cancelled", "ยกเลิกการติดตั้ง", 0);
        return MrpackFailures { downloads: failed, overrides: Vec::new() };
    }

    
    
    emit_progress(app, "extracting", "Applying overrides...", 95);
    let mut overrides = extract_zip_folder(archive, "overrides", target_dir);
    overrides.extend(extract_zip_folder(archive, "client-overrides", target_dir));

    MrpackFailures { downloads: failed, overrides }
}




pub struct MrpackApplyReport {
    pub failed: Vec<(String, String)>,
    pub pack_mod_files: Vec<String>,
}





pub async fn install_mrpack_url_into_dir(
    app: &tauri::AppHandle,
    url: &str,
    target_dir: &std::path::Path,
    cancel: &std::sync::atomic::AtomicBool,
) -> Result<MrpackApplyReport, String> {
    // Cancellation is scoped to the caller's per-operation token — creating a
    // fresh token here would make this deep sync immune to the UI Cancel.
    let client = crate::http_client::HTTP_CLIENT.clone();
    let resp = client
        .get(url)
        .header("User-Agent", "RealityLauncher/2.0")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    // Stream the (potentially large, fully-embedded) server .mrpack in chunks
    // so Cancel is honored mid-download — reading it as one blob left cancel
    // dead until the whole pack finished downloading.
    let mut bytes: Vec<u8> = Vec::with_capacity(resp.content_length().unwrap_or(0) as usize);
    {
        use futures_util::StreamExt;
        let mut stream = resp.bytes_stream();
        while let Some(chunk) = stream.next().await {
            if cancel.load(Ordering::SeqCst) {
                return Err(CANCELLED_SENTINEL.to_string());
            }
            let chunk = chunk.map_err(|e| e.to_string())?;
            bytes.extend_from_slice(&chunk);
        }
    }

    let temp_dir = std::env::temp_dir().join("mlauncher-modpacks");
    fs::create_dir_all(&temp_dir).map_err(|e| e.to_string())?;
    let temp_path = temp_dir.join(format!("server-{}.mrpack", now_ms()));
    fs::write(&temp_path, &bytes).map_err(|e| e.to_string())?;

    let file = fs::File::open(&temp_path).map_err(|e| e.to_string())?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;
    let index = parse_mrpack_index(&mut archive)?;

    
    
    let mut pack_mod_files: Vec<String> = index
        .files
        .iter()
        .filter_map(|f| {
            let path = f.path.replace('\\', "/");
            path.strip_prefix("mods/").map(|rest| rest.to_string())
        })
        .filter(|name| !name.contains('/'))
        .collect();
    for i in 0..archive.len() {
        if let Ok(entry) = archive.by_index(i) {
            let name = entry.name().replace('\\', "/");
            for prefix in ["overrides/mods/", "client-overrides/mods/"] {
                if let Some(rest) = name.strip_prefix(prefix) {
                    if !rest.is_empty() && !rest.contains('/') {
                        pack_mod_files.push(rest.to_string());
                    }
                }
            }
        }
    }

    fs::create_dir_all(target_dir).ok();
    // A failed override only warns here: failing the sync would block the launch.
    let failed = apply_mrpack_to_dir(app, &mut archive, &index, target_dir, cancel).await.downloads;

    fs::remove_file(&temp_path).ok();

    if cancel.load(Ordering::SeqCst) {
        return Err(CANCELLED_SENTINEL.to_string());
    }

    Ok(MrpackApplyReport {
        failed,
        pack_mod_files,
    })
}

fn now_ms() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

async fn install_mrpack(app: &tauri::AppHandle, file_path: &str) -> ModpackInstallResult {
    let cancel = crate::op_guard::CancelToken::new();
    let run = || -> Result<_, String> {
        let file = fs::File::open(file_path).map_err(|e| e.to_string())?;
        let mut archive = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;
        let mut index = parse_mrpack_index(&mut archive)?;
        index.files.retain(ModpackFile::wanted_on_client);
        Ok((archive, index))
    };

    let (mut archive, index) = match run() {
        Ok(res) => res,
        Err(e) => return ModpackInstallResult::fail(e),
    };

    let game_version = index
        .dependencies
        .get("minecraft")
        .cloned()
        .unwrap_or_else(|| index.version_id.clone());
    let loader = if index.dependencies.contains_key("fabric-loader") {
        crate::instances::LoaderType::Fabric
    } else if index.dependencies.contains_key("quilt-loader") {
        crate::instances::LoaderType::Quilt
    } else if index.dependencies.contains_key("neoforge") {
        crate::instances::LoaderType::Neoforge
    } else if index.dependencies.contains_key("forge") {
        crate::instances::LoaderType::Forge
    } else {
        crate::instances::LoaderType::Vanilla
    };
    let loader_version = match loader {
        crate::instances::LoaderType::Fabric => index.dependencies.get("fabric-loader").cloned(),
        crate::instances::LoaderType::Quilt => index.dependencies.get("quilt-loader").cloned(),
        crate::instances::LoaderType::Neoforge => index.dependencies.get("neoforge").cloned(),
        crate::instances::LoaderType::Forge => index.dependencies.get("forge").cloned(),
        _ => None,
    };
    let name = index.name.clone();

    let instance =
        match crate::instances::instances_create(crate::instances::CreateInstanceOptions {
            name: name.clone(),
            minecraft_version: game_version,
            loader: Some(loader),
            loader_version,
            icon: None,
        }) {
            Ok(i) => i,
            Err(e) => return ModpackInstallResult::fail(e),
        };

    let instance_dir = crate::instances::get_instance_dir(&instance.id);
    let total = index.files.len();
    let failures = apply_mrpack_to_dir(app, &mut archive, &index, &instance_dir, cancel.flag()).await;

    if cancel.is_cancelled() {
        let _ = crate::instances::instances_delete(instance.id.clone()).await;
        return ModpackInstallResult::fail(CANCELLED_SENTINEL);
    }

    if total > 0 && failures.downloads.len() == total {
        let _ = crate::instances::instances_delete(instance.id.clone()).await;
        emit_progress(app, "error", format!("All {total} mod downloads failed").as_str(), 0);
        return ModpackInstallResult {
            ok: false,
            instance_id: None,
            instance: None,
            name: Some(name),
            error: Some(format!("All {total} mod downloads failed")),
            failed_files: names(failures.downloads).collect(),
        };
    }

    let failed: Vec<String> = names(failures.downloads).chain(names(failures.overrides)).collect();
    let message = if failed.is_empty() {
        "เสร็จสิ้น".to_string()
    } else {
        format!("เสร็จสิ้น ({} ไฟล์โหลดไม่สำเร็จ)", failed.len())
    };
    emit_progress(app, "creating", &message, 100);

    ModpackInstallResult {
        ok: true,
        instance_id: Some(instance.id.clone()),
        instance: Some(instance),
        name: Some(name),
        error: None,
        failed_files: failed,
    }
}

/// A pack file as CurseForge describes it.
struct CfFile {
    name: String,
    sha1: Option<String>,
    url: Option<String>,
}

fn parse_cf_file(body: &serde_json::Value) -> Option<CfFile> {
    let data = body.get("data")?;
    let name = crate::fs_utils::safe_file_name(data.get("fileName")?.as_str()?)?;
    let sha1 = data
        .get("hashes")
        .and_then(|h| h.as_array())
        .and_then(|hashes| hashes.iter().find(|h| h["algo"] == 1))
        .and_then(|h| h["value"].as_str());
    Some(CfFile {
        name: name.to_string(),
        sha1: sha1.map(str::to_string),
        url: data.get("downloadUrl").and_then(|u| u.as_str()).map(str::to_string),
    })
}

/// The instance folder for a pack file. `class_id` is its project's CurseForge class.
fn cf_folder(name: &str, class_id: Option<i64>) -> Option<&'static str> {
    if name.to_lowercase().ends_with(".jar") {
        return Some("mods");
    }
    match class_id? {
        6 => Some("mods"),
        12 => Some("resourcepacks"),
        6552 => Some("shaderpacks"),
        6945 => Some("datapacks"),
        _ => None,
    }
}

async fn cf_get(client: &reqwest::Client, path: &str) -> Result<serde_json::Value, String> {
    let resp = client
        .get(format!("{API_URL}/curseforge/{path}")).reality_api()
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    resp.json().await.map_err(|e| e.to_string())
}

/// Where a pack file comes from and where it goes. An error names the file
/// as well as it can: its own name once known, else its CurseForge ids.
async fn resolve_cf_file(
    client: &reqwest::Client,
    entry: &CfFileEntry,
    instance_dir: &std::path::Path,
) -> Result<crate::download::DownloadItem, (String, String)> {
    let (project, file_id) = (entry.project_id, entry.file_id);
    let unnamed = |e: String| (format!("CurseForge {project}/{file_id}"), e);
    let body = cf_get(client, &format!("file/{project}/{file_id}")).await.map_err(unnamed)?;
    let file = parse_cf_file(&body).ok_or_else(|| unnamed("No file name".into()))?;
    let named = |e: String| (file.name.clone(), e);

    let folder = match cf_folder(&file.name, None) {
        Some(folder) => folder,
        None => {
            let body = cf_get(client, &format!("project/{project}")).await.map_err(named)?;
            cf_folder(&file.name, body["data"]["classId"].as_i64())
                .ok_or_else(|| named("Unsupported file type".into()))?
        }
    };
    let url = match &file.url {
        Some(url) => url.clone(),
        None => {
            let body = cf_get(client, &format!("download/{project}/{file_id}")).await.map_err(named)?;
            let url = body["data"].as_str().ok_or_else(|| named("No download URL".into()))?;
            url.to_string()
        }
    };
    let item = crate::download::DownloadItem::new(url, instance_dir.join(folder).join(&file.name));
    Ok(match file.sha1 {
        Some(sha1) => item.with_sha1(sha1),
        None => item,
    })
}

async fn install_cf_modpack(app: &tauri::AppHandle, file_path: &str) -> ModpackInstallResult {
    let cancel = crate::op_guard::CancelToken::new();
    let run = || -> Result<_, String> {
        let file = fs::File::open(file_path).map_err(|e| e.to_string())?;
        let mut archive = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;
        let manifest = {
            let mut entry = archive
                .by_name("manifest.json")
                .map_err(|_| "Missing manifest.json".to_string())?;
            let mut content = String::new();
            entry
                .read_to_string(&mut content)
                .map_err(|_| "Failed to read manifest.json".to_string())?;
            serde_json::from_str::<CfManifest>(&content).map_err(|e| e.to_string())?
        };
        Ok((archive, manifest))
    };

    let (mut archive, manifest) = match run() {
        Ok(res) => res,
        Err(e) => return ModpackInstallResult::fail(e),
    };

    let game_version = manifest.minecraft.version.clone();
    let loader = manifest
        .minecraft
        .mod_loaders
        .as_ref()
        .and_then(|loaders| {
            loaders.first().map(|l| {
                if l.id.starts_with("neoforge") {
                    crate::instances::LoaderType::Neoforge
                } else if l.id.starts_with("forge") {
                    crate::instances::LoaderType::Forge
                } else if l.id.starts_with("fabric") {
                    crate::instances::LoaderType::Fabric
                } else if l.id.starts_with("quilt") {
                    crate::instances::LoaderType::Quilt
                } else {
                    crate::instances::LoaderType::Vanilla
                }
            })
        })
        .unwrap_or(crate::instances::LoaderType::Vanilla);
    let loader_version = manifest.minecraft.mod_loaders.as_ref().and_then(|loaders| {
        loaders.first().and_then(|l| {
            l.id.strip_prefix("neoforge-")
                .or_else(|| l.id.strip_prefix("forge-"))
                .or_else(|| l.id.strip_prefix("fabric-loader-"))
                .or_else(|| l.id.strip_prefix("fabric-"))
                .or_else(|| l.id.strip_prefix("quilt-loader-"))
                .or_else(|| l.id.strip_prefix("quilt-"))
                .map(|s| s.to_string())
        })
    });
    let name = manifest.name.clone();

    let instance =
        match crate::instances::instances_create(crate::instances::CreateInstanceOptions {
            name: name.clone(),
            minecraft_version: game_version,
            loader: Some(loader),
            loader_version,
            icon: None,
        }) {
            Ok(i) => i,
            Err(e) => return ModpackInstallResult::fail(e),
        };

    let instance_dir = crate::instances::get_instance_dir(&instance.id);

    let total = manifest.files.len();

    emit_progress(app, "resolving", "Resolving download URLs...", 0);
    let client = crate::http_client::HTTP_CLIENT.clone();
    let resolved: Vec<_> = {
        use futures_util::StreamExt;
        futures_util::stream::iter(manifest.files.clone())
            .map(|entry| {
                let (client, instance_dir) = (client.clone(), instance_dir.clone());
                async move { resolve_cf_file(&client, &entry, &instance_dir).await }
            })
            .buffer_unordered(crate::config::get_max_concurrent_downloads())
            .take_while(|_| std::future::ready(!cancel.is_cancelled()))
            .collect()
            .await
    };
    let mut items: Vec<crate::download::DownloadItem> = Vec::new();
    let mut failed: Vec<String> = Vec::new();
    for result in resolved {
        match result {
            Ok(item) => items.push(item),
            Err((name, e)) => {
                log::warn!("[Modpack] CurseForge file {name} not available: {e}");
                failed.push(name);
            }
        }
    }

    if cancel.is_cancelled() {
        let _ = crate::instances::instances_delete(instance.id.clone()).await;
        emit_progress(app, "cancelled", "ยกเลิกการติดตั้ง", 0);
        return ModpackInstallResult::fail(CANCELLED_SENTINEL);
    }

    // Phase 2: download all files concurrently
    if !items.is_empty() {
        let config = crate::download::DownloadConfig {
            concurrency: crate::config::get_max_concurrent_downloads(),
            max_retries: 2,
        };
        let result = crate::download::download_batch(
            items,
            &config,
            Some(cancel.flag_arc()),
            |current, total, _label| {
                let percent = if total > 0 {
                    ((current * 90) / total) as u32
                } else {
                    0
                };
                emit_progress_counted(
                    app,
                    "downloading",
                    &format!("({current}/{total}) mods"),
                    percent,
                    Some(current),
                    Some(total),
                );
            },
        )
        .await;
        for (label, _) in result.failed {
            failed.push(label);
        }
        for (label, _) in result.missing_on_server {
            failed.push(label);
        }
    }

    if cancel.is_cancelled() {
        let _ = crate::instances::instances_delete(instance.id.clone()).await;
        emit_progress(app, "cancelled", "ยกเลิกการติดตั้ง", 0);
        return ModpackInstallResult::fail(CANCELLED_SENTINEL);
    }

    if total > 0 && failed.len() == total {
        let _ = crate::instances::instances_delete(instance.id.clone()).await;
        emit_progress(app, "error", format!("All {total} mod downloads failed").as_str(), 0);
        return ModpackInstallResult {
            ok: false,
            instance_id: None,
            instance: None,
            name: Some(name),
            error: Some(format!("All {total} mod downloads failed")),
            failed_files: failed,
        };
    }

    
    emit_progress(app, "extracting", "Applying overrides...", 95);
    let overrides = manifest.overrides.as_deref().unwrap_or("overrides");
    failed.extend(names(extract_zip_folder(&mut archive, overrides, &instance_dir)));

    let message = if failed.is_empty() {
        "เสร็จสิ้น".to_string()
    } else {
        format!("เสร็จสิ้น ({} ไฟล์โหลดไม่สำเร็จ)", failed.len())
    };
    emit_progress(app, "creating", &message, 100);

    ModpackInstallResult {
        ok: true,
        instance_id: Some(instance.id.clone()),
        instance: Some(instance),
        name: Some(name),
        error: None,
        failed_files: failed,
    }
}


#[tauri::command]
pub async fn modpack_install_from_modrinth(
    app: tauri::AppHandle,
    version_id: String,
) -> ModpackInstallResult {
    let _guard = match crate::op_guard::OperationGuard::try_shared() {
        Some(g) => g,
        None => return ModpackInstallResult::fail("Another operation (install or folder migration) is in progress. Try again when it finishes.".to_string()),
    };
    let client = crate::http_client::HTTP_CLIENT.clone();
    let url = format!("https://api.modrinth.com/v2/version/{version_id}");

    let resp = match client
        .get(&url)
        .header("User-Agent", "RealityLauncher/2.0")
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return ModpackInstallResult::fail(e.to_string()),
    };

    if !resp.status().is_success() {
        return ModpackInstallResult::fail(format!("API error: {}", resp.status()));
    }

    let version_data: serde_json::Value = match resp.json().await {
        Ok(v) => v,
        Err(e) => return ModpackInstallResult::fail(e.to_string()),
    };

    let files = match version_data["files"].as_array() {
        Some(f) => f,
        None => return ModpackInstallResult::fail("No files found".to_string()),
    };

    let mrpack_file = files
        .iter()
        .find(|f| {
            f.get("filename")
                .and_then(|n| n.as_str())
                .map(|n| n.ends_with(".mrpack"))
                .unwrap_or(false)
        })
        .or_else(|| files.first());

    let mrpack = match mrpack_file {
        Some(f) => f,
        None => return ModpackInstallResult::fail("No downloadable file found".to_string()),
    };

    let download_url = match mrpack["url"].as_str() {
        Some(u) => u.to_string(),
        None => return ModpackInstallResult::fail("No download URL".to_string()),
    };

    let filename = mrpack["filename"]
        .as_str()
        .and_then(crate::fs_utils::safe_file_name)
        .unwrap_or("modpack.mrpack")
        .to_string();

    let temp_dir = std::env::temp_dir().join("mlauncher-modpacks");
    fs::create_dir_all(&temp_dir).ok();
    let temp_path = temp_dir.join(&filename);

    let resp = match client
        .get(&download_url)
        .header("User-Agent", "RealityLauncher/2.0")
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return ModpackInstallResult::fail(e.to_string()),
    };

    match resp.bytes().await {
        Ok(bytes) => {
            if let Err(e) = fs::write(&temp_path, &bytes) {
                return ModpackInstallResult::fail(e.to_string());
            }
        }
        Err(e) => return ModpackInstallResult::fail(e.to_string()),
    }

    let result = install_mrpack(&app, &temp_path.to_string_lossy()).await;
    fs::remove_file(&temp_path).ok();

    if result.ok {
        if let Some(ref inst_id) = result.instance_id {
            if let Some(proj_id) = version_data.get("project_id").and_then(|v| v.as_str()) {
                fetch_and_set_assets(inst_id, "modrinth", proj_id).await;
            }
        }
    }

    result
}

#[tauri::command]
pub async fn modpack_install_from_curseforge(
    app: tauri::AppHandle,
    project_id: i32,
    file_id: i32,
) -> ModpackInstallResult {
    let _guard = match crate::op_guard::OperationGuard::try_shared() {
        Some(g) => g,
        None => return ModpackInstallResult::fail("Another operation (install or folder migration) is in progress. Try again when it finishes.".to_string()),
    };
    let client = crate::http_client::HTTP_CLIENT.clone();

    let download_url = format!("{API_URL}/curseforge/download/{project_id}/{file_id}");
    let resp = match client
        .get(&download_url).reality_api()
        .header("Accept", "application/json")
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return ModpackInstallResult::fail(e.to_string()),
    };

    if !resp.status().is_success() {
        return ModpackInstallResult::fail(format!("API error: {}", resp.status()));
    }

    let data: serde_json::Value = match resp.json().await {
        Ok(d) => d,
        Err(e) => return ModpackInstallResult::fail(e.to_string()),
    };

    let actual_url = match data.get("data").and_then(|d| d.as_str()) {
        Some(u) => u.to_string(),
        None => return ModpackInstallResult::fail("No download URL".to_string()),
    };

    let temp_dir = std::env::temp_dir().join("mlauncher-modpacks");
    fs::create_dir_all(&temp_dir).ok();
    let temp_path = temp_dir.join(format!("cf_modpack_{project_id}_{file_id}.zip"));

    let resp = match client.get(&actual_url).send().await {
        Ok(r) => r,
        Err(e) => return ModpackInstallResult::fail(e.to_string()),
    };

    match resp.bytes().await {
        Ok(bytes) => {
            if let Err(e) = fs::write(&temp_path, &bytes) {
                return ModpackInstallResult::fail(e.to_string());
            }
        }
        Err(e) => return ModpackInstallResult::fail(e.to_string()),
    }

    let result = install_cf_modpack(&app, &temp_path.to_string_lossy()).await;
    fs::remove_file(&temp_path).ok();

    if result.ok {
        if let Some(ref inst_id) = result.instance_id {
            fetch_and_set_assets(inst_id, "curseforge", &project_id.to_string()).await;
        }
    }

    result
}

// ---------------------------------------------------------------------------
// Prism Launcher / MultiMC instance exports (.zip)
//
// Layout: `mmc-pack.json` + `instance.cfg` (+ `<iconKey>.png`) at the root (or inside one
// top-level folder), and the game folder as `minecraft/` (Prism) or `.minecraft/` (MultiMC).
// Mods are usually bundled; `<dir>/.index/*.pw.toml` (packwiz metadata) lists the source of
// each file, so anything not bundled is downloaded from there.
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct MmcPack {
    #[serde(default)]
    components: Vec<MmcComponent>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MmcComponent {
    uid: String,
    version: Option<String>,
    cached_version: Option<String>,
}

pub(crate) struct PrismPack {
    /// Folder holding mmc-pack.json ("" or "<folder>/").
    pub root_prefix: String,
    /// Game folder inside the zip, e.g. "minecraft/".
    pub game_prefix: String,
    pub name: String,
    pub minecraft_version: String,
    pub loader: crate::instances::LoaderType,
    pub loader_version: Option<String>,
    pub loader_uid: Option<String>,
    pub icon_key: Option<String>,
}

/// Skipped when copying the game folder: Prism metadata and per-machine leftovers.
const PRISM_SKIP_DIRS: &[&str] = &["logs/", "crash-reports/", ".cache/", "natives/"];

fn is_prism_zip(file_path: &str) -> bool {
    fs::File::open(file_path)
        .ok()
        .and_then(|f| zip::ZipArchive::new(f).ok())
        .is_some_and(|mut a| find_prism_root(&mut a).is_some())
}

/// Folder prefix of `mmc-pack.json` at the zip root or one folder deep.
fn find_prism_root<R: std::io::Read + std::io::Seek>(archive: &mut zip::ZipArchive<R>) -> Option<String> {
    (0..archive.len())
        .filter_map(|i| archive.name_for_index(i).map(str::to_string))
        .filter_map(|n| n.strip_suffix("mmc-pack.json").map(str::to_string))
        .filter(|prefix| prefix.is_empty() || (prefix.ends_with('/') && prefix.matches('/').count() == 1))
        .min_by_key(|prefix| prefix.len())
}

fn read_zip_text<R: std::io::Read + std::io::Seek>(archive: &mut zip::ZipArchive<R>, name: &str) -> Option<String> {
    let mut entry = archive.by_name(name).ok()?;
    let mut content = String::new();
    entry.read_to_string(&mut content).ok()?;
    Some(content)
}

/// `key=value` from instance.cfg (Qt INI; values may be quoted).
fn ini_value(content: &str, key: &str) -> Option<String> {
    content.lines().find_map(|line| {
        let (k, v) = line.split_once('=')?;
        (k.trim() == key).then(|| v.trim().trim_matches('"').to_string()).filter(|v| !v.is_empty())
    })
}

pub(crate) fn read_prism_pack<R: std::io::Read + std::io::Seek>(
    archive: &mut zip::ZipArchive<R>,
    file_path: &str,
) -> Result<PrismPack, String> {
    let root_prefix = find_prism_root(archive).ok_or("Missing mmc-pack.json")?;
    let pack: MmcPack = serde_json::from_str(
        &read_zip_text(archive, &format!("{root_prefix}mmc-pack.json")).ok_or("Failed to read mmc-pack.json")?,
    )
    .map_err(|e| format!("Invalid mmc-pack.json: {e}"))?;
    let cfg = read_zip_text(archive, &format!("{root_prefix}instance.cfg")).unwrap_or_default();

    let version_of = |uid: &str| {
        pack.components
            .iter()
            .find(|c| c.uid == uid)
            .and_then(|c| c.version.clone().or_else(|| c.cached_version.clone()))
    };
    let minecraft_version = version_of("net.minecraft").ok_or("mmc-pack.json has no Minecraft version")?;
    use crate::instances::LoaderType;
    let (loader, loader_uid) = [
        (LoaderType::Neoforge, "net.neoforged"),
        (LoaderType::Forge, "net.minecraftforge"),
        (LoaderType::Fabric, "net.fabricmc.fabric-loader"),
        (LoaderType::Quilt, "org.quiltmc.quilt-loader"),
    ]
    .into_iter()
    .find(|(_, uid)| version_of(uid).is_some())
    .map(|(l, uid)| (l, Some(uid)))
    .unwrap_or((LoaderType::Vanilla, None));
    let loader_version = loader_uid.and_then(version_of);

    let has_dir = |archive: &mut zip::ZipArchive<R>, dir: &str| {
        (0..archive.len()).any(|i| archive.name_for_index(i).is_some_and(|n| n.starts_with(dir)))
    };
    let game_prefix = [".minecraft/", "minecraft/"]
        .into_iter()
        .map(|d| format!("{root_prefix}{d}"))
        .find(|d| has_dir(archive, d))
        .unwrap_or_else(|| format!("{root_prefix}minecraft/"));

    let name = ini_value(&cfg, "name").unwrap_or_else(|| {
        std::path::Path::new(file_path)
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "Prism Instance".to_string())
    });

    Ok(PrismPack {
        root_prefix,
        game_prefix,
        name,
        minecraft_version,
        loader,
        loader_version,
        loader_uid: loader_uid.map(str::to_string),
        icon_key: ini_value(&cfg, "iconKey"),
    })
}

/// One `*.pw.toml` entry: where `<dir>/<filename>` comes from.
struct PackwizFile {
    dir: String,
    filename: String,
    url: String,
    hash_format: Option<String>,
    hash: Option<String>,
}

/// Minimal packwiz TOML reader: top-level `filename` and the `[download]` table.
fn parse_packwiz_toml(dir: &str, content: &str) -> Option<PackwizFile> {
    let mut section = String::new();
    let (mut filename, mut url, mut hash, mut hash_format, mut mode) = (None, None, None, None, None);
    for line in content.lines() {
        let line = line.trim();
        if line.starts_with('[') {
            section = line.trim_matches(|c| c == '[' || c == ']').to_string();
            continue;
        }
        let Some((k, v)) = line.split_once('=') else { continue };
        let v = v.trim().trim_matches(|c| c == '\'' || c == '"').to_string();
        match (section.as_str(), k.trim()) {
            ("", "filename") => filename = Some(v),
            ("download", "url") => url = Some(v),
            ("download", "hash") => hash = Some(v),
            ("download", "hash-format") => hash_format = Some(v),
            ("download", "mode") => mode = Some(v),
            _ => {}
        }
    }
    // "metadata:curseforge" entries have no direct URL.
    if mode.as_deref().is_some_and(|m| !m.is_empty() && m != "url") {
        return None;
    }
    Some(PackwizFile { dir: dir.to_string(), filename: filename?, url: url?, hash_format, hash })
}

struct PrismExtractResult {
    packwiz: Vec<PackwizFile>,
}

/// Streams the game folder into the instance (no whole-file buffering: exports reach GBs).
fn extract_prism_game_dir(
    app: &tauri::AppHandle,
    archive: &mut zip::ZipArchive<fs::File>,
    pack: &PrismPack,
    instance_dir: &std::path::Path,
    cancel: &std::sync::atomic::AtomicBool,
) -> Result<PrismExtractResult, String> {
    let entries: Vec<(usize, String)> = (0..archive.len())
        .filter_map(|i| {
            let rel = archive.name_for_index(i)?.strip_prefix(&pack.game_prefix)?.to_string();
            (!rel.is_empty()).then_some((i, rel))
        })
        .collect();
    let total_bytes: u64 = entries
        .iter()
        .filter_map(|(i, _)| archive.by_index_raw(*i).ok().map(|e| e.size()))
        .sum::<u64>()
        .max(1);

    let mut packwiz = Vec::new();
    let mut done_bytes = 0u64;
    let mut last_percent = 0u32;
    for (index, rel) in entries {
        if cancel.load(Ordering::SeqCst) {
            return Err(CANCELLED_SENTINEL.to_string());
        }
        let mut entry = archive.by_index(index).map_err(|e| e.to_string())?;
        // <dir>/.index/<name>.pw.toml: read for missing-file downloads, not copied.
        if let Some((dir, _)) = rel.split_once("/.index/") {
            if rel.ends_with(".pw.toml") && !entry.is_dir() {
                let mut content = String::new();
                if entry.read_to_string(&mut content).is_ok() {
                    packwiz.extend(parse_packwiz_toml(dir, &content));
                }
            }
            continue;
        }
        if PRISM_SKIP_DIRS.iter().any(|d| rel.starts_with(d)) {
            continue;
        }
        let Some(target) = safe_instance_path(instance_dir, &rel) else { continue };
        if entry.is_dir() {
            fs::create_dir_all(&target).ok();
            continue;
        }
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let target = crate::cloud::honor_disabled(target);
        let mut out = std::io::BufWriter::new(fs::File::create(&target).map_err(|e| format!("{rel}: {e}"))?);
        std::io::copy(&mut entry, &mut out).map_err(|e| format!("{rel}: {e}"))?;

        done_bytes += entry.size();
        let percent = 5 + ((done_bytes * 80) / total_bytes) as u32;
        if percent > last_percent {
            last_percent = percent;
            emit_progress(app, "extracting", &format!("กำลังคัดลอกไฟล์ ({}%)", (done_bytes * 100) / total_bytes), percent);
        }
    }
    Ok(PrismExtractResult { packwiz })
}

async fn install_prism_instance(app: &tauri::AppHandle, file_path: &str) -> ModpackInstallResult {
    let cancel = crate::op_guard::CancelToken::new();
    emit_progress(app, "preparing", "กำลังอ่านไฟล์ Prism...", 0);

    let opened = (|| -> Result<_, String> {
        let file = fs::File::open(file_path).map_err(|e| e.to_string())?;
        let mut archive = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;
        let pack = read_prism_pack(&mut archive, file_path)?;
        Ok((archive, pack))
    })();
    let (mut archive, pack) = match opened {
        Ok(res) => res,
        Err(e) => return ModpackInstallResult::fail(e),
    };

    let name = pack.name.clone();
    let instance = match crate::instances::instances_create(crate::instances::CreateInstanceOptions {
        name: name.clone(),
        minecraft_version: pack.minecraft_version.clone(),
        loader: Some(pack.loader.clone()),
        loader_version: pack.loader_version.clone(),
        icon: None,
    }) {
        Ok(i) => i,
        Err(e) => return ModpackInstallResult::fail(e),
    };
    let instance_dir = crate::instances::get_instance_dir(&instance.id);

    // Zip reading and file writes are blocking; keep them off the async runtime.
    let extracted = {
        let app = app.clone();
        let flag = cancel.flag_arc();
        let instance_dir = instance_dir.clone();
        tokio::task::spawn_blocking(move || {
            let result = extract_prism_game_dir(&app, &mut archive, &pack, &instance_dir, &flag);
            // The custom instance icon sits next to instance.cfg as <iconKey>.png.
            if result.is_ok() {
                if let Some(key) = pack.icon_key.as_deref() {
                    let mut bytes = Vec::new();
                    let read = archive
                        .by_name(&format!("{}{key}.png", pack.root_prefix))
                        .ok()
                        .and_then(|mut e| e.read_to_end(&mut bytes).ok());
                    if read.is_some() && !bytes.is_empty() {
                        let _ = fs::write(instance_dir.join("icon.png"), &bytes);
                    }
                }
            }
            result
        })
        .await
        .map_err(|e| e.to_string())
        .and_then(|r| r)
    };
    let extracted = match extracted {
        Ok(r) => r,
        Err(e) => {
            let _ = crate::instances::instances_delete(instance.id.clone()).await;
            if e == CANCELLED_SENTINEL {
                emit_progress(app, "cancelled", "ยกเลิกการติดตั้ง", 0);
            } else {
                emit_progress(app, "error", &e, 0);
            }
            return ModpackInstallResult::fail(e);
        }
    };

    // Files listed in .index but not bundled in the export.
    let items: Vec<crate::download::DownloadItem> = extracted
        .packwiz
        .into_iter()
        .filter_map(|f| {
            let target = safe_instance_path(&instance_dir, &format!("{}/{}", f.dir, crate::fs_utils::safe_file_name(&f.filename)?))?;
            let mut disabled = target.clone().into_os_string();
            disabled.push(".disabled");
            if target.exists() || std::path::Path::new(&disabled).exists() {
                return None;
            }
            let mut item = crate::download::DownloadItem::new(f.url, target).with_label(f.filename);
            if let (Some(format), Some(hash)) = (f.hash_format, f.hash) {
                if matches!(format.as_str(), "sha1" | "sha256" | "sha512") {
                    item.hashes.insert(format, hash);
                }
            }
            Some(item)
        })
        .collect();

    let mut failed: Vec<String> = Vec::new();
    if !items.is_empty() {
        let config = crate::download::DownloadConfig {
            concurrency: crate::config::get_max_concurrent_downloads(),
            max_retries: 2,
        };
        let result = crate::download::download_batch(items, &config, Some(cancel.flag_arc()), |current, total, _| {
            let percent = 85 + if total > 0 { (current * 14 / total) as u32 } else { 0 };
            emit_progress_counted(app, "downloading", &format!("({current}/{total}) mods"), percent, Some(current), Some(total));
        })
        .await;
        failed.extend(result.failed.into_iter().map(|(label, _)| label));
        failed.extend(result.missing_on_server.into_iter().map(|(label, _)| label));
    }

    if cancel.is_cancelled() {
        let _ = crate::instances::instances_delete(instance.id.clone()).await;
        emit_progress(app, "cancelled", "ยกเลิกการติดตั้ง", 0);
        return ModpackInstallResult::fail(CANCELLED_SENTINEL);
    }

    let message = if failed.is_empty() {
        "เสร็จสิ้น".to_string()
    } else {
        format!("เสร็จสิ้น ({} ไฟล์โหลดไม่สำเร็จ)", failed.len())
    };
    emit_progress(app, "creating", &message, 100);

    ModpackInstallResult {
        ok: true,
        instance_id: Some(instance.id.clone()),
        instance: Some(instance),
        name: Some(name),
        error: None,
        failed_files: failed,
    }
}

#[tauri::command]
pub async fn instances_pre_install(file_path: String) -> PreInstallResult {
    let path = std::path::Path::new(&file_path);
    if !path.exists() {
        return PreInstallResult {
            ok: false,
            name: String::new(),
            version: String::new(),
            loaders: Vec::new(),
            files_count: 0,
            error: Some("File not found".to_string()),
        };
    }

    let file = match fs::File::open(&file_path) {
        Ok(f) => f,
        Err(e) => {
            return PreInstallResult {
                ok: false,
                name: String::new(),
                version: String::new(),
                loaders: Vec::new(),
                files_count: 0,
                error: Some(e.to_string()),
            }
        }
    };

    let mut archive = match zip::ZipArchive::new(file) {
        Ok(a) => a,
        Err(e) => {
            return PreInstallResult {
                ok: false,
                name: String::new(),
                version: String::new(),
                loaders: Vec::new(),
                files_count: 0,
                error: Some(e.to_string()),
            }
        }
    };

    if let Ok(manifest) = crate::rlpack::read_manifest(&mut archive) {
        return PreInstallResult {
            ok: true,
            name: manifest.name,
            version: manifest.version,
            loaders: manifest.loader.map(|l| format!("{:?}", l.kind).to_lowercase()).into_iter().collect(),
            files_count: manifest.files.len() as u32,
            error: None,
        };
    }

    if let Ok(mut entry) = archive.by_name("modrinth.index.json") {
        let mut content = String::new();
        if entry.read_to_string(&mut content).is_ok() {
            if let Ok(index) = serde_json::from_str::<MrpackIndex>(&content) {
                let mut loaders = Vec::new();
                for key in index.dependencies.keys() {
                    if key != "minecraft" {
                        loaders.push(key.clone());
                    }
                }
                return PreInstallResult {
                    ok: true,
                    name: index.name,
                    version: index.version_id,
                    loaders,
                    files_count: index.files.len() as u32,
                    error: None,
                };
            }
        }
    }

    if let Ok(mut entry) = archive.by_name("manifest.json") {
        let mut content = String::new();
        if entry.read_to_string(&mut content).is_ok() {
            if let Ok(manifest) = serde_json::from_str::<CfManifest>(&content) {
                let loaders = manifest
                    .minecraft
                    .mod_loaders
                    .unwrap_or_default()
                    .into_iter()
                    .map(|l| l.id)
                    .collect();
                return PreInstallResult {
                    ok: true,
                    name: manifest.name,
                    version: manifest.minecraft.version,
                    loaders,
                    files_count: manifest.files.len() as u32,
                    error: None,
                };
            }
        }
    }

    if let Ok(pack) = read_prism_pack(&mut archive, &file_path) {
        let files_count = (0..archive.len())
            .filter_map(|i| archive.name_for_index(i))
            .filter(|n| n.starts_with(&pack.game_prefix) && n.ends_with(".jar"))
            .count() as u32;
        return PreInstallResult {
            ok: true,
            name: pack.name,
            version: pack.minecraft_version,
            loaders: pack.loader_uid.into_iter().collect(),
            files_count,
            error: None,
        };
    }

    PreInstallResult {
        ok: false,
        name: String::new(),
        version: String::new(),
        loaders: Vec::new(),
        files_count: 0,
        error: Some("Invalid modpack: no modrinth.index.json, manifest.json or mmc-pack.json found".to_string()),
    }
}






#[tauri::command]
pub fn instances_list_files(
    instance_id: String,
    sub_path: Option<String>,
) -> InstancesListFilesResult {
    let instance_dir = crate::instances::get_instance_dir(&instance_id);

    let target_dir = match sub_path.as_deref() {
        Some(sp) => instance_dir.join(sp),
        None => instance_dir,
    };

    if !target_dir.exists() || !target_dir.is_dir() {
        return InstancesListFilesResult { ok: true, files: Some(Vec::new()), error: None };
    }

    let mut budget = EXPORT_TREE_MAX_ENTRIES;
    let prefix = sub_path.as_deref().unwrap_or("").trim_end_matches('/');
    let files = build_file_tree(&target_dir, prefix, 0, &mut budget);
    InstancesListFilesResult { ok: true, files: Some(files), error: None }
}



/// The name Windows opens for `rel`: it drops a stream suffix and trailing dots and spaces.
pub(crate) fn win32_name(rel: &str) -> String {
    let plain = |part: &str| match part {
        "." | ".." => part.to_string(),
        _ => part.split(':').next().unwrap_or_default().trim_end_matches(['.', ' ']).to_string(),
    };
    rel.replace('\\', "/").split('/').map(plain).collect::<Vec<_>>().join("/")
}

/// `instance.json` (also by its short name) holds the Java path and arguments
/// the next launch runs with, so no pack may bring its own.
fn is_instance_file(rel: &str) -> bool {
    let name = win32_name(rel).to_lowercase();
    let mut parts = name.split('/').filter(|part| !part.is_empty() && *part != ".");
    let top = parts.next().unwrap_or_default();
    parts.next().is_none() && (top == "instance.json" || top.starts_with("instan~"))
}

/// Where a pack's file goes. `None` outside the instance and for `instance.json`.
pub(crate) fn safe_instance_path(base: &std::path::Path, rel: &str) -> Option<PathBuf> {
    use std::path::Component;
    if is_instance_file(rel) {
        return None;
    }
    let normalized = rel.replace('\\', "/");
    let mut out = base.to_path_buf();
    for comp in std::path::Path::new(&normalized).components() {
        match comp {
            Component::Normal(part) => out.push(part),
            Component::CurDir => {}
            _ => return None,
        }
    }
    if out == base {
        None
    } else {
        Some(out)
    }
}

/// Unpacks a folder of the pack into `target`. Returns the files that could not
/// be written, as (path, error); the others are still unpacked.
fn extract_zip_folder<T: std::io::Read + std::io::Seek>(
    archive: &mut zip::ZipArchive<T>,
    folder: &str,
    target: &std::path::Path,
) -> Vec<(String, String)> {
    let prefix = format!("{}/", folder.trim_end_matches('/'));
    let entries: Vec<(usize, String)> = (0..archive.len())
        .filter_map(|i| {
            let relative = archive.name_for_index(i)?.strip_prefix(&prefix)?;
            (!relative.is_empty()).then(|| (i, relative.to_string()))
        })
        .collect();

    let mut failed = Vec::new();
    for (index, relative) in entries {
        let Some(path) = safe_instance_path(target, &relative) else { continue };
        if let Err(e) = extract_entry(archive, index, path) {
            log::warn!("[Modpack] Could not unpack {relative}: {e}");
            failed.push((relative, e));
        }
    }
    failed
}

fn extract_entry<T: std::io::Read + std::io::Seek>(
    archive: &mut zip::ZipArchive<T>,
    index: usize,
    path: PathBuf,
) -> Result<(), String> {
    let mut entry = archive.by_index(index).map_err(|e| e.to_string())?;
    if entry.is_dir() {
        return fs::create_dir_all(&path).map_err(|e| e.to_string());
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    // A damaged entry fails halfway; the file already there must survive that.
    let target = crate::cloud::honor_disabled(path);
    let mut part = target.clone().into_os_string();
    part.push(".part");
    let part = PathBuf::from(part);
    let result = fs::File::create(&part)
        .and_then(|mut out| std::io::copy(&mut entry, &mut out))
        .and_then(|_| fs::rename(&part, &target));
    if result.is_err() {
        let _ = fs::remove_file(&part);
    }
    result.map_err(|e| e.to_string())
}

async fn fetch_and_set_assets(instance_id: &str, source: &str, project_id: &str) {
    let client = crate::http_client::HTTP_CLIENT.clone();
    let instance_dir = crate::instances::get_instance_dir(instance_id);
    let mut icon_url: Option<String> = None;
    let mut banner_url: Option<String> = None;

    if source == "modrinth" {
        let url = format!("https://api.modrinth.com/v2/project/{project_id}");
        if let Ok(resp) = client
            .get(&url)
            .header("User-Agent", "RealityLauncher/2.0")
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(project) = resp.json::<serde_json::Value>().await {
                    icon_url = project
                        .get("icon_url")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    if let Some(gallery) = project.get("gallery").and_then(|v| v.as_array()) {
                        banner_url = gallery
                            .iter()
                            .find(|item| {
                                item.get("featured")
                                    .and_then(|f| f.as_bool())
                                    .unwrap_or(false)
                            })
                            .or_else(|| gallery.first())
                            .and_then(|item| item.get("raw_url").or_else(|| item.get("url")))
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string());
                    }
                    if banner_url.is_none() {
                        banner_url = icon_url.clone();
                    }
                }
            }
        }
    } else if source == "curseforge" {
        let url = format!("{}/curseforge/project/{}", API_URL, project_id);
        if let Ok(resp) = client
            .get(&url).reality_api()
            .header("Accept", "application/json")
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(res_val) = resp.json::<serde_json::Value>().await {
                    let project = res_val.get("data").unwrap_or(&res_val);
                    icon_url = project
                        .get("logo")
                        .and_then(|l| l.get("url"))
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    if let Some(screenshots) = project.get("screenshots").and_then(|s| s.as_array())
                    {
                        banner_url = screenshots
                            .first()
                            .and_then(|s| s.get("url").or_else(|| s.get("thumbnailUrl")))
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string());
                    }
                    if banner_url.is_none() {
                        banner_url = icon_url.clone();
                    }
                }
            }
        }
    }

    if let Some(ref icon) = icon_url {
        if let Ok(resp) = client
            .get(icon)
            .header("User-Agent", "RealityLauncher/2.0")
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(bytes) = resp.bytes().await {
                    let _ = fs::write(instance_dir.join("icon.png"), &bytes);
                }
            }
        }
    }

    if let Some(ref banner) = banner_url {
        if let Ok(resp) = client
            .get(banner)
            .header("User-Agent", "RealityLauncher/2.0")
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(bytes) = resp.bytes().await {
                    use base64::Engine;
                    let base64_str = base64::engine::general_purpose::STANDARD.encode(&bytes);
                    let mime = if banner.ends_with(".jpg") || banner.ends_with(".jpeg") {
                        "image/jpeg"
                    } else if banner.ends_with(".gif") {
                        "image/gif"
                    } else if banner.ends_with(".webp") {
                        "image/webp"
                    } else {
                        "image/png"
                    };
                    let data_url = format!("data:{mime};base64,{base64_str}");

                    if let Ok(mut instances) = crate::instances::INSTANCES.lock() {
                        if let Some(instance) = instances.iter_mut().find(|i| i.id == instance_id) {
                            instance.banner = Some(data_url);
                            let meta_path = instance_dir.join("instance.json");
                            let mut save_data = instance.clone();
                            save_data.icon = None;
                            if let Ok(content) = serde_json::to_string_pretty(&save_data) {
                                let _ = fs::write(&meta_path, content);
                            }
                        }
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod prism_tests {
    use super::*;
    use std::io::Write;

    fn zip_with(files: &[(&str, &str)]) -> zip::ZipArchive<std::io::Cursor<Vec<u8>>> {
        let mut buf = std::io::Cursor::new(Vec::new());
        {
            let mut w = zip::ZipWriter::new(&mut buf);
            for (name, body) in files {
                w.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
                w.write_all(body.as_bytes()).unwrap();
            }
            w.finish().unwrap();
        }
        buf.set_position(0);
        zip::ZipArchive::new(buf).unwrap()
    }

    const MMC_PACK: &str = r#"{"components":[
        {"uid":"org.lwjgl3","version":"3.3.3"},
        {"uid":"net.minecraft","version":"1.21.1"},
        {"uid":"net.neoforged","version":"21.1.262"}],"formatVersion":1}"#;

    #[test]
    fn reads_prism_export_at_root() {
        let mut a = zip_with(&[
            ("mmc-pack.json", MMC_PACK),
            ("instance.cfg", "[General]\nname=Craft n' Fluff\niconKey=wasabi_berry\n"),
            ("minecraft/mods/a.jar", "x"),
        ]);
        let pack = read_prism_pack(&mut a, "pack.zip").unwrap();
        assert_eq!(pack.root_prefix, "");
        assert_eq!(pack.game_prefix, "minecraft/");
        assert_eq!(pack.name, "Craft n' Fluff");
        assert_eq!(pack.minecraft_version, "1.21.1");
        assert_eq!(pack.loader, crate::instances::LoaderType::Neoforge);
        assert_eq!(pack.loader_version.as_deref(), Some("21.1.262"));
        assert_eq!(pack.icon_key.as_deref(), Some("wasabi_berry"));
    }

    #[test]
    fn reads_multimc_export_in_a_folder() {
        let mut a = zip_with(&[
            ("My Pack/mmc-pack.json", r#"{"components":[{"uid":"net.minecraft","cachedVersion":"1.20.1"},{"uid":"net.fabricmc.fabric-loader","version":"0.16.9"}]}"#),
            ("My Pack/.minecraft/options.txt", ""),
        ]);
        let pack = read_prism_pack(&mut a, "x/My Pack.zip").unwrap();
        assert_eq!(pack.root_prefix, "My Pack/");
        assert_eq!(pack.game_prefix, "My Pack/.minecraft/");
        assert_eq!(pack.name, "My Pack");
        assert_eq!(pack.loader, crate::instances::LoaderType::Fabric);
    }

    #[test]
    fn ignores_deeply_nested_mmc_pack() {
        let mut a = zip_with(&[("a/b/mmc-pack.json", MMC_PACK), ("manifest.json", "{}")]);
        assert!(find_prism_root(&mut a).is_none());
    }

    #[test]
    fn curseforge_files_keep_their_name_and_go_to_their_folder() {
        let file = parse_cf_file(&serde_json::json!({"data": {
            "fileName": "Faithful 32x.zip",
            "downloadUrl": null,
            "hashes": [{"value": "md5", "algo": 2}, {"value": "abc", "algo": 1}]
        }}))
        .unwrap();
        assert_eq!((file.name.as_str(), file.sha1.as_deref(), file.url), ("Faithful 32x.zip", Some("abc"), None));
        assert!(parse_cf_file(&serde_json::json!({"data": {"fileName": "../evil.jar"}})).is_none());

        assert_eq!(cf_folder("jei.jar", None), Some("mods"));
        assert_eq!(cf_folder("old.zip", Some(6)), Some("mods"));
        assert_eq!(cf_folder("pack.zip", Some(12)), Some("resourcepacks"));
        assert_eq!(cf_folder("shader.zip", Some(6552)), Some("shaderpacks"));
        assert_eq!(cf_folder("data.zip", Some(6945)), Some("datapacks"));
        assert_eq!(cf_folder("world.zip", Some(17)), None);
        assert_eq!(cf_folder("unknown.zip", None), None);
    }

    #[test]
    fn server_only_files_are_not_wanted() {
        let file = |env: &str| -> ModpackFile {
            serde_json::from_str(&format!(r#"{{"path":"mods/a.jar","downloads":[],"fileSize":1,"hashes":{{}}{env}}}"#)).unwrap()
        };
        assert!(file("").wanted_on_client());
        assert!(file(r#","env":{"client":"optional","server":"required"}"#).wanted_on_client());
        assert!(!file(r#","env":{"client":"unsupported","server":"required"}"#).wanted_on_client());
    }

    #[test]
    fn an_override_that_cannot_be_written_is_reported_and_the_rest_still_lands() {
        let dir = std::env::temp_dir().join(format!("overrides-{}", now_ms()));
        fs::create_dir_all(dir.join("config/a.toml")).unwrap();
        let mut a = zip_with(&[("overrides/config/a.toml", "a"), ("overrides/options.txt", "b")]);
        let failed = extract_zip_folder(&mut a, "overrides", &dir);
        assert_eq!(failed.iter().map(|(name, _)| name.as_str()).collect::<Vec<_>>(), ["config/a.toml"]);
        assert_eq!(fs::read_to_string(dir.join("options.txt")).unwrap(), "b");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn parses_packwiz_url_entries_only() {
        let url = parse_packwiz_toml("mods", "filename = 'a.jar'\nname = \"A\"\n\n[download]\nhash = 'abc'\nhash-format = 'sha512'\nmode = 'url'\nurl = 'https://cdn.modrinth.com/a.jar'\n").unwrap();
        assert_eq!((url.dir.as_str(), url.filename.as_str(), url.url.as_str()), ("mods", "a.jar", "https://cdn.modrinth.com/a.jar"));
        assert_eq!((url.hash_format.as_deref(), url.hash.as_deref()), (Some("sha512"), Some("abc")));
        assert!(parse_packwiz_toml("mods", "filename = 'b.jar'\n[download]\nmode = 'metadata:curseforge'\n").is_none());
    }

    /// `REALITY_PRISM_ZIP=<path> cargo test --lib prism_real_export -- --ignored`
    #[test]
    #[ignore]
    fn prism_real_export() {
        let path = std::env::var("REALITY_PRISM_ZIP").unwrap();
        assert!(is_prism_zip(&path));
        let mut a = zip::ZipArchive::new(fs::File::open(&path).unwrap()).unwrap();
        let pack = read_prism_pack(&mut a, &path).unwrap();
        println!("{} | {} | {:?} {:?} | {} | icon {:?}", pack.name, pack.minecraft_version, pack.loader, pack.loader_version, pack.game_prefix, pack.icon_key);
    }
}

#[cfg(test)]
mod untrusted_pack_tests {
    use super::*;

    #[test]
    fn a_pack_cannot_replace_the_instance_file() {
        let base = std::path::Path::new("/i");
        for path in ["instance.json", "INSTANCE.JSON", "./instance.json", "instance.json.", "instance.json ", "instance.json::$DATA", "INSTAN~1.JSO"] {
            assert_eq!(safe_instance_path(base, path), None, "{path}");
        }
        assert!(safe_instance_path(base, "config/instance.json").is_some());
        assert!(safe_instance_path(base, "config/a b.txt").is_some());
    }

    #[test]
    fn a_damaged_override_leaves_the_old_file() {
        let dir = std::env::temp_dir().join(format!("reality-damaged-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("a.zip");
        {
            use std::io::Write;
            let mut zip = zip::ZipWriter::new(fs::File::create(&path).unwrap());
            let stored = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
            zip.start_file("overrides/config/a.txt", stored).unwrap();
            zip.write_all(b"new-content").unwrap();
            zip.finish().unwrap();
        }
        let bytes = fs::read(&path).unwrap();
        let at = bytes.windows(11).position(|w| w == b"new-content").unwrap();
        let mut damaged = bytes.clone();
        damaged[at] = b'X';
        fs::write(&path, damaged).unwrap();
        fs::create_dir_all(dir.join("config")).unwrap();
        fs::write(dir.join("config/a.txt"), "old").unwrap();

        let mut archive = zip::ZipArchive::new(fs::File::open(&path).unwrap()).unwrap();
        assert_eq!(extract_zip_folder(&mut archive, "overrides", &dir).len(), 1);
        assert_eq!(fs::read_to_string(dir.join("config/a.txt")).unwrap(), "old");
        assert_eq!(fs::read_dir(dir.join("config")).unwrap().count(), 1);
        fs::remove_dir_all(dir).unwrap();
    }
}
