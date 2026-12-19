//! Boost FPS: a pinned set of performance mods a player can add to their own
//! instance and remove again.

use std::cmp::Ordering;
use std::collections::BTreeMap;
use std::future::Future;
use std::path::{Path, PathBuf};

use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha512};
use tauri::Emitter;

use crate::content::{parse_json_lenient, read_zip_text, toml_str};
use crate::download::{download_batch, DownloadConfig, DownloadItem};
use crate::instances::{get_instance_dir, GameInstance, LoaderType};
use crate::mod_meta::{delete_content_link, save_content_link, ContentLink};
use crate::op_guard::OperationGuard;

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
    pub sha512: String,
    /// Mod ID to `*`, `<X` or `<=X`: versions the jar itself refuses to run with.
    pub conflicts: BTreeMap<String, String>,
    /// Set for a mod that only makes sense next to others; left out otherwise.
    #[serde(default)]
    pub only_if: Option<OnlyIf>,
}

/// The set is adding the mod `adding`, and the player has the mod `has`.
#[derive(Deserialize, Clone)]
pub struct OnlyIf {
    pub adding: String,
    pub has: String,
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
    /// The player's mod `name` refuses the version of `mod_name` in the set.
    RejectedBy { name: String, mod_name: String },
    /// The version of the player's mod `name` cannot be compared with a rule.
    VersionUnknown { name: String },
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
    pub rejects: Vec<(String, Rejection)>,
}

/// Versions of another mod that a jar refuses to run with.
pub enum Rejection {
    /// Fabric `breaks`: any of these predicates matches.
    Fabric(Vec<String>),
    /// Forge `incompatible` dependency: inside this range.
    Inside(String),
    /// Any other Forge dependency: outside this range.
    Outside(String),
}

impl Rejection {
    fn hits(&self, version: &str) -> bool {
        match self {
            Self::Fabric(rules) => rules.iter().any(|rule| {
                rule.split_whitespace()
                    .all(|term| fabric_term_matches(version, term))
            }),
            Self::Inside(range) => maven_range_contains(range, version),
            Self::Outside(range) => !maven_range_contains(range, version),
        }
    }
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
            rejects: Vec::new(),
        });
    }

    let mut zip = zip::ZipArchive::new(std::fs::File::open(path).ok()?).ok()?;
    let (ids, name, version, rejects) = if let Some(text) = read_zip_text(&mut zip, "fabric.mod.json")
    {
        fabric_metadata(&text)?
    } else if let Some(text) = read_zip_text(&mut zip, "quilt.mod.json") {
        quilt_metadata(&text)?
    } else {
        let text = read_zip_text(&mut zip, "META-INF/neoforge.mods.toml")
            .or_else(|| read_zip_text(&mut zip, "META-INF/mods.toml"))?;
        let (ids, name, version, rejects) = forge_metadata(&text)?;
        let version = match version {
            Some(v) if v.contains("${file.jarVersion}") => manifest_version(&mut zip),
            other => other,
        };
        (ids, name, version, rejects)
    };
    Some(InstalledJar {
        name: name.unwrap_or_else(|| ids[0].clone()),
        ids,
        version,
        enabled,
        rejects,
    })
}

type Metadata = (
    Vec<String>,
    Option<String>,
    Option<String>,
    Vec<(String, Rejection)>,
);

fn text_field(value: &serde_json::Value, key: &str) -> Option<String> {
    value.get(key)?.as_str().map(String::from)
}

fn fabric_metadata(text: &str) -> Option<Metadata> {
    let json = parse_json_lenient(text)?;
    let mut ids = vec![text_field(&json, "id")?];
    if let Some(provides) = json.get("provides").and_then(|v| v.as_array()) {
        ids.extend(provides.iter().filter_map(|v| v.as_str().map(String::from)));
    }
    let rules = |value: &serde_json::Value| match value {
        serde_json::Value::Array(all) => all
            .iter()
            .filter_map(|v| v.as_str().map(String::from))
            .collect(),
        other => other.as_str().map(String::from).into_iter().collect(),
    };
    let rejects = json
        .get("breaks")
        .and_then(|v| v.as_object())
        .into_iter()
        .flatten()
        .map(|(id, value)| (id.clone(), Rejection::Fabric(rules(value))))
        .collect();
    Some((
        ids,
        text_field(&json, "name"),
        text_field(&json, "version"),
        rejects,
    ))
}

fn quilt_metadata(text: &str) -> Option<Metadata> {
    let json = parse_json_lenient(text)?;
    let loader = json.get("quilt_loader")?;
    let name = loader.get("metadata").and_then(|m| text_field(m, "name"));
    Some((
        vec![text_field(loader, "id")?],
        name,
        text_field(loader, "version"),
        Vec::new(),
    ))
}

#[derive(Default)]
struct ForgeDependency {
    id: String,
    range: String,
    kind: String,
}

