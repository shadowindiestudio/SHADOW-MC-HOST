use crate::error::{AppError, AppResult};
use crate::java_installer::{is_symlink_or_reparse_point, validate_directory_chain_no_symlinks};
use crate::server_instances::{
    resolve_instances_root, resolve_managed_instance_dir, validate_instance_id,
    verify_existing_instance_containment, InstanceLifecycleState,
};
use crate::server_lifecycle::{
    read_instance_log_file_in_dir, sanitize_console_control_chars, unique_temp_sibling,
    ConsoleLogLine, ConsoleStreamKind, ReadInstanceLogFileInput, ServerProcessManager,
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const MAX_PLAYER_REASON_BYTES: usize = 200;
pub const MAX_PERMISSION_FILE_BYTES: u64 = 4 * 1024 * 1024;
pub const MISSING_FILE_SENTINEL: &str = "missing";
pub const ONLINE_QUERY_TIMEOUT_MS: u64 = 2_500;
pub const COMMAND_CONFIRM_TIMEOUT_MS: u64 = 2_500;
pub const POLL_INTERVAL_MS: u64 = 50;
pub const PLAYER_BACKUPS_DIR_NAME: &str = "player-permissions";
pub const MAX_PLAYER_HISTORY_ENTRIES: usize = 150;

pub const RECENT_TIMEOUT_COOLDOWN_MS: u64 = 5_000;

fn player_io_lock() -> &'static Mutex<()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
}

#[derive(Default)]
struct LiveCommandCoordinator {
    locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
    last_timeout_by_run: Mutex<HashMap<(String, u64), u64>>,
}

fn live_coordinator() -> &'static LiveCommandCoordinator {
    static COORD: OnceLock<LiveCommandCoordinator> = OnceLock::new();
    COORD.get_or_init(LiveCommandCoordinator::default)
}

impl LiveCommandCoordinator {
    fn instance_lock(&self, instance_id: &str) -> Arc<Mutex<()>> {
        let mut map = self.locks.lock().unwrap_or_else(|p| p.into_inner());
        map.entry(instance_id.to_string())
            .or_insert_with(|| Arc::new(Mutex::new(())))
            .clone()
    }

    fn record_timeout(&self, instance_id: &str, run_id: u64, now_ms: u64) {
        let mut map = self
            .last_timeout_by_run
            .lock()
            .unwrap_or_else(|p| p.into_inner());
        map.insert((instance_id.to_string(), run_id), now_ms);
    }

    fn has_recent_timeout(&self, instance_id: &str, run_id: u64, now_ms: u64) -> bool {
        let map = self
            .last_timeout_by_run
            .lock()
            .unwrap_or_else(|p| p.into_inner());
        map.get(&(instance_id.to_string(), run_id))
            .map(|&ts| now_ms.saturating_sub(ts) <= RECENT_TIMEOUT_COOLDOWN_MS)
            .unwrap_or(false)
    }
}

static BACKUP_SEQ: AtomicU64 = AtomicU64::new(1);

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut out = String::with_capacity(digest.len() * 2);
    for b in digest {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

fn format_iso8601_utc_approx(epoch_ms: u64) -> String {
    // Simple UTC timestamp formatting without extra date crates.
    let total_secs = epoch_ms / 1000;
    let days = total_secs / 86_400;
    let rem_secs = total_secs % 86_400;
    let hour = rem_secs / 3600;
    let minute = (rem_secs % 3600) / 60;
    let second = rem_secs % 60;

    // Howard Hinnant civil_from_days algorithm (exact proleptic Gregorian calendar).
    let z = days as i64 + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    format!("{year:04}-{m:02}-{d:02} {hour:02}:{minute:02}:{second:02} +0000")
}

fn is_unsafe_player_control_or_bidi(ch: char) -> bool {
    let code = ch as u32;
    code < 0x20
        || code == 0x7f
        || (0x80..=0x9f).contains(&code)
        || code == 0x00a7 // Minecraft legacy formatting prefix (§)
        || (0x200b..=0x200f).contains(&code) // Zero-width / directional marks
        || code == 0x2028 // Unicode line separator
        || code == 0x2029 // Unicode paragraph separator
        || (0x202a..=0x202e).contains(&code) // Bidi embedding / override
        || code == 0x2060 // Word joiner
        || (0x2066..=0x2069).contains(&code) // Bidi isolates
        || code == 0xfeff // BOM / zero-width no-break space
}

/// Validates a Minecraft Java Edition player username strictly (`3..=16` ASCII `[A-Za-z0-9_]`).
/// Preserves the caller's original display casing while rejecting whitespace, control chars,
/// newlines, quotes, and command separators.
pub fn validate_player_name(raw: &str) -> AppResult<String> {
    if raw.is_empty() {
        return Err(AppError::InvalidInput(
            "Enter a Minecraft player username before continuing.".to_string(),
        ));
    }
    if raw != raw.trim() {
        return Err(AppError::InvalidInput(
            "Player username cannot contain leading or trailing whitespace.".to_string(),
        ));
    }
    if raw.chars().any(is_unsafe_player_control_or_bidi) {
        return Err(AppError::InvalidInput(
            "Player username cannot contain control characters or newlines.".to_string(),
        ));
    }
    if raw.len() < 3 || raw.len() > 16 {
        return Err(AppError::InvalidInput(
            "Minecraft Java usernames must be between 3 and 16 characters long.".to_string(),
        ));
    }
    if !raw.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_') {
        return Err(AppError::InvalidInput(
            "Minecraft Java usernames may only contain letters (A-Z, a-z), numbers (0-9), and underscores (_)."
                .to_string(),
        ));
    }
    Ok(raw.to_string())
}

/// Validates a canonical hyphenated UUID (`8-4-4-4-12` hex digits) and returns lowercase form.
pub fn validate_player_uuid(raw: &str) -> AppResult<String> {
    if raw.is_empty() {
        return Err(AppError::InvalidInput(
            "Player UUID cannot be empty.".to_string(),
        ));
    }
    if raw != raw.trim() || raw.len() != 36 {
        return Err(AppError::InvalidInput(
            "Player UUID must use the standard format xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx."
                .to_string(),
        ));
    }
    let bytes = raw.as_bytes();
    for (idx, &b) in bytes.iter().enumerate() {
        if matches!(idx, 8 | 13 | 18 | 23) {
            if b != b'-' {
                return Err(AppError::InvalidInput(
                    "Player UUID must include hyphens at positions 8, 13, 18, and 23.".to_string(),
                ));
            }
        } else if !b.is_ascii_hexdigit() {
            return Err(AppError::InvalidInput(
                "Player UUID may only contain hexadecimal digits (0-9, a-f) and hyphens."
                    .to_string(),
            ));
        }
    }
    Ok(raw.to_ascii_lowercase())
}

