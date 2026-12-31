


use crate::config::get_minecraft_dir;
use base64::Engine;
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;


#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum LoaderType {
    Vanilla,
    Fabric,
    Forge,
    Neoforge,
    Quilt,
}

impl Default for LoaderType {
    fn default() -> Self {
        Self::Vanilla
    }
}


#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameInstance {
    pub id: String,
    pub name: String,
    pub icon: Option<String>,
    pub minecraft_version: String,
    pub loader: LoaderType,
    pub loader_version: Option<String>,
    pub created_at: String,
    pub last_played_at: Option<String>,
    pub total_play_time: u32, 
    pub java_path: Option<String>,
    #[serde(rename = "ramMB")]
    pub ram_mb: Option<u32>,
    pub java_arguments: Option<String>,
    /// See `jvm_preset.rs`. Absent: follow the launcher, or `java_arguments` from before presets.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub jvm_preset: Option<String>,
    pub game_directory: String,
    pub modpack_id: Option<String>,
    pub modpack_version_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cloud_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auto_update: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub banner: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub locked_mods: Option<Vec<String>>,
}


#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateInstanceOptions {
    pub name: String,
    pub minecraft_version: String,
    pub loader: Option<LoaderType>,
    pub loader_version: Option<String>,
    pub icon: Option<String>,
}


pub(crate) static INSTANCES: Lazy<Mutex<Vec<GameInstance>>> =
    Lazy::new(|| Mutex::new(load_instances_from_disk()));


pub fn get_instances_dir() -> PathBuf {
    get_minecraft_dir().join("instances")
}


pub fn get_instance_dir(id: &str) -> PathBuf {
    if is_safe_instance_id(id) {
        get_instances_dir().join(id)
    } else {
        // Never let an IPC-provided id escape the instances root (empty ids,
        // ".", "..", or ids containing path separators would otherwise
        // resolve to the instances dir itself or the minecraft dir).
        get_instances_dir().join(format!("__invalid__{}", sanitize_name(id)))
    }
}

fn is_safe_instance_id(id: &str) -> bool {
    !id.is_empty() && id != "." && id != ".." && !id.contains('/') && !id.contains('\\')
}



fn detect_image_mime(bytes: &[u8]) -> &'static str {
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        "image/webp"
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        "image/jpeg"
    } else if bytes.starts_with(&[0x47, 0x49, 0x46]) {
        "image/gif"
    } else {
        "image/png"
    }
}

fn load_instances_from_disk() -> Vec<GameInstance> {
    let instances_dir = get_instances_dir();

    if !instances_dir.exists() {
        if let Err(e) = fs::create_dir_all(&instances_dir) {
            log::warn!("[Instances] Failed to create instances dir: {}", e);
        }
        return Vec::new();
    }

    let mut instances = Vec::new();

    let Ok(entries) = fs::read_dir(&instances_dir) else {
        return instances;
    };
    for entry in entries.flatten() {
        if !entry.path().is_dir() {
            continue;
        }
        let meta_path = entry.path().join("instance.json");
        if !meta_path.exists() {
            continue;
        }
        let Ok(content) = fs::read_to_string(&meta_path) else {
            continue;
        };
        let Ok(mut instance) = serde_json::from_str::<GameInstance>(&content) else {
            continue;
        };
        instance.game_directory = entry.path().to_string_lossy().to_string();
        instance.id = entry.file_name().to_string_lossy().to_string();
        // Icon/banner URLs were saved at install time; move ones on a
        // lapsed domain to the working one (catlabdesign.space -> notpumpkins.dev).
        instance.icon = instance.icon.map(|u| crate::domains::rewrite_url(&u));
        instance.banner = instance.banner.map(|u| crate::domains::rewrite_url(&u));

        let icon_path = entry.path().join("icon.png");
        if icon_path.exists() && instance.icon.as_ref().map_or(true, |i| i.is_empty()) {
            if let Ok(icon_data) = fs::read(&icon_path) {
                let mime = detect_image_mime(&icon_data);
                let base64 = base64::engine::general_purpose::STANDARD.encode(&icon_data);
                instance.icon = Some(format!("data:{};base64,{}", mime, base64));
            }
        }

        instances.push(instance);
    }

    println!("[Instances] Loaded {} instances", instances.len());
    instances
}