/// `[[mods]]` tables name the mods in this jar; `[[dependencies.*]]` tables have
/// `modId` keys too, but those are other mods.
fn forge_metadata(text: &str) -> Option<Metadata> {
    let (mut ids, mut name, mut version) = (Vec::new(), None, None);
    let mut in_mods = false;
    let mut in_dependencies = false;
    let mut dependencies: Vec<ForgeDependency> = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if line.starts_with('[') {
            let table = line.trim_start_matches('[').trim_start();
            in_mods = table
                .strip_prefix("mods")
                .is_some_and(|rest| rest.trim_start().starts_with(']'));
            in_dependencies = table.starts_with("dependencies");
            if in_dependencies {
                dependencies.push(ForgeDependency::default());
            }
        } else if in_mods {
            if let Some(id) = toml_str(line, "modId") {
                ids.push(id);
            } else if name.is_none() && line.starts_with("displayName") {
                name = toml_str(line, "displayName");
            } else if version.is_none() {
                version = toml_str(line, "version");
            }
        } else if let (true, Some(dependency)) = (in_dependencies, dependencies.last_mut()) {
            for (key, field) in [
                ("modId", &mut dependency.id),
                ("versionRange", &mut dependency.range),
                ("type", &mut dependency.kind),
            ] {
                if let Some(value) = toml_str(line, key) {
                    *field = value;
                }
            }
        }
    }
    let rejects = dependencies
        .into_iter()
        .filter(|d| !d.kind.eq_ignore_ascii_case("discouraged"))
        .map(|d| {
            let incompatible = d.kind.eq_ignore_ascii_case("incompatible");
            let wrap = if incompatible { Rejection::Inside } else { Rejection::Outside };
            (d.id, wrap(d.range))
        })
        .collect();
    (!ids.is_empty()).then_some((ids, name, version, rejects))
}

fn manifest_version(zip: &mut zip::ZipArchive<std::fs::File>) -> Option<String> {
    read_zip_text(zip, "META-INF/MANIFEST.MF")?
        .lines()
        .find_map(|line| line.strip_prefix("Implementation-Version:"))
        .map(|v| v.trim().to_string())
}

/// Numeric core and pre-release suffix; build metadata after `+` is ignored.
fn parse_version(v: &str) -> Option<(Vec<u64>, Option<String>)> {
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
}

