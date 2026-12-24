//! Picks WebKitGTK's renderer on Linux.
//!
//! WebKitGTK's DMABuf renderer is faster, but on some GPU and driver
//! combinations it leaves the window blank or hangs. No list of GPUs tells which,
//! so the launcher tries it: a short-lived copy of itself (`PROBE_ARG`) opens a
//! tiny web view with DMABuf on and reads the pixels back from the real window.
//! The probe runs in the background after start-up and its result applies from
//! the next start. Until it has passed, and whenever anything is unknown,
//! `WEBKIT_DISABLE_DMABUF_RENDERER=1` is set.
//!
//! A start with DMABuf on is recorded as `Starting` until the UI has drawn; if
//! the next start still finds that, DMABuf stays off for this system. A new
//! launcher, WebKitGTK, graphics driver or GPU makes the result invalid.

#[cfg(target_os = "linux")]
pub use linux::{configure, run_probe_if_requested, spawn_probe_if_needed};

/// Called by the UI once it has drawn.
#[tauri::command]
pub fn renderer_ready() {
    #[cfg(target_os = "linux")]
    linux::mark_ready();
}

#[cfg(target_os = "linux")]
mod linux {
    use serde::{Deserialize, Serialize};
    use std::path::{Path, PathBuf};
    use std::process::{Command, Stdio};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::time::{Duration, Instant, UNIX_EPOCH};

    const DISABLE_DMABUF: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";
    const PROBE_ARG: &str = "--renderer-probe";
    const PROBE_DELAY: Duration = Duration::from_secs(8);
    const PROBE_TIMEOUT: Duration = Duration::from_secs(15);
    const MAX_ATTEMPTS: u32 = 2;

    static STARTED_WITH_DMABUF: AtomicBool = AtomicBool::new(false);
    static PROBE_NEEDED: AtomicBool = AtomicBool::new(false);

    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
    #[serde(rename_all = "camelCase")]
    enum Status {
        /// Not passed; `attempts` counts the probes started so far.
        Unproven,
        Works,
        /// The launcher started with DMABuf on and has not drawn yet.
        Starting,
    }

    #[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
    struct State {
        system: String,
        status: Status,
        attempts: u32,
    }

    #[derive(Debug, PartialEq, Eq)]
    enum Decision {
        UseDmabuf,
        Probe,
        KeepOff,
    }

    fn decide(state: Option<&State>, system: &str) -> Decision {
        match state.filter(|s| s.system == system) {
            None => Decision::Probe,
            Some(s) => match s.status {
                Status::Works => Decision::UseDmabuf,
                Status::Starting => Decision::KeepOff,
                Status::Unproven if s.attempts < MAX_ATTEMPTS => Decision::Probe,
                Status::Unproven => Decision::KeepOff,
            },
        }
    }

    fn state_path() -> PathBuf {
        crate::config::default_launcher_dir().join("renderer.json")
    }

    fn load() -> Option<State> {
        serde_json::from_slice(&std::fs::read(state_path()).ok()?).ok()
    }

    fn save(system: &str, status: Status, attempts: u32) -> bool {
        let state = State { system: system.to_string(), status, attempts };
        let path = state_path();
        let tmp = path.with_extension("json.tmp");
        let result = serde_json::to_vec_pretty(&state)
            .map_err(std::io::Error::from)
            .and_then(|bytes| {
                std::fs::create_dir_all(crate::config::default_launcher_dir())?;
                std::fs::write(&tmp, bytes)?;
                std::fs::rename(&tmp, &path)
            });
        if let Err(e) = &result {
            log::warn!("[Renderer] Cannot save the renderer check: {e}");
        }
        result.is_ok()
    }

    fn read_trimmed(path: impl AsRef<Path>) -> String {
        std::fs::read_to_string(path).unwrap_or_default().trim().to_string()
    }

