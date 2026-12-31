use crate::app_info::{get_foundation_info, AppFoundationInfo};
use crate::connectivity::{
    get_network_connectivity_snapshot_in_dir, GetNetworkConnectivitySnapshotInput,
    NetworkConnectivitySnapshot,
};
use crate::error::{AppError, AppResult};
use crate::java_compatibility::{
    assess_compatibility, JavaCompatibilityCandidate, PaperJavaCompatibilityReport,
};
use crate::java_detection::{scan_java_installations_with_managed_root, JavaScanReport};
use crate::java_installer::{
    resolve_managed_java_root, GetJavaInstallOptionsInput, JavaInstallJobStatus,
    JavaInstallManager, JavaInstallOptionsReport, OperationIdInput, StartJavaInstallInput,
};
use crate::papermc::{
    get_papermc_version_details as fetch_papermc_version_details,
    get_papermc_versions as fetch_papermc_versions, validate_minecraft_version, PaperCacheState,
    PaperVersionBuildsReport, PaperVersionsCatalog,
};
use crate::player_admin::{
    get_player_admin_snapshot_in_dir, kick_online_player_in_dir, manage_operator_in_dir,
    manage_player_ban_in_dir, manage_whitelist_in_dir, query_online_players_in_dir,
    GetPlayerAdminSnapshotInput, KickOnlinePlayerInput, ManageOperatorInput, ManagePlayerBanInput,
    ManageWhitelistInput, PlayerActionResult, PlayerAdminSnapshot, QueryOnlinePlayersInput,
};
use crate::prerequisites::{
    build_prerequisites_report, EvaluatePrerequisitesInput, PrerequisitesReport,
};
use crate::profile_storage::{
    complete_onboarding_in_dir, load_profile_state_from_dir, reset_corrupted_profile_in_dir,
    save_onboarding_draft_in_dir, update_local_profile_in_dir, CompleteOnboardingInput,
    SaveOnboardingDraftInput, StartupProfileState, UpdateProfileInput,
};
use crate::readiness::{
    check_papermc_network_availability as probe_papermc_network,
    get_system_readiness_snapshot_in_dir, NetworkAvailabilityReport, SystemReadinessSnapshot,
};
use crate::server_config::{
    list_server_config_backups_in_dir, load_server_properties_in_dir,
    restore_server_properties_backup_in_dir, save_server_properties_in_dir, ConfigBackupEntry,
    RestoreServerPropertiesInput, RestoreServerPropertiesResult, SaveServerPropertiesInput,
    SaveServerPropertiesResult, ServerPropertiesSnapshot,
};
use crate::server_instances::{
    create_server_instance_in_dir, delete_server_instance_in_dir, list_server_instances_in_dir,
    open_instance_folder_in_dir, read_instance_record_in_dir, recover_instance_metadata_in_dir,
    resolve_instances_root, resolve_managed_instance_dir, update_server_instance_in_dir,
    validate_instance_id, verify_existing_instance_containment, CreateServerInstanceInput,
    DeleteServerInstanceInput, DeleteServerInstanceResult, InstanceIdInput,
    ServerInstanceMutationResult, ServerInstancesListReport, UpdateServerInstanceInput,
};
use crate::server_lifecycle::{
    accept_instance_eula_in_dir, get_instance_lifecycle_snapshot_in_dir,
    initialize_server_instance_in_dir, list_instance_log_files_in_dir,
    read_instance_log_file_in_dir, reconcile_instance_list_report, AcceptEulaInput,
    ConsoleOutputReport, ForceStopServerInput, GetConsoleOutputInput, InstanceLifecycleSnapshot,
    InstanceLogContentReport, InstanceLogFilesReport, PaperDownloadProgress,
    ReadInstanceLogFileInput, SendServerCommandInput, SendServerCommandResult,
    ServerDownloadManager, ServerProcessManager, StartPaperDownloadInput,
};
use crate::startup_config::{
    get_instance_startup_config_in_dir, save_instance_startup_config_in_dir,
    InstanceStartupConfigSnapshot, SaveInstanceStartupConfigInput, SaveInstanceStartupConfigResult,
};
use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};

fn resolve_app_data_dir(app: &AppHandle) -> AppResult<PathBuf> {
    app.path().app_data_dir().map_err(|err| {
        AppError::Internal(format!(
            "Could not resolve application data directory: {err}"
        ))
    })
}

#[tauri::command]
pub fn get_app_foundation_info() -> AppResult<AppFoundationInfo> {
    Ok(get_foundation_info())
}

#[tauri::command]
pub async fn scan_java_installations(app: AppHandle) -> AppResult<JavaScanReport> {
    let managed_root = app
        .path()
        .app_data_dir()
        .ok()
        .map(|d| resolve_managed_java_root(&d));
    tauri::async_runtime::spawn_blocking(move || {
        scan_java_installations_with_managed_root(managed_root.as_deref())
    })
    .await
    .map_err(|err| AppError::Internal(format!("Java scan task failed: {err}")))
}

#[tauri::command]
pub async fn get_papermc_versions(
    cache: State<'_, PaperCacheState>,
    force_refresh: Option<bool>,
) -> AppResult<PaperVersionsCatalog> {
    fetch_papermc_versions(&cache, force_refresh.unwrap_or(false)).await
}

