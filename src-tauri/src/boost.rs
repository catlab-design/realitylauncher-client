//! Boost FPS: a pinned set of performance mods a player can add to their own
//! instance and remove again.

use std::cmp::Ordering;
use std::collections::BTreeMap;
use std::path::Path;

use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};

use crate::content::{parse_json_lenient, read_zip_text, toml_str};

const CATALOG_JSON: &str = include_str!("../resources/boost-catalog.json");

static CATALOG: Lazy<Vec<CatalogRow>> =
    Lazy::new(|| serde_json::from_str(CATALOG_JSON).expect("bundled boost catalog is valid"));

/// The tested set for one loader and Minecraft version.
#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CatalogRow {
    pub loader: String,
    pub minecraft: String,
    pub min_loader: String,
    pub mods: Vec<CatalogMod>,
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CatalogMod {
    pub id: String,
    pub name: String,
    pub version: String,
    /// IDs of mods that do the same job; one of them counts as "already there".
    pub equivalents: Vec<String>,
    pub project_id: String,
    pub version_id: String,
    pub file_name: String,
    pub url: String,
    pub size: u64,
    pub sha512: String,
    /// Mod ID to `*`, `<X` or `<=X`: versions the jar itself refuses to run with.
    pub conflicts: BTreeMap<String, String>,
}

pub fn catalog() -> &'static [CatalogRow] {
    &CATALOG
}

pub fn find_row<'a>(
    rows: &'a [CatalogRow],
    loader: &str,
    minecraft: &str,
) -> Option<&'a CatalogRow> {
    rows.iter()
        .find(|row| row.loader == loader && row.minecraft == minecraft)
}

/// Mods that replace the renderer; no set is offered next to them.
const RENDERER_REPLACEMENTS: [&str; 4] = ["optifine", "optifabric", "canvas", "vulkanmod"];

