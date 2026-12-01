use serde::Serialize;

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![app_info])
        .run(tauri::generate_context!())
        .expect("error while running the VoxLink shell");
}