/// Orders versions the way mod loaders do: a pre-release sorts before its
/// release. `None` if the core is not numeric.
fn compare_versions(a: &str, b: &str) -> Option<Ordering> {
    let ((mut a, a_suffix), (mut b, b_suffix)) = (parse_version(a)?, parse_version(b)?);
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

/// One term of a Fabric version predicate, such as `>=1.2`, `~0.6.0-` or `1.x`.
fn fabric_term_matches(version: &str, term: &str) -> bool {
    let same_start = |limit: &str, parts: usize| {
        let start = |v| {
            let mut numbers = parse_version(v)?.0;
            numbers.resize(parts, 0);
            Some(numbers)
        };
        start(version).is_some_and(|numbers| Some(numbers) == start(limit))
    };
    let order = |limit| compare_versions(version, limit);
    let at_least = |limit| order(limit).is_some_and(|o| o != Ordering::Less);
    let split = term.find(|c: char| !"<>=~^".contains(c));
    let (operator, limit) = term.split_at(split.unwrap_or(term.len()));
    match operator {
        ">=" => at_least(limit),
        "<=" => order(limit).is_some_and(|o| o != Ordering::Greater),
        ">" => order(limit) == Some(Ordering::Greater),
        "<" => order(limit) == Some(Ordering::Less),
        "~" => at_least(limit) && same_start(limit, 2),
        "^" => at_least(limit) && same_start(limit, 1),
        _ => {
            let fixed: Vec<&str> = limit
                .split('.')
                .take_while(|part| !matches!(*part, "x" | "X" | "*"))
                .collect();
            if fixed.len() == limit.split('.').count() {
                order(limit) == Some(Ordering::Equal)
            } else {
                fixed.is_empty() || same_start(&fixed.join("."), fixed.len())
            }
        }
    }
}

/// Maven range as Forge reads it. A bare version is only a recommendation, and a
/// bound that cannot be compared counts as met.
fn maven_range_contains(range: &str, version: &str) -> bool {
    let mut rest = range.trim();
    if !rest.starts_with(['[', '(']) {
        return true;
    }
    while let Some(start) = rest.find(['[', '(']) {
        let Some(end) = rest[start..].find([']', ')']).map(|i| start + i) else {
            return true;
        };
        let (open, close) = (&rest[start..=start], &rest[end..=end]);
        let inner = &rest[start + 1..end];
        let (low, high) = inner.split_once(',').unwrap_or((inner, inner));
        let meets = |bound: &str, wanted: Ordering, inclusive: bool| {
            bound.trim().is_empty()
                || compare_versions(version, bound)
                    .map_or(true, |o| o == wanted || (inclusive && o == Ordering::Equal))
        };
        if meets(low, Ordering::Greater, open == "[") && meets(high, Ordering::Less, close == "]") {
            return true;
        }
        rest = &rest[end + 1..];
    }
    false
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

/// An empty, `latest` or `recommended` version is resolved at launch.
pub fn loader_ok(current: Option<&str>, minecraft: &str, min: &str) -> bool {
    let current = current.unwrap_or("").trim();
    let current = current
        .strip_prefix(minecraft)
        .and_then(|rest| rest.strip_prefix('-'))
        .unwrap_or(current);
    if matches!(
        current.to_ascii_lowercase().as_str(),
        "" | "latest" | "recommended"
    ) {
        return true;
    }
    compare_versions(current, min).is_some_and(|order| order != Ordering::Less)
}

pub fn plan_for(
    row: &CatalogRow,
    jars: &[InstalledJar],
    loader_version: Option<&str>,
) -> BoostPlan {
    let mut mods: Vec<PlannedMod> = row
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

    let adding = |id: &str| {
        mods.iter()
            .any(|m| m.id == id && m.state == ModState::Add)
    };
    let has = |id: &String| jars.iter().any(|jar| jar.enabled && jar.ids.contains(id));
    let left_out: Vec<&str> = row
        .mods
        .iter()
        .filter(|m| {
            m.only_if
                .as_ref()
                .is_some_and(|only| !adding(&only.adding) || !has(&only.has))
        })
        .map(|m| m.id.as_str())
        .collect();
    mods.retain(|m| m.state != ModState::Add || !left_out.contains(&m.id.as_str()));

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
    let adding = || {
        row.mods.iter().filter(|m| {
            mods.iter()
                .any(|planned| planned.id == m.id && planned.state == ModState::Add)
        })
    };
    let rejected_by_set = adding().flat_map(|m| &m.conflicts).find_map(|(id, rule)| {
        enabled()
            .find(|jar| jar.ids.contains(id) && conflicts_with(jar.version.as_deref(), rule))
            .map(|jar| {
                if rule == "*" || jar.version.as_deref().is_some_and(|v| parse_version(v).is_some()) {
                    conflict(jar, rule)
                } else {
                    BlockReason::VersionUnknown {
                        name: jar.name.clone(),
                    }
                }
            })
    });
    rejected_by_set.or_else(|| {
        adding().find_map(|m| {
            let rejects = |jar: &&InstalledJar| {
                jar.rejects
                    .iter()
                    .any(|(id, rule)| *id == m.id && rule.hits(&m.version))
            };
            enabled()
                .find(rejects)
                .map(|jar| BlockReason::RejectedBy {
                    name: jar.name.clone(),
                    mod_name: m.name.clone(),
                })
        })
    })
}

/// What an install added, kept in `.reality/boost.json` so it can be removed.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoostRecord {
    pub schema: u32,
    pub minecraft: String,
    pub loader: String,
    pub files: Vec<RecordedFile>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordedFile {
    pub file_name: String,
    pub id: String,
    pub sha512: String,
}

#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct RemoveResult {
    pub removed: usize,
    /// Files left in place because they changed after the install.
    pub kept: Vec<String>,
}

fn record_path(instance_dir: &Path) -> PathBuf {
    instance_dir.join(".reality/boost.json")
}

fn staging_dir(instance_dir: &Path) -> PathBuf {
    instance_dir.join(".reality/boost-staging")
}

fn read_record(instance_dir: &Path) -> Option<BoostRecord> {
    serde_json::from_str(&std::fs::read_to_string(record_path(instance_dir)).ok()?).ok()
}

fn write_record(instance_dir: &Path, record: &BoostRecord) -> Result<(), String> {
    let path = record_path(instance_dir);
    let temp = path.with_extension("json.tmp");
    let json = serde_json::to_string_pretty(record).map_err(|e| e.to_string())?;
    std::fs::create_dir_all(instance_dir.join(".reality"))
        .and_then(|()| std::fs::write(&temp, json))
        .and_then(|()| std::fs::rename(&temp, &path))
        .map_err(|e| e.to_string())
}

fn sha512_hex(bytes: &[u8]) -> String {
    hex::encode(Sha512::digest(bytes))
}

fn file_matches(path: &Path, sha512: &str) -> bool {
    std::fs::read(path).is_ok_and(|bytes| sha512_hex(&bytes).eq_ignore_ascii_case(sha512))
}

/// Where a mod file is now, whether switched on or off.
fn present_paths(instance_dir: &Path, file_name: &str) -> Vec<PathBuf> {
    if crate::fs_utils::safe_file_name(file_name).is_none() {
        return Vec::new();
    }
    let mods = instance_dir.join("mods");
    [file_name.to_string(), format!("{file_name}.disabled")]
        .iter()
        .map(|name| mods.join(name))
        .filter(|path| path.exists())
        .collect()
}

/// Recorded files that are still in the instance, enabled or disabled.
pub fn installed_count(instance_dir: &Path) -> usize {
    read_record(instance_dir).map_or(0, |record| {
        record
            .files
            .iter()
            .filter(|file| !present_paths(instance_dir, &file.file_name).is_empty())
            .count()
    })
}

/// Adds every mod the plan marks `Add`, or nothing at all. `may_write` is asked
/// after the download, because the player can start the game meanwhile.
pub async fn install_set<F, Fut>(
    instance_dir: &Path,
    row: &CatalogRow,
    plan: &BoostPlan,
    fetch: F,
    may_write: impl Fn() -> bool,
) -> Result<usize, String>
where
    F: FnOnce(Vec<DownloadItem>) -> Fut,
    Fut: Future<Output = Result<(), String>>,
{
    if installed_count(instance_dir) > 0 {
        return Err("already-installed".into());
    }
    let to_add = |m: &&CatalogMod| {
        plan.mods
            .iter()
            .any(|p| p.id == m.id && p.state == ModState::Add)
    };
    let wanted: Vec<&CatalogMod> = row.mods.iter().filter(to_add).collect();
    if wanted.is_empty() {
        return Ok(0);
    }

    let staging = staging_dir(instance_dir);
    let _ = std::fs::remove_dir_all(&staging);
    std::fs::create_dir_all(&staging).map_err(|e| e.to_string())?;
    let items = wanted
        .iter()
        .map(|m| {
            let mut item = DownloadItem::new(m.url.clone(), staging.join(&m.file_name));
            item.hashes.insert("sha512".into(), m.sha512.clone());
            item
        })
        .collect();

    let result = match fetch(items).await {
        Ok(()) if !may_write() => Err("game-running".to_string()),
        Ok(()) => move_into_mods(instance_dir, row, &wanted, |from, to| std::fs::rename(from, to)),
        Err(e) => Err(e),
    };
    let _ = std::fs::remove_dir_all(&staging);
    result.map(|()| wanted.len())
}

fn move_into_mods(
    instance_dir: &Path,
    row: &CatalogRow,
    wanted: &[&CatalogMod],
    rename: impl Fn(&Path, &Path) -> std::io::Result<()>,
) -> Result<(), String> {
    let staging = staging_dir(instance_dir);
    let mods = instance_dir.join("mods");
    for m in wanted {
        if !file_matches(&staging.join(&m.file_name), &m.sha512) {
            return Err(format!("hash-mismatch: {}", m.file_name));
        }
        if !present_paths(instance_dir, &m.file_name).is_empty() {
            return Err(format!("file-exists: {}", m.file_name));
        }
    }
    std::fs::create_dir_all(&mods).map_err(|e| e.to_string())?;

    // Written before the first move, so a crash half-way can still be undone.
    write_record(
        instance_dir,
        &BoostRecord {
            schema: 1,
            minecraft: row.minecraft.clone(),
            loader: row.loader.clone(),
            files: wanted
                .iter()
                .map(|m| RecordedFile {
                    file_name: m.file_name.clone(),
                    id: m.id.clone(),
                    sha512: m.sha512.clone(),
                })
                .collect(),
        },
    )?;

    for (done, m) in wanted.iter().enumerate() {
        if let Err(e) = rename(&staging.join(&m.file_name), &mods.join(&m.file_name)) {
            let left = wanted[..done]
                .iter()
                .filter(|moved| std::fs::remove_file(mods.join(&moved.file_name)).is_err())
                .count();
            // Files that could not be taken back stay recorded, so Remove still finds them.
            if left > 0 {
                return Err("partly-installed".into());
            }
            let _ = std::fs::remove_file(record_path(instance_dir));
            return Err(e.to_string());
        }
    }
    for m in wanted {
        save_content_link(
            instance_dir,
            "mod",
            &m.file_name,
            ContentLink {
                source: "modrinth".into(),
                project_id: m.project_id.clone(),
                version_id: Some(m.version_id.clone()),
                icon_url: None,
            },
        );
    }
    Ok(())
}

/// Deletes the recorded files that are still exactly as installed. A failed
/// delete keeps the record, so the player can try again.
pub fn remove_set(instance_dir: &Path) -> Result<RemoveResult, String> {
    let mut result = RemoveResult::default();
    let Some(record) = read_record(instance_dir) else {
        return Ok(result);
    };
    for file in &record.files {
        for path in present_paths(instance_dir, &file.file_name) {
            if file_matches(&path, &file.sha512) {
                std::fs::remove_file(&path).map_err(|e| format!("{}: {e}", file.file_name))?;
                delete_content_link(instance_dir, "mod", &file.file_name);
                result.removed += 1;
            } else {
                result.kept.push(file.file_name.clone());
            }
        }
    }
    std::fs::remove_file(record_path(instance_dir)).map_err(|e| e.to_string())?;
    Ok(result)
}

/// Lets a duplicated instance remove the set that was copied with its mods.
pub fn copy_record(from: &Path, to: &Path) {
    if let Some(record) = read_record(from) {
        if let Err(e) = write_record(to, &record) {
            log::warn!("[Boost] Could not copy the record: {e}");
        }
    }
}

/// One install or removal at a time, across all instances.
static CHANGING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn claim() -> Result<tokio::sync::MutexGuard<'static, ()>, String> {
    CHANGING.try_lock().map_err(|_| "busy".to_string())
}