#[derive(Serialize, Clone, PartialEq, Debug)]
#[serde(rename_all = "kebab-case")]
pub enum ModState {
    Add,
    Present,
    /// Installed but switched off by the player, so it is left alone.
    Disabled,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PlannedMod {
    pub id: String,
    pub name: String,
    pub version: String,
    pub state: ModState,
}

#[derive(Serialize, Clone, PartialEq, Debug)]
#[serde(
    tag = "code",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum BlockReason {
    Unsupported,
    ServerPack,
    GameRunning,
    LoaderTooOld { needs: String },
    Conflict { name: String, rule: String },
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BoostPlan {
    pub blocked: Option<BlockReason>,
    pub installed_count: usize,
    pub mods: Vec<PlannedMod>,
}

pub struct InstalledJar {
    pub ids: Vec<String>,
    pub name: String,
    pub version: Option<String>,
    pub enabled: bool,
}

pub fn scan_mods(instance_dir: &Path) -> Vec<InstalledJar> {
    let Ok(entries) = std::fs::read_dir(instance_dir.join("mods")) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter_map(|entry| read_jar(&entry.path()))
        .collect()
}

fn read_jar(path: &Path) -> Option<InstalledJar> {
    let file_name = path.file_name()?.to_str()?;
    let lower = file_name.to_lowercase();
    let enabled = !lower.ends_with(".disabled");
    if !lower.trim_end_matches(".disabled").ends_with(".jar") {
        return None;
    }
    if lower.starts_with("optifine") || lower.starts_with("preview_optifine") {
        return Some(InstalledJar {
            ids: vec!["optifine".into()],
            name: "OptiFine".into(),
            version: None,
            enabled,
        });
    }

    let mut zip = zip::ZipArchive::new(std::fs::File::open(path).ok()?).ok()?;
    let (ids, name, version) = if let Some(text) = read_zip_text(&mut zip, "fabric.mod.json") {
        fabric_metadata(&text)?
    } else if let Some(text) = read_zip_text(&mut zip, "quilt.mod.json") {
        quilt_metadata(&text)?
    } else {
        let text = read_zip_text(&mut zip, "META-INF/neoforge.mods.toml")
            .or_else(|| read_zip_text(&mut zip, "META-INF/mods.toml"))?;
        let (ids, name, version) = forge_metadata(&text)?;
        let version = match version {
            Some(v) if v.contains("${file.jarVersion}") => manifest_version(&mut zip),
            other => other,
        };
        (ids, name, version)
    };
    Some(InstalledJar {
        name: name.unwrap_or_else(|| ids[0].clone()),
        ids,
        version,
        enabled,
    })
}

type Metadata = (Vec<String>, Option<String>, Option<String>);

fn text_field(value: &serde_json::Value, key: &str) -> Option<String> {
    value.get(key)?.as_str().map(String::from)
}

fn fabric_metadata(text: &str) -> Option<Metadata> {
    let json = parse_json_lenient(text)?;
    let mut ids = vec![text_field(&json, "id")?];
    if let Some(provides) = json.get("provides").and_then(|v| v.as_array()) {
        ids.extend(provides.iter().filter_map(|v| v.as_str().map(String::from)));
    }
    Some((ids, text_field(&json, "name"), text_field(&json, "version")))
}

fn quilt_metadata(text: &str) -> Option<Metadata> {
    let json = parse_json_lenient(text)?;
    let loader = json.get("quilt_loader")?;
    let name = loader.get("metadata").and_then(|m| text_field(m, "name"));
    Some((
        vec![text_field(loader, "id")?],
        name,
        text_field(loader, "version"),
    ))
}

/// Reads the `[[mods]]` tables only: `[[dependencies.*]]` tables have `modId`
/// keys too, and those mods are not in this jar.
fn forge_metadata(text: &str) -> Option<Metadata> {
    let (mut ids, mut name, mut version) = (Vec::new(), None, None);
    let mut in_mods = false;
    for line in text.lines() {
        let line = line.trim();
        if line.starts_with('[') {
            in_mods = line
                .trim_start_matches('[')
                .trim_start()
                .strip_prefix("mods")
                .is_some_and(|rest| rest.trim_start().starts_with(']'));
        } else if in_mods {
            if let Some(id) = toml_str(line, "modId") {
                ids.push(id);
            } else if name.is_none() && line.starts_with("displayName") {
                name = toml_str(line, "displayName");
            } else if version.is_none() {
                version = toml_str(line, "version");
            }
        }
    }
    (!ids.is_empty()).then_some((ids, name, version))
}

fn manifest_version(zip: &mut zip::ZipArchive<std::fs::File>) -> Option<String> {
    read_zip_text(zip, "META-INF/MANIFEST.MF")?
        .lines()
        .find_map(|line| line.strip_prefix("Implementation-Version:"))
        .map(|v| v.trim().to_string())
}

/// Orders versions the way mod loaders do: build metadata after `+` is ignored
/// and a pre-release sorts before its release. `None` if the core is not numeric.
fn compare_versions(a: &str, b: &str) -> Option<Ordering> {
    let split = |v: &str| -> Option<(Vec<u64>, Option<String>)> {
        let v = v.trim().split('+').next()?.trim_start_matches('v');
        let (core, suffix) = match v.split_once('-') {
            Some((core, suffix)) => (core, Some(suffix.to_string())),
            None => (v, None),
        };
        let numbers = core
            .split('.')
            .map(|part| part.parse().ok())
            .collect::<Option<Vec<u64>>>()?;
        Some((numbers, suffix))
    };
    let ((mut a, a_suffix), (mut b, b_suffix)) = (split(a)?, split(b)?);
    let len = a.len().max(b.len());
    a.resize(len, 0);
    b.resize(len, 0);
    Some(a.cmp(&b).then_with(|| match (a_suffix, b_suffix) {
        (None, None) => Ordering::Equal,
        (None, Some(_)) => Ordering::Greater,
        (Some(_), None) => Ordering::Less,
        (Some(a), Some(b)) => compare_suffixes(&a, &b),
    }))
}

fn compare_suffixes(a: &str, b: &str) -> Ordering {
    let (mut a, mut b) = (a.split('.'), b.split('.'));
    loop {
        let order = match (a.next(), b.next()) {
            (None, None) => return Ordering::Equal,
            (None, Some(_)) => Ordering::Less,
            (Some(_), None) => Ordering::Greater,
            (Some(x), Some(y)) => match (x.parse::<u64>(), y.parse::<u64>()) {
                (Ok(x), Ok(y)) => x.cmp(&y),
                _ => x.cmp(y),
            },
        };
        if order != Ordering::Equal {
            return order;
        }
    }
}

/// `rule` is `*`, `<X` or `<=X`. A version that cannot be compared counts as a
/// conflict: a wrong "fine" would stop the game from starting.
pub fn conflicts_with(version: Option<&str>, rule: &str) -> bool {
    let (limit, or_equal) = match rule.strip_prefix("<=") {
        Some(limit) => (limit, true),
        None => match rule.strip_prefix('<') {
            Some(limit) => (limit, false),
            None => return true,
        },
    };
    match version.and_then(|v| compare_versions(v, limit)) {
        Some(order) => order == Ordering::Less || (or_equal && order == Ordering::Equal),
        None => true,
    }
}

/// An empty or `latest` version is resolved to the newest one at launch.
pub fn loader_ok(current: Option<&str>, minecraft: &str, min: &str) -> bool {
    let current = current.unwrap_or("").trim();
    if current.is_empty() || current == "latest" {
        return true;
    }
    let current = current
        .strip_prefix(minecraft)
        .and_then(|rest| rest.strip_prefix('-'))
        .unwrap_or(current);
    compare_versions(current, min).is_some_and(|order| order != Ordering::Less)
}

pub fn plan_for(
    row: &CatalogRow,
    jars: &[InstalledJar],
    loader_version: Option<&str>,
) -> BoostPlan {
    let mods: Vec<PlannedMod> = row
        .mods
        .iter()
        .map(|m| {
            let mut state = ModState::Add;
            for jar in jars {
                let same_job = |id: &String| *id == m.id || m.equivalents.contains(id);
                if jar.ids.iter().any(same_job) {
                    if jar.enabled {
                        state = ModState::Present;
                        break;
                    }
                    state = ModState::Disabled;
                }
            }
            PlannedMod {
                id: m.id.clone(),
                name: m.name.clone(),
                version: m.version.clone(),
                state,
            }
        })
        .collect();

    let blocked = if !loader_ok(loader_version, &row.minecraft, &row.min_loader) {
        Some(BlockReason::LoaderTooOld {
            needs: row.min_loader.clone(),
        })
    } else {
        find_conflict(row, &mods, jars)
    };
    BoostPlan {
        blocked,
        installed_count: 0,
        mods,
    }
}

fn find_conflict(
    row: &CatalogRow,
    mods: &[PlannedMod],
    jars: &[InstalledJar],
) -> Option<BlockReason> {
    let enabled = || jars.iter().filter(|jar| jar.enabled);
    let conflict = |jar: &InstalledJar, rule: &str| BlockReason::Conflict {
        name: jar.name.clone(),
        rule: rule.to_string(),
    };

    let is_renderer = |id: &String| RENDERER_REPLACEMENTS.contains(&id.as_str());
    if let Some(jar) = enabled().find(|jar| jar.ids.iter().any(is_renderer)) {
        return Some(conflict(jar, "*"));
    }
    row.mods
        .iter()
        .zip(mods)
        .filter(|(_, planned)| planned.state == ModState::Add)
        .flat_map(|(m, _)| &m.conflicts)
        .find_map(|(id, rule)| {
            enabled()
                .find(|jar| jar.ids.contains(id) && conflicts_with(jar.version.as_deref(), rule))
                .map(|jar| conflict(jar, rule))
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn bundled_catalog_is_valid() {
        let rows = catalog();
        assert_eq!(rows.len(), 6);
        for row in rows {
            assert!(matches!(row.loader.as_str(), "fabric" | "forge" | "neoforge"));
            let ids: HashSet<_> = row.mods.iter().map(|m| &m.id).collect();
            assert_eq!(ids.len(), row.mods.len());
            for m in &row.mods {
                assert!(m.url.starts_with("https://cdn.modrinth.com/data/"));
                assert!(
                    crate::fs_utils::safe_file_name(&m.file_name).is_some()
                        && m.file_name.ends_with(".jar")
                );
                assert!(m.sha512.len() == 128 && m.sha512.chars().all(|c| c.is_ascii_hexdigit()));
                assert!(m.size > 0);
            }
        }
    }

    #[test]
    fn rows_match_exact_loader_and_version() {
        assert!(find_row(catalog(), "fabric", "1.21.1").is_some());
        assert!(find_row(catalog(), "fabric", "1.21").is_none());
        assert!(find_row(catalog(), "quilt", "1.20.1").is_none());
    }

    struct TempInstance(std::path::PathBuf);

    impl TempInstance {
        fn new() -> Self {
            use std::sync::atomic::{AtomicU32, Ordering};
            static NEXT: AtomicU32 = AtomicU32::new(0);
            let dir = std::env::temp_dir().join(format!(
                "rl-boost-test-{}-{}",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::SeqCst)
            ));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(dir.join("mods")).unwrap();
            Self(dir)
        }

        fn jar(&self, file: &str, entry: &str, text: &str) {
            use std::io::Write;
            let out = std::fs::File::create(self.0.join("mods").join(file)).unwrap();
            let mut zip = zip::ZipWriter::new(out);
            zip.start_file(entry, zip::write::SimpleFileOptions::default())
                .unwrap();
            zip.write_all(text.as_bytes()).unwrap();
            zip.finish().unwrap();
        }

        fn fabric(&self, file: &str, id: &str, version: &str) {
            let json = format!(r#"{{"id":"{id}","name":"{id} mod","version":"{version}"}}"#);
            self.jar(file, "fabric.mod.json", &json);
        }

        fn plan(&self, loader: &str, minecraft: &str) -> BoostPlan {
            let row = find_row(catalog(), loader, minecraft).unwrap();
            plan_for(row, &scan_mods(&self.0), None)
        }
    }

    impl Drop for TempInstance {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn state(plan: &BoostPlan, id: &str) -> ModState {
        plan.mods.iter().find(|m| m.id == id).unwrap().state.clone()
    }

    #[test]
    fn compares_versions_against_conflict_rules() {
        for (version, rule, hit) in [
            ("1.8.12+mc1.21.1", "<1.8.13", true),
            ("1.8.13+mc1.21.1", "<1.8.13", false),
            ("1.8.13-beta.1", "<1.8.13", true),
            ("1.10.7", "<=1.10.7", true),
            ("1.10", "<1.9", false),
            ("2.0", "<2.0.0", false),
            ("1.6.0-beta.10", "<1.6.0-beta.2", false),
            ("9", "*", true),
            ("${version}", "<1.0", true),
        ] {
            assert_eq!(conflicts_with(Some(version), rule), hit, "{version} {rule}");
        }
        assert!(conflicts_with(None, "<1.0"));
    }

    #[test]
    fn checks_the_loader_version() {
        assert!(!loader_ok(Some("21.1.200"), "1.21.1", "21.1.262"));
        assert!(loader_ok(Some("21.1.262"), "1.21.1", "21.1.262"));
        assert!(loader_ok(Some("1.20.1-47.4.29"), "1.20.1", "46.0.1"));
        for version in [None, Some(""), Some("latest")] {
            assert!(loader_ok(version, "1.21.1", "21.1.262"));
        }
    }

    #[test]
    fn empty_instance_adds_every_mod() {
        let plan = TempInstance::new().plan("fabric", "1.21.1");
        assert_eq!(plan.blocked, None);
        assert_eq!(plan.mods.len(), 4);
        assert!(plan.mods.iter().all(|m| m.state == ModState::Add));
    }

    #[test]
    fn an_old_loader_blocks_the_set() {
        let row = find_row(catalog(), "neoforge", "1.21.1").unwrap();
        assert_eq!(
            plan_for(row, &[], Some("21.1.200")).blocked,
            Some(BlockReason::LoaderTooOld {
                needs: "21.1.262".into()
            })
        );
    }

    #[test]
    fn rubidium_counts_as_embeddium() {
        let instance = TempInstance::new();
        instance.jar(
            "rubidium.jar",
            "META-INF/mods.toml",
            "[[mods]]\nmodId = \"rubidium\" #id\nversion = \"0.7.1\"\n",
        );
        let plan = instance.plan("forge", "1.20.1");
        assert_eq!(state(&plan, "embeddium"), ModState::Present);
        assert_eq!(state(&plan, "modernfix"), ModState::Add);
    }

    #[test]
    fn a_disabled_mod_stays_disabled() {
        let instance = TempInstance::new();
        instance.fabric("sodium.jar.disabled", "sodium", "0.8.15");
        assert_eq!(
            state(&instance.plan("fabric", "1.21.1"), "sodium"),
            ModState::Disabled
        );
    }

    #[test]
    fn dependency_ids_are_not_installed_mods() {
        let instance = TempInstance::new();
        instance.jar(
            "addon.jar",
            "META-INF/mods.toml",
            "[[mods]]\nmodId=\"addon\"\nversion=\"1\"\n[[dependencies.addon]]\nmodId=\"embeddium\"\nmandatory=true\n",
        );
        assert_eq!(
            state(&instance.plan("forge", "1.20.1"), "embeddium"),
            ModState::Add
        );
    }

    #[test]
    fn optifine_is_found_by_file_name() {
        let instance = TempInstance::new();
        std::fs::write(
            instance.0.join("mods/preview_OptiFine_1.20.1_HD_U_I6.jar"),
            b"not a zip",
        )
        .unwrap();
        assert!(matches!(
            instance.plan("forge", "1.20.1").blocked,
            Some(BlockReason::Conflict { .. })
        ));
    }

    #[test]
    fn old_iris_blocks_sodium_and_names_the_rule() {
        let instance = TempInstance::new();
        instance.fabric("iris.jar", "iris", "1.8.12+mc1.21.1");
        assert_eq!(
            instance.plan("fabric", "1.21.1").blocked,
            Some(BlockReason::Conflict {
                name: "iris mod".into(),
                rule: "<1.8.13".into()
            })
        );
    }

    #[test]
    fn a_conflict_of_a_present_mod_does_not_block() {
        let instance = TempInstance::new();
        instance.fabric("iris.jar", "iris", "1.8.12");
        instance.fabric("sodium.jar", "sodium", "0.6.0");
        assert_eq!(instance.plan("fabric", "1.21.1").blocked, None);
    }

    #[test]
    fn a_disabled_conflict_does_not_block() {
        let instance = TempInstance::new();
        instance.fabric("iris.jar.disabled", "iris", "1.8.12");
        assert_eq!(instance.plan("fabric", "1.21.1").blocked, None);
    }

    #[test]
    fn an_unreadable_jar_is_ignored() {
        let instance = TempInstance::new();
        std::fs::write(instance.0.join("mods/broken.jar"), b"not a zip").unwrap();
        let plan = instance.plan("fabric", "1.21.1");
        assert_eq!(plan.blocked, None);
        assert!(plan.mods.iter().all(|m| m.state == ModState::Add));
    }
}
