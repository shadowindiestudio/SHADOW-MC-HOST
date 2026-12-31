use crate::error::{AppError, AppResult};
use crate::java_installer::{
    is_symlink_or_reparse_point, validate_directory_chain_no_symlinks,
    verify_subtree_has_no_symlinks,
};
use crate::papermc::validate_minecraft_version;
use crate::startup_config::{validate_startup_config, StartupPreset};
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

pub const INSTANCE_SCHEMA_VERSION: u32 = 1;
pub const INSTANCES_DIR_NAME: &str = "instances";
pub const INSTANCE_FILE_NAME: &str = "instance.json";
pub const MIN_INSTANCE_NAME_LEN: usize = 2;
pub const MAX_INSTANCE_NAME_LEN: usize = 48;
pub const MIN_MEMORY_MB: u32 = 512;
pub const MAX_MEMORY_MB: u32 = 65_536;
#[allow(dead_code)]
pub const DEFAULT_MEMORY_MIN_MB: u32 = 1024;
#[allow(dead_code)]
pub const DEFAULT_MEMORY_MAX_MB: u32 = 2048;
pub const MAX_INSTANCE_FILE_BYTES: u64 = 256 * 1024;

static INSTANCE_ID_COUNTER: AtomicU64 = AtomicU64::new(1);
static FILE_OP_COUNTER: AtomicU64 = AtomicU64::new(1);
static INSTANCE_IO_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

