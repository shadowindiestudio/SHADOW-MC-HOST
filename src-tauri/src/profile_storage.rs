use crate::error::{AppError, AppResult};
use crate::java_installer::{is_symlink_or_reparse_point, validate_directory_chain_no_symlinks};
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

pub const PROFILE_SCHEMA_VERSION: u32 = 1;
pub const PROFILE_DIR_NAME: &str = "profile";
pub const PROFILE_FILE_NAME: &str = "local-profile.json";
pub const MIN_DISPLAY_NAME_LEN: usize = 2;
pub const MAX_DISPLAY_NAME_LEN: usize = 32;
pub const MAX_PROFILE_FILE_BYTES: u64 = 256 * 1024;

static PROFILE_ID_COUNTER: AtomicU64 = AtomicU64::new(1);
static FILE_OP_COUNTER: AtomicU64 = AtomicU64::new(1);
static PROFILE_IO_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn profile_io_lock() -> &'static Mutex<()> {
    PROFILE_IO_LOCK.get_or_init(|| Mutex::new(()))
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum ProfileAvatar {
    #[default]
    Cube,
    Terminal,
    Shield,
    Server,
    Compass,
    Layers,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum PreferredLanguage {
    #[default]
    En,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct AppPreferences {
    #[serde(default)]
    pub show_prerelease_papermc: bool,
    #[serde(default)]
    pub compact_workspace_density: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum OnboardingStep {
    #[default]
    Welcome,
    Profile,
    Readiness,
    Summary,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LocalProfile {
    pub schema_version: u32,
    pub profile_id: String,
    pub display_name: String,
    pub avatar_id: ProfileAvatar,
    pub preferred_language: PreferredLanguage,
    pub preferences: AppPreferences,
    pub created_at_epoch_ms: u64,
    pub updated_at_epoch_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OnboardingDraft {
    pub schema_version: u32,
    pub current_step: OnboardingStep,
    pub profile_id: String,
    pub display_name: String,
    pub avatar_id: ProfileAvatar,
    pub preferred_language: PreferredLanguage,
    pub preferences: AppPreferences,
    pub java_checked_during_onboarding: bool,
    pub updated_at_epoch_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PersistedProfileStore {
    pub schema_version: u32,
    pub onboarding_completed: bool,
    pub profile: Option<LocalProfile>,
    pub onboarding_draft: Option<OnboardingDraft>,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum StartupProfileStatus {
    FirstLaunch,
    InterruptedOnboarding,
    ReturningUser,
    Corrupted,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StartupProfileState {
    pub status: StartupProfileStatus,
    pub schema_version: u32,
    pub storage_ready: bool,
    pub storage_directory: String,
    pub profile_file_path: String,
    pub profile: Option<LocalProfile>,
    pub onboarding_draft: Option<OnboardingDraft>,
    pub corruption_error: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveOnboardingDraftInput {
    pub current_step: OnboardingStep,
    pub profile_id: Option<String>,
    pub display_name: String,
    pub avatar_id: ProfileAvatar,
    pub preferred_language: PreferredLanguage,
    pub preferences: AppPreferences,
    pub java_checked_during_onboarding: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CompleteOnboardingInput {
    pub profile_id: Option<String>,
    pub display_name: String,
    pub avatar_id: ProfileAvatar,
    pub preferred_language: PreferredLanguage,
    pub preferences: AppPreferences,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateProfileInput {
    pub display_name: String,
    pub avatar_id: ProfileAvatar,
    pub preferred_language: PreferredLanguage,
    pub preferences: AppPreferences,
}

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

pub fn generate_local_profile_id() -> String {
    let ts_ms = current_epoch_ms();
    let seq = PROFILE_ID_COUNTER.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    format!("prof_{ts_ms:x}_{pid:x}_{seq:04x}")
}

pub fn validate_profile_id(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.len() < 4 || trimmed.len() > 64 {
        return Err(AppError::InvalidInput(
            "Local profile identifier must be between 4 and 64 characters.".to_string(),
        ));
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(AppError::InvalidInput(
            "Local profile identifier contains unsupported characters.".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

pub fn validate_display_name(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput(
            "Display name is required and cannot be empty or whitespace only.".to_string(),
        ));
    }
    if trimmed.chars().any(|c| c.is_control()) {
        return Err(AppError::InvalidInput(
            "Display name cannot contain control characters.".to_string(),
        ));
    }
    let char_count = trimmed.chars().count();
    if char_count < MIN_DISPLAY_NAME_LEN {
        return Err(AppError::InvalidInput(format!(
            "Display name must be at least {MIN_DISPLAY_NAME_LEN} characters long."
        )));
    }
    if char_count > MAX_DISPLAY_NAME_LEN {
        return Err(AppError::InvalidInput(format!(
            "Display name must be {MAX_DISPLAY_NAME_LEN} characters or fewer."
        )));
    }
    Ok(trimmed.to_string())
}

fn validate_draft_display_name(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.chars().any(|c| c.is_control()) {
        return Err(AppError::InvalidInput(
            "Display name cannot contain control characters.".to_string(),
        ));
    }
    if trimmed.chars().count() > MAX_DISPLAY_NAME_LEN {
        return Err(AppError::InvalidInput(format!(
            "Display name must be {MAX_DISPLAY_NAME_LEN} characters or fewer."
        )));
    }
    Ok(trimmed.to_string())
}

pub fn resolve_profile_paths(base_data_dir: &Path) -> (PathBuf, PathBuf) {
    let profile_dir = base_data_dir.join(PROFILE_DIR_NAME);
    let profile_file = profile_dir.join(PROFILE_FILE_NAME);
    (profile_dir, profile_file)
}

fn validate_loaded_store(store: &PersistedProfileStore) -> Result<(), String> {
    if store.schema_version != PROFILE_SCHEMA_VERSION {
        return Err(format!(
            "Unsupported profile schema version {} (expected {}).",
            store.schema_version, PROFILE_SCHEMA_VERSION
        ));
    }

    if store.onboarding_completed {
        if store.onboarding_draft.is_some() {
            return Err(
                "Completed profile store unexpectedly contains an active onboarding draft."
                    .to_string(),
            );
        }
        let Some(profile) = store.profile.as_ref() else {
            return Err(
                "Onboarding is marked complete, but the local profile record is missing."
                    .to_string(),
            );
        };
        if profile.schema_version != PROFILE_SCHEMA_VERSION {
            return Err("Profile entry has an unsupported schema version.".to_string());
        }
        validate_profile_id(&profile.profile_id).map_err(|e| e.to_string())?;
        validate_display_name(&profile.display_name).map_err(|e| e.to_string())?;
    } else {
        if store.profile.is_some() {
            return Err(
                "Incomplete profile store unexpectedly contains a completed profile record."
                    .to_string(),
            );
        }
        if let Some(draft) = store.onboarding_draft.as_ref() {
            if draft.schema_version != PROFILE_SCHEMA_VERSION {
                return Err("Onboarding draft has an unsupported schema version.".to_string());
            }
            validate_profile_id(&draft.profile_id).map_err(|e| e.to_string())?;
            validate_draft_display_name(&draft.display_name).map_err(|e| e.to_string())?;
        }
    }

    Ok(())
}

fn unique_sibling_path(profile_dir: &Path, suffix: &str) -> PathBuf {
    loop {
        let seq = FILE_OP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let candidate = profile_dir.join(format!(
            "{PROFILE_FILE_NAME}.{suffix}.{}.{}.{}",
            std::process::id(),
            current_epoch_ms(),
            seq
        ));
        if fs::symlink_metadata(&candidate).is_err() {
            return candidate;
        }
    }
}

/// Replaces `profile_file` with the synced `tmp_path` safely across POSIX and Windows.
///
/// First attempts direct `fs::rename` (which invokes `MoveFileExW(..., MOVEFILE_REPLACE_EXISTING)`
/// on Windows). If `profile_file` already exists and direct replacement fails on Windows
/// due to filesystem/destination-replacement constraints, stages the existing regular file to a
/// unique rollback path, moves `tmp_path` into place, and restores the original file if the second
/// move fails.
///
/// NOTE: On Windows NTFS, the two-step rename fallback is not guaranteed crash-atomic if power is
/// lost between the two renames (same platform limitation tracked under `S08-005`).
fn replace_file_safely(profile_dir: &Path, tmp_path: &Path, profile_file: &Path) -> AppResult<()> {
    match fs::rename(tmp_path, profile_file) {
        Ok(()) => Ok(()),
        Err(primary_err) => {
            let dest_is_regular = match fs::symlink_metadata(profile_file) {
                Ok(meta) => !is_symlink_or_reparse_point(&meta) && meta.is_file(),
                Err(_) => false,
            };

            if !dest_is_regular {
                let _ = fs::remove_file(tmp_path);
                return Err(AppError::Internal(format!(
                    "Failed to save local profile file safely: {primary_err}"
                )));
            }

            let rollback_path = unique_sibling_path(profile_dir, "rollback");
            if let Err(stage_err) = fs::rename(profile_file, &rollback_path) {
                let _ = fs::remove_file(tmp_path);
                return Err(AppError::Internal(format!(
                    "Failed to replace existing local profile file: {stage_err}"
                )));
            }

            match fs::rename(tmp_path, profile_file) {
                Ok(()) => {
                    let _ = fs::remove_file(&rollback_path);
                    Ok(())
                }
                Err(swap_err) => {
                    let _ = fs::remove_file(tmp_path);
                    match fs::rename(&rollback_path, profile_file) {
                        Ok(()) => Err(AppError::FileAccess(format!(
                            "Failed to replace existing local profile file cleanly; original file restored: {swap_err}"
                        ))),
                        Err(restore_err) => {
                            let rb_name = rollback_path
                                .file_name()
                                .map(|n| n.to_string_lossy().to_string())
                                .unwrap_or_else(|| "local-profile.json.rollback".to_string());
                            Err(AppError::RecoveryRequired(format!(
                                "Failed replacing local profile file ({swap_err}) and automatic rollback restoration failed ({restore_err}). Original file was preserved as '{rb_name}'."
                            )))
                        }
                    }
                }
            }
        }
    }
}

fn write_store_atomically(
    profile_dir: &Path,
    profile_file: &Path,
    store: &PersistedProfileStore,
) -> AppResult<()> {
    validate_loaded_store(store).map_err(AppError::InvalidInput)?;
    validate_directory_chain_no_symlinks(profile_dir)?;

    fs::create_dir_all(profile_dir).map_err(|err| {
        AppError::Internal(format!(
            "Could not prepare application profile directory: {err}"
        ))
    })?;

    if profile_file.parent() != Some(profile_dir) {
        return Err(AppError::Internal(
            "Refused to write profile outside dedicated application profile directory.".to_string(),
        ));
    }

    if let Ok(meta) = fs::symlink_metadata(profile_file) {
        if is_symlink_or_reparse_point(&meta) || !meta.is_file() {
            return Err(AppError::InvalidInput(
                "Refused to overwrite local profile because target is a symbolic link or non-regular file."
                    .to_string(),
            ));
        }
    }

    let serialized = serde_json::to_string_pretty(store)
        .map_err(|err| AppError::Internal(format!("Failed to serialize profile JSON: {err}")))?;

    let tmp_path = unique_sibling_path(profile_dir, "tmp");

    let write_result = (|| -> std::io::Result<()> {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)?;
        file.write_all(serialized.as_bytes())?;
        file.write_all(b"\n")?;
        file.sync_all()?;
        Ok(())
    })();

    if let Err(err) = write_result {
        let _ = fs::remove_file(&tmp_path);
        return Err(AppError::Internal(format!(
            "Failed to write temporary profile file: {err}"
        )));
    }

    replace_file_safely(profile_dir, &tmp_path, profile_file)
}

fn load_profile_state_unlocked(base_data_dir: &Path) -> StartupProfileState {
    let (profile_dir, profile_file) = resolve_profile_paths(base_data_dir);
    let storage_directory = profile_dir.to_string_lossy().to_string();
    let profile_file_path = profile_file.to_string_lossy().to_string();

    if let Err(err) = validate_directory_chain_no_symlinks(&profile_dir) {
        return StartupProfileState {
            status: StartupProfileStatus::Corrupted,
            schema_version: PROFILE_SCHEMA_VERSION,
            storage_ready: false,
            storage_directory,
            profile_file_path,
            profile: None,
            onboarding_draft: None,
            corruption_error: Some(format!("Unsafe local profile directory detected: {err}")),
        };
    }

    let metadata = match fs::symlink_metadata(&profile_file) {
        Ok(meta) => meta,
        Err(err) if err.kind() == ErrorKind::NotFound => {
            return StartupProfileState {
                status: StartupProfileStatus::FirstLaunch,
                schema_version: PROFILE_SCHEMA_VERSION,
                storage_ready: true,
                storage_directory,
                profile_file_path,
                profile: None,
                onboarding_draft: None,
                corruption_error: None,
            };
        }
        Err(err) => {
            return StartupProfileState {
                status: StartupProfileStatus::Corrupted,
                schema_version: PROFILE_SCHEMA_VERSION,
                storage_ready: false,
                storage_directory,
                profile_file_path,
                profile: None,
                onboarding_draft: None,
                corruption_error: Some(format!(
                    "Existing local profile entry could not be inspected: {err}"
                )),
            };
        }
    };

    if is_symlink_or_reparse_point(&metadata) || !metadata.is_file() {
        return StartupProfileState {
            status: StartupProfileStatus::Corrupted,
            schema_version: PROFILE_SCHEMA_VERSION,
            storage_ready: true,
            storage_directory,
            profile_file_path,
            profile: None,
            onboarding_draft: None,
            corruption_error: Some(
                "Local profile path is not a regular file and was preserved without overwriting."
                    .to_string(),
            ),
        };
    }

    if metadata.len() > MAX_PROFILE_FILE_BYTES {
        return StartupProfileState {
            status: StartupProfileStatus::Corrupted,
            schema_version: PROFILE_SCHEMA_VERSION,
            storage_ready: true,
            storage_directory,
            profile_file_path,
            profile: None,
            onboarding_draft: None,
            corruption_error: Some(format!(
                "Local profile file exceeds maximum supported size ({MAX_PROFILE_FILE_BYTES} bytes) and was preserved without overwriting."
            )),
        };
    }

    let mut file = match OpenOptions::new().read(true).open(&profile_file) {
        Ok(f) => f,
        Err(err) => {
            return StartupProfileState {
                status: StartupProfileStatus::Corrupted,
                schema_version: PROFILE_SCHEMA_VERSION,
                storage_ready: false,
                storage_directory,
                profile_file_path,
                profile: None,
                onboarding_draft: None,
                corruption_error: Some(format!(
                    "Existing local profile file could not be opened: {err}"
                )),
            };
        }
    };

    let meta_after = match file.metadata() {
        Ok(m) => m,
        Err(err) => {
            return StartupProfileState {
                status: StartupProfileStatus::Corrupted,
                schema_version: PROFILE_SCHEMA_VERSION,
                storage_ready: false,
                storage_directory,
                profile_file_path,
                profile: None,
                onboarding_draft: None,
                corruption_error: Some(format!(
                    "Existing local profile file metadata could not be verified after opening: {err}"
                )),
            };
        }
    };

    if is_symlink_or_reparse_point(&meta_after) || !meta_after.is_file() {
        return StartupProfileState {
            status: StartupProfileStatus::Corrupted,
            schema_version: PROFILE_SCHEMA_VERSION,
            storage_ready: false,
            storage_directory,
            profile_file_path,
            profile: None,
            onboarding_draft: None,
            corruption_error: Some(
                "Local profile path changed to an unsafe or non-regular file while opening and was preserved."
                    .to_string(),
            ),
        };
    }

    if meta_after.len() > MAX_PROFILE_FILE_BYTES {
        return StartupProfileState {
            status: StartupProfileStatus::Corrupted,
            schema_version: PROFILE_SCHEMA_VERSION,
            storage_ready: true,
            storage_directory,
            profile_file_path,
            profile: None,
            onboarding_draft: None,
            corruption_error: Some(format!(
                "Local profile file exceeds maximum supported size ({MAX_PROFILE_FILE_BYTES} bytes) and was preserved without overwriting."
            )),
        };
    }

    let mut buf = Vec::new();
    if let Err(err) = std::io::Read::by_ref(&mut file)
        .take(MAX_PROFILE_FILE_BYTES + 1)
        .read_to_end(&mut buf)
    {
        return StartupProfileState {
            status: StartupProfileStatus::Corrupted,
            schema_version: PROFILE_SCHEMA_VERSION,
            storage_ready: false,
            storage_directory,
            profile_file_path,
            profile: None,
            onboarding_draft: None,
            corruption_error: Some(format!(
                "Existing local profile file could not be read: {err}"
            )),
        };
    }

    if (buf.len() as u64) > MAX_PROFILE_FILE_BYTES {
        return StartupProfileState {
            status: StartupProfileStatus::Corrupted,
            schema_version: PROFILE_SCHEMA_VERSION,
            storage_ready: true,
            storage_directory,
            profile_file_path,
            profile: None,
            onboarding_draft: None,
            corruption_error: Some(format!(
                "Local profile file exceeded maximum supported size ({MAX_PROFILE_FILE_BYTES} bytes) while reading and was preserved without overwriting."
            )),
        };
    }

    let parsed: PersistedProfileStore = match serde_json::from_slice(&buf) {
        Ok(store) => store,
        Err(err) => {
            return StartupProfileState {
                status: StartupProfileStatus::Corrupted,
                schema_version: PROFILE_SCHEMA_VERSION,
                storage_ready: true,
                storage_directory,
                profile_file_path,
                profile: None,
                onboarding_draft: None,
                corruption_error: Some(format!(
                    "Local profile JSON is malformed and was preserved without overwriting: {err}"
                )),
            };
        }
    };

    if let Err(reason) = validate_loaded_store(&parsed) {
        return StartupProfileState {
            status: StartupProfileStatus::Corrupted,
            schema_version: PROFILE_SCHEMA_VERSION,
            storage_ready: true,
            storage_directory,
            profile_file_path,
            profile: None,
            onboarding_draft: None,
            corruption_error: Some(format!(
                "Local profile data failed validation and was preserved without overwriting: {reason}"
            )),
        };
    }

    if parsed.onboarding_completed {
        return StartupProfileState {
            status: StartupProfileStatus::ReturningUser,
            schema_version: PROFILE_SCHEMA_VERSION,
            storage_ready: true,
            storage_directory,
            profile_file_path,
            profile: parsed.profile,
            onboarding_draft: None,
            corruption_error: None,
        };
    }

    let status = if parsed.onboarding_draft.is_some() {
        StartupProfileStatus::InterruptedOnboarding
    } else {
        StartupProfileStatus::FirstLaunch
    };

    StartupProfileState {
        status,
        schema_version: PROFILE_SCHEMA_VERSION,
        storage_ready: true,
        storage_directory,
        profile_file_path,
        profile: None,
        onboarding_draft: parsed.onboarding_draft,
        corruption_error: None,
    }
}

pub fn load_profile_state_from_dir(base_data_dir: &Path) -> StartupProfileState {
    let _guard = profile_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    load_profile_state_unlocked(base_data_dir)
}

pub fn save_onboarding_draft_in_dir(
    base_data_dir: &Path,
    input: SaveOnboardingDraftInput,
) -> AppResult<StartupProfileState> {
    let _guard = profile_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    let existing = load_profile_state_unlocked(base_data_dir);
    if existing.status == StartupProfileStatus::Corrupted {
        return Err(AppError::Internal(
            "Refused to save onboarding draft over an unreadable profile file. Back up or reset the corrupted profile first."
                .to_string(),
        ));
    }

    let (profile_dir, profile_file) = resolve_profile_paths(base_data_dir);
    let profile_id = match input.profile_id {
        Some(id) if !id.trim().is_empty() => validate_profile_id(&id)?,
        _ => existing
            .onboarding_draft
            .as_ref()
            .map(|d| d.profile_id.clone())
            .unwrap_or_else(generate_local_profile_id),
    };

    let clean_name = validate_draft_display_name(&input.display_name)?;
    if matches!(
        input.current_step,
        OnboardingStep::Readiness | OnboardingStep::Summary
    ) {
        validate_display_name(&clean_name)?;
    }

    let draft = OnboardingDraft {
        schema_version: PROFILE_SCHEMA_VERSION,
        current_step: input.current_step,
        profile_id,
        display_name: clean_name,
        avatar_id: input.avatar_id,
        preferred_language: input.preferred_language,
        preferences: input.preferences,
        java_checked_during_onboarding: input.java_checked_during_onboarding,
        updated_at_epoch_ms: current_epoch_ms(),
    };

    let store = PersistedProfileStore {
        schema_version: PROFILE_SCHEMA_VERSION,
        onboarding_completed: false,
        profile: None,
        onboarding_draft: Some(draft),
    };

    write_store_atomically(&profile_dir, &profile_file, &store)?;
    Ok(load_profile_state_unlocked(base_data_dir))
}

pub fn complete_onboarding_in_dir(
    base_data_dir: &Path,
    input: CompleteOnboardingInput,
) -> AppResult<StartupProfileState> {
    let _guard = profile_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    let existing = load_profile_state_unlocked(base_data_dir);
    if existing.status == StartupProfileStatus::Corrupted {
        return Err(AppError::Internal(
            "Refused to overwrite a corrupted profile file. Back up or reset the corrupted profile first."
                .to_string(),
        ));
    }

    let clean_name = validate_display_name(&input.display_name)?;
    let profile_id = match input.profile_id {
        Some(id) if !id.trim().is_empty() => validate_profile_id(&id)?,
        _ => existing
            .onboarding_draft
            .as_ref()
            .map(|d| d.profile_id.clone())
            .or_else(|| existing.profile.as_ref().map(|p| p.profile_id.clone()))
            .unwrap_or_else(generate_local_profile_id),
    };

    let now = current_epoch_ms();
    let created_at = existing
        .profile
        .as_ref()
        .map(|p| p.created_at_epoch_ms)
        .unwrap_or(now);

    let profile = LocalProfile {
        schema_version: PROFILE_SCHEMA_VERSION,
        profile_id,
        display_name: clean_name,
        avatar_id: input.avatar_id,
        preferred_language: input.preferred_language,
        preferences: input.preferences,
        created_at_epoch_ms: created_at,
        updated_at_epoch_ms: now,
    };

    let store = PersistedProfileStore {
        schema_version: PROFILE_SCHEMA_VERSION,
        onboarding_completed: true,
        profile: Some(profile),
        onboarding_draft: None,
    };

    let (profile_dir, profile_file) = resolve_profile_paths(base_data_dir);
    write_store_atomically(&profile_dir, &profile_file, &store)?;
    Ok(load_profile_state_unlocked(base_data_dir))
}

pub fn update_local_profile_in_dir(
    base_data_dir: &Path,
    input: UpdateProfileInput,
) -> AppResult<StartupProfileState> {
    let _guard = profile_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    let existing = load_profile_state_unlocked(base_data_dir);
    if existing.status == StartupProfileStatus::Corrupted {
        return Err(AppError::Internal(
            "Refused to update a corrupted profile file. Back up or reset the corrupted profile first."
                .to_string(),
        ));
    }
    let Some(mut profile) = existing.profile else {
        return Err(AppError::InvalidInput(
            "No completed local profile exists to update.".to_string(),
        ));
    };

    profile.display_name = validate_display_name(&input.display_name)?;
    profile.avatar_id = input.avatar_id;
    profile.preferred_language = input.preferred_language;
    profile.preferences = input.preferences;
    profile.updated_at_epoch_ms = current_epoch_ms();

    let store = PersistedProfileStore {
        schema_version: PROFILE_SCHEMA_VERSION,
        onboarding_completed: true,
        profile: Some(profile),
        onboarding_draft: None,
    };

    let (profile_dir, profile_file) = resolve_profile_paths(base_data_dir);
    write_store_atomically(&profile_dir, &profile_file, &store)?;
    Ok(load_profile_state_unlocked(base_data_dir))
}

pub fn reset_corrupted_profile_in_dir(base_data_dir: &Path) -> AppResult<StartupProfileState> {
    let _guard = profile_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    let existing = load_profile_state_unlocked(base_data_dir);
    if existing.status != StartupProfileStatus::Corrupted {
        return Err(AppError::InvalidInput(
            "Refused to reset profile because the existing local profile is not corrupted."
                .to_string(),
        ));
    }

    let (profile_dir, profile_file) = resolve_profile_paths(base_data_dir);
    validate_directory_chain_no_symlinks(&profile_dir)?;

    match fs::symlink_metadata(&profile_file) {
        Ok(meta) => {
            if is_symlink_or_reparse_point(&meta) || !meta.is_file() {
                return Err(AppError::InvalidInput(
                    "Refused to reset local profile because target is a symbolic link or non-regular file."
                        .to_string(),
                ));
            }
            let backup_path = loop {
                let seq = FILE_OP_COUNTER.fetch_add(1, Ordering::Relaxed);
                let candidate = profile_dir.join(format!(
                    "{PROFILE_FILE_NAME}.corrupt.{}_{:04}.bak",
                    current_epoch_ms(),
                    seq
                ));
                if fs::symlink_metadata(&candidate).is_err() {
                    break candidate;
                }
            };

            fs::rename(&profile_file, &backup_path).map_err(|err| {
                AppError::Internal(format!(
                    "Could not move corrupted profile entry to backup; original file left untouched: {err}"
                ))
            })?;

            if fs::symlink_metadata(&backup_path).is_err() {
                return Err(AppError::Internal(
                    "Backup verification failed after moving corrupted profile.".to_string(),
                ));
            }
        }
        Err(err) if err.kind() == ErrorKind::NotFound => {}
        Err(err) => {
            return Err(AppError::Internal(format!(
                "Could not inspect corrupted profile entry for backup: {err}"
            )));
        }
    }

    Ok(load_profile_state_unlocked(base_data_dir))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_test_dir(label: &str) -> PathBuf {
        let seq = FILE_OP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "shadow_mc_host_profile_test_{label}_{}_{}_{}",
            std::process::id(),
            current_epoch_ms(),
            seq
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp test dir");
        dir
    }

    #[test]
    fn missing_profile_returns_first_launch_gracefully() {
        let dir = temp_test_dir("first_launch");
        let state = load_profile_state_from_dir(&dir);
        assert_eq!(state.status, StartupProfileStatus::FirstLaunch);
        assert!(state.storage_ready);
        assert!(state.profile.is_none());
        assert!(state.onboarding_draft.is_none());
        assert!(state.corruption_error.is_none());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_empty_whitespace_too_short_and_too_long_display_names() {
        assert!(validate_display_name("").is_err());
        assert!(validate_display_name("   \t\n  ").is_err());
        assert!(validate_display_name("A").is_err());
        assert!(validate_display_name(&"X".repeat(33)).is_err());
        assert!(validate_display_name("Admin\nName").is_err());
        assert_eq!(
            validate_display_name("  ServerAdmin  ").expect("valid"),
            "ServerAdmin"
        );
    }

    #[test]
    fn completes_persists_loads_and_edits_local_profile_and_leaves_no_temp_files() {
        let dir = temp_test_dir("persist_and_edit");

        let completed = complete_onboarding_in_dir(
            &dir,
            CompleteOnboardingInput {
                profile_id: None,
                display_name: "  Alex Host  ".to_string(),
                avatar_id: ProfileAvatar::Shield,
                preferred_language: PreferredLanguage::En,
                preferences: AppPreferences {
                    show_prerelease_papermc: true,
                    compact_workspace_density: false,
                },
            },
        )
        .expect("complete onboarding");

        assert_eq!(completed.status, StartupProfileStatus::ReturningUser);
        let profile = completed.profile.expect("saved profile");
        assert_eq!(profile.display_name, "Alex Host");
        assert_eq!(profile.avatar_id, ProfileAvatar::Shield);
        assert_eq!(profile.schema_version, PROFILE_SCHEMA_VERSION);
        assert!(profile.profile_id.starts_with("prof_"));

        let reloaded = load_profile_state_from_dir(&dir);
        assert_eq!(reloaded.status, StartupProfileStatus::ReturningUser);
        assert_eq!(
            reloaded.profile.as_ref().map(|p| p.profile_id.as_str()),
            Some(profile.profile_id.as_str())
        );

        let edited = update_local_profile_in_dir(
            &dir,
            UpdateProfileInput {
                display_name: "Alex Updated".to_string(),
                avatar_id: ProfileAvatar::Terminal,
                preferred_language: PreferredLanguage::En,
                preferences: AppPreferences {
                    show_prerelease_papermc: false,
                    compact_workspace_density: true,
                },
            },
        )
        .expect("update profile");

        let edited_profile = edited.profile.expect("edited profile");
        assert_eq!(edited_profile.profile_id, profile.profile_id);
        assert_eq!(edited_profile.display_name, "Alex Updated");
        assert_eq!(edited_profile.avatar_id, ProfileAvatar::Terminal);
        assert!(edited_profile.preferences.compact_workspace_density);

        // Verify zero leftover temporary or rollback files
        let (profile_dir, _) = resolve_profile_paths(&dir);
        let entries: Vec<String> = fs::read_dir(&profile_dir)
            .expect("read profile dir")
            .filter_map(|e| e.ok().and_then(|x| x.file_name().into_string().ok()))
            .collect();
        assert_eq!(entries, vec![PROFILE_FILE_NAME.to_string()]);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn preserves_interrupted_onboarding_without_marking_completed() {
        let dir = temp_test_dir("interrupted");

        let drafted = save_onboarding_draft_in_dir(
            &dir,
            SaveOnboardingDraftInput {
                current_step: OnboardingStep::Readiness,
                profile_id: None,
                display_name: "DraftUser".to_string(),
                avatar_id: ProfileAvatar::Compass,
                preferred_language: PreferredLanguage::En,
                preferences: AppPreferences::default(),
                java_checked_during_onboarding: false,
            },
        )
        .expect("save draft");

        assert_eq!(drafted.status, StartupProfileStatus::InterruptedOnboarding);
        assert!(drafted.profile.is_none());
        let draft = drafted.onboarding_draft.expect("draft present");
        assert_eq!(draft.current_step, OnboardingStep::Readiness);
        assert_eq!(draft.display_name, "DraftUser");

        let reopened = load_profile_state_from_dir(&dir);
        assert_eq!(reopened.status, StartupProfileStatus::InterruptedOnboarding);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupted_profile_recovery_backs_up_original_refuses_valid_reset_and_preserves_backup() {
        let dir = temp_test_dir("corrupted");
        let (profile_dir, profile_file) = resolve_profile_paths(&dir);
        fs::create_dir_all(&profile_dir).expect("create profile dir");
        fs::write(&profile_file, "{ invalid json !!!").expect("write corrupt file");

        let state = load_profile_state_from_dir(&dir);
        assert_eq!(state.status, StartupProfileStatus::Corrupted);
        assert!(state.corruption_error.is_some());
        assert_eq!(
            fs::read_to_string(&profile_file).expect("still intact"),
            "{ invalid json !!!"
        );

        let draft_attempt = save_onboarding_draft_in_dir(
            &dir,
            SaveOnboardingDraftInput {
                current_step: OnboardingStep::Profile,
                profile_id: None,
                display_name: "Tester".to_string(),
                avatar_id: ProfileAvatar::Cube,
                preferred_language: PreferredLanguage::En,
                preferences: AppPreferences::default(),
                java_checked_during_onboarding: false,
            },
        );
        assert!(draft_attempt.is_err());

        let reset = reset_corrupted_profile_in_dir(&dir).expect("backup and reset");
        assert_eq!(reset.status, StartupProfileStatus::FirstLaunch);
        assert!(!profile_file.exists());

        // Verify backup file exists with exact corrupted contents
        let backups: Vec<PathBuf> = fs::read_dir(&profile_dir)
            .expect("read profile dir")
            .filter_map(|e| e.ok().map(|x| x.path()))
            .filter(|p| {
                p.file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.ends_with(".bak"))
            })
            .collect();
        assert_eq!(backups.len(), 1);
        assert_eq!(
            fs::read_to_string(&backups[0]).expect("read backup"),
            "{ invalid json !!!"
        );

        // Even if fresh setup fails validation, backup remains untouched
        let failed_fresh = complete_onboarding_in_dir(
            &dir,
            CompleteOnboardingInput {
                profile_id: None,
                display_name: "   ".to_string(),
                avatar_id: ProfileAvatar::Cube,
                preferred_language: PreferredLanguage::En,
                preferences: AppPreferences::default(),
            },
        );
        assert!(failed_fresh.is_err());
        assert!(backups[0].exists());

        // Complete valid fresh setup and confirm backup is still preserved
        let valid_fresh = complete_onboarding_in_dir(
            &dir,
            CompleteOnboardingInput {
                profile_id: None,
                display_name: "RecoveredAdmin".to_string(),
                avatar_id: ProfileAvatar::Shield,
                preferred_language: PreferredLanguage::En,
                preferences: AppPreferences::default(),
            },
        )
        .expect("fresh completion");
        assert_eq!(valid_fresh.status, StartupProfileStatus::ReturningUser);
        assert!(backups[0].exists());

        // Resetting a valid returning-user profile must be refused
        let refused = reset_corrupted_profile_in_dir(&dir);
        assert!(refused.is_err());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_inconsistent_completed_plus_draft_store() {
        let dir = temp_test_dir("inconsistent_store");
        let (profile_dir, profile_file) = resolve_profile_paths(&dir);
        fs::create_dir_all(&profile_dir).expect("create profile dir");
        fs::write(
            &profile_file,
            r#"{
              "schemaVersion": 1,
              "onboardingCompleted": true,
              "profile": {
                "schemaVersion": 1,
                "profileId": "prof_valid_1",
                "displayName": "Admin",
                "avatarId": "cube",
                "preferredLanguage": "en",
                "preferences": { "showPrereleasePapermc": false, "compactWorkspaceDensity": false },
                "createdAtEpochMs": 1000,
                "updatedAtEpochMs": 1000
              },
              "onboardingDraft": {
                "schemaVersion": 1,
                "currentStep": "profile",
                "profileId": "prof_valid_1",
                "displayName": "Admin",
                "avatarId": "cube",
                "preferredLanguage": "en",
                "preferences": { "showPrereleasePapermc": false, "compactWorkspaceDensity": false },
                "javaCheckedDuringOnboarding": false,
                "updatedAtEpochMs": 1000
              }
            }"#,
        )
        .expect("write inconsistent store");

        let state = load_profile_state_from_dir(&dir);
        assert_eq!(state.status, StartupProfileStatus::Corrupted);
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn s161_002_rejects_symlinked_profile_directory() {
        let dir = temp_test_dir("symlink_profile_dir");
        let outside = temp_test_dir("symlink_profile_outside");
        let (profile_dir, _) = resolve_profile_paths(&dir);
        std::os::unix::fs::symlink(&outside, &profile_dir).expect("create dir symlink");

        let state = load_profile_state_from_dir(&dir);
        assert_eq!(state.status, StartupProfileStatus::Corrupted);
        assert!(!state.storage_ready);

        let reset_err = reset_corrupted_profile_in_dir(&dir).unwrap_err();
        assert_eq!(reset_err.code(), "INVALID_INPUT");

        let _ = fs::remove_file(&profile_dir);
        let _ = fs::remove_dir_all(&outside);
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn s171_006_rejects_symlinked_profile_file_on_load_write_and_reset() {
        let dir = temp_test_dir("symlink_profile_file");
        let outside = temp_test_dir("symlink_profile_file_outside");
        let outside_file = outside.join("target.json");
        fs::write(&outside_file, "{}").expect("create outside target");

        let (profile_dir, profile_file) = resolve_profile_paths(&dir);
        fs::create_dir_all(&profile_dir).expect("create profile dir");
        std::os::unix::fs::symlink(&outside_file, &profile_file).expect("create file symlink");

        let state = load_profile_state_from_dir(&dir);
        assert_eq!(state.status, StartupProfileStatus::Corrupted);

        let write_err = write_store_atomically(
            &profile_dir,
            &profile_file,
            &PersistedProfileStore {
                schema_version: PROFILE_SCHEMA_VERSION,
                onboarding_completed: false,
                profile: None,
                onboarding_draft: None,
            },
        )
        .unwrap_err();
        assert_eq!(write_err.code(), "INVALID_INPUT");

        let reset_err = reset_corrupted_profile_in_dir(&dir).unwrap_err();
        assert_eq!(reset_err.code(), "INVALID_INPUT");
        assert_eq!(
            fs::read_to_string(&outside_file).expect("still intact"),
            "{}"
        );

        let _ = fs::remove_file(&profile_file);
        let _ = fs::remove_dir_all(&outside);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn s171_006_rejects_oversized_profile_file_without_overwrite() {
        let dir = temp_test_dir("oversized_profile");
        let (profile_dir, profile_file) = resolve_profile_paths(&dir);
        fs::create_dir_all(&profile_dir).expect("create profile dir");
        let oversized = vec![b'x'; (MAX_PROFILE_FILE_BYTES as usize) + 16];
        fs::write(&profile_file, &oversized).expect("write oversized file");

        let state = load_profile_state_from_dir(&dir);
        assert_eq!(state.status, StartupProfileStatus::Corrupted);
        assert!(state
            .corruption_error
            .as_deref()
            .is_some_and(|m| m.contains("maximum supported size")));
        assert_eq!(
            fs::metadata(&profile_file).expect("preserved").len(),
            oversized.len() as u64
        );

        let _ = fs::remove_dir_all(&dir);
    }
}
