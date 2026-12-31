use crate::error::{sanitize_error_message, AppError, AppResult};
use crate::java_installer::{
    is_symlink_or_reparse_point, validate_directory_chain_no_symlinks,
    verify_subtree_has_no_symlinks,
};
use crate::server_instances::{
    read_instance_record_in_dir, resolve_instances_root, resolve_managed_instance_dir,
    validate_instance_id, verify_existing_instance_containment, InstanceLifecycleState,
};
use crate::server_lifecycle::{ServerDownloadManager, ServerProcessManager};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const BACKUP_MANIFEST_SCHEMA_VERSION: u32 = 1;
pub const BACKUP_PREFS_SCHEMA_VERSION: u32 = 1;
pub const RESTORE_TX_SCHEMA_VERSION: u32 = 1;

pub const BACKUPS_PARENT_DIR: &str = "backups";
pub const FULL_BACKUPS_DIR_NAME: &str = "full-backups";
pub const BACKUP_STAGING_DIR_NAME: &str = ".staging";
pub const RESTORE_TRANSACTIONS_DIR_NAME: &str = "restore-transactions";
pub const ACTIVE_TX_FILE_NAME: &str = "active-transaction.json";
pub const BACKUP_PREFS_FILE_NAME: &str = "backup-preferences.json";
pub const MANIFEST_FILE_NAME: &str = "manifest.json";
pub const BACKUP_FILES_DIR_NAME: &str = "files";

const MAX_MANIFEST_BYTES: u64 = 32 * 1024 * 1024;
const MAX_PREFS_BYTES: u64 = 128 * 1024;
const MAX_TX_FILE_BYTES: u64 = 2 * 1024 * 1024;
const MAX_BACKUP_FILES: usize = 100_000;
const MAX_BACKUP_ID_LEN: usize = 64;
const MAX_BACKUP_LABEL_LEN: usize = 64;
const MAX_REL_PATH_LEN: usize = 240;
const MAX_RETENTION_KEEP: u32 = 100;
const STREAM_BUF_SIZE: usize = 64 * 1024;
const CONTROLLED_STOP_WAIT_TIMEOUT: Duration = Duration::from_secs(45);

static BACKUP_SEQ_COUNTER: AtomicU64 = AtomicU64::new(1);

