//! Reality Pack (`.rlpack`): the launcher's own pack format, described in `docs/rlpack.md`.

use crate::export::{never_exported, Entries, Link, PackInfo, Source};
use crate::instances::{get_instance_dir, GameInstance, LoaderType};
use crate::modpack::{
    emit_progress, emit_progress_counted, safe_instance_path, win32_name, ModpackInstallResult, CANCELLED_SENTINEL,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::io::{Read, Seek, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

pub(crate) const MANIFEST: &str = "rlpack.json";
const FORMAT_VERSION: u32 = 1;
const FILES: &str = "files/";
/// Most that is read into memory for the manifest, the icon or the banner.
const MAX_INLINE: u64 = 32 * 1024 * 1024;

/// New optional fields may be added without raising `format_version`; readers skip ones they don't know.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Manifest {
    pub format_version: u32,
    pub name: String,
    #[serde(default)]
    pub version: String,
    pub minecraft: String,
    #[serde(default)]
    pub loader: Option<Loader>,
    /// Archive name of the icon.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    icon: Option<String>,
    /// Archive name of the banner, or an https link.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    banner: Option<String>,
    #[serde(default)]
    settings: Settings,
    pub files: Vec<PackFile>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct Loader {
    #[serde(rename = "type")]
    pub kind: LoaderType,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Settings {
    #[serde(rename = "ramMB", skip_serializing_if = "Option::is_none")]
    ram_mb: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    jvm_preset: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    locked_mods: Vec<String>,
}

/// Stored in the archive as `files/<path>`, or fetched from `downloads`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct PackFile {
    pub path: String,
    size: u64,
    sha512: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    downloads: Vec<String>,
}

fn file_name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

/// What the maker chose for this instance. Java paths and typed arguments stay
/// behind: they belong to one PC, and arguments can run anything.
fn settings_of(instance: &GameInstance, files: &BTreeMap<String, PathBuf>) -> Settings {
    let plain = |name: &str| name.trim_end_matches(".disabled").to_string();
    let packed: Vec<String> =
        files.keys().filter(|rel| rel.starts_with("mods/")).map(|rel| plain(file_name(rel))).collect();
    Settings {
        ram_mb: instance.ram_mb,
        jvm_preset: instance.jvm_preset.clone().filter(|name| crate::jvm_preset::is_built_in(name)),
        locked_mods: instance
            .locked_mods
            .iter()
            .flatten()
            .filter(|name| packed.contains(&plain(name)))
            .cloned()
            .collect(),
    }
}

fn decode_image(url: &str) -> Option<(&'static str, Vec<u8>)> {
    let (kind, data) = url.strip_prefix("data:image/")?.split_once(";base64,")?;
    let extension = match kind {
        "png" => "png",
        "jpeg" | "jpg" => "jpg",
        "webp" => "webp",
        "gif" => "gif",
        _ => return None,
    };
    Some((extension, STANDARD.decode(data).ok()?))
}

/// `hashes` holds the SHA-512 of every file. Returns the entries and how many files are links.
pub(crate) fn entries(
    info: PackInfo,
    instance: &GameInstance,
    files: BTreeMap<String, PathBuf>,
    hashes: &BTreeMap<String, String>,
    links: &HashMap<String, Link>,
) -> Result<(Entries, usize), String> {
    let mut entries: Entries = Vec::new();
    let icon = info.icon.map(|bytes| {
        entries.push(("icon.png".into(), Source::Bytes(bytes)));
        "icon.png".to_string()
    });
    let banner = instance.banner.as_deref().and_then(|banner| match decode_image(banner) {
        Some((extension, bytes)) => {
            let name = format!("banner.{extension}");
            entries.push((name.clone(), Source::Bytes(bytes)));
            Some(name)
        }
        None => banner.starts_with("https://").then(|| banner.to_string()),
    });
    let settings = settings_of(instance, &files);

    let mut listed = Vec::with_capacity(files.len());
    let mut linked = 0;
    for (rel, path) in files {
        let sha512 = hashes.get(&rel).ok_or_else(|| format!("{rel}: no hash"))?.clone();
        let (size, downloads) = match links.get(&sha512) {
            Some(link) => {
                linked += 1;
                (link.size, vec![link.url.clone()])
            }
            None => {
                let size = std::fs::metadata(&path).map_err(|e| format!("{rel}: {e}"))?.len();
                entries.push((format!("{FILES}{rel}"), Source::File(path)));
                (size, Vec::new())
            }
        };
        listed.push(PackFile { path: rel, size, sha512, downloads });
    }

    let manifest = Manifest {
        format_version: FORMAT_VERSION,
        name: info.name,
        version: info.version,
        minecraft: info.minecraft,
        loader: (info.loader != LoaderType::Vanilla)
            .then_some(Loader { kind: info.loader, version: info.loader_version }),
        icon,
        banner,
        settings,
        files: listed,
    };
    let manifest = serde_json::to_vec_pretty(&manifest).map_err(|e| e.to_string())?;
    if manifest.len() as u64 > MAX_INLINE {
        return Err("Too many files for one pack".into());
    }
    entries.insert(0, (MANIFEST.into(), Source::Bytes(manifest)));
    Ok((entries, linked))
}

fn read_small<R: Read + Seek>(archive: &mut zip::ZipArchive<R>, name: &str) -> Option<Vec<u8>> {
    let entry = archive.by_name(name).ok()?;
    let mut bytes = Vec::new();
    entry.take(MAX_INLINE + 1).read_to_end(&mut bytes).ok()?;
    (bytes.len() as u64 <= MAX_INLINE).then_some(bytes)
}

/// Fails with `pack-too-new` for a format this launcher doesn't know, else `invalid-pack`.
pub(crate) fn read_manifest<R: Read + Seek>(archive: &mut zip::ZipArchive<R>) -> Result<Manifest, String> {
    let bytes = read_small(archive, MANIFEST).ok_or("invalid-pack")?;
    let json: serde_json::Value = serde_json::from_slice(&bytes).map_err(|_| "invalid-pack")?;
    // Looked at first: a later format may not parse as this one.
    match json["formatVersion"].as_u64() {
        Some(version) if version > u64::from(FORMAT_VERSION) => return Err("pack-too-new".into()),
        Some(1..) => {}
        _ => return Err("invalid-pack".into()),
    }
    serde_json::from_value(json).map_err(|e| {
        log::warn!("[Rlpack] Bad manifest: {e}");
        "invalid-pack".to_string()
    })
}

/// Where a file of the pack goes. `None` for paths outside the instance and for launcher and account files.
fn target_of(instance_dir: &Path, rel: &str) -> Option<PathBuf> {
    let rel = rel.replace('\\', "/");
    if never_exported(&win32_name(&rel)) {
        return None;
    }
    safe_instance_path(instance_dir, &rel)
}

/// Copies one entry and checks it against the manifest; a bad copy is not kept.
fn unpack(mut entry: impl Read, file: &PackFile, target: &Path, cancel: &AtomicBool) -> Result<(), String> {
    use sha2::Digest;
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let mut copy = || -> Result<(), String> {
        let mut out = std::fs::File::create(target).map_err(|e| e.to_string())?;
        let mut hasher = sha2::Sha512::new();
        let mut buffer = vec![0u8; 256 * 1024];
        let mut size = 0;
        loop {
            if cancel.load(Ordering::SeqCst) {
                return Err(CANCELLED_SENTINEL.into());
            }
            let read = entry.read(&mut buffer).map_err(|e| e.to_string())?;
            if read == 0 {
                break;
            }
            size += read as u64;
            if size > file.size {
                return Err("larger than the manifest says".into());
            }
            hasher.update(&buffer[..read]);
            out.write_all(&buffer[..read]).map_err(|e| e.to_string())?;
        }
        if !hex::encode(hasher.finalize()).eq_ignore_ascii_case(&file.sha512) {
            return Err("sha512 mismatch".into());
        }
        Ok(())
    };
    let result = copy();
    if result.is_err() {
        let _ = std::fs::remove_file(target);
    }
    result
}

#[derive(Debug, Default)]
struct Unpacked {
    failed: Vec<String>,
    downloads: Vec<crate::download::DownloadItem>,
}

/// Writes the packed files and lists the ones to download.
fn unpack_files<R: Read + Seek>(
    archive: &mut zip::ZipArchive<R>,
    files: &[PackFile],
    instance_dir: &Path,
    cancel: &AtomicBool,
    mut progress: impl FnMut(usize),
) -> Result<Unpacked, String> {
    let mut result = Unpacked::default();
    for (done, file) in files.iter().enumerate() {
        let label = file_name(&file.path).to_string();
        let Some(target) = target_of(instance_dir, &file.path) else {
            log::warn!("[Rlpack] Refused path {}", file.path);
            result.failed.push(label);
            continue;
        };
        match archive.by_name(&format!("{FILES}{}", file.path)) {
            Ok(entry) => match unpack(entry, file, &target, cancel) {
                Err(e) if e == CANCELLED_SENTINEL => return Err(e),
                Err(e) => {
                    log::warn!("[Rlpack] {}: {e}", file.path);
                    result.failed.push(label);
                }
                Ok(()) => {}
            },
            Err(_) => match file.downloads.iter().find(|url| url.starts_with("https://")) {
                Some(url) => {
                    let mut item = crate::download::DownloadItem::new(url.clone(), target).with_label(label);
                    item.hashes.insert("sha512".into(), file.sha512.clone());
                    item.max_size = Some(file.size);
                    result.downloads.push(item);
                }
                None => {
                    log::warn!("[Rlpack] {} is neither packed nor linked", file.path);
                    result.failed.push(label);
                }
            },
        }
        progress(done + 1);
    }
    Ok(result)
}

/// The instance changes a pack asks for, kept within what this PC allows.
fn updates_from(manifest: &Manifest, banner: Option<String>, max_ram_mb: u64) -> serde_json::Value {
    let mut updates = serde_json::Map::new();
    if let Some(ram) = manifest.settings.ram_mb {
        updates.insert("ramMB".into(), u64::from(ram).clamp(512, max_ram_mb.max(512)).into());
    }
    if let Some(preset) = manifest.settings.jvm_preset.as_ref().filter(|p| crate::jvm_preset::is_built_in(p)) {
        updates.insert("jvmPreset".into(), preset.clone().into());
    }
    if !manifest.settings.locked_mods.is_empty() {
        updates.insert("lockedMods".into(), manifest.settings.locked_mods.clone().into());
    }
    if let Some(banner) = banner {
        updates.insert("banner".into(), banner.into());
    }
    updates.into()
}

fn read_banner<R: Read + Seek>(archive: &mut zip::ZipArchive<R>, banner: &str) -> Option<String> {
    if banner.starts_with("https://") {
        return Some(banner.to_string());
    }
    let kind = match banner.rsplit('.').next()? {
        "png" => "png",
        "jpg" | "jpeg" => "jpeg",
        "webp" => "webp",
        "gif" => "gif",
        _ => return None,
    };
    Some(format!("data:image/{kind};base64,{}", STANDARD.encode(read_small(archive, banner)?)))
}

pub(crate) async fn install(app: &tauri::AppHandle, file_path: &str) -> ModpackInstallResult {
    let cancel = crate::op_guard::CancelToken::new();
    let opened = std::fs::File::open(file_path)
        .map_err(|e| e.to_string())
        .and_then(|file| zip::ZipArchive::new(file).map_err(|_| "invalid-pack".to_string()))
        .and_then(|mut archive| Ok((read_manifest(&mut archive)?, archive)));
    let (manifest, archive) = match opened {
        Ok(opened) => opened,
        Err(e) => return ModpackInstallResult::fail(e),
    };

    let (loader, loader_version) =
        manifest.loader.clone().map_or((LoaderType::Vanilla, None), |l| (l.kind, l.version));
    let instance = match crate::instances::instances_create(crate::instances::CreateInstanceOptions {
        name: manifest.name.clone(),
        minecraft_version: manifest.minecraft.clone(),
        loader: Some(loader),
        loader_version,
        icon: None,
    }) {
        Ok(instance) => instance,
        Err(e) => return ModpackInstallResult::fail(e),
    };
    let id = instance.id.clone();

    match fill(app, &cancel, manifest, archive, &id).await {
        Ok((instance, failed)) => {
            let message = match failed.len() {
                0 => "เสร็จสิ้น".to_string(),
                n => format!("เสร็จสิ้น ({n} ไฟล์โหลดไม่สำเร็จ)"),
            };
            emit_progress(app, "creating", &message, 100);
            ModpackInstallResult {
                ok: true,
                instance_id: Some(id),
                name: Some(instance.name.clone()),
                instance: Some(instance),
                error: None,
                failed_files: failed,
            }
        }
        Err(e) => {
            let _ = crate::instances::instances_delete(id).await;
            let stage = if e == CANCELLED_SENTINEL { "cancelled" } else { "error" };
            emit_progress(app, stage, &e, 0);
            ModpackInstallResult::fail(e)
        }
    }
}

/// Puts the pack into a new instance. Returns it with the names of the files that are missing.
async fn fill(
    app: &tauri::AppHandle,
    cancel: &crate::op_guard::CancelToken,
    manifest: Manifest,
    mut archive: zip::ZipArchive<std::fs::File>,
    id: &str,
) -> Result<(GameInstance, Vec<String>), String> {
    let total = manifest.files.len();
    let percent = move |done: usize| (done * 95 / total.max(1)) as u32;

    let (manifest, banner, unpacked) = {
        let (app, flag, dir) = (app.clone(), cancel.flag_arc(), get_instance_dir(id));
        tokio::task::spawn_blocking(move || {
            let mut shown = u32::MAX;
            let unpacked = unpack_files(&mut archive, &manifest.files, &dir, &flag, |done| {
                if percent(done) != shown {
                    shown = percent(done);
                    let count = (Some(done as u32), Some(total as u32));
                    emit_progress_counted(&app, "extracting", &format!("({done}/{total})"), shown, count.0, count.1);
                }
            })?;
            if let Some(icon) = manifest.icon.as_deref().and_then(|name| read_small(&mut archive, name)) {
                let _ = std::fs::write(dir.join("icon.png"), icon);
            }
            let banner = manifest.banner.as_deref().and_then(|banner| read_banner(&mut archive, banner));
            Ok::<_, String>((manifest, banner, unpacked))
        })
        .await
        .map_err(|e| e.to_string())??
    };

    let mut failed = unpacked.failed;
    if !unpacked.downloads.is_empty() {
        let before = total - unpacked.downloads.len();
        let config = crate::download::DownloadConfig {
            concurrency: crate::config::get_max_concurrent_downloads(),
            max_retries: 2,
        };
        let result =
            crate::download::download_batch(unpacked.downloads, &config, Some(cancel.flag_arc()), |current, _, label| {
                let done = before + current as usize;
                let text = format!("({done}/{total}) {label}");
                emit_progress_counted(app, "downloading", &text, percent(done), Some(done as u32), Some(total as u32));
            })
            .await;
        for (label, error) in result.failed.into_iter().chain(result.missing_on_server) {
            log::warn!("[Rlpack] {label}: {error}");
            failed.push(label);
        }
    }
    if cancel.is_cancelled() {
        return Err(CANCELLED_SENTINEL.into());
    }
    if total > 0 && failed.len() == total {
        return Err(format!("All {total} files of the pack failed"));
    }

    let updates = updates_from(&manifest, banner, crate::config::get_max_ram());
    let instance = crate::instances::instances_update(id.to_string(), updates)?.ok_or("Instance not found")?;
    Ok((instance, failed))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::export::write_zip;

    struct Temp(PathBuf);

    impl Temp {
        fn new() -> Self {
            use std::sync::atomic::AtomicU32;
            static NEXT: AtomicU32 = AtomicU32::new(0);
            let n = NEXT.fetch_add(1, Ordering::SeqCst);
            let dir = std::env::temp_dir().join(format!("reality-rlpack-{}-{n}", std::process::id()));
            std::fs::create_dir_all(dir.join("out")).unwrap();
            Temp(dir)
        }

        fn file(&self, name: &str, content: &str) -> PathBuf {
            let path = self.0.join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, content).unwrap();
            path
        }
    }

    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn sha(content: &str) -> String {
        use sha2::Digest;
        hex::encode(sha2::Sha512::digest(content))
    }

    fn instance(extra: serde_json::Value) -> GameInstance {
        let mut json = serde_json::json!({
            "id": "a", "name": "A", "icon": null, "minecraftVersion": "1.21.1", "loader": "fabric",
            "loaderVersion": "0.20.1", "createdAt": "", "lastPlayedAt": null, "totalPlayTime": 0,
            "javaPath": "/home/me/java", "ramMB": null, "javaArguments": null, "gameDirectory": "/home/me/a",
            "modpackId": null, "modpackVersionId": null
        });
        json.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
        serde_json::from_value(json).unwrap()
    }

    fn info() -> PackInfo {
        PackInfo {
            name: "แพ็ก".into(),
            version: "2.0".into(),
            minecraft: "1.21.1".into(),
            loader: LoaderType::Fabric,
            loader_version: Some("0.20.1".into()),
            icon: Some(b"png".to_vec()),
        }
    }

    fn zip_of(path: &Path, files: &[(&str, &str)]) -> zip::ZipArchive<std::fs::File> {
        let entries = files.iter().map(|(n, c)| (n.to_string(), Source::Bytes(c.as_bytes().to_vec()))).collect();
        write_zip(path, entries, &AtomicBool::new(false), |_, _| {}).unwrap();
        zip::ZipArchive::new(std::fs::File::open(path).unwrap()).unwrap()
    }

    fn packed(path: &str, content: &str) -> PackFile {
        PackFile { path: path.into(), size: content.len() as u64, sha512: sha(content), downloads: Vec::new() }
    }

    #[test]
    fn an_exported_pack_reads_back_whole() {
        let temp = Temp::new();
        let files = BTreeMap::from([
            ("mods/linked.jar".to_string(), temp.file("linked.jar", "linked")),
            ("mods/own.jar.disabled".to_string(), temp.file("own.jar", "own")),
            ("options.txt".to_string(), temp.file("options.txt", "fov:90")),
        ]);
        let hashes = [("mods/linked.jar", "linked"), ("mods/own.jar.disabled", "own"), ("options.txt", "fov:90")]
            .map(|(rel, content)| (rel.to_string(), sha(content)))
            .into();
        let url = "https://cdn.modrinth.com/linked.jar";
        let links = HashMap::from([(sha("linked"), Link { sha1: "x".into(), url: url.into(), size: 6 })]);
        let source = instance(serde_json::json!({
            "ramMB": 4096, "jvmPreset": "smooth", "lockedMods": ["own.jar", "left-out.jar"],
            "banner": "data:image/webp;base64,AAAA"
        }));
        let (entries, linked) = entries(info(), &source, files, &hashes, &links).unwrap();
        assert_eq!(linked, 1);
        let out = temp.0.join("a.rlpack");
        write_zip(&out, entries, &AtomicBool::new(false), |_, _| {}).unwrap();

        let mut archive = zip::ZipArchive::new(std::fs::File::open(&out).unwrap()).unwrap();
        assert_eq!(archive.name_for_index(0), Some(MANIFEST));
        assert!(archive.by_name("files/mods/linked.jar").is_err());
        let manifest = read_manifest(&mut archive).unwrap();
        assert_eq!((manifest.name.as_str(), manifest.version.as_str()), ("แพ็ก", "2.0"));
        let loader = manifest.loader.clone().unwrap();
        assert_eq!((loader.kind, loader.version.as_deref()), (LoaderType::Fabric, Some("0.20.1")));

        let dir = temp.0.join("out");
        let result = unpack_files(&mut archive, &manifest.files, &dir, &AtomicBool::new(false), |_| {}).unwrap();
        assert!(result.failed.is_empty());
        assert_eq!(std::fs::read_to_string(dir.join("mods/own.jar.disabled")).unwrap(), "own");
        assert_eq!(std::fs::read_to_string(dir.join("options.txt")).unwrap(), "fov:90");
        assert_eq!(result.downloads.len(), 1);
        assert_eq!(result.downloads[0].url, url);
        assert_eq!(result.downloads[0].dest, dir.join("mods/linked.jar"));
        assert_eq!(result.downloads[0].hashes["sha512"], sha("linked"));
        assert_eq!(result.downloads[0].max_size, Some(6));

        let banner = read_banner(&mut archive, manifest.banner.as_deref().unwrap());
        assert_eq!(
            updates_from(&manifest, banner, 8192),
            serde_json::json!({
                "ramMB": 4096, "jvmPreset": "smooth", "lockedMods": ["own.jar"],
                "banner": "data:image/webp;base64,AAAA"
            })
        );
    }

    #[test]
    fn paths_and_typed_arguments_of_this_pc_stay_out() {
        for preset in [serde_json::json!("custom"), serde_json::Value::Null] {
            let source = instance(serde_json::json!({ "jvmPreset": preset, "javaArguments": "-javaagent:/home/me/x.jar" }));
            let (entries, _) = entries(info(), &source, BTreeMap::new(), &BTreeMap::new(), &HashMap::new()).unwrap();
            let Source::Bytes(manifest) = &entries[0].1 else { panic!("manifest is not inline") };
            let manifest = String::from_utf8(manifest.clone()).unwrap();
            assert!(!manifest.contains("/home/me") && !manifest.contains("jvmPreset"), "{manifest}");
        }
    }

    #[test]
    fn damaged_private_and_outside_files_are_refused_and_named() {
        let temp = Temp::new();
        let long = "x".repeat(50);
        let mut archive = zip_of(
            &temp.0.join("a.rlpack"),
            &[
                ("files/mods/bad.jar", "changed"),
                ("files/config/long.txt", &long),
                ("files/../outside.txt", "o"),
                ("files/instance.json", "{}"),
                ("files/config/ias.json", "{}"),
                ("files/config/ias.json.", "{}"),
                ("files/config/ok.txt", "ok"),
            ],
        );
        let mut lying = packed("config/long.txt", &long);
        lying.size = 5;
        let files = [
            packed("mods/bad.jar", "original"),
            lying,
            packed("../outside.txt", "o"),
            packed("instance.json", "{}"),
            packed("config\\ias.json", "{}"),
            packed("config/ias.json.", "{}"),
            packed("mods/nowhere.jar", "n"),
            packed("config/ok.txt", "ok"),
        ];
        let dir = temp.0.join("out");
        let result = unpack_files(&mut archive, &files, &dir, &AtomicBool::new(false), |_| {}).unwrap();
        assert_eq!(result.failed.len(), 7, "{:?}", result.failed);
        assert_eq!(std::fs::read_to_string(dir.join("config/ok.txt")).unwrap(), "ok");
        for gone in ["mods/bad.jar", "config/long.txt", "../outside.txt", "instance.json", "config/ias.json"] {
            assert!(!dir.join(gone).exists(), "{gone} was written");
        }
    }

    #[test]
    fn plain_http_links_are_not_used() {
        let temp = Temp::new();
        let mut archive = zip_of(&temp.0.join("a.rlpack"), &[("x", "")]);
        let mut file = packed("mods/a.jar", "a");
        file.downloads = vec!["http://example.com/a.jar".into()];
        let result = unpack_files(&mut archive, &[file], &temp.0, &AtomicBool::new(false), |_| {}).unwrap();
        assert!(result.downloads.is_empty());
        assert_eq!(result.failed, ["a.jar"]);
    }

    #[test]
    fn newer_formats_ask_for_an_update_and_new_fields_are_skipped() {
        let temp = Temp::new();
        let mut read = |manifest: &str| read_manifest(&mut zip_of(&temp.0.join("a.rlpack"), &[(MANIFEST, manifest)]));
        assert_eq!(read(r#"{"formatVersion": 2, "files": "other shape"}"#).unwrap_err(), "pack-too-new");
        assert_eq!(read(r#"{"name": "a"}"#).unwrap_err(), "invalid-pack");
        assert_eq!(read("not json").unwrap_err(), "invalid-pack");
        let known = r#"{"formatVersion": 1, "name": "a", "minecraft": "1.21.1", "files": [],
            "portal": {"id": "p"}, "settings": {"later": true}}"#;
        assert_eq!(read(known).unwrap().settings, Settings::default());
    }

    #[test]
    fn settings_stay_within_this_pc() {
        let manifest = |settings: serde_json::Value| -> Manifest {
            serde_json::from_value(serde_json::json!({
                "formatVersion": 1, "name": "a", "minecraft": "1.21.1", "files": [], "settings": settings
            }))
            .unwrap()
        };
        let asked = manifest(serde_json::json!({ "ramMB": 16384, "jvmPreset": "custom" }));
        assert_eq!(updates_from(&asked, None, 5800), serde_json::json!({ "ramMB": 5800 }));
        assert_eq!(updates_from(&manifest(serde_json::json!({})), None, 5800), serde_json::json!({}));
    }

    #[test]
    fn cancelling_leaves_no_half_file() {
        let temp = Temp::new();
        let mut archive = zip_of(&temp.0.join("a.rlpack"), &[("files/a.txt", "a")]);
        let dir = temp.0.join("out");
        let result = unpack_files(&mut archive, &[packed("a.txt", "a")], &dir, &AtomicBool::new(true), |_| {});
        assert_eq!(result.unwrap_err(), CANCELLED_SENTINEL);
        assert!(!dir.join("a.txt").exists());
    }
}
