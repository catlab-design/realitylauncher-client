//! JVM presets: named choices turned into flags for the Java that will run.

use crate::config::LauncherConfig;
use crate::instances::GameInstance;
use once_cell::sync::Lazy;
use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Preset {
    Standard,
    Smooth,
    Throughput,
    LowMemory,
}

#[derive(Debug, PartialEq, Eq)]
enum Choice {
    Preset(Preset),
    /// The player's own arguments, passed as they are.
    Custom(String),
}

/// `None` for a missing or unknown name, so a config from a newer launcher still works.
fn parse(name: Option<&str>, arguments: Option<&str>) -> Option<Choice> {
    Some(match name? {
        "standard" => Choice::Preset(Preset::Standard),
        "smooth" => Choice::Preset(Preset::Smooth),
        "throughput" => Choice::Preset(Preset::Throughput),
        "low-memory" => Choice::Preset(Preset::LowMemory),
        "custom" => Choice::Custom(arguments.unwrap_or_default().to_string()),
        _ => return None,
    })
}

/// A preset that means the same on every PC, unlike typed arguments.
pub fn is_built_in(name: &str) -> bool {
    matches!(parse(Some(name), None), Some(Choice::Preset(_)))
}

/// The instance's choice, else the launcher's. Arguments stored before presets
/// existed count as custom.
fn choose(instance: &GameInstance, config: &LauncherConfig) -> Choice {
    let global = |key: &str| config.extra.get(key).and_then(|v| v.as_str());
    let own = instance.java_arguments.as_deref();
    parse(instance.jvm_preset.as_deref(), own)
        .or_else(|| own.map(|arguments| Choice::Custom(arguments.to_string())))
        .or_else(|| parse(global("jvmPreset"), global("javaArguments")))
        .unwrap_or_else(|| Choice::Custom(global("javaArguments").unwrap_or_default().to_string()))
}

fn flags(preset: Preset, java_major: i32) -> &'static [&'static str] {
    match preset {
        Preset::Standard => &[],
        // Plain UseZGC is the older, slower kind on 21 and 22; later versions dropped the switch.
        Preset::Smooth if java_major >= 23 => &["-XX:+UseZGC"],
        Preset::Smooth if java_major >= 21 => &["-XX:+UseZGC", "-XX:+ZGenerational"],
        // What Mojang ships for PCs that can't run ZGC.
        Preset::Smooth => &[
            "-XX:+UnlockExperimentalVMOptions",
            "-XX:+UseG1GC",
            "-XX:G1NewSizePercent=20",
            "-XX:G1ReservePercent=20",
            "-XX:MaxGCPauseMillis=50",
            "-XX:G1HeapRegionSize=32M",
        ],
        Preset::Throughput => &["-XX:+UseParallelGC"],
        // SerialGC saved nothing and froze the game for most of a second:
        // docs/superpowers/specs/2026-12-20-jvm-presets-results.md
        Preset::LowMemory if java_major >= 25 => &[
            "-XX:+UseG1GC",
            "-XX:+UseStringDeduplication",
            "-XX:MinHeapFreeRatio=10",
            "-XX:MaxHeapFreeRatio=30",
            "-XX:+UseCompactObjectHeaders",
        ],
        Preset::LowMemory => &[
            "-XX:+UseG1GC",
            "-XX:+UseStringDeduplication",
            "-XX:MinHeapFreeRatio=10",
            "-XX:MaxHeapFreeRatio=30",
        ],
    }
}

/// Java path, its modification time, the heap limit and the flags.
type Tried = (String, Option<SystemTime>, u32, &'static [&'static str]);

static ACCEPTED: Lazy<Mutex<HashMap<Tried, bool>>> = Lazy::new(Default::default);

/// Whether this Java starts with these flags. Asked once per Java, heap size and preset.
fn accepted(java: &str, ram_mb: u32, flags: &'static [&'static str]) -> bool {
    let modified = std::fs::metadata(java).and_then(|m| m.modified()).ok();
    let key = (java.to_string(), modified, ram_mb, flags);
    if let Some(known) = ACCEPTED.lock().unwrap_or_else(|e| e.into_inner()).get(&key) {
        return *known;
    }
    let ok = crate::launcher::java_command(java)
        .arg(format!("-Xmx{ram_mb}M"))
        .args(flags)
        .arg("-version")
        .output()
        .is_ok_and(|output| output.status.success());
    ACCEPTED.lock().unwrap_or_else(|e| e.into_inner()).insert(key, ok);
    ok
}

fn preset_args(preset: Preset, java: &str, ram_mb: u32) -> Vec<String> {
    if preset == Preset::Standard {
        return Vec::new();
    }
    let Ok(major) = crate::launcher::get_java_major_version(java) else {
        crate::launch_log::info("JVM preset skipped: the Java version could not be read");
        return Vec::new();
    };
    let flags = flags(preset, major);
    if !accepted(java, ram_mb, flags) {
        crate::launch_log::info(format!("JVM preset skipped: Java {major} does not accept {}", flags.join(" ")));
        return Vec::new();
    }
    crate::launch_log::info(format!("JVM preset: {}", flags.join(" ")));
    flags.iter().map(|f| f.to_string()).collect()
}