#[tauri::command]
pub async fn get_papermc_version_details(
    cache: State<'_, PaperCacheState>,
    version: String,
    force_refresh: Option<bool>,
) -> AppResult<PaperVersionBuildsReport> {
    fetch_papermc_version_details(&cache, &version, force_refresh.unwrap_or(false)).await
}

#[tauri::command]
pub fn assess_papermc_java_compatibility(
    cache: State<'_, PaperCacheState>,
    version: String,
    minimum_java_version: Option<u32>,
    installations: Vec<JavaCompatibilityCandidate>,
) -> AppResult<PaperJavaCompatibilityReport> {
    let validated_version = validate_minecraft_version(&version)?;
    let authoritative_min = cache
        .get_cached_minimum_java(&validated_version)
        .unwrap_or(minimum_java_version);
    Ok(assess_compatibility(
        &validated_version,
        authoritative_min,
        &installations,
    ))
}

#[tauri::command]
pub async fn load_onboarding_profile_state(app: AppHandle) -> AppResult<StartupProfileState> {
    let data_dir = resolve_app_data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || load_profile_state_from_dir(&data_dir))
        .await
        .map_err(|err| AppError::Internal(format!("Profile load task failed: {err}")))
}

#[tauri::command]
pub async fn save_onboarding_draft(
    app: AppHandle,
    draft: SaveOnboardingDraftInput,
) -> AppResult<StartupProfileState> {
    let data_dir = resolve_app_data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || save_onboarding_draft_in_dir(&data_dir, draft))
        .await
        .map_err(|err| AppError::Internal(format!("Onboarding draft save failed: {err}")))?
}

#[tauri::command]
pub async fn complete_onboarding_profile(
    app: AppHandle,
    input: CompleteOnboardingInput,
) -> AppResult<StartupProfileState> {
    let data_dir = resolve_app_data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || complete_onboarding_in_dir(&data_dir, input))
        .await
        .map_err(|err| AppError::Internal(format!("Profile completion task failed: {err}")))?
}

#[tauri::command]
pub async fn update_local_profile(
    app: AppHandle,
    input: UpdateProfileInput,
) -> AppResult<StartupProfileState> {
    let data_dir = resolve_app_data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || update_local_profile_in_dir(&data_dir, input))
        .await
        .map_err(|err| AppError::Internal(format!("Profile update task failed: {err}")))?
}

#[tauri::command]
pub async fn reset_corrupted_profile(app: AppHandle) -> AppResult<StartupProfileState> {
    let data_dir = resolve_app_data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || reset_corrupted_profile_in_dir(&data_dir))
        .await
        .map_err(|err| AppError::Internal(format!("Profile reset task failed: {err}")))?
}

#[tauri::command]
pub async fn get_system_readiness_snapshot(app: AppHandle) -> AppResult<SystemReadinessSnapshot> {
    let data_dir = resolve_app_data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || get_system_readiness_snapshot_in_dir(&data_dir))
        .await
        .map_err(|err| AppError::Internal(format!("System readiness check failed: {err}")))
}

#[tauri::command]
pub async fn check_papermc_network_availability(
    cache: State<'_, PaperCacheState>,
) -> AppResult<NetworkAvailabilityReport> {
    Ok(probe_papermc_network(cache.client()).await)
}

#[tauri::command]
pub async fn evaluate_prerequisites(
    app: AppHandle,
    cache: State<'_, PaperCacheState>,
    installer: State<'_, JavaInstallManager>,
    input: EvaluatePrerequisitesInput,
) -> AppResult<PrerequisitesReport> {
    let data_dir = resolve_app_data_dir(&app)?;
    let authoritative_min = match input.selected_paper_version.as_deref() {
        Some(raw_ver) => {
            let valid_ver = validate_minecraft_version(raw_ver)?;
            cache
                .get_cached_minimum_java(&valid_ver)
                .unwrap_or(input.minimum_java_version)
        }
        None => input.minimum_java_version,
    };
    let install_hint = installer.current_summary_hint();

    tauri::async_runtime::spawn_blocking(move || {
        let profile_state = load_profile_state_from_dir(&data_dir);
        let readiness = get_system_readiness_snapshot_in_dir(&data_dir);
        build_prerequisites_report(
            &profile_state,
            &readiness,
            input.selected_paper_version.as_deref(),
            authoritative_min,
            input.java_scan_run,
            &input.installations,
            input.network_checked,
            input.network_reachable,
            install_hint.as_ref(),
        )
    })
    .await
    .map_err(|err| AppError::Internal(format!("Prerequisite evaluation failed: {err}")))
}

#[tauri::command]
pub async fn get_java_install_options(
    app: AppHandle,
    installer: State<'_, JavaInstallManager>,
    input: GetJavaInstallOptionsInput,
) -> AppResult<JavaInstallOptionsReport> {
    let data_dir = resolve_app_data_dir(&app)?;
    let info = get_foundation_info();
    installer
        .fetch_install_options(
            &data_dir,
            input.target_major_version,
            info.host_os,
            info.host_arch,
        )
        .await
}

#[tauri::command]
pub fn start_managed_java_install(
    installer: State<'_, JavaInstallManager>,
    input: StartJavaInstallInput,
) -> AppResult<JavaInstallJobStatus> {
    installer.start_install(input)
}