/// Validates an optional kick or ban reason string cleanly against control chars, newlines,
/// bidi spoof characters, and byte length caps.
pub fn validate_action_reason(raw: Option<&str>) -> AppResult<Option<String>> {
    let Some(text) = raw else {
        return Ok(None);
    };
    if text.contains('\0') || text.contains('\n') || text.contains('\r') {
        return Err(AppError::InvalidInput(
            "Reason must be a single line without newlines or NUL characters.".to_string(),
        ));
    }
    if text.chars().any(is_unsafe_player_control_or_bidi) {
        return Err(AppError::InvalidInput(
            "Reason cannot contain control or directional override characters.".to_string(),
        ));
    }
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.len() > MAX_PLAYER_REASON_BYTES {
        return Err(AppError::InvalidInput(format!(
            "Reason cannot exceed {MAX_PLAYER_REASON_BYTES} bytes."
        )));
    }
    Ok(Some(trimmed.to_string()))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OnlineQueryStatus {
    ServerNotRunning,
    NoPlayersOnline,
    Refreshed,
    Stale,
    Unavailable,
    Timeout,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PermissionFileStatus {
    Missing,
    Valid,
    Malformed,
    AccessDenied,
    TooLarge,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PlayerActionOutcome {
    Confirmed,
    Rejected,
    UnknownTimeout,
    Submitted,
    AppliedOffline,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WhitelistActionKind {
    Add,
    Remove,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OperatorActionKind {
    Grant,
    Revoke,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BanActionKind {
    Ban,
    Unban,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnlinePlayerEntry {
    pub name: String,
    pub uuid: Option<String>,
    pub is_op: bool,
    pub is_whitelisted: bool,
    pub is_banned: bool,
    pub last_observed_event: Option<String>,
    pub last_observed_time: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnlinePlayersState {
    pub status: OnlineQueryStatus,
    pub online_count: Option<u32>,
    pub max_players: Option<u32>,
    pub players: Vec<OnlinePlayerEntry>,
    pub checked_at_epoch_ms: u64,
    pub message: String,
    pub raw_evidence_line: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WhitelistPlayerEntry {
    pub name: String,
    pub uuid: Option<String>,
    pub is_online: Option<bool>,
    pub is_op: bool,
    pub is_banned: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OperatorPlayerEntry {
    pub name: String,
    pub uuid: Option<String>,
    pub level: Option<u32>,
    pub bypasses_player_limit: Option<bool>,
    pub is_online: Option<bool>,
    pub is_whitelisted: bool,
    pub is_banned: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BannedPlayerEntry {
    pub name: String,
    pub uuid: Option<String>,
    pub created: Option<String>,
    pub source: Option<String>,
    pub expires: Option<String>,
    pub reason: Option<String>,
    pub is_online: Option<bool>,
    pub is_whitelisted: bool,
    pub is_op: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerHistoryEntry {
    pub name: String,
    pub uuid: Option<String>,
    pub last_event: String,
    pub last_event_time: Option<String>,
    pub source_note: String,
    pub is_op: bool,
    pub is_whitelisted: bool,
    pub is_banned: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PermissionFileState<T> {
    pub file_name: String,
    pub status: PermissionFileStatus,
    pub sha256: Option<String>,
    pub entry_count: Option<u32>,
    pub error_message: Option<String>,
    pub entries: Vec<T>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerAdminSnapshot {
    pub instance_id: String,
    pub lifecycle_state: InstanceLifecycleState,
    pub process_running: bool,
    pub run_id: Option<u64>,
    pub stdin_available: bool,
    pub server_dir_exists: bool,
    pub offline_editing_supported: bool,
    pub offline_editing_note: String,
    pub online: OnlinePlayersState,
    pub whitelist: PermissionFileState<WhitelistPlayerEntry>,
    pub operators: PermissionFileState<OperatorPlayerEntry>,
    pub bans: PermissionFileState<BannedPlayerEntry>,
    pub history: Vec<PlayerHistoryEntry>,
    pub history_available: bool,
    pub history_note: String,
    pub known_uuid_count: u32,
    pub fetched_at_epoch_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerActionResult {
    pub instance_id: String,
    pub run_id: Option<u64>,
    pub action: String,
    pub target_name: String,
    pub target_uuid: Option<String>,
    pub outcome: PlayerActionOutcome,
    pub message: String,
    pub backup_path: Option<String>,
    pub evidence_line: Option<String>,
    pub executed_via: String,
    pub snapshot: PlayerAdminSnapshot,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GetPlayerAdminSnapshotInput {
    pub instance_id: String,
    pub refresh_online: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QueryOnlinePlayersInput {
    pub instance_id: String,
    pub expected_run_id: Option<u64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ManageWhitelistInput {
    pub instance_id: String,
    pub action: WhitelistActionKind,
    pub player_name: String,
    pub player_uuid: Option<String>,
    pub expected_run_id: Option<u64>,
    pub expected_file_sha256: Option<String>,
    pub user_confirmed: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ManageOperatorInput {
    pub instance_id: String,
    pub action: OperatorActionKind,
    pub player_name: String,
    pub player_uuid: Option<String>,
    pub expected_run_id: Option<u64>,
    pub expected_file_sha256: Option<String>,
    pub user_confirmed: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct KickOnlinePlayerInput {
    pub instance_id: String,
    pub player_name: String,
    pub reason: Option<String>,
    pub expected_run_id: Option<u64>,
    pub user_confirmed: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ManagePlayerBanInput {
    pub instance_id: String,
    pub action: BanActionKind,
    pub player_name: String,
    pub player_uuid: Option<String>,
    pub reason: Option<String>,
    pub expected_run_id: Option<u64>,
    pub expected_file_sha256: Option<String>,
    pub user_confirmed: bool,
}

#[derive(Debug)]
enum LoadedJsonArray {
    Missing,
    Valid {
        sha256: String,
        items: Vec<Value>,
    },
    Error {
        status: PermissionFileStatus,
        message: String,
    },
}

fn resolve_server_dir_checked(
    base_data_dir: &Path,
    instance_id: &str,
) -> AppResult<(String, PathBuf, PathBuf)> {
    let valid_id = validate_instance_id(instance_id)?;
    let root = resolve_instances_root(base_data_dir);
    let dir = resolve_managed_instance_dir(&root, &valid_id)?;
    let canonical_instance_dir = verify_existing_instance_containment(&root, &dir)?;
    let server_dir = canonical_instance_dir.join("server");
    match fs::symlink_metadata(&server_dir) {
        Ok(meta) => {
            if is_symlink_or_reparse_point(&meta) {
                return Err(AppError::InvalidInput(
                    "Refused unsafe symbolic link or reparse point at the instance server directory."
                        .to_string(),
                ));
            }
            if !meta.is_dir() {
                return Err(AppError::InvalidInput(
                    "Instance server path is not a directory.".to_string(),
                ));
            }
            validate_directory_chain_no_symlinks(&server_dir)?;
            let canonical_server_dir = fs::canonicalize(&server_dir).map_err(|err| {
                AppError::Internal(format!("Could not canonicalize server directory: {err}"))
            })?;
            if !canonical_server_dir.starts_with(&canonical_instance_dir) {
                return Err(AppError::InvalidInput(
                    "Server directory escaped managed instance containment.".to_string(),
                ));
            }
            Ok((valid_id, canonical_instance_dir, canonical_server_dir))
        }
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            Ok((valid_id, canonical_instance_dir, server_dir))
        }
        Err(err) => Err(AppError::Internal(format!(
            "Could not inspect instance server directory: {err}"
        ))),
    }
}

fn load_json_array_safely(server_dir: &Path, file_name: &str) -> LoadedJsonArray {
    if !server_dir.exists() {
        return LoadedJsonArray::Missing;
    }
    let path = server_dir.join(file_name);
    let pre_meta = match fs::symlink_metadata(&path) {
        Ok(m) => m,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return LoadedJsonArray::Missing,
        Err(err) => {
            return LoadedJsonArray::Error {
                status: PermissionFileStatus::AccessDenied,
                message: format!("Could not inspect {file_name}: {err}"),
            };
        }
    };
    if is_symlink_or_reparse_point(&pre_meta) || !pre_meta.is_file() {
        return LoadedJsonArray::Error {
            status: PermissionFileStatus::AccessDenied,
            message: format!(
                "Refused unsafe symbolic link, reparse point, or non-regular file at {file_name}."
            ),
        };
    }
    let file = match File::open(&path) {
        Ok(f) => f,
        Err(err) => {
            return LoadedJsonArray::Error {
                status: PermissionFileStatus::AccessDenied,
                message: format!("Could not open {file_name}: {err}"),
            };
        }
    };
    let opened_meta = match file.metadata() {
        Ok(m) => m,
        Err(err) => {
            return LoadedJsonArray::Error {
                status: PermissionFileStatus::AccessDenied,
                message: format!("Could not inspect opened {file_name}: {err}"),
            };
        }
    };
    if is_symlink_or_reparse_point(&opened_meta) || !opened_meta.is_file() {
        return LoadedJsonArray::Error {
            status: PermissionFileStatus::AccessDenied,
            message: format!("{file_name} changed to an unsafe or non-regular file while opening."),
        };
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if opened_meta.dev() != pre_meta.dev() || opened_meta.ino() != pre_meta.ino() {
            return LoadedJsonArray::Error {
                status: PermissionFileStatus::AccessDenied,
                message: format!(
                    "{file_name} was replaced concurrently while opening. Refresh and try again."
                ),
            };
        }
    }
    if opened_meta.len() > MAX_PERMISSION_FILE_BYTES {
        return LoadedJsonArray::Error {
            status: PermissionFileStatus::TooLarge,
            message: format!(
                "{file_name} exceeds the safe inspection limit of {} MB.",
                MAX_PERMISSION_FILE_BYTES / (1024 * 1024)
            ),
        };
    }

    let mut raw = Vec::new();
    if let Err(err) = file
        .take(MAX_PERMISSION_FILE_BYTES + 1)
        .read_to_end(&mut raw)
    {
        return LoadedJsonArray::Error {
            status: PermissionFileStatus::AccessDenied,
            message: format!("Could not read {file_name}: {err}"),
        };
    }
    if (raw.len() as u64) > MAX_PERMISSION_FILE_BYTES {
        return LoadedJsonArray::Error {
            status: PermissionFileStatus::TooLarge,
            message: format!("{file_name} grew beyond the safe inspection limit while reading."),
        };
    }
    let sha = sha256_hex(&raw);
    let parsed: Value = match serde_json::from_slice(&raw) {
        Ok(v) => v,
        Err(err) => {
            return LoadedJsonArray::Error {
                status: PermissionFileStatus::Malformed,
                message: format!(
                    "{file_name} contains invalid JSON ({err}). SHADOW MC HOST will not overwrite it."
                ),
            };
        }
    };
    let Value::Array(items) = parsed else {
        return LoadedJsonArray::Error {
            status: PermissionFileStatus::Malformed,
            message: format!(
                "{file_name} must contain a JSON array. Existing data was left untouched."
            ),
        };
    };
    // For authoritative permission files (not historical usercache.json), reject non-object
    // entries or objects missing a valid name/UUID so corrupted data is never silently dropped.
    if file_name != "usercache.json" {
        for (idx, item) in items.iter().enumerate() {
            let Some(obj) = item.as_object() else {
                return LoadedJsonArray::Error {
                    status: PermissionFileStatus::Malformed,
                    message: format!(
                        "{file_name} entry #{idx} is not a JSON object. SHADOW MC HOST will not modify this file."
                    ),
                };
            };
            let Some(name_str) = obj.get("name").and_then(|v| v.as_str()) else {
                return LoadedJsonArray::Error {
                    status: PermissionFileStatus::Malformed,
                    message: format!(
                        "{file_name} entry #{idx} is missing a string 'name' field. Existing data was left untouched."
                    ),
                };
            };
            if name_str.trim().is_empty() {
                return LoadedJsonArray::Error {
                    status: PermissionFileStatus::Malformed,
                    message: format!(
                        "{file_name} entry #{idx} has an empty 'name' field. Existing data was left untouched."
                    ),
                };
            }
            if let Some(uuid_val) = obj.get("uuid") {
                let Some(uuid_str) = uuid_val.as_str() else {
                    return LoadedJsonArray::Error {
                        status: PermissionFileStatus::Malformed,
                        message: format!(
                            "{file_name} entry #{idx} has a non-string 'uuid' field. Existing data was left untouched."
                        ),
                    };
                };
                if validate_player_uuid(uuid_str).is_err() {
                    return LoadedJsonArray::Error {
                        status: PermissionFileStatus::Malformed,
                        message: format!(
                            "{file_name} entry #{idx} has an invalid UUID format. Existing data was left untouched."
                        ),
                    };
                }
            } else {
                return LoadedJsonArray::Error {
                    status: PermissionFileStatus::Malformed,
                    message: format!(
                        "{file_name} entry #{idx} is missing a 'uuid' field. Existing data was left untouched."
                    ),
                };
            }
        }
    }
    LoadedJsonArray::Valid { sha256: sha, items }
}

fn verify_and_create_backup(
    canonical_instance_dir: &Path,
    file_name: &str,
    original_bytes: &[u8],
) -> AppResult<String> {
    let backup_root = canonical_instance_dir
        .join("backups")
        .join(PLAYER_BACKUPS_DIR_NAME);
    if backup_root.exists() {
        validate_directory_chain_no_symlinks(&backup_root)?;
    } else {
        fs::create_dir_all(&backup_root).map_err(|err| {
            AppError::Internal(format!(
                "Could not create player permission backup directory: {err}"
            ))
        })?;
        validate_directory_chain_no_symlinks(&backup_root)?;
    }
    let canonical_backup_root = fs::canonicalize(&backup_root)
        .map_err(|err| AppError::Internal(format!("Could not verify backup directory: {err}")))?;
    if !canonical_backup_root.starts_with(canonical_instance_dir) {
        return Err(AppError::InvalidInput(
            "Player permission backup directory escaped managed instance containment.".to_string(),
        ));
    }

    let safe_stem = file_name.replace('.', "_");
    let seq = BACKUP_SEQ.fetch_add(1, Ordering::Relaxed);
    let backup_file_name = format!("{safe_stem}-{}-{seq}.bak.json", current_epoch_ms());
    let backup_path = canonical_backup_root.join(&backup_file_name);
    let mut f = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&backup_path)
        .map_err(|err| {
            AppError::Internal(format!("Could not create backup for {file_name}: {err}"))
        })?;
    f.write_all(original_bytes).map_err(|err| {
        AppError::Internal(format!("Could not write backup for {file_name}: {err}"))
    })?;
    f.sync_all().map_err(|err| {
        AppError::Internal(format!("Could not flush backup for {file_name}: {err}"))
    })?;

    // Verify backup contents match original SHA-256 before modifying live file.
    let written = match fs::read(&backup_path) {
        Ok(b) => b,
        Err(err) => {
            let _ = fs::remove_file(&backup_path);
            return Err(AppError::Internal(format!(
                "Could not verify backup for {file_name}: {err}"
            )));
        }
    };
    if sha256_hex(&written) != sha256_hex(original_bytes) {
        let _ = fs::remove_file(&backup_path);
        return Err(AppError::Internal(format!(
            "Backup verification failed for {file_name}; original file was not modified."
        )));
    }
    Ok(backup_path.to_string_lossy().to_string())
}

/// Writes a validated JSON array to a permission file inside a stopped instance's `server/` directory.
/// - Creates a SHA-256 verified backup if the file already exists.
/// - Checks optimistic concurrency fingerprint (`expected_sha256` or `missing`).
/// - Rejects symlinks/reparse points and directory escapes.
/// - Writes to a unique sibling temp file, fsyncs, replaces carefully with rollback on failure,
///   then re-reads and re-parses the destination file to verify integrity.
///
/// NOTE: On Windows NTFS, `std::fs::rename` cannot atomically overwrite an existing file and
/// falls back to a rollback-backed two-step rename while `S08-005` remains open. The verified
/// backup ensures recoverability if interrupted.
fn write_json_array_offline_safely(
    canonical_instance_dir: &Path,
    server_dir: &Path,
    file_name: &str,
    expected_sha256: Option<&str>,
    items: &[Value],
) -> AppResult<(String, Option<String>)> {
    if !server_dir.exists() {
        return Err(AppError::InvalidInput(
            "Server directory does not exist yet. Initialize the PaperMC server once before editing permission files offline."
                .to_string(),
        ));
    }
    validate_directory_chain_no_symlinks(server_dir)?;
    let dest_path = server_dir.join(file_name);

    let (current_sha, original_bytes_opt) = match fs::symlink_metadata(&dest_path) {
        Ok(pre_meta) => {
            if is_symlink_or_reparse_point(&pre_meta) || !pre_meta.is_file() {
                return Err(AppError::InvalidInput(format!(
                    "Refused unsafe symbolic link, reparse point, or non-regular file at {file_name}."
                )));
            }
            let f = File::open(&dest_path).map_err(|err| {
                AppError::Internal(format!("Could not open current {file_name}: {err}"))
            })?;
            let opened_meta = f.metadata().map_err(|err| {
                AppError::Internal(format!("Could not inspect opened {file_name}: {err}"))
            })?;
            if is_symlink_or_reparse_point(&opened_meta) || !opened_meta.is_file() {
                return Err(AppError::InvalidInput(format!(
                    "{file_name} changed to an unsafe or non-regular file while opening."
                )));
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::MetadataExt;
                if opened_meta.dev() != pre_meta.dev() || opened_meta.ino() != pre_meta.ino() {
                    return Err(AppError::InvalidInput(format!(
                        "{file_name} was replaced concurrently while opening. Refresh and try again."
                    )));
                }
            }
            if opened_meta.len() > MAX_PERMISSION_FILE_BYTES {
                return Err(AppError::InvalidInput(format!(
                    "{file_name} exceeds the safe inspection limit of {} MB.",
                    MAX_PERMISSION_FILE_BYTES / (1024 * 1024)
                )));
            }
            let mut bytes = Vec::new();
            f.take(MAX_PERMISSION_FILE_BYTES + 1)
                .read_to_end(&mut bytes)
                .map_err(|err| {
                    AppError::Internal(format!("Could not read current {file_name}: {err}"))
                })?;
            if (bytes.len() as u64) > MAX_PERMISSION_FILE_BYTES {
                return Err(AppError::InvalidInput(format!(
                    "{file_name} grew beyond the safe inspection limit while reading."
                )));
            }
            (sha256_hex(&bytes), Some(bytes))
        }
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            (MISSING_FILE_SENTINEL.to_string(), None)
        }
        Err(err) => {
            return Err(AppError::Internal(format!(
                "Could not inspect {file_name}: {err}"
            )));
        }
    };

    if let Some(expected) = expected_sha256 {
        if expected.trim() != current_sha {
            return Err(AppError::InvalidInput(format!(
                "{file_name} changed on disk since it was loaded. Refresh player administration and review the latest entries before retrying."
            )));
        }
    }

    let backup_path = match original_bytes_opt.as_deref() {
        Some(bytes) => Some(verify_and_create_backup(
            canonical_instance_dir,
            file_name,
            bytes,
        )?),
        None => None,
    };

    let serialized = serde_json::to_vec_pretty(&Value::Array(items.to_vec()))
        .map_err(|err| AppError::Internal(format!("Could not serialize {file_name}: {err}")))?;
    let mut final_bytes = serialized;
    final_bytes.push(b'\n');
    let expected_new_sha = sha256_hex(&final_bytes);

    let tmp_path = unique_temp_sibling(server_dir, "playerperm", "tmp");
    {
        let mut tmp_file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)
            .map_err(|err| {
                AppError::Internal(format!("Could not create temp file for {file_name}: {err}"))
            })?;
        if let Err(err) = tmp_file
            .write_all(&final_bytes)
            .and_then(|()| tmp_file.sync_all())
        {
            let _ = fs::remove_file(&tmp_path);
            return Err(AppError::Internal(format!(
                "Could not write temp file for {file_name}: {err}"
            )));
        }
    }

    // Replace destination with rollback fallback for Windows NTFS rename semantics.
    match fs::rename(&tmp_path, &dest_path) {
        Ok(()) => {}
        Err(primary_err) => {
            let dest_exists = fs::symlink_metadata(&dest_path)
                .map(|m| !is_symlink_or_reparse_point(&m) && m.is_file())
                .unwrap_or(false);
            if !dest_exists {
                let _ = fs::remove_file(&tmp_path);
                return Err(AppError::Internal(format!(
                    "Could not save {file_name}: {primary_err}"
                )));
            }
            let rollback = unique_temp_sibling(server_dir, "playerperm-rollback", "bak");
            if let Err(err) = fs::rename(&dest_path, &rollback) {
                let _ = fs::remove_file(&tmp_path);
                return Err(AppError::Internal(format!(
                    "Could not prepare replacement for {file_name}: {err}"
                )));
            }
            match fs::rename(&tmp_path, &dest_path) {
                Ok(()) => {
                    let _ = fs::remove_file(&rollback);
                }
                Err(swap_err) => {
                    let _ = fs::remove_file(&tmp_path);
                    return match fs::rename(&rollback, &dest_path) {
                        Ok(()) => Err(AppError::FileAccess(format!(
                            "Could not replace {file_name}; original file restored: {swap_err}"
                        ))),
                        Err(restore_err) => {
                            let rb_name = rollback
                                .file_name()
                                .map(|n| n.to_string_lossy().to_string())
                                .unwrap_or_else(|| "playerperm-rollback.bak".to_string());
                            Err(AppError::RecoveryRequired(format!(
                                "Could not replace {file_name} ({swap_err}) and automatic rollback restoration failed ({restore_err}). Original file was preserved as '{rb_name}'."
                            )))
                        }
                    };
                }
            }
        }
    }

    // Verify resulting file matches expected SHA-256 and parses as a JSON array.
    let verify_bytes = fs::read(&dest_path)
        .map_err(|err| AppError::Internal(format!("Could not verify saved {file_name}: {err}")))?;
    if sha256_hex(&verify_bytes) != expected_new_sha {
        return Err(AppError::Internal(format!(
            "Saved {file_name} did not match expected checksum after write. Check backup in backups/{PLAYER_BACKUPS_DIR_NAME}/."
        )));
    }
    let verify_val: Value = serde_json::from_slice(&verify_bytes).map_err(|err| {
        AppError::Internal(format!(
            "Saved {file_name} failed JSON re-parse check: {err}"
        ))
    })?;
    if !verify_val.is_array() {
        return Err(AppError::Internal(format!(
            "Saved {file_name} did not remain a JSON array after write."
        )));
    }

    Ok((expected_new_sha, backup_path))
}

fn entry_name(val: &Value) -> Option<String> {
    val.as_object()?
        .get("name")?
        .as_str()
        .map(|s| s.to_string())
}

fn entry_uuid(val: &Value) -> Option<String> {
    let raw = val.as_object()?.get("uuid")?.as_str()?;
    validate_player_uuid(raw).ok()
}

fn entry_str(val: &Value, key: &str) -> Option<String> {
    val.as_object()?
        .get(key)?
        .as_str()
        .map(sanitize_console_control_chars)
}

struct KnownIdentityIndex {
    // lower_name -> (display_name, canonical_uuid)
    unique: HashMap<String, (String, String)>,
    // lower_name -> set of distinct UUIDs observed across local files
    conflicts: HashMap<String, HashSet<String>>,
}

fn collect_known_identity_index(server_dir: &Path) -> KnownIdentityIndex {
    let mut unique: HashMap<String, (String, String)> = HashMap::new();
    let mut seen_by_name: HashMap<String, HashSet<String>> = HashMap::new();
    let mut conflicts: HashMap<String, HashSet<String>> = HashMap::new();

    for file_name in [
        "usercache.json",
        "whitelist.json",
        "ops.json",
        "banned-players.json",
    ] {
        if let LoadedJsonArray::Valid { items, .. } = load_json_array_safely(server_dir, file_name)
        {
            for item in items {
                if let (Some(name), Some(uuid)) = (entry_name(&item), entry_uuid(&item)) {
                    if validate_player_name(&name).is_ok() {
                        let key = name.to_ascii_lowercase();
                        let set = seen_by_name.entry(key.clone()).or_default();
                        set.insert(uuid.clone());
                        if set.len() > 1 {
                            unique.remove(&key);
                            conflicts.insert(key, set.clone());
                        } else {
                            unique.entry(key).or_insert((name, uuid));
                        }
                    }
                }
            }
        }
    }
    KnownIdentityIndex { unique, conflicts }
}

fn collect_known_uuid_map(server_dir: &Path) -> HashMap<String, (String, String)> {
    collect_known_identity_index(server_dir).unique
}

fn resolve_offline_uuid(
    server_dir: &Path,
    player_name: &str,
    provided_uuid: Option<&str>,
) -> AppResult<String> {
    if let Some(raw_uuid) = provided_uuid {
        let trimmed = raw_uuid.trim();
        if !trimmed.is_empty() {
            return validate_player_uuid(trimmed);
        }
    }
    let index = collect_known_identity_index(server_dir);
    let key = player_name.to_ascii_lowercase();
    if let Some(conflict_set) = index.conflicts.get(&key) {
        return Err(AppError::InvalidInput(format!(
            "Conflicting local UUIDs were found for '{player_name}' ({} distinct UUIDs across usercache and permission files). Supply the player's exact UUID explicitly or resolve the conflict first.",
            conflict_set.len()
        )));
    }
    if let Some((_display, uuid)) = index.unique.get(&key) {
        return Ok(uuid.clone());
    }
    Err(AppError::InvalidInput(format!(
        "No verified UUID is cached locally for '{player_name}'. Start the server to run this command live through PaperMC, or supply the player's exact UUID. SHADOW MC HOST never invents UUIDs or queries external services."
    )))
}

/// Strips ANSI CSI/C1-CSI/OSC escape sequences, control/bidi characters, and Minecraft log
/// prefixes (`[12:34:56 INFO]: `) for deterministic server response parsing.
pub(crate) fn strip_ansi_and_log_prefix(raw_line: &str) -> String {
    let mut stripped = String::with_capacity(raw_line.len());
    let mut chars = raw_line.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '\x1b' {
            if chars.peek() == Some(&'[') {
                chars.next();
                while let Some(&n) = chars.peek() {
                    chars.next();
                    if ('@'..='~').contains(&n) {
                        break;
                    }
                }
                continue;
            }
            if chars.peek() == Some(&']') {
                chars.next();
                while let Some(n) = chars.next() {
                    if n == '\x07' {
                        break;
                    }
                    if n == '\x1b' && chars.peek() == Some(&'\\') {
                        chars.next();
                        break;
                    }
                }
                continue;
            }
            continue;
        }
        // C1 CSI introducer (U+009B)
        if ch == '\u{009b}' {
            while let Some(&n) = chars.peek() {
                chars.next();
                if ('@'..='~').contains(&n) {
                    break;
                }
            }
            continue;
        }
        stripped.push(ch);
    }
    let clean = sanitize_console_control_chars(&stripped);
    let trimmed = clean.trim();
    // Strip only a valid timestamped Minecraft/PaperMC log header:
    //   `[HH:MM:SS INFO]: ...`
    //   `[HH:MM:SS] [Server thread/INFO]: ...`
    if let Some(body) = strip_minecraft_log_header(trimmed) {
        return body.trim().to_string();
    }
    trimmed.to_string()
}

fn is_hh_mm_ss(slice: &str) -> bool {
    let b = slice.as_bytes();
    b.len() == 8
        && b[2] == b':'
        && b[5] == b':'
        && b[0].is_ascii_digit()
        && b[1].is_ascii_digit()
        && b[3].is_ascii_digit()
        && b[4].is_ascii_digit()
        && b[6].is_ascii_digit()
        && b[7].is_ascii_digit()
}

fn strip_minecraft_log_header(trimmed: &str) -> Option<&str> {
    if !trimmed.starts_with('[') || trimmed.len() < 11 {
        return None;
    }
    if !is_hh_mm_ss(&trimmed[1..9]) {
        return None;
    }
    let after_time = &trimmed[9..];
    // Form 1: `[HH:MM:SS] [Server thread/INFO]: body`
    if let Some(rest) = after_time.strip_prefix("] [") {
        let close = rest.find("]: ")?;
        return Some(&rest[close + 3..]);
    }
    // Form 2: `[HH:MM:SS INFO]: body`
    if after_time.starts_with(' ') {
        let close = after_time.find("]: ")?;
        return Some(&after_time[close + 3..]);
    }
    None
}

fn is_chat_or_spoof_body(body: &str) -> bool {
    body.starts_with('<')
        || body.starts_with("[Not Secure]")
        || body.starts_with("[Server]")
        || body.starts_with("[Rcon]")
}

fn extract_log_time_prefix(raw_line: &str) -> Option<String> {
    let trimmed = raw_line.trim_start();
    if trimmed.len() >= 10
        && trimmed.starts_with('[')
        && trimmed.as_bytes().get(9) == Some(&b']')
        && is_hh_mm_ss(&trimmed[1..9])
    {
        return Some(trimmed[1..9].to_string());
    }
    None
}

/// Parses PaperMC / vanilla `list uuids` (or `list`) response line strictly:
/// - `There are 0 of a max of 20 players online:`
/// - `There are 2 of a max of 20 players online: Steve (uuid), Alex`
#[allow(clippy::type_complexity)]
pub(crate) fn parse_online_list_response(
    raw_line: &str,
) -> Option<(u32, u32, Vec<(String, Option<String>)>)> {
    let body = strip_ansi_and_log_prefix(raw_line);
    if is_chat_or_spoof_body(&body) {
        return None;
    }
    let rest = body.strip_prefix("There are ")?;
    let (count_str, after_count) = rest.split_once(" of a max of ")?;
    let online_count = count_str.trim().parse::<u32>().ok()?;
    let (max_str, after_max) = after_count.split_once(" players online")?;
    let max_players = max_str.trim().parse::<u32>().ok()?;
    let names_part = after_max.strip_prefix(':').unwrap_or("").trim();

    let mut players = Vec::new();
    if !names_part.is_empty() {
        for raw_token in names_part.split(',') {
            let token = raw_token.trim();
            if token.is_empty() {
                continue;
            }
            if let Some((name_part, uuid_part)) = token.split_once(" (") {
                let candidate_name = name_part.trim();
                let candidate_uuid = uuid_part.trim_end_matches(')').trim();
                if let Ok(valid_name) = validate_player_name(candidate_name) {
                    let valid_uuid = validate_player_uuid(candidate_uuid).ok();
                    players.push((valid_name, valid_uuid));
                }
            } else if let Ok(valid_name) = validate_player_name(token) {
                players.push((valid_name, None));
            }
        }
    }
    Some((online_count, max_players, players))
}

fn read_server_latest_log_tail(server_dir: &Path, max_lines: usize) -> Option<Vec<String>> {
    if !server_dir.exists() {
        return None;
    }
    validate_directory_chain_no_symlinks(server_dir).ok()?;
    let canonical_server_dir = fs::canonicalize(server_dir).ok()?;
    let logs_dir = canonical_server_dir.join("logs");
    let logs_meta = fs::symlink_metadata(&logs_dir).ok()?;
    if is_symlink_or_reparse_point(&logs_meta) || !logs_meta.is_dir() {
        return None;
    }
    validate_directory_chain_no_symlinks(&logs_dir).ok()?;
    let canonical_logs_dir = fs::canonicalize(&logs_dir).ok()?;
    if !canonical_logs_dir.starts_with(&canonical_server_dir) {
        return None;
    }
    let latest_path = canonical_logs_dir.join("latest.log");
    let pre_meta = fs::symlink_metadata(&latest_path).ok()?;
    if is_symlink_or_reparse_point(&pre_meta) || !pre_meta.is_file() {
        return None;
    }
    let canonical_latest = fs::canonicalize(&latest_path).ok()?;
    if !canonical_latest.starts_with(&canonical_logs_dir) {
        return None;
    }
    let mut file = File::open(&canonical_latest).ok()?;
    let opened_meta = file.metadata().ok()?;
    if is_symlink_or_reparse_point(&opened_meta) || !opened_meta.is_file() {
        return None;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if opened_meta.dev() != pre_meta.dev() || opened_meta.ino() != pre_meta.ino() {
            return None;
        }
    }
    // Bounded tail read (last 256 KiB) to avoid excessive memory use on large logs.
    const MAX_TAIL_BYTES: u64 = 256 * 1024;
    let file_len = opened_meta.len();
    if file_len > MAX_TAIL_BYTES {
        use std::io::{Seek, SeekFrom};
        file.seek(SeekFrom::Start(file_len - MAX_TAIL_BYTES)).ok()?;
    }
    let mut bytes = Vec::new();
    file.take(MAX_TAIL_BYTES).read_to_end(&mut bytes).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    let mut lines: Vec<String> = text.lines().map(|l| l.to_string()).collect();
    if file_len > MAX_TAIL_BYTES && !lines.is_empty() {
        // Drop potentially partial first line after seeking into the middle of the file.
        lines.remove(0);
    }
    if lines.len() > max_lines {
        let start = lines.len() - max_lines;
        lines.drain(0..start);
    }
    Some(lines)
}

fn parse_player_history(
    base_data_dir: &Path,
    valid_id: &str,
    server_dir: &Path,
    op_set: &HashMap<String, bool>,
    wl_set: &HashMap<String, bool>,
    ban_set: &HashMap<String, bool>,
) -> (Vec<PlayerHistoryEntry>, bool, String) {
    let mut records: BTreeMap<String, PlayerHistoryEntry> = BTreeMap::new();
    let mut saw_any_source = false;

    // 1. usercache.json provides trustworthy local name <-> UUID mappings.
    if let LoadedJsonArray::Valid { items, .. } =
        load_json_array_safely(server_dir, "usercache.json")
    {
        saw_any_source = true;
        for item in items {
            let Some(name) = entry_name(&item) else {
                continue;
            };
            if validate_player_name(&name).is_err() {
                continue;
            }
            let key = name.to_ascii_lowercase();
            let uuid = entry_uuid(&item);
            let expires = entry_str(&item, "expiresOn");
            records.insert(
                key.clone(),
                PlayerHistoryEntry {
                    name,
                    uuid,
                    last_event: "Seen in local usercache.json".to_string(),
                    last_event_time: expires.map(|e| format!("cache expires {e}")),
                    source_note: "server/usercache.json (historical local cache)".to_string(),
                    is_op: *op_set.get(&key).unwrap_or(&false),
                    is_whitelisted: *wl_set.get(&key).unwrap_or(&false),
                    is_banned: *ban_set.get(&key).unwrap_or(&false),
                },
            );
        }
    }

    // 2. Bounded scan of PaperMC's server/logs/latest.log first, falling back to Stage 11's
    // managed console log directory (instances/<id>/logs/latest.log) when needed.
    let (log_lines_opt, log_source_label) = match read_server_latest_log_tail(server_dir, 500) {
        Some(lines) => (Some(lines), "server/logs/latest.log (historical)"),
        None => match read_instance_log_file_in_dir(
            base_data_dir,
            ReadInstanceLogFileInput {
                instance_id: valid_id.to_string(),
                file_name: "latest.log".to_string(),
                offset_bytes: None,
                max_lines: Some(500),
            },
        ) {
            Ok(report) => (
                Some(report.lines),
                "logs/latest.log (managed console history)",
            ),
            Err(_) => (None, "logs/latest.log"),
        },
    };

    if let Some(lines) = log_lines_opt {
        saw_any_source = true;
        for line in lines {
            let time_prefix = extract_log_time_prefix(&line);
            let body = strip_ansi_and_log_prefix(&line);
            if is_chat_or_spoof_body(&body) {
                continue;
            }
            if let Some(rest) = body.strip_prefix("UUID of player ") {
                if let Some((name_part, uuid_part)) = rest.split_once(" is ") {
                    if let (Ok(valid_name), Ok(valid_uuid)) = (
                        validate_player_name(name_part.trim()),
                        validate_player_uuid(uuid_part.trim()),
                    ) {
                        let key = valid_name.to_ascii_lowercase();
                        let entry = records.entry(key.clone()).or_insert(PlayerHistoryEntry {
                            name: valid_name,
                            uuid: Some(valid_uuid.clone()),
                            last_event: "Authenticated (UUID observed in latest.log)".to_string(),
                            last_event_time: time_prefix.clone(),
                            source_note: log_source_label.to_string(),
                            is_op: *op_set.get(&key).unwrap_or(&false),
                            is_whitelisted: *wl_set.get(&key).unwrap_or(&false),
                            is_banned: *ban_set.get(&key).unwrap_or(&false),
                        });
                        entry.uuid = Some(valid_uuid);
                    }
                }
            } else if let Some(name_part) = body.strip_suffix(" joined the game") {
                if let Ok(valid_name) = validate_player_name(name_part.trim()) {
                    let key = valid_name.to_ascii_lowercase();
                    let entry = records.entry(key.clone()).or_insert(PlayerHistoryEntry {
                        name: valid_name.clone(),
                        uuid: None,
                        last_event: "Joined game".to_string(),
                        last_event_time: time_prefix.clone(),
                        source_note: log_source_label.to_string(),
                        is_op: *op_set.get(&key).unwrap_or(&false),
                        is_whitelisted: *wl_set.get(&key).unwrap_or(&false),
                        is_banned: *ban_set.get(&key).unwrap_or(&false),
                    });
                    entry.name = valid_name;
                    entry.last_event = "Joined game".to_string();
                    entry.last_event_time = time_prefix;
                    entry.source_note = log_source_label.to_string();
                }
            } else if let Some(name_part) = body.strip_suffix(" left the game") {
                if let Ok(valid_name) = validate_player_name(name_part.trim()) {
                    let key = valid_name.to_ascii_lowercase();
                    let entry = records.entry(key.clone()).or_insert(PlayerHistoryEntry {
                        name: valid_name.clone(),
                        uuid: None,
                        last_event: "Left game".to_string(),
                        last_event_time: time_prefix.clone(),
                        source_note: log_source_label.to_string(),
                        is_op: *op_set.get(&key).unwrap_or(&false),
                        is_whitelisted: *wl_set.get(&key).unwrap_or(&false),
                        is_banned: *ban_set.get(&key).unwrap_or(&false),
                    });
                    entry.name = valid_name;
                    entry.last_event = "Left game".to_string();
                    entry.last_event_time = time_prefix;
                    entry.source_note = log_source_label.to_string();
                }
            }
        }
    }

    let mut list: Vec<PlayerHistoryEntry> = records.into_values().collect();
    list.sort_by(|a, b| {
        a.name
            .to_ascii_lowercase()
            .cmp(&b.name.to_ascii_lowercase())
    });
    if list.len() > MAX_PLAYER_HISTORY_ENTRIES {
        list.truncate(MAX_PLAYER_HISTORY_ENTRIES);
    }

    let note = if saw_any_source {
        format!(
            "Historical local data from server/usercache.json and the bounded tail of {log_source_label}. Not live presence."
        )
    } else {
        "No historical player files or logs exist yet for this instance.".to_string()
    };
    (list, saw_any_source, note)
}

/// Checks whether `haystack` (already lowercased, trimmed, anchored at line start) begins with
/// `prefix + target` followed either by `suffix` or a non-Minecraft-username boundary character.
/// Anchoring at line start prevents player chat (`<Griefer> Kicked Steve`) from spoofing results.
fn starts_with_player_phrase(
    haystack: &str,
    prefix: &str,
    lower_target: &str,
    suffix: &str,
) -> bool {
    let Some(after_prefix) = haystack.strip_prefix(prefix) else {
        return false;
    };
    let Some(rest) = after_prefix.strip_prefix(lower_target) else {
        return false;
    };
    if !suffix.is_empty() {
        rest.starts_with(suffix)
    } else {
        rest.chars()
            .next()
            .map(|c| !c.is_ascii_alphanumeric() && c != '_')
            .unwrap_or(true)
    }
}

#[allow(dead_code)]
fn match_command_feedback(
    action_tag: &str,
    target_name: &str,
    lines: &[ConsoleLogLine],
) -> Option<(PlayerActionOutcome, String, String)> {
    match_command_feedback_with_policy(action_tag, target_name, lines, true)
}

fn match_command_feedback_with_policy(
    action_tag: &str,
    target_name: &str,
    lines: &[ConsoleLogLine],
    allow_playerless_rejections: bool,
) -> Option<(PlayerActionOutcome, String, String)> {
    let lower_target = target_name.to_ascii_lowercase();
    for entry in lines {
        // Only authoritative PaperMC stdout lines can confirm or reject live commands.
        if entry.stream != ConsoleStreamKind::Stdout {
            continue;
        }
        let body = strip_ansi_and_log_prefix(&entry.line);
        if is_chat_or_spoof_body(&body) {
            continue;
        }
        let lower_body = body.to_ascii_lowercase();
        match action_tag {
            "whitelist_add" => {
                if starts_with_player_phrase(
                    &lower_body,
                    "added ",
                    &lower_target,
                    " to the whitelist",
                ) {
                    return Some((
                        PlayerActionOutcome::Confirmed,
                        format!("Confirmed: {target_name} was added to the server whitelist."),
                        body,
                    ));
                }
                if allow_playerless_rejections && lower_body == "player is already whitelisted" {
                    return Some((
                        PlayerActionOutcome::Rejected,
                        format!("{target_name} is already on the whitelist."),
                        body,
                    ));
                }
                if allow_playerless_rejections && lower_body == "that player does not exist" {
                    return Some((
                        PlayerActionOutcome::Rejected,
                        format!("PaperMC reported that player '{target_name}' does not exist."),
                        body,
                    ));
                }
            }
            "whitelist_remove" => {
                if starts_with_player_phrase(
                    &lower_body,
                    "removed ",
                    &lower_target,
                    " from the whitelist",
                ) {
                    return Some((
                        PlayerActionOutcome::Confirmed,
                        format!("Confirmed: {target_name} was removed from the server whitelist."),
                        body,
                    ));
                }
                if allow_playerless_rejections && lower_body == "player is not whitelisted" {
                    return Some((
                        PlayerActionOutcome::Rejected,
                        format!("{target_name} is not currently on the whitelist."),
                        body,
                    ));
                }
            }
            "op_grant" => {
                if starts_with_player_phrase(
                    &lower_body,
                    "made ",
                    &lower_target,
                    " a server operator",
                ) {
                    return Some((
                        PlayerActionOutcome::Confirmed,
                        format!("Confirmed: {target_name} now has operator (OP) privileges."),
                        body,
                    ));
                }
                if allow_playerless_rejections
                    && lower_body == "nothing changed. the player already is an operator"
                {
                    return Some((
                        PlayerActionOutcome::Rejected,
                        format!("{target_name} is already a server operator."),
                        body,
                    ));
                }
                if allow_playerless_rejections && lower_body == "that player does not exist" {
                    return Some((
                        PlayerActionOutcome::Rejected,
                        format!("PaperMC reported that player '{target_name}' does not exist."),
                        body,
                    ));
                }
            }
            "op_revoke" => {
                if starts_with_player_phrase(
                    &lower_body,
                    "made ",
                    &lower_target,
                    " no longer a server operator",
                ) {
                    return Some((
                        PlayerActionOutcome::Confirmed,
                        format!("Confirmed: operator privileges were removed from {target_name}."),
                        body,
                    ));
                }
                if allow_playerless_rejections
                    && lower_body == "nothing changed. the player is not an operator"
                {
                    return Some((
                        PlayerActionOutcome::Rejected,
                        format!("{target_name} is not currently a server operator."),
                        body,
                    ));
                }
            }
            "kick" => {
                if starts_with_player_phrase(&lower_body, "kicked ", &lower_target, "") {
                    return Some((
                        PlayerActionOutcome::Confirmed,
                        format!("Confirmed: {target_name} was kicked from the server."),
                        body,
                    ));
                }
                if allow_playerless_rejections && lower_body == "no player was found" {
                    return Some((
                        PlayerActionOutcome::Rejected,
                        format!("Could not kick {target_name}: player was no longer online when PaperMC processed the command."),
                        body,
                    ));
                }
            }
            "ban" => {
                if starts_with_player_phrase(&lower_body, "banned ", &lower_target, "") {
                    return Some((
                        PlayerActionOutcome::Confirmed,
                        format!("Confirmed: {target_name} was banned from the server."),
                        body,
                    ));
                }
                if allow_playerless_rejections
                    && lower_body == "nothing changed. the player is already banned"
                {
                    return Some((
                        PlayerActionOutcome::Rejected,
                        format!("{target_name} is already banned."),
                        body,
                    ));
                }
                if allow_playerless_rejections && lower_body == "that player does not exist" {
                    return Some((
                        PlayerActionOutcome::Rejected,
                        format!("PaperMC reported that player '{target_name}' does not exist."),
                        body,
                    ));
                }
            }
            "unban" => {
                if starts_with_player_phrase(&lower_body, "unbanned ", &lower_target, "") {
                    return Some((
                        PlayerActionOutcome::Confirmed,
                        format!("Confirmed: {target_name} was unbanned (pardoned)."),
                        body,
                    ));
                }
                if allow_playerless_rejections
                    && (lower_body == "nothing changed. the player isn't banned"
                        || lower_body == "nothing changed. the player is not banned")
                {
                    return Some((
                        PlayerActionOutcome::Rejected,
                        format!("{target_name} is not currently banned."),
                        body,
                    ));
                }
            }
            _ => {}
        }
    }
    None
}

fn send_and_confirm_live_command(
    pm: &ServerProcessManager,
    valid_id: &str,
    expected_run_id: Option<u64>,
    action_tag: &str,
    target_name: &str,
    command: &str,
    timeout_ms: u64,
) -> AppResult<(u64, PlayerActionOutcome, String, Option<String>)> {
    let inst_lock = live_coordinator().instance_lock(valid_id);
    let _cmd_guard = inst_lock.try_lock().map_err(|_| {
        AppError::InvalidInput(
            "Another live player command is currently in flight on this server. Wait for it to finish before submitting another command."
                .to_string(),
        )
    })?;

    let Some((run_id, status, before_seq, accepting)) = pm.get_console_cursor_snapshot(valid_id)
    else {
        return Err(AppError::InvalidInput(
            "Server instance is not currently running. Wait for it to start or manage offline files while stopped."
                .to_string(),
        ));
    };
    if status != InstanceLifecycleState::Running {
        return Err(AppError::InvalidInput(format!(
            "Live player commands require the server to be fully Running (current state: {status:?})."
        )));
    }
    if !accepting {
        return Err(AppError::InvalidInput(
            "The server input pipe is closed or stopping and cannot accept player commands."
                .to_string(),
        ));
    }
    if let Some(req_run_id) = expected_run_id {
        if req_run_id != run_id {
            return Err(AppError::InvalidInput(
                "The server restarted or changed run session. Refresh player administration and try again."
                    .to_string(),
            ));
        }
    }

    let allow_playerless =
        !live_coordinator().has_recent_timeout(valid_id, run_id, current_epoch_ms());
    let send_res = pm.send_server_command(valid_id, command, Some(run_id))?;
    let active_run_id = send_res.run_id;

    if timeout_ms == 0 {
        return Ok((
            active_run_id,
            PlayerActionOutcome::Submitted,
            format!("Command submitted to PaperMC console for {target_name}. Execution confirmation was not waited for."),
            None,
        ));
    }

    let deadline = Instant::now() + Duration::from_millis(timeout_ms);
    while Instant::now() < deadline {
        thread::sleep(Duration::from_millis(POLL_INTERVAL_MS));
        let Some((cur_status, lines, cur_accepting)) =
            pm.read_console_lines_after(valid_id, active_run_id, before_seq)
        else {
            live_coordinator().record_timeout(valid_id, active_run_id, current_epoch_ms());
            return Ok((
                active_run_id,
                PlayerActionOutcome::UnknownTimeout,
                format!("Command was submitted for {target_name}, but the server run session changed before confirmation arrived."),
                None,
            ));
        };
        if let Some((outcome, msg, evidence)) =
            match_command_feedback_with_policy(action_tag, target_name, &lines, allow_playerless)
        {
            return Ok((active_run_id, outcome, msg, Some(evidence)));
        }
        if cur_status != InstanceLifecycleState::Running || !cur_accepting {
            live_coordinator().record_timeout(valid_id, active_run_id, current_epoch_ms());
            return Ok((
                active_run_id,
                PlayerActionOutcome::UnknownTimeout,
                format!("Command was submitted for {target_name}, but the server exited, began stopping, or closed stdin before confirmation appeared."),
                None,
            ));
        }
    }

    live_coordinator().record_timeout(valid_id, active_run_id, current_epoch_ms());
    Ok((
        active_run_id,
        PlayerActionOutcome::UnknownTimeout,
        format!("Command was submitted for {target_name}, but PaperMC did not emit a recognized confirmation within {timeout_ms}ms. Refresh player administration or check the Server Console before retrying."),
        None,
    ))
}

#[allow(clippy::type_complexity)]
fn query_online_players_internal(
    pm: &ServerProcessManager,
    valid_id: &str,
    expected_run_id: Option<u64>,
    timeout_ms: u64,
    issue_command: bool,
) -> AppResult<(
    OnlineQueryStatus,
    Option<u32>,
    Option<u32>,
    Vec<(String, Option<String>)>,
    String,
    Option<String>,
)> {
    let Some((run_id, status, _initial_seq, _initial_accepting)) =
        pm.get_console_cursor_snapshot(valid_id)
    else {
        return Ok((
            OnlineQueryStatus::ServerNotRunning,
            None,
            None,
            Vec::new(),
            "Server is not running. Start this PaperMC instance to inspect online players."
                .to_string(),
            None,
        ));
    };
    if status != InstanceLifecycleState::Running {
        let msg = match status {
            InstanceLifecycleState::Starting => {
                "Server is still starting up. Online player list becomes available once PaperMC is ready."
            }
            InstanceLifecycleState::Stopping => {
                "Server is stopping and cannot query online players right now."
            }
            InstanceLifecycleState::Failed => {
                "Server process failed. Start the server again to query online players."
            }
            _ => "Server is not running. Start this PaperMC instance to inspect online players.",
        };
        return Ok((
            OnlineQueryStatus::ServerNotRunning,
            None,
            None,
            Vec::new(),
            msg.to_string(),
            None,
        ));
    }
    if let Some(req_run_id) = expected_run_id {
        if req_run_id != run_id {
            return Err(AppError::InvalidInput(
                "The server restarted or changed run session. Refresh player administration before querying online players."
                    .to_string(),
            ));
        }
    }
    if !issue_command {
        // Passive inspection: scan existing Stdout console buffer for most recent `list` response.
        if let Some((_st, lines, _acc)) = pm.read_console_lines_after(valid_id, run_id, 0) {
            for line in lines.iter().rev() {
                if line.stream != ConsoleStreamKind::Stdout {
                    continue;
                }
                if let Some((online_count, max_players, players)) =
                    parse_online_list_response(&line.line)
                {
                    let st = if online_count == 0 {
                        OnlineQueryStatus::NoPlayersOnline
                    } else {
                        OnlineQueryStatus::Stale
                    };
                    let msg = if online_count == 0 {
                        format!("Last observed console report showed 0 / {max_players} players online. Click Refresh Online to run a fresh check.")
                    } else {
                        format!("Showing last observed console report ({online_count} / {max_players}). Click Refresh Online for live status.")
                    };
                    return Ok((
                        st,
                        Some(online_count),
                        Some(max_players),
                        players,
                        msg,
                        Some(strip_ansi_and_log_prefix(&line.line)),
                    ));
                }
            }
        }
        return Ok((
            OnlineQueryStatus::Unavailable,
            None,
            None,
            Vec::new(),
            "No online player query has been run for this session yet. Click Refresh Online to query PaperMC via the managed console."
                .to_string(),
            None,
        ));
    }

    let inst_lock = live_coordinator().instance_lock(valid_id);
    let _cmd_guard = match inst_lock.try_lock() {
        Ok(g) => g,
        Err(_) => {
            return Ok((
                OnlineQueryStatus::Unavailable,
                None,
                None,
                Vec::new(),
                "Another live player command is currently in flight on this server. Try refreshing online players again in a moment."
                    .to_string(),
                None,
            ));
        }
    };

    let Some((run_id, status, before_seq, accepting)) = pm.get_console_cursor_snapshot(valid_id)
    else {
        return Ok((
            OnlineQueryStatus::ServerNotRunning,
            None,
            None,
            Vec::new(),
            "Server is not running. Start this PaperMC instance to inspect online players."
                .to_string(),
            None,
        ));
    };
    if status != InstanceLifecycleState::Running {
        return Ok((
            OnlineQueryStatus::ServerNotRunning,
            None,
            None,
            Vec::new(),
            "Server is no longer running. Start this PaperMC instance to inspect online players."
                .to_string(),
            None,
        ));
    }
    if let Some(req_run_id) = expected_run_id {
        if req_run_id != run_id {
            return Err(AppError::InvalidInput(
                "The server restarted or changed run session. Refresh player administration before querying online players."
                    .to_string(),
            ));
        }
    }
    if !accepting {
        return Ok((
            OnlineQueryStatus::Unavailable,
            None,
            None,
            Vec::new(),
            "The server input pipe is unavailable or closed. Refresh server status before querying players."
                .to_string(),
            None,
        ));
    }

    if let Err(err) = pm.send_server_command(valid_id, "list uuids", Some(run_id)) {
        return Ok((
            OnlineQueryStatus::Unavailable,
            None,
            None,
            Vec::new(),
            format!("Could not send player list query to server stdin ({err})."),
            None,
        ));
    }

    let deadline = Instant::now() + Duration::from_millis(timeout_ms);
    while Instant::now() < deadline {
        thread::sleep(Duration::from_millis(POLL_INTERVAL_MS));
        let Some((cur_status, lines, cur_acc)) =
            pm.read_console_lines_after(valid_id, run_id, before_seq)
        else {
            return Ok((
                OnlineQueryStatus::Unavailable,
                None,
                None,
                Vec::new(),
                "Server run session changed while waiting for the online player list.".to_string(),
                None,
            ));
        };
        for line in lines.iter().rev() {
            if line.stream != ConsoleStreamKind::Stdout {
                continue;
            }
            if let Some((online_count, max_players, players)) =
                parse_online_list_response(&line.line)
            {
                let st = if online_count == 0 && players.is_empty() {
                    OnlineQueryStatus::NoPlayersOnline
                } else {
                    OnlineQueryStatus::Refreshed
                };
                let msg = if online_count == 0 {
                    format!("0 of {max_players} players currently online.")
                } else {
                    format!(
                        "Refreshed online list: {online_count} of {max_players} players online."
                    )
                };
                return Ok((
                    st,
                    Some(online_count),
                    Some(max_players),
                    players,
                    msg,
                    Some(strip_ansi_and_log_prefix(&line.line)),
                ));
            }
        }
        if cur_status != InstanceLifecycleState::Running || !cur_acc {
            return Ok((
                OnlineQueryStatus::Unavailable,
                None,
                None,
                Vec::new(),
                "Server stopped or closed stdin before replying to the online player query."
                    .to_string(),
                None,
            ));
        }
    }

    Ok((
        OnlineQueryStatus::Timeout,
        None,
        None,
        Vec::new(),
        format!("Timed out waiting for PaperMC to respond to 'list uuids' within {timeout_ms}ms. Check Server Console for live output."),
        None,
    ))
}

pub fn get_player_admin_snapshot_in_dir(
    base_data_dir: &Path,
    instance_id: &str,
    pm: &ServerProcessManager,
    refresh_online: bool,
) -> AppResult<PlayerAdminSnapshot> {
    let (valid_id, _canonical_instance_dir, server_dir) =
        resolve_server_dir_checked(base_data_dir, instance_id)?;

    let (lifecycle_state, run_id, stdin_available) = match pm.get_console_cursor_snapshot(&valid_id)
    {
        Some((r, st, _seq, acc)) => (
            st,
            Some(r),
            acc && matches!(
                st,
                InstanceLifecycleState::Starting | InstanceLifecycleState::Running
            ),
        ),
        None => (InstanceLifecycleState::Stopped, None, false),
    };
    let process_running = matches!(
        lifecycle_state,
        InstanceLifecycleState::Starting
            | InstanceLifecycleState::Running
            | InstanceLifecycleState::Stopping
    );

    let (online_status, online_count, max_players, online_raw, online_msg, online_evidence) =
        query_online_players_internal(
            pm,
            &valid_id,
            None,
            ONLINE_QUERY_TIMEOUT_MS,
            refresh_online && lifecycle_state == InstanceLifecycleState::Running,
        )?;

    let wl_loaded = load_json_array_safely(&server_dir, "whitelist.json");
    let ops_loaded = load_json_array_safely(&server_dir, "ops.json");
    let bans_loaded = load_json_array_safely(&server_dir, "banned-players.json");
    let known_uuids = collect_known_uuid_map(&server_dir);

    let mut wl_set: HashMap<String, bool> = HashMap::new();
    let mut op_set: HashMap<String, bool> = HashMap::new();
    let mut ban_set: HashMap<String, bool> = HashMap::new();

    if let LoadedJsonArray::Valid { ref items, .. } = wl_loaded {
        for item in items {
            if let Some(name) = entry_name(item) {
                wl_set.insert(name.to_ascii_lowercase(), true);
            }
        }
    }
    if let LoadedJsonArray::Valid { ref items, .. } = ops_loaded {
        for item in items {
            if let Some(name) = entry_name(item) {
                op_set.insert(name.to_ascii_lowercase(), true);
            }
        }
    }
    if let LoadedJsonArray::Valid { ref items, .. } = bans_loaded {
        for item in items {
            if let Some(name) = entry_name(item) {
                ban_set.insert(name.to_ascii_lowercase(), true);
            }
        }
    }

    let online_known = matches!(
        online_status,
        OnlineQueryStatus::Refreshed
            | OnlineQueryStatus::NoPlayersOnline
            | OnlineQueryStatus::Stale
    );
    let online_set: HashMap<String, bool> = online_raw
        .iter()
        .map(|(n, _)| (n.to_ascii_lowercase(), true))
        .collect();

    let (history, history_available, history_note) = parse_player_history(
        base_data_dir,
        &valid_id,
        &server_dir,
        &op_set,
        &wl_set,
        &ban_set,
    );

    let history_lookup: HashMap<String, &PlayerHistoryEntry> = history
        .iter()
        .map(|h| (h.name.to_ascii_lowercase(), h))
        .collect();

    let online_players: Vec<OnlinePlayerEntry> = online_raw
        .into_iter()
        .map(|(name, raw_uuid)| {
            let key = name.to_ascii_lowercase();
            let resolved_uuid = raw_uuid.or_else(|| known_uuids.get(&key).map(|(_, u)| u.clone()));
            let hist = history_lookup.get(&key);
            OnlinePlayerEntry {
                name,
                uuid: resolved_uuid,
                is_op: *op_set.get(&key).unwrap_or(&false),
                is_whitelisted: *wl_set.get(&key).unwrap_or(&false),
                is_banned: *ban_set.get(&key).unwrap_or(&false),
                last_observed_event: hist.map(|h| h.last_event.clone()),
                last_observed_time: hist.and_then(|h| h.last_event_time.clone()),
            }
        })
        .collect();

    let whitelist = match wl_loaded {
        LoadedJsonArray::Missing => PermissionFileState {
            file_name: "whitelist.json".to_string(),
            status: PermissionFileStatus::Missing,
            sha256: Some(MISSING_FILE_SENTINEL.to_string()),
            entry_count: Some(0),
            error_message: None,
            entries: Vec::new(),
        },
        LoadedJsonArray::Valid { sha256, items, .. } => {
            let entries: Vec<WhitelistPlayerEntry> = items
                .iter()
                .filter_map(|v| {
                    let name = entry_name(v)?;
                    let key = name.to_ascii_lowercase();
                    Some(WhitelistPlayerEntry {
                        name,
                        uuid: entry_uuid(v),
                        is_online: if online_known {
                            Some(*online_set.get(&key).unwrap_or(&false))
                        } else {
                            None
                        },
                        is_op: *op_set.get(&key).unwrap_or(&false),
                        is_banned: *ban_set.get(&key).unwrap_or(&false),
                    })
                })
                .collect();
            PermissionFileState {
                file_name: "whitelist.json".to_string(),
                status: PermissionFileStatus::Valid,
                sha256: Some(sha256),
                entry_count: Some(entries.len() as u32),
                error_message: None,
                entries,
            }
        }
        LoadedJsonArray::Error { status, message } => PermissionFileState {
            file_name: "whitelist.json".to_string(),
            status,
            sha256: None,
            entry_count: None,
            error_message: Some(message),
            entries: Vec::new(),
        },
    };

    let operators = match ops_loaded {
        LoadedJsonArray::Missing => PermissionFileState {
            file_name: "ops.json".to_string(),
            status: PermissionFileStatus::Missing,
            sha256: Some(MISSING_FILE_SENTINEL.to_string()),
            entry_count: Some(0),
            error_message: None,
            entries: Vec::new(),
        },
        LoadedJsonArray::Valid { sha256, items, .. } => {
            let entries: Vec<OperatorPlayerEntry> = items
                .iter()
                .filter_map(|v| {
                    let name = entry_name(v)?;
                    let key = name.to_ascii_lowercase();
                    let level = v
                        .as_object()
                        .and_then(|o| o.get("level"))
                        .and_then(|x| x.as_u64())
                        .map(|x| x as u32);
                    let bypass = v
                        .as_object()
                        .and_then(|o| o.get("bypassesPlayerLimit"))
                        .and_then(|x| x.as_bool());
                    Some(OperatorPlayerEntry {
                        name,
                        uuid: entry_uuid(v),
                        level,
                        bypasses_player_limit: bypass,
                        is_online: if online_known {
                            Some(*online_set.get(&key).unwrap_or(&false))
                        } else {
                            None
                        },
                        is_whitelisted: *wl_set.get(&key).unwrap_or(&false),
                        is_banned: *ban_set.get(&key).unwrap_or(&false),
                    })
                })
                .collect();
            PermissionFileState {
                file_name: "ops.json".to_string(),
                status: PermissionFileStatus::Valid,
                sha256: Some(sha256),
                entry_count: Some(entries.len() as u32),
                error_message: None,
                entries,
            }
        }
        LoadedJsonArray::Error { status, message } => PermissionFileState {
            file_name: "ops.json".to_string(),
            status,
            sha256: None,
            entry_count: None,
            error_message: Some(message),
            entries: Vec::new(),
        },
    };

    let bans = match bans_loaded {
        LoadedJsonArray::Missing => PermissionFileState {
            file_name: "banned-players.json".to_string(),
            status: PermissionFileStatus::Missing,
            sha256: Some(MISSING_FILE_SENTINEL.to_string()),
            entry_count: Some(0),
            error_message: None,
            entries: Vec::new(),
        },
        LoadedJsonArray::Valid { sha256, items, .. } => {
            let entries: Vec<BannedPlayerEntry> = items
                .iter()
                .filter_map(|v| {
                    let name = entry_name(v)?;
                    let key = name.to_ascii_lowercase();
                    Some(BannedPlayerEntry {
                        name,
                        uuid: entry_uuid(v),
                        created: entry_str(v, "created"),
                        source: entry_str(v, "source"),
                        expires: entry_str(v, "expires"),
                        reason: entry_str(v, "reason"),
                        is_online: if online_known {
                            Some(*online_set.get(&key).unwrap_or(&false))
                        } else {
                            None
                        },
                        is_whitelisted: *wl_set.get(&key).unwrap_or(&false),
                        is_op: *op_set.get(&key).unwrap_or(&false),
                    })
                })
                .collect();
            PermissionFileState {
                file_name: "banned-players.json".to_string(),
                status: PermissionFileStatus::Valid,
                sha256: Some(sha256),
                entry_count: Some(entries.len() as u32),
                error_message: None,
                entries,
            }
        }
        LoadedJsonArray::Error { status, message } => PermissionFileState {
            file_name: "banned-players.json".to_string(),
            status,
            sha256: None,
            entry_count: None,
            error_message: Some(message),
            entries: Vec::new(),
        },
    };

    let server_dir_exists = server_dir.exists();
    let offline_editing_supported = !process_running && server_dir_exists;
    let offline_editing_note = if process_running {
        "Live mode: permission files are never edited directly while the server process is active. Actions run as validated PaperMC console commands."
            .to_string()
    } else if server_dir_exists {
        "Offline mode: server is stopped. Adding players requires a verified local UUID (from usercache or existing files) or an explicit UUID. Every write creates a verified backup first."
            .to_string()
    } else {
        "Server directory has not been initialized yet. Initialize or start PaperMC once before editing permission files."
            .to_string()
    };

    Ok(PlayerAdminSnapshot {
        instance_id: valid_id,
        lifecycle_state,
        process_running,
        run_id,
        stdin_available,
        server_dir_exists,
        offline_editing_supported,
        offline_editing_note,
        online: OnlinePlayersState {
            status: online_status,
            online_count,
            max_players,
            players: online_players,
            checked_at_epoch_ms: current_epoch_ms(),
            message: online_msg,
            raw_evidence_line: online_evidence,
        },
        whitelist,
        operators,
        bans,
        history,
        history_available,
        history_note,
        known_uuid_count: known_uuids.len() as u32,
        fetched_at_epoch_ms: current_epoch_ms(),
    })
}

pub fn query_online_players_in_dir(
    base_data_dir: &Path,
    input: QueryOnlinePlayersInput,
    pm: &ServerProcessManager,
) -> AppResult<PlayerAdminSnapshot> {
    let (valid_id, _, _) = resolve_server_dir_checked(base_data_dir, &input.instance_id)?;
    let _ = query_online_players_internal(
        pm,
        &valid_id,
        input.expected_run_id,
        ONLINE_QUERY_TIMEOUT_MS,
        true,
    )?;
    get_player_admin_snapshot_in_dir(base_data_dir, &valid_id, pm, false)
}

pub fn manage_whitelist_in_dir(
    base_data_dir: &Path,
    input: ManageWhitelistInput,
    pm: &ServerProcessManager,
) -> AppResult<PlayerActionResult> {
    if !input.user_confirmed {
        return Err(AppError::InvalidInput(
            "Explicit confirmation is required before changing the server whitelist.".to_string(),
        ));
    }
    let valid_name = validate_player_name(&input.player_name)?;
    let (valid_id, canonical_instance_dir, server_dir) =
        resolve_server_dir_checked(base_data_dir, &input.instance_id)?;

    if pm.is_instance_active(&valid_id) {
        let (cmd, action_tag, action_label) = match input.action {
            WhitelistActionKind::Add => (
                format!("whitelist add {valid_name}"),
                "whitelist_add",
                "whitelist_add",
            ),
            WhitelistActionKind::Remove => (
                format!("whitelist remove {valid_name}"),
                "whitelist_remove",
                "whitelist_remove",
            ),
        };
        let (run_id, outcome, message, evidence_line) = send_and_confirm_live_command(
            pm,
            &valid_id,
            input.expected_run_id,
            action_tag,
            &valid_name,
            &cmd,
            COMMAND_CONFIRM_TIMEOUT_MS,
        )?;
        let snapshot = get_player_admin_snapshot_in_dir(base_data_dir, &valid_id, pm, false)?;
        return Ok(PlayerActionResult {
            instance_id: valid_id,
            run_id: Some(run_id),
            action: action_label.to_string(),
            target_name: valid_name,
            target_uuid: None,
            outcome,
            message,
            backup_path: None,
            evidence_line,
            executed_via: "live_console".to_string(),
            snapshot,
        });
    }

    // Offline safe JSON editing (only while stopped).
    let _guard = player_io_lock().lock().unwrap_or_else(|p| p.into_inner());
    if pm.is_instance_active(&valid_id) {
        return Err(AppError::InvalidInput(
            "Server started while preparing offline whitelist update. Refresh and run it live."
                .to_string(),
        ));
    }
    let (loaded_sha, mut items) = match load_json_array_safely(&server_dir, "whitelist.json") {
        LoadedJsonArray::Missing => (MISSING_FILE_SENTINEL.to_string(), Vec::new()),
        LoadedJsonArray::Valid { sha256, items } => (sha256, items),
        LoadedJsonArray::Error { message, .. } => return Err(AppError::InvalidInput(message)),
    };
    let lower_target = valid_name.to_ascii_lowercase();

    let (target_uuid, message, action_label) = match input.action {
        WhitelistActionKind::Add => {
            if items.iter().any(|v| {
                entry_name(v).map(|n| n.to_ascii_lowercase()) == Some(lower_target.clone())
            }) {
                return Err(AppError::InvalidInput(format!(
                    "{valid_name} is already on the whitelist. No changes were made."
                )));
            }
            let uuid =
                resolve_offline_uuid(&server_dir, &valid_name, input.player_uuid.as_deref())?;
            if items
                .iter()
                .any(|v| entry_uuid(v).as_deref() == Some(uuid.as_str()))
            {
                return Err(AppError::InvalidInput(format!(
                    "An entry with UUID {uuid} is already on the whitelist. No changes were made."
                )));
            }
            let mut obj = Map::new();
            obj.insert("uuid".to_string(), Value::String(uuid.clone()));
            obj.insert("name".to_string(), Value::String(valid_name.clone()));
            items.push(Value::Object(obj));
            (
                Some(uuid),
                format!("Added {valid_name} to whitelist.json offline (backup verified). Note: being whitelisted does not mean the player is online."),
                "whitelist_add",
            )
        }
        WhitelistActionKind::Remove => {
            let expected_uuid = input
                .player_uuid
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(validate_player_uuid)
                .transpose()?;
            let mut matched_idx = None;
            for (idx, v) in items.iter().enumerate() {
                let name_matches =
                    entry_name(v).map(|n| n.to_ascii_lowercase()) == Some(lower_target.clone());
                if name_matches {
                    if let Some(ref req_uuid) = expected_uuid {
                        if let Some(found_uuid) = entry_uuid(v) {
                            if found_uuid != *req_uuid {
                                return Err(AppError::InvalidInput(format!(
                                    "Whitelist entry for '{valid_name}' has a different UUID ({found_uuid}) than requested ({req_uuid}). No changes were made."
                                )));
                            }
                        }
                    }
                    matched_idx = Some(idx);
                    break;
                }
            }
            let Some(idx) = matched_idx else {
                return Err(AppError::InvalidInput(format!(
                    "{valid_name} was not found on the whitelist. No changes were made."
                )));
            };
            let removed = items.remove(idx);
            (
                entry_uuid(&removed),
                format!("Removed {valid_name} from whitelist.json offline (backup verified)."),
                "whitelist_remove",
            )
        }
    };

    let effective_expected = input
        .expected_file_sha256
        .as_deref()
        .unwrap_or(loaded_sha.as_str());
    let (_new_sha, backup_path) = write_json_array_offline_safely(
        &canonical_instance_dir,
        &server_dir,
        "whitelist.json",
        Some(effective_expected),
        &items,
    )?;
    let snapshot = get_player_admin_snapshot_in_dir(base_data_dir, &valid_id, pm, false)?;
    Ok(PlayerActionResult {
        instance_id: valid_id,
        run_id: None,
        action: action_label.to_string(),
        target_name: valid_name,
        target_uuid,
        outcome: PlayerActionOutcome::AppliedOffline,
        message,
        backup_path,
        evidence_line: None,
        executed_via: "offline_json".to_string(),
        snapshot,
    })
}

pub fn manage_operator_in_dir(
    base_data_dir: &Path,
    input: ManageOperatorInput,
    pm: &ServerProcessManager,
) -> AppResult<PlayerActionResult> {
    if !input.user_confirmed {
        return Err(AppError::InvalidInput(
            "Explicit confirmation is required before granting or removing operator privileges."
                .to_string(),
        ));
    }
    let valid_name = validate_player_name(&input.player_name)?;
    let (valid_id, canonical_instance_dir, server_dir) =
        resolve_server_dir_checked(base_data_dir, &input.instance_id)?;

    if pm.is_instance_active(&valid_id) {
        let (cmd, action_tag, action_label) = match input.action {
            OperatorActionKind::Grant => (format!("op {valid_name}"), "op_grant", "op_grant"),
            OperatorActionKind::Revoke => (format!("deop {valid_name}"), "op_revoke", "op_revoke"),
        };
        let (run_id, outcome, message, evidence_line) = send_and_confirm_live_command(
            pm,
            &valid_id,
            input.expected_run_id,
            action_tag,
            &valid_name,
            &cmd,
            COMMAND_CONFIRM_TIMEOUT_MS,
        )?;
        let snapshot = get_player_admin_snapshot_in_dir(base_data_dir, &valid_id, pm, false)?;
        return Ok(PlayerActionResult {
            instance_id: valid_id,
            run_id: Some(run_id),
            action: action_label.to_string(),
            target_name: valid_name,
            target_uuid: None,
            outcome,
            message,
            backup_path: None,
            evidence_line,
            executed_via: "live_console".to_string(),
            snapshot,
        });
    }

    let _guard = player_io_lock().lock().unwrap_or_else(|p| p.into_inner());
    if pm.is_instance_active(&valid_id) {
        return Err(AppError::InvalidInput(
            "Server started while preparing offline operator update. Refresh and run it live."
                .to_string(),
        ));
    }
    let (loaded_sha, mut items) = match load_json_array_safely(&server_dir, "ops.json") {
        LoadedJsonArray::Missing => (MISSING_FILE_SENTINEL.to_string(), Vec::new()),
        LoadedJsonArray::Valid { sha256, items } => (sha256, items),
        LoadedJsonArray::Error { message, .. } => return Err(AppError::InvalidInput(message)),
    };
    let lower_target = valid_name.to_ascii_lowercase();

    let (target_uuid, message, action_label) = match input.action {
        OperatorActionKind::Grant => {
            if items.iter().any(|v| {
                entry_name(v).map(|n| n.to_ascii_lowercase()) == Some(lower_target.clone())
            }) {
                return Err(AppError::InvalidInput(format!(
                    "{valid_name} is already an operator in ops.json. No changes were made."
                )));
            }
            let uuid =
                resolve_offline_uuid(&server_dir, &valid_name, input.player_uuid.as_deref())?;
            if items
                .iter()
                .any(|v| entry_uuid(v).as_deref() == Some(uuid.as_str()))
            {
                return Err(AppError::InvalidInput(format!(
                    "An operator with UUID {uuid} already exists in ops.json. No changes were made."
                )));
            }
            let mut obj = Map::new();
            obj.insert("uuid".to_string(), Value::String(uuid.clone()));
            obj.insert("name".to_string(), Value::String(valid_name.clone()));
            obj.insert(
                "level".to_string(),
                Value::Number(serde_json::Number::from(4)),
            );
            obj.insert("bypassesPlayerLimit".to_string(), Value::Bool(false));
            items.push(Value::Object(obj));
            (
                Some(uuid),
                format!("Granted operator (OP level 4) to {valid_name} in ops.json offline (backup verified)."),
                "op_grant",
            )
        }
        OperatorActionKind::Revoke => {
            let expected_uuid = input
                .player_uuid
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(validate_player_uuid)
                .transpose()?;
            let mut matched_idx = None;
            for (idx, v) in items.iter().enumerate() {
                let name_matches =
                    entry_name(v).map(|n| n.to_ascii_lowercase()) == Some(lower_target.clone());
                if name_matches {
                    if let Some(ref req_uuid) = expected_uuid {
                        if let Some(found_uuid) = entry_uuid(v) {
                            if found_uuid != *req_uuid {
                                return Err(AppError::InvalidInput(format!(
                                    "Operator entry for '{valid_name}' has a different UUID ({found_uuid}) than requested ({req_uuid}). No changes were made."
                                )));
                            }
                        }
                    }
                    matched_idx = Some(idx);
                    break;
                }
            }
            let Some(idx) = matched_idx else {
                return Err(AppError::InvalidInput(format!(
                    "{valid_name} is not currently an operator in ops.json. No changes were made."
                )));
            };
            let removed = items.remove(idx);
            (
                entry_uuid(&removed),
                format!("Removed operator (OP) privileges from {valid_name} in ops.json offline (backup verified)."),
                "op_revoke",
            )
        }
    };

    let effective_expected = input
        .expected_file_sha256
        .as_deref()
        .unwrap_or(loaded_sha.as_str());
    let (_new_sha, backup_path) = write_json_array_offline_safely(
        &canonical_instance_dir,
        &server_dir,
        "ops.json",
        Some(effective_expected),
        &items,
    )?;
    let snapshot = get_player_admin_snapshot_in_dir(base_data_dir, &valid_id, pm, false)?;
    Ok(PlayerActionResult {
        instance_id: valid_id,
        run_id: None,
        action: action_label.to_string(),
        target_name: valid_name,
        target_uuid,
        outcome: PlayerActionOutcome::AppliedOffline,
        message,
        backup_path,
        evidence_line: None,
        executed_via: "offline_json".to_string(),
        snapshot,
    })
}

pub fn kick_online_player_in_dir(
    base_data_dir: &Path,
    input: KickOnlinePlayerInput,
    pm: &ServerProcessManager,
) -> AppResult<PlayerActionResult> {
    if !input.user_confirmed {
        return Err(AppError::InvalidInput(
            "Explicit confirmation is required before kicking a player.".to_string(),
        ));
    }
    let valid_name = validate_player_name(&input.player_name)?;
    let valid_reason = validate_action_reason(input.reason.as_deref())?;
    let (valid_id, _, _) = resolve_server_dir_checked(base_data_dir, &input.instance_id)?;

    let cmd = match valid_reason {
        Some(ref r) => format!("kick {valid_name} {r}"),
        None => format!("kick {valid_name}"),
    };
    let (run_id, outcome, message, evidence_line) = send_and_confirm_live_command(
        pm,
        &valid_id,
        input.expected_run_id,
        "kick",
        &valid_name,
        &cmd,
        COMMAND_CONFIRM_TIMEOUT_MS,
    )?;
    let snapshot = get_player_admin_snapshot_in_dir(base_data_dir, &valid_id, pm, false)?;
    Ok(PlayerActionResult {
        instance_id: valid_id,
        run_id: Some(run_id),
        action: "kick".to_string(),
        target_name: valid_name,
        target_uuid: None,
        outcome,
        message,
        backup_path: None,
        evidence_line,
        executed_via: "live_console".to_string(),
        snapshot,
    })
}

pub fn manage_player_ban_in_dir(
    base_data_dir: &Path,
    input: ManagePlayerBanInput,
    pm: &ServerProcessManager,
) -> AppResult<PlayerActionResult> {
    if !input.user_confirmed {
        return Err(AppError::InvalidInput(
            "Explicit confirmation is required before banning or unbanning a player.".to_string(),
        ));
    }
    let valid_name = validate_player_name(&input.player_name)?;
    let valid_reason = validate_action_reason(input.reason.as_deref())?;
    let (valid_id, canonical_instance_dir, server_dir) =
        resolve_server_dir_checked(base_data_dir, &input.instance_id)?;

    if pm.is_instance_active(&valid_id) {
        let (cmd, action_tag, action_label) = match input.action {
            BanActionKind::Ban => {
                let c = match valid_reason {
                    Some(ref r) => format!("ban {valid_name} {r}"),
                    None => format!("ban {valid_name}"),
                };
                (c, "ban", "ban")
            }
            BanActionKind::Unban => (format!("pardon {valid_name}"), "unban", "unban"),
        };
        let (run_id, outcome, message, evidence_line) = send_and_confirm_live_command(
            pm,
            &valid_id,
            input.expected_run_id,
            action_tag,
            &valid_name,
            &cmd,
            COMMAND_CONFIRM_TIMEOUT_MS,
        )?;
        let snapshot = get_player_admin_snapshot_in_dir(base_data_dir, &valid_id, pm, false)?;
        return Ok(PlayerActionResult {
            instance_id: valid_id,
            run_id: Some(run_id),
            action: action_label.to_string(),
            target_name: valid_name,
            target_uuid: None,
            outcome,
            message,
            backup_path: None,
            evidence_line,
            executed_via: "live_console".to_string(),
            snapshot,
        });
    }

    let _guard = player_io_lock().lock().unwrap_or_else(|p| p.into_inner());
    if pm.is_instance_active(&valid_id) {
        return Err(AppError::InvalidInput(
            "Server started while preparing offline ban list update. Refresh and run it live."
                .to_string(),
        ));
    }
    let (loaded_sha, mut items) = match load_json_array_safely(&server_dir, "banned-players.json") {
        LoadedJsonArray::Missing => (MISSING_FILE_SENTINEL.to_string(), Vec::new()),
        LoadedJsonArray::Valid { sha256, items } => (sha256, items),
        LoadedJsonArray::Error { message, .. } => return Err(AppError::InvalidInput(message)),
    };
    let lower_target = valid_name.to_ascii_lowercase();

    let (target_uuid, message, action_label) = match input.action {
        BanActionKind::Ban => {
            if items.iter().any(|v| {
                entry_name(v).map(|n| n.to_ascii_lowercase()) == Some(lower_target.clone())
            }) {
                return Err(AppError::InvalidInput(format!(
                    "{valid_name} is already banned in banned-players.json. No changes were made."
                )));
            }
            let uuid =
                resolve_offline_uuid(&server_dir, &valid_name, input.player_uuid.as_deref())?;
            if items
                .iter()
                .any(|v| entry_uuid(v).as_deref() == Some(uuid.as_str()))
            {
                return Err(AppError::InvalidInput(format!(
                    "A ban entry with UUID {uuid} already exists in banned-players.json. No changes were made."
                )));
            }
            let mut obj = Map::new();
            obj.insert("uuid".to_string(), Value::String(uuid.clone()));
            obj.insert("name".to_string(), Value::String(valid_name.clone()));
            obj.insert(
                "created".to_string(),
                Value::String(format_iso8601_utc_approx(current_epoch_ms())),
            );
            obj.insert(
                "source".to_string(),
                Value::String("SHADOW MC HOST".to_string()),
            );
            obj.insert("expires".to_string(), Value::String("forever".to_string()));
            obj.insert(
                "reason".to_string(),
                Value::String(valid_reason.unwrap_or_else(|| "Banned by an operator.".to_string())),
            );
            items.push(Value::Object(obj));
            (
                Some(uuid),
                format!("Banned {valid_name} in banned-players.json offline (backup verified)."),
                "ban",
            )
        }
        BanActionKind::Unban => {
            let expected_uuid = input
                .player_uuid
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(validate_player_uuid)
                .transpose()?;
            let mut matched_idx = None;
            for (idx, v) in items.iter().enumerate() {
                let name_matches =
                    entry_name(v).map(|n| n.to_ascii_lowercase()) == Some(lower_target.clone());
                if name_matches {
                    if let Some(ref req_uuid) = expected_uuid {
                        if let Some(found_uuid) = entry_uuid(v) {
                            if found_uuid != *req_uuid {
                                return Err(AppError::InvalidInput(format!(
                                    "Ban entry for '{valid_name}' has a different UUID ({found_uuid}) than requested ({req_uuid}). No changes were made."
                                )));
                            }
                        }
                    }
                    matched_idx = Some(idx);
                    break;
                }
            }
            let Some(idx) = matched_idx else {
                return Err(AppError::InvalidInput(format!(
                    "{valid_name} is not currently banned in banned-players.json. No changes were made."
                )));
            };
            let removed = items.remove(idx);
            (
                entry_uuid(&removed),
                format!("Unbanned {valid_name} in banned-players.json offline (backup verified)."),
                "unban",
            )
        }
    };

    let effective_expected = input
        .expected_file_sha256
        .as_deref()
        .unwrap_or(loaded_sha.as_str());
    let (_new_sha, backup_path) = write_json_array_offline_safely(
        &canonical_instance_dir,
        &server_dir,
        "banned-players.json",
        Some(effective_expected),
        &items,
    )?;
    let snapshot = get_player_admin_snapshot_in_dir(base_data_dir, &valid_id, pm, false)?;
    Ok(PlayerActionResult {
        instance_id: valid_id,
        run_id: None,
        action: action_label.to_string(),
        target_name: valid_name,
        target_uuid,
        outcome: PlayerActionOutcome::AppliedOffline,
        message,
        backup_path,
        evidence_line: None,
        executed_via: "offline_json".to_string(),
        snapshot,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    static TEST_INST_SEQ: AtomicU64 = AtomicU64::new(1);

    fn make_temp_instance(tag: &str) -> (PathBuf, String, PathBuf) {
        let seq = TEST_INST_SEQ.fetch_add(1, Ordering::Relaxed);
        let base = std::env::temp_dir().join(format!(
            "shadow_stage12_{tag}_{}_{}_{}",
            std::process::id(),
            current_epoch_ms(),
            seq
        ));
        let inst_id = format!("inst_195a_012_{:04}", (seq % 9000) + 1000);
        let server_dir = base.join("instances").join(&inst_id).join("server");
        fs::create_dir_all(&server_dir).unwrap();
        (base, inst_id, server_dir)
    }

    #[test]
    fn stage12_player_identity_and_reason_validation() {
        assert_eq!(validate_player_name("Steve_123").unwrap(), "Steve_123");
        assert!(validate_player_name("").is_err());
        assert!(validate_player_name("   ").is_err());
        assert!(validate_player_name("ab").is_err());
        assert!(validate_player_name("seventeen_chars__").is_err());
        assert!(validate_player_name("Steve\nstop").is_err());
        assert!(validate_player_name("Steve;op").is_err());
        assert!(validate_player_name("Steve ").is_err());
        assert!(validate_player_name("Steve\x07").is_err());

        let uuid = "550e8400-e29b-41d4-a716-446655440000";
        assert_eq!(validate_player_uuid(uuid).unwrap(), uuid);
        assert_eq!(
            validate_player_uuid("550E8400-E29B-41D4-A716-446655440000").unwrap(),
            uuid
        );
        assert!(validate_player_uuid("not-a-uuid").is_err());
        assert!(validate_player_uuid("550e8400e29b41d4a716446655440000").is_err());

        assert_eq!(validate_action_reason(None).unwrap(), None);
        assert_eq!(validate_action_reason(Some("   ")).unwrap(), None);
        assert_eq!(
            validate_action_reason(Some("Breaking rules")).unwrap(),
            Some("Breaking rules".to_string())
        );
        assert!(validate_action_reason(Some("bad\nstop")).is_err());
        assert!(validate_action_reason(Some("bad\u{202e}bidi")).is_err());
        assert!(validate_action_reason(Some(&"x".repeat(MAX_PLAYER_REASON_BYTES + 1))).is_err());
    }

    #[test]
    fn stage12_online_list_parsing_and_feedback_matching() {
        let zero = parse_online_list_response(
            "[12:00:00 INFO]: There are 0 of a max of 20 players online:",
        )
        .unwrap();
        assert_eq!(zero.0, 0);
        assert_eq!(zero.1, 20);
        assert!(zero.2.is_empty());

        let two = parse_online_list_response(
            "\x1b[32m[12:01:02 INFO]: There are 2 of a max of 20 players online: Steve (550e8400-e29b-41d4-a716-446655440000), Alex\x1b[0m",
        )
        .unwrap();
        assert_eq!(two.0, 2);
        assert_eq!(two.1, 20);
        assert_eq!(two.2.len(), 2);
        assert_eq!(two.2[0].0, "Steve");
        assert_eq!(
            two.2[0].1.as_deref(),
            Some("550e8400-e29b-41d4-a716-446655440000")
        );
        assert_eq!(two.2[1].0, "Alex");
        assert_eq!(two.2[1].1, None);
    }

    #[test]
    fn stage12_offline_whitelist_op_ban_preserve_fields_backup_and_reject_malformed() {
        let (base, inst_id, server_dir) = make_temp_instance("offline");
        let pm = ServerProcessManager::default();
        let uuid_steve = "550e8400-e29b-41d4-a716-446655440000";
        let uuid_alex = "660e8400-e29b-41d4-a716-446655440001";

        // Seed existing whitelist entry with an unknown field to verify preservation.
        fs::write(
            server_dir.join("whitelist.json"),
            serde_json::json!([
                { "uuid": uuid_steve, "name": "Steve", "customNote": "keep-me" }
            ])
            .to_string(),
        )
        .unwrap();

        // Seed usercache for Alex so offline UUID resolution succeeds without inventing one.
        fs::write(
            server_dir.join("usercache.json"),
            serde_json::json!([
                { "name": "Alex", "uuid": uuid_alex, "expiresOn": "2027-01-01 00:00:00 +0000" }
            ])
            .to_string(),
        )
        .unwrap();

        let snap0 = get_player_admin_snapshot_in_dir(&base, &inst_id, &pm, false).unwrap();
        assert_eq!(snap0.online.status, OnlineQueryStatus::ServerNotRunning);
        assert_eq!(snap0.whitelist.entries.len(), 1);
        let wl_sha = snap0.whitelist.sha256.clone().unwrap();

        // Unconfirmed mutation rejected.
        assert!(manage_whitelist_in_dir(
            &base,
            ManageWhitelistInput {
                instance_id: inst_id.clone(),
                action: WhitelistActionKind::Add,
                player_name: "Alex".to_string(),
                player_uuid: None,
                expected_run_id: None,
                expected_file_sha256: Some(wl_sha.clone()),
                user_confirmed: false,
            },
            &pm,
        )
        .is_err());

        // Add Alex offline -> preserves Steve and customNote + creates backup.
        let added = manage_whitelist_in_dir(
            &base,
            ManageWhitelistInput {
                instance_id: inst_id.clone(),
                action: WhitelistActionKind::Add,
                player_name: "Alex".to_string(),
                player_uuid: None,
                expected_run_id: None,
                expected_file_sha256: Some(wl_sha.clone()),
                user_confirmed: true,
            },
            &pm,
        )
        .unwrap();
        assert_eq!(added.outcome, PlayerActionOutcome::AppliedOffline);
        assert!(added.backup_path.is_some());

        let wl_raw: Value =
            serde_json::from_slice(&fs::read(server_dir.join("whitelist.json")).unwrap()).unwrap();
        assert_eq!(wl_raw.as_array().unwrap().len(), 2);
        assert_eq!(
            wl_raw[0].get("customNote").and_then(|v| v.as_str()),
            Some("keep-me")
        );

        // Stale SHA-256 rejected cleanly.
        assert!(manage_whitelist_in_dir(
            &base,
            ManageWhitelistInput {
                instance_id: inst_id.clone(),
                action: WhitelistActionKind::Remove,
                player_name: "Alex".to_string(),
                player_uuid: None,
                expected_run_id: None,
                expected_file_sha256: Some(wl_sha),
                user_confirmed: true,
            },
            &pm,
        )
        .is_err());

        // Malformed ops.json is never overwritten.
        fs::write(server_dir.join("ops.json"), b"{not json").unwrap();
        let snap_bad = get_player_admin_snapshot_in_dir(&base, &inst_id, &pm, false).unwrap();
        assert_eq!(snap_bad.operators.status, PermissionFileStatus::Malformed);
        assert!(manage_operator_in_dir(
            &base,
            ManageOperatorInput {
                instance_id: inst_id.clone(),
                action: OperatorActionKind::Grant,
                player_name: "Alex".to_string(),
                player_uuid: None,
                expected_run_id: None,
                expected_file_sha256: None,
                user_confirmed: true,
            },
            &pm,
        )
        .is_err());
        assert_eq!(fs::read(server_dir.join("ops.json")).unwrap(), b"{not json");

        // Ban and unban Alex offline.
        let banned = manage_player_ban_in_dir(
            &base,
            ManagePlayerBanInput {
                instance_id: inst_id.clone(),
                action: BanActionKind::Ban,
                player_name: "Alex".to_string(),
                player_uuid: None,
                reason: Some("Griefing".to_string()),
                expected_run_id: None,
                expected_file_sha256: Some(MISSING_FILE_SENTINEL.to_string()),
                user_confirmed: true,
            },
            &pm,
        )
        .unwrap();
        assert_eq!(banned.outcome, PlayerActionOutcome::AppliedOffline);
        assert_eq!(banned.snapshot.bans.entries.len(), 1);
        assert_eq!(
            banned.snapshot.bans.entries[0].reason.as_deref(),
            Some("Griefing")
        );

        let unbanned = manage_player_ban_in_dir(
            &base,
            ManagePlayerBanInput {
                instance_id: inst_id.clone(),
                action: BanActionKind::Unban,
                player_name: "Alex".to_string(),
                player_uuid: None,
                reason: None,
                expected_run_id: None,
                expected_file_sha256: banned.snapshot.bans.sha256.clone(),
                user_confirmed: true,
            },
            &pm,
        )
        .unwrap();
        assert_eq!(unbanned.snapshot.bans.entries.len(), 0);

        // Kick rejected honestly while server is stopped.
        assert!(kick_online_player_in_dir(
            &base,
            KickOnlinePlayerInput {
                instance_id: inst_id.clone(),
                player_name: "Alex".to_string(),
                reason: Some("Test".to_string()),
                expected_run_id: None,
                user_confirmed: true,
            },
            &pm,
        )
        .is_err());

        // Unknown player without local UUID rejected honestly offline (never invents UUID).
        assert!(manage_whitelist_in_dir(
            &base,
            ManageWhitelistInput {
                instance_id: inst_id.clone(),
                action: WhitelistActionKind::Add,
                player_name: "UnknownUser99".to_string(),
                player_uuid: None,
                expected_run_id: None,
                expected_file_sha256: None,
                user_confirmed: true,
            },
            &pm,
        )
        .is_err());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn stage12_feedback_matching_word_boundaries_and_c1_csi() {
        use crate::server_lifecycle::{ConsoleLogLine, ConsoleStreamKind};
        let mk = |line: &str| ConsoleLogLine {
            seq: 1,
            stream: ConsoleStreamKind::Stdout,
            line: line.to_string(),
            timestamp_epoch_ms: 0,
        };

        // Prefix collision must NOT confirm kicking/banning "Steve" when output names "SteveJr".
        assert!(match_command_feedback(
            "kick",
            "Steve",
            &[mk("[12:00:00 INFO]: Kicked SteveJr: reason")]
        )
        .is_none());
        assert!(match_command_feedback(
            "ban",
            "Steve",
            &[mk("[12:00:00 INFO]: Banned SteveJr: griefing")]
        )
        .is_none());
        assert!(match_command_feedback(
            "unban",
            "Steve",
            &[mk("[12:00:00 INFO]: Unbanned SteveJr")]
        )
        .is_none());

        // Exact boundary match confirms cleanly (even with C1 CSI escape sequences).
        let kicked = match_command_feedback(
            "kick",
            "Steve",
            &[mk(
                "\u{009b}32m[12:00:00 INFO]: Kicked Steve: AFK\u{009b}0m",
            )],
        )
        .unwrap();
        assert_eq!(kicked.0, PlayerActionOutcome::Confirmed);

        let rejected = match_command_feedback(
            "kick",
            "Steve",
            &[mk("[12:00:00 INFO]: No player was found")],
        )
        .unwrap();
        assert_eq!(rejected.0, PlayerActionOutcome::Rejected);

        let op_ok = match_command_feedback(
            "op_grant",
            "Alex",
            &[mk("[12:00:01 INFO]: Made Alex a server operator")],
        )
        .unwrap();
        assert_eq!(op_ok.0, PlayerActionOutcome::Confirmed);
    }

    #[test]
    fn stage12_history_reads_server_logs_and_falls_back_honestly() {
        let (base, inst_id, server_dir) = make_temp_instance("history");
        let pm = ServerProcessManager::default();

        // PaperMC writes logs to server/logs/latest.log.
        let server_logs = server_dir.join("logs");
        fs::create_dir_all(&server_logs).unwrap();
        fs::write(
            server_logs.join("latest.log"),
            concat!(
                "[12:00:01 INFO]: UUID of player Steve is 550e8400-e29b-41d4-a716-446655440000\n",
                "[12:00:02 INFO]: Steve joined the game\n",
                "[12:05:00 INFO]: Steve left the game\n"
            ),
        )
        .unwrap();

        let snap = get_player_admin_snapshot_in_dir(&base, &inst_id, &pm, false).unwrap();
        assert!(snap.history_available);
        assert!(snap.history_note.contains("server/logs/latest.log"));
        assert_eq!(snap.history.len(), 1);
        assert_eq!(snap.history[0].name, "Steve");
        assert_eq!(
            snap.history[0].uuid.as_deref(),
            Some("550e8400-e29b-41d4-a716-446655440000")
        );
        assert_eq!(snap.history[0].last_event, "Left game");

        // Fallback to managed logs/latest.log when server/logs/latest.log is absent.
        let _ = fs::remove_file(server_logs.join("latest.log"));
        let managed_logs = base.join("instances").join(&inst_id).join("logs");
        fs::create_dir_all(&managed_logs).unwrap();
        fs::write(
            managed_logs.join("latest.log"),
            "[12:10:00 INFO]: Alex joined the game\n",
        )
        .unwrap();
        let snap_fb = get_player_admin_snapshot_in_dir(&base, &inst_id, &pm, false).unwrap();
        assert!(snap_fb.history_note.contains("managed console history"));
        assert_eq!(snap_fb.history.len(), 1);
        assert_eq!(snap_fb.history[0].name, "Alex");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn stage12_duplicate_and_rapid_backup_isolation() {
        let (base, inst_id, server_dir) = make_temp_instance("rapid");
        let pm = ServerProcessManager::default();
        let uuid_steve = "550e8400-e29b-41d4-a716-446655440000";
        let uuid_alex = "660e8400-e29b-41d4-a716-446655440001";

        let r1 = manage_whitelist_in_dir(
            &base,
            ManageWhitelistInput {
                instance_id: inst_id.clone(),
                action: WhitelistActionKind::Add,
                player_name: "Steve".to_string(),
                player_uuid: Some(uuid_steve.to_string()),
                expected_run_id: None,
                expected_file_sha256: None,
                user_confirmed: true,
            },
            &pm,
        )
        .unwrap();
        assert_eq!(r1.outcome, PlayerActionOutcome::AppliedOffline);

        // Rapid consecutive edit in same millisecond must succeed with unique backup filename.
        let r2 = manage_whitelist_in_dir(
            &base,
            ManageWhitelistInput {
                instance_id: inst_id.clone(),
                action: WhitelistActionKind::Add,
                player_name: "Alex".to_string(),
                player_uuid: Some(uuid_alex.to_string()),
                expected_run_id: None,
                expected_file_sha256: None,
                user_confirmed: true,
            },
            &pm,
        )
        .unwrap();
        assert_eq!(r2.outcome, PlayerActionOutcome::AppliedOffline);
        assert!(r2.backup_path.is_some());

        // Duplicate entry (case-insensitive) rejected cleanly.
        assert!(manage_whitelist_in_dir(
            &base,
            ManageWhitelistInput {
                instance_id: inst_id.clone(),
                action: WhitelistActionKind::Add,
                player_name: "steve".to_string(),
                player_uuid: Some(uuid_steve.to_string()),
                expected_run_id: None,
                expected_file_sha256: None,
                user_confirmed: true,
            },
            &pm,
        )
        .is_err());

        // Third rapid edit creates a distinct backup path (no AlreadyExists collision).
        let r3 = manage_whitelist_in_dir(
            &base,
            ManageWhitelistInput {
                instance_id: inst_id.clone(),
                action: WhitelistActionKind::Remove,
                player_name: "Alex".to_string(),
                player_uuid: None,
                expected_run_id: None,
                expected_file_sha256: None,
                user_confirmed: true,
            },
            &pm,
        )
        .unwrap();
        assert_ne!(r2.backup_path, r3.backup_path);
        assert!(server_dir.join("whitelist.json").exists());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn stage121_chat_spoof_stream_filter_and_header_anchoring() {
        let mk = |stream: ConsoleStreamKind, line: &str| ConsoleLogLine {
            seq: 1,
            stream,
            line: line.to_string(),
            timestamp_epoch_ms: 0,
        };

        // Player chat lines MUST NEVER confirm or reject commands.
        assert!(match_command_feedback(
            "kick",
            "Steve",
            &[mk(
                ConsoleStreamKind::Stdout,
                "[12:00:00 INFO]: <Griefer> Kicked Steve"
            )]
        )
        .is_none());
        assert!(match_command_feedback(
            "kick",
            "Steve",
            &[mk(
                ConsoleStreamKind::Stdout,
                "[12:00:00 INFO]: [Not Secure] <Griefer> No player was found"
            )]
        )
        .is_none());
        assert!(match_command_feedback(
            "op_grant",
            "Griefer",
            &[mk(
                ConsoleStreamKind::Stdout,
                "[12:00:00 INFO]: [Server] Made Griefer a server operator"
            )]
        )
        .is_none());
        // Stderr and System lines MUST NOT confirm commands.
        assert!(match_command_feedback(
            "ban",
            "Steve",
            &[mk(
                ConsoleStreamKind::Stderr,
                "[12:00:00 INFO]: Banned Steve"
            )]
        )
        .is_none());
        assert!(match_command_feedback(
            "whitelist_add",
            "Steve",
            &[mk(
                ConsoleStreamKind::System,
                "[12:00:00 INFO]: Added Steve to the whitelist"
            )]
        )
        .is_none());

        // Fake `]: ` prefix without valid timestamp header MUST NOT strip prefix.
        assert!(parse_online_list_response(
            "Griefer]: There are 99 of a max of 20 players online: FakePlayer"
        )
        .is_none());

        // Recent timeout cooldown disables player-less rejection strings.
        assert!(match_command_feedback_with_policy(
            "kick",
            "Steve",
            &[mk(
                ConsoleStreamKind::Stdout,
                "[12:00:00 INFO]: No player was found"
            )],
            false
        )
        .is_none());

        // Valid timestamped PaperMC stdout line still confirms.
        let ok = match_command_feedback_with_policy(
            "op_grant",
            "Steve",
            &[mk(
                ConsoleStreamKind::Stdout,
                "[12:00:05] [Server thread/INFO]: Made Steve a server operator",
            )],
            false,
        )
        .unwrap();
        assert_eq!(ok.0, PlayerActionOutcome::Confirmed);
    }

    #[test]
    fn stage121_malformed_entries_uuid_conflicts_and_op_level_preservation() {
        let (base, inst_id, server_dir) = make_temp_instance("s121_identity");
        let pm = ServerProcessManager::default();
        let uuid_a = "550e8400-e29b-41d4-a716-446655440000";
        let uuid_b = "660e8400-e29b-41d4-a716-446655440001";
        let uuid_c = "770e8400-e29b-41d4-a716-446655440002";

        // Malformed array element (number) must be marked Malformed, never silently dropped.
        fs::write(
            server_dir.join("whitelist.json"),
            serde_json::json!([
                { "uuid": uuid_a, "name": "Steve" },
                12345
            ])
            .to_string(),
        )
        .unwrap();
        let snap_bad = get_player_admin_snapshot_in_dir(&base, &inst_id, &pm, false).unwrap();
        assert_eq!(snap_bad.whitelist.status, PermissionFileStatus::Malformed);

        // Conflicting UUIDs across local files for the same username must fail closed.
        fs::write(
            server_dir.join("whitelist.json"),
            serde_json::json!([{ "uuid": uuid_a, "name": "Steve" }]).to_string(),
        )
        .unwrap();
        fs::write(
            server_dir.join("usercache.json"),
            serde_json::json!([{ "uuid": uuid_b, "name": "Steve", "expiresOn": "2027-01-01 00:00:00 +0000" }]).to_string(),
        )
        .unwrap();
        assert!(resolve_offline_uuid(&server_dir, "Steve", None).is_err());

        // Mismatched UUID on offline removal must refuse deletion.
        assert!(manage_whitelist_in_dir(
            &base,
            ManageWhitelistInput {
                instance_id: inst_id.clone(),
                action: WhitelistActionKind::Remove,
                player_name: "Steve".to_string(),
                player_uuid: Some(uuid_b.to_string()),
                expected_run_id: None,
                expected_file_sha256: None,
                user_confirmed: true,
            },
            &pm,
        )
        .is_err());

        // Existing OP level 2 and nested unknown fields must survive adding another OP.
        fs::write(
            server_dir.join("ops.json"),
            serde_json::json!([
                {
                    "uuid": uuid_a,
                    "name": "Owner",
                    "level": 2,
                    "bypassesPlayerLimit": true,
                    "customMeta": { "tier": "trusted", "notes": ["preserve"] }
                }
            ])
            .to_string(),
        )
        .unwrap();
        let granted = manage_operator_in_dir(
            &base,
            ManageOperatorInput {
                instance_id: inst_id.clone(),
                action: OperatorActionKind::Grant,
                player_name: "Helper".to_string(),
                player_uuid: Some(uuid_c.to_string()),
                expected_run_id: None,
                expected_file_sha256: None,
                user_confirmed: true,
            },
            &pm,
        )
        .unwrap();
        assert_eq!(granted.outcome, PlayerActionOutcome::AppliedOffline);
        let ops_after: Value =
            serde_json::from_slice(&fs::read(server_dir.join("ops.json")).unwrap()).unwrap();
        assert_eq!(ops_after[0]["level"].as_u64(), Some(2));
        assert_eq!(ops_after[0]["bypassesPlayerLimit"].as_bool(), Some(true));
        assert_eq!(ops_after[0]["customMeta"]["tier"].as_str(), Some("trusted"));

        // Reason validation rejects §, Unicode line/paragraph separators, and zero-width chars,
        // while preserving quotes, backslashes, spaces, and ordinary Unicode.
        assert!(validate_action_reason(Some("§cRed")).is_err());
        assert!(validate_action_reason(Some("line\u{2028}break")).is_err());
        assert!(validate_action_reason(Some("para\u{2029}break")).is_err());
        assert!(validate_action_reason(Some("zw\u{200b}space")).is_err());
        assert_eq!(
            validate_action_reason(Some("Rule \"2\" \\ café")).unwrap(),
            Some("Rule \"2\" \\ café".to_string())
        );

        let _ = fs::remove_dir_all(&base);
    }
}