fn save_instance(instance: &GameInstance) -> Result<(), String> {
    let instance_dir = get_instance_dir(&instance.id);
    fs::create_dir_all(&instance_dir).map_err(|e| e.to_string())?;

  
    let mut save_data = instance.clone();
    if let Some(ref icon) = save_data.icon {
        if icon.starts_with("data:") || icon.starts_with("file://") {
            save_data.icon = None;
        }
    }

    let meta_path = instance_dir.join("instance.json");
    let content = serde_json::to_string_pretty(&save_data).map_err(|e| e.to_string())?;
    fs::write(&meta_path, content).map_err(|e| e.to_string())?;

    Ok(())
}


fn sanitize_name(name: &str) -> String {
    name.chars()
        .filter(|c| !['<', '>', ':', '"', '/', '\\', '|', '?', '*'].contains(c))
        .collect::<String>()
        .trim()
        .chars()
        .take(100)
        .collect()
}


fn generate_unique_id(name: &str, existing: &[GameInstance]) -> String {
    let mut base = sanitize_name(name);
    if base.is_empty() || base == "." || base == ".." {
        base = "instance".to_string();
    }

    if !existing.iter().any(|i| i.id == base) {
        return base;
    }

    let mut counter = 1;
    loop {
        let candidate = format!("{}-{}", base, counter);
        if !existing.iter().any(|i| i.id == candidate) {
            return candidate;
        }
        counter += 1;
    }
}


pub fn instances_list_sync() -> Vec<GameInstance> {
    let mut instances = INSTANCES.lock().unwrap();
    *instances = load_instances_from_disk();
    instances.clone()
}