fn loader_name(loader: &LoaderType) -> &'static str {
    match loader {
        LoaderType::Vanilla => "vanilla",
        LoaderType::Fabric => "fabric",
        LoaderType::Forge => "forge",
        LoaderType::Neoforge => "neoforge",
        LoaderType::Quilt => "quilt",
    }
}

fn row_of(instance: &GameInstance) -> Option<&'static CatalogRow> {
    find_row(
        catalog(),
        loader_name(&instance.loader),
        &instance.minecraft_version,
    )
}

fn is_running(instance_id: &str) -> bool {
    crate::launcher::is_game_running(Some(instance_id.to_string()))
}

fn current_plan(instance: &GameInstance) -> BoostPlan {
    let dir = get_instance_dir(&instance.id);
    let mut plan = match row_of(instance) {
        Some(row) => plan_for(row, &scan_mods(&dir), instance.loader_version.as_deref()),
        None => BoostPlan {
            blocked: Some(BlockReason::Unsupported),
            installed_count: 0,
            mods: Vec::new(),
        },
    };
    plan.installed_count = installed_count(&dir);
    if instance.cloud_id.is_some() {
        plan.blocked = Some(BlockReason::ServerPack);
    } else if is_running(&instance.id) {
        plan.blocked = Some(BlockReason::GameRunning);
    }
    plan
}

async fn load_plan(instance: GameInstance) -> Result<BoostPlan, String> {
    tauri::async_runtime::spawn_blocking(move || current_plan(&instance))
        .await
        .map_err(|e| e.to_string())
}

