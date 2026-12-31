use crate::error::{sanitize_error_message, AppError, AppResult};
use crate::java_installer::{is_symlink_or_reparse_point, validate_directory_chain_no_symlinks};
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

pub const APP_SETTINGS_SCHEMA_VERSION: u32 = 1;
pub const APP_SETTINGS_DIR_NAME: &str = "settings";
pub const APP_SETTINGS_FILE_NAME: &str = "app-settings.json";
pub const MAX_APP_SETTINGS_BYTES: u64 = 64 * 1024;
pub const MIN_DEFAULT_MEMORY_MB: u32 = 512;
pub const MAX_DEFAULT_MEMORY_MB: u32 = 65_536;
pub const DEFAULT_MEMORY_MIN_MB: u32 = 1024;
pub const DEFAULT_MEMORY_MAX_MB: u32 = 2048;

static SETTINGS_OP_COUNTER: AtomicU64 = AtomicU64::new(1);
static SETTINGS_IO_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn settings_io_lock() -> &'static Mutex<()> {
    SETTINGS_IO_LOCK.get_or_init(|| Mutex::new(()))
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum DefaultWorkspaceMode {
    #[default]
    Simple,
    Advanced,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum DefaultLaunchSection {
    #[default]
    Dashboard,
    Instances,
    Java,
    Papermc,
    Configuration,
    Backups,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AppSettingsLoadStatus {
    DefaultNotYetSaved,
    Loaded,
    Corrupted,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AppSettings {
    pub schema_version: u32,
    pub default_workspace_mode: DefaultWorkspaceMode,
    pub default_launch_section: DefaultLaunchSection,
    pub default_memory_min_mb: u32,
    pub default_memory_max_mb: u32,
    pub show_diagnostics_by_default: bool,
    pub updated_at_epoch_ms: u64,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            schema_version: APP_SETTINGS_SCHEMA_VERSION,
            default_workspace_mode: DefaultWorkspaceMode::Simple,
            default_launch_section: DefaultLaunchSection::Dashboard,
            default_memory_min_mb: DEFAULT_MEMORY_MIN_MB,
            default_memory_max_mb: DEFAULT_MEMORY_MAX_MB,
            show_diagnostics_by_default: false,
            updated_at_epoch_ms: 0,
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppSettingsStoragePaths {
    pub app_data_directory: String,
    pub settings_file_path: String,
    pub profile_directory: String,
    pub instances_directory: String,
    pub modules_directory: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppSettingsSnapshot {
    pub status: AppSettingsLoadStatus,
    pub schema_version: u32,
    pub storage_ready: bool,
    pub settings: AppSettings,
    pub storage_paths: AppSettingsStoragePaths,
    pub corruption_error: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveAppSettingsInput {
    pub default_workspace_mode: DefaultWorkspaceMode,
    pub default_launch_section: DefaultLaunchSection,
    pub default_memory_min_mb: u32,
    pub default_memory_max_mb: u32,
    pub show_diagnostics_by_default: bool,
    pub expected_updated_at_epoch_ms: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResetAppSettingsInput {
    pub user_confirmed: bool,
}

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

fn resolve_settings_paths(base_data_dir: &Path) -> (PathBuf, PathBuf, AppSettingsStoragePaths) {
    let settings_dir = base_data_dir.join(APP_SETTINGS_DIR_NAME);
    let settings_file = settings_dir.join(APP_SETTINGS_FILE_NAME);
    let profile_dir = base_data_dir.join("profile");
    let instances_dir = base_data_dir.join("instances");
    let modules_dir = base_data_dir.join("modules");

    let paths = AppSettingsStoragePaths {
        app_data_directory: base_data_dir.to_string_lossy().to_string(),
        settings_file_path: settings_file.to_string_lossy().to_string(),
        profile_directory: profile_dir.to_string_lossy().to_string(),
        instances_directory: instances_dir.to_string_lossy().to_string(),
        modules_directory: modules_dir.to_string_lossy().to_string(),
    };
    (settings_dir, settings_file, paths)
}

pub fn validate_app_settings_values(min_mb: u32, max_mb: u32) -> AppResult<()> {
    if !(MIN_DEFAULT_MEMORY_MB..=MAX_DEFAULT_MEMORY_MB).contains(&min_mb) {
        return Err(AppError::InvalidInput(format!(
            "Default minimum memory must be between {MIN_DEFAULT_MEMORY_MB} MiB and {MAX_DEFAULT_MEMORY_MB} MiB."
        )));
    }
    if !(MIN_DEFAULT_MEMORY_MB..=MAX_DEFAULT_MEMORY_MB).contains(&max_mb) {
        return Err(AppError::InvalidInput(format!(
            "Default maximum memory must be between {MIN_DEFAULT_MEMORY_MB} MiB and {MAX_DEFAULT_MEMORY_MB} MiB."
        )));
    }
    if min_mb > max_mb {
        return Err(AppError::InvalidInput(
            "Default minimum memory cannot exceed default maximum memory.".to_string(),
        ));
    }
    Ok(())
}

fn validate_loaded_settings(settings: &AppSettings) -> AppResult<()> {
    if settings.schema_version != APP_SETTINGS_SCHEMA_VERSION {
        return Err(AppError::RecoveryRequired(format!(
            "Unsupported application settings schema version ({}). Existing file was preserved.",
            settings.schema_version
        )));
    }
    validate_app_settings_values(
        settings.default_memory_min_mb,
        settings.default_memory_max_mb,
    )
}

fn unique_sibling_path(settings_dir: &Path, prefix: &str, suffix: &str) -> PathBuf {
    loop {
        let seq = SETTINGS_OP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let candidate = settings_dir.join(format!(
            ".{prefix}.{}.{}.{}.{suffix}",
            std::process::id(),
            current_epoch_ms(),
            seq
        ));
        if fs::symlink_metadata(&candidate).is_err() {
            return candidate;
        }
    }
}

fn write_settings_file_safely(
    settings_dir: &Path,
    settings_file: &Path,
    settings: &AppSettings,
) -> AppResult<()> {
    validate_loaded_settings(settings)?;
    validate_directory_chain_no_symlinks(settings_dir)
        .map_err(|err| AppError::InvalidInput(sanitize_error_message(&err.to_string())))?;

    fs::create_dir_all(settings_dir).map_err(|err| {
        AppError::FileAccess(format!(
            "Could not prepare application settings directory: {err}"
        ))
    })?;

    if settings_file.parent() != Some(settings_dir) {
        return Err(AppError::InvalidInput(
            "Refused to write application settings outside dedicated settings directory."
                .to_string(),
        ));
    }

    if let Ok(meta) = fs::symlink_metadata(settings_file) {
        if is_symlink_or_reparse_point(&meta) || !meta.is_file() {
            return Err(AppError::InvalidInput(
                "Refused to overwrite application settings because target is a symbolic link or non-regular file."
                    .to_string(),
            ));
        }
    }

    let serialized = serde_json::to_string_pretty(settings).map_err(|err| {
        AppError::Internal(format!("Failed to serialize application settings: {err}"))
    })?;
    let tmp_path = unique_sibling_path(settings_dir, "app_settings", "tmp");

    let write_res = (|| -> std::io::Result<()> {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)?;
        file.write_all(serialized.as_bytes())?;
        file.write_all(b"\n")?;
        file.sync_all()?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(AppError::FileAccess(format!(
            "Failed to write temporary application settings file: {err}"
        )));
    }

    match fs::rename(&tmp_path, settings_file) {
        Ok(()) => Ok(()),
        Err(primary_err) => {
            let dest_is_regular = fs::symlink_metadata(settings_file)
                .map(|m| !is_symlink_or_reparse_point(&m) && m.is_file())
                .unwrap_or(false);
            if !dest_is_regular {
                let _ = fs::remove_file(&tmp_path);
                return Err(AppError::FileAccess(format!(
                    "Failed to save application settings file safely: {primary_err}"
                )));
            }
            let rollback = unique_sibling_path(settings_dir, "app_settings_rollback", "bak");
            if let Err(stage_err) = fs::rename(settings_file, &rollback) {
                let _ = fs::remove_file(&tmp_path);
                return Err(AppError::FileAccess(format!(
                    "Failed preparing existing settings replacement: {stage_err}"
                )));
            }
            match fs::rename(&tmp_path, settings_file) {
                Ok(()) => {
                    let _ = fs::remove_file(&rollback);
                    Ok(())
                }
                Err(swap_err) => {
                    let _ = fs::remove_file(&tmp_path);
                    match fs::rename(&rollback, settings_file) {
                        Ok(()) => Err(AppError::FileAccess(format!(
                            "Failed replacing application settings cleanly; original restored: {swap_err}"
                        ))),
                        Err(restore_err) => {
                            let rb_name = rollback
                                .file_name()
                                .map(|n| n.to_string_lossy().to_string())
                                .unwrap_or_else(|| "app_settings_rollback.bak".to_string());
                            Err(AppError::RecoveryRequired(format!(
                                "Failed replacing application settings ({swap_err}) and automatic rollback restoration failed ({restore_err}). Original settings file was preserved as '{rb_name}'."
                            )))
                        }
                    }
                }
            }
        }
    }
}

fn load_app_settings_unlocked(base_data_dir: &Path) -> AppSettingsSnapshot {
    let (settings_dir, settings_file, storage_paths) = resolve_settings_paths(base_data_dir);

    if let Err(err) = validate_directory_chain_no_symlinks(&settings_dir) {
        return AppSettingsSnapshot {
            status: AppSettingsLoadStatus::Corrupted,
            schema_version: APP_SETTINGS_SCHEMA_VERSION,
            storage_ready: false,
            settings: AppSettings::default(),
            storage_paths,
            corruption_error: Some(sanitize_error_message(&format!(
                "Unsafe settings directory detected: {err}"
            ))),
        };
    }

    let meta = match fs::symlink_metadata(&settings_file) {
        Ok(m) => m,
        Err(err) if err.kind() == ErrorKind::NotFound => {
            return AppSettingsSnapshot {
                status: AppSettingsLoadStatus::DefaultNotYetSaved,
                schema_version: APP_SETTINGS_SCHEMA_VERSION,
                storage_ready: true,
                settings: AppSettings::default(),
                storage_paths,
                corruption_error: None,
            };
        }
        Err(err) => {
            return AppSettingsSnapshot {
                status: AppSettingsLoadStatus::Corrupted,
                schema_version: APP_SETTINGS_SCHEMA_VERSION,
                storage_ready: false,
                settings: AppSettings::default(),
                storage_paths,
                corruption_error: Some(sanitize_error_message(&format!(
                    "Existing application settings file could not be inspected: {err}"
                ))),
            };
        }
    };

    if is_symlink_or_reparse_point(&meta) || !meta.is_file() {
        return AppSettingsSnapshot {
            status: AppSettingsLoadStatus::Corrupted,
            schema_version: APP_SETTINGS_SCHEMA_VERSION,
            storage_ready: false,
            settings: AppSettings::default(),
            storage_paths,
            corruption_error: Some(
                "Refused symbolic link or non-regular file at app-settings.json.".to_string(),
            ),
        };
    }

    if meta.len() > MAX_APP_SETTINGS_BYTES {
        return AppSettingsSnapshot {
            status: AppSettingsLoadStatus::Corrupted,
            schema_version: APP_SETTINGS_SCHEMA_VERSION,
            storage_ready: false,
            settings: AppSettings::default(),
            storage_paths,
            corruption_error: Some(
                "Existing app-settings.json exceeds the 64 KiB safety limit.".to_string(),
            ),
        };
    }

    let mut file = match OpenOptions::new().read(true).open(&settings_file) {
        Ok(f) => f,
        Err(err) => {
            return AppSettingsSnapshot {
                status: AppSettingsLoadStatus::Corrupted,
                schema_version: APP_SETTINGS_SCHEMA_VERSION,
                storage_ready: false,
                settings: AppSettings::default(),
                storage_paths,
                corruption_error: Some(sanitize_error_message(&format!(
                    "Could not open app-settings.json: {err}"
                ))),
            };
        }
    };

    let meta_after = match file.metadata() {
        Ok(m) => m,
        Err(err) => {
            return AppSettingsSnapshot {
                status: AppSettingsLoadStatus::Corrupted,
                schema_version: APP_SETTINGS_SCHEMA_VERSION,
                storage_ready: false,
                settings: AppSettings::default(),
                storage_paths,
                corruption_error: Some(sanitize_error_message(&format!(
                    "Could not verify app-settings.json metadata after opening: {err}"
                ))),
            };
        }
    };
    if is_symlink_or_reparse_point(&meta_after) || !meta_after.is_file() {
        return AppSettingsSnapshot {
            status: AppSettingsLoadStatus::Corrupted,
            schema_version: APP_SETTINGS_SCHEMA_VERSION,
            storage_ready: false,
            settings: AppSettings::default(),
            storage_paths,
            corruption_error: Some(
                "app-settings.json changed to an unsafe or non-regular file while opening."
                    .to_string(),
            ),
        };
    }
    if meta_after.len() > MAX_APP_SETTINGS_BYTES {
        return AppSettingsSnapshot {
            status: AppSettingsLoadStatus::Corrupted,
            schema_version: APP_SETTINGS_SCHEMA_VERSION,
            storage_ready: false,
            settings: AppSettings::default(),
            storage_paths,
            corruption_error: Some(
                "Existing app-settings.json exceeds the 64 KiB safety limit.".to_string(),
            ),
        };
    }

    let mut buf = Vec::new();
    if let Err(err) = std::io::Read::by_ref(&mut file)
        .take(MAX_APP_SETTINGS_BYTES + 1)
        .read_to_end(&mut buf)
    {
        return AppSettingsSnapshot {
            status: AppSettingsLoadStatus::Corrupted,
            schema_version: APP_SETTINGS_SCHEMA_VERSION,
            storage_ready: false,
            settings: AppSettings::default(),
            storage_paths,
            corruption_error: Some(sanitize_error_message(&format!(
                "Could not read app-settings.json: {err}"
            ))),
        };
    }
    if (buf.len() as u64) > MAX_APP_SETTINGS_BYTES {
        return AppSettingsSnapshot {
            status: AppSettingsLoadStatus::Corrupted,
            schema_version: APP_SETTINGS_SCHEMA_VERSION,
            storage_ready: false,
            settings: AppSettings::default(),
            storage_paths,
            corruption_error: Some(
                "Existing app-settings.json exceeded the 64 KiB safety limit while reading."
                    .to_string(),
            ),
        };
    }

    let parsed: AppSettings = match serde_json::from_slice(&buf) {
        Ok(s) => s,
        Err(err) => {
            return AppSettingsSnapshot {
                status: AppSettingsLoadStatus::Corrupted,
                schema_version: APP_SETTINGS_SCHEMA_VERSION,
                storage_ready: false,
                settings: AppSettings::default(),
                storage_paths,
                corruption_error: Some(sanitize_error_message(&format!(
                    "Existing app-settings.json is corrupted or contains unsupported fields: {err}"
                ))),
            };
        }
    };

    if let Err(err) = validate_loaded_settings(&parsed) {
        return AppSettingsSnapshot {
            status: AppSettingsLoadStatus::Corrupted,
            schema_version: APP_SETTINGS_SCHEMA_VERSION,
            storage_ready: false,
            settings: AppSettings::default(),
            storage_paths,
            corruption_error: Some(sanitize_error_message(&err.to_string())),
        };
    }

    AppSettingsSnapshot {
        status: AppSettingsLoadStatus::Loaded,
        schema_version: APP_SETTINGS_SCHEMA_VERSION,
        storage_ready: true,
        settings: parsed,
        storage_paths,
        corruption_error: None,
    }
}

pub fn load_app_settings_from_dir(base_data_dir: &Path) -> AppSettingsSnapshot {
    let _guard = settings_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    load_app_settings_unlocked(base_data_dir)
}

pub fn save_app_settings_in_dir(
    base_data_dir: &Path,
    input: SaveAppSettingsInput,
) -> AppResult<AppSettingsSnapshot> {
    validate_app_settings_values(input.default_memory_min_mb, input.default_memory_max_mb)?;

    let _guard = settings_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    let current = load_app_settings_unlocked(base_data_dir);
    if current.status == AppSettingsLoadStatus::Corrupted {
        return Err(AppError::RecoveryRequired(
            "Existing application settings file is corrupted or unsafe and was preserved. Use Reset to Defaults to back up the damaged file and create clean settings."
                .to_string(),
        ));
    }

    if current.settings.updated_at_epoch_ms != input.expected_updated_at_epoch_ms {
        return Err(AppError::Conflict(
            "Application settings changed since this screen was opened. Reload Settings before saving so earlier changes are not overwritten."
                .to_string(),
        ));
    }

    let now = current_epoch_ms().max(current.settings.updated_at_epoch_ms.saturating_add(1));
    let next = AppSettings {
        schema_version: APP_SETTINGS_SCHEMA_VERSION,
        default_workspace_mode: input.default_workspace_mode,
        default_launch_section: input.default_launch_section,
        default_memory_min_mb: input.default_memory_min_mb,
        default_memory_max_mb: input.default_memory_max_mb,
        show_diagnostics_by_default: input.show_diagnostics_by_default,
        updated_at_epoch_ms: now,
    };

    let (settings_dir, settings_file, storage_paths) = resolve_settings_paths(base_data_dir);
    write_settings_file_safely(&settings_dir, &settings_file, &next)?;

    Ok(AppSettingsSnapshot {
        status: AppSettingsLoadStatus::Loaded,
        schema_version: APP_SETTINGS_SCHEMA_VERSION,
        storage_ready: true,
        settings: next,
        storage_paths,
        corruption_error: None,
    })
}

pub fn reset_app_settings_in_dir(
    base_data_dir: &Path,
    input: ResetAppSettingsInput,
) -> AppResult<AppSettingsSnapshot> {
    if !input.user_confirmed {
        return Err(AppError::InvalidInput(
            "Explicit confirmation is required before resetting application settings to defaults."
                .to_string(),
        ));
    }

    let _guard = settings_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    let (settings_dir, settings_file, storage_paths) = resolve_settings_paths(base_data_dir);
    validate_directory_chain_no_symlinks(&settings_dir)
        .map_err(|err| AppError::InvalidInput(sanitize_error_message(&err.to_string())))?;

    if let Ok(meta) = fs::symlink_metadata(&settings_file) {
        if is_symlink_or_reparse_point(&meta) || !meta.is_file() {
            return Err(AppError::InvalidInput(
                "Refused to reset application settings because app-settings.json is a symbolic link or non-regular file."
                    .to_string(),
            ));
        }
        let backup = unique_sibling_path(&settings_dir, "app_settings_backup", "bak");
        fs::rename(&settings_file, &backup).map_err(|err| {
            AppError::FileAccess(format!(
                "Could not preserve existing app-settings.json before resetting: {err}"
            ))
        })?;
    }

    let current_ts = current_epoch_ms().max(1);
    let defaults = AppSettings {
        updated_at_epoch_ms: current_ts,
        ..AppSettings::default()
    };

    write_settings_file_safely(&settings_dir, &settings_file, &defaults)?;

    Ok(AppSettingsSnapshot {
        status: AppSettingsLoadStatus::Loaded,
        schema_version: APP_SETTINGS_SCHEMA_VERSION,
        storage_ready: true,
        settings: defaults,
        storage_paths,
        corruption_error: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Barrier};
    use std::thread;

    fn make_temp_dir(tag: &str) -> PathBuf {
        let seq = SETTINGS_OP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir =
            std::env::temp_dir().join(format!("shadow_s161_{tag}_{}_{}", std::process::id(), seq));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn fresh_load_returns_defaults_and_save_reloads() {
        let dir = make_temp_dir("defaults");
        let fresh = load_app_settings_from_dir(&dir);
        assert_eq!(fresh.status, AppSettingsLoadStatus::DefaultNotYetSaved);
        assert!(fresh.storage_ready);
        assert_eq!(fresh.settings.default_memory_min_mb, DEFAULT_MEMORY_MIN_MB);
        assert_eq!(fresh.settings.default_memory_max_mb, DEFAULT_MEMORY_MAX_MB);

        let saved = save_app_settings_in_dir(
            &dir,
            SaveAppSettingsInput {
                default_workspace_mode: DefaultWorkspaceMode::Advanced,
                default_launch_section: DefaultLaunchSection::Configuration,
                default_memory_min_mb: 2048,
                default_memory_max_mb: 4096,
                show_diagnostics_by_default: true,
                expected_updated_at_epoch_ms: fresh.settings.updated_at_epoch_ms,
            },
        )
        .expect("save settings");
        assert_eq!(saved.status, AppSettingsLoadStatus::Loaded);
        assert_eq!(
            saved.settings.default_workspace_mode,
            DefaultWorkspaceMode::Advanced
        );
        assert_eq!(
            saved.settings.default_launch_section,
            DefaultLaunchSection::Configuration
        );

        let reloaded = load_app_settings_from_dir(&dir);
        assert_eq!(reloaded.status, AppSettingsLoadStatus::Loaded);
        assert_eq!(reloaded.settings, saved.settings);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_invalid_memory_ranges_and_unknown_fields() {
        let dir = make_temp_dir("invalid");
        let err = save_app_settings_in_dir(
            &dir,
            SaveAppSettingsInput {
                default_workspace_mode: DefaultWorkspaceMode::Simple,
                default_launch_section: DefaultLaunchSection::Dashboard,
                default_memory_min_mb: 4096,
                default_memory_max_mb: 2048,
                show_diagnostics_by_default: false,
                expected_updated_at_epoch_ms: 0,
            },
        )
        .unwrap_err();
        assert_eq!(err.code(), "INVALID_INPUT");

        let settings_dir = dir.join(APP_SETTINGS_DIR_NAME);
        fs::create_dir_all(&settings_dir).unwrap();
        fs::write(
            settings_dir.join(APP_SETTINGS_FILE_NAME),
            r#"{"schemaVersion":1,"defaultWorkspaceMode":"simple","defaultLaunchSection":"dashboard","defaultMemoryMinMb":1024,"defaultMemoryMaxMb":2048,"showDiagnosticsByDefault":false,"updatedAtEpochMs":1,"unexpectedField":true}"#,
        )
        .unwrap();

        let corrupted = load_app_settings_from_dir(&dir);
        assert_eq!(corrupted.status, AppSettingsLoadStatus::Corrupted);
        assert!(corrupted.corruption_error.is_some());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupted_settings_are_preserved_until_confirmed_reset() {
        let dir = make_temp_dir("corrupt");
        let settings_dir = dir.join(APP_SETTINGS_DIR_NAME);
        let file = settings_dir.join(APP_SETTINGS_FILE_NAME);
        fs::create_dir_all(&settings_dir).unwrap();
        fs::write(&file, b"{broken json").unwrap();

        let loaded = load_app_settings_from_dir(&dir);
        assert_eq!(loaded.status, AppSettingsLoadStatus::Corrupted);

        let save_err = save_app_settings_in_dir(
            &dir,
            SaveAppSettingsInput {
                default_workspace_mode: DefaultWorkspaceMode::Simple,
                default_launch_section: DefaultLaunchSection::Dashboard,
                default_memory_min_mb: 1024,
                default_memory_max_mb: 2048,
                show_diagnostics_by_default: false,
                expected_updated_at_epoch_ms: 0,
            },
        )
        .unwrap_err();
        assert_eq!(save_err.code(), "RECOVERY_REQUIRED");
        assert_eq!(fs::read(&file).unwrap(), b"{broken json");

        let unconfirmed = reset_app_settings_in_dir(
            &dir,
            ResetAppSettingsInput {
                user_confirmed: false,
            },
        )
        .unwrap_err();
        assert_eq!(unconfirmed.code(), "INVALID_INPUT");
        assert_eq!(fs::read(&file).unwrap(), b"{broken json");

        let reset = reset_app_settings_in_dir(
            &dir,
            ResetAppSettingsInput {
                user_confirmed: true,
            },
        )
        .expect("reset confirmed");
        assert_eq!(reset.status, AppSettingsLoadStatus::Loaded);
        assert_eq!(reset.settings.default_memory_min_mb, DEFAULT_MEMORY_MIN_MB);
        let has_backup = fs::read_dir(&settings_dir).unwrap().flatten().any(|e| {
            e.file_name()
                .to_string_lossy()
                .contains("app_settings_backup")
        });
        assert!(
            has_backup,
            "expected damaged settings backup to be preserved"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn optimistic_concurrency_blocks_stale_and_parallel_saves() {
        let dir = make_temp_dir("race");
        let initial = load_app_settings_from_dir(&dir);
        let ts = initial.settings.updated_at_epoch_ms;
        let barrier = Arc::new(Barrier::new(2));

        let d1 = dir.clone();
        let b1 = barrier.clone();
        let h1 = thread::spawn(move || {
            b1.wait();
            save_app_settings_in_dir(
                &d1,
                SaveAppSettingsInput {
                    default_workspace_mode: DefaultWorkspaceMode::Advanced,
                    default_launch_section: DefaultLaunchSection::Instances,
                    default_memory_min_mb: 2048,
                    default_memory_max_mb: 4096,
                    show_diagnostics_by_default: true,
                    expected_updated_at_epoch_ms: ts,
                },
            )
        });

        let d2 = dir.clone();
        let b2 = barrier.clone();
        let h2 = thread::spawn(move || {
            b2.wait();
            save_app_settings_in_dir(
                &d2,
                SaveAppSettingsInput {
                    default_workspace_mode: DefaultWorkspaceMode::Simple,
                    default_launch_section: DefaultLaunchSection::Backups,
                    default_memory_min_mb: 1024,
                    default_memory_max_mb: 3072,
                    show_diagnostics_by_default: false,
                    expected_updated_at_epoch_ms: ts,
                },
            )
        });

        let r1 = h1.join().unwrap();
        let r2 = h2.join().unwrap();
        assert_ne!(
            r1.is_ok(),
            r2.is_ok(),
            "exactly one concurrent writer must win"
        );
        let loser = r1.err().or_else(|| r2.err()).unwrap();
        assert_eq!(loser.code(), "STATE_CONFLICT");

        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinked_settings_file() {
        let dir = make_temp_dir("symlink");
        let settings_dir = dir.join(APP_SETTINGS_DIR_NAME);
        fs::create_dir_all(&settings_dir).unwrap();
        let outside = dir.join("outside.json");
        fs::write(&outside, b"{}").unwrap();
        std::os::unix::fs::symlink(&outside, settings_dir.join(APP_SETTINGS_FILE_NAME)).unwrap();

        let snap = load_app_settings_from_dir(&dir);
        assert_eq!(snap.status, AppSettingsLoadStatus::Corrupted);
        assert!(!snap.storage_ready);

        let reset_err = reset_app_settings_in_dir(
            &dir,
            ResetAppSettingsInput {
                user_confirmed: true,
            },
        )
        .unwrap_err();
        assert_eq!(reset_err.code(), "INVALID_INPUT");

        let _ = fs::remove_dir_all(&dir);
    }
}