    fn gpus() -> Vec<String> {
        let mut gpus: Vec<String> = std::fs::read_dir("/sys/class/drm")
            .into_iter()
            .flatten()
            .flatten()
            .filter(|e| {
                let name = e.file_name().to_string_lossy().into_owned();
                name.strip_prefix("card").is_some_and(|n| n.parse::<u32>().is_ok())
            })
            .map(|e| {
                let device = e.path().join("device");
                let driver = std::fs::read_link(device.join("driver"))
                    .ok()
                    .and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()))
                    .unwrap_or_default();
                format!(
                    "{driver}:{}:{}",
                    read_trimmed(device.join("vendor")),
                    read_trimmed(device.join("device"))
                )
            })
            .collect();
        gpus.sort();
        gpus
    }

    /// Mesa's libgbm changes with every Mesa update.
    fn mesa_stamp() -> u64 {
        [
            "/usr/lib/libgbm.so.1",
            "/usr/lib64/libgbm.so.1",
            "/usr/lib/x86_64-linux-gnu/libgbm.so.1",
            "/usr/lib/aarch64-linux-gnu/libgbm.so.1",
        ]
        .iter()
        .find_map(|p| std::fs::metadata(p).ok()?.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_secs())
    }

    fn webkit_version() -> String {
        // SAFETY: these only return compile-time constants of the loaded library.
        unsafe {
            format!(
                "{}.{}.{}",
                webkit2gtk::ffi::webkit_get_major_version(),
                webkit2gtk::ffi::webkit_get_minor_version(),
                webkit2gtk::ffi::webkit_get_micro_version()
            )
        }
    }

    fn system_id(gpus: &[String]) -> String {
        format!(
            "launcher {} | webkit {} | kernel {} | mesa {} | {}",
            env!("CARGO_PKG_VERSION"),
            webkit_version(),
            read_trimmed("/proc/sys/kernel/osrelease"),
            mesa_stamp(),
            gpus.join(", ")
        )
    }

    /// Why DMABuf is not even worth probing here, if so.
    fn unsupported(gpus: &[String], nvidia: bool, x11: bool, display: &str) -> Option<&'static str> {
        if nvidia {
            Some("NVIDIA's proprietary driver")
        } else if gpus.is_empty() {
            Some("no GPU found")
        } else if !x11 {
            Some("native Wayland")
        } else if !display.starts_with(':') {
            Some("remote display")
        } else {
            None
        }
    }

    /// Runs before GTK starts, after `wayland::configure_launcher`. A value the
    /// player set is never changed.
    pub fn configure() {
        if std::env::var_os(DISABLE_DMABUF).is_some() {
            return;
        }
        let gpus = gpus();
        let nvidia = Path::new("/proc/driver/nvidia/version").exists();
        let x11 = match std::env::var("GDK_BACKEND") {
            Ok(backend) if !backend.is_empty() => backend == "x11",
            _ => !crate::wayland::session().wayland,
        };
        let display = std::env::var("DISPLAY").unwrap_or_default();

        if let Some(reason) = unsupported(&gpus, nvidia, x11, &display) {
            println!("[Renderer] DMABuf off: {reason}");
        } else {
            let system = system_id(&gpus);
            match decide(load().as_ref(), &system) {
                // Without the record a blank window could not be noticed next time.
                Decision::UseDmabuf if save(&system, Status::Starting, 0) => {
                    STARTED_WITH_DMABUF.store(true, Ordering::SeqCst);
                    println!("[Renderer] DMABuf on");
                    return;
                }
                Decision::Probe => {
                    PROBE_NEEDED.store(true, Ordering::SeqCst);
                    println!("[Renderer] DMABuf off until it has been checked");
                }
                _ => println!("[Renderer] DMABuf off: it did not work on this system"),
            }
        }
        std::env::set_var(DISABLE_DMABUF, "1");
    }

    pub fn mark_ready() {
        if STARTED_WITH_DMABUF.swap(false, Ordering::SeqCst) {
            save(&system_id(&gpus()), Status::Works, 0);
        }
    }

    pub fn spawn_probe_if_needed() {
        if !PROBE_NEEDED.swap(false, Ordering::SeqCst) {
            return;
        }
        std::thread::spawn(|| {
            std::thread::sleep(PROBE_DELAY);
            let system = system_id(&gpus());
            let attempts = load().filter(|s| s.system == system).map_or(0, |s| s.attempts) + 1;
            // Saved first, so a probe that takes the session down still counts.
            if !save(&system, Status::Unproven, attempts) {
                return;
            }
            let works = probe();
            if works {
                save(&system, Status::Works, 0);
            }
            println!("[Renderer] DMABuf check {}", if works { "passed; on from the next start" } else { "failed" });
        });
    }

    fn probe() -> bool {
        let Ok(exe) = std::env::current_exe() else { return false };
        let child = Command::new(exe)
            .arg(PROBE_ARG)
            .env_remove(DISABLE_DMABUF)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
        let Ok(mut child) = child else { return false };
        let deadline = Instant::now() + PROBE_TIMEOUT;
        loop {
            match child.try_wait() {
                Ok(Some(status)) => return status.success(),
                Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(100)),
                _ => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return false;
                }
            }
        }
    }

    /// The page starts red and turns green after a few composited frames, so a
    /// pass means that frames keep arriving, not only the first one.
    const PROBE_PAGE: &str = "<body style='margin:0;background:#f00'>\
        <div id=a style='width:100vw;height:100vh;background:#f00;will-change:transform'></div>\
        <script>let n=0;function f(){if(++n===5)a.style.background='#00c850';else requestAnimationFrame(f)}\
        requestAnimationFrame(f)</script>";

    fn is_probe_green(rgb: &[u8]) -> bool {
        matches!(rgb, [r, g, b, ..] if *r < 40 && (170..=230).contains(g) && (50..=110).contains(b))
    }

    /// Probe process entry point; never returns when `PROBE_ARG` was given.
    pub fn run_probe_if_requested() {
        if std::env::args().nth(1).as_deref() != Some(PROBE_ARG) {
            return;
        }
        use gtk::prelude::*;
        use webkit2gtk::WebViewExt;

        // Also ends the probe if the launcher is gone or GTK is stuck.
        std::thread::spawn(|| {
            std::thread::sleep(PROBE_TIMEOUT);
            std::process::exit(1);
        });
        if gtk::init().is_err() {
            std::process::exit(1);
        }
        const SIZE: i32 = 32;
        let window = gtk::Window::new(gtk::WindowType::Popup);
        window.set_default_size(SIZE, SIZE);
        window.set_accept_focus(false);
        let view = webkit2gtk::WebView::with_context(&webkit2gtk::WebContext::new_ephemeral());
        window.add(&view);
        view.load_html(PROBE_PAGE, None);
        view.connect_web_process_terminated(|_, _| std::process::exit(1));
        window.show_all();
        gtk::glib::timeout_add_local(Duration::from_millis(50), move || {
            let green = window
                .window()
                .and_then(|w| w.pixbuf(SIZE / 2, SIZE / 2, 1, 1))
                .is_some_and(|p| is_probe_green(&p.read_pixel_bytes()));
            if green {
                std::process::exit(0);
            }
            gtk::glib::ControlFlow::Continue
        });
        gtk::main();
        std::process::exit(1);
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn state(status: Status, attempts: u32) -> State {
            State { system: "a".into(), status, attempts }
        }

        #[test]
        fn dmabuf_is_used_only_after_a_pass_on_the_same_system() {
            assert_eq!(decide(None, "a"), Decision::Probe);
            assert_eq!(decide(Some(&state(Status::Works, 0)), "a"), Decision::UseDmabuf);
            assert_eq!(decide(Some(&state(Status::Works, 0)), "b"), Decision::Probe);
        }

        #[test]
        fn failures_keep_it_off_until_the_system_changes() {
            assert_eq!(decide(Some(&state(Status::Starting, 0)), "a"), Decision::KeepOff);
            assert_eq!(decide(Some(&state(Status::Starting, 0)), "b"), Decision::Probe);
            assert_eq!(decide(Some(&state(Status::Unproven, 1)), "a"), Decision::Probe);
            assert_eq!(decide(Some(&state(Status::Unproven, MAX_ATTEMPTS)), "a"), Decision::KeepOff);
        }

        #[test]
        fn known_bad_setups_are_not_probed() {
            let gpu = ["amdgpu:0x1002:0x9874".to_string()];
            assert_eq!(unsupported(&gpu, false, true, ":0.0"), None);
            assert!(unsupported(&gpu, true, true, ":0").is_some());
            assert!(unsupported(&[], false, true, ":0").is_some());
            assert!(unsupported(&gpu, false, false, ":0").is_some());
            assert!(unsupported(&gpu, false, true, "localhost:10.0").is_some());
        }

        #[test]
        fn only_the_final_colour_passes() {
            assert!(is_probe_green(&[0, 200, 80]));
            for other in [[255, 0, 0], [0, 0, 0], [255, 255, 255], [53, 53, 53]] {
                assert!(!is_probe_green(&other));
            }
            assert!(!is_probe_green(&[]));
        }
    }
}