/// The extra JVM arguments for one launch. A preset this Java refuses is left
/// out, so it can never be the reason a game doesn't start.
pub async fn launch_args(instance: &GameInstance, config: &LauncherConfig, java: &Path, ram_mb: u32) -> Vec<String> {
    let preset = match choose(instance, config) {
        Choice::Custom(arguments) => return arguments.split_whitespace().map(String::from).collect(),
        Choice::Preset(preset) => preset,
    };
    let java = java.to_string_lossy().to_string();
    let work = tokio::task::spawn_blocking(move || preset_args(preset, &java, ram_mb));
    match tokio::time::timeout(Duration::from_secs(15), work).await {
        Ok(Ok(args)) => args,
        _ => Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn instance(preset: Option<&str>, arguments: Option<&str>) -> GameInstance {
        let mut instance: GameInstance = serde_json::from_value(serde_json::json!({
            "id": "a", "name": "A", "minecraftVersion": "1.21.1", "loader": "fabric", "createdAt": "",
            "totalPlayTime": 0, "gameDirectory": ""
        }))
        .unwrap();
        instance.jvm_preset = preset.map(String::from);
        instance.java_arguments = arguments.map(String::from);
        instance
    }

    fn config(preset: Option<&str>, arguments: Option<&str>) -> LauncherConfig {
        let mut config = LauncherConfig::default();
        let mut set = |key: &str, value: Option<&str>| {
            if let Some(value) = value {
                config.extra.insert(key.into(), value.into());
            }
        };
        set("jvmPreset", preset);
        set("javaArguments", arguments);
        config
    }

    fn custom(arguments: &str) -> Choice {
        Choice::Custom(arguments.into())
    }

    #[test]
    fn arguments_from_before_presets_still_apply() {
        assert_eq!(choose(&instance(None, None), &config(None, Some("-Da=1"))), custom("-Da=1"));
        assert_eq!(choose(&instance(None, Some("-Db=2")), &config(None, Some("-Da=1"))), custom("-Db=2"));
        // An instance that was told to use no arguments keeps using none.
        assert_eq!(choose(&instance(None, Some("")), &config(Some("smooth"), None)), custom(""));
        assert_eq!(choose(&instance(None, None), &config(None, None)), custom(""));
    }

    #[test]
    fn the_instance_choice_wins_and_presets_hide_old_arguments() {
        let global = config(Some("smooth"), Some("-Da=1"));
        assert_eq!(choose(&instance(None, None), &global), Choice::Preset(Preset::Smooth));
        assert_eq!(choose(&instance(Some("standard"), Some("-Db=2")), &global), Choice::Preset(Preset::Standard));
        assert_eq!(choose(&instance(Some("custom"), Some("-Db=2")), &global), custom("-Db=2"));
        assert_eq!(choose(&instance(Some("from-the-future"), None), &global), Choice::Preset(Preset::Smooth));
    }

    #[test]
    fn generational_zgc_is_only_asked_for_where_the_switch_exists() {
        assert!(flags(Preset::Smooth, 17).contains(&"-XX:+UseG1GC"));
        assert!(flags(Preset::Smooth, 21).contains(&"-XX:+ZGenerational"));
        assert_eq!(flags(Preset::Smooth, 25), ["-XX:+UseZGC"]);
        assert!(flags(Preset::Standard, 21).is_empty());
    }

    #[test]
    fn saving_memory_asks_for_compact_headers_only_where_they_are_supported() {
        assert!(flags(Preset::LowMemory, 25).contains(&"-XX:+UseCompactObjectHeaders"));
        assert!(!flags(Preset::LowMemory, 24).contains(&"-XX:+UseCompactObjectHeaders"));
        assert!(flags(Preset::LowMemory, 8).contains(&"-XX:+UseStringDeduplication"));
    }

    #[test]
    fn experimental_options_are_unlocked_first() {
        assert_eq!(flags(Preset::Smooth, 8)[0], "-XX:+UnlockExperimentalVMOptions");
    }

    #[cfg(unix)]
    #[test]
    fn flags_java_refuses_are_left_out() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("reality-jvm-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let fake = |name: &str, refused: &str| {
            let path = dir.join(name);
            let script = format!(
                "#!/bin/sh\ncase \"$*\" in *{refused}*) exit 1;; esac\necho 'openjdk version \"17.0.1\"' >&2\n"
            );
            std::fs::write(&path, script).unwrap();
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
            path.to_string_lossy().to_string()
        };
        assert_eq!(preset_args(Preset::Throughput, &fake("ok", "UseZGC"), 1024), ["-XX:+UseParallelGC"]);
        assert!(preset_args(Preset::Throughput, &fake("refuses", "UseParallelGC"), 1024).is_empty());
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// `REALITY_JAVAS=<java>:<java> cargo test --lib every_preset_starts -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn every_preset_starts_on_real_java() {
        for java in std::env::var("REALITY_JAVAS").unwrap().split(':') {
            for preset in [Preset::Smooth, Preset::Throughput, Preset::LowMemory] {
                let args = preset_args(preset, java, 2048);
                println!("{java} {preset:?} {args:?}");
                assert!(!args.is_empty());
            }
        }
    }
}
