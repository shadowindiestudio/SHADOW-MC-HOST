mod app_info;
mod commands;
pub mod error;
mod java_compatibility;
mod java_detection;
mod papermc;

use papermc::PaperCacheState;

pub fn run() {
    tauri::Builder::default()
        .manage(PaperCacheState::default())
        .invoke_handler(tauri::generate_handler![
            commands::get_app_foundation_info,
            commands::scan_java_installations,
            commands::get_papermc_versions,
            commands::get_papermc_version_details,
            commands::assess_papermc_java_compatibility
        ])
        .run(tauri::generate_context!())
        .expect("error while running SHADOW MC HOST application");
}
