mod app_info;
mod commands;
pub mod error;
mod java_compatibility;
mod java_detection;
mod java_installer;
mod papermc;
mod player_admin;
mod prerequisites;
mod profile_storage;
mod readiness;
mod server_config;
mod server_instances;
mod server_lifecycle;
mod startup_config;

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
            commands::get_instance_console_output,
            commands::send_server_command,
            commands::list_instance_log_files,
            commands::read_instance_log_file,
            commands::load_server_properties,
            commands::save_server_properties,
            commands::list_server_config_backups,
            commands::restore_server_properties_backup,
            commands::get_instance_startup_config,
            commands::save_instance_startup_config,
            commands::get_player_admin_snapshot,
            commands::query_online_players,
            commands::manage_whitelist,
            commands::manage_operator,
            commands::kick_online_player,
            commands::manage_player_ban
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
