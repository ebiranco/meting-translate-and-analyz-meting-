use serde::Serialize;
use std::sync::Mutex;
use tauri::{Manager, RunEvent};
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
        .invoke_handler(tauri::generate_handler![app_info])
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
