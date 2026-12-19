mod app_info;
mod commands;
pub mod error;
mod java_compatibility;
mod java_detection;
mod java_installer;
mod papermc;
mod prerequisites;
mod profile_storage;
mod readiness;
mod server_instances;
mod server_lifecycle;

use java_installer::JavaInstallManager;
use papermc::PaperCacheState;
use server_lifecycle::{ServerDownloadManager, ServerProcessManager};
use tauri::{Manager, RunEvent};

pub fn run() {
    let app = tauri::Builder::default()
        .manage(PaperCacheState::default())
        .manage(JavaInstallManager::default())
        .manage(ServerDownloadManager::default())
        .manage(ServerProcessManager::default())
        .invoke_handler(tauri::generate_handler![
            commands::get_app_foundation_info,
            commands::scan_java_installations,
            commands::get_papermc_versions,
            commands::get_papermc_version_details,
            commands::assess_papermc_java_compatibility,
            commands::load_onboarding_profile_state,
            commands::save_onboarding_draft,
            commands::complete_onboarding_profile,
            commands::update_local_profile,
            commands::reset_corrupted_profile,
            commands::get_system_readiness_snapshot,
            commands::check_papermc_network_availability,
            commands::evaluate_prerequisites,
            commands::get_java_install_options,
            commands::start_managed_java_install,
            commands::get_java_install_progress,
            commands::cancel_managed_java_install,
            commands::reset_java_install_state,
            commands::list_server_instances,
            commands::create_server_instance,
            commands::update_server_instance,
            commands::delete_server_instance,
            commands::open_instance_folder,
            commands::recover_instance_metadata,
            commands::get_instance_lifecycle_status,
            commands::start_papermc_server_download,
            commands::get_papermc_download_progress,
            commands::cancel_papermc_download,
            commands::accept_instance_eula,
            commands::initialize_server_instance,
            commands::start_server_instance,
            commands::stop_server_instance,
            commands::force_stop_server_instance,
            commands::get_instance_console_output
        ])
        .build(tauri::generate_context!())
        .expect("error while building SHADOW MC HOST application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            app_handle
                .state::<ServerProcessManager>()
                .shutdown_all_on_exit();
        }
    });
}