// --- Core Enums ---

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum BackupKind {
    Manual,
    Scheduled,
    PreRestore,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum BackupConsistencyMode {
    StoppedServerSnapshot,
    ControlledStopSnapshot,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum BackupVerificationStatus {
    Verified,
    VerificationFailed,
    Incomplete,
    Unavailable,
    Unknown,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum BackupCompletionStatus {
    Completed,
    Incomplete,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum ScheduleFrequency {
    #[default]
    Daily,
    Every6Hours,
    Every12Hours,
    Weekly,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RestoreTransactionPhase {
    Preparing,
    Staging,
    StagedVerified,
    PreservingOriginal,
    OriginalPreserved,
    Committing,
    VerifyingCommit,
    Completed,
    RollingBack,
    RolledBack,
    NeedsManualRecovery,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ActiveBackupOpKind {
    Creating,
    Verifying,
    Restoring,
    Deleting,
}

// --- Manifest & Data Structures ---

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BackupFileEntry {
    pub relative_path: String,
    pub size_bytes: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BackupManifest {
    pub schema_version: u32,
    pub backup_id: String,
    pub instance_id: String,
    pub instance_name: String,
    pub label: String,
    pub backup_type: BackupKind,
    pub consistency_mode: BackupConsistencyMode,
    pub created_at_epoch_ms: u64,
    pub completion_status: BackupCompletionStatus,
    pub total_file_count: usize,
    pub total_size_bytes: u64,
    pub files: Vec<BackupFileEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackupVerificationResult {
    pub backup_id: String,
    pub instance_id: String,
    pub status: BackupVerificationStatus,
    pub verified_at_epoch_ms: u64,
    pub checked_file_count: usize,
    pub total_size_bytes: u64,
    pub mismatched_files: Vec<String>,
    pub missing_files: Vec<String>,
    pub unexpected_files: Vec<String>,
    pub invalid_paths: Vec<String>,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackupSummary {
    pub backup_id: String,
    pub instance_id: String,
    pub instance_name: String,
    pub label: String,
    pub backup_type: BackupKind,
    pub consistency_mode: BackupConsistencyMode,
    pub created_at_epoch_ms: u64,
    pub completion_status: BackupCompletionStatus,
    pub verification_status: BackupVerificationStatus,
    pub last_verified_epoch_ms: Option<u64>,
    pub total_file_count: usize,
    pub total_size_bytes: u64,
    pub storage_path: String,
    pub status_message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackupDetails {
    pub summary: BackupSummary,
    pub manifest: Option<BackupManifest>,
    pub manifest_digest: Option<String>,
    pub preview_entries: Vec<BackupFileEntry>,
    pub preview_truncated: bool,
    pub verification: BackupVerificationResult,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BackupPreferences {
    pub schema_version: u32,
    pub instance_id: String,
    pub retention_keep_count: u32,
    pub prune_unverified_backups: bool,
    pub schedule_enabled: bool,
    pub schedule_frequency: ScheduleFrequency,
    pub schedule_preferred_hour: u8,
    pub schedule_preferred_minute: u8,
    pub last_attempted_epoch_ms: Option<u64>,
    pub last_successful_epoch_ms: Option<u64>,
    pub next_scheduled_epoch_ms: Option<u64>,
    pub last_failure_reason: Option<String>,
}

impl BackupPreferences {
    pub fn defaults_for(instance_id: &str) -> Self {
        Self {
            schema_version: BACKUP_PREFS_SCHEMA_VERSION,
            instance_id: instance_id.to_string(),
            retention_keep_count: 10,
            prune_unverified_backups: false,
            schedule_enabled: false,
            schedule_frequency: ScheduleFrequency::Daily,
            schedule_preferred_hour: 3,
            schedule_preferred_minute: 0,
            last_attempted_epoch_ms: None,
            last_successful_epoch_ms: None,
            next_scheduled_epoch_ms: None,
            last_failure_reason: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RestoreTransactionJournal {
    pub schema_version: u32,
    pub tx_id: String,
    pub instance_id: String,
    pub backup_id: String,
    pub phase: RestoreTransactionPhase,
    pub started_at_epoch_ms: u64,
    pub updated_at_epoch_ms: u64,
    pub staging_dir: String,
    pub preserved_original_dir: Option<String>,
    pub failed_commit_dir: Option<String>,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryStatusReport {
    pub instance_id: String,
    pub has_active_transaction: bool,
    pub needs_manual_recovery: bool,
    pub active_transaction: Option<RestoreTransactionJournal>,
    pub recovery_action_taken: Option<String>,
    pub remaining_recovery_paths: Vec<String>,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RetentionResult {
    pub deleted_backup_ids: Vec<String>,
    pub skipped_protected_count: usize,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackupOverviewSnapshot {
    pub instance_id: String,
    pub instance_name: String,
    pub server_running: bool,
    pub lifecycle_state: InstanceLifecycleState,
    pub backups_directory: String,
    pub backups: Vec<BackupSummary>,
    pub incomplete_staging_ids: Vec<String>,
    pub preferences: BackupPreferences,
    pub recovery: RecoveryStatusReport,
    pub active_operation: Option<ActiveBackupOpKind>,
    pub disk_space_check_supported: bool,
    pub schedule_limitation_note: String,
    pub s08_005_note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CreateBackupResult {
    pub backup: BackupSummary,
    pub verification: BackupVerificationResult,
    pub stopped_server_for_backup: bool,
    pub restarted_server_after_backup: bool,
    pub restart_error: Option<String>,
    pub retention: RetentionResult,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RestoreBackupResult {
    pub tx_id: String,
    pub instance_id: String,
    pub backup_id: String,
    pub phase: RestoreTransactionPhase,
    pub restored_file_count: usize,
    pub restored_size_bytes: u64,
    pub verified: bool,
    pub rolled_back: bool,
    pub remaining_recovery_paths: Vec<String>,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeleteBackupResult {
    pub deleted_backup_id: String,
    pub instance_id: String,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ScheduledBackupOutcome {
    pub executed: bool,
    pub skipped: bool,
    pub skip_or_failure_reason: Option<String>,
    pub backup: Option<BackupSummary>,
    pub preferences: BackupPreferences,
}

// --- Command Inputs ---

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BackupInstanceInput {
    pub instance_id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateBackupInput {
    pub instance_id: String,
    pub label: Option<String>,
    #[serde(default)]
    pub stop_running_server_confirmed: bool,
    #[serde(default)]
    pub restart_after_backup: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BackupItemInput {
    pub instance_id: String,
    pub backup_id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DeleteBackupInput {
    pub instance_id: String,
    pub backup_id: String,
    pub user_confirmed: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateBackupPreferencesInput {
    pub instance_id: String,
    pub retention_keep_count: u32,
    pub prune_unverified_backups: bool,
    pub schedule_enabled: bool,
    pub schedule_frequency: ScheduleFrequency,
    pub schedule_preferred_hour: u8,
    pub schedule_preferred_minute: u8,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RestoreBackupInput {
    pub instance_id: String,
    pub backup_id: String,
    pub user_confirmed: bool,
    pub expected_manifest_digest: Option<String>,
}

// --- Concurrency Manager (Per-Instance Isolation, Single Mutex, Ownership Tokens) ---

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum OperationLeaseKind {
    Backup(ActiveBackupOpKind),
    InstanceMutation(&'static str),
}

impl OperationLeaseKind {
    fn describe(&self) -> String {
        match self {
            OperationLeaseKind::Backup(kind) => format!("a backup operation ({kind:?})"),
            OperationLeaseKind::InstanceMutation(label) => (*label).to_string(),
        }
    }
}

#[derive(Clone, Default)]
pub struct BackupOperationManager {
    inner: Arc<Mutex<HashMap<String, (u64, OperationLeaseKind)>>>,
}

pub struct BackupOpGuard {
    manager: BackupOperationManager,
    instance_id: String,
    token: u64,
}

impl Drop for BackupOpGuard {
    fn drop(&mut self) {
        if let Ok(mut map) = self.manager.inner.lock() {
            if let Some((tok, _)) = map.get(&self.instance_id) {
                if *tok == self.token {
                    map.remove(&self.instance_id);
                }
            }
        }
    }
}

impl BackupOperationManager {
    pub fn try_acquire(
        &self,
        instance_id: &str,
        kind: ActiveBackupOpKind,
    ) -> AppResult<BackupOpGuard> {
        self.acquire_lease(instance_id, OperationLeaseKind::Backup(kind))
    }

    /// Acquires an exclusive per-instance lease for non-backup mutations (instance edits,
    /// deletion, server start, PaperMC JAR download, server.properties/EULA/startup/player writes)
    /// using the exact same lock map as backup operations so check-and-act is atomic.
    pub fn try_acquire_instance_mutation(
        &self,
        instance_id: &str,
        label: &'static str,
    ) -> AppResult<BackupOpGuard> {
        self.acquire_lease(instance_id, OperationLeaseKind::InstanceMutation(label))
    }

    fn acquire_lease(
        &self,
        instance_id: &str,
        lease: OperationLeaseKind,
    ) -> AppResult<BackupOpGuard> {
        let mut map = self
            .inner
            .lock()
            .map_err(|_| AppError::Internal("Instance operation lock unavailable.".to_string()))?;
        if let Some((_, active)) = map.get(instance_id) {
            return Err(AppError::Conflict(format!(
                "Another operation ({}) is already running for this server instance. Wait for it to finish first.",
                active.describe()
            )));
        }
        let token = BACKUP_SEQ_COUNTER.fetch_add(1, Ordering::SeqCst);
        map.insert(instance_id.to_string(), (token, lease));
        Ok(BackupOpGuard {
            manager: self.clone(),
            instance_id: instance_id.to_string(),
            token,
        })
    }

    /// Exposes only Stage 14 `ActiveBackupOpKind` values to keep frontend IPC payloads backwards-compatible.
    pub fn active_kind(&self, instance_id: &str) -> Option<ActiveBackupOpKind> {
        self.inner.lock().ok().and_then(|map| {
            map.get(instance_id).and_then(|(_, lease)| match lease {
                OperationLeaseKind::Backup(kind) => Some(*kind),
                OperationLeaseKind::InstanceMutation(_) => None,
            })
        })
    }

    pub fn verify_ownership(&self, instance_id: &str, token: u64) -> bool {
        self.inner
            .lock()
            .ok()
            .and_then(|map| map.get(instance_id).map(|(tok, _)| *tok == token))
            .unwrap_or(false)
    }
}

// --- Helpers & Strict Validation ---

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

fn sanitize_single_line(raw: &str, max_chars: usize) -> String {
    raw.chars()
        .filter(|c| {
            !c.is_control()
                && !matches!(
                    *c,
                    '\u{2028}'
                        | '\u{2029}'
                        | '\u{202A}'..='\u{202E}'
                        | '\u{2066}'..='\u{2069}'
                )
        })
        .take(max_chars)
        .collect::<String>()
        .trim()
        .to_string()
}

pub fn validate_backup_id(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.len() <= 4 || trimmed.len() > MAX_BACKUP_ID_LEN {
        return Err(AppError::InvalidInput(
            "Backup identifier is invalid or out of allowed length.".to_string(),
        ));
    }
    if !trimmed.starts_with("bkp_") {
        return Err(AppError::InvalidInput(
            "Backup identifier must start with 'bkp_'.".to_string(),
        ));
    }
    if !trimmed
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err(AppError::InvalidInput(
            "Backup identifier contains invalid characters.".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

fn validate_tx_id(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.len() > MAX_BACKUP_ID_LEN
        || !trimmed.starts_with("tx_")
        || !trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err(AppError::InvalidInput(
            "Restore transaction identifier is invalid.".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

fn is_windows_reserved_name(segment: &str) -> bool {
    let stem = segment
        .split('.')
        .next()
        .unwrap_or(segment)
        .to_ascii_uppercase();
    matches!(
        stem.as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}

pub fn validate_relative_backup_path(raw: &str) -> AppResult<String> {
    if raw.is_empty() || raw.len() > MAX_REL_PATH_LEN {
        return Err(AppError::InvalidInput(format!(
            "Invalid backup path length: '{raw}'."
        )));
    }
    if raw.contains('\0')
        || raw.chars().any(|c| c.is_control())
        || raw.starts_with('/')
        || raw.starts_with('\\')
        || raw.contains('\\')
    {
        return Err(AppError::InvalidInput(format!(
            "Unsafe or non-normalized backup path rejected: '{raw}'."
        )));
    }
    // Reject Windows drive-qualified or UNC prefixes even on Linux tests.
    let bytes = raw.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err(AppError::InvalidInput(format!(
            "Drive-qualified backup path rejected: '{raw}'."
        )));
    }
    if raw.contains(':') {
        return Err(AppError::InvalidInput(format!(
            "Colon/alternate-data-stream backup path rejected: '{raw}'."
        )));
    }

    let mut normalized_parts = Vec::new();
    for seg in raw.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            return Err(AppError::InvalidInput(format!(
                "Traversal or empty path segment rejected: '{raw}'."
            )));
        }
        if seg.ends_with('.') || seg.ends_with(' ') {
            return Err(AppError::InvalidInput(format!(
                "Windows-unsafe trailing dot/space segment rejected: '{raw}'."
            )));
        }
        if is_windows_reserved_name(seg) {
            return Err(AppError::InvalidInput(format!(
                "Windows reserved device name rejected in path: '{raw}'."
            )));
        }
        if seg
            .chars()
            .any(|c| matches!(c, '<' | '>' | '"' | '|' | '?' | '*'))
        {
            return Err(AppError::InvalidInput(format!(
                "Illegal filename character rejected in path: '{raw}'."
            )));
        }
        normalized_parts.push(seg);
    }

    // Extra defense via std::path::Path components.
    let joined = normalized_parts.join("/");
    let p = Path::new(&joined);
    if p.is_absolute() {
        return Err(AppError::InvalidInput(format!(
            "Absolute path rejected: '{raw}'."
        )));
    }
    for comp in p.components() {
        if !matches!(comp, Component::Normal(_)) {
            return Err(AppError::InvalidInput(format!(
                "Non-normal path component rejected: '{raw}'."
            )));
        }
    }
    Ok(joined)
}

fn is_valid_sha256_hex(raw: &str) -> bool {
    raw.len() == 64 && raw.bytes().all(|b| b.is_ascii_hexdigit())
}

fn format_hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

fn is_disk_full_error(err: &io::Error) -> bool {
    matches!(err.raw_os_error(), Some(28) | Some(112))
}

fn map_io_error(context: &str, err: io::Error) -> AppError {
    if is_disk_full_error(&err) {
        AppError::FileAccess(format!(
            "Insufficient disk space while {context}. Free up space and try again."
        ))
    } else {
        match err.kind() {
            io::ErrorKind::PermissionDenied => {
                AppError::PermissionDenied(format!("Permission denied while {context}: {err}"))
            }
            io::ErrorKind::NotFound => AppError::NotFound(format!(
                "Required file or folder was not found while {context}: {err}"
            )),
            _ => AppError::FileAccess(format!("Filesystem error while {context}: {err}")),
        }
    }
}

fn stream_sha256_and_size(path: &Path) -> AppResult<(String, u64)> {
    let meta_before = fs::symlink_metadata(path)
        .map_err(|e| map_io_error("inspecting file before hashing", e))?;
    if is_symlink_or_reparse_point(&meta_before) || !meta_before.is_file() {
        return Err(AppError::InvalidInput(format!(
            "Refused non-regular file or symbolic link: '{}'.",
            path.display()
        )));
    }

    let mut file = File::open(path).map_err(|e| map_io_error("opening file for hashing", e))?;
    let meta_after = file
        .metadata()
        .map_err(|e| map_io_error("revalidating opened file metadata", e))?;
    if is_symlink_or_reparse_point(&meta_after) || !meta_after.is_file() {
        return Err(AppError::InvalidInput(format!(
            "File changed into unsafe target while opening: '{}'.",
            path.display()
        )));
    }

    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; STREAM_BUF_SIZE];
    let mut total: u64 = 0;
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| map_io_error("streaming file for SHA-256", e))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        total = total.checked_add(n as u64).ok_or_else(|| {
            AppError::Internal("File size overflowed 64-bit integer.".to_string())
        })?;
    }

    let digest = format_hex(&hasher.finalize());
    Ok((digest, total))
}

fn copy_file_streaming_verified(src: &Path, dst: &Path) -> AppResult<(String, u64)> {
    let meta_before =
        fs::symlink_metadata(src).map_err(|e| map_io_error("inspecting source file", e))?;
    if is_symlink_or_reparse_point(&meta_before) || !meta_before.is_file() {
        return Err(AppError::InvalidInput(format!(
            "Refused non-regular source file or symbolic link: '{}'.",
            src.display()
        )));
    }
    let mut src_file = File::open(src).map_err(|e| map_io_error("opening source file", e))?;
    let meta_open = src_file
        .metadata()
        .map_err(|e| map_io_error("revalidating source file", e))?;
    if is_symlink_or_reparse_point(&meta_open) || !meta_open.is_file() {
        return Err(AppError::InvalidInput(format!(
            "Source file changed unexpectedly while opening: '{}'.",
            src.display()
        )));
    }

    if let Some(parent) = dst.parent() {
        ensure_safe_dir(parent)?;
    }

    let mut dst_file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(dst)
        .map_err(|e| map_io_error("creating destination backup file", e))?;

    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; STREAM_BUF_SIZE];
    let mut total: u64 = 0;

    let copy_res = (|| -> AppResult<()> {
        loop {
            let n = src_file
                .read(&mut buf)
                .map_err(|e| map_io_error("reading source file", e))?;
            if n == 0 {
                break;
            }
            dst_file
                .write_all(&buf[..n])
                .map_err(|e| map_io_error("writing backup file", e))?;
            hasher.update(&buf[..n]);
            total = total.checked_add(n as u64).ok_or_else(|| {
                AppError::Internal("Copied file size overflowed 64-bit integer.".to_string())
            })?;
        }
        dst_file
            .sync_all()
            .map_err(|e| map_io_error("flushing backup file to disk", e))?;
        Ok(())
    })();

    if let Err(err) = copy_res {
        let _ = fs::remove_file(dst);
        return Err(err);
    }

    Ok((format_hex(&hasher.finalize()), total))
}

fn ensure_safe_dir(dir: &Path) -> AppResult<()> {
    validate_directory_chain_no_symlinks(dir)?;
    if !dir.exists() {
        fs::create_dir_all(dir).map_err(|e| map_io_error("creating directory", e))?;
    }
    let meta = fs::symlink_metadata(dir).map_err(|e| map_io_error("inspecting directory", e))?;
    if is_symlink_or_reparse_point(&meta) || !meta.is_dir() {
        return Err(AppError::InvalidInput(format!(
            "Refused unsafe directory or reparse point: '{}'.",
            dir.display()
        )));
    }
    Ok(())
}

/// Writes JSON via a unique sibling temp file + `sync_all()` + rename.
/// Note: Does NOT call `replace_regular_file_safely` (S08-005 remains explicitly isolated).
fn write_json_durably_no_s08(dest: &Path, json_bytes: &[u8]) -> AppResult<()> {
    let parent = dest.parent().ok_or_else(|| {
        AppError::Internal("Target JSON path has no parent directory.".to_string())
    })?;
    ensure_safe_dir(parent)?;
    let seq = BACKUP_SEQ_COUNTER.fetch_add(1, Ordering::SeqCst);
    let tmp = parent.join(format!(
        ".{}.tmp.{}.{}.{}",
        dest.file_name().and_then(|n| n.to_str()).unwrap_or("data"),
        std::process::id(),
        current_epoch_ms(),
        seq
    ));
    let mut f = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp)
        .map_err(|e| map_io_error("creating temporary metadata file", e))?;
    if let Err(err) = f
        .write_all(json_bytes)
        .and_then(|()| f.sync_all())
        .map_err(|e| map_io_error("writing temporary metadata file", e))
    {
        let _ = fs::remove_file(&tmp);
        return Err(err);
    }
    drop(f);

    if let Err(err) = fs::rename(&tmp, dest) {
        // On Windows, rename fails if dest exists. Preserve existing file safely by rotating only
        // for small non-world metadata files, while keeping a rollback backup if interrupted.
        let backup = parent.join(format!(
            ".{}.prev.{}.{}",
            dest.file_name().and_then(|n| n.to_str()).unwrap_or("data"),
            current_epoch_ms(),
            seq
        ));
        if let Ok(meta) = fs::symlink_metadata(dest) {
            if is_symlink_or_reparse_point(&meta) || !meta.is_file() {
                let _ = fs::remove_file(&tmp);
                return Err(AppError::InvalidInput(
                    "Refused to replace non-regular metadata file or symbolic link.".to_string(),
                ));
            }
            if let Err(stage_err) = fs::rename(dest, &backup) {
                let _ = fs::remove_file(&tmp);
                return Err(map_io_error("preserving previous metadata file", stage_err));
            }
            if let Err(swap_err) = fs::rename(&tmp, dest) {
                let _ = fs::remove_file(&tmp);
                match fs::rename(&backup, dest) {
                    Ok(()) => {
                        return Err(map_io_error(
                            &format!("replacing metadata file ({err}); original file restored"),
                            swap_err,
                        ));
                    }
                    Err(restore_err) => {
                        let rb_name = backup
                            .file_name()
                            .map(|n| n.to_string_lossy().to_string())
                            .unwrap_or_else(|| "previous-metadata.prev".to_string());
                        return Err(AppError::RecoveryRequired(format!(
                            "Failed replacing metadata file ({swap_err}) and automatic rollback restoration failed ({restore_err}). Original file was preserved as '{rb_name}'."
                        )));
                    }
                }
            }
            let _ = fs::remove_file(&backup);
        } else {
            let _ = fs::remove_file(&tmp);
            return Err(map_io_error("committing metadata file", err));
        }
    }
    // Best-effort parent directory sync on Unix to flush rename entry durably.
    // On Windows NTFS this fallback two-step rename is NOT crash-atomic (S08-005 remains OPEN).
    #[cfg(unix)]
    {
        if let Ok(dir_handle) = File::open(parent) {
            let _ = dir_handle.sync_all();
        }
    }
    Ok(())
}

fn generate_unique_id(prefix: &str, parent_dir: &Path) -> AppResult<String> {
    for _ in 0..32 {
        let seq = BACKUP_SEQ_COUNTER.fetch_add(1, Ordering::SeqCst);
        let id = format!(
            "{prefix}_{}_{}_{}",
            current_epoch_ms(),
            std::process::id(),
            seq
        );
        let candidate = parent_dir.join(&id);
        if fs::symlink_metadata(&candidate).is_err() {
            return Ok(id);
        }
    }
    Err(AppError::Internal(
        "Could not allocate a unique non-colliding backup identifier.".to_string(),
    ))
}

fn collect_regular_files_recursive(
    root: &Path,
    current: &Path,
    out: &mut Vec<(String, PathBuf)>,
    seen_case_insensitive: &mut HashSet<String>,
) -> AppResult<()> {
    let read_dir = fs::read_dir(current)
        .map_err(|e| map_io_error(&format!("reading directory '{}'", current.display()), e))?;

    let mut entries = Vec::new();
    for item in read_dir {
        let entry = item.map_err(|e| map_io_error("reading directory entry", e))?;
        entries.push(entry);
    }
    entries.sort_by_key(|e| e.file_name());

    for entry in entries {
        let path = entry.path();
        let meta = fs::symlink_metadata(&path)
            .map_err(|e| map_io_error("inspecting entry metadata", e))?;
        if is_symlink_or_reparse_point(&meta) {
            return Err(AppError::InvalidInput(format!(
                "Refused symbolic link, junction, or reparse point: '{}'.",
                path.display()
            )));
        }
        if meta.is_dir() {
            collect_regular_files_recursive(root, &path, out, seen_case_insensitive)?;
            continue;
        }
        if !meta.is_file() {
            return Err(AppError::InvalidInput(format!(
                "Refused unexpected special file (not a regular file): '{}'.",
                path.display()
            )));
        }
        let rel = path.strip_prefix(root).map_err(|_| {
            AppError::InvalidInput("Encountered file outside validated root directory.".to_string())
        })?;
        let rel_str = rel
            .components()
            .map(|c| c.as_os_str().to_string_lossy().to_string())
            .collect::<Vec<_>>()
            .join("/");
        let validated_rel = validate_relative_backup_path(&rel_str)?;
        let fold = validated_rel.to_ascii_lowercase();
        if !seen_case_insensitive.insert(fold) {
            return Err(AppError::InvalidInput(format!(
                "Duplicate or case-conflicting path detected: '{validated_rel}'."
            )));
        }
        if out.len() >= MAX_BACKUP_FILES {
            return Err(AppError::InvalidInput(format!(
                "Directory exceeds maximum supported backup file count ({MAX_BACKUP_FILES})."
            )));
        }
        out.push((validated_rel, path));
    }
    Ok(())
}

fn ensure_non_overlapping_paths(source_dir: &Path, dest_dir: &Path) -> AppResult<()> {
    let canon_src = fs::canonicalize(source_dir)
        .map_err(|e| map_io_error("canonicalizing source directory", e))?;
    let canon_dst = fs::canonicalize(dest_dir)
        .map_err(|e| map_io_error("canonicalizing destination directory", e))?;
    if canon_dst.starts_with(&canon_src) || canon_src.starts_with(&canon_dst) {
        return Err(AppError::InvalidInput(
            "Backup destination cannot overlap with or reside inside the server source directory."
                .to_string(),
        ));
    }
    Ok(())
}

fn resolve_instance_backup_dirs(
    base_data_dir: &Path,
    instance_id: &str,
) -> AppResult<(String, String, PathBuf, PathBuf, PathBuf, PathBuf, PathBuf)> {
    let valid_id = validate_instance_id(instance_id)?;
    let root = resolve_instances_root(base_data_dir);
    let dir = resolve_managed_instance_dir(&root, &valid_id)?;
    let canonical_dir = verify_existing_instance_containment(&root, &dir)?;
    let record =
        read_instance_record_in_dir(&canonical_dir, &valid_id).map_err(AppError::InvalidInput)?;

    let server_dir = canonical_dir.join("server");
    let backups_parent = canonical_dir.join(BACKUPS_PARENT_DIR);
    let full_backups_dir = backups_parent.join(FULL_BACKUPS_DIR_NAME);
    let staging_dir = full_backups_dir.join(BACKUP_STAGING_DIR_NAME);
    let tx_dir = backups_parent.join(RESTORE_TRANSACTIONS_DIR_NAME);

    validate_directory_chain_no_symlinks(&server_dir)?;
    validate_directory_chain_no_symlinks(&backups_parent)?;
    validate_directory_chain_no_symlinks(&full_backups_dir)?;
    validate_directory_chain_no_symlinks(&tx_dir)?;

    Ok((
        valid_id,
        record.name,
        server_dir,
        backups_parent,
        full_backups_dir,
        staging_dir,
        tx_dir,
    ))
}

// --- Manifest Validation ---

pub fn validate_manifest(
    manifest: &BackupManifest,
    expected_instance_id: &str,
    expected_backup_id: &str,
) -> AppResult<()> {
    if manifest.schema_version != BACKUP_MANIFEST_SCHEMA_VERSION {
        return Err(AppError::InvalidInput(format!(
            "Unsupported backup manifest schema version ({}).",
            manifest.schema_version
        )));
    }
    if manifest.backup_id != expected_backup_id {
        return Err(AppError::InvalidInput(
            "Backup manifest ID does not match selected backup folder.".to_string(),
        ));
    }
    if manifest.instance_id != expected_instance_id {
        return Err(AppError::InvalidInput(
            "Backup manifest belongs to a different server instance.".to_string(),
        ));
    }
    if manifest.completion_status != BackupCompletionStatus::Completed {
        return Err(AppError::InvalidInput(
            "Backup manifest is marked incomplete.".to_string(),
        ));
    }
    if manifest.files.len() > MAX_BACKUP_FILES {
        return Err(AppError::InvalidInput(
            "Backup manifest exceeds maximum allowed file count.".to_string(),
        ));
    }
    if manifest.total_file_count != manifest.files.len() {
        return Err(AppError::InvalidInput(
            "Backup manifest file count does not match its entry list.".to_string(),
        ));
    }

    let mut seen_lower = HashSet::new();
    let mut sum_bytes: u64 = 0;
    for entry in &manifest.files {
        let rel = validate_relative_backup_path(&entry.relative_path)?;
        let fold = rel.to_ascii_lowercase();
        if !seen_lower.insert(fold) {
            return Err(AppError::InvalidInput(format!(
                "Backup manifest contains duplicate or conflicting path: '{rel}'."
            )));
        }
        if !is_valid_sha256_hex(&entry.sha256) {
            return Err(AppError::InvalidInput(format!(
                "Backup manifest contains invalid SHA-256 hash for '{rel}'."
            )));
        }
        sum_bytes = sum_bytes.checked_add(entry.size_bytes).ok_or_else(|| {
            AppError::InvalidInput("Backup manifest total size overflowed.".to_string())
        })?;
    }
    if sum_bytes != manifest.total_size_bytes {
        return Err(AppError::InvalidInput(
            "Backup manifest total size does not match the sum of individual file sizes."
                .to_string(),
        ));
    }
    Ok(())
}

fn read_manifest_and_digest_from_dir(backup_dir: &Path) -> AppResult<(BackupManifest, String)> {
    let manifest_path = backup_dir.join(MANIFEST_FILE_NAME);
    let meta_before = fs::symlink_metadata(&manifest_path)
        .map_err(|_| AppError::InvalidInput("Backup manifest.json is missing.".to_string()))?;
    if is_symlink_or_reparse_point(&meta_before) || !meta_before.is_file() {
        return Err(AppError::InvalidInput(
            "Backup manifest.json is not a regular file or is a symbolic link.".to_string(),
        ));
    }
    if meta_before.len() > MAX_MANIFEST_BYTES {
        return Err(AppError::InvalidInput(
            "Backup manifest.json exceeds maximum safe size.".to_string(),
        ));
    }
    let file =
        File::open(&manifest_path).map_err(|e| map_io_error("opening backup manifest", e))?;
    let meta_after = file
        .metadata()
        .map_err(|e| map_io_error("revalidating backup manifest metadata", e))?;
    if is_symlink_or_reparse_point(&meta_after) || !meta_after.is_file() {
        return Err(AppError::InvalidInput(
            "Backup manifest.json changed into an unsafe target while opening.".to_string(),
        ));
    }
    if meta_after.len() > MAX_MANIFEST_BYTES {
        return Err(AppError::InvalidInput(
            "Backup manifest.json exceeds maximum safe size.".to_string(),
        ));
    }
    let mut bytes = Vec::with_capacity(meta_after.len().min(64 * 1024) as usize);
    let mut bounded = file.take(MAX_MANIFEST_BYTES.saturating_add(1));
    bounded
        .read_to_end(&mut bytes)
        .map_err(|e| map_io_error("reading backup manifest", e))?;
    if (bytes.len() as u64) > MAX_MANIFEST_BYTES {
        return Err(AppError::InvalidInput(
            "Backup manifest.json exceeds maximum safe size.".to_string(),
        ));
    }
    let digest = format_hex(&Sha256::digest(&bytes));
    let manifest = serde_json::from_slice::<BackupManifest>(&bytes)
        .map_err(|e| AppError::InvalidInput(format!("Backup manifest.json is malformed: {e}")))?;
    Ok((manifest, digest))
}

fn read_manifest_from_dir(backup_dir: &Path) -> AppResult<BackupManifest> {
    read_manifest_and_digest_from_dir(backup_dir).map(|(m, _)| m)
}

fn digest_manifest_bytes(backup_dir: &Path) -> Option<String> {
    stream_sha256_and_size(&backup_dir.join(MANIFEST_FILE_NAME))
        .ok()
        .map(|(h, _)| h)
}

// --- Integrity Verification ---

pub fn verify_backup_directory(
    backup_dir: &Path,
    expected_instance_id: &str,
    expected_backup_id: &str,
) -> BackupVerificationResult {
    let now = current_epoch_ms();
    let empty = |status: BackupVerificationStatus, summary: String| BackupVerificationResult {
        backup_id: expected_backup_id.to_string(),
        instance_id: expected_instance_id.to_string(),
        status,
        verified_at_epoch_ms: now,
        checked_file_count: 0,
        total_size_bytes: 0,
        mismatched_files: Vec::new(),
        missing_files: Vec::new(),
        unexpected_files: Vec::new(),
        invalid_paths: Vec::new(),
        summary,
    };

    if fs::symlink_metadata(backup_dir).is_err() {
        return empty(
            BackupVerificationStatus::Unavailable,
            "Backup directory does not exist or cannot be accessed.".to_string(),
        );
    }
    if let Err(err) = validate_directory_chain_no_symlinks(backup_dir) {
        return empty(
            BackupVerificationStatus::VerificationFailed,
            format!("Unsafe backup directory: {err}"),
        );
    }

    let manifest = match read_manifest_from_dir(backup_dir) {
        Ok(m) => m,
        Err(err) => {
            let status = if backup_dir.join(BACKUP_FILES_DIR_NAME).exists() {
                BackupVerificationStatus::Incomplete
            } else {
                BackupVerificationStatus::VerificationFailed
            };
            return empty(status, err.to_string());
        }
    };

    if let Err(err) = validate_manifest(&manifest, expected_instance_id, expected_backup_id) {
        let status = if manifest.completion_status != BackupCompletionStatus::Completed {
            BackupVerificationStatus::Incomplete
        } else {
            BackupVerificationStatus::VerificationFailed
        };
        return empty(status, err.to_string());
    }

    let files_root = backup_dir.join(BACKUP_FILES_DIR_NAME);
    if !files_root.is_dir() {
        return empty(
            BackupVerificationStatus::Incomplete,
            "Backup files/ folder is missing.".to_string(),
        );
    }
    if let Err(err) = validate_directory_chain_no_symlinks(&files_root) {
        return empty(
            BackupVerificationStatus::VerificationFailed,
            format!("Backup files/ path rejected: {err}"),
        );
    }

    let mut actual_files = Vec::new();
    let mut seen_lower = HashSet::new();
    if let Err(err) = collect_regular_files_recursive(
        &files_root,
        &files_root,
        &mut actual_files,
        &mut seen_lower,
    ) {
        return empty(
            BackupVerificationStatus::VerificationFailed,
            format!("Backup contains unsafe or invalid entries: {err}"),
        );
    }

    let mut expected_set_lower = HashSet::new();
    let mut expected_exact = HashSet::new();
    let mut missing_files = Vec::new();
    let mut mismatched_files = Vec::new();
    let mut invalid_paths = Vec::new();
    let mut checked_file_count = 0usize;
    let mut total_size_bytes = 0u64;

    for entry in &manifest.files {
        let rel = match validate_relative_backup_path(&entry.relative_path) {
            Ok(r) => r,
            Err(_) => {
                invalid_paths.push(entry.relative_path.clone());
                continue;
            }
        };
        expected_set_lower.insert(rel.to_ascii_lowercase());
        expected_exact.insert(rel.clone());
        let file_path = files_root.join(&rel);
        match stream_sha256_and_size(&file_path) {
            Ok((actual_hash, actual_size)) => {
                checked_file_count += 1;
                total_size_bytes = total_size_bytes.saturating_add(actual_size);
                if actual_size != entry.size_bytes
                    || !actual_hash.eq_ignore_ascii_case(&entry.sha256)
                {
                    mismatched_files.push(rel);
                }
            }
            Err(_) => {
                missing_files.push(rel);
            }
        }
    }

    let mut unexpected_files = Vec::new();
    for (actual_rel, _) in actual_files {
        if !expected_exact.contains(&actual_rel) {
            let fold = actual_rel.to_ascii_lowercase();
            if expected_set_lower.contains(&fold) {
                // Case-only difference: treat as mismatched to avoid silent Windows/Linux drift.
                mismatched_files.push(actual_rel);
            } else {
                unexpected_files.push(actual_rel);
            }
        }
    }

    let ok = missing_files.is_empty()
        && mismatched_files.is_empty()
        && unexpected_files.is_empty()
        && invalid_paths.is_empty()
        && checked_file_count == manifest.total_file_count
        && total_size_bytes == manifest.total_size_bytes;

    let status = if ok {
        BackupVerificationStatus::Verified
    } else {
        BackupVerificationStatus::VerificationFailed
    };
    let summary = if ok {
        format!(
            "Verified all {checked_file_count} file(s) ({total_size_bytes} bytes) against SHA-256 manifest."
        )
    } else {
        format!(
            "Verification failed: {} missing, {} mismatched, {} unexpected, {} invalid path(s).",
            missing_files.len(),
            mismatched_files.len(),
            unexpected_files.len(),
            invalid_paths.len()
        )
    };

    BackupVerificationResult {
        backup_id: expected_backup_id.to_string(),
        instance_id: expected_instance_id.to_string(),
        status,
        verified_at_epoch_ms: now,
        checked_file_count,
        total_size_bytes,
        mismatched_files,
        missing_files,
        unexpected_files,
        invalid_paths,
        summary,
    }
}

// --- Preferences & Scheduling ---

fn load_preferences_from_dir(backups_parent: &Path, instance_id: &str) -> BackupPreferences {
    let path = backups_parent.join(BACKUP_PREFS_FILE_NAME);
    let meta = match fs::symlink_metadata(&path) {
        Ok(m) => m,
        Err(_) => return BackupPreferences::defaults_for(instance_id),
    };
    if is_symlink_or_reparse_point(&meta) || !meta.is_file() || meta.len() > MAX_PREFS_BYTES {
        return BackupPreferences::defaults_for(instance_id);
    }
    let Ok(mut file) = OpenOptions::new().read(true).open(&path) else {
        return BackupPreferences::defaults_for(instance_id);
    };
    let Ok(meta_after) = file.metadata() else {
        return BackupPreferences::defaults_for(instance_id);
    };
    if is_symlink_or_reparse_point(&meta_after)
        || !meta_after.is_file()
        || meta_after.len() > MAX_PREFS_BYTES
    {
        return BackupPreferences::defaults_for(instance_id);
    }
    let mut buf = Vec::new();
    if std::io::Read::by_ref(&mut file)
        .take(MAX_PREFS_BYTES + 1)
        .read_to_end(&mut buf)
        .is_err()
        || (buf.len() as u64) > MAX_PREFS_BYTES
    {
        return BackupPreferences::defaults_for(instance_id);
    }
    let Ok(mut prefs) = serde_json::from_slice::<BackupPreferences>(&buf) else {
        return BackupPreferences::defaults_for(instance_id);
    };
    if prefs.schema_version != BACKUP_PREFS_SCHEMA_VERSION || prefs.instance_id != instance_id {
        return BackupPreferences::defaults_for(instance_id);
    }
    prefs.retention_keep_count = prefs.retention_keep_count.min(MAX_RETENTION_KEEP);
    prefs.schedule_preferred_hour = prefs.schedule_preferred_hour.min(23);
    prefs.schedule_preferred_minute = prefs.schedule_preferred_minute.min(59);
    prefs
}

fn save_preferences_to_dir(backups_parent: &Path, prefs: &BackupPreferences) -> AppResult<()> {
    ensure_safe_dir(backups_parent)?;
    let bytes = serde_json::to_vec_pretty(prefs)
        .map_err(|e| AppError::Internal(format!("Failed serializing backup preferences: {e}")))?;
    write_json_durably_no_s08(&backups_parent.join(BACKUP_PREFS_FILE_NAME), &bytes)
}

fn frequency_interval_ms(freq: ScheduleFrequency) -> u64 {
    match freq {
        ScheduleFrequency::Every6Hours => 6 * 60 * 60 * 1000,
        ScheduleFrequency::Every12Hours => 12 * 60 * 60 * 1000,
        ScheduleFrequency::Daily => 24 * 60 * 60 * 1000,
        ScheduleFrequency::Weekly => 7 * 24 * 60 * 60 * 1000,
    }
}

pub fn compute_next_scheduled_epoch_ms(
    now_ms: u64,
    enabled: bool,
    freq: ScheduleFrequency,
    preferred_hour: u8,
    preferred_minute: u8,
) -> Option<u64> {
    if !enabled {
        return None;
    }
    let day_ms = 24 * 60 * 60 * 1000u64;
    let interval = frequency_interval_ms(freq);
    let offset_ms =
        (u64::from(preferred_hour.min(23)) * 60 + u64::from(preferred_minute.min(59))) * 60 * 1000;
    let start_of_day = (now_ms / day_ms) * day_ms;
    let mut candidate = start_of_day.saturating_add(offset_ms);
    while candidate <= now_ms {
        candidate = candidate.saturating_add(interval);
    }
    Some(candidate)
}

// --- Transaction Journal & Crash Recovery ---

fn read_active_tx_journal(
    tx_dir: &Path,
    expected_instance_id: &str,
) -> AppResult<Option<RestoreTransactionJournal>> {
    let path = tx_dir.join(ACTIVE_TX_FILE_NAME);
    let meta = match fs::symlink_metadata(&path) {
        Ok(m) => m,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(err) => {
            return Err(AppError::RecoveryRequired(format!(
                "Restore transaction journal could not be inspected ({err}); manual inspection required in backups/restore-transactions/."
            )));
        }
    };
    if is_symlink_or_reparse_point(&meta) || !meta.is_file() || meta.len() > MAX_TX_FILE_BYTES {
        return Err(AppError::RecoveryRequired(
            "Restore transaction journal is corrupted or unsafe; inspect backups/restore-transactions/ manually."
                .to_string(),
        ));
    }
    let mut file = OpenOptions::new().read(true).open(&path).map_err(|err| {
        AppError::RecoveryRequired(format!(
            "Restore transaction journal could not be opened ({err}); manual inspection required in backups/restore-transactions/."
        ))
    })?;
    let meta_after = file.metadata().map_err(|err| {
        AppError::RecoveryRequired(format!(
            "Restore transaction journal metadata could not be verified after opening ({err}); manual inspection required."
        ))
    })?;
    if is_symlink_or_reparse_point(&meta_after)
        || !meta_after.is_file()
        || meta_after.len() > MAX_TX_FILE_BYTES
    {
        return Err(AppError::RecoveryRequired(
            "Restore transaction journal changed to an unsafe or oversized file while opening; manual inspection required."
                .to_string(),
        ));
    }
    let mut buf = Vec::new();
    std::io::Read::by_ref(&mut file)
        .take(MAX_TX_FILE_BYTES + 1)
        .read_to_end(&mut buf)
        .map_err(|err| {
            AppError::RecoveryRequired(format!(
                "Restore transaction journal could not be read ({err}); manual inspection required in backups/restore-transactions/."
            ))
        })?;
    if (buf.len() as u64) > MAX_TX_FILE_BYTES {
        return Err(AppError::RecoveryRequired(
            "Restore transaction journal exceeded maximum safety size while reading; manual inspection required."
                .to_string(),
        ));
    }
    let tx: RestoreTransactionJournal = serde_json::from_slice(&buf).map_err(|e| {
        AppError::RecoveryRequired(format!(
            "Restore transaction journal is malformed ({e}); manual inspection required."
        ))
    })?;
    if tx.schema_version != RESTORE_TX_SCHEMA_VERSION || tx.instance_id != expected_instance_id {
        return Err(AppError::RecoveryRequired(
            "Restore transaction journal schema or instance ID mismatch; manual inspection required."
                .to_string(),
        ));
    }
    validate_tx_id(&tx.tx_id).map_err(|e| {
        AppError::RecoveryRequired(format!(
            "Restore transaction journal contains an invalid transaction ID ({e}); manual inspection required."
        ))
    })?;
    Ok(Some(tx))
}

fn save_active_tx_journal(tx_dir: &Path, tx: &RestoreTransactionJournal) -> AppResult<()> {
    ensure_safe_dir(tx_dir)?;
    let bytes = serde_json::to_vec_pretty(tx)
        .map_err(|e| AppError::Internal(format!("Failed serializing restore journal: {e}")))?;
    write_json_durably_no_s08(&tx_dir.join(ACTIVE_TX_FILE_NAME), &bytes)
}

fn clear_active_tx_journal(tx_dir: &Path) {
    let _ = fs::remove_file(tx_dir.join(ACTIVE_TX_FILE_NAME));
}

/// Strictly verifies that a recovery path stored in active-transaction.json is inside
/// `<tx_dir>/<tx_id>/` and matches one of the fixed recovery subdirectory names without
/// traversing any symlinks or escaping the instance's transaction directory.
fn validate_tx_child_path(
    tx_dir: &Path,
    tx_id: &str,
    raw_path: &str,
    expected_leaf: &str,
) -> AppResult<PathBuf> {
    let expected_parent = tx_dir.join(tx_id);
    let expected_full = expected_parent.join(expected_leaf);
    let raw = PathBuf::from(raw_path);
    if raw != expected_full {
        return Err(AppError::InvalidInput(format!(
            "Recovery path '{raw_path}' does not match expected managed path '{}'.",
            expected_full.display()
        )));
    }
    validate_directory_chain_no_symlinks(tx_dir)?;
    if fs::symlink_metadata(&expected_full).is_ok() {
        let meta = fs::symlink_metadata(&expected_full)
            .map_err(|e| map_io_error("inspecting recovery folder", e))?;
        if is_symlink_or_reparse_point(&meta) || !meta.is_dir() {
            return Err(AppError::InvalidInput(format!(
                "Recovery path '{}' is a symbolic link or non-directory.",
                expected_full.display()
            )));
        }
        let canon_tx = fs::canonicalize(tx_dir)
            .map_err(|e| map_io_error("canonicalizing transaction root", e))?;
        let canon_full = fs::canonicalize(&expected_full)
            .map_err(|e| map_io_error("canonicalizing recovery folder", e))?;
        if !canon_full.starts_with(&canon_tx) {
            return Err(AppError::InvalidInput(format!(
                "Recovery path '{}' escapes managed transaction root.",
                expected_full.display()
            )));
        }
    }
    Ok(expected_full)
}

fn find_orphan_recovery_dirs(tx_dir: &Path) -> Vec<String> {
    let mut found = Vec::new();
    let Ok(read_dir) = fs::read_dir(tx_dir) else {
        return found;
    };
    for entry in read_dir.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if validate_tx_id(&name).is_err() {
            continue;
        }
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if is_symlink_or_reparse_point(&meta) || !meta.is_dir() {
            continue;
        }
        for leaf in ["original-server", "failed-commit"] {
            let candidate = path.join(leaf);
            if fs::symlink_metadata(&candidate).is_ok() {
                found.push(candidate.to_string_lossy().to_string());
            }
        }
    }
    found.sort();
    found
}

fn verify_tree_matches_manifest(tree_root: &Path, manifest: &BackupManifest) -> AppResult<()> {
    validate_directory_chain_no_symlinks(tree_root)?;
    let mut actual_files = Vec::new();
    let mut seen_lower = HashSet::new();
    collect_regular_files_recursive(tree_root, tree_root, &mut actual_files, &mut seen_lower)?;

    if actual_files.len() != manifest.total_file_count {
        return Err(AppError::Internal(format!(
            "File count mismatch (expected {}, found {}).",
            manifest.total_file_count,
            actual_files.len()
        )));
    }
    let expected_exact: HashSet<&str> = manifest
        .files
        .iter()
        .map(|f| f.relative_path.as_str())
        .collect();
    for (rel, _) in &actual_files {
        if !expected_exact.contains(rel.as_str()) {
            return Err(AppError::Internal(format!(
                "Unexpected extra file detected: '{rel}'."
            )));
        }
    }
    for entry in &manifest.files {
        let path = tree_root.join(&entry.relative_path);
        let (hash, size) = stream_sha256_and_size(&path)?;
        if size != entry.size_bytes || !hash.eq_ignore_ascii_case(&entry.sha256) {
            return Err(AppError::Internal(format!(
                "Integrity verification failed on '{}'.",
                entry.relative_path
            )));
        }
    }
    Ok(())
}

pub fn recover_unfinished_restore_transactions(
    server_dir: &Path,
    tx_dir: &Path,
    instance_id: &str,
) -> RecoveryStatusReport {
    let tx = match read_active_tx_journal(tx_dir, instance_id) {
        Ok(Some(t)) => t,
        Ok(None) => {
            let orphans = find_orphan_recovery_dirs(tx_dir);
            if !orphans.is_empty() {
                return RecoveryStatusReport {
                    instance_id: instance_id.to_string(),
                    has_active_transaction: false,
                    needs_manual_recovery: false,
                    active_transaction: None,
                    recovery_action_taken: None,
                    remaining_recovery_paths: orphans,
                    summary:
                        "Previous restore left preserved recovery folder(s) for manual inspection."
                            .to_string(),
                };
            }
            return RecoveryStatusReport {
                instance_id: instance_id.to_string(),
                has_active_transaction: false,
                needs_manual_recovery: false,
                active_transaction: None,
                recovery_action_taken: None,
                remaining_recovery_paths: Vec::new(),
                summary: "No interrupted restore transactions detected.".to_string(),
            };
        }
        Err(err) => {
            return RecoveryStatusReport {
                instance_id: instance_id.to_string(),
                has_active_transaction: true,
                needs_manual_recovery: true,
                active_transaction: None,
                recovery_action_taken: None,
                remaining_recovery_paths: vec![tx_dir.to_string_lossy().to_string()],
                summary: err.to_string(),
            };
        }
    };

    // S141-002: Strictly validate all paths recorded in the journal stay inside tx_dir/<tx_id>/.
    let staging = match validate_tx_child_path(tx_dir, &tx.tx_id, &tx.staging_dir, "staged-server")
    {
        Ok(p) => p,
        Err(err) => {
            return RecoveryStatusReport {
                instance_id: instance_id.to_string(),
                has_active_transaction: true,
                needs_manual_recovery: true,
                active_transaction: Some(tx),
                recovery_action_taken: None,
                remaining_recovery_paths: vec![tx_dir.to_string_lossy().to_string()],
                summary: format!(
                    "Refused automatic recovery due to unsafe journal staging path: {err}"
                ),
            };
        }
    };
    let preserved = match tx.preserved_original_dir.as_deref() {
        Some(raw) => match validate_tx_child_path(tx_dir, &tx.tx_id, raw, "original-server") {
            Ok(p) => Some(p),
            Err(err) => {
                return RecoveryStatusReport {
                    instance_id: instance_id.to_string(),
                    has_active_transaction: true,
                    needs_manual_recovery: true,
                    active_transaction: Some(tx),
                    recovery_action_taken: None,
                    remaining_recovery_paths: vec![tx_dir.to_string_lossy().to_string()],
                    summary: format!(
                        "Refused automatic recovery due to unsafe journal original path: {err}"
                    ),
                };
            }
        },
        None => None,
    };
    let failed_commit = match tx.failed_commit_dir.as_deref() {
        Some(raw) => match validate_tx_child_path(tx_dir, &tx.tx_id, raw, "failed-commit") {
            Ok(p) => Some(p),
            Err(err) => {
                return RecoveryStatusReport {
                    instance_id: instance_id.to_string(),
                    has_active_transaction: true,
                    needs_manual_recovery: true,
                    active_transaction: Some(tx),
                    recovery_action_taken: None,
                    remaining_recovery_paths: vec![tx_dir.to_string_lossy().to_string()],
                    summary: format!("Refused automatic recovery due to unsafe journal failed-commit path: {err}"),
                };
            }
        },
        None => None,
    };

    let tx_root = tx_dir.join(&tx.tx_id);
    let mut remaining = Vec::new();

    match tx.phase {
        RestoreTransactionPhase::Preparing
        | RestoreTransactionPhase::Staging
        | RestoreTransactionPhase::StagedVerified => {
            if !server_dir.exists() {
                return RecoveryStatusReport {
                    instance_id: instance_id.to_string(),
                    has_active_transaction: true,
                    needs_manual_recovery: true,
                    active_transaction: Some(tx),
                    recovery_action_taken: None,
                    remaining_recovery_paths: vec![staging.to_string_lossy().to_string()],
                    summary: "Interrupted pre-commit restore found, but the active server directory is missing. Preserved staging data for manual inspection."
                        .to_string(),
                };
            }
            if staging.exists() && verify_subtree_has_no_symlinks(&staging).is_ok() {
                let _ = fs::remove_dir_all(&staging);
            }
            if tx_root.exists() {
                let _ = fs::remove_dir(&tx_root);
            }
            clear_active_tx_journal(tx_dir);
            RecoveryStatusReport {
                instance_id: instance_id.to_string(),
                has_active_transaction: false,
                needs_manual_recovery: false,
                active_transaction: None,
                recovery_action_taken: Some(
                    "Cleaned up an incomplete pre-commit restore staging folder. Active server files were untouched."
                        .to_string(),
                ),
                remaining_recovery_paths: Vec::new(),
                summary: "Recovered safely from an interrupted restore preparation.".to_string(),
            }
        }
        RestoreTransactionPhase::Completed | RestoreTransactionPhase::RolledBack => {
            let mut left = Vec::new();
            if let Some(fc) = &failed_commit {
                if fc.exists() {
                    left.push(fc.to_string_lossy().to_string());
                }
            }
            if let Some(orig) = &preserved {
                if orig.exists() {
                    left.push(orig.to_string_lossy().to_string());
                }
            }
            clear_active_tx_journal(tx_dir);
            RecoveryStatusReport {
                instance_id: instance_id.to_string(),
                has_active_transaction: false,
                needs_manual_recovery: false,
                active_transaction: None,
                recovery_action_taken: Some(
                    "Cleared finalized restore transaction journal.".to_string(),
                ),
                remaining_recovery_paths: left,
                summary: "No pending recovery required.".to_string(),
            }
        }
        RestoreTransactionPhase::PreservingOriginal
        | RestoreTransactionPhase::OriginalPreserved
        | RestoreTransactionPhase::Committing
        | RestoreTransactionPhase::VerifyingCommit
        | RestoreTransactionPhase::RollingBack => {
            let server_exists = server_dir.exists();
            let preserved_exists = preserved.as_ref().map(|p| p.exists()).unwrap_or(false);

            if preserved_exists && !server_exists {
                let orig = preserved.as_ref().cloned().unwrap_or_default();
                match fs::rename(&orig, server_dir) {
                    Ok(()) => {
                        if staging.exists() && verify_subtree_has_no_symlinks(&staging).is_ok() {
                            let _ = fs::remove_dir_all(&staging);
                        }
                        if tx_root.exists() {
                            let _ = fs::remove_dir(&tx_root);
                        }
                        clear_active_tx_journal(tx_dir);
                        return RecoveryStatusReport {
                            instance_id: instance_id.to_string(),
                            has_active_transaction: false,
                            needs_manual_recovery: false,
                            active_transaction: None,
                            recovery_action_taken: Some(
                                "Restored preserved original server directory after interrupted restore."
                                    .to_string(),
                            ),
                            remaining_recovery_paths: Vec::new(),
                            summary: "Automatic rollback restored the original server directory.".to_string(),
                        };
                    }
                    Err(err) => {
                        remaining.push(orig.to_string_lossy().to_string());
                        if staging.exists() {
                            remaining.push(staging.to_string_lossy().to_string());
                        }
                        if let Some(fc) = &failed_commit {
                            if fc.exists() {
                                remaining.push(fc.to_string_lossy().to_string());
                            }
                        }
                        return RecoveryStatusReport {
                            instance_id: instance_id.to_string(),
                            has_active_transaction: true,
                            needs_manual_recovery: true,
                            active_transaction: Some(tx),
                            recovery_action_taken: None,
                            remaining_recovery_paths: remaining,
                            summary: format!(
                                "Automatic rollback could not move preserved server data back ({err}). Manual recovery required."
                            ),
                        };
                    }
                }
            }

            // Ambiguous state: preserve ALL folders so zero user data can be lost.
            if let Some(orig) = preserved {
                if orig.exists() {
                    remaining.push(orig.to_string_lossy().to_string());
                }
            }
            if staging.exists() {
                remaining.push(staging.to_string_lossy().to_string());
            }
            if let Some(fc) = failed_commit {
                if fc.exists() {
                    remaining.push(fc.to_string_lossy().to_string());
                }
            }
            RecoveryStatusReport {
                instance_id: instance_id.to_string(),
                has_active_transaction: true,
                needs_manual_recovery: true,
                active_transaction: Some(tx),
                recovery_action_taken: None,
                remaining_recovery_paths: remaining,
                summary: "Interrupted restore left server data in an ambiguous state. Preserved recovery folders were kept untouched for manual inspection."
                    .to_string(),
            }
        }
        RestoreTransactionPhase::NeedsManualRecovery => {
            if let Some(orig) = preserved {
                if orig.exists() {
                    remaining.push(orig.to_string_lossy().to_string());
                }
            }
            if staging.exists() {
                remaining.push(staging.to_string_lossy().to_string());
            }
            if let Some(fc) = failed_commit {
                if fc.exists() {
                    remaining.push(fc.to_string_lossy().to_string());
                }
            }
            RecoveryStatusReport {
                instance_id: instance_id.to_string(),
                has_active_transaction: true,
                needs_manual_recovery: true,
                active_transaction: Some(tx),
                recovery_action_taken: None,
                remaining_recovery_paths: remaining,
                summary:
                    "A previous restore requires manual recovery before another restore can run."
                        .to_string(),
            }
        }
    }
}

// --- Core Backup Listing & Overview ---

fn summarize_backup_dir(
    backup_dir: &Path,
    expected_instance_id: &str,
    fallback_instance_name: &str,
    backup_id: &str,
) -> BackupSummary {
    match read_manifest_from_dir(backup_dir) {
        Ok(manifest) => {
            let valid = validate_manifest(&manifest, expected_instance_id, backup_id).is_ok();
            let (verification_status, status_message) = if !valid {
                if manifest.completion_status != BackupCompletionStatus::Completed {
                    (
                        BackupVerificationStatus::Incomplete,
                        "Backup did not finish writing its manifest.".to_string(),
                    )
                } else {
                    (
                        BackupVerificationStatus::VerificationFailed,
                        "Manifest validation failed or belongs to another instance.".to_string(),
                    )
                }
            } else {
                // Listing never falsely marks a backup Verified merely because manifest.json exists.
                (
                    BackupVerificationStatus::Unknown,
                    "Manifest present. Run Verify Integrity to confirm every file hash."
                        .to_string(),
                )
            };
            BackupSummary {
                backup_id: backup_id.to_string(),
                instance_id: expected_instance_id.to_string(),
                instance_name: manifest.instance_name,
                label: manifest.label,
                backup_type: manifest.backup_type,
                consistency_mode: manifest.consistency_mode,
                created_at_epoch_ms: manifest.created_at_epoch_ms,
                completion_status: manifest.completion_status,
                verification_status,
                last_verified_epoch_ms: None,
                total_file_count: manifest.total_file_count,
                total_size_bytes: manifest.total_size_bytes,
                storage_path: backup_dir.to_string_lossy().to_string(),
                status_message,
            }
        }
        Err(err) => BackupSummary {
            backup_id: backup_id.to_string(),
            instance_id: expected_instance_id.to_string(),
            instance_name: fallback_instance_name.to_string(),
            label: "Incomplete / Unreadable Backup".to_string(),
            backup_type: BackupKind::Manual,
            consistency_mode: BackupConsistencyMode::StoppedServerSnapshot,
            created_at_epoch_ms: 0,
            completion_status: BackupCompletionStatus::Incomplete,
            verification_status: BackupVerificationStatus::Incomplete,
            last_verified_epoch_ms: None,
            total_file_count: 0,
            total_size_bytes: 0,
            storage_path: backup_dir.to_string_lossy().to_string(),
            status_message: err.to_string(),
        },
    }
}

fn list_backups_internal(
    full_backups_dir: &Path,
    staging_dir: &Path,
    instance_id: &str,
    instance_name: &str,
) -> (Vec<BackupSummary>, Vec<String>) {
    let mut backups = Vec::new();
    let mut incomplete_staging = Vec::new();

    if let Ok(read_dir) = fs::read_dir(full_backups_dir) {
        for entry in read_dir.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name == BACKUP_STAGING_DIR_NAME {
                continue;
            }
            if validate_backup_id(&name).is_err() {
                continue;
            }
            let path = entry.path();
            let Ok(meta) = fs::symlink_metadata(&path) else {
                continue;
            };
            if is_symlink_or_reparse_point(&meta) || !meta.is_dir() {
                continue;
            }
            backups.push(summarize_backup_dir(
                &path,
                instance_id,
                instance_name,
                &name,
            ));
        }
    }

    if let Ok(read_dir) = fs::read_dir(staging_dir) {
        for entry in read_dir.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if !name.is_empty() {
                incomplete_staging.push(name);
            }
        }
    }

    backups.sort_by(|a, b| {
        b.created_at_epoch_ms
            .cmp(&a.created_at_epoch_ms)
            .then_with(|| b.backup_id.cmp(&a.backup_id))
    });
    incomplete_staging.sort();
    (backups, incomplete_staging)
}

fn is_server_active_state(state: InstanceLifecycleState) -> bool {
    matches!(
        state,
        InstanceLifecycleState::Starting
            | InstanceLifecycleState::Running
            | InstanceLifecycleState::Stopping
    )
}

pub fn get_backup_overview_in_dir(
    base_data_dir: &Path,
    instance_id: &str,
    pm: &ServerProcessManager,
    op_mgr: &BackupOperationManager,
) -> AppResult<BackupOverviewSnapshot> {
    let (
        valid_id,
        instance_name,
        server_dir,
        backups_parent,
        full_backups_dir,
        staging_dir,
        tx_dir,
    ) = resolve_instance_backup_dirs(base_data_dir, instance_id)?;

    let lifecycle_state = pm
        .get_active_snapshot_details(&valid_id)
        .map(|d| d.status)
        .unwrap_or(InstanceLifecycleState::Stopped);
    let server_running = is_server_active_state(lifecycle_state);

    let recovery = recover_unfinished_restore_transactions(&server_dir, &tx_dir, &valid_id);
    let (backups, incomplete_staging_ids) =
        list_backups_internal(&full_backups_dir, &staging_dir, &valid_id, &instance_name);
    let preferences = load_preferences_from_dir(&backups_parent, &valid_id);

    Ok(BackupOverviewSnapshot {
        instance_id: valid_id.clone(),
        instance_name,
        server_running,
        lifecycle_state,
        backups_directory: full_backups_dir.to_string_lossy().to_string(),
        backups,
        incomplete_staging_ids,
        preferences,
        recovery,
        active_operation: op_mgr.active_kind(&valid_id),
        disk_space_check_supported: false,
        schedule_limitation_note: "Application-based scheduling runs ONLY while SHADOW MC HOST stays open and uses UTC clock time. No Windows service, startup registry entry, or background daemon is installed. Scheduled backups never stop a running server silently."
            .to_string(),
        s08_005_note: "S08-005 remains OPEN: Windows NTFS two-step file replacement fallbacks (including replace_regular_file_safely and backup metadata writes via write_json_durably_no_s08) are not guaranteed crash-atomic, although failed rollbacks escalate to manual recovery. Directory restore uses a separate journaled staging/rollback workflow."
            .to_string(),
    })
}

pub fn get_backup_details_in_dir(
    base_data_dir: &Path,
    instance_id: &str,
    backup_id: &str,
) -> AppResult<BackupDetails> {
    let (
        valid_id,
        instance_name,
        _server_dir,
        _backups_parent,
        full_backups_dir,
        _staging_dir,
        _tx_dir,
    ) = resolve_instance_backup_dirs(base_data_dir, instance_id)?;
    let valid_backup_id = validate_backup_id(backup_id)?;
    let backup_dir = full_backups_dir.join(&valid_backup_id);

    // S141-010: Single-open manifest read + SHA-256 over the exact bytes parsed.
    let (manifest, manifest_digest) = match read_manifest_and_digest_from_dir(&backup_dir) {
        Ok((m, d)) => (Some(m), Some(d)),
        Err(_) => (None, None),
    };
    let verification = verify_backup_directory(&backup_dir, &valid_id, &valid_backup_id);
    let mut summary =
        summarize_backup_dir(&backup_dir, &valid_id, &instance_name, &valid_backup_id);
    summary.verification_status = verification.status;
    summary.last_verified_epoch_ms = Some(verification.verified_at_epoch_ms);
    summary.status_message = verification.summary.clone();

    let (preview_entries, preview_truncated) = match &manifest {
        Some(m) => {
            const PREVIEW_LIMIT: usize = 250;
            let truncated = m.files.len() > PREVIEW_LIMIT;
            (
                m.files.iter().take(PREVIEW_LIMIT).cloned().collect(),
                truncated,
            )
        }
        None => (Vec::new(), false),
    };

    Ok(BackupDetails {
        summary,
        manifest,
        manifest_digest,
        preview_entries,
        preview_truncated,
        verification,
    })
}

pub fn verify_backup_in_dir(
    base_data_dir: &Path,
    instance_id: &str,
    backup_id: &str,
    op_mgr: &BackupOperationManager,
) -> AppResult<BackupVerificationResult> {
    let (valid_id, _name, _server_dir, _backups_parent, full_backups_dir, _staging_dir, _tx_dir) =
        resolve_instance_backup_dirs(base_data_dir, instance_id)?;
    let valid_backup_id = validate_backup_id(backup_id)?;
    let _guard = op_mgr.try_acquire(&valid_id, ActiveBackupOpKind::Verifying)?;
    let backup_dir = full_backups_dir.join(&valid_backup_id);
    Ok(verify_backup_directory(
        &backup_dir,
        &valid_id,
        &valid_backup_id,
    ))
}

// --- Retention & Deletion ---

#[allow(dead_code)]
pub fn apply_retention_in_dir(
    full_backups_dir: &Path,
    staging_dir: &Path,
    instance_id: &str,
    instance_name: &str,
    prefs: &BackupPreferences,
    protected_backup_id: Option<&str>,
) -> RetentionResult {
    apply_retention_with_tx_dir(
        full_backups_dir,
        staging_dir,
        None,
        instance_id,
        instance_name,
        prefs,
        protected_backup_id,
    )
}

pub fn apply_retention_with_tx_dir(
    full_backups_dir: &Path,
    staging_dir: &Path,
    tx_dir: Option<&Path>,
    instance_id: &str,
    instance_name: &str,
    prefs: &BackupPreferences,
    protected_backup_id: Option<&str>,
) -> RetentionResult {
    if prefs.retention_keep_count == 0 {
        return RetentionResult {
            deleted_backup_ids: Vec::new(),
            skipped_protected_count: 0,
            errors: Vec::new(),
        };
    }

    let tx_protected_id = match tx_dir {
        Some(d) => match read_active_tx_journal(d, instance_id) {
            Ok(opt) => opt.map(|tx| tx.backup_id),
            Err(err) => {
                return RetentionResult {
                    deleted_backup_ids: Vec::new(),
                    skipped_protected_count: 0,
                    errors: vec![format!(
                        "Retention skipped because restore transaction state could not be verified: {err}"
                    )],
                };
            }
        },
        None => None,
    };

    let (backups, _) =
        list_backups_internal(full_backups_dir, staging_dir, instance_id, instance_name);
    let mut kept_valid = 0usize;
    let mut deleted = Vec::new();
    let mut skipped_protected = 0usize;
    let mut errors = Vec::new();

    for b in backups {
        if protected_backup_id == Some(b.backup_id.as_str())
            || tx_protected_id.as_deref() == Some(b.backup_id.as_str())
        {
            skipped_protected += 1;
            kept_valid += 1;
            continue;
        }
        let verified = verify_backup_directory(
            &full_backups_dir.join(&b.backup_id),
            instance_id,
            &b.backup_id,
        )
        .status
            == BackupVerificationStatus::Verified;

        if verified {
            if kept_valid < prefs.retention_keep_count as usize {
                kept_valid += 1;
                continue;
            }
        } else if !prefs.prune_unverified_backups {
            skipped_protected += 1;
            continue;
        }

        let target = full_backups_dir.join(&b.backup_id);
        if validate_directory_chain_no_symlinks(&target).is_err()
            || verify_subtree_has_no_symlinks(&target).is_err()
        {
            errors.push(format!(
                "Refused to prune unsafe path or nested link for '{}'.",
                b.backup_id
            ));
            continue;
        }
        match fs::remove_dir_all(&target) {
            Ok(()) => deleted.push(b.backup_id),
            Err(err) => errors.push(format!("Failed deleting '{}': {err}", b.backup_id)),
        }
    }

    RetentionResult {
        deleted_backup_ids: deleted,
        skipped_protected_count: skipped_protected,
        errors,
    }
}

pub fn delete_backup_in_dir(
    base_data_dir: &Path,
    input: DeleteBackupInput,
    op_mgr: &BackupOperationManager,
) -> AppResult<DeleteBackupResult> {
    if !input.user_confirmed {
        return Err(AppError::InvalidInput(
            "Explicit confirmation is required before deleting a backup.".to_string(),
        ));
    }
    let (valid_id, _name, _server_dir, _backups_parent, full_backups_dir, _staging_dir, tx_dir) =
        resolve_instance_backup_dirs(base_data_dir, &input.instance_id)?;
    let valid_backup_id = validate_backup_id(&input.backup_id)?;
    let _guard = op_mgr.try_acquire(&valid_id, ActiveBackupOpKind::Deleting)?;

    // Never delete a backup referenced by an active/unfinished or unreadable restore transaction.
    match read_active_tx_journal(&tx_dir, &valid_id) {
        Ok(Some(tx)) if tx.backup_id == valid_backup_id => {
            return Err(AppError::InvalidInput(
                "This backup is referenced by an unfinished restore transaction and cannot be deleted yet."
                    .to_string(),
            ));
        }
        Ok(_) => {}
        Err(err) => {
            return Err(AppError::RecoveryRequired(format!(
                "Backup deletion blocked because restore transaction state could not be verified: {err}"
            )));
        }
    }

    let target = full_backups_dir.join(&valid_backup_id);
    if let Err(err) = fs::symlink_metadata(&target) {
        if err.kind() == io::ErrorKind::NotFound {
            return Err(AppError::NotFound(
                "Selected backup could not be found.".to_string(),
            ));
        }
        return Err(map_io_error("inspecting selected backup directory", err));
    }
    validate_directory_chain_no_symlinks(&target)?;
    verify_subtree_has_no_symlinks(&target)?;
    let canon_root = fs::canonicalize(&full_backups_dir)
        .map_err(|e| map_io_error("verifying backup root directory", e))?;
    let canon_target = fs::canonicalize(&target)
        .map_err(|e| map_io_error("verifying backup target directory", e))?;
    if canon_target.parent() != Some(canon_root.as_path()) {
        return Err(AppError::InvalidInput(
            "Refused backup deletion outside this instance's managed backup directory.".to_string(),
        ));
    }

    fs::remove_dir_all(&canon_target).map_err(|e| map_io_error("deleting backup directory", e))?;
    Ok(DeleteBackupResult {
        deleted_backup_id: valid_backup_id.clone(),
        instance_id: valid_id,
        summary: format!("Deleted backup '{valid_backup_id}'."),
    })
}

// --- Create Backup ---

#[allow(dead_code)]
pub fn create_backup_core_in_dir(
    base_data_dir: &Path,
    instance_id: &str,
    label: Option<&str>,
    backup_type: BackupKind,
    consistency_mode: BackupConsistencyMode,
    op_mgr: &BackupOperationManager,
    pm: &ServerProcessManager,
) -> AppResult<(BackupSummary, BackupVerificationResult, RetentionResult)> {
    create_backup_core_with_token(
        base_data_dir,
        instance_id,
        label,
        backup_type,
        consistency_mode,
        op_mgr,
        None,
        pm,
    )
}

#[allow(clippy::too_many_arguments)]
fn create_backup_core_with_token(
    base_data_dir: &Path,
    instance_id: &str,
    label: Option<&str>,
    backup_type: BackupKind,
    consistency_mode: BackupConsistencyMode,
    op_mgr: &BackupOperationManager,
    op_token: Option<u64>,
    pm: &ServerProcessManager,
) -> AppResult<(BackupSummary, BackupVerificationResult, RetentionResult)> {
    let (
        valid_id,
        instance_name,
        server_dir,
        backups_parent,
        full_backups_dir,
        staging_dir,
        tx_dir,
    ) = resolve_instance_backup_dirs(base_data_dir, instance_id)?;

    ensure_safe_dir(&full_backups_dir)?;
    ensure_safe_dir(&staging_dir)?;

    if !server_dir.is_dir() {
        return Err(AppError::InvalidInput(
            "Server directory does not exist yet for this instance.".to_string(),
        ));
    }
    ensure_non_overlapping_paths(&server_dir, &full_backups_dir)?;

    // Re-check process stopped right before snapshotting.
    let current_state = pm
        .get_active_snapshot_details(&valid_id)
        .map(|d| d.status)
        .unwrap_or(InstanceLifecycleState::Stopped);
    if is_server_active_state(current_state) {
        return Err(AppError::InvalidInput(
            "Server is still active. Stop the server cleanly before creating a consistent backup."
                .to_string(),
        ));
    }

    let backup_id = generate_unique_id("bkp", &full_backups_dir)?;
    let stage_root = staging_dir.join(&backup_id);
    let stage_files = stage_root.join(BACKUP_FILES_DIR_NAME);
    let final_dir = full_backups_dir.join(&backup_id);

    if fs::symlink_metadata(&final_dir).is_ok() || fs::symlink_metadata(&stage_root).is_ok() {
        return Err(AppError::Internal(
            "Backup ID collision detected; aborted safely without overwriting existing data."
                .to_string(),
        ));
    }
    ensure_safe_dir(&stage_files)?;

    let clean_label = label
        .map(|l| sanitize_single_line(l, MAX_BACKUP_LABEL_LEN))
        .filter(|l| !l.is_empty())
        .unwrap_or_else(|| match backup_type {
            BackupKind::Scheduled => "Scheduled Backup".to_string(),
            BackupKind::PreRestore => "Pre-Restore Snapshot".to_string(),
            BackupKind::Manual => "Manual Backup".to_string(),
        });

    let mut source_files = Vec::new();
    let mut seen_lower = HashSet::new();
    if let Err(err) = collect_regular_files_recursive(
        &server_dir,
        &server_dir,
        &mut source_files,
        &mut seen_lower,
    ) {
        let _ = fs::remove_dir_all(&stage_root);
        return Err(err);
    }

    let mut manifest_entries = Vec::with_capacity(source_files.len());
    let mut total_bytes: u64 = 0;

    for (rel, src_path) in &source_files {
        let dst_path = stage_files.join(rel);
        match copy_file_streaming_verified(src_path, &dst_path) {
            Ok((sha256, size_bytes)) => {
                total_bytes = total_bytes.checked_add(size_bytes).ok_or_else(|| {
                    let _ = fs::remove_dir_all(&stage_root);
                    AppError::Internal("Backup total size overflowed.".to_string())
                })?;
                manifest_entries.push(BackupFileEntry {
                    relative_path: rel.clone(),
                    size_bytes,
                    sha256,
                });
            }
            Err(err) => {
                let _ = fs::remove_dir_all(&stage_root);
                return Err(err);
            }
        }
    }

    let created_at = current_epoch_ms();
    let manifest = BackupManifest {
        schema_version: BACKUP_MANIFEST_SCHEMA_VERSION,
        backup_id: backup_id.clone(),
        instance_id: valid_id.clone(),
        instance_name: instance_name.clone(),
        label: clean_label,
        backup_type,
        consistency_mode,
        created_at_epoch_ms: created_at,
        completion_status: BackupCompletionStatus::Completed,
        total_file_count: manifest_entries.len(),
        total_size_bytes: total_bytes,
        files: manifest_entries,
    };

    if let Err(err) = validate_manifest(&manifest, &valid_id, &backup_id) {
        let _ = fs::remove_dir_all(&stage_root);
        return Err(err);
    }

    let manifest_bytes = serde_json::to_vec_pretty(&manifest)
        .map_err(|e| AppError::Internal(format!("Failed serializing backup manifest: {e}")))?;
    if let Err(err) =
        write_json_durably_no_s08(&stage_root.join(MANIFEST_FILE_NAME), &manifest_bytes)
    {
        let _ = fs::remove_dir_all(&stage_root);
        return Err(err);
    }

    // S141-007: Re-verify operation ownership token right before finalizing commit.
    if let Some(tok) = op_token {
        if !op_mgr.verify_ownership(&valid_id, tok) {
            let _ = fs::remove_dir_all(&stage_root);
            return Err(AppError::InvalidInput(
                "Backup operation ownership changed before finalizing backup; staged files were discarded safely."
                    .to_string(),
            ));
        }
    }

    // Move staged backup directory into its immutable final backup ID path.
    if let Err(err) = fs::rename(&stage_root, &final_dir) {
        let _ = fs::remove_dir_all(&stage_root);
        return Err(map_io_error("finalizing staged backup directory", err));
    }

    // Mandatory read-back SHA-256 verification before ever reporting Verified!
    let verification = verify_backup_directory(&final_dir, &valid_id, &backup_id);

    let mut prefs = load_preferences_from_dir(&backups_parent, &valid_id);
    prefs.last_attempted_epoch_ms = Some(created_at);
    if verification.status == BackupVerificationStatus::Verified {
        prefs.last_successful_epoch_ms = Some(created_at);
        prefs.last_failure_reason = None;
    } else {
        prefs.last_failure_reason = Some(sanitize_error_message(&verification.summary));
    }
    let _ = save_preferences_to_dir(&backups_parent, &prefs);

    let retention = if verification.status == BackupVerificationStatus::Verified
        && op_token
            .map(|tok| op_mgr.verify_ownership(&valid_id, tok))
            .unwrap_or(true)
    {
        apply_retention_with_tx_dir(
            &full_backups_dir,
            &staging_dir,
            Some(&tx_dir),
            &valid_id,
            &instance_name,
            &prefs,
            Some(&backup_id),
        )
    } else {
        RetentionResult {
            deleted_backup_ids: Vec::new(),
            skipped_protected_count: 0,
            errors: Vec::new(),
        }
    };

    let mut summary = summarize_backup_dir(&final_dir, &valid_id, &instance_name, &backup_id);
    summary.verification_status = verification.status;
    summary.last_verified_epoch_ms = Some(verification.verified_at_epoch_ms);
    summary.status_message = verification.summary.clone();

    Ok((summary, verification, retention))
}

pub fn create_backup_in_dir(
    base_data_dir: &Path,
    input: CreateBackupInput,
    min_java_version: Option<u32>,
    pm: &ServerProcessManager,
    dm: &ServerDownloadManager,
    op_mgr: &BackupOperationManager,
) -> AppResult<CreateBackupResult> {
    let valid_id = validate_instance_id(&input.instance_id)?;
    let guard = op_mgr.try_acquire(&valid_id, ActiveBackupOpKind::Creating)?;
    let op_token = guard.token;

    let initial_state = pm
        .get_active_snapshot_details(&valid_id)
        .map(|d| d.status)
        .unwrap_or(InstanceLifecycleState::Stopped);

    let mut stopped_server = false;
    let mut consistency = BackupConsistencyMode::StoppedServerSnapshot;

    if is_server_active_state(initial_state) {
        if !input.stop_running_server_confirmed {
            return Err(AppError::InvalidInput(
                "Server is currently running. Confirm a graceful stop first so world files are backed up consistently. SHADOW MC HOST never force-kills a server to create a backup."
                    .to_string(),
            ));
        }
        // Graceful stop via existing ServerProcessManager (never force-kill!).
        pm.stop_server_instance(base_data_dir, &valid_id, min_java_version)?;
        let deadline = Instant::now() + CONTROLLED_STOP_WAIT_TIMEOUT;
        loop {
            let st = pm
                .get_active_snapshot_details(&valid_id)
                .map(|d| d.status)
                .unwrap_or(InstanceLifecycleState::Stopped);
            if !is_server_active_state(st) {
                break;
            }
            if Instant::now() >= deadline {
                return Err(AppError::Internal(
                    "Server did not finish stopping cleanly within the timeout; backup was cancelled to avoid inconsistent world files."
                        .to_string(),
                ));
            }
            thread::sleep(Duration::from_millis(250));
        }
        stopped_server = true;
        consistency = BackupConsistencyMode::ControlledStopSnapshot;
    }

    let (backup, verification, retention) = match create_backup_core_with_token(
        base_data_dir,
        &valid_id,
        input.label.as_deref(),
        BackupKind::Manual,
        consistency,
        op_mgr,
        Some(op_token),
        pm,
    ) {
        Ok(res) => res,
        Err(err) => {
            if stopped_server {
                let restart_note = if input.restart_after_backup {
                    " Automatic restart was not performed because backup creation failed; start the server manually after checking the error."
                } else {
                    " The server remains stopped."
                };
                return Err(append_error_note(err, restart_note));
            }
            return Err(err);
        }
    };

    let mut restarted = false;
    let mut restart_error = None;
    if stopped_server && input.restart_after_backup {
        if verification.status != BackupVerificationStatus::Verified {
            restart_error = Some(
                "Automatic restart was skipped because the backup did not pass SHA-256 verification. The server remains stopped."
                    .to_string(),
            );
        } else if !op_mgr.verify_ownership(&valid_id, op_token) {
            restart_error = Some(
                "Automatic restart was skipped because operation ownership changed while the backup finished."
                    .to_string(),
            );
        } else {
            let post_state = pm
                .get_active_snapshot_details(&valid_id)
                .map(|d| d.status)
                .unwrap_or(InstanceLifecycleState::Stopped);
            if is_server_active_state(post_state) {
                restart_error = Some(
                    "Server was already started by another action before automatic restart ran."
                        .to_string(),
                );
            } else {
                match pm.start_server_instance(base_data_dir, &valid_id, min_java_version, dm) {
                    Ok(_) => restarted = true,
                    Err(err) => restart_error = Some(sanitize_error_message(&err.to_string())),
                }
            }
        }
    }

    Ok(CreateBackupResult {
        backup,
        verification,
        stopped_server_for_backup: stopped_server,
        restarted_server_after_backup: restarted,
        restart_error,
        retention,
    })
}

// --- Scheduled Backup ---

pub fn update_backup_preferences_in_dir(
    base_data_dir: &Path,
    input: UpdateBackupPreferencesInput,
) -> AppResult<BackupPreferences> {
    if input.retention_keep_count > MAX_RETENTION_KEEP {
        return Err(AppError::InvalidInput(format!(
            "Retention limit must be between 0 (disabled) and {MAX_RETENTION_KEEP}."
        )));
    }
    if input.schedule_preferred_hour > 23 || input.schedule_preferred_minute > 59 {
        return Err(AppError::InvalidInput(
            "Preferred schedule time must be a valid 24-hour clock value (00:00–23:59)."
                .to_string(),
        ));
    }
    let (valid_id, _name, _server_dir, backups_parent, _full, _stage, _tx) =
        resolve_instance_backup_dirs(base_data_dir, &input.instance_id)?;
    let mut prefs = load_preferences_from_dir(&backups_parent, &valid_id);
    prefs.retention_keep_count = input.retention_keep_count;
    prefs.prune_unverified_backups = input.prune_unverified_backups;
    prefs.schedule_enabled = input.schedule_enabled;
    prefs.schedule_frequency = input.schedule_frequency;
    prefs.schedule_preferred_hour = input.schedule_preferred_hour;
    prefs.schedule_preferred_minute = input.schedule_preferred_minute;
    prefs.next_scheduled_epoch_ms = compute_next_scheduled_epoch_ms(
        current_epoch_ms(),
        prefs.schedule_enabled,
        prefs.schedule_frequency,
        prefs.schedule_preferred_hour,
        prefs.schedule_preferred_minute,
    );
    save_preferences_to_dir(&backups_parent, &prefs)?;
    Ok(prefs)
}

pub fn run_scheduled_backup_in_dir(
    base_data_dir: &Path,
    instance_id: &str,
    pm: &ServerProcessManager,
    op_mgr: &BackupOperationManager,
) -> AppResult<ScheduledBackupOutcome> {
    let (valid_id, _name, _server_dir, backups_parent, _full, _stage, _tx) =
        resolve_instance_backup_dirs(base_data_dir, instance_id)?;
    let mut prefs = load_preferences_from_dir(&backups_parent, &valid_id);
    let now = current_epoch_ms();
    if !prefs.schedule_enabled {
        return Ok(ScheduledBackupOutcome {
            executed: false,
            skipped: true,
            skip_or_failure_reason: Some(
                "Scheduled backups are disabled for this instance.".to_string(),
            ),
            backup: None,
            preferences: prefs,
        });
    }

    // S141-006: Enforce due-time and minimum duplicate-attempt cooldown guard.
    if let Some(next_due) = prefs.next_scheduled_epoch_ms {
        if now < next_due {
            return Ok(ScheduledBackupOutcome {
                executed: false,
                skipped: true,
                skip_or_failure_reason: Some("Scheduled backup is not due yet.".to_string()),
                backup: None,
                preferences: prefs,
            });
        }
    }
    if let Some(last_attempt) = prefs.last_attempted_epoch_ms {
        if now.saturating_sub(last_attempt) < 60_000 {
            return Ok(ScheduledBackupOutcome {
                executed: false,
                skipped: true,
                skip_or_failure_reason: Some(
                    "A scheduled backup was already attempted within the last minute.".to_string(),
                ),
                backup: None,
                preferences: prefs,
            });
        }
    }

    let state = pm
        .get_active_snapshot_details(&valid_id)
        .map(|d| d.status)
        .unwrap_or(InstanceLifecycleState::Stopped);
    if is_server_active_state(state) {
        let reason = "Skipped scheduled backup because the server is currently running (scheduled backups never silently stop a running server)."
            .to_string();
        prefs.last_attempted_epoch_ms = Some(now);
        prefs.last_failure_reason = Some(reason.clone());
        prefs.next_scheduled_epoch_ms = compute_next_scheduled_epoch_ms(
            now,
            true,
            prefs.schedule_frequency,
            prefs.schedule_preferred_hour,
            prefs.schedule_preferred_minute,
        );
        let _ = save_preferences_to_dir(&backups_parent, &prefs);
        return Ok(ScheduledBackupOutcome {
            executed: false,
            skipped: true,
            skip_or_failure_reason: Some(reason),
            backup: None,
            preferences: prefs,
        });
    }

    let guard = match op_mgr.try_acquire(&valid_id, ActiveBackupOpKind::Creating) {
        Ok(g) => g,
        Err(err) => {
            return Ok(ScheduledBackupOutcome {
                executed: false,
                skipped: true,
                skip_or_failure_reason: Some(sanitize_error_message(&err.to_string())),
                backup: None,
                preferences: prefs,
            });
        }
    };
    let op_token = guard.token;

    // Persist attempt timestamp immediately so repeated 60s checks cannot trigger duplicate runs.
    prefs.last_attempted_epoch_ms = Some(now);
    let _ = save_preferences_to_dir(&backups_parent, &prefs);

    let (summary, verification, _retention) = match create_backup_core_with_token(
        base_data_dir,
        &valid_id,
        Some("Scheduled Backup"),
        BackupKind::Scheduled,
        BackupConsistencyMode::StoppedServerSnapshot,
        op_mgr,
        Some(op_token),
        pm,
    ) {
        Ok(res) => res,
        Err(err) => {
            let clean_err = sanitize_error_message(&err.to_string());
            let mut failed_prefs = load_preferences_from_dir(&backups_parent, &valid_id);
            failed_prefs.last_attempted_epoch_ms = Some(now);
            failed_prefs.last_failure_reason = Some(clean_err.clone());
            failed_prefs.next_scheduled_epoch_ms = compute_next_scheduled_epoch_ms(
                current_epoch_ms(),
                failed_prefs.schedule_enabled,
                failed_prefs.schedule_frequency,
                failed_prefs.schedule_preferred_hour,
                failed_prefs.schedule_preferred_minute,
            );
            let _ = save_preferences_to_dir(&backups_parent, &failed_prefs);
            return Ok(ScheduledBackupOutcome {
                executed: false,
                skipped: false,
                skip_or_failure_reason: Some(clean_err),
                backup: None,
                preferences: failed_prefs,
            });
        }
    };

    let mut refreshed = load_preferences_from_dir(&backups_parent, &valid_id);
    refreshed.next_scheduled_epoch_ms = compute_next_scheduled_epoch_ms(
        current_epoch_ms(),
        refreshed.schedule_enabled,
        refreshed.schedule_frequency,
        refreshed.schedule_preferred_hour,
        refreshed.schedule_preferred_minute,
    );
    let _ = save_preferences_to_dir(&backups_parent, &refreshed);

    let ok = verification.status == BackupVerificationStatus::Verified;
    Ok(ScheduledBackupOutcome {
        executed: true,
        skipped: false,
        skip_or_failure_reason: if ok {
            None
        } else {
            Some(sanitize_error_message(&verification.summary))
        },
        backup: Some(summary),
        preferences: refreshed,
    })
}

fn append_error_note(err: AppError, note: &str) -> AppError {
    match err {
        AppError::Internal(m) => AppError::Internal(format!("{m}{note}")),
        AppError::InvalidInput(m) => AppError::InvalidInput(format!("{m}{note}")),
        AppError::Network(m) => AppError::Network(format!("{m}{note}")),
        AppError::ApiResponse(m) => AppError::ApiResponse(format!("{m}{note}")),
        AppError::VersionNotFound(m) => AppError::VersionNotFound(format!("{m}{note}")),
        AppError::PermissionDenied(m) => AppError::PermissionDenied(format!("{m}{note}")),
        AppError::NotFound(m) => AppError::NotFound(format!("{m}{note}")),
        AppError::FileAccess(m) => AppError::FileAccess(format!("{m}{note}")),
        AppError::IntegrityError(m) => AppError::IntegrityError(format!("{m}{note}")),
        AppError::Cancelled(m) => AppError::Cancelled(format!("{m}{note}")),
        AppError::Conflict(m) => AppError::Conflict(format!("{m}{note}")),
        AppError::RecoveryRequired(m) => AppError::RecoveryRequired(format!("{m}{note}")),
        AppError::UnsupportedEnvironment(m) => {
            AppError::UnsupportedEnvironment(format!("{m}{note}"))
        }
        AppError::OutcomeUnknown(m) => AppError::OutcomeUnknown(format!("{m}{note}")),
    }
}

// --- Transactional Restore & Rollback ---

pub fn restore_backup_in_dir(
    base_data_dir: &Path,
    input: RestoreBackupInput,
    pm: &ServerProcessManager,
    op_mgr: &BackupOperationManager,
) -> AppResult<RestoreBackupResult> {
    if !input.user_confirmed {
        return Err(AppError::InvalidInput(
            "Explicit confirmation is required before restoring a backup.".to_string(),
        ));
    }

    let (valid_id, _name, server_dir, _backups_parent, full_backups_dir, _staging_dir, tx_dir) =
        resolve_instance_backup_dirs(base_data_dir, &input.instance_id)?;
    let valid_backup_id = validate_backup_id(&input.backup_id)?;
    let guard = op_mgr.try_acquire(&valid_id, ActiveBackupOpKind::Restoring)?;
    let op_token = guard.token;

    // 1. Refuse restore while any unfinished recovery transaction needs manual intervention.
    let pre_recovery = recover_unfinished_restore_transactions(&server_dir, &tx_dir, &valid_id);
    if pre_recovery.needs_manual_recovery {
        return Err(AppError::RecoveryRequired(format!(
            "An unfinished restore transaction requires manual recovery before restoring again: {}",
            pre_recovery.summary
        )));
    }

    // 2. Refuse restore while server is active.
    let active_state = pm
        .get_active_snapshot_details(&valid_id)
        .map(|d| d.status)
        .unwrap_or(InstanceLifecycleState::Stopped);
    if is_server_active_state(active_state) {
        return Err(AppError::InvalidInput(
            "Cannot restore a backup while the server is running. Stop the server first."
                .to_string(),
        ));
    }

    let backup_dir = full_backups_dir.join(&valid_backup_id);
    if let Some(expected_digest) = input.expected_manifest_digest.as_deref() {
        let trimmed_expected = expected_digest.trim();
        if !is_valid_sha256_hex(trimmed_expected) {
            return Err(AppError::InvalidInput(
                "Expected manifest digest format is invalid (must be 64 hex characters)."
                    .to_string(),
            ));
        }
        let actual_digest = digest_manifest_bytes(&backup_dir).unwrap_or_default();
        if !actual_digest.eq_ignore_ascii_case(trimmed_expected) {
            return Err(AppError::InvalidInput(
                "Selected backup manifest changed since it was previewed. Re-open and re-verify the backup before restoring."
                    .to_string(),
            ));
        }
    }

    // 3. Independently verify EVERY file in the backup against its manifest before staging!
    let pre_verify = verify_backup_directory(&backup_dir, &valid_id, &valid_backup_id);
    if pre_verify.status != BackupVerificationStatus::Verified {
        return Err(AppError::IntegrityError(format!(
            "Restore blocked because backup is not verified ({:?}): {}",
            pre_verify.status, pre_verify.summary
        )));
    }
    let manifest = read_manifest_from_dir(&backup_dir)?;
    validate_manifest(&manifest, &valid_id, &valid_backup_id)?;

    ensure_safe_dir(&tx_dir)?;
    let tx_id = generate_unique_id("tx", &tx_dir)?;
    let tx_root = tx_dir.join(&tx_id);
    let tx_stage_server = tx_root.join("staged-server");
    let tx_original_server = tx_root.join("original-server");
    let tx_failed_commit = tx_root.join("failed-commit");

    let mut journal = RestoreTransactionJournal {
        schema_version: RESTORE_TX_SCHEMA_VERSION,
        tx_id: tx_id.clone(),
        instance_id: valid_id.clone(),
        backup_id: valid_backup_id.clone(),
        phase: RestoreTransactionPhase::Preparing,
        started_at_epoch_ms: current_epoch_ms(),
        updated_at_epoch_ms: current_epoch_ms(),
        staging_dir: tx_stage_server.to_string_lossy().to_string(),
        preserved_original_dir: None,
        failed_commit_dir: None,
        last_error: None,
    };
    save_active_tx_journal(&tx_dir, &journal)?;

    // 4. Populate staging directory cleanly from verified backup files.
    journal.phase = RestoreTransactionPhase::Staging;
    journal.updated_at_epoch_ms = current_epoch_ms();
    save_active_tx_journal(&tx_dir, &journal)?;

    if let Err(err) = ensure_safe_dir(&tx_stage_server) {
        let _ = fs::remove_dir_all(&tx_root);
        clear_active_tx_journal(&tx_dir);
        return Err(err);
    }

    let backup_files_root = backup_dir.join(BACKUP_FILES_DIR_NAME);
    for entry in &manifest.files {
        let rel = validate_relative_backup_path(&entry.relative_path)?;
        let src = backup_files_root.join(&rel);
        let dst = tx_stage_server.join(&rel);
        match copy_file_streaming_verified(&src, &dst) {
            Ok((hash, size)) => {
                if size != entry.size_bytes || !hash.eq_ignore_ascii_case(&entry.sha256) {
                    let _ = fs::remove_dir_all(&tx_root);
                    clear_active_tx_journal(&tx_dir);
                    return Err(AppError::IntegrityError(format!(
                        "Staged file '{rel}' did not match manifest during staging; original server was untouched."
                    )));
                }
            }
            Err(err) => {
                let _ = fs::remove_dir_all(&tx_root);
                clear_active_tx_journal(&tx_dir);
                return Err(err);
            }
        }
    }

    // 5. S141-003: Re-read and verify complete staged tree (hashes, sizes, zero extras, zero symlinks) BEFORE touching server_dir.
    if let Err(err) = verify_tree_matches_manifest(&tx_stage_server, &manifest) {
        let _ = fs::remove_dir_all(&tx_root);
        clear_active_tx_journal(&tx_dir);
        return Err(AppError::IntegrityError(format!(
            "Staged backup verification failed before commit ({err}); original server was untouched."
        )));
    }

    journal.phase = RestoreTransactionPhase::StagedVerified;
    journal.updated_at_epoch_ms = current_epoch_ms();
    save_active_tx_journal(&tx_dir, &journal)?;

    // 6. Recheck lifecycle AND operation ownership right before destructive commit!
    let recheck_state = pm
        .get_active_snapshot_details(&valid_id)
        .map(|d| d.status)
        .unwrap_or(InstanceLifecycleState::Stopped);
    if is_server_active_state(recheck_state) || !op_mgr.verify_ownership(&valid_id, op_token) {
        let _ = fs::remove_dir_all(&tx_root);
        clear_active_tx_journal(&tx_dir);
        return Err(AppError::InvalidInput(
            "Server started or operation ownership changed before restore commit; original server was untouched."
                .to_string(),
        ));
    }

    // 7. Preserve existing server directory in tx_original_server (NEVER delete before commit verification!).
    let had_original = server_dir.exists();
    if had_original {
        journal.phase = RestoreTransactionPhase::PreservingOriginal;
        journal.preserved_original_dir = Some(tx_original_server.to_string_lossy().to_string());
        journal.updated_at_epoch_ms = current_epoch_ms();
        save_active_tx_journal(&tx_dir, &journal)?;

        if let Err(err) = fs::rename(&server_dir, &tx_original_server) {
            let _ = fs::remove_dir_all(&tx_stage_server);
            clear_active_tx_journal(&tx_dir);
            return Err(map_io_error(
                "moving existing server directory to recoverable backup location",
                err,
            ));
        }

        journal.phase = RestoreTransactionPhase::OriginalPreserved;
        journal.updated_at_epoch_ms = current_epoch_ms();
        save_active_tx_journal(&tx_dir, &journal)?;
    }

    // 8. Commit staged directory into active server_dir.
    journal.phase = RestoreTransactionPhase::Committing;
    journal.updated_at_epoch_ms = current_epoch_ms();
    save_active_tx_journal(&tx_dir, &journal)?;

    if let Err(commit_err) = fs::rename(&tx_stage_server, &server_dir) {
        // Attempt rollback immediately.
        journal.phase = RestoreTransactionPhase::RollingBack;
        journal.last_error = Some(commit_err.to_string());
        journal.updated_at_epoch_ms = current_epoch_ms();
        let _ = save_active_tx_journal(&tx_dir, &journal);

        if had_original && fs::rename(&tx_original_server, &server_dir).is_ok() {
            journal.phase = RestoreTransactionPhase::RolledBack;
            let _ = save_active_tx_journal(&tx_dir, &journal);
            let _ = fs::remove_dir_all(&tx_root);
            clear_active_tx_journal(&tx_dir);
            return Ok(RestoreBackupResult {
                tx_id,
                instance_id: valid_id,
                backup_id: valid_backup_id,
                phase: RestoreTransactionPhase::RolledBack,
                restored_file_count: 0,
                restored_size_bytes: 0,
                verified: false,
                rolled_back: true,
                remaining_recovery_paths: Vec::new(),
                summary: sanitize_error_message(&format!(
                    "Restore commit failed ({commit_err}); original server files were rolled back safely."
                )),
            });
        }

        journal.phase = RestoreTransactionPhase::NeedsManualRecovery;
        let _ = save_active_tx_journal(&tx_dir, &journal);
        let mut remaining = Vec::new();
        if had_original && tx_original_server.exists() {
            remaining.push(tx_original_server.to_string_lossy().to_string());
        }
        if tx_stage_server.exists() {
            remaining.push(tx_stage_server.to_string_lossy().to_string());
        }
        return Ok(RestoreBackupResult {
            tx_id,
            instance_id: valid_id,
            backup_id: valid_backup_id,
            phase: RestoreTransactionPhase::NeedsManualRecovery,
            restored_file_count: 0,
            restored_size_bytes: 0,
            verified: false,
            rolled_back: false,
            remaining_recovery_paths: remaining,
            summary: sanitize_error_message(&format!(
                "Restore commit AND automatic rollback failed ({commit_err}). Preserved recovery folders were kept intact."
            )),
        });
    }

    // 9. S141-003: Verify FINAL destination tree (hashes, sizes, zero extras, zero symlinks) before cleaning recovery material!
    journal.phase = RestoreTransactionPhase::VerifyingCommit;
    journal.updated_at_epoch_ms = current_epoch_ms();
    save_active_tx_journal(&tx_dir, &journal)?;

    let (verify_ok, verify_err_msg) = match verify_tree_matches_manifest(&server_dir, &manifest) {
        Ok(()) => (true, String::new()),
        Err(err) => (false, format!("Post-restore verification failed: {err}")),
    };

    if !verify_ok {
        journal.phase = RestoreTransactionPhase::RollingBack;
        journal.failed_commit_dir = Some(tx_failed_commit.to_string_lossy().to_string());
        journal.last_error = Some(verify_err_msg.clone());
        let _ = save_active_tx_journal(&tx_dir, &journal);

        let moved_bad = fs::rename(&server_dir, &tx_failed_commit).is_ok();
        if moved_bad && had_original && fs::rename(&tx_original_server, &server_dir).is_ok() {
            journal.phase = RestoreTransactionPhase::RolledBack;
            let _ = save_active_tx_journal(&tx_dir, &journal);
            clear_active_tx_journal(&tx_dir);
            return Ok(RestoreBackupResult {
                tx_id,
                instance_id: valid_id,
                backup_id: valid_backup_id,
                phase: RestoreTransactionPhase::RolledBack,
                restored_file_count: 0,
                restored_size_bytes: 0,
                verified: false,
                rolled_back: true,
                remaining_recovery_paths: vec![tx_failed_commit.to_string_lossy().to_string()],
                summary: sanitize_error_message(&format!(
                    "{verify_err_msg} Original server data was rolled back safely."
                )),
            });
        }

        journal.phase = RestoreTransactionPhase::NeedsManualRecovery;
        let _ = save_active_tx_journal(&tx_dir, &journal);
        let mut remaining = Vec::new();
        if tx_original_server.exists() {
            remaining.push(tx_original_server.to_string_lossy().to_string());
        }
        if tx_failed_commit.exists() {
            remaining.push(tx_failed_commit.to_string_lossy().to_string());
        }
        return Ok(RestoreBackupResult {
            tx_id,
            instance_id: valid_id,
            backup_id: valid_backup_id,
            phase: RestoreTransactionPhase::NeedsManualRecovery,
            restored_file_count: 0,
            restored_size_bytes: 0,
            verified: false,
            rolled_back: false,
            remaining_recovery_paths: remaining,
            summary: sanitize_error_message(&format!(
                "{verify_err_msg} Automatic rollback could not complete; recovery folders were preserved."
            )),
        });
    }

    // 10. Mark completed and clean temporary recovery data ONLY after full post-restore verification.
    journal.phase = RestoreTransactionPhase::Completed;
    journal.updated_at_epoch_ms = current_epoch_ms();
    let _ = save_active_tx_journal(&tx_dir, &journal);
    let _ = fs::remove_dir_all(&tx_root);
    clear_active_tx_journal(&tx_dir);

    Ok(RestoreBackupResult {
        tx_id,
        instance_id: valid_id,
        backup_id: valid_backup_id.clone(),
        phase: RestoreTransactionPhase::Completed,
        restored_file_count: manifest.total_file_count,
        restored_size_bytes: manifest.total_size_bytes,
        verified: true,
        rolled_back: false,
        remaining_recovery_paths: Vec::new(),
        summary: format!(
            "Restored and verified all {} file(s) ({} bytes) from backup '{}'.",
            manifest.total_file_count, manifest.total_size_bytes, valid_backup_id
        ),
    })
}

pub fn get_recovery_status_in_dir(
    base_data_dir: &Path,
    instance_id: &str,
) -> AppResult<RecoveryStatusReport> {
    let (valid_id, _name, server_dir, _backups_parent, _full, _stage, tx_dir) =
        resolve_instance_backup_dirs(base_data_dir, instance_id)?;
    Ok(recover_unfinished_restore_transactions(
        &server_dir,
        &tx_dir,
        &valid_id,
    ))
}

// --- Unit Tests ---

#[cfg(test)]
mod tests {
    use super::*;
    use crate::server_instances::{
        create_server_instance_in_dir, CreateServerInstanceInput, ServerSoftwareKind,
    };

    fn make_temp_root(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "shadow_s14_{tag}_{}_{}",
            std::process::id(),
            current_epoch_ms()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp root");
        dir
    }

    fn make_instance(root: &Path) -> String {
        let res = create_server_instance_in_dir(
            root,
            CreateServerInstanceInput {
                name: "Backup Test Server".to_string(),
                minecraft_version: "1.21.4".to_string(),
                server_software: ServerSoftwareKind::Papermc,
                paper_build_id: Some(1),
                selected_java_id: None,
                selected_java_path: None,
                selected_java_major: None,
                memory_min_mb: 1024,
                memory_max_mb: 2048,
            },
        )
        .expect("create instance");
        let server_dir = PathBuf::from(&res.instance.server_directory);
        fs::create_dir_all(server_dir.join("world/region")).expect("world");
        fs::write(server_dir.join("world/level.dat"), b"LEVEL_DATA_V1").expect("level.dat");
        fs::write(server_dir.join("world/region/r.0.0.mca"), b"CHUNK_BYTES_V1").expect("mca");
        fs::write(
            server_dir.join("server.properties"),
            b"motd=Hello\nserver-port=25565\n",
        )
        .expect("props");
        fs::write(server_dir.join("whitelist.json"), b"[]").expect("wl");
        fs::write(server_dir.join("ops.json"), b"[]").expect("ops");
        res.instance.instance_id
    }

    #[test]
    fn relative_path_validation_blocks_traversal_absolute_unc_drive_reserved_and_control() {
        assert!(validate_relative_backup_path("world/region/r.0.0.mca").is_ok());
        assert!(validate_relative_backup_path("server.properties").is_ok());

        for bad in [
            "",
            "../secret",
            "world/../../evil",
            "/etc/passwd",
            "\\windows\\system32",
            "C:/windows/win.ini",
            "world\\level.dat",
            "world/./level.dat",
            "world//level.dat",
            "world/CON.txt",
            "world/nul",
            "world/bad.",
            "world/bad ",
            "world/a:stream",
            "world/bad\0name",
        ] {
            assert!(
                validate_relative_backup_path(bad).is_err(),
                "expected rejection for '{bad}'"
            );
        }
    }

    #[test]
    fn backup_creation_verification_tamper_detection_and_restore_roundtrip() {
        let root = make_temp_root("roundtrip");
        let id = make_instance(&root);
        let pm = ServerProcessManager::default();
        let op_mgr = BackupOperationManager::default();

        let (summary, verify, _ret) = create_backup_core_in_dir(
            &root,
            &id,
            Some("First Clean Snapshot"),
            BackupKind::Manual,
            BackupConsistencyMode::StoppedServerSnapshot,
            &op_mgr,
            &pm,
        )
        .expect("create backup");
        assert_eq!(verify.status, BackupVerificationStatus::Verified);
        assert_eq!(summary.total_file_count, 5);

        // Tamper world file inside active server, then restore and confirm exact restoration!
        let (_, _, server_dir, _, full_dir, _, _) =
            resolve_instance_backup_dirs(&root, &id).expect("dirs");
        fs::write(server_dir.join("world/level.dat"), b"CORRUPTED_WORLD").expect("corrupt active");
        fs::write(server_dir.join("extra_after_backup.txt"), b"EXTRA").expect("extra");

        let restore = restore_backup_in_dir(
            &root,
            RestoreBackupInput {
                instance_id: id.clone(),
                backup_id: summary.backup_id.clone(),
                user_confirmed: true,
                expected_manifest_digest: None,
            },
            &pm,
            &op_mgr,
        )
        .expect("restore");
        assert_eq!(restore.phase, RestoreTransactionPhase::Completed);
        assert!(restore.verified);
        assert_eq!(
            fs::read(server_dir.join("world/level.dat")).expect("read level"),
            b"LEVEL_DATA_V1"
        );
        assert!(!server_dir.join("extra_after_backup.txt").exists());

        // Tamper backup file -> verification must fail and block restore!
        let bkp_file = full_dir
            .join(&summary.backup_id)
            .join("files/world/level.dat");
        fs::write(&bkp_file, b"MODIFIED").expect("modify");
        let bad_verify =
            verify_backup_directory(&full_dir.join(&summary.backup_id), &id, &summary.backup_id);
        assert_eq!(
            bad_verify.status,
            BackupVerificationStatus::VerificationFailed
        );
        assert!(bad_verify
            .mismatched_files
            .contains(&"world/level.dat".to_string()));

        // Restore must reject tampered backup!
        assert!(restore_backup_in_dir(
            &root,
            RestoreBackupInput {
                instance_id: id.clone(),
                backup_id: summary.backup_id.clone(),
                user_confirmed: true,
                expected_manifest_digest: None,
            },
            &pm,
            &op_mgr,
        )
        .is_err());

        // Unexpected file inside backup -> verification fails!
        fs::write(&bkp_file, b"LEVEL_DATA_V1").expect("fix");
        fs::write(
            full_dir.join(&summary.backup_id).join("files/sneaky.txt"),
            b"X",
        )
        .expect("sneaky");
        let unexp =
            verify_backup_directory(&full_dir.join(&summary.backup_id), &id, &summary.backup_id);
        assert_eq!(unexp.status, BackupVerificationStatus::VerificationFailed);
        assert!(unexp.unexpected_files.contains(&"sneaky.txt".to_string()));

        // Missing file inside backup -> verification fails!
        fs::remove_file(full_dir.join(&summary.backup_id).join("files/sneaky.txt")).expect("rm");
        fs::remove_file(&bkp_file).expect("rm level");
        let miss =
            verify_backup_directory(&full_dir.join(&summary.backup_id), &id, &summary.backup_id);
        assert_eq!(miss.status, BackupVerificationStatus::VerificationFailed);
        assert!(miss.missing_files.contains(&"world/level.dat".to_string()));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn concurrency_guard_blocks_duplicate_op_same_instance_but_allows_other_instance() {
        let mgr = BackupOperationManager::default();
        let _g1 = mgr
            .try_acquire("inst_a", ActiveBackupOpKind::Creating)
            .expect("acquire a");
        assert!(mgr
            .try_acquire("inst_a", ActiveBackupOpKind::Deleting)
            .is_err());
        let _g2 = mgr
            .try_acquire("inst_b", ActiveBackupOpKind::Restoring)
            .expect("acquire b");
        drop(_g1);
        assert!(mgr
            .try_acquire("inst_a", ActiveBackupOpKind::Verifying)
            .is_ok());
    }

    #[test]
    fn s151_atomic_mutation_lease_blocks_cross_module_overlap_and_preserves_wire_kind() {
        use std::sync::Barrier;

        let mgr = BackupOperationManager::default();

        // 1. Instance mutation blocks backup/restore/verify/delete AND hides internal lease from active_kind.
        let mut_guard = mgr
            .try_acquire_instance_mutation("inst_a", "editing instance settings")
            .expect("acquire mutation");
        assert_eq!(mgr.active_kind("inst_a"), None);
        assert!(matches!(
            mgr.try_acquire("inst_a", ActiveBackupOpKind::Creating),
            Err(AppError::Conflict(_))
        ));
        assert!(matches!(
            mgr.try_acquire("inst_a", ActiveBackupOpKind::Restoring),
            Err(AppError::Conflict(_))
        ));
        assert!(matches!(
            mgr.try_acquire_instance_mutation("inst_a", "deleting the instance"),
            Err(AppError::Conflict(_))
        ));

        // 2. Independent instance proceeds concurrently.
        let other_guard = mgr
            .try_acquire("inst_b", ActiveBackupOpKind::Restoring)
            .expect("other instance allowed");
        assert_eq!(
            mgr.active_kind("inst_b"),
            Some(ActiveBackupOpKind::Restoring)
        );
        assert!(matches!(
            mgr.try_acquire_instance_mutation("inst_b", "starting the server"),
            Err(AppError::Conflict(_))
        ));

        // 3. Dropping guard immediately releases lock.
        drop(mut_guard);
        let bkp_guard = mgr
            .try_acquire("inst_a", ActiveBackupOpKind::Creating)
            .expect("backup allowed after drop");
        assert_eq!(
            mgr.active_kind("inst_a"),
            Some(ActiveBackupOpKind::Creating)
        );
        drop(bkp_guard);
        drop(other_guard);

        // 4. Deterministic two-thread barrier race: both return their guard in the tuple
        // so neither releases before both contenders finish, guaranteeing ok1 != ok2.
        let barrier = Arc::new(Barrier::new(2));
        let mgr_t1 = mgr.clone();
        let b_t1 = barrier.clone();
        let t1 = thread::spawn(move || {
            b_t1.wait();
            let res = mgr_t1.try_acquire("inst_race", ActiveBackupOpKind::Restoring);
            (res.is_ok(), res)
        });
        let mgr_t2 = mgr.clone();
        let b_t2 = barrier.clone();
        let t2 = thread::spawn(move || {
            b_t2.wait();
            let res =
                mgr_t2.try_acquire_instance_mutation("inst_race", "editing server.properties");
            (res.is_ok(), res)
        });
        let (ok1, _g1) = t1.join().expect("t1");
        let (ok2, _g2) = t2.join().expect("t2");
        assert_ne!(
            ok1, ok2,
            "exactly one contender must acquire the exclusive lease (ok1={ok1}, ok2={ok2})"
        );
        drop(_g1);
        drop(_g2);
        assert!(mgr
            .try_acquire("inst_race", ActiveBackupOpKind::Verifying)
            .is_ok());
    }

    #[test]
    fn crash_recovery_rolls_back_missing_server_dir_and_cleans_pre_commit_staging() {
        let root = make_temp_root("recovery");
        let id = make_instance(&root);
        let (_, _, server_dir, _, _, _, tx_dir) =
            resolve_instance_backup_dirs(&root, &id).expect("dirs");
        ensure_safe_dir(&tx_dir).expect("tx dir");

        // Case 1: Interrupted in Staging -> original server untouched, staging removed.
        let stage = tx_dir.join("tx_100/staged-server");
        ensure_safe_dir(&stage).expect("stage");
        fs::write(stage.join("temp.dat"), b"TMP").expect("tmp");
        save_active_tx_journal(
            &tx_dir,
            &RestoreTransactionJournal {
                schema_version: RESTORE_TX_SCHEMA_VERSION,
                tx_id: "tx_100".to_string(),
                instance_id: id.clone(),
                backup_id: "bkp_1".to_string(),
                phase: RestoreTransactionPhase::Staging,
                started_at_epoch_ms: 1,
                updated_at_epoch_ms: 1,
                staging_dir: stage.to_string_lossy().to_string(),
                preserved_original_dir: None,
                failed_commit_dir: None,
                last_error: None,
            },
        )
        .expect("save journal");
        let r1 = recover_unfinished_restore_transactions(&server_dir, &tx_dir, &id);
        assert!(!r1.needs_manual_recovery);
        assert!(!stage.exists());
        assert!(server_dir.exists());

        // Case 2: Interrupted in Committing with preserved original and missing server_dir -> auto rollback!
        let orig = tx_dir.join("tx_200/original-server");
        ensure_safe_dir(orig.parent().expect("parent")).expect("orig parent");
        fs::rename(&server_dir, &orig).expect("move orig");
        save_active_tx_journal(
            &tx_dir,
            &RestoreTransactionJournal {
                schema_version: RESTORE_TX_SCHEMA_VERSION,
                tx_id: "tx_200".to_string(),
                instance_id: id.clone(),
                backup_id: "bkp_2".to_string(),
                phase: RestoreTransactionPhase::Committing,
                started_at_epoch_ms: 2,
                updated_at_epoch_ms: 2,
                staging_dir: tx_dir
                    .join("tx_200/staged-server")
                    .to_string_lossy()
                    .to_string(),
                preserved_original_dir: Some(orig.to_string_lossy().to_string()),
                failed_commit_dir: None,
                last_error: None,
            },
        )
        .expect("save journal 2");
        let r2 = recover_unfinished_restore_transactions(&server_dir, &tx_dir, &id);
        assert!(!r2.needs_manual_recovery);
        assert!(server_dir.exists());
        assert_eq!(
            fs::read(server_dir.join("world/level.dat")).expect("restored"),
            b"LEVEL_DATA_V1"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn cross_instance_ownership_and_retention_preserve_newest_verified_and_unverified() {
        let root = make_temp_root("retention");
        let id = make_instance(&root);
        let pm = ServerProcessManager::default();
        let op_mgr = BackupOperationManager::default();
        let (_, _, _, backups_parent, full_dir, staging_dir, _) =
            resolve_instance_backup_dirs(&root, &id).expect("dirs");

        let (b1, _, _) = create_backup_core_in_dir(
            &root,
            &id,
            Some("One"),
            BackupKind::Manual,
            BackupConsistencyMode::StoppedServerSnapshot,
            &op_mgr,
            &pm,
        )
        .expect("b1");
        std::thread::sleep(Duration::from_millis(5));
        let (b2, _, _) = create_backup_core_in_dir(
            &root,
            &id,
            Some("Two"),
            BackupKind::Manual,
            BackupConsistencyMode::StoppedServerSnapshot,
            &op_mgr,
            &pm,
        )
        .expect("b2");

        // Cross-instance verification must fail!
        let cross =
            verify_backup_directory(&full_dir.join(&b1.backup_id), "inst_wrong", &b1.backup_id);
        assert_eq!(cross.status, BackupVerificationStatus::VerificationFailed);

        // Apply retention keep=1 -> deletes b1, keeps newest b2.
        let mut prefs = BackupPreferences::defaults_for(&id);
        prefs.retention_keep_count = 1;
        prefs.prune_unverified_backups = false;
        save_preferences_to_dir(&backups_parent, &prefs).expect("save prefs");
        let ret = apply_retention_in_dir(
            &full_dir,
            &staging_dir,
            &id,
            "Backup Test Server",
            &prefs,
            None,
        );
        assert_eq!(ret.deleted_backup_ids, vec![b1.backup_id]);
        assert!(full_dir.join(&b2.backup_id).exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn symlink_inside_server_directory_is_rejected_during_backup() {
        let root = make_temp_root("symlink");
        let id = make_instance(&root);
        let (_, _, server_dir, _, _, _, _) =
            resolve_instance_backup_dirs(&root, &id).expect("dirs");
        let outside = root.join("outside.txt");
        fs::write(&outside, b"SECRET").expect("outside");
        std::os::unix::fs::symlink(&outside, server_dir.join("evil_link.txt")).expect("symlink");

        let pm = ServerProcessManager::default();
        let op_mgr = BackupOperationManager::default();
        assert!(create_backup_core_in_dir(
            &root,
            &id,
            Some("Should Fail"),
            BackupKind::Manual,
            BackupConsistencyMode::StoppedServerSnapshot,
            &op_mgr,
            &pm,
        )
        .is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn s141_validate_backup_id_rejects_empty_suffix_and_restore_rejects_malformed_digest() {
        assert!(validate_backup_id("bkp_").is_err());
        assert!(validate_backup_id("bkp_1").is_ok());

        let root = make_temp_root("s141_digest");
        let id = make_instance(&root);
        let pm = ServerProcessManager::default();
        let op_mgr = BackupOperationManager::default();
        let (summary, _, _) = create_backup_core_in_dir(
            &root,
            &id,
            Some("Digest Check"),
            BackupKind::Manual,
            BackupConsistencyMode::StoppedServerSnapshot,
            &op_mgr,
            &pm,
        )
        .expect("create backup");

        let bad_hex = restore_backup_in_dir(
            &root,
            RestoreBackupInput {
                instance_id: id.clone(),
                backup_id: summary.backup_id.clone(),
                user_confirmed: true,
                expected_manifest_digest: Some("not-a-sha256".to_string()),
            },
            &pm,
            &op_mgr,
        );
        assert!(bad_hex.is_err());

        let wrong_digest = restore_backup_in_dir(
            &root,
            RestoreBackupInput {
                instance_id: id.clone(),
                backup_id: summary.backup_id.clone(),
                user_confirmed: true,
                expected_manifest_digest: Some("0".repeat(64)),
            },
            &pm,
            &op_mgr,
        );
        assert!(wrong_digest.is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn s141_recovery_refuses_tampered_journal_escaping_tx_dir_and_is_idempotent() {
        let root = make_temp_root("s141_tx_escape");
        let id = make_instance(&root);
        let (_, _, server_dir, _, _, _, tx_dir) =
            resolve_instance_backup_dirs(&root, &id).expect("dirs");
        ensure_safe_dir(&tx_dir).expect("tx dir");

        let outside_victim = root.join("victim_dir");
        fs::create_dir_all(&outside_victim).expect("victim");
        fs::write(outside_victim.join("keep.txt"), b"SAFE").expect("keep");

        save_active_tx_journal(
            &tx_dir,
            &RestoreTransactionJournal {
                schema_version: RESTORE_TX_SCHEMA_VERSION,
                tx_id: "tx_999".to_string(),
                instance_id: id.clone(),
                backup_id: "bkp_1234".to_string(),
                phase: RestoreTransactionPhase::Staging,
                started_at_epoch_ms: 1,
                updated_at_epoch_ms: 1,
                staging_dir: outside_victim.to_string_lossy().to_string(),
                preserved_original_dir: None,
                failed_commit_dir: None,
                last_error: None,
            },
        )
        .expect("save tampered journal");

        let r1 = recover_unfinished_restore_transactions(&server_dir, &tx_dir, &id);
        assert!(r1.needs_manual_recovery);
        assert!(outside_victim.join("keep.txt").exists());

        // Repeated recovery stays safe and never deletes victim directory.
        let r2 = recover_unfinished_restore_transactions(&server_dir, &tx_dir, &id);
        assert!(r2.needs_manual_recovery);
        assert!(outside_victim.join("keep.txt").exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn s141_recovery_preserves_ambiguous_server_plus_original_and_detects_missing_server_pre_commit(
    ) {
        let root = make_temp_root("s141_ambig");
        let id = make_instance(&root);
        let (_, _, server_dir, _, _, _, tx_dir) =
            resolve_instance_backup_dirs(&root, &id).expect("dirs");
        ensure_safe_dir(&tx_dir).expect("tx dir");

        // Both server_dir AND preserved original exist in VerifyingCommit -> manual recovery, zero deletion.
        let tx_root = tx_dir.join("tx_500");
        let orig = tx_root.join("original-server");
        ensure_safe_dir(&orig).expect("orig");
        fs::write(orig.join("old.txt"), b"OLD").expect("old");

        save_active_tx_journal(
            &tx_dir,
            &RestoreTransactionJournal {
                schema_version: RESTORE_TX_SCHEMA_VERSION,
                tx_id: "tx_500".to_string(),
                instance_id: id.clone(),
                backup_id: "bkp_500".to_string(),
                phase: RestoreTransactionPhase::VerifyingCommit,
                started_at_epoch_ms: 1,
                updated_at_epoch_ms: 1,
                staging_dir: tx_root.join("staged-server").to_string_lossy().to_string(),
                preserved_original_dir: Some(orig.to_string_lossy().to_string()),
                failed_commit_dir: None,
                last_error: None,
            },
        )
        .expect("journal");

        let r = recover_unfinished_restore_transactions(&server_dir, &tx_dir, &id);
        assert!(r.needs_manual_recovery);
        assert!(orig.join("old.txt").exists());
        assert!(server_dir.join("world/level.dat").exists());

        // Pre-commit phase with missing server_dir must escalate to manual recovery rather than claim untouched.
        let missing_server_dir = root.join("missing_server_dir");
        let tx_root2 = tx_dir.join("tx_501");
        save_active_tx_journal(
            &tx_dir,
            &RestoreTransactionJournal {
                schema_version: RESTORE_TX_SCHEMA_VERSION,
                tx_id: "tx_501".to_string(),
                instance_id: id.clone(),
                backup_id: "bkp_501".to_string(),
                phase: RestoreTransactionPhase::Staging,
                started_at_epoch_ms: 1,
                updated_at_epoch_ms: 1,
                staging_dir: tx_root2.join("staged-server").to_string_lossy().to_string(),
                preserved_original_dir: None,
                failed_commit_dir: None,
                last_error: None,
            },
        )
        .expect("journal 2");
        let r_missing = recover_unfinished_restore_transactions(&missing_server_dir, &tx_dir, &id);
        assert!(r_missing.needs_manual_recovery);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn s141_retention_protects_backup_referenced_by_active_transaction() {
        let root = make_temp_root("s141_ret_tx");
        let id = make_instance(&root);
        let pm = ServerProcessManager::default();
        let op_mgr = BackupOperationManager::default();
        let (_, _, _, backups_parent, full_dir, staging_dir, tx_dir) =
            resolve_instance_backup_dirs(&root, &id).expect("dirs");
        ensure_safe_dir(&tx_dir).expect("tx dir");

        let (b1, _, _) = create_backup_core_in_dir(
            &root,
            &id,
            Some("Older"),
            BackupKind::Manual,
            BackupConsistencyMode::StoppedServerSnapshot,
            &op_mgr,
            &pm,
        )
        .expect("b1");
        std::thread::sleep(Duration::from_millis(5));
        let (b2, _, _) = create_backup_core_in_dir(
            &root,
            &id,
            Some("Newer"),
            BackupKind::Manual,
            BackupConsistencyMode::StoppedServerSnapshot,
            &op_mgr,
            &pm,
        )
        .expect("b2");

        let tx_root = tx_dir.join("tx_700");
        save_active_tx_journal(
            &tx_dir,
            &RestoreTransactionJournal {
                schema_version: RESTORE_TX_SCHEMA_VERSION,
                tx_id: "tx_700".to_string(),
                instance_id: id.clone(),
                backup_id: b1.backup_id.clone(),
                phase: RestoreTransactionPhase::Staging,
                started_at_epoch_ms: 1,
                updated_at_epoch_ms: 1,
                staging_dir: tx_root.join("staged-server").to_string_lossy().to_string(),
                preserved_original_dir: None,
                failed_commit_dir: None,
                last_error: None,
            },
        )
        .expect("journal");

        let mut prefs = BackupPreferences::defaults_for(&id);
        prefs.retention_keep_count = 1;
        save_preferences_to_dir(&backups_parent, &prefs).expect("save prefs");
        let ret = apply_retention_with_tx_dir(
            &full_dir,
            &staging_dir,
            Some(&tx_dir),
            &id,
            "Backup Test Server",
            &prefs,
            None,
        );
        assert!(full_dir.join(&b1.backup_id).exists());
        assert!(full_dir.join(&b2.backup_id).exists());
        assert!(ret.skipped_protected_count >= 1);
        assert!(!ret.deleted_backup_ids.contains(&b1.backup_id));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn s141_scheduler_skips_when_not_due_and_prevents_duplicate_attempts() {
        let root = make_temp_root("s141_sched");
        let id = make_instance(&root);
        let pm = ServerProcessManager::default();
        let op_mgr = BackupOperationManager::default();
        let (_, _, _, backups_parent, _, _, _) =
            resolve_instance_backup_dirs(&root, &id).expect("dirs");

        let now = current_epoch_ms();
        let mut prefs = BackupPreferences::defaults_for(&id);
        prefs.schedule_enabled = true;
        prefs.next_scheduled_epoch_ms = Some(now.saturating_add(3_600_000));
        save_preferences_to_dir(&backups_parent, &prefs).expect("prefs");

        let not_due = run_scheduled_backup_in_dir(&root, &id, &pm, &op_mgr).expect("not due");
        assert!(!not_due.executed);
        assert!(not_due.skipped);

        // Mark due, but attempted just now -> duplicate run blocked!
        prefs.next_scheduled_epoch_ms = Some(now.saturating_sub(1_000));
        prefs.last_attempted_epoch_ms = Some(now);
        save_preferences_to_dir(&backups_parent, &prefs).expect("prefs 2");
        let dup = run_scheduled_backup_in_dir(&root, &id, &pm, &op_mgr).expect("dup");
        assert!(!dup.executed);
        assert!(dup.skipped);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn s141_verify_tree_matches_manifest_detects_extra_files() {
        let root = make_temp_root("s141_extra");
        let id = make_instance(&root);
        let pm = ServerProcessManager::default();
        let op_mgr = BackupOperationManager::default();
        let (summary, _, _) = create_backup_core_in_dir(
            &root,
            &id,
            Some("Extra Test"),
            BackupKind::Manual,
            BackupConsistencyMode::StoppedServerSnapshot,
            &op_mgr,
            &pm,
        )
        .expect("create backup");
        let (_, _, server_dir, _, full_dir, _, _) =
            resolve_instance_backup_dirs(&root, &id).expect("dirs");
        let manifest =
            read_manifest_from_dir(&full_dir.join(&summary.backup_id)).expect("manifest");
        assert!(verify_tree_matches_manifest(&server_dir, &manifest).is_ok());
        fs::write(server_dir.join("unexpected.tmp"), b"EXTRA").expect("extra");
        assert!(verify_tree_matches_manifest(&server_dir, &manifest).is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn s16_append_error_note_preserves_structured_variants() {
        let note = " Server remains stopped.";
        let cases = [
            (
                AppError::PermissionDenied("denied".into()),
                "PERMISSION_DENIED",
            ),
            (
                AppError::IntegrityError("mismatch".into()),
                "INTEGRITY_ERROR",
            ),
            (
                AppError::RecoveryRequired("journal".into()),
                "RECOVERY_REQUIRED",
            ),
            (AppError::Conflict("busy".into()), "STATE_CONFLICT"),
            (
                AppError::FileAccess("disk full".into()),
                "FILE_ACCESS_ERROR",
            ),
            (
                AppError::OutcomeUnknown("uncertain".into()),
                "OUTCOME_UNKNOWN",
            ),
            (AppError::Internal("oops".into()), "INTERNAL_ERROR"),
        ];
        for (err, expected_code) in cases {
            let updated = append_error_note(err, note);
            assert_eq!(updated.code(), expected_code);
            assert!(updated.to_string().ends_with(note));
        }
    }

    #[test]
    fn p18_corrupted_tx_journal_returns_recovery_required_and_blocks_retention_and_delete() {
        let root = make_temp_root("p18_corrupt_tx");
        let instance_id = make_instance(&root);
        let (_, _, _, _backups_parent, full_dir, staging_dir, tx_dir) =
            resolve_instance_backup_dirs(&root, &instance_id).expect("dirs");
        let pm = ServerProcessManager::default();
        let ops = BackupOperationManager::default();

        // Create TWO backups while retention_keep_count=1 so retention would genuinely prune one if unblocked.
        let (summary_one, _, _) = create_backup_core_in_dir(
            &root,
            &instance_id,
            Some("KeepSafe1"),
            BackupKind::Manual,
            BackupConsistencyMode::StoppedServerSnapshot,
            &ops,
            &pm,
        )
        .expect("create backup 1");
        let (summary_two, _, _) = create_backup_core_in_dir(
            &root,
            &instance_id,
            Some("KeepSafe2"),
            BackupKind::Manual,
            BackupConsistencyMode::StoppedServerSnapshot,
            &ops,
            &pm,
        )
        .expect("create backup 2");

        fs::create_dir_all(&tx_dir).expect("create tx dir");
        let tx_file = tx_dir.join(ACTIVE_TX_FILE_NAME);

        // Case A: Malformed JSON journal
        fs::write(&tx_file, "{ corrupted journal !!!").expect("write corrupt tx journal");
        assert_eq!(
            read_active_tx_journal(&tx_dir, &instance_id)
                .unwrap_err()
                .code(),
            "RECOVERY_REQUIRED"
        );

        // Case B: Non-UTF-8 corrupt bytes (P181-001)
        fs::write(&tx_file, [0xffu8, 0xfe, 0x80, 0x00]).expect("write invalid utf8 journal");
        assert_eq!(
            read_active_tx_journal(&tx_dir, &instance_id)
                .unwrap_err()
                .code(),
            "RECOVERY_REQUIRED"
        );

        // Case C: Invalid tx_id inside structurally valid JSON (P181-001)
        let bad_tx = format!(
            r#"{{"schemaVersion":{},"txId":"../escape","instanceId":"{}","backupId":"{}","phase":"staging","startedAtEpochMs":1,"updatedAtEpochMs":1,"stagingDir":"s","preservedOriginalDir":null,"failedCommitDir":null,"lastError":null}}"#,
            RESTORE_TX_SCHEMA_VERSION, instance_id, summary_one.backup_id
        );
        fs::write(&tx_file, bad_tx).expect("write bad tx_id journal");
        assert_eq!(
            read_active_tx_journal(&tx_dir, &instance_id)
                .unwrap_err()
                .code(),
            "RECOVERY_REQUIRED"
        );

        // Case D: Oversized journal (P181-001)
        fs::write(&tx_file, vec![b'x'; (MAX_TX_FILE_BYTES as usize) + 16])
            .expect("write oversized journal");
        assert_eq!(
            read_active_tx_journal(&tx_dir, &instance_id)
                .unwrap_err()
                .code(),
            "RECOVERY_REQUIRED"
        );

        // P18-004 / P181-009: Retention must abort cleanly and delete NEITHER of the 2 backups.
        let mut prefs = BackupPreferences::defaults_for(&instance_id);
        prefs.retention_keep_count = 1;
        prefs.prune_unverified_backups = true;
        let ret = apply_retention_with_tx_dir(
            &full_dir,
            &staging_dir,
            Some(&tx_dir),
            &instance_id,
            "Test",
            &prefs,
            None,
        );
        assert!(ret.deleted_backup_ids.is_empty());
        assert!(!ret.errors.is_empty());
        assert!(full_dir.join(&summary_one.backup_id).exists());
        assert!(full_dir.join(&summary_two.backup_id).exists());

        // P18-004: Manual deletion must be blocked with RECOVERY_REQUIRED.
        let del_err = delete_backup_in_dir(
            &root,
            DeleteBackupInput {
                instance_id: instance_id.clone(),
                backup_id: summary_one.backup_id.clone(),
                user_confirmed: true,
            },
            &ops,
        )
        .unwrap_err();
        assert_eq!(del_err.code(), "RECOVERY_REQUIRED");
        assert!(full_dir.join(&summary_one.backup_id).exists());
        assert!(full_dir.join(&summary_two.backup_id).exists());

        let _ = fs::remove_dir_all(&root);
    }
}
