






#[tauri::command]
pub fn window_minimize(window: tauri::Window) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn window_maximize(window: tauri::Window) -> Result<(), String> {
    if window.is_maximized().unwrap_or(false) {
        window.unmaximize().map_err(|e| e.to_string())
    } else {
        window.maximize().map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub fn window_close(window: tauri::Window) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn window_is_maximized(window: tauri::Window) -> Result<bool, String> {
    window.is_maximized().map_err(|e| e.to_string())
}





const MAIN_MIN: (f64, f64) = (1100.0, 680.0);
const MAIN_MAX: (f64, f64) = (1920.0, 1080.0);



fn configured_main_size() -> Option<(f64, f64)> {
    let config = crate::config::config_get();
    let auto = config
        .extra
        .get("windowAuto")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    if auto {
        return None;
    }
    let dim = |key: &str, min: f64, max: f64| {
        config
            .extra
            .get(key)
            .and_then(|v| v.as_f64())
            .map(|v| v.round().clamp(min, max))
    };
    let width = dim("windowWidth", MAIN_MIN.0, MAIN_MAX.0)?;
    let height = dim("windowHeight", MAIN_MIN.1, MAIN_MAX.1)?;
    Some((width, height))
}



/// Grows the splash window around its centre to `width` x `height`.
async fn grow(window: &tauri::WebviewWindow, width: f64, height: f64) -> tauri::Result<()> {
    use tauri::{PhysicalPosition, PhysicalSize};
    const DURATION: f64 = 0.35;

    let scale = window.scale_factor()?;
    let (size, at) = (window.outer_size()?, window.outer_position()?);
    let (from_w, from_h) = (f64::from(size.width), f64::from(size.height));
    let (to_w, to_h) = (width * scale, height * scale);
    let centre = (f64::from(at.x) + from_w / 2.0, f64::from(at.y) + from_h / 2.0);

    let start = std::time::Instant::now();
    loop {
        let t = (start.elapsed().as_secs_f64() / DURATION).min(1.0);
        let eased = 1.0 - (1.0 - t).powi(3);
        let (w, h) = (from_w + (to_w - from_w) * eased, from_h + (to_h - from_h) * eased);
        window.set_position(PhysicalPosition::new((centre.0 - w / 2.0) as i32, (centre.1 - h / 2.0) as i32))?;
        window.set_size(PhysicalSize::new(w as u32, h as u32))?;
        if t >= 1.0 {
            return Ok(());
        }
        tokio::time::sleep(std::time::Duration::from_millis(12)).await;
    }
}

/// Turns the splash window into the main window. The splash is white by then, so the
/// newly shown area is white too instead of flashing the dark start-up colour.
#[tauri::command]
pub async fn window_set_main_mode(window: tauri::WebviewWindow) -> Result<(), String> {
    use tauri::{utils::config::Color, LogicalSize, Size};
    let (width, height) = configured_main_size().unwrap_or(MAIN_MIN);
    let _ = window.set_background_color(Some(Color(255, 255, 255, 255)));
    // Linux compositors place and resize windows their own way; one step there.
    if cfg!(not(target_os = "linux")) && !window.is_maximized().unwrap_or(false) {
        let _ = grow(&window, width, height).await;
    }
    window.set_resizable(true).map_err(|e| e.to_string())?;
    // Only now: a minimum size makes the window jump to it.
    let _ = window.set_min_size(Some(Size::Logical(LogicalSize {
        width: MAIN_MIN.0,
        height: MAIN_MIN.1,
    })));
    let _ = window.set_max_size(Some(Size::Logical(LogicalSize {
        width: MAIN_MAX.0,
        height: MAIN_MAX.1,
    })));
    window
        .set_size(Size::Logical(LogicalSize { width, height }))
        .map_err(|e| e.to_string())?;
    // Wayland doesn't let apps place windows; the compositor decides there.
    let _ = window.center();
    let _ = window.set_background_color(Some(Color(17, 17, 17, 255)));
    Ok(())
}