#[tauri::command]
pub fn get_java_install_progress(
    installer: State<'_, JavaInstallManager>,
    operation_id: Option<String>,
) -> AppResult<Option<JavaInstallJobStatus>> {
    installer.get_progress(operation_id.as_deref())
}

#[tauri::command]
pub fn cancel_managed_java_install(
    installer: State<'_, JavaInstallManager>,
    input: OperationIdInput,
) -> AppResult<JavaInstallJobStatus> {
    installer.cancel_install(&input.operation_id)
}

#[tauri::command]
pub fn reset_java_install_state(installer: State<'_, JavaInstallManager>) -> AppResult<()> {
    installer.reset_finished_state()
}

#[tauri::command]
pub async fn list_server_instances(
    app: AppHandle,
    process_manager: State<'_, ServerProcessManager>,
) -> AppResult<ServerInstancesListReport> {
    let data_dir = resolve_app_data_dir(&app)?;
    let pm = process_manager.inner();
    let mut report = list_server_instances_in_dir(&data_dir)?;
    reconcile_instance_list_report(&data_dir, &mut report, pm);
    Ok(report)
}

#[tauri::command]
pub async fn create_server_instance(
    app: AppHandle,
    input: CreateServerInstanceInput,
) -> AppResult<ServerInstanceMutationResult> {
    let data_dir = resolve_app_data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || create_server_instance_in_dir(&data_dir, input))
        .await
        .map_err(|err| AppError::Internal(format!("Instance creation task failed: {err}")))?
}

#[tauri::command]
pub async fn update_server_instance(
    app: AppHandle,
    process_manager: State<'_, ServerProcessManager>,
    download_manager: State<'_, ServerDownloadManager>,
    backup_ops: State<'_, BackupOperationManager>,
    input: UpdateServerInstanceInput,
) -> AppResult<ServerInstanceMutationResult> {
    let valid_id = validate_instance_id(&input.instance_id)?;
    let data_dir = resolve_app_data_dir(&app)?;
    let pm = process_manager.inner().clone();
    let dm = download_manager.inner().clone();
    let ops = backup_ops.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _op_guard =
            ops.try_acquire_instance_mutation(&valid_id, "editing instance settings")?;
        if pm.is_instance_active(&valid_id) {
            return Err(AppError::Conflict(
                "Stop the server instance before editing its settings.".to_string(),
            ));
        }
        if dm.is_instance_downloading(&valid_id) {
            return Err(AppError::Conflict(
                "Wait for the PaperMC download to complete before editing this instance."
                    .to_string(),
            ));
        }
        let mut result = update_server_instance_in_dir(&data_dir, input)?;
        reconcile_instance_list_report(&data_dir, &mut result.report, &pm);
        Ok(result)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Instance update task failed: {err}")))?
}

#[tauri::command]
pub async fn delete_server_instance(
    app: AppHandle,
    process_manager: State<'_, ServerProcessManager>,
    download_manager: State<'_, ServerDownloadManager>,
    backup_ops: State<'_, BackupOperationManager>,
    input: DeleteServerInstanceInput,
) -> AppResult<DeleteServerInstanceResult> {
    let valid_id = validate_instance_id(&input.instance_id)?;
    let data_dir = resolve_app_data_dir(&app)?;
    let pm = process_manager.inner().clone();
    let dm = download_manager.inner().clone();
    let ops = backup_ops.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _op_guard = ops.try_acquire_instance_mutation(&valid_id, "deleting the instance")?;
        if pm.is_instance_active(&valid_id) {
            return Err(AppError::Conflict(
                "Stop the server instance before deleting its folder.".to_string(),
            ));
        }
        if dm.is_instance_downloading(&valid_id) {
            return Err(AppError::Conflict(
                "Cancel or wait for the PaperMC download before deleting this instance."
                    .to_string(),
            ));
        }
        let mut result = delete_server_instance_in_dir(&data_dir, input)?;
        reconcile_instance_list_report(&data_dir, &mut result.report, &pm);
        Ok(result)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Instance deletion task failed: {err}")))?
}

#[tauri::command]
pub async fn open_instance_folder(app: AppHandle, input: InstanceIdInput) -> AppResult<String> {
    let data_dir = resolve_app_data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        open_instance_folder_in_dir(&data_dir, &input.instance_id)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Open instance folder task failed: {err}")))?
}

#[tauri::command]
pub async fn recover_instance_metadata(
    app: AppHandle,
    process_manager: State<'_, ServerProcessManager>,
    download_manager: State<'_, ServerDownloadManager>,
    backup_ops: State<'_, BackupOperationManager>,
    input: InstanceIdInput,
) -> AppResult<ServerInstanceMutationResult> {
    let valid_id = validate_instance_id(&input.instance_id)?;
    let data_dir = resolve_app_data_dir(&app)?;
    let pm = process_manager.inner().clone();
    let dm = download_manager.inner().clone();
    let ops = backup_ops.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _op_guard =
            ops.try_acquire_instance_mutation(&valid_id, "recovering instance metadata")?;
        if pm.is_instance_active(&valid_id) {
            return Err(AppError::Conflict(
                "Stop the server instance before recovering its metadata.".to_string(),
            ));
        }
        if dm.is_instance_downloading(&valid_id) {
            return Err(AppError::Conflict(
                "Wait for the PaperMC download to complete before recovering metadata.".to_string(),
            ));
        }
        let mut result = recover_instance_metadata_in_dir(&data_dir, &valid_id)?;
        reconcile_instance_list_report(&data_dir, &mut result.report, &pm);
        Ok(result)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Instance metadata recovery task failed: {err}")))?
}

