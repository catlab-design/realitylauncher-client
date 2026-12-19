//! Boost FPS: a pinned set of performance mods a player can add to their own
//! instance and remove again.

use std::collections::BTreeMap;

use once_cell::sync::Lazy;
use serde::Deserialize;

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
}