fn own_instance(instance_id: &str) -> Result<GameInstance, String> {
    let instance = crate::instances::instances_get(instance_id.to_string())
        .ok_or("Instance not found")?;
    if instance.cloud_id.is_some() {
        return Err("server-pack".into());
    }
    if is_running(instance_id) {
        return Err("game-running".into());
    }
    Ok(instance)
}

fn fits_after_change(
    rows: &[CatalogRow],
    old: (&str, &str),
    new: (&str, &str),
    loader_version: Option<&str>,
) -> bool {
    let (minecraft, loader) = new;
    old == new
        && find_row(rows, loader, minecraft)
            .map_or(true, |row| loader_ok(loader_version, minecraft, &row.min_loader))
}

/// Called before an instance changes Minecraft version, loader or loader version:
/// a set that no longer fits is removed rather than left to crash the game.
pub fn before_version_change(
    instance: &GameInstance,
    minecraft: &str,
    loader: &LoaderType,
    loader_version: Option<&str>,
) -> Result<(), String> {
    let old = (
        instance.minecraft_version.as_str(),
        loader_name(&instance.loader),
    );
    let new = (minecraft, loader_name(loader));
    let unchanged = old == new && loader_version == instance.loader_version.as_deref();
    if unchanged || fits_after_change(catalog(), old, new, loader_version) {
        return Ok(());
    }
    let _claim = claim()?;
    let result = remove_unfit_set(&get_instance_dir(&instance.id), || is_running(&instance.id))?;
    if result.removed > 0 {
        println!(
            "[Boost] Version of {} changed: removed {} mods, kept {:?}",
            instance.id, result.removed, result.kept
        );
    }
    Ok(())
}

fn remove_unfit_set(dir: &Path, running: impl Fn() -> bool) -> Result<RemoveResult, String> {
    if installed_count(dir) == 0 {
        return Ok(RemoveResult::default());
    }
    if running() {
        return Err("game-running".into());
    }
    remove_set(dir)
}

#[tauri::command]
pub fn boost_supported(
    minecraft_version: String,
    loader: String,
    loader_version: Option<String>,
) -> bool {
    find_row(catalog(), &loader, &minecraft_version)
        .is_some_and(|row| loader_ok(loader_version.as_deref(), &row.minecraft, &row.min_loader))
}

#[tauri::command]
pub async fn boost_plan(instance_id: String) -> Result<BoostPlan, String> {
    let instance = crate::instances::instances_get(instance_id).ok_or("Instance not found")?;
    load_plan(instance).await
}

#[tauri::command]
pub async fn boost_install(
    app_handle: tauri::AppHandle,
    instance_id: String,
) -> Result<usize, String> {
    let _operation = OperationGuard::try_shared().ok_or("busy")?;
    let _claim = claim()?;
    let instance = own_instance(&instance_id)?;
    let plan = load_plan(instance.clone()).await?;
    let row = match row_of(&instance) {
        Some(row) if plan.blocked.is_none() => row,
        _ => return Err("blocked".into()),
    };

    let id = instance_id.clone();
    let fetch = |items: Vec<DownloadItem>| async move {
        let result = download_batch(items, &DownloadConfig::default(), None, |done, total, _| {
            let _ = app_handle.emit(
                "boost-progress",
                serde_json::json!({ "instanceId": id, "done": done, "total": total }),
            );
        })
        .await;
        match result.failed.first().or(result.missing_on_server.first()) {
            Some((file, error)) => Err(format!("{file}: {error}")),
            None => Ok(()),
        }
    };
    install_set(&get_instance_dir(&instance_id), row, &plan, fetch, || {
        !is_running(&instance_id)
    })
    .await
}