async fn resolve_instance_minimum_java(
    data_dir: &std::path::Path,
    cache: &PaperCacheState,
    instance_id: &str,
    skip_network: bool,
) -> AppResult<Option<u32>> {
    let data_dir_clone = data_dir.to_path_buf();
    let id_clone = instance_id.to_string();
    let minecraft_version = tauri::async_runtime::spawn_blocking(move || -> AppResult<String> {
        let valid_id = validate_instance_id(&id_clone)?;
        let root = resolve_instances_root(&data_dir_clone);
        let dir = resolve_managed_instance_dir(&root, &valid_id)?;
        let canonical_dir = verify_existing_instance_containment(&root, &dir)?;
        let record = read_instance_record_in_dir(&canonical_dir, &valid_id)
            .map_err(AppError::InvalidInput)?;
        Ok(record.minecraft_version)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Instance metadata read task failed: {err}")))??;

    if let Some(cached) = cache.get_cached_minimum_java(&minecraft_version) {
        return Ok(cached);
    }

    if skip_network {
        return Ok(None);
    }

    Ok(
        fetch_papermc_version_details(cache, &minecraft_version, false)
            .await
            .ok()
            .and_then(|r| r.minimum_java_version),
    )
}

#[tauri::command]
pub async fn get_instance_lifecycle_status(
    app: AppHandle,
    cache: State<'_, PaperCacheState>,
    process_manager: State<'_, ServerProcessManager>,
    download_manager: State<'_, ServerDownloadManager>,
    input: InstanceIdInput,
) -> AppResult<InstanceLifecycleSnapshot> {
    let data_dir = resolve_app_data_dir(&app)?;
    let is_active = process_manager.is_instance_active(input.instance_id.trim());
    let min_java = if is_active {
        None
    } else {
        resolve_instance_minimum_java(&data_dir, &cache, &input.instance_id, false).await?
    };
    let pm = process_manager.inner().clone();
    let dm = download_manager.inner().clone();
    let instance_id = input.instance_id;
    tauri::async_runtime::spawn_blocking(move || {
        get_instance_lifecycle_snapshot_in_dir(&data_dir, &instance_id, min_java, &pm, Some(&dm))
    })
    .await
    .map_err(|err| AppError::Internal(format!("Lifecycle status task failed: {err}")))?
}

#[tauri::command]
pub async fn start_papermc_server_download(
    app: AppHandle,
    cache: State<'_, PaperCacheState>,
    process_manager: State<'_, ServerProcessManager>,
    download_manager: State<'_, ServerDownloadManager>,
    backup_ops: State<'_, BackupOperationManager>,
    input: StartPaperDownloadInput,
) -> AppResult<PaperDownloadProgress> {
    let valid_id = validate_instance_id(&input.instance_id)?;
    let op_lease =
        backup_ops.try_acquire_instance_mutation(&valid_id, "downloading PaperMC server JAR")?;
    let data_dir = resolve_app_data_dir(&app)?;
    download_manager
        .start_download(
            data_dir,
            &cache,
            process_manager.inner(),
            input,
            Some(op_lease),
        )
        .await
}

#[tauri::command]
pub fn get_papermc_download_progress(
    download_manager: State<'_, ServerDownloadManager>,
    instance_id: String,
) -> AppResult<Option<PaperDownloadProgress>> {
    download_manager.get_progress(&instance_id)
}

#[tauri::command]
pub fn cancel_papermc_download(
    download_manager: State<'_, ServerDownloadManager>,
    input: InstanceIdInput,
) -> AppResult<Option<PaperDownloadProgress>> {
    download_manager.cancel_download(&input.instance_id)
}

#[tauri::command]
pub async fn accept_instance_eula(
    app: AppHandle,
    cache: State<'_, PaperCacheState>,
    process_manager: State<'_, ServerProcessManager>,
    download_manager: State<'_, ServerDownloadManager>,
    backup_ops: State<'_, BackupOperationManager>,
    input: AcceptEulaInput,
) -> AppResult<InstanceLifecycleSnapshot> {
    let valid_id = validate_instance_id(&input.instance_id)?;
    let data_dir = resolve_app_data_dir(&app)?;
    let data_dir_accept = data_dir.clone();
    let pm_accept = process_manager.inner().clone();
    let dm_accept = download_manager.inner().clone();
    let ops = backup_ops.inner().clone();
    let accepted = input.accepted;
    tauri::async_runtime::spawn_blocking({
        let instance_id = valid_id.clone();
        move || {
            let _op_guard = ops.try_acquire_instance_mutation(&instance_id, "updating eula.txt")?;
            accept_instance_eula_in_dir(
                &data_dir_accept,
                &instance_id,
                accepted,
                &pm_accept,
                &dm_accept,
            )
        }
    })
    .await
    .map_err(|err| AppError::Internal(format!("EULA update task failed: {err}")))??;
    let min_java = resolve_instance_minimum_java(&data_dir, &cache, &valid_id, false).await?;
    let pm = process_manager.inner().clone();
    let dm = download_manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        get_instance_lifecycle_snapshot_in_dir(&data_dir, &valid_id, min_java, &pm, Some(&dm))
    })
    .await
    .map_err(|err| AppError::Internal(format!("Lifecycle status task failed: {err}")))?
}

