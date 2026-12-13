mod app_info;
mod commands;
pub mod error;
mod java_detection;

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::get_app_foundation_info,
            commands::scan_java_installations
        ])
        .run(tauri::generate_context!())
        .expect("error while running SHADOW MC HOST application");
}