#[tauri::command]
pub async fn boost_remove(instance_id: String) -> Result<RemoveResult, String> {
    let _operation = OperationGuard::try_shared().ok_or("busy")?;
    let _claim = claim()?;
    own_instance(&instance_id)?;
    tauri::async_runtime::spawn_blocking(move || remove_set(&get_instance_dir(&instance_id)))
        .await
        .map_err(|e| e.to_string())?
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
        for version in [None, Some(""), Some("latest"), Some("1.21.1-Recommended")] {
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

    /// Two-mod row whose files hold their own ID, so no real jar is needed.
    fn small_row() -> CatalogRow {
        let entry = |id: &str| CatalogMod {
            id: id.into(),
            name: id.into(),
            version: "1.0".into(),
            equivalents: vec![],
            project_id: format!("{id}-project"),
            version_id: format!("{id}-version"),
            file_name: format!("{id}.jar"),
            url: format!("https://cdn.modrinth.com/data/{id}"),
            sha512: sha512_hex(id.as_bytes()),
            conflicts: BTreeMap::new(),
            only_if: None,
        };
        CatalogRow {
            loader: "fabric".into(),
            minecraft: "1.21.1".into(),
            min_loader: "0.16.0".into(),
            mods: vec![entry("alpha"), entry("beta")],
        }
    }

    async fn fetch_ok(items: Vec<DownloadItem>) -> Result<(), String> {
        for item in items {
            std::fs::write(&item.dest, item.label.trim_end_matches(".jar")).unwrap();
        }
        Ok(())
    }

    impl TempInstance {
        async fn install(&self) -> Result<usize, String> {
            let row = small_row();
            let plan = plan_for(&row, &scan_mods(&self.0), None);
            install_set(&self.0, &row, &plan, fetch_ok, || true).await
        }

        fn mod_files(&self) -> Vec<String> {
            let mut names: Vec<String> = std::fs::read_dir(self.0.join("mods"))
                .unwrap()
                .map(|e| e.unwrap().file_name().into_string().unwrap())
                .collect();
            names.sort();
            names
        }

        fn write_mod(&self, file: &str, text: &str) {
            std::fs::write(self.0.join("mods").join(file), text).unwrap();
        }

        fn assert_untouched(&self, files: &[&str]) {
            assert_eq!(self.mod_files(), files);
            assert!(!record_path(&self.0).exists());
            assert!(!staging_dir(&self.0).exists());
        }
    }

    #[tokio::test]
    async fn installs_missing_mods_and_records_them() {
        let instance = TempInstance::new();
        instance.fabric("own-beta.jar", "beta", "0.9");
        assert_eq!(instance.install().await, Ok(1));
        assert_eq!(instance.mod_files(), ["alpha.jar", "own-beta.jar"]);
        let record = read_record(&instance.0).unwrap();
        assert_eq!(record.schema, 1);
        assert_eq!(
            (record.minecraft.as_str(), record.loader.as_str()),
            ("1.21.1", "fabric")
        );
        assert_eq!(record.files.len(), 1);
        assert_eq!(record.files[0].file_name, "alpha.jar");
        assert_eq!(installed_count(&instance.0), 1);
        assert!(!staging_dir(&instance.0).exists());
        let links = crate::mod_meta::read_content_links(&instance.0);
        assert_eq!(links["mod"]["alpha.jar"].project_id, "alpha-project");
    }

    #[tokio::test]
    async fn one_bad_hash_changes_nothing() {
        let instance = TempInstance::new();
        let row = small_row();
        let plan = plan_for(&row, &[], None);
        let fetch = |items: Vec<DownloadItem>| async move {
            fetch_ok(items.clone()).await?;
            std::fs::write(&items[1].dest, "tampered").unwrap();
            Ok(())
        };
        assert!(install_set(&instance.0, &row, &plan, fetch, || true)
            .await
            .is_err());
        instance.assert_untouched(&[]);
    }

    #[tokio::test]
    async fn a_failed_download_changes_nothing() {
        let instance = TempInstance::new();
        let row = small_row();
        let plan = plan_for(&row, &[], None);
        let fetch = |items: Vec<DownloadItem>| async move {
            std::fs::write(&items[0].dest, "alpha").unwrap();
            Err("offline".to_string())
        };
        assert_eq!(
            install_set(&instance.0, &row, &plan, fetch, || true).await,
            Err("offline".into())
        );
        instance.assert_untouched(&[]);
    }

    #[tokio::test]
    async fn never_overwrites_an_existing_file() {
        for existing in ["beta.jar", "beta.jar.disabled"] {
            let instance = TempInstance::new();
            instance.write_mod(existing, "player file");
            let error = instance.install().await.unwrap_err();
            assert!(error.starts_with("file-exists"), "{error}");
            instance.assert_untouched(&[existing]);
            let kept = std::fs::read_to_string(instance.0.join("mods").join(existing)).unwrap();
            assert_eq!(kept, "player file");
        }
    }

    #[tokio::test]
    async fn a_game_started_during_the_download_stops_the_install() {
        let instance = TempInstance::new();
        let row = small_row();
        let plan = plan_for(&row, &[], None);
        assert_eq!(
            install_set(&instance.0, &row, &plan, fetch_ok, || false).await,
            Err("game-running".into())
        );
        instance.assert_untouched(&[]);
    }

    #[tokio::test]
    async fn a_second_install_keeps_the_first_record() {
        let instance = TempInstance::new();
        instance.install().await.unwrap();
        std::fs::remove_file(instance.0.join("mods/beta.jar")).unwrap();
        assert_eq!(instance.install().await, Err("already-installed".into()));
        assert_eq!(read_record(&instance.0).unwrap().files.len(), 2);
    }

    #[tokio::test]
    async fn a_crash_after_the_first_move_can_be_removed() {
        let instance = TempInstance::new();
        instance.install().await.unwrap();
        std::fs::remove_file(instance.0.join("mods/beta.jar")).unwrap();
        let result = remove_set(&instance.0).unwrap();
        assert_eq!((result.removed, result.kept.len()), (1, 0));
        instance.assert_untouched(&[]);
    }

    #[tokio::test]
    async fn remove_deletes_only_unchanged_files_it_added() {
        let instance = TempInstance::new();
        instance.write_mod("player.jar", "mine");
        instance.install().await.unwrap();
        instance.write_mod("beta.jar", "edited");
        let result = remove_set(&instance.0).unwrap();
        assert_eq!(result.removed, 1);
        assert_eq!(result.kept, ["beta.jar"]);
        instance.assert_untouched(&["beta.jar", "player.jar"]);
        let links = crate::mod_meta::read_content_links(&instance.0);
        assert!(!links["mod"].contains_key("alpha.jar"));
    }

    #[tokio::test]
    async fn remove_finds_a_disabled_copy() {
        let instance = TempInstance::new();
        instance.install().await.unwrap();
        let mods = instance.0.join("mods");
        std::fs::rename(mods.join("alpha.jar"), mods.join("alpha.jar.disabled")).unwrap();
        assert_eq!(installed_count(&instance.0), 2);
        assert_eq!(remove_set(&instance.0).unwrap().removed, 2);
        instance.assert_untouched(&[]);
    }

    #[tokio::test]
    async fn remove_spares_a_version_the_player_updated() {
        let instance = TempInstance::new();
        instance.install().await.unwrap();
        std::fs::remove_file(instance.0.join("mods/alpha.jar")).unwrap();
        instance.write_mod("alpha-2.0.jar", "newer");
        assert_eq!(remove_set(&instance.0).unwrap().removed, 1);
        instance.assert_untouched(&["alpha-2.0.jar"]);
    }

    #[test]
    fn remove_ignores_unsafe_names_in_the_record() {
        let instance = TempInstance::new();
        std::fs::write(instance.0.join("outside.jar"), "x").unwrap();
        let record = BoostRecord {
            schema: 1,
            minecraft: "1.21.1".into(),
            loader: "fabric".into(),
            files: vec![RecordedFile {
                file_name: "../outside.jar".into(),
                id: "x".into(),
                sha512: sha512_hex(b"x"),
            }],
        };
        write_record(&instance.0, &record).unwrap();
        assert_eq!(installed_count(&instance.0), 0);
        assert_eq!(remove_set(&instance.0).unwrap().removed, 0);
        assert!(instance.0.join("outside.jar").exists());
    }

    #[tokio::test]
    async fn a_record_with_no_files_left_counts_as_not_installed() {
        let instance = TempInstance::new();
        instance.install().await.unwrap();
        for file in instance.mod_files() {
            std::fs::remove_file(instance.0.join("mods").join(file)).unwrap();
        }
        assert_eq!(installed_count(&instance.0), 0);
        assert_eq!(instance.install().await, Ok(2));
    }

    #[test]
    fn removing_without_a_record_does_nothing() {
        let result = remove_set(&TempInstance::new().0).unwrap();
        assert_eq!((result.removed, result.kept.len()), (0, 0));
    }

    #[test]
    fn a_set_only_fits_the_version_and_loader_it_was_installed_for() {
        let installed = ("1.21.1", "fabric");
        assert!(fits_after_change(catalog(), installed, ("1.21.1", "fabric"), None));
        assert!(!fits_after_change(catalog(), installed, ("1.21.11", "fabric"), None));
        assert!(!fits_after_change(catalog(), installed, ("1.21.1", "neoforge"), None));
    }

    #[test]
    fn a_second_install_is_refused_while_one_runs() {
        let first = claim().unwrap();
        assert_eq!(claim().err(), Some("busy".to_string()));
        drop(first);
        assert!(claim().is_ok());
    }

    #[tokio::test]
    async fn copy_record_lets_a_duplicate_remove_its_set() {
        let (original, copy) = (TempInstance::new(), TempInstance::new());
        original.install().await.unwrap();
        for file in original.mod_files() {
            let from = original.0.join("mods").join(&file);
            std::fs::copy(from, copy.0.join("mods").join(&file)).unwrap();
        }
        copy_record(&original.0, &copy.0);
        assert_eq!(remove_set(&copy.0).unwrap().removed, 2);
        copy.assert_untouched(&[]);
        assert_eq!(installed_count(&original.0), 2);
    }

    #[test]
    fn block_reasons_reach_the_ui_as_codes() {
        let json = serde_json::to_value(BlockReason::LoaderTooOld { needs: "1".into() }).unwrap();
        assert_eq!(json, serde_json::json!({"code": "loader-too-old", "needs": "1"}));
        let json = serde_json::to_value(BlockReason::ServerPack).unwrap();
        assert_eq!(json, serde_json::json!({"code": "server-pack"}));
    }

    #[test]
    fn a_mod_that_rejects_the_pinned_version_blocks() {
        for (breaks, hit) in [
            (r#""sodium":"<=0.8.15""#, true),
            (r#""sodium":"*""#, true),
            (r#""sodium":["<0.5.0","~0.8.0- <0.9.0"]"#, true),
            (r#""sodium":"0.8.x""#, true),
            (r#""sodium":"^0.8.1""#, true),
            (r#""sodium":"<0.5.8""#, false),
            (r#""sodium":["<0.5.0","~0.6.0- <0.6.0-beta.2"]"#, false),
            (r#""sodium":">0.8.15""#, false),
            (r#""sodium":"=0.8.14""#, false),
            (r#""embeddium":"*""#, false),
        ] {
            let instance = TempInstance::new();
            let json = format!(
                r#"{{"id":"addon","name":"Addon","version":"1","breaks":{{{breaks}}}}}"#
            );
            instance.jar("addon.jar", "fabric.mod.json", &json);
            let expected = hit.then(|| BlockReason::RejectedBy {
                name: "Addon".into(),
                mod_name: "Sodium".into(),
            });
            assert_eq!(instance.plan("fabric", "1.21.1").blocked, expected, "{breaks}");
        }
    }

    #[test]
    fn a_rejection_of_a_mod_the_player_already_has_does_not_block() {
        let instance = TempInstance::new();
        instance.fabric("sodium.jar", "sodium", "0.8.15");
        let json = r#"{"id":"addon","version":"1","breaks":{"sodium":"*"}}"#;
        instance.jar("addon.jar", "fabric.mod.json", json);
        assert_eq!(instance.plan("fabric", "1.21.1").blocked, None);
    }

    #[test]
    fn forge_ranges_that_exclude_the_pinned_version_block() {
        for (dependency, hit) in [
            ("mandatory=false\nversionRange=\"[0.3.1,)\"", false),
            ("mandatory=false\nversionRange=\"[0.3.31-beta.53,)\"", false),
            ("mandatory=true\nversionRange=\"*\"", false),
            ("mandatory=false\nversionRange=\"0.3.0\"", false),
            ("mandatory=false", false),
            ("mandatory=false\nversionRange=\"[0.3.1,0.3.20]\"", true),
            ("mandatory=false\nversionRange=\"[0.4,)\"", true),
            ("mandatory=false\nversionRange=\"(,0.2],[0.3.31,0.4)\"", false),
            ("type=\"incompatible\"\nversionRange=\"[0.0.1,)\"", true),
            ("type=\"incompatible\"\nversionRange=\"[0.0.1,0.3)\"", false),
            ("type=\"incompatible\"", true),
            ("type=\"discouraged\"\nversionRange=\"[0.0.1,)\"", false),
        ] {
            let instance = TempInstance::new();
            let toml = format!(
                "[[mods]]\nmodId=\"addon\"\nversion=\"1\"\ndisplayName=\"Addon\"\n[[dependencies.addon]]\nmodId=\"embeddium\"\n{dependency}\n"
            );
            instance.jar("addon.jar", "META-INF/mods.toml", &toml);
            let blocked = instance.plan("forge", "1.20.1").blocked;
            assert_eq!(blocked.is_some(), hit, "{dependency}");
        }
    }

    #[test]
    fn indium_comes_only_with_sodium_and_fabric_api() {
        let has_indium = |instance: &TempInstance| {
            let plan = instance.plan("fabric", "1.20.1");
            assert_eq!(plan.blocked, None);
            plan.mods.iter().any(|m| m.id == "indium")
        };
        let instance = TempInstance::new();
        assert!(!has_indium(&instance));
        instance.fabric("fabric-api.jar.disabled", "fabric-api", "0.92.13+1.20.1");
        assert!(!has_indium(&instance));
        instance.fabric("fabric-api.jar", "fabric-api", "0.92.13+1.20.1");
        assert!(has_indium(&instance));
        instance.fabric("sodium.jar", "sodium", "0.5.3+mc1.20.1");
        assert!(!has_indium(&instance));
    }

    #[test]
    fn a_loader_downgrade_below_the_minimum_does_not_fit() {
        let fits = |version| {
            let pair = ("1.21.1", "neoforge");
            fits_after_change(catalog(), pair, pair, version)
        };
        assert!(!fits(Some("21.1.200")));
        assert!(fits(Some("21.1.262")));
        assert!(fits(Some("21.1.300")));
        assert!(fits(Some("recommended")));
        assert!(fits(None));
    }

    #[test]
    fn an_unreadable_version_is_not_reported_as_outdated() {
        for version in ["${version}", "nightly"] {
            let instance = TempInstance::new();
            instance.fabric("iris.jar", "iris", version);
            assert_eq!(
                instance.plan("fabric", "1.21.1").blocked,
                Some(BlockReason::VersionUnknown {
                    name: "iris mod".into()
                }),
                "{version}"
            );
        }
    }

    /// Stages the small set and moves it with a rename that fails on the second file.
    fn fail_second_move(instance: &TempInstance, on_failure: impl Fn(&Path)) -> Result<(), String> {
        let row = small_row();
        let staging = staging_dir(&instance.0);
        std::fs::create_dir_all(&staging).unwrap();
        for m in &row.mods {
            std::fs::write(staging.join(&m.file_name), &m.id).unwrap();
        }
        let wanted: Vec<&CatalogMod> = row.mods.iter().collect();
        move_into_mods(&instance.0, &row, &wanted, |from, to| {
            if to.ends_with("beta.jar") {
                on_failure(&instance.0);
                return Err(std::io::Error::other("locked"));
            }
            std::fs::rename(from, to)
        })
    }

    #[test]
    fn a_failed_move_is_rolled_back() {
        let instance = TempInstance::new();
        assert_eq!(fail_second_move(&instance, |_| {}), Err("locked".into()));
        assert!(instance.mod_files().is_empty());
        assert!(!record_path(&instance.0).exists());
    }

    #[test]
    fn a_failed_rollback_keeps_the_record_so_the_set_can_be_removed() {
        let instance = TempInstance::new();
        let parked = instance.0.join("parked.jar");
        // A folder in the file's place makes the delete fail on every system.
        let result = fail_second_move(&instance, |dir| {
            let moved = dir.join("mods/alpha.jar");
            std::fs::rename(&moved, dir.join("parked.jar")).unwrap();
            std::fs::create_dir(&moved).unwrap();
        });
        assert_eq!(result, Err("partly-installed".into()));
        std::fs::remove_dir(instance.0.join("mods/alpha.jar")).unwrap();
        std::fs::rename(&parked, instance.0.join("mods/alpha.jar")).unwrap();
        assert_eq!(remove_set(&instance.0).unwrap().removed, 1);
        assert!(instance.mod_files().is_empty());
    }

    #[tokio::test]
    async fn an_unfit_set_goes_unless_the_game_runs() {
        let instance = TempInstance::new();
        instance.install().await.unwrap();
        let running = remove_unfit_set(&instance.0, || true);
        assert_eq!(running.unwrap_err(), "game-running");
        assert_eq!(instance.mod_files().len(), 2);
        assert_eq!(remove_unfit_set(&instance.0, || false).unwrap().removed, 2);
        assert!(instance.mod_files().is_empty());
    }

    #[test]
    fn a_running_game_without_a_set_does_not_block_a_version_change() {
        let instance = TempInstance::new();
        assert!(remove_unfit_set(&instance.0, || true).is_ok());
    }
}