#[tauri::command]
pub async fn initialize_server_instance(
    app: AppHandle,
    cache: State<'_, PaperCacheState>,
    process_manager: State<'_, ServerProcessManager>,
    download_manager: State<'_, ServerDownloadManager>,
    backup_ops: State<'_, BackupOperationManager>,
    input: InstanceIdInput,
) -> AppResult<InstanceLifecycleSnapshot> {
    let valid_id = validate_instance_id(&input.instance_id)?;
    let data_dir = resolve_app_data_dir(&app)?;
    let min_java = resolve_instance_minimum_java(&data_dir, &cache, &valid_id, false).await?;
    let pm = process_manager.inner().clone();
    let dm = download_manager.inner().clone();
    let ops = backup_ops.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _op_guard =
            ops.try_acquire_instance_mutation(&valid_id, "initializing server files")?;
        initialize_server_instance_in_dir(&data_dir, &valid_id, min_java, &pm, &dm)?;
        get_instance_lifecycle_snapshot_in_dir(&data_dir, &valid_id, min_java, &pm, Some(&dm))
    })
    .await
    .map_err(|err| AppError::Internal(format!("Server initialization task failed: {err}")))?
}

#[tauri::command]
pub async fn start_server_instance(
    app: AppHandle,
    cache: State<'_, PaperCacheState>,
    process_manager: State<'_, ServerProcessManager>,
    download_manager: State<'_, ServerDownloadManager>,
    backup_ops: State<'_, BackupOperationManager>,
    input: InstanceIdInput,
) -> AppResult<InstanceLifecycleSnapshot> {
    let valid_id = validate_instance_id(&input.instance_id)?;
    let data_dir = resolve_app_data_dir(&app)?;
    let min_java = resolve_instance_minimum_java(&data_dir, &cache, &valid_id, false).await?;
    let pm = process_manager.inner().clone();
    let dm = download_manager.inner().clone();
    let ops = backup_ops.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _op_guard = ops.try_acquire_instance_mutation(&valid_id, "starting the server")?;
        pm.start_server_instance(&data_dir, &valid_id, min_java, &dm)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Server start task failed: {err}")))?
}