#[tauri::command]
pub async fn instances_list() -> Vec<GameInstance> {
    tokio::task::spawn_blocking(|| {
        instances_list_sync()
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
pub fn instances_get(id: String) -> Option<GameInstance> {
    let instances = INSTANCES.lock().unwrap();
    instances.iter().find(|i| i.id == id).cloned()
}


pub fn mark_played(id: &str) {
    if let Ok(mut instances) = INSTANCES.lock() {
        if let Some(instance) = instances.iter_mut().find(|i| i.id == id) {
            instance.last_played_at = Some(chrono::Utc::now().to_rfc3339());
            let _ = save_instance(instance);
        }
    }
}

#[tauri::command]
pub fn instances_create(options: CreateInstanceOptions) -> Result<GameInstance, String> {
    let mut instances = INSTANCES.lock().map_err(|e| e.to_string())?;

    let id = generate_unique_id(&options.name, &instances);
    let game_directory = get_instance_dir(&id).to_string_lossy().to_string();

    let instance = GameInstance {
        id: id.clone(),
        name: options.name,
        icon: options.icon,
        minecraft_version: options.minecraft_version,
        loader: options.loader.unwrap_or_default(),
        loader_version: options.loader_version,
        created_at: chrono::Utc::now().to_rfc3339(),
        last_played_at: None,
        total_play_time: 0,
        java_path: None,
        ram_mb: None,
        java_arguments: None,
        jvm_preset: None,
        game_directory,
        modpack_id: None,
        modpack_version_id: None,
        cloud_id: None,
        auto_update: None,
        banner: None,
        locked_mods: None,
    };

    let instance_dir = get_instance_dir(&id);
    for subdir in ["mods", "config", "saves", "resourcepacks", "shaderpacks"] {
        fs::create_dir_all(instance_dir.join(subdir)).map_err(|e| e.to_string())?;
    }

    save_instance(&instance)?;
    instances.push(instance.clone());

    println!("[Instances] Created: {} ({})", instance.name, instance.id);
    Ok(instance)
}

#[tauri::command]
pub fn instances_update(
    id: String,
    updates: serde_json::Value,
) -> Result<Option<GameInstance>, String> {
    if let Some(current) = instances_get(id.clone()) {
        let minecraft = updates
            .get("minecraftVersion")
            .and_then(|v| v.as_str())
            .unwrap_or(&current.minecraft_version);
        let loader = updates
            .get("loader")
            .and_then(|v| serde_json::from_value(v.clone()).ok())
            .unwrap_or_else(|| current.loader.clone());
        let loader_version = updates
            .get("loaderVersion")
            .and_then(|v| v.as_str())
            .or(current.loader_version.as_deref());
        crate::boost::before_version_change(&current, minecraft, &loader, loader_version)?;
    }

    let mut instances = INSTANCES.lock().map_err(|e| e.to_string())?;

    if let Some(instance) = instances.iter_mut().find(|i| i.id == id) {
        if let Some(name) = updates.get("name").and_then(|v| v.as_str()) {
            instance.name = name.to_string();
        }
        if let Some(loader) = updates.get("loader").and_then(|v| v.as_str()) {
            instance.loader = match loader {
                "vanilla" => LoaderType::Vanilla,
                "fabric" => LoaderType::Fabric,
                "forge" => LoaderType::Forge,
                "neoforge" => LoaderType::Neoforge,
                "quilt" => LoaderType::Quilt,
                _ => instance.loader.clone(),
            };
        }
        if let Some(version) = updates.get("minecraftVersion").and_then(|v| v.as_str()) {
            instance.minecraft_version = version.to_string();
        }
        if let Some(cloud_id) = updates.get("cloudId").and_then(|v| v.as_str()) {
            instance.cloud_id = Some(cloud_id.to_string());
        }
        if let Some(banner) = updates.get("banner") {
            if banner.is_null() {
                instance.banner = None;
            } else if let Some(s) = banner.as_str() {
                instance.banner = Some(s.to_string());
            }
        }
        if let Some(icon) = updates.get("icon").and_then(|v| v.as_str()) {
            instance.icon = Some(icon.to_string());
        }
        if let Some(auto_update) = updates.get("autoUpdate").and_then(|v| v.as_bool()) {
            instance.auto_update = Some(auto_update);
        }
        if let Some(mods) = updates.get("lockedMods").and_then(|v| v.as_array()) {
            instance.locked_mods = Some(
                mods.iter()
                    .filter_map(|v| v.as_str().map(|s| s.to_string()))
                    .collect(),
            );
        }
        if let Some(ver) = updates.get("loaderVersion").and_then(|v| v.as_str()) {
            instance.loader_version = Some(ver.to_string());
        }
        if let Some(path) = updates.get("javaPath").and_then(|v| v.as_str()) {
            instance.java_path = Some(path.to_string());
        }
        if let Some(args) = updates.get("javaArguments").and_then(|v| v.as_str()) {
            instance.java_arguments = Some(args.to_string());
        }
        match updates.get("jvmPreset") {
            Some(serde_json::Value::String(preset)) => instance.jvm_preset = Some(preset.clone()),
            // Back to the launcher's choice; leftover arguments would win over it.
            Some(serde_json::Value::Null) => {
                instance.jvm_preset = None;
                instance.java_arguments = None;
            }
            _ => {}
        }
        if let Some(mb) = updates.get("ramMB").and_then(|v| v.as_u64()) {
            instance.ram_mb = Some(mb as u32);
        }

        save_instance(instance)?;
        return Ok(Some(instance.clone()));
    }

    Ok(None)
}

#[tauri::command]
pub async fn instances_delete(id: String) -> Result<bool, String> {
    let _guard = match crate::op_guard::OperationGuard::try_shared() {
        Some(g) => g,
        None => {
            return Err(
                "A folder migration or another operation is in progress. Try again when it finishes.".to_string(),
            )
        }
    };

    if crate::launcher::is_game_running(Some(id.clone())) {
        return Err("Cannot delete an instance while a game is running from it".to_string());
    }

    let existed = {
        let mut instances = INSTANCES.lock().map_err(|e| e.to_string())?;
        match instances.iter().position(|i| i.id == id) {
            Some(pos) => {
                let instance = instances.remove(pos);
                println!("[Instances] Deleted: {} ({})", instance.name, id);
                true
            }
            None => false,
        }
    };

    if !existed {
        return Ok(false);
    }

    let dir = get_instance_dir(&id);
    if dir.exists() {
        tauri::async_runtime::spawn_blocking(move || fs::remove_dir_all(&dir))
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?;
    }

    Ok(true)
}

#[tauri::command(async)]
pub fn instances_duplicate(id: String) -> Result<Option<GameInstance>, String> {
    let _guard = match crate::op_guard::OperationGuard::try_shared() {
        Some(g) => g,
        None => {
            return Err(
                "A folder migration or another operation is in progress. Try again when it finishes.".to_string(),
            )
        }
    };

    let instances = INSTANCES.lock().map_err(|e| e.to_string())?;

    let source = instances.iter().find(|i| i.id == id).cloned();
    drop(instances);

    if let Some(source) = source {
        let new_instance = instances_create(CreateInstanceOptions {
            name: format!("{} (Copy)", source.name),
            minecraft_version: source.minecraft_version,
            loader: Some(source.loader),
            loader_version: source.loader_version,
            icon: source.icon,
        })?;

        let source_dir = get_instance_dir(&id);
        let dest_dir = get_instance_dir(&new_instance.id);

        for dir in ["mods", "config", "resourcepacks", "shaderpacks", "saves"] {
            let src = source_dir.join(dir);
            let dst = dest_dir.join(dir);
            if src.exists() && copy_dir_recursive(&src, &dst).is_ok() && dir == "mods" {
                crate::boost::copy_record(&source_dir, &dest_dir);
            }
        }

        for file in ["options.txt", "servers.dat"] {
            let src = source_dir.join(file);
            let dst = dest_dir.join(file);
            if src.exists() {
                fs::copy(&src, &dst).ok();
            }
        }

        return Ok(Some(new_instance));
    }

    Ok(None)
}

#[tauri::command]
pub fn instances_set_icon(id: String, icon_data: String) -> crate::cloud::SimpleResult {
    let icon_path = get_instance_dir(&id).join("icon.png");

    let result: Result<(), String> = (|| {
        if icon_data.starts_with("data:image") {
            let base64_data = icon_data.split(',').nth(1).ok_or("Invalid icon data")?;
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(base64_data)
                .map_err(|e| e.to_string())?;
            fs::write(&icon_path, bytes).map_err(|e| e.to_string())?;
        }
        Ok(())
    })();

    match result {
        Ok(()) => crate::cloud::SimpleResult {
            ok: true,
            error: None,
            message: None,
        },
        Err(e) => crate::cloud::SimpleResult {
            ok: false,
            error: Some(e),
            message: None,
        },
    }
}

/// Copy directory recursively
pub(crate) fn copy_dir_recursive(src: &PathBuf, dst: &PathBuf) -> Result<(), std::io::Error> {
    copy_dir_recursive_with_progress(src, dst, &[], None, &|| false, &mut |_| {})
}

/// Copy directory recursively with byte-count progress reporting.
///
/// `skip_root` names are excluded at the top level of `src` only (used to keep
/// stale `config.json` copies out of a migrated game folder). `cancelled` is
/// polled between files and aborts with `Interrupted` when it returns true.
/// When `total` is `Some`, `progress` receives the cumulative bytes copied so
/// far.
pub(crate) fn copy_dir_recursive_with_progress(
    src: &Path,
    dst: &Path,
    skip_root: &[&str],
    total: Option<u64>,
    cancelled: &dyn Fn() -> bool,
    progress: &mut dyn FnMut(u64),
) -> Result<(), std::io::Error> {
    let root_skip: Vec<&std::ffi::OsStr> =
        skip_root.iter().map(std::ffi::OsStr::new).collect();
    let mut counter = 0u64;
    copy_dir_recursive_inner(src, dst, &root_skip, &mut counter, cancelled, progress)?;
    if let Some(t) = total {
        progress(t);
    }
    Ok(())
}

fn copy_dir_recursive_inner(
    src: &Path,
    dst: &Path,
    root_skip: &[&std::ffi::OsStr],
    counter: &mut u64,
    cancelled: &dyn Fn() -> bool,
    progress: &mut dyn FnMut(u64),
) -> Result<(), std::io::Error> {
    fs::create_dir_all(dst)?;

    let entries = fs::read_dir(src)?;
    for entry in entries {
        if cancelled() {
            return Err(std::io::Error::new(
                std::io::ErrorKind::Interrupted,
                "copy cancelled",
            ));
        }
        let entry = entry?;
        if root_skip.contains(&entry.file_name().as_os_str()) {
            continue;
        }
        let src_path = entry.path();
        let dst_path = dst.join(entry.file_name());

        if src_path.is_dir() {
            copy_dir_recursive_inner(&src_path, &dst_path, &[], counter, cancelled, progress)?;
        } else {
            fs::copy(&src_path, &dst_path)?;
            *counter += entry.metadata()?.len();
            progress(*counter);
        }
    }
    Ok(())
}

/// Total size in bytes of every file under `path`.
pub(crate) fn dir_size(path: &Path) -> Result<u64, std::io::Error> {
    let mut total = 0u64;
    let entries = fs::read_dir(path)?;
    for entry in entries {
        let entry = entry?;
        let p = entry.path();
        if p.is_dir() {
            total += dir_size(&p)?;
        } else {
            total += entry.metadata()?.len();
        }
    }
    Ok(total)
}
