use serde::Serialize;
use std::sync::Mutex;
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    name: &'static str,
    version: &'static str,
    os: &'static str,
    arch: &'static str,
    /// The shell is a thin wrapper: all audio and model work lives in the
    /// local FastAPI sidecar process.
    backend: &'static str,
}

/// Handle to the spawned FastAPI sidecar so it can be stopped on exit.
struct BackendProcess(Mutex<Option<CommandChild>>);

/// Small handshake command so the web UI can verify it is running inside Tauri.
#[tauri::command]
fn app_info() -> AppInfo {
    AppInfo {
        name: "VoxLink",
        version: env!("CARGO_PKG_VERSION"),
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        backend: "http://127.0.0.1:8000",
    }
}

/// Open or close the frameless, always-on-top presentation companion.
///
/// The widget is a separate `WebviewWindow` that renders `index.html?widget=1`.
/// It floats top-center above Zoom/Meet/Teams with live subtitles, the current
/// section, its countdown, key points and a sticky transport bar. Keeping it
/// transparent and decoration-free lets it sit over a call without a title bar.
/// It is created lazily so a user who never opens it pays nothing at startup.
#[tauri::command]
fn toggle_widget(app: tauri::AppHandle, open: bool) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("widget") {
        if open {
            window.show().map_err(|error| error.to_string())?;
            window.set_focus().map_err(|error| error.to_string())?;
        } else {
            window.close().map_err(|error| error.to_string())?;
        }
        return Ok(());
    }

    if !open {
        return Ok(());
    }

    const WIDTH: f64 = 720.0;
    const HEIGHT: f64 = 380.0;
    const TOP_MARGIN: f64 = 12.0;

    let mut builder = WebviewWindowBuilder::new(
        &app,
        "widget",
        WebviewUrl::App("index.html?widget=1".into()),
    )
    .title("VoxLink Widget")
    .inner_size(WIDTH, HEIGHT)
    .min_inner_size(480.0, 260.0)
    .max_inner_size(1400.0, 800.0)
    .transparent(true)
    .decorations(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .visible(true);

    // Top-center: offset by half the remaining width so the companion sits on
    // the horizontal axis of the primary monitor, not at a fixed left edge.
    if let Ok(Some(monitor)) = app.primary_monitor() {
        let scale = monitor.scale_factor();
        let monitor_width = monitor.size().width as f64 / scale;
        let x = ((monitor_width - WIDTH) / 2.0).max(0.0);
        builder = builder.position(x, TOP_MARGIN);
    }

    // A drop shadow would paint an opaque rectangle around a transparent
    // window on Windows and macOS.
    #[cfg(any(target_os = "windows", target_os = "macos"))]
    {
        builder = builder.shadow(false);
    }

    builder.build().map_err(|error| error.to_string())?;
    Ok(())
}

/// Start the bundled backend. A missing sidecar is non-fatal: `tauri dev`
/// users usually run `npm run server` in a separate terminal instead.
fn spawn_backend(app: &tauri::AppHandle) {
    let command = match app.shell().sidecar("voxlink-server") {
        Ok(command) => command,
        Err(error) => {
            eprintln!("[voxlink] sidecar not bundled ({error}); using the external dev server");
            return;
        }
    };

    match command.spawn() {
        Ok((mut receiver, child)) => {
            app.manage(BackendProcess(Mutex::new(Some(child))));
            tauri::async_runtime::spawn(async move {
                while let Some(event) = receiver.recv().await {
                    match event {
                        CommandEvent::Stdout(line) | CommandEvent::Stderr(line) => {
                            eprintln!("[voxlink-server] {}", String::from_utf8_lossy(&line));
                        }
                        CommandEvent::Terminated(payload) => {
                            eprintln!("[voxlink-server] exited with {:?}", payload.code);
                            break;
                        }
                        _ => {}
                    }
                }
            });
        }
        Err(error) => eprintln!("[voxlink] could not start the sidecar: {error}"),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![app_info, toggle_widget])
        .setup(|app| {
            spawn_backend(&app.handle());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building the VoxLink shell")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                if let Some(state) = app.try_state::<BackendProcess>() {
                    if let Ok(mut guard) = state.0.lock() {
                        if let Some(mut child) = guard.take() {
                            let _ = child.kill();
                        }
                    }
                }
            }
        });
}