#[tauri::command]
pub async fn stop_server_instance(
    app: AppHandle,
    cache: State<'_, PaperCacheState>,
    process_manager: State<'_, ServerProcessManager>,
    input: InstanceIdInput,
) -> AppResult<InstanceLifecycleSnapshot> {
    let data_dir = resolve_app_data_dir(&app)?;
    let min_java =
        resolve_instance_minimum_java(&data_dir, &cache, &input.instance_id, true).await?;
    let pm = process_manager.inner().clone();
    let instance_id = input.instance_id;
    tauri::async_runtime::spawn_blocking(move || {
        pm.stop_server_instance(&data_dir, &instance_id, min_java)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Server stop task failed: {err}")))?
}

#[tauri::command]
pub async fn force_stop_server_instance(
    app: AppHandle,
    cache: State<'_, PaperCacheState>,
    process_manager: State<'_, ServerProcessManager>,
    input: ForceStopServerInput,
) -> AppResult<InstanceLifecycleSnapshot> {
    let data_dir = resolve_app_data_dir(&app)?;
    let min_java =
        resolve_instance_minimum_java(&data_dir, &cache, &input.instance_id, true).await?;
    let pm = process_manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        pm.force_stop_server_instance(&data_dir, input, min_java)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Force stop task failed: {err}")))?
}

#[tauri::command]
pub async fn get_instance_console_output(
    app: AppHandle,
    cache: State<'_, PaperCacheState>,
    process_manager: State<'_, ServerProcessManager>,
    input: GetConsoleOutputInput,
) -> AppResult<ConsoleOutputReport> {
    let data_dir = resolve_app_data_dir(&app)?;
    let is_active = process_manager.is_instance_active(input.instance_id.trim());
    let min_java = if is_active {
        None
    } else {
        resolve_instance_minimum_java(&data_dir, &cache, &input.instance_id, true).await?
    };
    let pm = process_manager.inner().clone();
    let instance_id = input.instance_id;
    let since_seq = input.since_seq;
    let run_id = input.run_id;
    tauri::async_runtime::spawn_blocking(move || {
        pm.get_console_output_since(&data_dir, &instance_id, min_java, since_seq, run_id)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Console output task failed: {err}")))?
}

#[tauri::command]
pub async fn send_server_command(
    process_manager: State<'_, ServerProcessManager>,
    input: SendServerCommandInput,
) -> AppResult<SendServerCommandResult> {
    let pm = process_manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        pm.send_server_command(&input.instance_id, &input.command, input.expected_run_id)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Server command task failed: {err}")))?
}

#[tauri::command]
pub async fn list_instance_log_files(
    app: AppHandle,
    input: InstanceIdInput,
) -> AppResult<InstanceLogFilesReport> {
    let data_dir = resolve_app_data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        list_instance_log_files_in_dir(&data_dir, &input.instance_id)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Log file list task failed: {err}")))?
}

#[tauri::command]
pub async fn read_instance_log_file(
    app: AppHandle,
    input: ReadInstanceLogFileInput,
) -> AppResult<InstanceLogContentReport> {
    let data_dir = resolve_app_data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || read_instance_log_file_in_dir(&data_dir, input))
        .await
        .map_err(|err| AppError::Internal(format!("Log file read task failed: {err}")))?
}

#[tauri::command]
pub async fn load_server_properties(
    app: AppHandle,
    process_manager: State<'_, ServerProcessManager>,
    input: InstanceIdInput,
) -> AppResult<ServerPropertiesSnapshot> {
    let data_dir = resolve_app_data_dir(&app)?;
    let pm = process_manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        load_server_properties_in_dir(&data_dir, &input.instance_id, &pm)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Configuration load task failed: {err}")))?
}

#[tauri::command]
pub async fn save_server_properties(
    app: AppHandle,
    process_manager: State<'_, ServerProcessManager>,
    backup_ops: State<'_, BackupOperationManager>,
    input: SaveServerPropertiesInput,
) -> AppResult<SaveServerPropertiesResult> {
    let valid_id = validate_instance_id(&input.instance_id)?;
    let data_dir = resolve_app_data_dir(&app)?;
    let pm = process_manager.inner().clone();
    let ops = backup_ops.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _op_guard = ops.try_acquire_instance_mutation(&valid_id, "saving server.properties")?;
        save_server_properties_in_dir(&data_dir, input, &pm)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Configuration save task failed: {err}")))?
}

#[tauri::command]
pub async fn list_server_config_backups(
    app: AppHandle,
    input: InstanceIdInput,
) -> AppResult<Vec<ConfigBackupEntry>> {
    let data_dir = resolve_app_data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        list_server_config_backups_in_dir(&data_dir, &input.instance_id)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Configuration backup scan failed: {err}")))?
}

#[tauri::command]
pub async fn restore_server_properties_backup(
    app: AppHandle,
    process_manager: State<'_, ServerProcessManager>,
    backup_ops: State<'_, BackupOperationManager>,
    input: RestoreServerPropertiesInput,
) -> AppResult<RestoreServerPropertiesResult> {
    let valid_id = validate_instance_id(&input.instance_id)?;
    let data_dir = resolve_app_data_dir(&app)?;
    let pm = process_manager.inner().clone();
    let ops = backup_ops.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _op_guard =
            ops.try_acquire_instance_mutation(&valid_id, "restoring a server.properties backup")?;
        restore_server_properties_backup_in_dir(&data_dir, input, &pm)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Configuration restore task failed: {err}")))?
}

#[tauri::command]
pub async fn get_instance_startup_config(
    app: AppHandle,
    process_manager: State<'_, ServerProcessManager>,
    input: InstanceIdInput,
) -> AppResult<InstanceStartupConfigSnapshot> {
    let data_dir = resolve_app_data_dir(&app)?;
    let pm = process_manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        get_instance_startup_config_in_dir(&data_dir, &input.instance_id, &pm)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Startup config load task failed: {err}")))?
}

#[tauri::command]
pub async fn save_instance_startup_config(
    app: AppHandle,
    process_manager: State<'_, ServerProcessManager>,
    download_manager: State<'_, ServerDownloadManager>,
    backup_ops: State<'_, BackupOperationManager>,
    input: SaveInstanceStartupConfigInput,
) -> AppResult<SaveInstanceStartupConfigResult> {
    let valid_id = validate_instance_id(&input.instance_id)?;
    let data_dir = resolve_app_data_dir(&app)?;
    let pm = process_manager.inner().clone();
    let dm = download_manager.inner().clone();
    let ops = backup_ops.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _op_guard =
            ops.try_acquire_instance_mutation(&valid_id, "changing startup settings")?;
        if dm.is_instance_downloading(&valid_id) {
            return Err(AppError::Conflict(
                "Wait for the PaperMC download to complete before changing startup settings."
                    .to_string(),
            ));
        }
        save_instance_startup_config_in_dir(&data_dir, input, &pm)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Startup config save task failed: {err}")))?
}

#[tauri::command]
pub async fn get_player_admin_snapshot(
    app: AppHandle,
    process_manager: State<'_, ServerProcessManager>,
    input: GetPlayerAdminSnapshotInput,
) -> AppResult<PlayerAdminSnapshot> {
    let data_dir = resolve_app_data_dir(&app)?;
    let pm = process_manager.inner().clone();
    let refresh_online = input.refresh_online.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        get_player_admin_snapshot_in_dir(&data_dir, &input.instance_id, &pm, refresh_online)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Player administration snapshot failed: {err}")))?
}

#[tauri::command]
pub async fn query_online_players(
    app: AppHandle,
    process_manager: State<'_, ServerProcessManager>,
    input: QueryOnlinePlayersInput,
) -> AppResult<PlayerAdminSnapshot> {
    let data_dir = resolve_app_data_dir(&app)?;
    let pm = process_manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || query_online_players_in_dir(&data_dir, input, &pm))
        .await
        .map_err(|err| AppError::Internal(format!("Online player query failed: {err}")))?
}

#[tauri::command]
pub async fn manage_whitelist(
    app: AppHandle,
    process_manager: State<'_, ServerProcessManager>,
    backup_ops: State<'_, BackupOperationManager>,
    input: ManageWhitelistInput,
) -> AppResult<PlayerActionResult> {
    let valid_id = validate_instance_id(&input.instance_id)?;
    let data_dir = resolve_app_data_dir(&app)?;
    let pm = process_manager.inner().clone();
    let ops = backup_ops.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _op_guard = ops.try_acquire_instance_mutation(&valid_id, "updating whitelist")?;
        manage_whitelist_in_dir(&data_dir, input, &pm)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Whitelist update task failed: {err}")))?
}

#[tauri::command]
pub async fn manage_operator(
    app: AppHandle,
    process_manager: State<'_, ServerProcessManager>,
    backup_ops: State<'_, BackupOperationManager>,
    input: ManageOperatorInput,
) -> AppResult<PlayerActionResult> {
    let valid_id = validate_instance_id(&input.instance_id)?;
    let data_dir = resolve_app_data_dir(&app)?;
    let pm = process_manager.inner().clone();
    let ops = backup_ops.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _op_guard = ops.try_acquire_instance_mutation(&valid_id, "updating operators")?;
        manage_operator_in_dir(&data_dir, input, &pm)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Operator update task failed: {err}")))?
}

#[tauri::command]
pub async fn kick_online_player(
    app: AppHandle,
    process_manager: State<'_, ServerProcessManager>,
    input: KickOnlinePlayerInput,
) -> AppResult<PlayerActionResult> {
    let data_dir = resolve_app_data_dir(&app)?;
    let pm = process_manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || kick_online_player_in_dir(&data_dir, input, &pm))
        .await
        .map_err(|err| AppError::Internal(format!("Kick player task failed: {err}")))?
}

#[tauri::command]
pub async fn manage_player_ban(
    app: AppHandle,
    process_manager: State<'_, ServerProcessManager>,
    backup_ops: State<'_, BackupOperationManager>,
    input: ManagePlayerBanInput,
) -> AppResult<PlayerActionResult> {
    let valid_id = validate_instance_id(&input.instance_id)?;
    let data_dir = resolve_app_data_dir(&app)?;
    let pm = process_manager.inner().clone();
    let ops = backup_ops.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _op_guard = ops.try_acquire_instance_mutation(&valid_id, "updating player bans")?;
        manage_player_ban_in_dir(&data_dir, input, &pm)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Ban management task failed: {err}")))?
}

#[tauri::command]
pub async fn get_network_connectivity_snapshot(
    app: AppHandle,
    process_manager: State<'_, ServerProcessManager>,
    input: GetNetworkConnectivitySnapshotInput,
) -> AppResult<NetworkConnectivitySnapshot> {
    let data_dir = resolve_app_data_dir(&app)?;
    let pm = process_manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        get_network_connectivity_snapshot_in_dir(&data_dir, &input.instance_id, &pm)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Connectivity diagnostics task failed: {err}")))?
}

use crate::backups::{
    create_backup_in_dir, delete_backup_in_dir, get_backup_details_in_dir,
    get_backup_overview_in_dir, get_recovery_status_in_dir, restore_backup_in_dir,
    run_scheduled_backup_in_dir, update_backup_preferences_in_dir, verify_backup_in_dir,
    BackupDetails, BackupInstanceInput, BackupItemInput, BackupOperationManager,
    BackupOverviewSnapshot, BackupPreferences, BackupVerificationResult, CreateBackupInput,
    CreateBackupResult, DeleteBackupInput, DeleteBackupResult, RecoveryStatusReport,
    RestoreBackupInput, RestoreBackupResult, ScheduledBackupOutcome, UpdateBackupPreferencesInput,
};

#[tauri::command]
pub async fn get_backup_overview(
    app: AppHandle,
    process_manager: State<'_, ServerProcessManager>,
    backup_ops: State<'_, BackupOperationManager>,
    input: BackupInstanceInput,
) -> AppResult<BackupOverviewSnapshot> {
    let data_dir = resolve_app_data_dir(&app)?;
    let pm = process_manager.inner().clone();
    let ops = backup_ops.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        get_backup_overview_in_dir(&data_dir, &input.instance_id, &pm, &ops)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Backup overview task failed: {err}")))?
}

#[tauri::command]
pub async fn create_instance_backup(
    app: AppHandle,
    cache: State<'_, PaperCacheState>,
    process_manager: State<'_, ServerProcessManager>,
    download_manager: State<'_, ServerDownloadManager>,
    backup_ops: State<'_, BackupOperationManager>,
    input: CreateBackupInput,
) -> AppResult<CreateBackupResult> {
    let data_dir = resolve_app_data_dir(&app)?;
    let min_java = resolve_instance_minimum_java(
        &data_dir,
        &cache,
        &input.instance_id,
        !input.restart_after_backup,
    )
    .await?;
    let pm = process_manager.inner().clone();
    let dm = download_manager.inner().clone();
    let ops = backup_ops.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        create_backup_in_dir(&data_dir, input, min_java, &pm, &dm, &ops)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Backup creation task failed: {err}")))?
}

#[tauri::command]
pub async fn get_backup_details(
    app: AppHandle,
    input: BackupItemInput,
) -> AppResult<BackupDetails> {
    let data_dir = resolve_app_data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        get_backup_details_in_dir(&data_dir, &input.instance_id, &input.backup_id)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Backup details task failed: {err}")))?
}

#[tauri::command]
pub async fn verify_instance_backup(
    app: AppHandle,
    backup_ops: State<'_, BackupOperationManager>,
    input: BackupItemInput,
) -> AppResult<BackupVerificationResult> {
    let data_dir = resolve_app_data_dir(&app)?;
    let ops = backup_ops.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        verify_backup_in_dir(&data_dir, &input.instance_id, &input.backup_id, &ops)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Backup verification task failed: {err}")))?
}

#[tauri::command]
pub async fn delete_instance_backup(
    app: AppHandle,
    backup_ops: State<'_, BackupOperationManager>,
    input: DeleteBackupInput,
) -> AppResult<DeleteBackupResult> {
    let data_dir = resolve_app_data_dir(&app)?;
    let ops = backup_ops.inner().clone();
    tauri::async_runtime::spawn_blocking(move || delete_backup_in_dir(&data_dir, input, &ops))
        .await
        .map_err(|err| AppError::Internal(format!("Backup deletion task failed: {err}")))?
}

#[tauri::command]
pub async fn update_backup_preferences(
    app: AppHandle,
    backup_ops: State<'_, BackupOperationManager>,
    input: UpdateBackupPreferencesInput,
) -> AppResult<BackupPreferences> {
    let valid_id = validate_instance_id(&input.instance_id)?;
    let data_dir = resolve_app_data_dir(&app)?;
    let ops = backup_ops.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _op_guard =
            ops.try_acquire_instance_mutation(&valid_id, "updating backup preferences")?;
        update_backup_preferences_in_dir(&data_dir, input)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Update backup preferences task failed: {err}")))?
}

#[tauri::command]
pub async fn run_scheduled_backup(
    app: AppHandle,
    process_manager: State<'_, ServerProcessManager>,
    backup_ops: State<'_, BackupOperationManager>,
    input: BackupInstanceInput,
) -> AppResult<ScheduledBackupOutcome> {
    let data_dir = resolve_app_data_dir(&app)?;
    let pm = process_manager.inner().clone();
    let ops = backup_ops.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        run_scheduled_backup_in_dir(&data_dir, &input.instance_id, &pm, &ops)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Scheduled backup task failed: {err}")))?
}

#[tauri::command]
pub async fn restore_instance_backup(
    app: AppHandle,
    process_manager: State<'_, ServerProcessManager>,
    backup_ops: State<'_, BackupOperationManager>,
    input: RestoreBackupInput,
) -> AppResult<RestoreBackupResult> {
    let data_dir = resolve_app_data_dir(&app)?;
    let pm = process_manager.inner().clone();
    let ops = backup_ops.inner().clone();
    tauri::async_runtime::spawn_blocking(move || restore_backup_in_dir(&data_dir, input, &pm, &ops))
        .await
        .map_err(|err| AppError::Internal(format!("Backup restoration task failed: {err}")))?
}

#[tauri::command]
pub async fn get_backup_recovery_status(
    app: AppHandle,
    input: BackupInstanceInput,
) -> AppResult<RecoveryStatusReport> {
    let data_dir = resolve_app_data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        get_recovery_status_in_dir(&data_dir, &input.instance_id)
    })
    .await
    .map_err(|err| AppError::Internal(format!("Backup recovery check task failed: {err}")))?
}