pub(crate) fn instance_io_lock() -> &'static Mutex<()> {
    INSTANCE_IO_LOCK.get_or_init(|| Mutex::new(()))
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum ServerSoftwareKind {
    #[default]
    Papermc,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum InstanceLifecycleState {
    #[default]
    InstanceCreated,
    #[serde(alias = "software_downloaded")]
    PapermcDownloaded,
    EulaRequired,
    EulaAccepted,
    #[serde(alias = "initialized")]
    ServerInitialized,
    ReadyToStart,
    Starting,
    Running,
    Stopping,
    Stopped,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ServerInstanceRecord {
    pub schema_version: u32,
    pub instance_id: String,
    pub name: String,
    pub minecraft_version: String,
    pub server_software: ServerSoftwareKind,
    pub paper_build_id: Option<u64>,
    pub selected_java_id: Option<String>,
    pub selected_java_path: Option<String>,
    pub selected_java_major: Option<u32>,
    pub memory_min_mb: u32,
    pub memory_max_mb: u32,
    #[serde(default)]
    pub startup_preset: StartupPreset,
    #[serde(default)]
    pub jvm_args: Vec<String>,
    pub lifecycle_state: InstanceLifecycleState,
    pub instance_directory: String,
    pub server_directory: String,
    pub logs_directory: String,
    pub backups_directory: String,
    pub created_at_epoch_ms: u64,
    pub updated_at_epoch_ms: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CorruptedInstanceEntry {
    pub folder_name: String,
    pub instance_directory: String,
    pub error: String,
    pub recoverable_rollback: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ServerInstancesListReport {
    pub instances_root: String,
    pub instances: Vec<ServerInstanceRecord>,
    pub corrupted_entries: Vec<CorruptedInstanceEntry>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ServerInstanceMutationResult {
    pub instance: ServerInstanceRecord,
    pub report: ServerInstancesListReport,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeleteServerInstanceResult {
    pub deleted_instance_id: String,
    pub deleted_name: String,
    pub removed_directory: String,
    pub report: ServerInstancesListReport,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateServerInstanceInput {
    pub name: String,
    pub minecraft_version: String,
    pub server_software: ServerSoftwareKind,
    pub paper_build_id: Option<u64>,
    pub selected_java_id: Option<String>,
    pub selected_java_path: Option<String>,
    pub selected_java_major: Option<u32>,
    pub memory_min_mb: u32,
    pub memory_max_mb: u32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateServerInstanceInput {
    pub instance_id: String,
    pub name: String,
    pub minecraft_version: String,
    pub paper_build_id: Option<u64>,
    pub selected_java_id: Option<String>,
    pub selected_java_path: Option<String>,
    pub selected_java_major: Option<u32>,
    pub memory_min_mb: u32,
    pub memory_max_mb: u32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DeleteServerInstanceInput {
    pub instance_id: String,
    pub confirm_delete: bool,
    pub confirm_name: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InstanceIdInput {
    pub instance_id: String,
}

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

pub fn generate_instance_id() -> String {
    let ts_ms = current_epoch_ms();
    let seq = INSTANCE_ID_COUNTER.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    format!("inst_{ts_ms:x}_{pid:x}_{seq:04x}")
}

pub fn validate_instance_id(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.len() < 4 || trimmed.len() > 64 {
        return Err(AppError::InvalidInput(
            "Server instance identifier must be between 4 and 64 characters.".to_string(),
        ));
    }
    if trimmed.starts_with('.')
        || trimmed == "."
        || trimmed == ".."
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(AppError::InvalidInput(
            "Server instance identifier contains invalid or unsafe characters.".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

pub fn validate_instance_name(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput(
            "Instance name is required and cannot be blank.".to_string(),
        ));
    }
    if trimmed.chars().any(|c| c.is_control()) {
        return Err(AppError::InvalidInput(
            "Instance name cannot contain control characters.".to_string(),
        ));
    }
    if trimmed.contains('/') || trimmed.contains('\\') {
        return Err(AppError::InvalidInput(
            "Instance name cannot contain slash characters.".to_string(),
        ));
    }
    let count = trimmed.chars().count();
    if count < MIN_INSTANCE_NAME_LEN {
        return Err(AppError::InvalidInput(format!(
            "Instance name must be at least {MIN_INSTANCE_NAME_LEN} characters long."
        )));
    }
    if count > MAX_INSTANCE_NAME_LEN {
        return Err(AppError::InvalidInput(format!(
            "Instance name must be {MAX_INSTANCE_NAME_LEN} characters or fewer."
        )));
    }
    Ok(trimmed.to_string())
}

pub fn validate_memory_bounds(min_mb: u32, max_mb: u32) -> AppResult<(u32, u32)> {
    if !(MIN_MEMORY_MB..=MAX_MEMORY_MB).contains(&min_mb) {
        return Err(AppError::InvalidInput(format!(
            "Minimum memory allocation must be between {MIN_MEMORY_MB} MiB and {MAX_MEMORY_MB} MiB."
        )));
    }
    if !(MIN_MEMORY_MB..=MAX_MEMORY_MB).contains(&max_mb) {
        return Err(AppError::InvalidInput(format!(
            "Maximum memory allocation must be between {MIN_MEMORY_MB} MiB and {MAX_MEMORY_MB} MiB."
        )));
    }
    if min_mb > max_mb {
        return Err(AppError::InvalidInput(
            "Minimum memory allocation cannot exceed maximum memory allocation.".to_string(),
        ));
    }
    Ok((min_mb, max_mb))
}

fn is_windows_drive_absolute_str(path_str: &str) -> bool {
    let bytes = path_str.as_bytes();
    bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/')
}

pub(crate) fn is_supported_absolute_java_path(trimmed: &str) -> bool {
    if trimmed.starts_with(r"\\?\") || trimmed.starts_with(r"\\") {
        return false;
    }
    if is_windows_drive_absolute_str(trimmed) {
        return true;
    }
    #[cfg(unix)]
    if trimmed.starts_with('/') {
        return true;
    }
    false
}

fn is_windows_store_alias_str(path_str: &str) -> bool {
    let lower = path_str.to_ascii_lowercase();
    lower.contains(r"\microsoft\windowsapps\")
        || lower.contains("/microsoft/windowsapps/")
        || lower.ends_with(r"\microsoft\windowsapps\java.exe")
        || lower.ends_with("/microsoft/windowsapps/java.exe")
}

fn has_valid_java_executable_filename(path_str: &str) -> bool {
    let trimmed_end = path_str.trim_end_matches(['/', '\\']);
    let file_name = trimmed_end.rsplit(['/', '\\']).next().unwrap_or("");
    if is_windows_drive_absolute_str(path_str) {
        file_name.eq_ignore_ascii_case("java.exe")
    } else {
        file_name.eq_ignore_ascii_case("java.exe") || file_name.eq_ignore_ascii_case("java")
    }
}

fn normalize_comparable_path_str(raw: &str) -> String {
    let stripped =
        if raw.len() > 4 && raw.starts_with(r"\\?\") && is_windows_drive_absolute_str(&raw[4..]) {
            &raw[4..]
        } else {
            raw
        };
    stripped
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase()
}

fn validate_optional_java_selection(
    selected_java_id: Option<&str>,
    selected_java_path: Option<&str>,
    selected_java_major: Option<u32>,
) -> AppResult<(Option<String>, Option<String>, Option<u32>)> {
    let id = match selected_java_id {
        Some(raw) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                None
            } else {
                if trimmed.len() > 128 || trimmed.chars().any(|c| c.is_control()) {
                    return Err(AppError::InvalidInput(
                        "Selected Java runtime identifier is invalid.".to_string(),
                    ));
                }
                Some(trimmed.to_string())
            }
        }
        None => None,
    };

    let path = match selected_java_path {
        Some(raw) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                None
            } else {
                if trimmed.len() > 512 || trimmed.chars().any(|c| c.is_control()) {
                    return Err(AppError::InvalidInput(
                        "Selected Java executable path is invalid.".to_string(),
                    ));
                }
                if trimmed.split(['/', '\\']).any(|seg| seg == "..")
                    || Path::new(trimmed)
                        .components()
                        .any(|c| matches!(c, Component::ParentDir))
                {
                    return Err(AppError::InvalidInput(
                        "Selected Java path cannot contain parent traversal segments.".to_string(),
                    ));
                }
                if !is_supported_absolute_java_path(trimmed) {
                    return Err(AppError::InvalidInput(
                        "Selected Java path must be a standard absolute local executable path."
                            .to_string(),
                    ));
                }
                if is_windows_store_alias_str(trimmed) {
                    return Err(AppError::InvalidInput(
                        "Windows Store app execution aliases cannot be used as a Java runtime."
                            .to_string(),
                    ));
                }
                if !has_valid_java_executable_filename(trimmed) {
                    return Err(AppError::InvalidInput(
                        "Selected Java path must point to a java.exe or java executable."
                            .to_string(),
                    ));
                }
                Some(trimmed.to_string())
            }
        }
        None => None,
    };

    let major = match selected_java_major {
        Some(m) => {
            if !(1..=99).contains(&m) {
                return Err(AppError::InvalidInput(
                    "Selected Java major version is out of supported range (1–99).".to_string(),
                ));
            }
            Some(m)
        }
        None => None,
    };

    match (id, path, major) {
        (Some(id_val), Some(path_val), Some(major_val)) => {
            if (id_val.contains('/') || id_val.contains('\\'))
                && normalize_comparable_path_str(&id_val)
                    != normalize_comparable_path_str(&path_val)
            {
                return Err(AppError::InvalidInput(
                    "Selected Java runtime identifier does not match the executable path."
                        .to_string(),
                ));
            }
            Ok((Some(id_val), Some(path_val), Some(major_val)))
        }
        (None, None, None) => Ok((None, None, None)),
        _ => Err(AppError::InvalidInput(
            "Selected Java runtime must specify ID, executable path, and major version together, or leave all unassigned.".to_string(),
        )),
    }
}

fn validate_paper_build_id(build_id: Option<u64>) -> AppResult<Option<u64>> {
    match build_id {
        Some(0) => Err(AppError::InvalidInput(
            "PaperMC build ID must be a positive integer.".to_string(),
        )),
        other => Ok(other),
    }
}

pub fn resolve_instances_root(base_data_dir: &Path) -> PathBuf {
    base_data_dir.join(INSTANCES_DIR_NAME)
}

pub(crate) fn resolve_managed_instance_dir(
    instances_root: &Path,
    instance_id: &str,
) -> AppResult<PathBuf> {
    let valid_id = validate_instance_id(instance_id)?;
    let candidate = instances_root.join(&valid_id);
    if candidate.parent() != Some(instances_root) {
        return Err(AppError::InvalidInput(
            "Instance directory escaped managed instances root.".to_string(),
        ));
    }
    if let Ok(meta) = fs::symlink_metadata(&candidate) {
        if is_symlink_or_reparse_point(&meta) {
            return Err(AppError::InvalidInput(
                "Refused symbolic link or reparse point inside managed instances directory."
                    .to_string(),
            ));
        }
    }
    Ok(candidate)
}

pub(crate) fn verify_existing_instance_containment(
    instances_root: &Path,
    instance_dir: &Path,
) -> AppResult<PathBuf> {
    validate_directory_chain_no_symlinks(instances_root)?;
    let root_meta = fs::symlink_metadata(instances_root).map_err(|_| {
        AppError::InvalidInput("Managed instances directory does not exist.".to_string())
    })?;
    if is_symlink_or_reparse_point(&root_meta) || !root_meta.is_dir() {
        return Err(AppError::InvalidInput(
            "Managed instances root is invalid or is a symbolic link/reparse point.".to_string(),
        ));
    }

    let dir_meta = fs::symlink_metadata(instance_dir).map_err(|_| {
        AppError::InvalidInput("Requested server instance directory was not found.".to_string())
    })?;
    if is_symlink_or_reparse_point(&dir_meta) || !dir_meta.is_dir() {
        return Err(AppError::InvalidInput(
            "Requested server instance path is invalid or is a symbolic link/reparse point."
                .to_string(),
        ));
    }

    let canonical_root = fs::canonicalize(instances_root).map_err(|err| {
        AppError::Internal(format!(
            "Failed resolving managed instances root directory: {err}"
        ))
    })?;
    let canonical_dir = fs::canonicalize(instance_dir).map_err(|err| {
        AppError::Internal(format!("Failed resolving server instance directory: {err}"))
    })?;

    if canonical_dir.parent() != Some(canonical_root.as_path()) {
        return Err(AppError::InvalidInput(
            "Instance directory containment check failed.".to_string(),
        ));
    }

    Ok(canonical_dir)
}

fn paths_match_expected(recorded: &str, expected: &Path) -> bool {
    let expected_str = expected.to_string_lossy();
    if recorded == expected_str.as_ref() {
        return true;
    }
    let rec_norm = normalize_comparable_path_str(recorded);
    let exp_norm = normalize_comparable_path_str(&expected_str);
    if rec_norm == exp_norm {
        return true;
    }
    if let (Ok(rec_canon), Ok(exp_canon)) = (fs::canonicalize(recorded), fs::canonicalize(expected))
    {
        return rec_canon == exp_canon;
    }
    false
}

fn validate_record_integrity(
    record: &ServerInstanceRecord,
    expected_instance_id: &str,
    instance_dir: &Path,
) -> Result<(), String> {
    if record.schema_version != INSTANCE_SCHEMA_VERSION {
        return Err(format!(
            "Unsupported instance schema version {} (expected {}).",
            record.schema_version, INSTANCE_SCHEMA_VERSION
        ));
    }
    let valid_id = validate_instance_id(&record.instance_id).map_err(|e| e.to_string())?;
    if valid_id != expected_instance_id {
        return Err(format!(
            "Instance metadata ID '{valid_id}' does not match folder name '{expected_instance_id}'."
        ));
    }
    validate_instance_name(&record.name).map_err(|e| e.to_string())?;
    validate_minecraft_version(&record.minecraft_version).map_err(|e| e.to_string())?;
    validate_memory_bounds(record.memory_min_mb, record.memory_max_mb)
        .map_err(|e| e.to_string())?;
    validate_startup_config(record.startup_preset, &record.jvm_args).map_err(|e| e.to_string())?;
    validate_paper_build_id(record.paper_build_id).map_err(|e| e.to_string())?;
    validate_optional_java_selection(
        record.selected_java_id.as_deref(),
        record.selected_java_path.as_deref(),
        record.selected_java_major,
    )
    .map_err(|e| e.to_string())?;

    if !paths_match_expected(&record.instance_directory, instance_dir) {
        return Err(
            "Instance metadata instanceDirectory does not match the managed instance folder."
                .to_string(),
        );
    }
    if !paths_match_expected(&record.server_directory, &instance_dir.join("server")) {
        return Err(
            "Instance metadata serverDirectory does not match the managed server subfolder."
                .to_string(),
        );
    }
    if !paths_match_expected(&record.logs_directory, &instance_dir.join("logs")) {
        return Err(
            "Instance metadata logsDirectory does not match the managed logs subfolder."
                .to_string(),
        );
    }
    if !paths_match_expected(&record.backups_directory, &instance_dir.join("backups")) {
        return Err(
            "Instance metadata backupsDirectory does not match the managed backups subfolder."
                .to_string(),
        );
    }
    Ok(())
}

fn unique_sibling_path(instance_dir: &Path, suffix: &str) -> PathBuf {
    loop {
        let seq = FILE_OP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let candidate = instance_dir.join(format!(
            "{INSTANCE_FILE_NAME}.{suffix}.{}.{}.{}",
            std::process::id(),
            current_epoch_ms(),
            seq
        ));
        if fs::symlink_metadata(&candidate).is_err() {
            return candidate;
        }
    }
}

/// Multi-step rollback-assisted file replacement.
/// Attempts a direct rename first; if an existing destination blocks replacement (such as on
/// Windows), moves the destination aside to a unique sibling `.rollback.*` file, renames the new
/// temp file into place, and restores the rollback file if the swap fails. Because this involves
/// multiple filesystem operations when a fallback is needed, a sudden crash mid-swap can leave a
/// valid `.rollback.*` file on disk that `recover_instance_metadata_in_dir` can restore.
fn replace_file_safely(instance_dir: &Path, tmp_path: &Path, dest_file: &Path) -> AppResult<()> {
    match fs::rename(tmp_path, dest_file) {
        Ok(()) => Ok(()),
        Err(primary_err) => {
            let dest_is_regular = match fs::symlink_metadata(dest_file) {
                Ok(meta) => !is_symlink_or_reparse_point(&meta) && meta.is_file(),
                Err(_) => false,
            };

            if !dest_is_regular {
                let _ = fs::remove_file(tmp_path);
                return Err(AppError::FileAccess(format!(
                    "Failed saving instance metadata file safely: {primary_err}"
                )));
            }

            let rollback_path = unique_sibling_path(instance_dir, "rollback");
            if let Err(stage_err) = fs::rename(dest_file, &rollback_path) {
                let _ = fs::remove_file(tmp_path);
                return Err(AppError::FileAccess(format!(
                    "Failed preparing existing instance metadata replacement: {stage_err}"
                )));
            }

            match fs::rename(tmp_path, dest_file) {
                Ok(()) => {
                    let _ = fs::remove_file(&rollback_path);
                    Ok(())
                }
                Err(swap_err) => {
                    let _ = fs::remove_file(tmp_path);
                    match fs::rename(&rollback_path, dest_file) {
                        Ok(()) => Err(AppError::FileAccess(format!(
                            "Failed replacing instance metadata file cleanly; original metadata restored: {swap_err}"
                        ))),
                        Err(restore_err) => {
                            let rb_name = rollback_path
                                .file_name()
                                .map(|n| n.to_string_lossy().to_string())
                                .unwrap_or_else(|| "instance.json.rollback".to_string());
                            Err(AppError::RecoveryRequired(format!(
                                "Failed replacing instance metadata ({swap_err}) and automatic rollback restoration failed ({restore_err}). Original metadata was preserved as '{rb_name}'."
                            )))
                        }
                    }
                }
            }
        }
    }
}

pub(crate) fn write_instance_record_atomically(
    instance_dir: &Path,
    record: &ServerInstanceRecord,
) -> AppResult<()> {
    let instance_file = instance_dir.join(INSTANCE_FILE_NAME);
    if instance_file.parent() != Some(instance_dir) {
        return Err(AppError::Internal(
            "Refused writing instance metadata outside dedicated instance directory.".to_string(),
        ));
    }
    if let Ok(meta) = fs::symlink_metadata(&instance_file) {
        if is_symlink_or_reparse_point(&meta) || !meta.is_file() {
            return Err(AppError::InvalidInput(
                "Refused overwriting instance.json because target is a symbolic link or non-regular file."
                    .to_string(),
            ));
        }
    }

    let serialized = serde_json::to_string_pretty(record).map_err(|err| {
        AppError::Internal(format!(
            "Failed serializing server instance metadata: {err}"
        ))
    })?;

    let tmp_path = unique_sibling_path(instance_dir, "tmp");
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
        return Err(AppError::Internal(format!(
            "Failed writing temporary instance metadata file: {err}"
        )));
    }

    replace_file_safely(instance_dir, &tmp_path, &instance_file)
}

fn read_record_from_metadata_file(
    file_path: &Path,
    instance_dir: &Path,
    folder_name: &str,
) -> Result<ServerInstanceRecord, String> {
    let meta = fs::symlink_metadata(file_path).map_err(|_| {
        "Instance folder is missing instance.json; preserved without overwriting.".to_string()
    })?;
    if is_symlink_or_reparse_point(&meta) || !meta.is_file() {
        return Err("Metadata file is not a regular file.".to_string());
    }
    if meta.len() > MAX_INSTANCE_FILE_BYTES {
        return Err(format!(
            "Metadata file exceeds safety size cap ({MAX_INSTANCE_FILE_BYTES} bytes)."
        ));
    }
    let mut file = OpenOptions::new()
        .read(true)
        .open(file_path)
        .map_err(|err| format!("Could not open metadata file: {err}"))?;
    let meta_after = file
        .metadata()
        .map_err(|err| format!("Could not verify metadata file after opening: {err}"))?;
    if is_symlink_or_reparse_point(&meta_after) || !meta_after.is_file() {
        return Err(
            "Metadata file changed to an unsafe or non-regular file while opening.".to_string(),
        );
    }
    if meta_after.len() > MAX_INSTANCE_FILE_BYTES {
        return Err(format!(
            "Metadata file exceeds safety size cap ({MAX_INSTANCE_FILE_BYTES} bytes)."
        ));
    }
    let mut buf = Vec::new();
    std::io::Read::by_ref(&mut file)
        .take(MAX_INSTANCE_FILE_BYTES + 1)
        .read_to_end(&mut buf)
        .map_err(|err| format!("Could not read metadata file: {err}"))?;
    if (buf.len() as u64) > MAX_INSTANCE_FILE_BYTES {
        return Err(format!(
            "Metadata file exceeded safety size cap ({MAX_INSTANCE_FILE_BYTES} bytes) while reading."
        ));
    }
    let record: ServerInstanceRecord = serde_json::from_slice(&buf)
        .map_err(|err| format!("Corrupted instance metadata JSON: {err}"))?;
    validate_record_integrity(&record, folder_name, instance_dir)?;
    Ok(record)
}

pub(crate) fn read_instance_record_in_dir(
    instance_dir: &Path,
    folder_name: &str,
) -> Result<ServerInstanceRecord, String> {
    let instance_file = instance_dir.join(INSTANCE_FILE_NAME);
    read_record_from_metadata_file(&instance_file, instance_dir, folder_name)
}

fn find_latest_valid_rollback_file(
    instance_dir: &Path,
    folder_name: &str,
) -> Option<(PathBuf, ServerInstanceRecord)> {
    let entries = fs::read_dir(instance_dir).ok()?;
    let prefix = format!("{INSTANCE_FILE_NAME}.rollback.");
    let mut candidates: Vec<(SystemTime, PathBuf, ServerInstanceRecord)> = Vec::new();

    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.starts_with(&prefix) {
            continue;
        }
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if is_symlink_or_reparse_point(&meta) || !meta.is_file() {
            continue;
        }
        if let Ok(record) = read_record_from_metadata_file(&path, instance_dir, folder_name) {
            let modified = meta.modified().unwrap_or(UNIX_EPOCH);
            candidates.push((modified, path, record));
        }
    }

    candidates.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
    candidates
        .into_iter()
        .next()
        .map(|(_, path, record)| (path, record))
}

pub(crate) fn collect_instances_unlocked(
    instances_root: &Path,
) -> AppResult<ServerInstancesListReport> {
    let root_display = instances_root.to_string_lossy().to_string();
    if fs::symlink_metadata(instances_root).is_err() {
        return Ok(ServerInstancesListReport {
            instances_root: root_display,
            instances: Vec::new(),
            corrupted_entries: Vec::new(),
        });
    }

    validate_directory_chain_no_symlinks(instances_root)?;
    let root_meta = fs::symlink_metadata(instances_root).map_err(|err| {
        AppError::Internal(format!(
            "Could not inspect managed instances directory: {err}"
        ))
    })?;
    if is_symlink_or_reparse_point(&root_meta) || !root_meta.is_dir() {
        return Err(AppError::Internal(
            "Managed instances path is not a safe directory.".to_string(),
        ));
    }

    let entries = fs::read_dir(instances_root).map_err(|err| {
        AppError::Internal(format!("Could not read managed instances directory: {err}"))
    })?;

    let mut instances = Vec::new();
    let mut corrupted_entries = Vec::new();

    for entry_res in entries {
        let Ok(entry) = entry_res else {
            continue;
        };
        let path = entry.path();
        let folder_name = entry.file_name().to_string_lossy().to_string();
        if folder_name.starts_with('.') {
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if is_symlink_or_reparse_point(&meta) {
            corrupted_entries.push(CorruptedInstanceEntry {
                folder_name,
                instance_directory: path.to_string_lossy().to_string(),
                error: "Skipped symbolic link or reparse point inside managed instances directory."
                    .to_string(),
                recoverable_rollback: false,
            });
            continue;
        }
        if !meta.is_dir() {
            continue;
        }

        if let Err(err) = validate_instance_id(&folder_name) {
            corrupted_entries.push(CorruptedInstanceEntry {
                folder_name,
                instance_directory: path.to_string_lossy().to_string(),
                error: err.to_string(),
                recoverable_rollback: false,
            });
            continue;
        }

        match read_instance_record_in_dir(&path, &folder_name) {
            Ok(record) => instances.push(record),
            Err(err) => {
                let recoverable_rollback =
                    find_latest_valid_rollback_file(&path, &folder_name).is_some();
                let final_err = if recoverable_rollback {
                    format!(
                        "{err} A verified rollback metadata backup was found and can be restored."
                    )
                } else {
                    err
                };
                corrupted_entries.push(CorruptedInstanceEntry {
                    folder_name,
                    instance_directory: path.to_string_lossy().to_string(),
                    error: final_err,
                    recoverable_rollback,
                });
            }
        }
    }

    instances.sort_by(|a, b| {
        b.updated_at_epoch_ms
            .cmp(&a.updated_at_epoch_ms)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    corrupted_entries.sort_by(|a, b| a.folder_name.cmp(&b.folder_name));

    Ok(ServerInstancesListReport {
        instances_root: root_display,
        instances,
        corrupted_entries,
    })
}

pub fn list_server_instances_in_dir(base_data_dir: &Path) -> AppResult<ServerInstancesListReport> {
    let _guard = instance_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let instances_root = resolve_instances_root(base_data_dir);
    collect_instances_unlocked(&instances_root)
}

pub fn create_server_instance_in_dir(
    base_data_dir: &Path,
    input: CreateServerInstanceInput,
) -> AppResult<ServerInstanceMutationResult> {
    let name = validate_instance_name(&input.name)?;
    let minecraft_version = validate_minecraft_version(&input.minecraft_version)?;
    let paper_build_id = validate_paper_build_id(input.paper_build_id)?;
    let (selected_java_id, selected_java_path, selected_java_major) =
        validate_optional_java_selection(
            input.selected_java_id.as_deref(),
            input.selected_java_path.as_deref(),
            input.selected_java_major,
        )?;
    let (memory_min_mb, memory_max_mb) =
        validate_memory_bounds(input.memory_min_mb, input.memory_max_mb)?;

    let _guard = instance_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    let instances_root = resolve_instances_root(base_data_dir);
    validate_directory_chain_no_symlinks(&instances_root)?;
    fs::create_dir_all(&instances_root).map_err(|err| {
        AppError::Internal(format!(
            "Could not create managed instances directory: {err}"
        ))
    })?;

    let existing = collect_instances_unlocked(&instances_root)?;
    let name_lower = name.trim().to_lowercase();
    if existing
        .instances
        .iter()
        .any(|inst| inst.name.trim().to_lowercase() == name_lower)
    {
        return Err(AppError::InvalidInput(format!(
            "An instance named '{name}' already exists. Choose a distinct server instance name."
        )));
    }

    let instance_id = loop {
        let candidate_id = generate_instance_id();
        let candidate_dir = resolve_managed_instance_dir(&instances_root, &candidate_id)?;
        if fs::symlink_metadata(&candidate_dir).is_err() {
            break candidate_id;
        }
    };

    let instance_dir = resolve_managed_instance_dir(&instances_root, &instance_id)?;
    let server_dir = instance_dir.join("server");
    let logs_dir = instance_dir.join("logs");
    let backups_dir = instance_dir.join("backups");

    let prepare_res = (|| -> std::io::Result<()> {
        fs::create_dir(&instance_dir)?;
        fs::create_dir(&server_dir)?;
        fs::create_dir(&logs_dir)?;
        fs::create_dir(&backups_dir)?;
        Ok(())
    })();

    if let Err(err) = prepare_res {
        let _ = fs::remove_dir_all(&instance_dir);
        return Err(AppError::Internal(format!(
            "Failed creating server instance folders: {err}"
        )));
    }

    let now = current_epoch_ms();
    let record = ServerInstanceRecord {
        schema_version: INSTANCE_SCHEMA_VERSION,
        instance_id,
        name,
        minecraft_version,
        server_software: input.server_software,
        paper_build_id,
        selected_java_id,
        selected_java_path,
        selected_java_major,
        memory_min_mb,
        memory_max_mb,
        startup_preset: StartupPreset::Conservative,
        jvm_args: Vec::new(),
        // Stage 06 strictly initializes metadata/folders only; Stage 07+ handles JAR download/init/launch.
        lifecycle_state: InstanceLifecycleState::InstanceCreated,
        instance_directory: instance_dir.to_string_lossy().to_string(),
        server_directory: server_dir.to_string_lossy().to_string(),
        logs_directory: logs_dir.to_string_lossy().to_string(),
        backups_directory: backups_dir.to_string_lossy().to_string(),
        created_at_epoch_ms: now,
        updated_at_epoch_ms: now,
    };

    if let Err(err) = write_instance_record_atomically(&instance_dir, &record) {
        let _ = fs::remove_dir_all(&instance_dir);
        return Err(err);
    }

    let report = collect_instances_unlocked(&instances_root)?;
    Ok(ServerInstanceMutationResult {
        instance: record,
        report,
    })
}

pub fn update_server_instance_in_dir(
    base_data_dir: &Path,
    input: UpdateServerInstanceInput,
) -> AppResult<ServerInstanceMutationResult> {
    let instance_id = validate_instance_id(&input.instance_id)?;
    let name = validate_instance_name(&input.name)?;
    let minecraft_version = validate_minecraft_version(&input.minecraft_version)?;
    let paper_build_id = validate_paper_build_id(input.paper_build_id)?;
    let (selected_java_id, selected_java_path, selected_java_major) =
        validate_optional_java_selection(
            input.selected_java_id.as_deref(),
            input.selected_java_path.as_deref(),
            input.selected_java_major,
        )?;
    let (memory_min_mb, memory_max_mb) =
        validate_memory_bounds(input.memory_min_mb, input.memory_max_mb)?;

    let _guard = instance_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    let instances_root = resolve_instances_root(base_data_dir);
    let instance_dir = resolve_managed_instance_dir(&instances_root, &instance_id)?;
    verify_existing_instance_containment(&instances_root, &instance_dir)?;

    let existing_list = collect_instances_unlocked(&instances_root)?;
    let name_lower = name.trim().to_lowercase();
    if existing_list.instances.iter().any(|inst| {
        inst.instance_id != instance_id && inst.name.trim().to_lowercase() == name_lower
    }) {
        return Err(AppError::InvalidInput(format!(
            "Another instance named '{name}' already exists."
        )));
    }

    let current =
        read_instance_record_in_dir(&instance_dir, &instance_id).map_err(AppError::InvalidInput)?;

    let updated = ServerInstanceRecord {
        schema_version: INSTANCE_SCHEMA_VERSION,
        instance_id: current.instance_id,
        name,
        minecraft_version,
        server_software: current.server_software,
        paper_build_id,
        selected_java_id,
        selected_java_path,
        selected_java_major,
        memory_min_mb,
        memory_max_mb,
        startup_preset: current.startup_preset,
        jvm_args: current.jvm_args,
        lifecycle_state: current.lifecycle_state,
        instance_directory: instance_dir.to_string_lossy().to_string(),
        server_directory: instance_dir.join("server").to_string_lossy().to_string(),
        logs_directory: instance_dir.join("logs").to_string_lossy().to_string(),
        backups_directory: instance_dir.join("backups").to_string_lossy().to_string(),
        created_at_epoch_ms: current.created_at_epoch_ms,
        updated_at_epoch_ms: current_epoch_ms(),
    };

    write_instance_record_atomically(&instance_dir, &updated)?;
    let report = collect_instances_unlocked(&instances_root)?;

    Ok(ServerInstanceMutationResult {
        instance: updated,
        report,
    })
}

pub(crate) fn update_instance_lifecycle_in_dir(
    base_data_dir: &Path,
    instance_id: &str,
    new_lifecycle_state: InstanceLifecycleState,
    new_paper_build_id: Option<u64>,
) -> AppResult<ServerInstanceRecord> {
    let valid_id = validate_instance_id(instance_id)?;
    let _guard = instance_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    let instances_root = resolve_instances_root(base_data_dir);
    let instance_dir = resolve_managed_instance_dir(&instances_root, &valid_id)?;
    let canonical_dir = verify_existing_instance_containment(&instances_root, &instance_dir)?;

    let mut current =
        read_instance_record_in_dir(&canonical_dir, &valid_id).map_err(AppError::InvalidInput)?;

    let build_id = match new_paper_build_id {
        Some(bid) => validate_paper_build_id(Some(bid))?,
        None => current.paper_build_id,
    };

    if current.lifecycle_state == new_lifecycle_state && current.paper_build_id == build_id {
        return Ok(current);
    }

    current.lifecycle_state = new_lifecycle_state;
    current.paper_build_id = build_id;
    current.updated_at_epoch_ms = current_epoch_ms();
    write_instance_record_atomically(&canonical_dir, &current)?;
    Ok(current)
}

pub fn recover_instance_metadata_in_dir(
    base_data_dir: &Path,
    instance_id: &str,
) -> AppResult<ServerInstanceMutationResult> {
    let valid_id = validate_instance_id(instance_id)?;
    let _guard = instance_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    let instances_root = resolve_instances_root(base_data_dir);
    let instance_dir = resolve_managed_instance_dir(&instances_root, &valid_id)?;
    let canonical_dir = verify_existing_instance_containment(&instances_root, &instance_dir)?;

    let (_, recovered_record) = find_latest_valid_rollback_file(&canonical_dir, &valid_id)
        .or_else(|| find_latest_valid_rollback_file(&instance_dir, &valid_id))
        .ok_or_else(|| {
            AppError::InvalidInput(
                "No verified rollback metadata file was found for this server instance."
                    .to_string(),
            )
        })?;

    let instance_file = instance_dir.join(INSTANCE_FILE_NAME);
    if let Ok(meta) = fs::symlink_metadata(&instance_file) {
        if is_symlink_or_reparse_point(&meta) {
            return Err(AppError::InvalidInput(
                "Refused symbolic link at instance.json during metadata recovery.".to_string(),
            ));
        }
        let corrupt_backup = unique_sibling_path(&instance_dir, "corrupt");
        fs::rename(&instance_file, &corrupt_backup).map_err(|err| {
            AppError::Internal(format!(
                "Could not back up damaged instance.json before recovery: {err}"
            ))
        })?;
    }

    // Write recovered metadata using atomic temp-file swap while leaving the `.rollback.*` file intact.
    write_instance_record_atomically(&instance_dir, &recovered_record)?;
    let report = collect_instances_unlocked(&instances_root)?;
    let final_record = report
        .instances
        .iter()
        .find(|i| i.instance_id == valid_id)
        .cloned()
        .unwrap_or(recovered_record);

    Ok(ServerInstanceMutationResult {
        instance: final_record,
        report,
    })
}

pub fn delete_server_instance_in_dir(
    base_data_dir: &Path,
    input: DeleteServerInstanceInput,
) -> AppResult<DeleteServerInstanceResult> {
    if !input.confirm_delete {
        return Err(AppError::InvalidInput(
            "Explicit deletion confirmation is required before removing an instance folder."
                .to_string(),
        ));
    }

    let instance_id = validate_instance_id(&input.instance_id)?;
    let confirm_name = input.confirm_name.trim();
    if confirm_name.is_empty() {
        return Err(AppError::InvalidInput(
            "Type the exact server instance name to confirm deletion.".to_string(),
        ));
    }

    let _guard = instance_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    let instances_root = resolve_instances_root(base_data_dir);
    let instance_dir = resolve_managed_instance_dir(&instances_root, &instance_id)?;
    let canonical_dir = verify_existing_instance_containment(&instances_root, &instance_dir)?;

    let existing = read_instance_record_in_dir(&canonical_dir, &instance_id)
        .map_err(AppError::InvalidInput)?;

    if confirm_name != existing.name {
        return Err(AppError::InvalidInput(format!(
            "Confirmation name did not match '{}'. No files were removed.",
            existing.name
        )));
    }

    verify_subtree_has_no_symlinks(&canonical_dir)?;

    let removed_directory = canonical_dir.to_string_lossy().to_string();
    if let Err(err) = fs::remove_dir_all(&canonical_dir) {
        let partial = canonical_dir.exists();
        return Err(AppError::Internal(if partial {
            format!(
                "Failed removing server instance directory completely; partial files may remain in '{removed_directory}': {err}"
            )
        } else {
            format!("Failed removing server instance directory: {err}")
        }));
    }

    let report = collect_instances_unlocked(&instances_root)?;
    Ok(DeleteServerInstanceResult {
        deleted_instance_id: instance_id,
        deleted_name: existing.name,
        removed_directory,
        report,
    })
}

pub fn to_explorer_compatible_path(canonical_dir: &Path) -> AppResult<PathBuf> {
    let raw = canonical_dir.to_string_lossy();
    if let Some(rest) = raw.strip_prefix(r"\\?\") {
        let rest_upper = rest.to_ascii_uppercase();
        if rest_upper.starts_with(r"UNC\") || rest_upper.starts_with("VOLUME{") {
            return Err(AppError::InvalidInput(
                "Refused opening Windows UNC or volume device path in Explorer.".to_string(),
            ));
        }
        if is_windows_drive_absolute_str(rest) {
            return Ok(PathBuf::from(rest));
        }
        return Err(AppError::InvalidInput(
            "Refused opening unsupported extended Windows device path in Explorer.".to_string(),
        ));
    }
    if raw.starts_with(r"\\") {
        return Err(AppError::InvalidInput(
            "Refused opening network UNC share path in Explorer.".to_string(),
        ));
    }
    Ok(canonical_dir.to_path_buf())
}

pub fn open_instance_folder_in_dir(base_data_dir: &Path, instance_id: &str) -> AppResult<String> {
    let valid_id = validate_instance_id(instance_id)?;
    let _guard = instance_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let instances_root = resolve_instances_root(base_data_dir);
    let instance_dir = resolve_managed_instance_dir(&instances_root, &valid_id)?;
    let canonical_dir = verify_existing_instance_containment(&instances_root, &instance_dir)?;
    let explorer_path = to_explorer_compatible_path(&canonical_dir)?;

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .arg(&explorer_path)
            .spawn()
            .map_err(|err| {
                AppError::Internal(format!(
                    "Could not open Windows Explorer for instance folder: {err}"
                ))
            })?;
        Ok(explorer_path.to_string_lossy().to_string())
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = explorer_path;
        Err(AppError::InvalidInput(
            "Opening folders in Windows Explorer is only supported on Windows 10/11.".to_string(),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_base(label: &str) -> PathBuf {
        let seq = INSTANCE_ID_COUNTER.fetch_add(1, Ordering::Relaxed);
        std::env::temp_dir().join(format!(
            "shadow_mc_host_instances_{label}_{}_{}",
            std::process::id(),
            seq
        ))
    }

    #[test]
    fn creates_lists_updates_and_deletes_instance_safely() {
        let base = temp_base("crud");
        let _ = fs::remove_dir_all(&base);

        // Empty list before creation
        let empty = list_server_instances_in_dir(&base).expect("empty list");
        assert!(empty.instances.is_empty());
        assert!(empty.corrupted_entries.is_empty());

        // Create instance
        let created = create_server_instance_in_dir(
            &base,
            CreateServerInstanceInput {
                name: "Survival Realm".to_string(),
                minecraft_version: "1.21.11".to_string(),
                server_software: ServerSoftwareKind::Papermc,
                paper_build_id: Some(102),
                selected_java_id: Some("java_21".to_string()),
                selected_java_path: Some(r"C:\Program Files\Java\jdk-21\bin\java.exe".to_string()),
                selected_java_major: Some(21),
                memory_min_mb: 1024,
                memory_max_mb: 4096,
            },
        )
        .expect("create instance");

        assert_eq!(created.instance.name, "Survival Realm");
        assert_eq!(
            created.instance.lifecycle_state,
            InstanceLifecycleState::InstanceCreated
        );
        assert!(Path::new(&created.instance.server_directory).is_dir());
        assert!(Path::new(&created.instance.logs_directory).is_dir());
        assert!(Path::new(&created.instance.backups_directory).is_dir());
        assert!(Path::new(&created.instance.instance_directory)
            .join("instance.json")
            .is_file());

        // Duplicate name rejected (case-insensitive)
        let dup = create_server_instance_in_dir(
            &base,
            CreateServerInstanceInput {
                name: "survival realm".to_string(),
                minecraft_version: "1.21.11".to_string(),
                server_software: ServerSoftwareKind::Papermc,
                paper_build_id: None,
                selected_java_id: None,
                selected_java_path: None,
                selected_java_major: None,
                memory_min_mb: 1024,
                memory_max_mb: 2048,
            },
        );
        assert!(dup.is_err());

        // Update instance preserves lifecycle_state and directories
        let updated = update_server_instance_in_dir(
            &base,
            UpdateServerInstanceInput {
                instance_id: created.instance.instance_id.clone(),
                name: "Survival SMP".to_string(),
                minecraft_version: "1.21.11".to_string(),
                paper_build_id: Some(115),
                selected_java_id: Some("java_21".to_string()),
                selected_java_path: Some(r"C:\Program Files\Java\jdk-21\bin\java.exe".to_string()),
                selected_java_major: Some(21),
                memory_min_mb: 2048,
                memory_max_mb: 6144,
            },
        )
        .expect("update instance");
        assert_eq!(updated.instance.name, "Survival SMP");
        assert_eq!(updated.instance.memory_max_mb, 6144);
        assert_eq!(
            updated.instance.lifecycle_state,
            InstanceLifecycleState::InstanceCreated
        );

        // Wrong confirmation name blocks deletion
        let bad_del = delete_server_instance_in_dir(
            &base,
            DeleteServerInstanceInput {
                instance_id: created.instance.instance_id.clone(),
                confirm_delete: true,
                confirm_name: "Wrong Name".to_string(),
            },
        );
        assert!(bad_del.is_err());
        assert!(Path::new(&created.instance.instance_directory).is_dir());

        // Exact confirmation removes directory safely
        let deleted = delete_server_instance_in_dir(
            &base,
            DeleteServerInstanceInput {
                instance_id: created.instance.instance_id.clone(),
                confirm_delete: true,
                confirm_name: "Survival SMP".to_string(),
            },
        )
        .expect("delete instance");
        assert!(deleted.report.instances.is_empty());
        assert!(!Path::new(&created.instance.instance_directory).exists());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn preserves_corrupted_instance_folders_and_validates_inputs() {
        let base = temp_base("corrupt_and_validation");
        let _ = fs::remove_dir_all(&base);

        let instances_root = resolve_instances_root(&base);
        let corrupt_dir = instances_root.join("inst_corrupt_01");
        let world_dir = corrupt_dir.join("server").join("world");
        fs::create_dir_all(&world_dir).expect("create world folder");
        fs::write(world_dir.join("level.dat"), b"world-bytes").expect("write world marker");
        fs::write(corrupt_dir.join("instance.json"), b"{bad json").expect("write bad json");

        let report = list_server_instances_in_dir(&base).expect("list with corrupt");
        assert!(report.instances.is_empty());
        assert_eq!(report.corrupted_entries.len(), 1);
        assert_eq!(report.corrupted_entries[0].folder_name, "inst_corrupt_01");
        assert!(world_dir.join("level.dat").exists());

        // Reject invalid memory bounds
        assert!(validate_memory_bounds(256, 2048).is_err());
        assert!(validate_memory_bounds(4096, 2048).is_err());
        // Reject traversal instance IDs
        assert!(validate_instance_id("../escape").is_err());
        assert!(validate_instance_id(".hidden").is_err());
        // Reject bad instance names
        assert!(validate_instance_name(" ").is_err());
        assert!(validate_instance_name("bad/name").is_err());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn enforces_b1_b2_b3_b4_b6_hardening_rules_and_rollback_recovery() {
        let base = temp_base("stage06_2_hardening");
        let _ = fs::remove_dir_all(&base);

        // B1: Explorer extended prefix normalization and UNC/Volume rejection
        assert_eq!(
            to_explorer_compatible_path(Path::new(r"\\?\C:\Users\Owner\AppData\Roaming\inst_1"))
                .unwrap()
                .to_string_lossy(),
            r"C:\Users\Owner\AppData\Roaming\inst_1"
        );
        assert!(to_explorer_compatible_path(Path::new(r"\\?\UNC\server\share")).is_err());
        assert!(to_explorer_compatible_path(Path::new(r"\\?\Volume{abc}\inst")).is_err());
        assert!(to_explorer_compatible_path(Path::new(r"\\server\share")).is_err());

        // B2: Partial Java tuple, WindowsApps alias, non-java filename, and relative path rejected
        assert!(validate_optional_java_selection(Some("j21"), None, Some(21)).is_err());
        assert!(validate_optional_java_selection(
            Some("alias"),
            Some(r"C:\Users\Owner\AppData\Local\Microsoft\WindowsApps\java.exe"),
            Some(21),
        )
        .is_err());
        assert!(validate_optional_java_selection(
            Some("bad"),
            Some(r"C:\Windows\System32\cmd.exe"),
            Some(21),
        )
        .is_err());
        assert!(
            validate_optional_java_selection(Some("rel"), Some(r"bin\java.exe"), Some(21)).is_err()
        );
        assert!(validate_optional_java_selection(
            Some(r"C:\Java\17\bin\java.exe"),
            Some(r"C:\Java\21\bin\java.exe"),
            Some(21),
        )
        .is_err());

        // B4: Unicode case-insensitive duplicate check
        let first = create_server_instance_in_dir(
            &base,
            CreateServerInstanceInput {
                name: "Über Realm".to_string(),
                minecraft_version: "1.21.11".to_string(),
                server_software: ServerSoftwareKind::Papermc,
                paper_build_id: None,
                selected_java_id: None,
                selected_java_path: None,
                selected_java_major: None,
                memory_min_mb: 1024,
                memory_max_mb: 2048,
            },
        )
        .expect("create unicode named instance");
        assert!(create_server_instance_in_dir(
            &base,
            CreateServerInstanceInput {
                name: "über realm".to_string(),
                minecraft_version: "1.21.11".to_string(),
                server_software: ServerSoftwareKind::Papermc,
                paper_build_id: None,
                selected_java_id: None,
                selected_java_path: None,
                selected_java_major: None,
                memory_min_mb: 1024,
                memory_max_mb: 2048,
            },
        )
        .is_err());

        // B3: Tampered directory path or unknown field inside instance.json is flagged as corrupted
        let inst_dir = PathBuf::from(&first.instance.instance_directory);
        let mut tampered_record = first.instance.clone();
        tampered_record.server_directory = r"C:\Outside\Elsewhere".to_string();
        fs::write(
            inst_dir.join(INSTANCE_FILE_NAME),
            serde_json::to_string_pretty(&tampered_record).unwrap(),
        )
        .unwrap();
        let tampered_list = list_server_instances_in_dir(&base).unwrap();
        assert!(tampered_list.instances.is_empty());
        assert_eq!(tampered_list.corrupted_entries.len(), 1);
        assert!(!tampered_list.corrupted_entries[0].recoverable_rollback);

        // B6: Missing instance.json + valid rollback metadata offers recovery without discarding rollback
        let rollback_path = inst_dir.join("instance.json.rollback.1.1.1");
        fs::write(
            &rollback_path,
            serde_json::to_string_pretty(&first.instance).unwrap(),
        )
        .unwrap();
        let listed_with_rollback = list_server_instances_in_dir(&base).unwrap();
        assert_eq!(listed_with_rollback.corrupted_entries.len(), 1);
        assert!(listed_with_rollback.corrupted_entries[0].recoverable_rollback);

        let recovered =
            recover_instance_metadata_in_dir(&base, &first.instance.instance_id).unwrap();
        assert_eq!(recovered.instance.name, "Über Realm");
        assert_eq!(recovered.report.instances.len(), 1);
        assert!(recovered.report.corrupted_entries.is_empty());
        assert!(rollback_path.exists());

        // B6: Subtree symlink inside instance blocks delete_server_instance_in_dir
        #[cfg(unix)]
        {
            let outside_dir = temp_base("outside_target");
            fs::create_dir_all(&outside_dir).unwrap();
            let marker = outside_dir.join("keep.txt");
            fs::write(&marker, b"keep").unwrap();
            std::os::unix::fs::symlink(
                &outside_dir,
                Path::new(&first.instance.server_directory).join("linked_dir"),
            )
            .unwrap();
            let blocked = delete_server_instance_in_dir(
                &base,
                DeleteServerInstanceInput {
                    instance_id: first.instance.instance_id.clone(),
                    confirm_delete: true,
                    confirm_name: "Über Realm".to_string(),
                },
            );
            assert!(blocked.is_err());
            assert!(marker.exists());
            let _ = fs::remove_dir_all(&outside_dir);
        }

        let _ = fs::remove_dir_all(&base);
    }
}
