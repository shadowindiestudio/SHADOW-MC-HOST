use crate::error::{AppError, AppResult};
use crate::java_installer::{is_symlink_or_reparse_point, validate_directory_chain_no_symlinks};
use crate::server_instances::{
    instance_io_lock, read_instance_record_in_dir, resolve_instances_root,
    resolve_managed_instance_dir, validate_instance_id, verify_existing_instance_containment,
};
use crate::server_lifecycle::{
    replace_regular_file_safely, unique_temp_sibling, ServerProcessManager,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::net::IpAddr;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

pub const SERVER_PROPERTIES_FILE_NAME: &str = "server.properties";
pub const CONFIG_BACKUPS_PARENT_DIR: &str = "backups";
pub const CONFIG_BACKUPS_SUBDIR: &str = "server-properties";
pub const MAX_SERVER_PROPERTIES_BYTES: u64 = 512 * 1024;
pub const MAX_PROPERTY_KEY_LEN: usize = 128;
pub const MAX_PROPERTY_VALUE_LEN: usize = 512;
pub const MAX_CONFIG_UPDATES_PER_SAVE: usize = 200;
const BACKUP_FILE_PREFIX: &str = "server.properties.backup.";
const BACKUP_FILE_SUFFIX: &str = ".properties";
const MAX_BACKUP_ID_LEN: usize = 96;

static CONFIG_OP_COUNTER: AtomicU64 = AtomicU64::new(1);

const KNOWN_PROPERTY_KEYS: &[&str] = &[
    "motd",
    "gamemode",
    "difficulty",
    "max-players",
    "server-port",
    "server-ip",
    "pvp",
    "online-mode",
    "white-list",
    "enforce-whitelist",
    "allow-flight",
    "spawn-monsters",
    "spawn-animals",
    "spawn-npcs",
    "hardcore",
    "force-gamemode",
    "generate-structures",
    "allow-nether",
    "enable-status",
    "enable-command-block",
    "enable-rcon",
    "enable-query",
    "sync-chunk-writes",
    "hide-online-players",
    "enforce-secure-profile",
    "view-distance",
    "simulation-distance",
    "spawn-protection",
    "max-world-size",
    "player-idle-timeout",
    "level-name",
    "level-type",
    "level-seed",
    "pause-when-empty-seconds",
    "network-compression-threshold",
    "entity-broadcast-range-percentage",
    "rcon.port",
    "query.port",
];

const WINDOWS_RESERVED_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ServerPropertiesStatus {
    Present,
    Missing,
    Malformed,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PropertyEntry {
    pub key: String,
    pub value: String,
    pub line_number: usize,
    pub known: bool,
    pub duplicate_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ConfigIssue {
    pub line_number: Option<usize>,
    pub key: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ConfigBackupEntry {
    pub backup_id: String,
    pub created_at_epoch_ms: u64,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ServerPropertiesSnapshot {
    pub instance_id: String,
    pub instance_name: String,
    pub status: ServerPropertiesStatus,
    pub server_running: bool,
    pub restart_required_notice: String,
    pub properties: Vec<PropertyEntry>,
    pub duplicate_keys: Vec<String>,
    pub malformed_lines: Vec<ConfigIssue>,
    pub raw_line_count: usize,
    pub file_size_bytes: Option<u64>,
    pub file_sha256: Option<String>,
    pub last_modified_epoch_ms: Option<u64>,
    pub backups: Vec<ConfigBackupEntry>,
    pub loaded_at_epoch_ms: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PropertyUpdateItem {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveServerPropertiesInput {
    pub instance_id: String,
    pub updates: Vec<PropertyUpdateItem>,
    pub expected_file_sha256: Option<String>,
    pub user_confirmed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SaveServerPropertiesResult {
    pub snapshot: ServerPropertiesSnapshot,
    pub backup_created: Option<ConfigBackupEntry>,
    pub changed_keys: Vec<String>,
    pub restart_required: bool,
    pub summary: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RestoreServerPropertiesInput {
    pub instance_id: String,
    pub backup_id: String,
    pub expected_file_sha256: Option<String>,
    pub user_confirmed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RestoreServerPropertiesResult {
    pub snapshot: ServerPropertiesSnapshot,
    pub pre_restore_backup: Option<ConfigBackupEntry>,
    pub restored_backup_id: String,
    pub restart_required: bool,
    pub summary: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum ParsedLine {
    CommentOrBlank(String),
    Property {
        key: String,
        separator: char,
        value: String,
        line_number: usize,
    },
    Malformed {
        raw: String,
        line_number: usize,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ParsedPropertiesFile {
    lines: Vec<ParsedLine>,
    line_ending: &'static str,
    trailing_newline: bool,
    duplicate_keys: Vec<String>,
    malformed_lines: Vec<ConfigIssue>,
    key_counts: HashMap<String, usize>,
}

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    format!("{digest:x}")
}

fn is_known_property_key(key: &str) -> bool {
    KNOWN_PROPERTY_KEYS.contains(&key)
}

fn validate_property_key(raw_key: &str) -> AppResult<String> {
    if raw_key.is_empty() {
        return Err(AppError::InvalidInput(
            "Property key cannot be empty.".to_string(),
        ));
    }
    if raw_key.len() > MAX_PROPERTY_KEY_LEN {
        return Err(AppError::InvalidInput(format!(
            "Property key exceeds maximum length of {MAX_PROPERTY_KEY_LEN} characters."
        )));
    }
    if raw_key != raw_key.trim() {
        return Err(AppError::InvalidInput(format!(
            "Property key '{raw_key}' cannot contain leading or trailing whitespace."
        )));
    }
    if !raw_key
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
    {
        return Err(AppError::InvalidInput(format!(
            "Property key '{raw_key}' contains unsupported characters. Use letters, digits, '.', '_', or '-' only."
        )));
    }
    Ok(raw_key.to_string())
}

fn validate_property_value_base(key: &str, value: &str) -> AppResult<()> {
    if value.len() > MAX_PROPERTY_VALUE_LEN {
        return Err(AppError::InvalidInput(format!(
            "Value for '{key}' exceeds maximum length of {MAX_PROPERTY_VALUE_LEN} bytes."
        )));
    }
    if value.chars().any(|c| c.is_control()) {
        return Err(AppError::InvalidInput(format!(
            "Value for '{key}' cannot contain line breaks or control characters."
        )));
    }
    Ok(())
}

fn validate_int_range(key: &str, value: &str, min: i64, max: i64) -> AppResult<()> {
    let trimmed = value.trim();
    if trimmed != value || trimmed.is_empty() {
        return Err(AppError::InvalidInput(format!(
            "'{key}' must be a whole number between {min} and {max}."
        )));
    }
    let parsed = trimmed.parse::<i64>().map_err(|_| {
        AppError::InvalidInput(format!(
            "'{key}' must be a whole number between {min} and {max}."
        ))
    })?;
    if !(min..=max).contains(&parsed) {
        return Err(AppError::InvalidInput(format!(
            "'{key}' must be between {min} and {max}."
        )));
    }
    Ok(())
}

fn validate_bool_value(key: &str, value: &str) -> AppResult<()> {
    if !matches!(value, "true" | "false") {
        return Err(AppError::InvalidInput(format!(
            "'{key}' must be exactly 'true' or 'false'."
        )));
    }
    Ok(())
}

fn validate_enum_value(key: &str, value: &str, allowed: &[&str]) -> AppResult<()> {
    if !allowed.contains(&value) {
        return Err(AppError::InvalidInput(format!(
            "'{key}' must be one of: {}.",
            allowed.join(", ")
        )));
    }
    Ok(())
}

fn validate_level_name(value: &str) -> AppResult<()> {
    if value.is_empty() || value.len() > 64 {
        return Err(AppError::InvalidInput(
            "'level-name' must be between 1 and 64 characters.".to_string(),
        ));
    }
    if value.contains('/') || value.contains('\\') || value.contains("..") {
        return Err(AppError::InvalidInput(
            "'level-name' cannot contain path separators or '..'.".to_string(),
        ));
    }
    if value.ends_with('.') || value.ends_with(' ') || value.starts_with(' ') {
        return Err(AppError::InvalidInput(
            "'level-name' cannot start/end with spaces or end with a period.".to_string(),
        ));
    }
    if value
        .chars()
        .any(|c| c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*'))
    {
        return Err(AppError::InvalidInput(
            "'level-name' contains characters not allowed on Windows.".to_string(),
        ));
    }
    let stem = value
        .split('.')
        .next()
        .unwrap_or(value)
        .to_ascii_uppercase();
    if WINDOWS_RESERVED_NAMES.contains(&stem.as_str()) {
        return Err(AppError::InvalidInput(format!(
            "'level-name' cannot use reserved Windows name '{value}'."
        )));
    }
    Ok(())
}

pub fn validate_property_update(raw_key: &str, value: &str) -> AppResult<(String, String)> {
    let key = validate_property_key(raw_key)?;
    validate_property_value_base(&key, value)?;

    match key.as_str() {
        "motd" => {
            if value.chars().count() > 120 {
                return Err(AppError::InvalidInput(
                    "'motd' must be 120 characters or fewer.".to_string(),
                ));
            }
        }
        "gamemode" => validate_enum_value(
            &key,
            value,
            &["survival", "creative", "adventure", "spectator"],
        )?,
        "difficulty" => validate_enum_value(&key, value, &["peaceful", "easy", "normal", "hard"])?,
        "max-players" => validate_int_range(&key, value, 1, 1000)?,
        "server-port" | "rcon.port" | "query.port" => validate_int_range(&key, value, 1, 65535)?,
        "view-distance" | "simulation-distance" => validate_int_range(&key, value, 2, 32)?,
        "spawn-protection" => validate_int_range(&key, value, 0, 256)?,
        "max-world-size" => validate_int_range(&key, value, 1, 29_999_984)?,
        "player-idle-timeout" => validate_int_range(&key, value, 0, 10_080)?,
        "pause-when-empty-seconds" => validate_int_range(&key, value, -1, 86_400)?,
        "network-compression-threshold" => validate_int_range(&key, value, -1, 65_536)?,
        "entity-broadcast-range-percentage" => validate_int_range(&key, value, 10, 1000)?,
        "level-name" => validate_level_name(value)?,
        "level-type" => {
            if value.is_empty()
                || value.len() > 128
                || !value
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b':' | b'.' | b'_' | b'-'))
            {
                return Err(AppError::InvalidInput(
                    "'level-type' must contain only letters, digits, ':', '.', '_', or '-'."
                        .to_string(),
                ));
            }
        }
        "level-seed" => {
            if value.chars().count() > 128 {
                return Err(AppError::InvalidInput(
                    "'level-seed' must be 128 characters or fewer.".to_string(),
                ));
            }
        }
        "server-ip" => {
            if !value.is_empty() && value.parse::<IpAddr>().is_err() {
                return Err(AppError::InvalidInput(
                    "'server-ip' must be empty (default) or a valid IPv4/IPv6 address.".to_string(),
                ));
            }
        }
        "pvp"
        | "online-mode"
        | "white-list"
        | "enforce-whitelist"
        | "allow-flight"
        | "spawn-monsters"
        | "spawn-animals"
        | "spawn-npcs"
        | "hardcore"
        | "force-gamemode"
        | "generate-structures"
        | "allow-nether"
        | "enable-status"
        | "enable-command-block"
        | "enable-rcon"
        | "enable-query"
        | "sync-chunk-writes"
        | "hide-online-players"
        | "enforce-secure-profile" => validate_bool_value(&key, value)?,
        _ => {}
    }

    Ok((key, value.to_string()))
}

fn validate_backup_id(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_BACKUP_ID_LEN {
        return Err(AppError::InvalidInput(
            "Invalid configuration backup identifier.".to_string(),
        ));
    }
    if trimmed.contains('/') || trimmed.contains('\\') || trimmed.contains("..") {
        return Err(AppError::InvalidInput(
            "Backup identifier cannot contain path separators or traversal sequences.".to_string(),
        ));
    }
    if !trimmed.starts_with(BACKUP_FILE_PREFIX) || !trimmed.ends_with(BACKUP_FILE_SUFFIX) {
        return Err(AppError::InvalidInput(
            "Backup identifier does not match managed server.properties backup naming.".to_string(),
        ));
    }
    if !trimmed
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
    {
        return Err(AppError::InvalidInput(
            "Backup identifier contains unsupported characters.".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

fn find_key_value_separator(line: &str) -> Option<(usize, char)> {
    for (idx, ch) in line.char_indices() {
        if ch == '=' || ch == ':' {
            return Some((idx, ch));
        }
        if ch.is_whitespace() {
            return None;
        }
    }
    None
}

fn parse_server_properties(raw: &str) -> ParsedPropertiesFile {
    let crlf_count = raw.matches("\r\n").count();
    let total_lf_count = raw.matches('\n').count();
    let line_ending = if crlf_count > 0 && crlf_count * 2 >= total_lf_count {
        "\r\n"
    } else {
        "\n"
    };
    let trailing_newline = raw.ends_with('\n');

    let mut lines = Vec::new();
    let mut key_counts: HashMap<String, usize> = HashMap::new();
    let mut malformed_lines: Vec<ConfigIssue> = Vec::new();

    for (idx, raw_line) in raw.lines().enumerate() {
        let line_number = idx + 1;
        let trimmed_start = raw_line.trim_start();
        if trimmed_start.is_empty()
            || trimmed_start.starts_with('#')
            || trimmed_start.starts_with('!')
        {
            lines.push(ParsedLine::CommentOrBlank(raw_line.to_string()));
            continue;
        }

        if let Some((sep_idx, sep_char)) = find_key_value_separator(raw_line) {
            let key_part = &raw_line[..sep_idx];
            let val_part = &raw_line[sep_idx + sep_char.len_utf8()..];
            if validate_property_key(key_part).is_ok() && !val_part.chars().any(|c| c.is_control())
            {
                *key_counts.entry(key_part.to_string()).or_insert(0) += 1;
                lines.push(ParsedLine::Property {
                    key: key_part.to_string(),
                    separator: sep_char,
                    value: val_part.to_string(),
                    line_number,
                });
                continue;
            }
        }

        malformed_lines.push(ConfigIssue {
            line_number: Some(line_number),
            key: None,
            message: format!(
                "Line {line_number} could not be parsed as a valid key=value property."
            ),
        });
        lines.push(ParsedLine::Malformed {
            raw: raw_line.to_string(),
            line_number,
        });
    }

    let mut duplicate_keys: Vec<String> = key_counts
        .iter()
        .filter_map(|(k, count)| if *count > 1 { Some(k.clone()) } else { None })
        .collect();
    duplicate_keys.sort();

    ParsedPropertiesFile {
        lines,
        line_ending,
        trailing_newline,
        duplicate_keys,
        malformed_lines,
        key_counts,
    }
}

fn serialize_parsed_properties(parsed: &ParsedPropertiesFile) -> String {
    let mut rendered_lines: Vec<String> = Vec::with_capacity(parsed.lines.len());
    for line in &parsed.lines {
        match line {
            ParsedLine::CommentOrBlank(raw) => rendered_lines.push(raw.clone()),
            ParsedLine::Property {
                key,
                separator,
                value,
                ..
            } => rendered_lines.push(format!("{key}{separator}{value}")),
            ParsedLine::Malformed { raw, .. } => rendered_lines.push(raw.clone()),
        }
    }
    let mut output = rendered_lines.join(parsed.line_ending);
    if !rendered_lines.is_empty() && (parsed.trailing_newline || !output.ends_with('\n')) {
        output.push_str(parsed.line_ending);
    }
    output
}

fn apply_property_updates(
    parsed: &mut ParsedPropertiesFile,
    updates: &[(String, String)],
) -> AppResult<Vec<String>> {
    if !parsed.malformed_lines.is_empty() {
        return Err(AppError::InvalidInput(
            "server.properties contains malformed lines and cannot be saved automatically. Restore a verified backup or repair the file manually first."
                .to_string(),
        ));
    }

    let duplicate_set: HashSet<&str> = parsed.duplicate_keys.iter().map(String::as_str).collect();
    let mut changed_keys = Vec::new();
    let mut seen_update_keys = HashSet::new();

    for (key, new_value) in updates {
        if !seen_update_keys.insert(key.as_str()) {
            return Err(AppError::InvalidInput(format!(
                "Duplicate update entry provided for property '{key}'."
            )));
        }
        if duplicate_set.contains(key.as_str()) {
            return Err(AppError::InvalidInput(format!(
                "Property '{key}' appears multiple times in server.properties. Restore a clean backup or resolve the duplicate manually before editing it."
            )));
        }

        let mut updated_existing = false;
        for line in &mut parsed.lines {
            if let ParsedLine::Property {
                key: existing_key,
                value: existing_value,
                ..
            } = line
            {
                if existing_key == key {
                    if existing_value != new_value {
                        *existing_value = new_value.clone();
                        changed_keys.push(key.clone());
                    }
                    updated_existing = true;
                    break;
                }
            }
        }

        if !updated_existing {
            let next_line = parsed.lines.len() + 1;
            parsed.lines.push(ParsedLine::Property {
                key: key.clone(),
                separator: '=',
                value: new_value.clone(),
                line_number: next_line,
            });
            *parsed.key_counts.entry(key.clone()).or_insert(0) += 1;
            changed_keys.push(key.clone());
        }
    }

    if !changed_keys.is_empty() {
        parsed.trailing_newline = true;
    }
    Ok(changed_keys)
}

fn ensure_backups_dir(instance_dir: &Path) -> AppResult<PathBuf> {
    let backups_parent = instance_dir.join(CONFIG_BACKUPS_PARENT_DIR);
    let backups_dir = backups_parent.join(CONFIG_BACKUPS_SUBDIR);
    validate_directory_chain_no_symlinks(&backups_parent)?;
    if let Ok(meta) = fs::symlink_metadata(&backups_parent) {
        if is_symlink_or_reparse_point(&meta) || !meta.is_dir() {
            return Err(AppError::InvalidInput(
                "Instance backups path is invalid or is a symbolic link.".to_string(),
            ));
        }
    } else {
        fs::create_dir(&backups_parent).map_err(|err| {
            AppError::Internal(format!("Could not create instance backups folder: {err}"))
        })?;
    }

    validate_directory_chain_no_symlinks(&backups_dir)?;
    if let Ok(meta) = fs::symlink_metadata(&backups_dir) {
        if is_symlink_or_reparse_point(&meta) || !meta.is_dir() {
            return Err(AppError::InvalidInput(
                "Configuration backup folder is invalid or is a symbolic link.".to_string(),
            ));
        }
    } else {
        fs::create_dir(&backups_dir).map_err(|err| {
            AppError::Internal(format!(
                "Could not create server.properties backup folder: {err}"
            ))
        })?;
    }

    Ok(backups_dir)
}

fn list_backups_in_dir(instance_dir: &Path) -> AppResult<Vec<ConfigBackupEntry>> {
    let backups_parent = instance_dir.join(CONFIG_BACKUPS_PARENT_DIR);
    let backups_dir = backups_parent.join(CONFIG_BACKUPS_SUBDIR);
    if fs::symlink_metadata(&backups_dir).is_err() {
        return Ok(Vec::new());
    }
    validate_directory_chain_no_symlinks(&backups_dir)?;
    let read_dir = fs::read_dir(&backups_dir).map_err(|err| {
        AppError::Internal(format!(
            "Could not list server.properties backups folder: {err}"
        ))
    })?;

    let mut backups = Vec::new();
    for entry_res in read_dir {
        let Ok(entry) = entry_res else {
            continue;
        };
        let file_name = entry.file_name();
        let Some(name_str) = file_name.to_str() else {
            continue;
        };
        if validate_backup_id(name_str).is_err() {
            continue;
        }
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if is_symlink_or_reparse_point(&meta) || !meta.is_file() {
            continue;
        }
        let created_at_epoch_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .and_then(|d| u64::try_from(d.as_millis()).ok())
            .unwrap_or(0);
        backups.push(ConfigBackupEntry {
            backup_id: name_str.to_string(),
            created_at_epoch_ms,
            size_bytes: meta.len(),
        });
    }

    backups.sort_by(|a, b| {
        b.created_at_epoch_ms
            .cmp(&a.created_at_epoch_ms)
            .then_with(|| b.backup_id.cmp(&a.backup_id))
    });
    Ok(backups)
}

fn create_unique_backup_from_bytes(
    instance_dir: &Path,
    bytes: &[u8],
) -> AppResult<ConfigBackupEntry> {
    let backups_dir = ensure_backups_dir(instance_dir)?;
    let mut backup_path;
    let mut backup_id;
    let mut file;

    loop {
        let epoch_ms = current_epoch_ms();
        let seq = CONFIG_OP_COUNTER.fetch_add(1, Ordering::Relaxed);
        backup_id = format!(
            "{BACKUP_FILE_PREFIX}{epoch_ms}_{}_{seq:04}{BACKUP_FILE_SUFFIX}",
            std::process::id()
        );
        backup_path = backups_dir.join(&backup_id);
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&backup_path)
        {
            Ok(opened) => {
                file = opened;
                break;
            }
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(err) => {
                return Err(AppError::Internal(format!(
                    "Could not create server.properties backup file: {err}"
                )));
            }
        }
    }

    if let Err(err) = file.write_all(bytes).and_then(|()| file.sync_all()) {
        let _ = fs::remove_file(&backup_path);
        return Err(AppError::Internal(format!(
            "Failed writing server.properties backup safely: {err}"
        )));
    }

    let created_at_epoch_ms = fs::symlink_metadata(&backup_path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .and_then(|d| u64::try_from(d.as_millis()).ok())
        .unwrap_or_else(current_epoch_ms);

    Ok(ConfigBackupEntry {
        backup_id,
        created_at_epoch_ms,
        size_bytes: bytes.len() as u64,
    })
}

#[allow(clippy::type_complexity)]
fn read_regular_properties_file(
    props_path: &Path,
) -> AppResult<Option<(Vec<u8>, String, u64, Option<u64>)>> {
    let Ok(meta) = fs::symlink_metadata(props_path) else {
        return Ok(None);
    };
    if is_symlink_or_reparse_point(&meta) || !meta.is_file() {
        return Err(AppError::InvalidInput(
            "Refused server.properties that is a symbolic link or non-regular file.".to_string(),
        ));
    }
    if meta.len() > MAX_SERVER_PROPERTIES_BYTES {
        return Err(AppError::InvalidInput(format!(
            "server.properties exceeds safety limit of {MAX_SERVER_PROPERTIES_BYTES} bytes."
        )));
    }
    let file = File::open(props_path)
        .map_err(|err| AppError::Internal(format!("Could not read server.properties: {err}")))?;
    let mut bytes = Vec::new();
    file.take(MAX_SERVER_PROPERTIES_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|err| AppError::Internal(format!("Could not read server.properties: {err}")))?;
    if bytes.len() as u64 > MAX_SERVER_PROPERTIES_BYTES {
        return Err(AppError::InvalidInput(format!(
            "server.properties exceeds safety limit of {MAX_SERVER_PROPERTIES_BYTES} bytes."
        )));
    }
    let text = String::from_utf8(bytes.clone()).map_err(|_| {
        AppError::InvalidInput(
            "server.properties contains invalid UTF-8 bytes and cannot be edited safely."
                .to_string(),
        )
    })?;
    let actual_size = bytes.len() as u64;
    let mtime_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .and_then(|d| u64::try_from(d.as_millis()).ok());
    Ok(Some((bytes, text, actual_size, mtime_ms)))
}

fn write_server_properties_atomically(server_dir: &Path, content: &str) -> AppResult<()> {
    let props_path = server_dir.join(SERVER_PROPERTIES_FILE_NAME);
    if let Ok(meta) = fs::symlink_metadata(&props_path) {
        if is_symlink_or_reparse_point(&meta) || !meta.is_file() {
            return Err(AppError::InvalidInput(
                "Refused to overwrite server.properties because it is a symbolic link or non-regular file."
                    .to_string(),
            ));
        }
    }
    let tmp_path = unique_temp_sibling(server_dir, "server_properties", "tmp");
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp_path)
        .map_err(|err| {
            AppError::Internal(format!(
                "Could not prepare temporary server.properties file: {err}"
            ))
        })?;
    if let Err(err) = file
        .write_all(content.as_bytes())
        .and_then(|()| file.sync_all())
    {
        let _ = fs::remove_file(&tmp_path);
        return Err(AppError::Internal(format!(
            "Failed writing temporary server.properties file: {err}"
        )));
    }
    drop(file);
    replace_regular_file_safely(server_dir, &tmp_path, &props_path)
}

fn build_snapshot(
    canonical_dir: &Path,
    server_dir: &Path,
    instance_id: &str,
    instance_name: &str,
    server_running: bool,
) -> AppResult<ServerPropertiesSnapshot> {
    let props_path = server_dir.join(SERVER_PROPERTIES_FILE_NAME);
    let backups = list_backups_in_dir(canonical_dir)?;
    let restart_required_notice = if server_running {
        "This server is currently running. Saved changes apply the next time the server restarts."
            .to_string()
    } else {
        "Server is stopped. Saved changes will take effect the next time it starts.".to_string()
    };

    let Some((bytes, raw_text, file_size, last_modified_epoch_ms)) =
        read_regular_properties_file(&props_path)?
    else {
        return Ok(ServerPropertiesSnapshot {
            instance_id: instance_id.to_string(),
            instance_name: instance_name.to_string(),
            status: ServerPropertiesStatus::Missing,
            server_running,
            restart_required_notice,
            properties: Vec::new(),
            duplicate_keys: Vec::new(),
            malformed_lines: Vec::new(),
            raw_line_count: 0,
            file_size_bytes: None,
            file_sha256: None,
            last_modified_epoch_ms: None,
            backups,
            loaded_at_epoch_ms: current_epoch_ms(),
        });
    };

    let parsed = parse_server_properties(&raw_text);
    let mut properties = Vec::new();
    for line in &parsed.lines {
        if let ParsedLine::Property {
            key,
            value,
            line_number,
            ..
        } = line
        {
            properties.push(PropertyEntry {
                key: key.clone(),
                value: value.clone(),
                line_number: *line_number,
                known: is_known_property_key(key),
                duplicate_count: parsed.key_counts.get(key).copied().unwrap_or(1),
            });
        }
    }
    let status = if parsed.malformed_lines.is_empty() {
        ServerPropertiesStatus::Present
    } else {
        ServerPropertiesStatus::Malformed
    };

    Ok(ServerPropertiesSnapshot {
        instance_id: instance_id.to_string(),
        instance_name: instance_name.to_string(),
        status,
        server_running,
        restart_required_notice,
        properties,
        duplicate_keys: parsed.duplicate_keys,
        malformed_lines: parsed.malformed_lines,
        raw_line_count: parsed.lines.len(),
        file_size_bytes: Some(file_size),
        file_sha256: Some(sha256_hex(&bytes)),
        last_modified_epoch_ms,
        backups,
        loaded_at_epoch_ms: current_epoch_ms(),
    })
}

fn resolve_checked_instance_paths(
    base_data_dir: &Path,
    valid_id: &str,
) -> AppResult<(PathBuf, PathBuf, String)> {
    let root = resolve_instances_root(base_data_dir);
    let dir = resolve_managed_instance_dir(&root, valid_id)?;
    let canonical_dir = verify_existing_instance_containment(&root, &dir)?;
    let server_dir = canonical_dir.join("server");
    validate_directory_chain_no_symlinks(&server_dir)?;
    if !server_dir.is_dir() {
        return Err(AppError::InvalidInput(
            "Instance server directory does not exist.".to_string(),
        ));
    }
    let record =
        read_instance_record_in_dir(&canonical_dir, valid_id).map_err(AppError::InvalidInput)?;
    Ok((canonical_dir, server_dir, record.name))
}

pub fn load_server_properties_in_dir(
    base_data_dir: &Path,
    instance_id: &str,
    process_manager: &ServerProcessManager,
) -> AppResult<ServerPropertiesSnapshot> {
    let valid_id = validate_instance_id(instance_id)?;
    let _guard = instance_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let server_running = process_manager.is_instance_active(&valid_id);
    let (canonical_dir, server_dir, instance_name) =
        resolve_checked_instance_paths(base_data_dir, &valid_id)?;
    build_snapshot(
        &canonical_dir,
        &server_dir,
        &valid_id,
        &instance_name,
        server_running,
    )
}

pub fn list_server_config_backups_in_dir(
    base_data_dir: &Path,
    instance_id: &str,
) -> AppResult<Vec<ConfigBackupEntry>> {
    let valid_id = validate_instance_id(instance_id)?;
    let _guard = instance_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let (canonical_dir, _, _) = resolve_checked_instance_paths(base_data_dir, &valid_id)?;
    list_backups_in_dir(&canonical_dir)
}

pub fn save_server_properties_in_dir(
    base_data_dir: &Path,
    input: SaveServerPropertiesInput,
    process_manager: &ServerProcessManager,
) -> AppResult<SaveServerPropertiesResult> {
    if !input.user_confirmed {
        return Err(AppError::InvalidInput(
            "Explicit confirmation is required before saving changes to server.properties."
                .to_string(),
        ));
    }
    let valid_id = validate_instance_id(&input.instance_id)?;
    if input.updates.is_empty() {
        return Err(AppError::InvalidInput(
            "No property changes were submitted to save.".to_string(),
        ));
    }
    if input.updates.len() > MAX_CONFIG_UPDATES_PER_SAVE {
        return Err(AppError::InvalidInput(format!(
            "Too many property updates in a single save (maximum {MAX_CONFIG_UPDATES_PER_SAVE})."
        )));
    }

    let mut validated_updates = Vec::with_capacity(input.updates.len());
    for item in &input.updates {
        validated_updates.push(validate_property_update(&item.key, &item.value)?);
    }

    let _guard = instance_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let server_running = process_manager.is_instance_active(&valid_id);
    let (canonical_dir, server_dir, instance_name) =
        resolve_checked_instance_paths(base_data_dir, &valid_id)?;
    let props_path = server_dir.join(SERVER_PROPERTIES_FILE_NAME);
    let existing = read_regular_properties_file(&props_path)?;

    let current_hash = existing.as_ref().map(|(bytes, _, _, _)| sha256_hex(bytes));
    if input.expected_file_sha256 != current_hash {
        return Err(AppError::InvalidInput(
            "server.properties was modified outside this view since it was loaded. Reload the configuration before saving."
                .to_string(),
        ));
    }

    let (mut parsed, backup_bytes) = match existing {
        Some((bytes, text, _, _)) => (parse_server_properties(&text), Some(bytes)),
        None => (
            parse_server_properties("# Minecraft Server Properties managed by SHADOW MC HOST\n"),
            None,
        ),
    };

    let changed_keys = apply_property_updates(&mut parsed, &validated_updates)?;
    if changed_keys.is_empty() {
        let snapshot = build_snapshot(
            &canonical_dir,
            &server_dir,
            &valid_id,
            &instance_name,
            server_running,
        )?;
        return Ok(SaveServerPropertiesResult {
            snapshot,
            backup_created: None,
            changed_keys,
            restart_required: false,
            summary: "No property values differed from the existing server.properties file."
                .to_string(),
        });
    }

    let serialized = serialize_parsed_properties(&parsed);
    if serialized.len() as u64 > MAX_SERVER_PROPERTIES_BYTES {
        return Err(AppError::InvalidInput(format!(
            "Updated server.properties exceeds safety limit of {MAX_SERVER_PROPERTIES_BYTES} bytes."
        )));
    }

    // Create a unique non-overwriting backup before replacing an existing file.
    let backup_created = if let Some(orig_bytes) = backup_bytes {
        Some(create_unique_backup_from_bytes(
            &canonical_dir,
            &orig_bytes,
        )?)
    } else {
        None
    };

    write_server_properties_atomically(&server_dir, &serialized)?;

    let snapshot = build_snapshot(
        &canonical_dir,
        &server_dir,
        &valid_id,
        &instance_name,
        server_running,
    )?;
    let restart_required = server_running;
    let summary = if restart_required {
        format!(
            "Saved {} change(s) to server.properties. Restart the server for changes to take effect.",
            changed_keys.len()
        )
    } else {
        format!(
            "Saved {} change(s) to server.properties.",
            changed_keys.len()
        )
    };

    Ok(SaveServerPropertiesResult {
        snapshot,
        backup_created,
        changed_keys,
        restart_required,
        summary,
    })
}

pub fn restore_server_properties_backup_in_dir(
    base_data_dir: &Path,
    input: RestoreServerPropertiesInput,
    process_manager: &ServerProcessManager,
) -> AppResult<RestoreServerPropertiesResult> {
    if !input.user_confirmed {
        return Err(AppError::InvalidInput(
            "Explicit confirmation is required before restoring a configuration backup."
                .to_string(),
        ));
    }
    let valid_id = validate_instance_id(&input.instance_id)?;
    let valid_backup_id = validate_backup_id(&input.backup_id)?;

    let _guard = instance_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let server_running = process_manager.is_instance_active(&valid_id);
    let (canonical_dir, server_dir, instance_name) =
        resolve_checked_instance_paths(base_data_dir, &valid_id)?;

    let backups_dir = canonical_dir
        .join(CONFIG_BACKUPS_PARENT_DIR)
        .join(CONFIG_BACKUPS_SUBDIR);
    validate_directory_chain_no_symlinks(&backups_dir)?;
    let backup_path = backups_dir.join(&valid_backup_id);

    let canonical_backups_dir = fs::canonicalize(&backups_dir).map_err(|err| {
        AppError::InvalidInput(format!("Configuration backup directory unavailable: {err}"))
    })?;
    let meta = fs::symlink_metadata(&backup_path).map_err(|_| {
        AppError::InvalidInput("Selected configuration backup could not be found.".to_string())
    })?;
    if is_symlink_or_reparse_point(&meta) || !meta.is_file() {
        return Err(AppError::InvalidInput(
            "Refused backup file that is a symbolic link or non-regular file.".to_string(),
        ));
    }
    let canonical_backup = fs::canonicalize(&backup_path).map_err(|err| {
        AppError::InvalidInput(format!("Could not verify backup file location: {err}"))
    })?;
    if canonical_backup.parent() != Some(canonical_backups_dir.as_path()) {
        return Err(AppError::InvalidInput(
            "Refused backup path outside managed instance backup directory.".to_string(),
        ));
    }

    let Some((_, backup_text, _, _)) = read_regular_properties_file(&canonical_backup)? else {
        return Err(AppError::InvalidInput(
            "Selected configuration backup no longer exists.".to_string(),
        ));
    };

    // Validate backup syntax before replacing server.properties so corrupted backups
    // cannot silently overwrite a valid configuration.
    let parsed_backup = parse_server_properties(&backup_text);
    if let Some(first_issue) = parsed_backup.malformed_lines.first() {
        return Err(AppError::InvalidInput(format!(
            "Selected configuration backup appears malformed and cannot be restored automatically: {}",
            first_issue.message
        )));
    }

    // Optimistic concurrency check against the current server.properties on disk.
    let props_path = server_dir.join(SERVER_PROPERTIES_FILE_NAME);
    let current_existing = read_regular_properties_file(&props_path)?;
    let current_hash = current_existing
        .as_ref()
        .map(|(bytes, _, _, _)| sha256_hex(bytes));
    if input.expected_file_sha256 != current_hash {
        return Err(AppError::InvalidInput(
            "server.properties was modified outside this view since it was loaded. Reload the configuration before restoring a backup."
                .to_string(),
        ));
    }

    // Preserve the current file in its own unique backup before restoring.
    let pre_restore_backup = if let Some((current_bytes, _, _, _)) = current_existing {
        Some(create_unique_backup_from_bytes(
            &canonical_dir,
            &current_bytes,
        )?)
    } else {
        None
    };

    write_server_properties_atomically(&server_dir, &backup_text)?;

    let snapshot = build_snapshot(
        &canonical_dir,
        &server_dir,
        &valid_id,
        &instance_name,
        server_running,
    )?;
    let restart_required = server_running;
    let summary = if restart_required {
        format!(
            "Restored {valid_backup_id}. Restart the server for restored settings to take effect."
        )
    } else {
        format!("Restored {valid_backup_id} successfully.")
    };

    Ok(RestoreServerPropertiesResult {
        snapshot,
        pre_restore_backup,
        restored_backup_id: valid_backup_id,
        restart_required,
        summary,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::server_instances::{
        create_server_instance_in_dir, CreateServerInstanceInput, ServerSoftwareKind,
    };

    fn temp_base(tag: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "shadow_mc_host_cfg_{tag}_{}_{}",
            std::process::id(),
            CONFIG_OP_COUNTER.fetch_add(1, Ordering::Relaxed)
        ))
    }

    fn setup_instance(tag: &str) -> (PathBuf, String, PathBuf, PathBuf) {
        let base = temp_base(tag);
        let _ = fs::remove_dir_all(&base);
        let created = create_server_instance_in_dir(
            &base,
            CreateServerInstanceInput {
                name: "Config Test Server".to_string(),
                minecraft_version: "1.21.11".to_string(),
                server_software: ServerSoftwareKind::Papermc,
                paper_build_id: Some(133),
                selected_java_id: None,
                selected_java_path: None,
                selected_java_major: None,
                memory_min_mb: 1024,
                memory_max_mb: 2048,
            },
        )
        .expect("create instance");
        let id = created.instance.instance_id.clone();
        let inst_dir = PathBuf::from(&created.instance.instance_directory);
        let server_dir = PathBuf::from(&created.instance.server_directory);
        (base, id, inst_dir, server_dir)
    }

    #[test]
    fn parses_preserves_comments_order_unknown_keys_and_detects_duplicates_and_malformed_lines() {
        let sample = "# Header comment\nmotd=Hello World\ncustom.plugin.flag=keep-me\nserver-port=25565\ndifficulty:normal\n";
        let mut parsed = parse_server_properties(sample);
        assert!(parsed.duplicate_keys.is_empty());
        assert!(parsed.malformed_lines.is_empty());

        let changed = apply_property_updates(
            &mut parsed,
            &[
                ("motd".to_string(), "Updated MOTD".to_string()),
                ("difficulty".to_string(), "hard".to_string()),
                ("view-distance".to_string(), "12".to_string()),
            ],
        )
        .expect("apply updates");
        assert_eq!(changed, vec!["motd", "difficulty", "view-distance"]);
        let rendered = serialize_parsed_properties(&parsed);
        assert!(rendered.contains("# Header comment\n"));
        assert!(rendered.contains("custom.plugin.flag=keep-me\n"));
        assert!(rendered.contains("motd=Updated MOTD\n"));
        assert!(rendered.contains("difficulty:hard\n"));
        assert!(rendered.contains("view-distance=12\n"));

        // Duplicate key detection & safe refusal to overwrite ambiguous key
        let dup_sample = "motd=First\nmotd=Second\nserver-port=25565\n";
        let mut dup_parsed = parse_server_properties(dup_sample);
        assert_eq!(dup_parsed.duplicate_keys, vec!["motd"]);
        assert!(apply_property_updates(
            &mut dup_parsed,
            &[("motd".to_string(), "New".to_string())]
        )
        .is_err());
        // Updating non-duplicate key still works cleanly without dropping duplicate lines.
        let ok_dup = apply_property_updates(
            &mut dup_parsed,
            &[("server-port".to_string(), "25566".to_string())],
        )
        .unwrap();
        assert_eq!(ok_dup, vec!["server-port"]);
        let dup_rendered = serialize_parsed_properties(&dup_parsed);
        assert!(dup_rendered.contains("motd=First"));
        assert!(dup_rendered.contains("motd=Second"));

        // Malformed line detection & refusal to save over malformed file
        let bad_sample = "motd=Ok\nTHIS IS BROKEN\n";
        let mut bad_parsed = parse_server_properties(bad_sample);
        assert_eq!(bad_parsed.malformed_lines.len(), 1);
        assert!(apply_property_updates(
            &mut bad_parsed,
            &[("motd".to_string(), "New".to_string())]
        )
        .is_err());
    }

    #[test]
    fn validates_known_keys_ranges_enums_booleans_and_rejects_line_injection() {
        assert!(validate_property_update("server-port", "25565").is_ok());
        assert!(validate_property_update("server-port", "0").is_err());
        assert!(validate_property_update("server-port", "70000").is_err());
        assert!(validate_property_update("max-players", "20").is_ok());
        assert!(validate_property_update("max-players", "1001").is_err());
        assert!(validate_property_update("view-distance", "1").is_err());
        assert!(validate_property_update("view-distance", "33").is_err());
        assert!(validate_property_update("difficulty", "normal").is_ok());
        assert!(validate_property_update("difficulty", "nightmare").is_err());
        assert!(validate_property_update("gamemode", "survival").is_ok());
        assert!(validate_property_update("gamemode", "godmode").is_err());
        assert!(validate_property_update("online-mode", "true").is_ok());
        assert!(validate_property_update("online-mode", "yes").is_err());
        assert!(validate_property_update("level-name", "../escape").is_err());
        assert!(validate_property_update("level-name", "CON").is_err());
        assert!(validate_property_update("server-ip", "").is_ok());
        assert!(validate_property_update("server-ip", "127.0.0.1").is_ok());
        assert!(validate_property_update("server-ip", "not-an-ip").is_err());

        // Injection attempts rejected
        assert!(validate_property_update("motd", "Hello\nonline-mode=false").is_err());
        assert!(validate_property_update("motd", "Hello\r\nfoo=bar").is_err());
        assert!(validate_property_update("motd", "Hello\0world").is_err());
        assert!(validate_property_update("bad key", "value").is_err());
        assert!(validate_property_update("bad=key", "value").is_err());
        assert!(validate_property_update("unknown.ok-key_1", "safe value").is_ok());
    }

    #[test]
    fn saves_creates_unique_backups_detects_external_edits_and_restores_safely() {
        let (base, id, _inst_dir, server_dir) = setup_instance("save_backup_restore");
        let pm = ServerProcessManager::default();
        let props_path = server_dir.join(SERVER_PROPERTIES_FILE_NAME);
        fs::write(
            &props_path,
            "# Test\nmotd=Initial\nserver-port=25565\nmax-players=20\ncustom.keep=yes\n",
        )
        .unwrap();

        let snap = load_server_properties_in_dir(&base, &id, &pm).unwrap();
        assert_eq!(snap.status, ServerPropertiesStatus::Present);
        assert!(snap.file_sha256.is_some());

        // Reject unconfirmed save
        assert!(save_server_properties_in_dir(
            &base,
            SaveServerPropertiesInput {
                instance_id: id.clone(),
                updates: vec![PropertyUpdateItem {
                    key: "motd".to_string(),
                    value: "Changed".to_string(),
                }],
                expected_file_sha256: snap.file_sha256.clone(),
                user_confirmed: false,
            },
            &pm,
        )
        .is_err());

        // First confirmed save creates backup #1
        let saved1 = save_server_properties_in_dir(
            &base,
            SaveServerPropertiesInput {
                instance_id: id.clone(),
                updates: vec![PropertyUpdateItem {
                    key: "motd".to_string(),
                    value: "First Edit".to_string(),
                }],
                expected_file_sha256: snap.file_sha256.clone(),
                user_confirmed: true,
            },
            &pm,
        )
        .unwrap();
        let b1 = saved1.backup_created.expect("backup #1 created");

        // Stale hash conflict rejected (simulating external edit)
        assert!(save_server_properties_in_dir(
            &base,
            SaveServerPropertiesInput {
                instance_id: id.clone(),
                updates: vec![PropertyUpdateItem {
                    key: "max-players".to_string(),
                    value: "30".to_string(),
                }],
                expected_file_sha256: snap.file_sha256.clone(),
                user_confirmed: true,
            },
            &pm,
        )
        .is_err());

        // Second confirmed save creates unique backup #2 without overwriting #1
        let saved2 = save_server_properties_in_dir(
            &base,
            SaveServerPropertiesInput {
                instance_id: id.clone(),
                updates: vec![PropertyUpdateItem {
                    key: "max-players".to_string(),
                    value: "35".to_string(),
                }],
                expected_file_sha256: saved1.snapshot.file_sha256.clone(),
                user_confirmed: true,
            },
            &pm,
        )
        .unwrap();
        let b2 = saved2.backup_created.expect("backup #2 created");
        assert_ne!(b1.backup_id, b2.backup_id);

        // Reject traversal backup IDs, unconfirmed restores, and stale SHA-256 hashes
        assert!(restore_server_properties_backup_in_dir(
            &base,
            RestoreServerPropertiesInput {
                instance_id: id.clone(),
                backup_id: "../server.properties".to_string(),
                expected_file_sha256: saved2.snapshot.file_sha256.clone(),
                user_confirmed: true,
            },
            &pm,
        )
        .is_err());
        assert!(restore_server_properties_backup_in_dir(
            &base,
            RestoreServerPropertiesInput {
                instance_id: id.clone(),
                backup_id: b1.backup_id.clone(),
                expected_file_sha256: saved2.snapshot.file_sha256.clone(),
                user_confirmed: false,
            },
            &pm,
        )
        .is_err());
        assert!(restore_server_properties_backup_in_dir(
            &base,
            RestoreServerPropertiesInput {
                instance_id: id.clone(),
                backup_id: b1.backup_id.clone(),
                expected_file_sha256: snap.file_sha256.clone(),
                user_confirmed: true,
            },
            &pm,
        )
        .is_err());

        // Reject restoring a malformed backup without touching the live file
        let bad_backup_id = "server.properties.backup.9999999999999_1_9999.properties".to_string();
        let backups_dir = _inst_dir
            .join(CONFIG_BACKUPS_PARENT_DIR)
            .join(CONFIG_BACKUPS_SUBDIR);
        fs::write(
            backups_dir.join(&bad_backup_id),
            "motd=OK\nnot-a-valid-line\n",
        )
        .unwrap();
        assert!(restore_server_properties_backup_in_dir(
            &base,
            RestoreServerPropertiesInput {
                instance_id: id.clone(),
                backup_id: bad_backup_id.clone(),
                expected_file_sha256: saved2.snapshot.file_sha256.clone(),
                user_confirmed: true,
            },
            &pm,
        )
        .is_err());
        assert!(fs::read_to_string(&props_path)
            .unwrap()
            .contains("max-players=35"));
        let _ = fs::remove_file(backups_dir.join(&bad_backup_id));

        // Restore backup #1 safely (creates pre-restore backup #3!)
        let restored = restore_server_properties_backup_in_dir(
            &base,
            RestoreServerPropertiesInput {
                instance_id: id.clone(),
                backup_id: b1.backup_id.clone(),
                expected_file_sha256: saved2.snapshot.file_sha256.clone(),
                user_confirmed: true,
            },
            &pm,
        )
        .unwrap();
        assert!(restored.pre_restore_backup.is_some());
        let final_raw = fs::read_to_string(&props_path).unwrap();
        assert!(final_raw.contains("motd=Initial"));
        assert!(final_raw.contains("max-players=20"));
        assert!(final_raw.contains("custom.keep=yes"));

        let listed = list_server_config_backups_in_dir(&base, &id).unwrap();
        assert_eq!(listed.len(), 3);

        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlinked_server_properties() {
        let (base, id, _inst_dir, server_dir) = setup_instance("symlink_reject");
        let pm = ServerProcessManager::default();
        let outside = base.join("outside.properties");
        fs::write(&outside, "motd=External\n").unwrap();
        std::os::unix::fs::symlink(&outside, server_dir.join(SERVER_PROPERTIES_FILE_NAME)).unwrap();

        assert!(load_server_properties_in_dir(&base, &id, &pm).is_err());
        assert!(save_server_properties_in_dir(
            &base,
            SaveServerPropertiesInput {
                instance_id: id,
                updates: vec![PropertyUpdateItem {
                    key: "motd".to_string(),
                    value: "Hijack".to_string(),
                }],
                expected_file_sha256: None,
                user_confirmed: true,
            },
            &pm,
        )
        .is_err());

        let _ = fs::remove_dir_all(&base);
    }
}