use crate::extensions::{discover_extensions_in_dir, ExtensionDiscoveryReport};

#[tauri::command]
pub async fn discover_extensions(app: AppHandle) -> AppResult<ExtensionDiscoveryReport> {
    let data_dir = resolve_app_data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || discover_extensions_in_dir(&data_dir))
        .await
        .map_err(|err| AppError::Internal(format!("Extension discovery task failed: {err}")))
}

use crate::app_settings::{
    load_app_settings_from_dir, reset_app_settings_in_dir, save_app_settings_in_dir,
    AppSettingsSnapshot, ResetAppSettingsInput, SaveAppSettingsInput,
};

#[tauri::command]
pub async fn load_app_settings(app: AppHandle) -> AppResult<AppSettingsSnapshot> {
    let data_dir = resolve_app_data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || load_app_settings_from_dir(&data_dir))
        .await
        .map_err(|err| AppError::Internal(format!("Application settings load failed: {err}")))
}

#[tauri::command]
pub async fn save_app_settings(
    app: AppHandle,
    input: SaveAppSettingsInput,
) -> AppResult<AppSettingsSnapshot> {
    let data_dir = resolve_app_data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || save_app_settings_in_dir(&data_dir, input))
        .await
        .map_err(|err| AppError::Internal(format!("Application settings save failed: {err}")))?
}

#[tauri::command]
pub async fn reset_app_settings(
    app: AppHandle,
    input: ResetAppSettingsInput,
) -> AppResult<AppSettingsSnapshot> {
    let data_dir = resolve_app_data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || reset_app_settings_in_dir(&data_dir, input))
        .await
        .map_err(|err| AppError::Internal(format!("Application settings reset failed: {err}")))?
}
