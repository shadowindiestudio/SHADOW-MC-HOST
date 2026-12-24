use crate::error::{AppError, AppResult};
use crate::java_compatibility::{
    assess_compatibility, lookup_documented_paper_rule, CompatibilityAssessmentStatus,
    JavaCompatibilityCandidate,
};
use crate::java_detection::{
    inspect_single_executable_path, JavaInstallation, JavaValidationStatus,
};
use crate::java_installer::{
    is_symlink_or_reparse_point, validate_directory_chain_no_symlinks, validate_sha256_hex,
    verify_subtree_has_no_symlinks,
};
use crate::papermc::{
    get_papermc_version_details, validate_minecraft_version, validate_papermc_download_url,
    validate_parsed_papermc_url, PaperCacheState,
};
use crate::server_instances::{
    instance_io_lock, is_supported_absolute_java_path, read_instance_record_in_dir,
    resolve_instances_root, resolve_managed_instance_dir, update_instance_lifecycle_in_dir,
    validate_instance_id, verify_existing_instance_containment, InstanceLifecycleState,
    ServerInstanceRecord,
};
use crate::startup_config::{build_effective_launch_args, validate_startup_config, StartupPreset};
use reqwest::redirect;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, VecDeque};
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use zip::ZipArchive;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub const MINECRAFT_EULA_URL: &str = "https://aka.ms/MinecraftEULA";
pub const SERVER_STATE_FILE_NAME: &str = "server-state.json";
pub const SERVER_STATE_SCHEMA_VERSION: u32 = 1;
pub const MAX_SERVER_STATE_BYTES: u64 = 128 * 1024;
pub const MAX_PAPER_JAR_BYTES: u64 = 250 * 1024 * 1024;
pub const MAX_EULA_FILE_BYTES: u64 = 16 * 1024;
pub const MAX_CONSOLE_LINES: usize = 1000;
pub const MAX_CONSOLE_LINE_LEN: usize = 2000;
pub const MAX_CONSOLE_LINE_BYTES: usize = 4 * 1024;
pub const DEFAULT_GRACEFUL_STOP_TIMEOUT: Duration = Duration::from_secs(20);
pub const DEFAULT_STARTUP_READINESS_TIMEOUT: Duration = Duration::from_secs(120);
const SHUTDOWN_GRACEFUL_WAIT: Duration = Duration::from_secs(3);
const MAX_SHUTDOWN_REAP_WAIT: Duration = Duration::from_secs(2);
const DOWNLOAD_CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const DOWNLOAD_TOTAL_TIMEOUT: Duration = Duration::from_secs(600);

static LIFECYCLE_OP_COUNTER: AtomicU64 = AtomicU64::new(1);

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

fn next_unique_op_id(prefix: &str) -> String {
    let seq = LIFECYCLE_OP_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!(
        "{prefix}_{:x}_{:x}_{seq:04x}",
        current_epoch_ms(),
        std::process::id()
    )
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ServerDownloadPhase {
    Idle,
    Downloading,
    Verifying,
    Installing,
    Completed,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum EulaStatusKind {
    Missing,
    Accepted,
    Declined,
    Malformed,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ConsoleStreamKind {
    Stdout,
    Stderr,
    System,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum ServerReadinessState {
    #[default]
    NotRunning,
    Starting,
    Ready,
    UnknownTimedOut,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ConsoleLogLine {
    pub seq: u64,
    pub timestamp_epoch_ms: u64,
    pub stream: ConsoleStreamKind,
    pub line: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct JavaPreflightReport {
    pub valid: bool,
    pub compatible: bool,
    pub required_minimum_java: Option<u32>,
    pub documented_recommended_java: Option<u32>,
    pub selected_java_major: Option<u32>,
    pub selected_java_path: Option<String>,
    pub detected_actual_major: Option<u32>,
    pub summary: String,
    pub guidance: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PaperDownloadProgress {
    pub operation_id: String,
    pub instance_id: String,
    pub minecraft_version: String,
    pub build_id: u64,
    pub file_name: String,
    pub phase: ServerDownloadPhase,
    pub bytes_downloaded: u64,
    pub total_bytes: Option<u64>,
    pub message: String,
    pub verification_summary: Option<String>,
    pub error_detail: Option<String>,
    pub updated_at_epoch_ms: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InstanceLifecycleSnapshot {
    pub instance_id: String,
    pub lifecycle_state: InstanceLifecycleState,
    pub installed_jar_name: Option<String>,
    pub installed_paper_version: Option<String>,
    pub installed_paper_build_id: Option<u64>,
    pub installed_jar_sha256: Option<String>,
    pub installed_jar_verified: bool,
    pub jar_verification_note: Option<String>,
    pub eula_status: EulaStatusKind,
    pub eula_url: String,
    pub eula_accepted_at_epoch_ms: Option<u64>,
    pub server_initialized: bool,
    pub server_properties_exists: bool,
    pub java_preflight: JavaPreflightReport,
    pub process_running: bool,
    pub process_pid: Option<u32>,
    pub stop_timed_out: bool,
    pub readiness_state: ServerReadinessState,
    pub readiness_timed_out: bool,
    pub readiness_timeout_secs: u64,
    pub startup_elapsed_ms: Option<u64>,
    pub unexpected_exit: bool,
    pub restart_required: bool,
    pub restart_required_reason: Option<String>,
    pub effective_launch_args: Vec<String>,
    pub can_download: bool,
    pub can_accept_eula: bool,
    pub can_initialize: bool,
    pub can_start: bool,
    pub can_stop: bool,
    pub can_force_stop: bool,
    pub last_exit_code: Option<i32>,
    pub last_error: Option<String>,
    pub blocking_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ConsoleOutputReport {
    pub instance_id: String,
    pub lifecycle_state: InstanceLifecycleState,
    pub process_running: bool,
    pub process_pid: Option<u32>,
    pub stop_timed_out: bool,
    pub readiness_state: ServerReadinessState,
    pub readiness_timed_out: bool,
    pub unexpected_exit: bool,
    pub last_exit_code: Option<i32>,
    pub last_error: Option<String>,
    pub lines: Vec<ConsoleLogLine>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StartPaperDownloadInput {
    pub instance_id: String,
    pub build_id: Option<u64>,
    pub confirm_replace_existing_jar: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AcceptEulaInput {
    pub instance_id: String,
    pub accepted: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ForceStopServerInput {
    pub instance_id: String,
    pub confirm_force_stop: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ServerLifecycleStateFile {
    pub schema_version: u32,
    pub installed_jar_name: Option<String>,
    pub installed_paper_version: Option<String>,
    pub installed_paper_build_id: Option<u64>,
    pub installed_jar_sha256: Option<String>,
    pub installed_jar_size_bytes: Option<u64>,
    pub verification_note: Option<String>,
    pub eula_accepted_at_epoch_ms: Option<u64>,
    pub server_initialized_at_epoch_ms: Option<u64>,
    pub last_exit_code: Option<i32>,
    pub last_error: Option<String>,
    #[serde(default)]
    pub unexpected_exit: bool,
    pub last_stopped_at_epoch_ms: Option<u64>,
    pub updated_at_epoch_ms: u64,
}

impl ServerLifecycleStateFile {
    fn new_empty() -> Self {
        Self {
            schema_version: SERVER_STATE_SCHEMA_VERSION,
            updated_at_epoch_ms: current_epoch_ms(),
            ..Default::default()
        }
    }
}

pub fn validate_safe_jar_filename(name: &str) -> AppResult<String> {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed.len() > 128
        || trimmed == "."
        || trimmed == ".."
        || trimmed.contains("..")
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.chars().any(|c| {
            c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*')
        })
        || trimmed.ends_with(' ')
        || trimmed.ends_with('.')
        || !trimmed.to_ascii_lowercase().ends_with(".jar")
    {
        return Err(AppError::ApiResponse(
            "PaperMC server artifact filename is invalid or unsafe.".to_string(),
        ));
    }

    let stem = trimmed.split('.').next().unwrap_or(trimmed).to_ascii_uppercase();
    if matches!(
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
    ) {
        return Err(AppError::ApiResponse(
            "PaperMC server artifact filename uses a reserved Windows device name.".to_string(),
        ));
    }

    Ok(trimmed.to_string())
}

pub(crate) fn unique_temp_sibling(dir: &Path, prefix: &str, suffix: &str) -> PathBuf {
    loop {
        let seq = LIFECYCLE_OP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let candidate = dir.join(format!(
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

pub(crate) fn replace_regular_file_safely(
    dir: &Path,
    tmp_path: &Path,
    dest_path: &Path,
) -> AppResult<()> {
    match fs::rename(tmp_path, dest_path) {
        Ok(()) => Ok(()),
        Err(primary_err) => {
            let dest_exists = fs::symlink_metadata(dest_path)
                .map(|m| m.is_file())
                .unwrap_or(false);
            if !dest_exists {
                let _ = fs::remove_file(tmp_path);
                return Err(AppError::Internal(format!(
                    "Failed saving file safely: {primary_err}"
                )));
            }

            let rollback = unique_temp_sibling(dir, "rollback", "bak");
            if let Err(err) = fs::rename(dest_path, &rollback) {
                let _ = fs::remove_file(tmp_path);
                return Err(AppError::Internal(format!(
                    "Failed preparing existing file replacement: {err}"
                )));
            }

            match fs::rename(tmp_path, dest_path) {
                Ok(()) => {
                    let _ = fs::remove_file(&rollback);
                    Ok(())
                }
                Err(swap_err) => {
                    let _ = fs::rename(&rollback, dest_path);
                    let _ = fs::remove_file(tmp_path);
                    Err(AppError::Internal(format!(
                        "Failed replacing existing file cleanly; original preserved: {swap_err}"
                    )))
                }
            }
        }
    }
}

pub fn read_server_state_file(instance_dir: &Path) -> AppResult<ServerLifecycleStateFile> {
    let state_path = instance_dir.join(SERVER_STATE_FILE_NAME);
    let Ok(meta) = fs::symlink_metadata(&state_path) else {
        return Ok(ServerLifecycleStateFile::new_empty());
    };
    if is_symlink_or_reparse_point(&meta) || !meta.is_file() {
        return Err(AppError::InvalidInput(
            "Server lifecycle state file is invalid or is a symbolic link.".to_string(),
        ));
    }
    if meta.len() > MAX_SERVER_STATE_BYTES {
        return Err(AppError::InvalidInput(
            "Server lifecycle state file exceeds maximum safety size.".to_string(),
        ));
    }
    let raw = fs::read_to_string(&state_path)
        .map_err(|err| AppError::Internal(format!("Could not read server-state.json: {err}")))?;
    let parsed: ServerLifecycleStateFile = serde_json::from_str(&raw).map_err(|err| {
        AppError::InvalidInput(format!("Corrupted server-state.json metadata: {err}"))
    })?;
    if parsed.schema_version != SERVER_STATE_SCHEMA_VERSION {
        return Err(AppError::InvalidInput(format!(
            "Unsupported server-state.json schema version {}.",
            parsed.schema_version
        )));
    }
    if let Some(jar_name) = parsed.installed_jar_name.as_deref() {
        validate_safe_jar_filename(jar_name)?;
    }
    if let Some(sha) = parsed.installed_jar_sha256.as_deref() {
        validate_sha256_hex(sha)?;
    }
    Ok(parsed)
}

pub fn write_server_state_file(
    instance_dir: &Path,
    state: &ServerLifecycleStateFile,
) -> AppResult<()> {
    let state_path = instance_dir.join(SERVER_STATE_FILE_NAME);
    if state_path.parent() != Some(instance_dir) {
        return Err(AppError::InvalidInput(
            "Refused writing server-state.json outside instance directory.".to_string(),
        ));
    }
    if let Ok(meta) = fs::symlink_metadata(&state_path) {
        if is_symlink_or_reparse_point(&meta) {
            return Err(AppError::InvalidInput(
                "Refused symbolic link at server-state.json.".to_string(),
            ));
        }
    }

    let serialized = serde_json::to_string_pretty(state)
        .map_err(|err| AppError::Internal(format!("Failed serializing server-state.json: {err}")))?;
    let tmp_path = unique_temp_sibling(instance_dir, "server_state", "tmp");

    let write_res = (|| -> std::io::Result<()> {
        let mut f = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)?;
        f.write_all(serialized.as_bytes())?;
        f.write_all(b"\n")?;
        f.sync_all()?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(AppError::Internal(format!(
            "Failed writing temporary server-state.json: {err}"
        )));
    }

    replace_regular_file_safely(instance_dir, &tmp_path, &state_path)
}

pub fn parse_eula_txt(content: &str) -> EulaStatusKind {
    let mut found_value: Option<bool> = None;

    for raw_line in content.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let Some((key, val)) = trimmed.split_once('=') else {
            return EulaStatusKind::Malformed;
        };
        if key.trim().eq_ignore_ascii_case("eula") {
            let parsed_bool = match val.trim().to_ascii_lowercase().as_str() {
                "true" => true,
                "false" => false,
                _ => return EulaStatusKind::Malformed,
            };
            if let Some(prev) = found_value {
                if prev != parsed_bool {
                    return EulaStatusKind::Malformed;
                }
            }
            found_value = Some(parsed_bool);
        }
    }

    match found_value {
        Some(true) => EulaStatusKind::Accepted,
        Some(false) => EulaStatusKind::Declined,
        None => EulaStatusKind::Malformed,
    }
}

pub fn inspect_eula_file(server_dir: &Path) -> AppResult<EulaStatusKind> {
    let eula_path = server_dir.join("eula.txt");
    let Ok(meta) = fs::symlink_metadata(&eula_path) else {
        return Ok(EulaStatusKind::Missing);
    };
    if is_symlink_or_reparse_point(&meta) || !meta.is_file() {
        return Ok(EulaStatusKind::Malformed);
    }
    if meta.len() > MAX_EULA_FILE_BYTES {
        return Ok(EulaStatusKind::Malformed);
    }
    let Ok(raw) = fs::read_to_string(&eula_path) else {
        return Ok(EulaStatusKind::Malformed);
    };
    Ok(parse_eula_txt(&raw))
}

fn verify_jar_file_structure(jar_path: &Path) -> AppResult<()> {
    let meta = fs::symlink_metadata(jar_path)
        .map_err(|err| AppError::InvalidInput(format!("Server JAR file missing: {err}")))?;
    if is_symlink_or_reparse_point(&meta) || !meta.is_file() {
        return Err(AppError::InvalidInput(
            "Server JAR path is not a regular local file.".to_string(),
        ));
    }
    if meta.len() == 0 || meta.len() > MAX_PAPER_JAR_BYTES {
        return Err(AppError::ApiResponse(
            "Server JAR file size is empty or exceeds maximum safety bounds.".to_string(),
        ));
    }
    let file = File::open(jar_path)
        .map_err(|err| AppError::Internal(format!("Could not open server JAR: {err}")))?;
    let mut reader = BufReader::new(file);
    let archive = ZipArchive::new(&mut reader).map_err(|_| {
        AppError::ApiResponse(
            "Server JAR file failed archive integrity verification and appears corrupted."
                .to_string(),
        )
    })?;
    if archive.len() == 0 {
        return Err(AppError::ApiResponse(
            "Server JAR archive is empty and cannot be launched.".to_string(),
        ));
    }
    Ok(())
}

fn compute_file_sha256(path: &Path) -> AppResult<String> {
    let file = File::open(path)
        .map_err(|err| AppError::Internal(format!("Could not read file for SHA-256: {err}")))?;
    let mut reader = BufReader::new(file);
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|err| AppError::Internal(format!("Failed reading file for SHA-256: {err}")))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

fn find_existing_jars_in_server_dir(server_dir: &Path) -> AppResult<Vec<PathBuf>> {
    let mut jars = Vec::new();
    let entries = fs::read_dir(server_dir).map_err(|err| {
        AppError::Internal(format!("Could not inspect instance server directory: {err}"))
    })?;
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if is_symlink_or_reparse_point(&meta) {
            return Err(AppError::InvalidInput(
                "Refused symbolic link inside server directory.".to_string(),
            ));
        }
        if meta.is_file() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.to_ascii_lowercase().ends_with(".jar") {
                jars.push(path);
            }
        }
    }
    jars.sort();
    Ok(jars)
}

fn verify_installed_jar_integrity(
    server_dir: &Path,
    state: &ServerLifecycleStateFile,
) -> (Option<String>, bool, Option<String>) {
    let Some(ref jar_name) = state.installed_jar_name else {
        return (None, false, None);
    };
    let Ok(safe_name) = validate_safe_jar_filename(jar_name) else {
        return (
            None,
            false,
            Some("Recorded server JAR filename is invalid.".to_string()),
        );
    };
    let jar_path = server_dir.join(&safe_name);
    let Ok(meta) = fs::symlink_metadata(&jar_path) else {
        return (
            Some(safe_name),
            false,
            Some("Recorded PaperMC JAR is missing from the server directory.".to_string()),
        );
    };
    if is_symlink_or_reparse_point(&meta) || !meta.is_file() || meta.len() == 0 {
        return (
            Some(safe_name),
            false,
            Some("Server JAR on disk is invalid or empty.".to_string()),
        );
    }

    if let Some(expected_size) = state.installed_jar_size_bytes {
        if meta.len() != expected_size {
            return (
                Some(safe_name),
                false,
                Some(format!(
                    "Server JAR size ({} bytes) does not match verified download ({expected_size} bytes).",
                    meta.len()
                )),
            );
        }
    }

    if let Some(ref expected_sha) = state.installed_jar_sha256 {
        match compute_file_sha256(&jar_path) {
            Ok(actual_sha) if actual_sha.eq_ignore_ascii_case(expected_sha) => {
                return (
                    Some(safe_name),
                    true,
                    state
                        .verification_note
                        .clone()
                        .or_else(|| Some("SHA-256 verified against PaperMC build metadata.".to_string())),
                );
            }
            Ok(_) => {
                return (
                    Some(safe_name),
                    false,
                    Some("Server JAR failed SHA-256 integrity check on disk. Re-download PaperMC before starting.".to_string()),
                );
            }
            Err(err) => {
                return (Some(safe_name), false, Some(err.to_string()));
            }
        }
    }

    match verify_jar_file_structure(&jar_path) {
        Ok(()) => (
            Some(safe_name),
            true,
            state.verification_note.clone().or_else(|| {
                Some("JAR archive structure verified (PaperMC did not publish a SHA-256 digest).".to_string())
            }),
        ),
        Err(err) => (Some(safe_name), false, Some(err.to_string())),
    }
}

pub fn revalidate_java_with_inspector(
    record: &ServerInstanceRecord,
    minimum_java_version: Option<u32>,
    inspector: impl FnOnce(&Path) -> JavaInstallation,
) -> JavaPreflightReport {
    let documented = lookup_documented_paper_rule(&record.minecraft_version);
    let documented_recommended_java = documented.map(|d| d.documented_recommended_java);

    let (Some(ref java_id), Some(ref java_path), Some(stored_major)) = (
        record.selected_java_id.clone(),
        record.selected_java_path.clone(),
        record.selected_java_major,
    ) else {
        return JavaPreflightReport {
            valid: false,
            compatible: false,
            required_minimum_java: minimum_java_version,
            documented_recommended_java,
            selected_java_major: None,
            selected_java_path: None,
            detected_actual_major: None,
            summary: "No Java runtime is assigned to this server instance.".to_string(),
            guidance: Some(
                "Edit this instance to assign a compatible Java runtime, or install one from Java Runtime / Guided Installer."
                    .to_string(),
            ),
        };
    };

    if !is_supported_absolute_java_path(java_path) {
        return JavaPreflightReport {
            valid: false,
            compatible: false,
            required_minimum_java: minimum_java_version,
            documented_recommended_java,
            selected_java_major: Some(stored_major),
            selected_java_path: Some(java_path.clone()),
            detected_actual_major: None,
            summary: "Assigned Java path is not a safe local executable path.".to_string(),
            guidance: Some("Assign a valid local Java installation in Edit Settings.".to_string()),
        };
    }

    let inspected = inspector(Path::new(java_path));
    if inspected.validation_status != JavaValidationStatus::DetectedValid {
        return JavaPreflightReport {
            valid: false,
            compatible: false,
            required_minimum_java: minimum_java_version,
            documented_recommended_java,
            selected_java_major: Some(stored_major),
            selected_java_path: Some(java_path.clone()),
            detected_actual_major: inspected.major_version,
            summary: inspected.diagnostic_message.unwrap_or_else(|| {
                "Assigned Java executable is missing or failed validation.".to_string()
            }),
            guidance: Some(
                "Run a fresh Java Scan or use Guided Java Installer to install a verified Temurin runtime."
                    .to_string(),
            ),
        };
    }

    let Some(actual_major) = inspected.major_version else {
        return JavaPreflightReport {
            valid: false,
            compatible: false,
            required_minimum_java: minimum_java_version,
            documented_recommended_java,
            selected_java_major: Some(stored_major),
            selected_java_path: Some(java_path.clone()),
            detected_actual_major: None,
            summary: "Assigned Java runtime did not report a detectable major version.".to_string(),
            guidance: Some("Choose a verified Adoptium Temurin runtime in Java Runtime.".to_string()),
        };
    };

    if actual_major != stored_major {
        return JavaPreflightReport {
            valid: false,
            compatible: false,
            required_minimum_java: minimum_java_version,
            documented_recommended_java,
            selected_java_major: Some(stored_major),
            selected_java_path: Some(java_path.clone()),
            detected_actual_major: Some(actual_major),
            summary: format!(
                "Assigned Java executable at '{}' now reports Java {actual_major}, which differs from saved Java {stored_major}.",
                java_path
            ),
            guidance: Some(
                "Re-scan Java installations and re-assign the runtime in Edit Settings before launching."
                    .to_string(),
            ),
        };
    }

    let candidate = JavaCompatibilityCandidate {
        id: java_id.clone(),
        executable_path: java_path.clone(),
        validation_status: inspected.validation_status,
        raw_version: inspected.raw_version,
        major_version: Some(actual_major),
        vendor: inspected.vendor,
    };

    let effective_min = minimum_java_version.or(documented_recommended_java);
    let report = assess_compatibility(&record.minecraft_version, effective_min, &[candidate]);
    let assessment = report.assessments.first();

    match assessment.map(|a| a.status) {
        Some(CompatibilityAssessmentStatus::Compatible) => JavaPreflightReport {
            valid: true,
            compatible: true,
            required_minimum_java: effective_min,
            documented_recommended_java,
            selected_java_major: Some(stored_major),
            selected_java_path: Some(java_path.clone()),
            detected_actual_major: Some(actual_major),
            summary: assessment
                .map(|a| a.explanation.clone())
                .unwrap_or_else(|| format!("Java {actual_major} is valid and compatible.")),
            guidance: None,
        },
        Some(CompatibilityAssessmentStatus::Incompatible) => JavaPreflightReport {
            valid: true,
            compatible: false,
            required_minimum_java: effective_min,
            documented_recommended_java,
            selected_java_major: Some(stored_major),
            selected_java_path: Some(java_path.clone()),
            detected_actual_major: Some(actual_major),
            summary: assessment
                .map(|a| a.explanation.clone())
                .unwrap_or_else(|| "Selected Java version is too old for this PaperMC version.".to_string()),
            guidance: Some(format!(
                "Install Java {} via Guided Java Installer or select a newer compatible runtime in Edit Settings.",
                documented_recommended_java
                    .or(effective_min)
                    .unwrap_or(21)
            )),
        },
        _ => {
            // If minimum requirement is met but newer than documented recommendation, allow with clear warning if API/documented min is met; block if minimum is unknown.
            let min_met = assessment.and_then(|a| a.minimum_requirement_met);
            if min_met == Some(true) {
                JavaPreflightReport {
                    valid: true,
                    compatible: true,
                    required_minimum_java: effective_min,
                    documented_recommended_java,
                    selected_java_major: Some(stored_major),
                    selected_java_path: Some(java_path.clone()),
                    detected_actual_major: Some(actual_major),
                    summary: assessment
                        .map(|a| a.explanation.clone())
                        .unwrap_or_else(|| format!("Java {actual_major} meets minimum requirement.")),
                    guidance: documented_recommended_java.map(|rec| {
                        format!("PaperMC recommends Java {rec} for best plugin compatibility.")
                    }),
                }
            } else {
                JavaPreflightReport {
                    valid: true,
                    compatible: false,
                    required_minimum_java: effective_min,
                    documented_recommended_java,
                    selected_java_major: Some(stored_major),
                    selected_java_path: Some(java_path.clone()),
                    detected_actual_major: Some(actual_major),
                    summary: assessment
                        .map(|a| a.explanation.clone())
                        .unwrap_or_else(|| {
                            "Could not confirm Java compatibility for this PaperMC version."
                                .to_string()
                        }),
                    guidance: Some(
                        "Refresh PaperMC version metadata online to confirm the required Java version."
                            .to_string(),
                    ),
                }
            }
        }
    }
}

pub fn revalidate_instance_java_blocking(
    record: &ServerInstanceRecord,
    minimum_java_version: Option<u32>,
) -> JavaPreflightReport {
    revalidate_java_with_inspector(record, minimum_java_version, |path| {
        inspect_single_executable_path(path, "Instance Assigned Java")
    })
}

fn ensure_baseline_server_properties(server_dir: &Path) -> AppResult<bool> {
    let props_path = server_dir.join("server.properties");
    if let Ok(meta) = fs::symlink_metadata(&props_path) {
        if is_symlink_or_reparse_point(&meta) || !meta.is_file() {
            return Err(AppError::InvalidInput(
                "Refused server.properties that is a symbolic link or non-regular file."
                    .to_string(),
            ));
        }
        // Existing server.properties must never be overwritten.
        return Ok(false);
    }

    let baseline = concat!(
        "# Minecraft Server Properties initialized by SHADOW MC HOST\n",
        "motd=SHADOW MC HOST Local Server\n",
        "server-port=25565\n",
        "online-mode=true\n",
        "enable-rcon=false\n",
        "max-players=20\n",
        "difficulty=normal\n",
        "gamemode=survival\n",
    );

    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&props_path)
        .map_err(|err| {
            AppError::Internal(format!("Could not write baseline server.properties: {err}"))
        })?;
    file.write_all(baseline.as_bytes()).map_err(|err| {
        AppError::Internal(format!("Failed writing baseline server.properties: {err}"))
    })?;
    file.sync_all().map_err(|err| {
        AppError::Internal(format!("Failed syncing baseline server.properties: {err}"))
    })?;
    Ok(true)
}

#[derive(Debug, Default)]
struct DownloadManagerInner {
    jobs: HashMap<String, PaperDownloadProgress>,
    active_by_instance: HashMap<String, (String, Arc<AtomicBool>)>,
}

#[derive(Clone)]
pub struct ServerDownloadManager {
    inner: Arc<Mutex<DownloadManagerInner>>,
    download_client: reqwest::Client,
}

impl Default for ServerDownloadManager {
    fn default() -> Self {
        let download_client = reqwest::Client::builder()
            .user_agent(concat!(
                "SHADOW-MC-HOST/",
                env!("CARGO_PKG_VERSION"),
                " (https://github.com/shadowmchost/shadow-mc-host)"
            ))
            .connect_timeout(DOWNLOAD_CONNECT_TIMEOUT)
            .timeout(DOWNLOAD_TOTAL_TIMEOUT)
            .redirect(redirect::Policy::custom(|attempt| {
                if attempt.previous().len() >= 3 {
                    return attempt.error("Too many redirects while downloading PaperMC JAR.");
                }
                if let Err(err) = validate_parsed_papermc_url(attempt.url()) {
                    return attempt.error(err.to_string());
                }
                attempt.follow()
            }))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Self {
            inner: Arc::new(Mutex::new(DownloadManagerInner::default())),
            download_client,
        }
    }
}

impl ServerDownloadManager {
    pub fn is_instance_downloading(&self, instance_id: &str) -> bool {
        self.inner
            .lock()
            .map(|guard| guard.active_by_instance.contains_key(instance_id))
            .unwrap_or(false)
    }

    pub fn get_progress(&self, instance_id: &str) -> AppResult<Option<PaperDownloadProgress>> {
        let valid_id = validate_instance_id(instance_id)?;
        let guard = self
            .inner
            .lock()
            .map_err(|_| AppError::Internal("Download manager lock poisoned.".to_string()))?;
        let latest = guard
            .jobs
            .values()
            .filter(|job| job.instance_id == valid_id)
            .max_by_key(|job| job.updated_at_epoch_ms)
            .cloned();
        Ok(latest)
    }

    pub fn cancel_download(&self, instance_id: &str) -> AppResult<Option<PaperDownloadProgress>> {
        let valid_id = validate_instance_id(instance_id)?;
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| AppError::Internal("Download manager lock poisoned.".to_string()))?;
        if let Some((op_id, flag)) = guard.active_by_instance.get(&valid_id).cloned() {
            flag.store(true, Ordering::Release);
            if let Some(job) = guard.jobs.get_mut(&op_id) {
                job.message = "Cancelling PaperMC download and cleaning up temporary files...".to_string();
                job.updated_at_epoch_ms = current_epoch_ms();
                return Ok(Some(job.clone()));
            }
        }
        Ok(None)
    }

    pub async fn start_download(
        &self,
        base_data_dir: PathBuf,
        cache: &PaperCacheState,
        process_manager: &ServerProcessManager,
        input: StartPaperDownloadInput,
    ) -> AppResult<PaperDownloadProgress> {
        let instance_id = validate_instance_id(&input.instance_id)?;
        if process_manager.is_instance_active(&instance_id) {
            return Err(AppError::InvalidInput(
                "Stop the server instance before downloading or replacing its PaperMC JAR."
                    .to_string(),
            ));
        }

        let (record, canonical_dir, server_dir, backups_dir) = {
            let _guard = instance_io_lock()
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let root = resolve_instances_root(&base_data_dir);
            let dir = resolve_managed_instance_dir(&root, &instance_id)?;
            let canonical_dir = verify_existing_instance_containment(&root, &dir)?;
            let server_dir = canonical_dir.join("server");
            let backups_dir = canonical_dir.join("backups");
            validate_directory_chain_no_symlinks(&server_dir)?;
            validate_directory_chain_no_symlinks(&backups_dir)?;
            if !server_dir.is_dir() || !backups_dir.is_dir() {
                return Err(AppError::InvalidInput(
                    "Instance server/ or backups/ directory is missing.".to_string(),
                ));
            }
            let record = read_instance_record_in_dir(&canonical_dir, &instance_id)
                .map_err(AppError::InvalidInput)?;

            let existing_jars = find_existing_jars_in_server_dir(&server_dir)?;
            if !existing_jars.is_empty() && !input.confirm_replace_existing_jar {
                return Err(AppError::InvalidInput(
                    "A server JAR already exists in this instance. Confirm replacement to back up the existing JAR before installing the new build."
                        .to_string(),
                ));
            }
            (record, canonical_dir, server_dir, backups_dir)
        };

        let builds_report =
            get_papermc_version_details(cache, &record.minecraft_version, false).await?;
        let target_build_id = input
            .build_id
            .or(record.paper_build_id)
            .or(builds_report.latest_stable_build_id)
            .or(builds_report.latest_build_id)
            .ok_or_else(|| {
                AppError::VersionNotFound(format!(
                    "No downloadable PaperMC builds were found for Minecraft {}.",
                    record.minecraft_version
                ))
            })?;

        let build = builds_report
            .builds
            .iter()
            .find(|b| b.id == target_build_id)
            .ok_or_else(|| {
                AppError::VersionNotFound(format!(
                    "PaperMC build #{target_build_id} was not found for Minecraft {}.",
                    record.minecraft_version
                ))
            })?;

        let raw_url = build.download_url.as_deref().ok_or_else(|| {
            AppError::ApiResponse(format!(
                "PaperMC build #{target_build_id} does not advertise an approved HTTPS download URL."
            ))
        })?;
        let download_url = validate_papermc_download_url(raw_url)?;
        let default_name = format!("paper-{}-{}.jar", record.minecraft_version, build.id);
        let file_name = validate_safe_jar_filename(
            build.file_name.as_deref().unwrap_or(&default_name),
        )?;
        let expected_sha256 = match build.sha256.as_deref() {
            Some(sha) => Some(validate_sha256_hex(sha)?),
            None => None,
        };
        if let Some(size) = build.file_size_bytes {
            if size == 0 || size > MAX_PAPER_JAR_BYTES {
                return Err(AppError::ApiResponse(
                    "PaperMC build size exceeds the 250 MiB safety limit.".to_string(),
                ));
            }
        }

        let op_id = next_unique_op_id("paperdl");
        let cancel_flag = Arc::new(AtomicBool::new(false));
        let initial = PaperDownloadProgress {
            operation_id: op_id.clone(),
            instance_id: instance_id.clone(),
            minecraft_version: record.minecraft_version.clone(),
            build_id: build.id,
            file_name: file_name.clone(),
            phase: ServerDownloadPhase::Downloading,
            bytes_downloaded: 0,
            total_bytes: build.file_size_bytes,
            message: format!(
                "Downloading PaperMC {} build #{} ({file_name})...",
                record.minecraft_version, build.id
            ),
            verification_summary: None,
            error_detail: None,
            updated_at_epoch_ms: current_epoch_ms(),
        };

        {
            let mut guard = self
                .inner
                .lock()
                .map_err(|_| AppError::Internal("Download manager lock poisoned.".to_string()))?;
            if guard.active_by_instance.contains_key(&instance_id) {
                return Err(AppError::InvalidInput(
                    "A PaperMC download is already in progress for this server instance."
                        .to_string(),
                ));
            }
            guard
                .active_by_instance
                .insert(instance_id.clone(), (op_id.clone(), cancel_flag.clone()));
            guard.jobs.insert(op_id.clone(), initial.clone());
        }

        let inner = self.inner.clone();
        let client = self.download_client.clone();
        let expected_size = build.file_size_bytes;
        let version_id = record.minecraft_version.clone();
        let build_id = build.id;

        tauri::async_runtime::spawn(async move {
            let res = run_papermc_download_task(
                &client,
                &inner,
                &op_id,
                &instance_id,
                &base_data_dir,
                &canonical_dir,
                &server_dir,
                &backups_dir,
                &version_id,
                build_id,
                &download_url,
                &file_name,
                expected_size,
                expected_sha256.as_deref(),
                &cancel_flag,
            )
            .await;

            let mut guard = inner.lock().unwrap_or_else(|p| p.into_inner());
            guard.active_by_instance.remove(&instance_id);
            if let Some(job) = guard.jobs.get_mut(&op_id) {
                match res {
                    Ok(summary) => {
                        job.phase = ServerDownloadPhase::Completed;
                        job.message = format!(
                            "PaperMC {version_id} build #{build_id} installed and verified."
                        );
                        job.verification_summary = Some(summary);
                        job.error_detail = None;
                        job.updated_at_epoch_ms = current_epoch_ms();
                    }
                    Err(err_msg) => {
                        if err_msg == "CANCELLED_BY_USER" {
                            job.phase = ServerDownloadPhase::Cancelled;
                            job.message = "PaperMC download cancelled; existing files preserved.".to_string();
                            job.error_detail = None;
                        } else {
                            job.phase = ServerDownloadPhase::Failed;
                            job.message = "PaperMC download or verification failed.".to_string();
                            job.error_detail = Some(err_msg);
                        }
                        job.updated_at_epoch_ms = current_epoch_ms();
                    }
                }
            }
        });

        Ok(initial)
    }
}

#[allow(clippy::too_many_arguments)]
async fn run_papermc_download_task(
    client: &reqwest::Client,
    inner: &Arc<Mutex<DownloadManagerInner>>,
    op_id: &str,
    instance_id: &str,
    base_data_dir: &Path,
    canonical_dir: &Path,
    server_dir: &Path,
    backups_dir: &Path,
    minecraft_version: &str,
    build_id: u64,
    download_url: &str,
    file_name: &str,
    expected_size: Option<u64>,
    expected_sha256: Option<&str>,
    cancel_flag: &AtomicBool,
) -> Result<String, String> {
    if cancel_flag.load(Ordering::Acquire) {
        return Err("CANCELLED_BY_USER".to_string());
    }

    let tmp_part = unique_temp_sibling(canonical_dir, &format!("papermc_{op_id}"), "jar.part");
    let cleanup_tmp = |p: &Path| {
        let _ = fs::remove_file(p);
    };

    let mut response = client
        .get(download_url)
        .send()
        .await
        .map_err(|err| format!("Failed connecting to PaperMC download server: {err}"))?;

    if !response.status().is_success() {
        return Err(format!(
            "PaperMC download endpoint returned HTTP {}.",
            response.status().as_u16()
        ));
    }

    if let Some(len) = response.content_length() {
        if len == 0 || len > MAX_PAPER_JAR_BYTES {
            return Err("PaperMC server JAR download size exceeds safety limits.".to_string());
        }
    }

    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp_part)
        .map_err(|err| format!("Could not create temporary download file: {err}"))?;

    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;

    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|err| {
            cleanup_tmp(&tmp_part);
            format!("Network error while downloading PaperMC JAR: {err}")
        })?
    {
        if cancel_flag.load(Ordering::Acquire) {
            drop(file);
            cleanup_tmp(&tmp_part);
            return Err("CANCELLED_BY_USER".to_string());
        }
        downloaded = downloaded.saturating_add(chunk.len() as u64);
        if downloaded > MAX_PAPER_JAR_BYTES {
            drop(file);
            cleanup_tmp(&tmp_part);
            return Err("Downloaded PaperMC JAR exceeded the 250 MiB safety cap.".to_string());
        }
        if let Err(err) = file.write_all(&chunk) {
            drop(file);
            cleanup_tmp(&tmp_part);
            return Err(format!("Failed writing downloaded PaperMC JAR: {err}"));
        }
        hasher.update(&chunk);

        if let Ok(mut guard) = inner.lock() {
            if let Some(job) = guard.jobs.get_mut(op_id) {
                job.bytes_downloaded = downloaded;
                job.updated_at_epoch_ms = current_epoch_ms();
            }
        }
    }

    if let Err(err) = file.sync_all() {
        drop(file);
        cleanup_tmp(&tmp_part);
        return Err(format!("Failed flushing downloaded PaperMC JAR: {err}"));
    }
    drop(file);

    if cancel_flag.load(Ordering::Acquire) {
        cleanup_tmp(&tmp_part);
        return Err("CANCELLED_BY_USER".to_string());
    }

    if let Ok(mut guard) = inner.lock() {
        if let Some(job) = guard.jobs.get_mut(op_id) {
            job.phase = ServerDownloadPhase::Verifying;
            job.message = "Verifying downloaded PaperMC JAR integrity...".to_string();
            job.updated_at_epoch_ms = current_epoch_ms();
        }
    }

    if downloaded == 0 {
        cleanup_tmp(&tmp_part);
        return Err("Downloaded PaperMC JAR was empty.".to_string());
    }

    if let Some(exp) = expected_size {
        if downloaded != exp {
            cleanup_tmp(&tmp_part);
            return Err(format!(
                "Downloaded size ({downloaded} bytes) did not match PaperMC metadata ({exp} bytes)."
            ));
        }
    }

    let actual_sha256 = format!("{:x}", hasher.finalize());
    let verification_summary = if let Some(exp_sha) = expected_sha256 {
        if !actual_sha256.eq_ignore_ascii_case(exp_sha) {
            cleanup_tmp(&tmp_part);
            return Err(format!(
                "SHA-256 mismatch for PaperMC JAR (expected {exp_sha}, got {actual_sha256})."
            ));
        }
        if let Err(err) = verify_jar_file_structure(&tmp_part) {
            cleanup_tmp(&tmp_part);
            return Err(err.to_string());
        }
        format!("SHA-256 verified ({actual_sha256})")
    } else {
        if let Err(err) = verify_jar_file_structure(&tmp_part) {
            cleanup_tmp(&tmp_part);
            return Err(err.to_string());
        }
        "JAR archive structure verified (PaperMC API did not provide a SHA-256 checksum for this build)"
            .to_string()
    };

    if cancel_flag.load(Ordering::Acquire) {
        cleanup_tmp(&tmp_part);
        return Err("CANCELLED_BY_USER".to_string());
    }

    if let Ok(mut guard) = inner.lock() {
        if let Some(job) = guard.jobs.get_mut(op_id) {
            job.phase = ServerDownloadPhase::Installing;
            job.message = format!("Installing {file_name} into server/ directory...");
            job.updated_at_epoch_ms = current_epoch_ms();
        }
    }

    let install_res: AppResult<InstanceLifecycleState> = (|| {
        let _guard = instance_io_lock()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        validate_directory_chain_no_symlinks(server_dir)?;
        validate_directory_chain_no_symlinks(backups_dir)?;

        let existing_jars = find_existing_jars_in_server_dir(server_dir)?;
        let mut moved_backups: Vec<(PathBuf, PathBuf)> = Vec::new();
        let rollback_backups = |backups: &[(PathBuf, PathBuf)]| {
            for (backup_path, original_path) in backups.iter().rev() {
                let _ = fs::rename(backup_path, original_path);
            }
        };

        for old_jar in existing_jars {
            let old_name = old_jar
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "previous-server.jar".to_string());
            let backup_seq = LIFECYCLE_OP_COUNTER.fetch_add(1, Ordering::Relaxed);
            let backup_path = backups_dir.join(format!(
                "{old_name}.backup.{}.{backup_seq}.jar",
                current_epoch_ms()
            ));
            if let Err(err) = fs::rename(&old_jar, &backup_path) {
                rollback_backups(&moved_backups);
                return Err(AppError::Internal(format!(
                    "Failed backing up existing server JAR before replacement: {err}"
                )));
            }
            moved_backups.push((backup_path, old_jar));
        }

        let dest_jar = server_dir.join(file_name);
        if let Err(err) = fs::rename(&tmp_part, &dest_jar) {
            rollback_backups(&moved_backups);
            return Err(AppError::Internal(format!(
                "Failed moving verified PaperMC JAR into server/: {err}"
            )));
        }

        let mut state = match read_server_state_file(canonical_dir) {
            Ok(s) => s,
            Err(err) => {
                let _ = fs::remove_file(&dest_jar);
                rollback_backups(&moved_backups);
                return Err(err);
            }
        };
        state.installed_jar_name = Some(file_name.to_string());
        state.installed_paper_version = Some(minecraft_version.to_string());
        state.installed_paper_build_id = Some(build_id);
        state.installed_jar_sha256 = expected_sha256.map(|_| actual_sha256.clone());
        state.installed_jar_size_bytes = Some(downloaded);
        state.verification_note = Some(verification_summary.clone());
        state.last_error = None;
        state.updated_at_epoch_ms = current_epoch_ms();
        if let Err(err) = write_server_state_file(canonical_dir, &state) {
            let _ = fs::remove_file(&dest_jar);
            rollback_backups(&moved_backups);
            return Err(err);
        }

        let eula_status = inspect_eula_file(server_dir)?;
        let props_exists = server_dir.join("server.properties").pipe_check_regular_file();
        let next_lifecycle = if eula_status != EulaStatusKind::Accepted {
            InstanceLifecycleState::PapermcDownloaded
        } else if props_exists && state.server_initialized_at_epoch_ms.is_some() {
            InstanceLifecycleState::ReadyToStart
        } else {
            InstanceLifecycleState::EulaAccepted
        };

        Ok(next_lifecycle)
    })();

    let next_lifecycle = match install_res {
        Ok(state) => state,
        Err(err) => {
            cleanup_tmp(&tmp_part);
            return Err(err.to_string());
        }
    };

    // Release instance_io_lock before calling update_instance_lifecycle_in_dir,
    // which acquires the same non-reentrant mutex internally (fixes S072-001 deadlock).
    if let Err(err) = update_instance_lifecycle_in_dir(
        base_data_dir,
        instance_id,
        next_lifecycle,
        Some(build_id),
    ) {
        return Err(err.to_string());
    }

    Ok(verification_summary)
}

pub fn accept_instance_eula_in_dir(
    base_data_dir: &Path,
    instance_id: &str,
    accepted: bool,
    process_manager: &ServerProcessManager,
    download_manager: &ServerDownloadManager,
) -> AppResult<()> {
    if !accepted {
        return Err(AppError::InvalidInput(
            "You must explicitly check the Minecraft EULA acceptance box before proceeding."
                .to_string(),
        ));
    }
    let valid_id = validate_instance_id(instance_id)?;
    if process_manager.is_instance_active(&valid_id) {
        return Err(AppError::InvalidInput(
            "Cannot modify eula.txt while the server process is active.".to_string(),
        ));
    }
    if download_manager.is_instance_downloading(&valid_id) {
        return Err(AppError::InvalidInput(
            "Wait for the PaperMC download to finish before accepting the EULA.".to_string(),
        ));
    }

    let _guard = instance_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let root = resolve_instances_root(base_data_dir);
    let dir = resolve_managed_instance_dir(&root, &valid_id)?;
    let canonical_dir = verify_existing_instance_containment(&root, &dir)?;
    let server_dir = canonical_dir.join("server");
    validate_directory_chain_no_symlinks(&server_dir)?;
    if !server_dir.is_dir() {
        return Err(AppError::InvalidInput(
            "Instance server/ directory is missing.".to_string(),
        ));
    }

    let eula_path = server_dir.join("eula.txt");
    if let Ok(meta) = fs::symlink_metadata(&eula_path) {
        if is_symlink_or_reparse_point(&meta) {
            return Err(AppError::InvalidInput(
                "Refused symbolic link at server/eula.txt.".to_string(),
            ));
        }
    }

    let now = current_epoch_ms();
    let content = format!(
        "# By changing the setting below to TRUE you are indicating your agreement to the Minecraft EULA ({MINECRAFT_EULA_URL}).\n# Accepted explicitly in SHADOW MC HOST at epoch_ms={now}\neula=true\n"
    );

    let tmp_eula = unique_temp_sibling(&server_dir, "eula", "tmp");
    let write_res = (|| -> std::io::Result<()> {
        let mut f = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_eula)?;
        f.write_all(content.as_bytes())?;
        f.sync_all()?;
        Ok(())
    })();
    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_eula);
        return Err(AppError::Internal(format!(
            "Failed writing server/eula.txt: {err}"
        )));
    }
    replace_regular_file_safely(&server_dir, &tmp_eula, &eula_path)?;

    let mut state = read_server_state_file(&canonical_dir)?;
    state.eula_accepted_at_epoch_ms = Some(now);
    state.updated_at_epoch_ms = now;
    write_server_state_file(&canonical_dir, &state)?;

    let (_, jar_ok, _) = verify_installed_jar_integrity(&server_dir, &state);
    if jar_ok {
        let props_ok = server_dir.join("server.properties").pipe_check_regular_file();
        let next_state = if props_ok && state.server_initialized_at_epoch_ms.is_some() {
            InstanceLifecycleState::ReadyToStart
        } else {
            InstanceLifecycleState::EulaAccepted
        };
        drop(_guard);
        update_instance_lifecycle_in_dir(base_data_dir, &valid_id, next_state, None)?;
    }

    Ok(())
}

pub fn initialize_server_instance_in_dir(
    base_data_dir: &Path,
    instance_id: &str,
    minimum_java_version: Option<u32>,
    process_manager: &ServerProcessManager,
    download_manager: &ServerDownloadManager,
) -> AppResult<()> {
    let valid_id = validate_instance_id(instance_id)?;
    if process_manager.is_instance_active(&valid_id) {
        return Err(AppError::InvalidInput(
            "Cannot initialize server configuration while the server process is running."
                .to_string(),
        ));
    }
    if download_manager.is_instance_downloading(&valid_id) {
        return Err(AppError::InvalidInput(
            "Wait for the PaperMC download to finish before initializing the server."
                .to_string(),
        ));
    }

    let (record, canonical_dir, server_dir) = {
        let _guard = instance_io_lock()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let root = resolve_instances_root(base_data_dir);
        let dir = resolve_managed_instance_dir(&root, &valid_id)?;
        let canonical_dir = verify_existing_instance_containment(&root, &dir)?;
        let server_dir = canonical_dir.join("server");
        let logs_dir = canonical_dir.join("logs");
        validate_directory_chain_no_symlinks(&server_dir)?;
        validate_directory_chain_no_symlinks(&logs_dir)?;
        verify_subtree_has_no_symlinks(&server_dir)?;

        let record = read_instance_record_in_dir(&canonical_dir, &valid_id)
            .map_err(AppError::InvalidInput)?;
        let state = read_server_state_file(&canonical_dir)?;

        let (_, jar_ok, jar_err) = verify_installed_jar_integrity(&server_dir, &state);
        if !jar_ok {
            return Err(AppError::InvalidInput(jar_err.unwrap_or_else(|| {
                "Download and verify the PaperMC server JAR before initializing.".to_string()
            })));
        }

        let eula = inspect_eula_file(&server_dir)?;
        if eula != EulaStatusKind::Accepted {
            return Err(AppError::InvalidInput(
                "Minecraft EULA must be explicitly accepted (eula=true) before initializing the server."
                    .to_string(),
            ));
        }
        (record, canonical_dir, server_dir)
    };

    let java_check = revalidate_instance_java_blocking(&record, minimum_java_version);
    if !java_check.valid || !java_check.compatible {
        return Err(AppError::InvalidInput(format!(
            "{} {}",
            java_check.summary,
            java_check.guidance.unwrap_or_default()
        )));
    }

    {
        let _guard = instance_io_lock()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        ensure_baseline_server_properties(&server_dir)?;
        let now = current_epoch_ms();
        let mut state = read_server_state_file(&canonical_dir)?;
        state.server_initialized_at_epoch_ms = Some(now);
        state.last_error = None;
        state.updated_at_epoch_ms = now;
        write_server_state_file(&canonical_dir, &state)?;
    }

    update_instance_lifecycle_in_dir(
        base_data_dir,
        &valid_id,
        InstanceLifecycleState::ReadyToStart,
        None,
    )?;

    Ok(())
}

struct ManagedProcessEntry {
    run_id: u64,
    instance_id: String,
    status: InstanceLifecycleState,
    readiness_state: ServerReadinessState,
    readiness_timed_out: bool,
    ready_at_epoch_ms: Option<u64>,
    unexpected_exit: bool,
    pid: Option<u32>,
    started_at_epoch_ms: u64,
    launched_at_instant: Instant,
    stop_requested_at: Option<Instant>,
    stop_timed_out: bool,
    force_killed: bool,
    intentional_shutdown: bool,
    reaped_by_shutdown: bool,
    last_exit_code: Option<i32>,
    last_error: Option<String>,
    launched_memory_min_mb: u32,
    launched_memory_max_mb: u32,
    launched_startup_preset: StartupPreset,
    launched_jvm_args: Vec<String>,
    effective_launch_args: Vec<String>,
    launch_java_preflight: JavaPreflightReport,
    launch_jar_name: String,
    child: Arc<Mutex<Option<Child>>>,
    stdin: Arc<Mutex<Option<ChildStdin>>>,
    console: VecDeque<ConsoleLogLine>,
    next_seq: u64,
}

fn strip_ansi_csi(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '\x1b' && chars.peek() == Some(&'[') {
            chars.next();
            while let Some(&next) = chars.peek() {
                if next.is_ascii_digit() || next == ';' || next == '?' {
                    chars.next();
                } else {
                    if ('@'..='~').contains(&next) {
                        chars.next();
                    }
                    break;
                }
            }
        } else {
            out.push(ch);
        }
    }
    out
}

/// Conservatively matches PaperMC / Vanilla INFO startup-completion log lines
/// (e.g. `[12:34:56 INFO]: Done (4.215s)! For help, type "help"` or
/// `[12:34:56] [Server thread/INFO]: Done (4.215s)! For help, type "help"`).
/// Rejects player chat, plugin prefixes, WARN/ERROR lines, MOTD echoes, and bare lines.
pub(crate) fn is_server_ready_log_line(raw_line: &str) -> bool {
    let cleaned = strip_ansi_csi(raw_line);
    let trimmed = cleaned.trim();
    let Some((header, msg)) = trimmed.split_once("]: ") else {
        return false;
    };
    if !header.starts_with('[') {
        return false;
    }
    if !(header.ends_with(" INFO") || header.ends_with("/INFO")) {
        return false;
    }
    let header_upper = header.to_ascii_uppercase();
    for forbidden in ["WARN", "ERROR", "FATAL", "DEBUG", "TRACE", "CHAT", "NOT SECURE"] {
        if header_upper.contains(forbidden) {
            return false;
        }
    }
    let Some(after_done) = msg.strip_prefix("Done (") else {
        return false;
    };
    let Some((duration_part, rest)) = after_done.split_once("s)! For help, type ") else {
        return false;
    };
    if duration_part.is_empty()
        || duration_part.starts_with('.')
        || duration_part.ends_with('.')
        || !duration_part.bytes().all(|b| b.is_ascii_digit() || b == b'.')
        || duration_part.bytes().filter(|&b| b == b'.').count() > 1
    {
        return false;
    }
    matches!(rest, "\"help\"" | "\"help\" or \"?\"" | "help")
}

/// Reads a single line incrementally with a strict byte cap on buffered memory.
/// If a line exceeds `max_bytes`, buffering stops while bytes continue draining
/// through the next newline so subsequent lines remain aligned.
pub(crate) fn read_bounded_line<R: Read>(
    reader: &mut BufReader<R>,
    max_bytes: usize,
) -> std::io::Result<Option<(String, bool)>> {
    let cap = max_bytes.max(1);
    let mut buf: Vec<u8> = Vec::with_capacity(cap.min(512));
    let mut saw_any_byte = false;
    let mut truncated = false;

    loop {
        let available = match reader.fill_buf() {
            Ok(bytes) => bytes,
            Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(err) => return Err(err),
        };
        if available.is_empty() {
            break;
        }
        saw_any_byte = true;

        let newline_pos = available.iter().position(|&b| b == b'\n');
        let slice = match newline_pos {
            Some(idx) => &available[..idx],
            None => available,
        };

        if !truncated {
            let remaining = cap.saturating_sub(buf.len());
            let to_copy = slice.len().min(remaining);
            buf.extend_from_slice(&slice[..to_copy]);
            if slice.len() > remaining {
                truncated = true;
            }
        }

        let consume_len = match newline_pos {
            Some(idx) => idx + 1,
            None => available.len(),
        };
        let finished = newline_pos.is_some();
        reader.consume(consume_len);

        if finished {
            break;
        }
    }

    if !saw_any_byte {
        return Ok(None);
    }

    if !truncated && buf.last() == Some(&b'\r') {
        buf.pop();
    }
    let decoded = String::from_utf8_lossy(&buf).into_owned();
    Ok(Some((decoded, truncated)))
}

#[derive(Default)]
struct ProcessManagerInner {
    processes: HashMap<String, ManagedProcessEntry>,
    shutting_down: bool,
}

struct ProcessManagerShutdownGuard {
    inner: Arc<Mutex<ProcessManagerInner>>,
}

impl Drop for ProcessManagerShutdownGuard {
    fn drop(&mut self) {
        shutdown_process_manager_inner(&self.inner);
    }
}

#[derive(Clone)]
pub struct ServerProcessManager {
    inner: Arc<Mutex<ProcessManagerInner>>,
    _shutdown_guard: Arc<ProcessManagerShutdownGuard>,
    graceful_stop_timeout: Duration,
    startup_readiness_timeout: Duration,
}

impl Default for ServerProcessManager {
    fn default() -> Self {
        let inner = Arc::new(Mutex::new(ProcessManagerInner::default()));
        let shutdown_guard = Arc::new(ProcessManagerShutdownGuard {
            inner: inner.clone(),
        });
        Self {
            inner,
            _shutdown_guard: shutdown_guard,
            graceful_stop_timeout: DEFAULT_GRACEFUL_STOP_TIMEOUT,
            startup_readiness_timeout: DEFAULT_STARTUP_READINESS_TIMEOUT,
        }
    }
}

pub(crate) struct ActiveProcessSnapshot {
    pub status: InstanceLifecycleState,
    pub pid: Option<u32>,
    pub stop_timed_out: bool,
    pub readiness_state: ServerReadinessState,
    pub readiness_timed_out: bool,
    pub startup_elapsed_ms: Option<u64>,
    pub unexpected_exit: bool,
    pub last_exit_code: Option<i32>,
    pub last_error: Option<String>,
    pub launched_memory_min_mb: u32,
    pub launched_memory_max_mb: u32,
    pub launched_startup_preset: StartupPreset,
    pub launched_jvm_args: Vec<String>,
    pub effective_launch_args: Vec<String>,
    pub launch_java_preflight: JavaPreflightReport,
    pub launch_jar_name: String,
}

impl ServerProcessManager {
    #[cfg(test)]
    pub(crate) fn with_graceful_stop_timeout(timeout: Duration) -> Self {
        let inner = Arc::new(Mutex::new(ProcessManagerInner::default()));
        let shutdown_guard = Arc::new(ProcessManagerShutdownGuard {
            inner: inner.clone(),
        });
        Self {
            inner,
            _shutdown_guard: shutdown_guard,
            graceful_stop_timeout: timeout,
            startup_readiness_timeout: DEFAULT_STARTUP_READINESS_TIMEOUT,
        }
    }

    #[cfg(test)]
    pub(crate) fn with_timeouts(
        graceful_stop_timeout: Duration,
        startup_readiness_timeout: Duration,
    ) -> Self {
        let inner = Arc::new(Mutex::new(ProcessManagerInner::default()));
        let shutdown_guard = Arc::new(ProcessManagerShutdownGuard {
            inner: inner.clone(),
        });
        Self {
            inner,
            _shutdown_guard: shutdown_guard,
            graceful_stop_timeout,
            startup_readiness_timeout,
        }
    }

    pub fn startup_readiness_timeout_secs(&self) -> u64 {
        self.startup_readiness_timeout.as_secs().max(1)
    }

    pub fn is_instance_active(&self, instance_id: &str) -> bool {
        self.inner
            .lock()
            .ok()
            .and_then(|g| {
                g.processes.get(instance_id).map(|p| {
                    matches!(
                        p.status,
                        InstanceLifecycleState::Starting
                            | InstanceLifecycleState::Running
                            | InstanceLifecycleState::Stopping
                    )
                })
            })
            .unwrap_or(false)
    }

    pub(crate) fn get_active_snapshot_details(
        &self,
        instance_id: &str,
    ) -> Option<ActiveProcessSnapshot> {
        let guard = self.inner.lock().ok()?;
        let entry = guard.processes.get(instance_id)?;
        let elapsed_ms = if matches!(
            entry.status,
            InstanceLifecycleState::Starting
                | InstanceLifecycleState::Running
                | InstanceLifecycleState::Stopping
        ) {
            Some(u64::try_from(entry.launched_at_instant.elapsed().as_millis()).unwrap_or(u64::MAX))
        } else {
            None
        };
        Some(ActiveProcessSnapshot {
            status: entry.status,
            pid: entry.pid,
            stop_timed_out: entry.stop_timed_out,
            readiness_state: entry.readiness_state,
            readiness_timed_out: entry.readiness_timed_out,
            startup_elapsed_ms: elapsed_ms,
            unexpected_exit: entry.unexpected_exit,
            last_exit_code: entry.last_exit_code,
            last_error: entry.last_error.clone(),
            launched_memory_min_mb: entry.launched_memory_min_mb,
            launched_memory_max_mb: entry.launched_memory_max_mb,
            launched_startup_preset: entry.launched_startup_preset,
            launched_jvm_args: entry.launched_jvm_args.clone(),
            effective_launch_args: entry.effective_launch_args.clone(),
            launch_java_preflight: entry.launch_java_preflight.clone(),
            launch_jar_name: entry.launch_jar_name.clone(),
        })
    }

    pub fn get_active_override(
        &self,
        instance_id: &str,
    ) -> Option<(
        InstanceLifecycleState,
        Option<u32>,
        bool,
        Option<i32>,
        Option<String>,
    )> {
        let guard = self.inner.lock().ok()?;
        let entry = guard.processes.get(instance_id)?;
        Some((
            entry.status,
            entry.pid,
            entry.stop_timed_out,
            entry.last_exit_code,
            entry.last_error.clone(),
        ))
    }

    pub fn get_console_output(
        &self,
        base_data_dir: &Path,
        instance_id: &str,
        minimum_java_version: Option<u32>,
    ) -> AppResult<ConsoleOutputReport> {
        let valid_id = validate_instance_id(instance_id)?;
        // Fast path: when the process manager already tracks this instance, read state + lines
        // directly from memory instead of re-hashing the JAR or re-spawning `java -version`.
        let mem_report = self.inner.lock().ok().and_then(|g| {
            let entry = g.processes.get(&valid_id)?;
            let process_running = matches!(
                entry.status,
                InstanceLifecycleState::Starting
                    | InstanceLifecycleState::Running
                    | InstanceLifecycleState::Stopping
            );
            Some(ConsoleOutputReport {
                instance_id: valid_id.clone(),
                lifecycle_state: entry.status,
                process_running,
                process_pid: if process_running { entry.pid } else { None },
                stop_timed_out: process_running && entry.stop_timed_out,
                readiness_state: entry.readiness_state,
                readiness_timed_out: process_running && entry.readiness_timed_out,
                unexpected_exit: entry.unexpected_exit,
                last_exit_code: entry.last_exit_code,
                last_error: entry.last_error.clone(),
                lines: entry.console.iter().cloned().collect(),
            })
        });
        if let Some(report) = mem_report {
            return Ok(report);
        }

        let snapshot = get_instance_lifecycle_snapshot_in_dir(
            base_data_dir,
            &valid_id,
            minimum_java_version,
            self,
            None,
        )?;
        Ok(ConsoleOutputReport {
            instance_id: valid_id,
            lifecycle_state: snapshot.lifecycle_state,
            process_running: snapshot.process_running,
            process_pid: snapshot.process_pid,
            stop_timed_out: snapshot.stop_timed_out,
            readiness_state: snapshot.readiness_state,
            readiness_timed_out: snapshot.readiness_timed_out,
            unexpected_exit: snapshot.unexpected_exit,
            last_exit_code: snapshot.last_exit_code,
            last_error: snapshot.last_error,
            lines: Vec::new(),
        })
    }

    fn push_console_line_for_run(
        inner: &Arc<Mutex<ProcessManagerInner>>,
        instance_id: &str,
        stream: ConsoleStreamKind,
        raw_line: &str,
        expected_run_id: u64,
    ) {
        let _ = Self::push_console_line_with_truncation(
            inner,
            instance_id,
            stream,
            raw_line,
            false,
            Some(expected_run_id),
        );
    }

    /// Appends a bounded log line and atomically transitions Starting -> Running when a
    /// verified PaperMC startup-completion line arrives on stdout for the matching run_id.
    /// Returns `true` if this line triggered the Running transition.
    fn push_console_line_with_truncation(
        inner: &Arc<Mutex<ProcessManagerInner>>,
        instance_id: &str,
        stream: ConsoleStreamKind,
        raw_line: &str,
        truncated_by_reader: bool,
        expected_run_id: Option<u64>,
    ) -> bool {
        let mut display: String = raw_line.chars().take(MAX_CONSOLE_LINE_LEN).collect();
        if truncated_by_reader {
            display.push_str(" ... [line truncated]");
        }
        let mut guard = inner.lock().unwrap_or_else(|p| p.into_inner());
        let Some(entry) = guard.processes.get_mut(instance_id) else {
            return false;
        };
        if let Some(run_id) = expected_run_id {
            if entry.run_id != run_id {
                return false;
            }
        }
        entry.next_seq += 1;
        let seq = entry.next_seq;
        if entry.console.len() >= MAX_CONSOLE_LINES {
            entry.console.pop_front();
        }
        entry.console.push_back(ConsoleLogLine {
            seq,
            timestamp_epoch_ms: current_epoch_ms(),
            stream,
            line: display,
        });
        if stream == ConsoleStreamKind::Stdout
            && !truncated_by_reader
            && entry.status == InstanceLifecycleState::Starting
            && is_server_ready_log_line(raw_line)
        {
            entry.status = InstanceLifecycleState::Running;
            entry.readiness_state = ServerReadinessState::Ready;
            entry.readiness_timed_out = false;
            entry.ready_at_epoch_ms = Some(current_epoch_ms());
            return true;
        }
        false
    }

    pub fn start_server_instance(
        &self,
        base_data_dir: &Path,
        instance_id: &str,
        minimum_java_version: Option<u32>,
        download_manager: &ServerDownloadManager,
    ) -> AppResult<InstanceLifecycleSnapshot> {
        let valid_id = validate_instance_id(instance_id)?;
        if download_manager.is_instance_downloading(&valid_id) {
            return Err(AppError::InvalidInput(
                "Cannot start server while a PaperMC JAR download is in progress."
                    .to_string(),
            ));
        }

        let (record, canonical_dir, server_dir, jar_name) = {
            let _guard = instance_io_lock()
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let root = resolve_instances_root(base_data_dir);
            let dir = resolve_managed_instance_dir(&root, &valid_id)?;
            let canonical_dir = verify_existing_instance_containment(&root, &dir)?;
            let server_dir = canonical_dir.join("server");
            let logs_dir = canonical_dir.join("logs");
            let backups_dir = canonical_dir.join("backups");
            validate_directory_chain_no_symlinks(&server_dir)?;
            validate_directory_chain_no_symlinks(&logs_dir)?;
            validate_directory_chain_no_symlinks(&backups_dir)?;
            verify_subtree_has_no_symlinks(&server_dir)?;

            let record = read_instance_record_in_dir(&canonical_dir, &valid_id)
                .map_err(AppError::InvalidInput)?;
            let state = read_server_state_file(&canonical_dir)?;

            let (jar_name_opt, jar_ok, jar_err) = verify_installed_jar_integrity(&server_dir, &state);
            let Some(jar_name) = jar_name_opt.filter(|_| jar_ok) else {
                return Err(AppError::InvalidInput(jar_err.unwrap_or_else(|| {
                    "Download and verify the PaperMC server JAR before starting the server."
                        .to_string()
                })));
            };

            let eula = inspect_eula_file(&server_dir)?;
            if eula != EulaStatusKind::Accepted {
                return Err(AppError::InvalidInput(
                    "Minecraft EULA must be explicitly accepted (eula=true) before starting the server."
                        .to_string(),
                ));
            }

            let props_path = server_dir.join("server.properties");
            let props_meta = fs::symlink_metadata(&props_path).map_err(|_| {
                AppError::InvalidInput(
                    "Server is not initialized yet. Run Initialize Server before starting."
                        .to_string(),
                )
            })?;
            if is_symlink_or_reparse_point(&props_meta) || !props_meta.is_file() {
                return Err(AppError::InvalidInput(
                    "server.properties is invalid or is a symbolic link.".to_string(),
                ));
            }
            if state.server_initialized_at_epoch_ms.is_none() {
                return Err(AppError::InvalidInput(
                    "Run Initialize Server to finalize configuration before starting."
                        .to_string(),
                ));
            }

            (record, canonical_dir, server_dir, jar_name)
        };

        let java_check = revalidate_instance_java_blocking(&record, minimum_java_version);
        if !java_check.valid || !java_check.compatible {
            return Err(AppError::InvalidInput(format!(
                "{} {}",
                java_check.summary,
                java_check.guidance.unwrap_or_default()
            )));
        }
        let java_exe = record.selected_java_path.clone().ok_or_else(|| {
            AppError::InvalidInput("No Java runtime path assigned to this instance.".to_string())
        })?;
        let validated_jvm_args = validate_startup_config(record.startup_preset, &record.jvm_args)?;
        let effective_args = build_effective_launch_args(
            record.memory_min_mb,
            record.memory_max_mb,
            record.startup_preset,
            &validated_jvm_args,
            &jar_name,
        );

        // Reserve active slot before spawning to prevent duplicate launches.
        let run_id = LIFECYCLE_OP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let launched_at_instant = Instant::now();
        let started_at_epoch_ms = current_epoch_ms();
        {
            let mut guard = self
                .inner
                .lock()
                .map_err(|_| AppError::Internal("Process manager lock poisoned.".to_string()))?;
            if guard.shutting_down {
                return Err(AppError::InvalidInput(
                    "Application is shutting down; cannot start a new server process.".to_string(),
                ));
            }
            if let Some(existing) = guard.processes.get(&valid_id) {
                if matches!(
                    existing.status,
                    InstanceLifecycleState::Starting
                        | InstanceLifecycleState::Running
                        | InstanceLifecycleState::Stopping
                ) {
                    return Err(AppError::InvalidInput(
                        "This server instance is already running or stopping.".to_string(),
                    ));
                }
            }
            let child_slot = Arc::new(Mutex::new(None));
            let stdin_slot = Arc::new(Mutex::new(None));
            guard.processes.insert(
                valid_id.clone(),
                ManagedProcessEntry {
                    run_id,
                    instance_id: valid_id.clone(),
                    status: InstanceLifecycleState::Starting,
                    readiness_state: ServerReadinessState::Starting,
                    readiness_timed_out: false,
                    ready_at_epoch_ms: None,
                    unexpected_exit: false,
                    pid: None,
                    started_at_epoch_ms,
                    launched_at_instant,
                    stop_requested_at: None,
                    stop_timed_out: false,
                    force_killed: false,
                    intentional_shutdown: false,
                    reaped_by_shutdown: false,
                    last_exit_code: None,
                    last_error: None,
                    launched_memory_min_mb: record.memory_min_mb,
                    launched_memory_max_mb: record.memory_max_mb,
                    launched_startup_preset: record.startup_preset,
                    launched_jvm_args: validated_jvm_args.clone(),
                    effective_launch_args: effective_args.clone(),
                    launch_java_preflight: java_check.clone(),
                    launch_jar_name: jar_name.clone(),
                    child: child_slot,
                    stdin: stdin_slot,
                    console: VecDeque::with_capacity(64),
                    next_seq: 0,
                },
            );
        }

        let mut cmd = Command::new(&java_exe);
        cmd.args(&effective_args)
            .current_dir(&server_dir)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(err) => {
                let msg = format!(
                    "Failed to launch the Java server process ({err}). The server is not running. Your world and configuration files are safe. Verify the selected Java runtime and try starting again."
                );
                if let Ok(mut guard) = self.inner.lock() {
                    if let Some(entry) = guard.processes.get_mut(&valid_id) {
                        if entry.run_id == run_id {
                            entry.status = InstanceLifecycleState::Failed;
                            entry.readiness_state = ServerReadinessState::Failed;
                            entry.readiness_timed_out = false;
                            entry.unexpected_exit = false;
                            entry.pid = None;
                            entry.last_error = Some(msg.clone());
                        }
                    }
                }
                {
                    let _io = instance_io_lock()
                        .lock()
                        .unwrap_or_else(|poisoned| poisoned.into_inner());
                    if let Ok(mut state_file) = read_server_state_file(&canonical_dir) {
                        state_file.last_exit_code = None;
                        state_file.last_error = Some(msg.clone());
                        state_file.unexpected_exit = false;
                        state_file.updated_at_epoch_ms = current_epoch_ms();
                        let _ = write_server_state_file(&canonical_dir, &state_file);
                    }
                }
                let _ = update_instance_lifecycle_in_dir(
                    base_data_dir,
                    &valid_id,
                    InstanceLifecycleState::Failed,
                    None,
                );
                return Err(AppError::Internal(msg));
            }
        };

        let pid = child.id();
        let stdout_pipe = child.stdout.take();
        let stderr_pipe = child.stderr.take();
        let stdin_pipe = child.stdin.take();

        let (child_arc, stdin_arc) = {
            let mut guard = self
                .inner
                .lock()
                .map_err(|_| AppError::Internal("Process manager lock poisoned.".to_string()))?;
            let shutting_down = guard.shutting_down;
            let Some(entry) = guard.processes.get_mut(&valid_id) else {
                drop(guard);
                let _ = child.kill();
                let _ = child.wait();
                return Err(AppError::Internal(
                    "Server process slot disappeared during launch; spawned process was stopped to avoid orphans."
                        .to_string(),
                ));
            };
            if entry.run_id != run_id || shutting_down {
                if entry.run_id == run_id && shutting_down {
                    entry.status = InstanceLifecycleState::Stopped;
                    entry.readiness_state = ServerReadinessState::NotRunning;
                    entry.readiness_timed_out = false;
                    entry.unexpected_exit = false;
                }
                drop(guard);
                let _ = child.kill();
                let _ = child.wait();
                return Err(AppError::Internal(
                    "Server launch was superseded or interrupted by shutdown; spawned process was stopped."
                        .to_string(),
                ));
            }
            entry.pid = Some(pid);
            *entry.child.lock().unwrap_or_else(|p| p.into_inner()) = Some(child);
            *entry.stdin.lock().unwrap_or_else(|p| p.into_inner()) = stdin_pipe;
            (entry.child.clone(), entry.stdin.clone())
        };

        Self::push_console_line_for_run(
            &self.inner,
            &valid_id,
            ConsoleStreamKind::System,
            &format!(
                "Launching PaperMC {} (PID {pid}) with {}",
                record.minecraft_version,
                effective_args.join(" ")
            ),
            run_id,
        );

        let still_starting_this_run = self
            .inner
            .lock()
            .ok()
            .and_then(|g| g.processes.get(&valid_id).map(|p| (p.run_id, p.status)))
            == Some((run_id, InstanceLifecycleState::Starting));
        if still_starting_this_run {
            let _ = update_instance_lifecycle_in_dir(
                base_data_dir,
                &valid_id,
                InstanceLifecycleState::Starting,
                None,
            );
        }

        // Bounded incremental stdout reader thread
        if let Some(stdout) = stdout_pipe {
            let inner_stdout = self.inner.clone();
            let id_stdout = valid_id.clone();
            let base_stdout = base_data_dir.to_path_buf();
            thread::spawn(move || {
                let mut reader = BufReader::new(stdout);
                loop {
                    match read_bounded_line(&mut reader, MAX_CONSOLE_LINE_BYTES) {
                        Ok(None) | Err(_) => break,
                        Ok(Some((line, truncated))) => {
                            let became_running = Self::push_console_line_with_truncation(
                                &inner_stdout,
                                &id_stdout,
                                ConsoleStreamKind::Stdout,
                                &line,
                                truncated,
                                Some(run_id),
                            );
                            if became_running {
                                let still_running_this_run = inner_stdout
                                    .lock()
                                    .ok()
                                    .and_then(|g| g.processes.get(&id_stdout).map(|p| (p.run_id, p.status)))
                                    == Some((run_id, InstanceLifecycleState::Running));
                                if still_running_this_run {
                                    let _ = update_instance_lifecycle_in_dir(
                                        &base_stdout,
                                        &id_stdout,
                                        InstanceLifecycleState::Running,
                                        None,
                                    );
                                }
                            }
                        }
                    }
                }
            });
        }

        // Bounded incremental stderr reader thread
        if let Some(stderr) = stderr_pipe {
            let inner_stderr = self.inner.clone();
            let id_stderr = valid_id.clone();
            thread::spawn(move || {
                let mut reader = BufReader::new(stderr);
                loop {
                    match read_bounded_line(&mut reader, MAX_CONSOLE_LINE_BYTES) {
                        Ok(None) | Err(_) => break,
                        Ok(Some((line, truncated))) => {
                            let _ = Self::push_console_line_with_truncation(
                                &inner_stderr,
                                &id_stderr,
                                ConsoleStreamKind::Stderr,
                                &line,
                                truncated,
                                Some(run_id),
                            );
                        }
                    }
                }
            });
        }

        // Monitor thread: polls try_wait() briefly without holding mutex across wait()
        let inner_mon = self.inner.clone();
        let id_mon = valid_id.clone();
        let base_mon = base_data_dir.to_path_buf();
        let canonical_mon = canonical_dir;
        let stop_timeout = self.graceful_stop_timeout;
        let readiness_timeout = self.startup_readiness_timeout;
        let my_run_id = run_id;

        thread::spawn(move || loop {
            thread::sleep(Duration::from_millis(80));

            let wait_result = {
                let mut child_guard = child_arc.lock().unwrap_or_else(|p| p.into_inner());
                match child_guard.as_mut() {
                    Some(c) => match c.try_wait() {
                        Ok(Some(status)) => {
                            *child_guard = None;
                            Some(Ok(Some(status)))
                        }
                        Ok(None) => None,
                        Err(err) => {
                            *child_guard = None;
                            Some(Err(err))
                        }
                    },
                    None => Some(Ok(None)),
                }
            };

            if let Some(done) = wait_result {
                *stdin_arc.lock().unwrap_or_else(|p| p.into_inner()) = None;

                let (final_state, exit_code, err_msg, unexpected_exit, log_msg) = {
                    let mut guard = inner_mon.lock().unwrap_or_else(|p| p.into_inner());
                    let Some(entry) = guard.processes.get_mut(&id_mon) else {
                        return;
                    };
                    if entry.run_id != my_run_id {
                        return;
                    }

                    let was_stopping = entry.status == InstanceLifecycleState::Stopping;
                    let was_forced = entry.force_killed;
                    let was_intentional_shutdown =
                        entry.intentional_shutdown || entry.reaped_by_shutdown;
                    let was_ready = entry.ready_at_epoch_ms.is_some();

                    let (state, readiness, code, error_opt, is_unexpected, msg) = match done {
                        Ok(Some(exit_status)) => {
                            let code = exit_status.code();
                            if was_forced {
                                (
                                    InstanceLifecycleState::Stopped,
                                    ServerReadinessState::NotRunning,
                                    code,
                                    Some("Server was forcefully terminated by user.".to_string()),
                                    false,
                                    format!("Server process terminated via Force Stop (code {code:?})."),
                                )
                            } else if exit_status.success() && (was_stopping || was_intentional_shutdown) {
                                (
                                    InstanceLifecycleState::Stopped,
                                    ServerReadinessState::NotRunning,
                                    code,
                                    None,
                                    false,
                                    "Server stopped cleanly (exit code 0).".to_string(),
                                )
                            } else if was_intentional_shutdown {
                                (
                                    InstanceLifecycleState::Stopped,
                                    ServerReadinessState::NotRunning,
                                    code,
                                    None,
                                    false,
                                    format!("Server stopped during application exit (code {code:?})."),
                                )
                            } else if exit_status.success() && !was_ready {
                                let err_text = "Server process exited with code 0 before confirming startup readiness. The server is not running. Your world and configuration files are safe. Check the console output above for startup warnings, EULA issues, or port conflicts before starting again.".to_string();
                                (
                                    InstanceLifecycleState::Failed,
                                    ServerReadinessState::Failed,
                                    code,
                                    Some(err_text.clone()),
                                    true,
                                    err_text,
                                )
                            } else if exit_status.success() {
                                let err_text = "Server process exited with code 0 without a Stop Server request from this app. The server is no longer running. Your world and configuration files are safe. Review the console output (for example, an in-game /stop command) or click Start Server to run it again.".to_string();
                                (
                                    InstanceLifecycleState::Stopped,
                                    ServerReadinessState::NotRunning,
                                    code,
                                    Some(err_text.clone()),
                                    true,
                                    err_text,
                                )
                            } else {
                                let err_text = format!(
                                    "Server process exited unexpectedly (exit code {:?}). The server is no longer running. Your world and configuration files are safe. Check the console output above for errors (such as out-of-memory or port-in-use messages), adjust settings if needed, and start again.",
                                    code
                                );
                                (
                                    InstanceLifecycleState::Failed,
                                    ServerReadinessState::Failed,
                                    code,
                                    Some(err_text.clone()),
                                    true,
                                    err_text,
                                )
                            }
                        }
                        Ok(None) => {
                            if was_intentional_shutdown {
                                (
                                    InstanceLifecycleState::Stopped,
                                    ServerReadinessState::NotRunning,
                                    entry.last_exit_code,
                                    None,
                                    false,
                                    "Server stopped during application exit.".to_string(),
                                )
                            } else {
                                let err_text =
                                    "Lost track of server process because its managed handle is missing. The server may no longer be running. Your world and configuration files are safe. Check Task Manager for any leftover Java process before starting again."
                                        .to_string();
                                (
                                    InstanceLifecycleState::Failed,
                                    ServerReadinessState::Failed,
                                    None,
                                    Some(err_text.clone()),
                                    true,
                                    err_text,
                                )
                            }
                        }
                        Err(err) => {
                            if was_intentional_shutdown {
                                (
                                    InstanceLifecycleState::Stopped,
                                    ServerReadinessState::NotRunning,
                                    entry.last_exit_code,
                                    None,
                                    false,
                                    "Server stopped during application exit.".to_string(),
                                )
                            } else {
                                let err_text = format!(
                                    "Lost track of server process ({err}). The server may no longer be running. Your world and configuration files are safe. Check Task Manager for any leftover Java process before starting again."
                                );
                                (
                                    InstanceLifecycleState::Failed,
                                    ServerReadinessState::Failed,
                                    None,
                                    Some(err_text.clone()),
                                    true,
                                    err_text,
                                )
                            }
                        }
                    };

                    entry.status = state;
                    entry.readiness_state = readiness;
                    entry.readiness_timed_out = false;
                    entry.unexpected_exit = is_unexpected;
                    entry.pid = None;
                    entry.stop_timed_out = false;
                    entry.last_exit_code = code;
                    entry.last_error = error_opt.clone();
                    (state, code, error_opt, is_unexpected, msg)
                };

                Self::push_console_line_for_run(
                    &inner_mon,
                    &id_mon,
                    ConsoleStreamKind::System,
                    &log_msg,
                    my_run_id,
                );

                let still_owns_slot = inner_mon
                    .lock()
                    .ok()
                    .and_then(|g| g.processes.get(&id_mon).map(|p| p.run_id))
                    == Some(my_run_id);
                if still_owns_slot {
                    {
                        let _io = instance_io_lock()
                            .lock()
                            .unwrap_or_else(|poisoned| poisoned.into_inner());
                        if let Ok(mut state_file) = read_server_state_file(&canonical_mon) {
                            state_file.last_exit_code = exit_code;
                            state_file.last_error = err_msg;
                            state_file.unexpected_exit = unexpected_exit;
                            state_file.last_stopped_at_epoch_ms = Some(current_epoch_ms());
                            state_file.updated_at_epoch_ms = current_epoch_ms();
                            let _ = write_server_state_file(&canonical_mon, &state_file);
                        }
                    }
                    let _ = update_instance_lifecycle_in_dir(&base_mon, &id_mon, final_state, None);
                }
                return;
            }

            // Check startup readiness timeout without auto-killing the live process
            let should_emit_readiness_timeout = {
                let mut guard = inner_mon.lock().unwrap_or_else(|p| p.into_inner());
                if let Some(entry) = guard.processes.get_mut(&id_mon) {
                    if entry.run_id == my_run_id
                        && entry.status == InstanceLifecycleState::Starting
                        && entry.readiness_state == ServerReadinessState::Starting
                        && !entry.readiness_timed_out
                        && entry.launched_at_instant.elapsed() >= readiness_timeout
                    {
                        entry.readiness_state = ServerReadinessState::UnknownTimedOut;
                        entry.readiness_timed_out = true;
                        true
                    } else {
                        false
                    }
                } else {
                    false
                }
            };

            if should_emit_readiness_timeout {
                Self::push_console_line_for_run(
                    &inner_mon,
                    &id_mon,
                    ConsoleStreamKind::System,
                    &format!(
                        "Startup readiness could not be confirmed after {} seconds. The Java server process is still running and was NOT stopped automatically. Your world data is unaffected. Check the console output to see if world generation is still progressing, or use Stop Server if you want to cancel startup.",
                        readiness_timeout.as_secs()
                    ),
                    my_run_id,
                );
            }

            // Check graceful stop timeout without silently force-killing
            let should_emit_timeout = {
                let mut guard = inner_mon.lock().unwrap_or_else(|p| p.into_inner());
                if let Some(entry) = guard.processes.get_mut(&id_mon) {
                    if entry.run_id == my_run_id
                        && entry.status == InstanceLifecycleState::Stopping
                        && !entry.stop_timed_out
                    {
                        if let Some(requested_at) = entry.stop_requested_at {
                            if requested_at.elapsed() >= stop_timeout {
                                entry.stop_timed_out = true;
                                true
                            } else {
                                false
                            }
                        } else {
                            false
                        }
                    } else {
                        false
                    }
                } else {
                    false
                }
            };

            if should_emit_timeout {
                Self::push_console_line_for_run(
                    &inner_mon,
                    &id_mon,
                    ConsoleStreamKind::System,
                    "Graceful stop timed out waiting for server shutdown. Use Force Stop if the server is unresponsive.",
                    my_run_id,
                );
            }
        });

        get_instance_lifecycle_snapshot_in_dir(
            base_data_dir,
            &valid_id,
            minimum_java_version,
            self,
            Some(download_manager),
        )
    }

    pub fn stop_server_instance(
        &self,
        base_data_dir: &Path,
        instance_id: &str,
        minimum_java_version: Option<u32>,
    ) -> AppResult<InstanceLifecycleSnapshot> {
        let valid_id = validate_instance_id(instance_id)?;

        let (my_run_id, stdin_arc) = {
            let mut guard = self
                .inner
                .lock()
                .map_err(|_| AppError::Internal("Process manager lock poisoned.".to_string()))?;
            let entry = guard.processes.get_mut(&valid_id).ok_or_else(|| {
                AppError::InvalidInput("Server instance is not currently running.".to_string())
            })?;
            if !matches!(
                entry.status,
                InstanceLifecycleState::Starting | InstanceLifecycleState::Running
            ) {
                return Err(AppError::InvalidInput(
                    "Server instance is not in a running state.".to_string(),
                ));
            }
            entry.status = InstanceLifecycleState::Stopping;
            entry.stop_requested_at = Some(Instant::now());
            entry.stop_timed_out = false;
            (entry.run_id, entry.stdin.clone())
        };

        let send_res = {
            let mut stdin_guard = stdin_arc.lock().unwrap_or_else(|p| p.into_inner());
            if let Some(stdin) = stdin_guard.as_mut() {
                stdin.write_all(b"stop\n").and_then(|()| stdin.flush())
            } else {
                Err(std::io::Error::new(
                    std::io::ErrorKind::BrokenPipe,
                    "Server stdin handle is closed",
                ))
            }
        };

        if let Err(err) = send_res {
            Self::push_console_line_for_run(
                &self.inner,
                &valid_id,
                ConsoleStreamKind::System,
                &format!("Could not write 'stop' command to server stdin ({err}); waiting for exit or Force Stop."),
                my_run_id,
            );
        } else {
            Self::push_console_line_for_run(
                &self.inner,
                &valid_id,
                ConsoleStreamKind::System,
                "Sent graceful 'stop' command to server console.",
                my_run_id,
            );
        }

        let still_stopping_this_run = self
            .inner
            .lock()
            .ok()
            .and_then(|g| g.processes.get(&valid_id).map(|p| (p.run_id, p.status)))
            == Some((my_run_id, InstanceLifecycleState::Stopping));
        if still_stopping_this_run {
            let _ = update_instance_lifecycle_in_dir(
                base_data_dir,
                &valid_id,
                InstanceLifecycleState::Stopping,
                None,
            );
        }

        get_instance_lifecycle_snapshot_in_dir(
            base_data_dir,
            &valid_id,
            minimum_java_version,
            self,
            None,
        )
    }

    pub fn force_stop_server_instance(
        &self,
        base_data_dir: &Path,
        input: ForceStopServerInput,
        minimum_java_version: Option<u32>,
    ) -> AppResult<InstanceLifecycleSnapshot> {
        if !input.confirm_force_stop {
            return Err(AppError::InvalidInput(
                "Explicit confirmation is required before force-stopping a server process."
                    .to_string(),
            ));
        }
        let valid_id = validate_instance_id(&input.instance_id)?;

        let (my_run_id, child_arc) = {
            let mut guard = self
                .inner
                .lock()
                .map_err(|_| AppError::Internal("Process manager lock poisoned.".to_string()))?;
            let entry = guard.processes.get_mut(&valid_id).ok_or_else(|| {
                AppError::InvalidInput("Server instance has no active process to force stop.".to_string())
            })?;
            if !matches!(
                entry.status,
                InstanceLifecycleState::Starting
                    | InstanceLifecycleState::Running
                    | InstanceLifecycleState::Stopping
            ) {
                return Err(AppError::InvalidInput(
                    "Server instance is not active.".to_string(),
                ));
            }
            entry.force_killed = true;
            entry.status = InstanceLifecycleState::Stopping;
            (entry.run_id, entry.child.clone())
        };

        {
            let mut child_guard = child_arc.lock().unwrap_or_else(|p| p.into_inner());
            if let Some(child) = child_guard.as_mut() {
                child.kill().map_err(|err| {
                    AppError::Internal(format!("Failed forcefully terminating server process: {err}"))
                })?;
            }
        }

        Self::push_console_line_for_run(
            &self.inner,
            &valid_id,
            ConsoleStreamKind::System,
            "Force Stop requested: sent termination signal to server process.",
            my_run_id,
        );

        get_instance_lifecycle_snapshot_in_dir(
            base_data_dir,
            &valid_id,
            minimum_java_version,
            self,
            None,
        )
    }

    pub fn shutdown_all_on_exit(&self) {
        shutdown_process_manager_inner(&self.inner);
    }
}

fn shutdown_process_manager_inner(inner: &Arc<Mutex<ProcessManagerInner>>) {
    let targets: Vec<(
        String,
        u64,
        Arc<Mutex<Option<Child>>>,
        Arc<Mutex<Option<ChildStdin>>>,
    )> = {
        let Ok(mut guard) = inner.lock() else {
            return;
        };
        guard.shutting_down = true;
        let mut collected = Vec::new();
        for entry in guard.processes.values_mut() {
            if matches!(
                entry.status,
                InstanceLifecycleState::Starting
                    | InstanceLifecycleState::Running
                    | InstanceLifecycleState::Stopping
            ) {
                entry.intentional_shutdown = true;
                entry.status = InstanceLifecycleState::Stopping;
                collected.push((
                    entry.instance_id.clone(),
                    entry.run_id,
                    entry.child.clone(),
                    entry.stdin.clone(),
                ));
            }
        }
        collected
    };

    if targets.is_empty() {
        return;
    }

    for (_, _, _, stdin_arc) in &targets {
        if let Ok(mut s) = stdin_arc.lock() {
            if let Some(mut stdin) = s.take() {
                let _ = stdin.write_all(b"stop\n");
                let _ = stdin.flush();
            }
        }
    }

    let deadline = Instant::now() + SHUTDOWN_GRACEFUL_WAIT;
    while Instant::now() < deadline {
        let mut any_alive = false;
        for (instance_id, run_id, child_arc, _) in &targets {
            let exited_code = if let Ok(mut c_guard) = child_arc.lock() {
                if let Some(child) = c_guard.as_mut() {
                    match child.try_wait() {
                        Ok(Some(status)) => {
                            *c_guard = None;
                            Some(status.code())
                        }
                        Ok(None) => {
                            any_alive = true;
                            None
                        }
                        Err(_) => {
                            *c_guard = None;
                            None
                        }
                    }
                } else {
                    None
                }
            } else {
                None
            };
            if let Some(code) = exited_code {
                if let Ok(mut guard) = inner.lock() {
                    if let Some(entry) = guard.processes.get_mut(instance_id) {
                        if entry.run_id == *run_id {
                            entry.reaped_by_shutdown = true;
                            entry.status = InstanceLifecycleState::Stopped;
                            entry.readiness_state = ServerReadinessState::NotRunning;
                            entry.readiness_timed_out = false;
                            entry.unexpected_exit = false;
                            entry.pid = None;
                            entry.stop_timed_out = false;
                            entry.last_exit_code = code;
                        }
                    }
                }
            }
        }
        if !any_alive {
            return;
        }
        thread::sleep(Duration::from_millis(80));
    }

    // Send termination signal to unresponsive children on app exit, then poll try_wait()
    // for a bounded reap window instead of blocking indefinitely on Child::wait().
    let mut pending_reap: Vec<(String, u64, Arc<Mutex<Option<Child>>>)> = Vec::new();
    for (instance_id, run_id, child_arc, _) in &targets {
        if let Ok(mut c_guard) = child_arc.lock() {
            if let Some(child) = c_guard.as_mut() {
                let _ = child.kill();
                pending_reap.push((instance_id.clone(), *run_id, child_arc.clone()));
            }
        }
    }

    let reap_deadline = Instant::now() + MAX_SHUTDOWN_REAP_WAIT;
    while !pending_reap.is_empty() && Instant::now() < reap_deadline {
        let mut still_waiting = Vec::new();
        for (instance_id, run_id, child_arc) in pending_reap {
            let mut reaped = false;
            let mut exit_code = None;
            if let Ok(mut c_guard) = child_arc.lock() {
                match c_guard.as_mut() {
                    Some(child) => match child.try_wait() {
                        Ok(Some(status)) => {
                            exit_code = status.code();
                            *c_guard = None;
                            reaped = true;
                        }
                        Ok(None) => {}
                        Err(_) => {
                            *c_guard = None;
                            reaped = true;
                        }
                    },
                    None => {
                        reaped = true;
                    }
                }
            } else {
                reaped = true;
            }
            if reaped {
                if let Ok(mut guard) = inner.lock() {
                    if let Some(entry) = guard.processes.get_mut(&instance_id) {
                        if entry.run_id == run_id {
                            entry.reaped_by_shutdown = true;
                            entry.status = InstanceLifecycleState::Stopped;
                            entry.readiness_state = ServerReadinessState::NotRunning;
                            entry.readiness_timed_out = false;
                            entry.unexpected_exit = false;
                            entry.pid = None;
                            entry.stop_timed_out = false;
                            if exit_code.is_some() {
                                entry.last_exit_code = exit_code;
                            }
                        }
                    }
                }
            } else {
                still_waiting.push((instance_id, run_id, child_arc));
            }
        }
        pending_reap = still_waiting;
        if !pending_reap.is_empty() {
            thread::sleep(Duration::from_millis(50));
        }
    }

    // If any process remained un-reapable after the bounded window, mark shutdown complete
    // and release our handles so application exit never hangs indefinitely.
    for (instance_id, run_id, child_arc) in pending_reap {
        if let Ok(mut guard) = inner.lock() {
            if let Some(entry) = guard.processes.get_mut(&instance_id) {
                if entry.run_id == run_id {
                    entry.reaped_by_shutdown = true;
                    entry.status = InstanceLifecycleState::Stopped;
                    entry.readiness_state = ServerReadinessState::NotRunning;
                    entry.readiness_timed_out = false;
                    entry.unexpected_exit = false;
                    entry.pid = None;
                    entry.stop_timed_out = false;
                }
            }
        }
        if let Ok(mut c_guard) = child_arc.lock() {
            *c_guard = None;
        }
    }
}

pub fn get_instance_lifecycle_snapshot_in_dir(
    base_data_dir: &Path,
    instance_id: &str,
    minimum_java_version: Option<u32>,
    process_manager: &ServerProcessManager,
    download_manager: Option<&ServerDownloadManager>,
) -> AppResult<InstanceLifecycleSnapshot> {
    let valid_id = validate_instance_id(instance_id)?;
    let (record, canonical_dir, server_dir, state_file, eula_status, props_exists) = {
        let _guard = instance_io_lock()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let root = resolve_instances_root(base_data_dir);
        let dir = resolve_managed_instance_dir(&root, &valid_id)?;
        let canonical_dir = verify_existing_instance_containment(&root, &dir)?;
        let server_dir = canonical_dir.join("server");
        validate_directory_chain_no_symlinks(&server_dir)?;
        let record = read_instance_record_in_dir(&canonical_dir, &valid_id)
            .map_err(AppError::InvalidInput)?;
        let state_file = read_server_state_file(&canonical_dir)?;
        let eula_status = inspect_eula_file(&server_dir)?;
        let props_exists = server_dir
            .join("server.properties")
            .pipe_check_regular_file();
        (
            record,
            canonical_dir,
            server_dir,
            state_file,
            eula_status,
            props_exists,
        )
    };

    let active_snap = process_manager.get_active_snapshot_details(&valid_id);
    let active_is_running = active_snap.as_ref().is_some_and(|s| {
        matches!(
            s.status,
            InstanceLifecycleState::Starting
                | InstanceLifecycleState::Running
                | InstanceLifecycleState::Stopping
        )
    });

    // Fast path while actively running: reuse launch-time Java preflight & JAR metadata instead
    // of re-hashing the entire PaperMC JAR and spawning `java -version` on every poll cycle.
    let (jar_name, jar_verified, jar_note, java_preflight) = if active_is_running {
        let snap = active_snap.as_ref().expect("active_is_running checked");
        (
            Some(snap.launch_jar_name.clone()),
            true,
            None,
            snap.launch_java_preflight.clone(),
        )
    } else {
        let (j_name, j_ok, j_note) = verify_installed_jar_integrity(&server_dir, &state_file);
        let j_pre = revalidate_instance_java_blocking(&record, minimum_java_version);
        (j_name, j_ok, j_note, j_pre)
    };

    let downloading = download_manager
        .map(|dm| dm.is_instance_downloading(&valid_id))
        .unwrap_or(false);

    let (
        proc_state_opt,
        proc_pid,
        stop_timed_out,
        readiness_state,
        readiness_timed_out,
        startup_elapsed_ms,
        unexpected_exit,
        proc_exit_code,
        proc_error,
        effective_launch_args,
        restart_required,
        restart_required_reason,
    ) = match active_snap.as_ref() {
        Some(snap) if active_is_running => {
            let mut changed = Vec::new();
            if record.memory_min_mb != snap.launched_memory_min_mb {
                changed.push(format!(
                    "minimum RAM ({} MB -> {} MB)",
                    snap.launched_memory_min_mb, record.memory_min_mb
                ));
            }
            if record.memory_max_mb != snap.launched_memory_max_mb {
                changed.push(format!(
                    "maximum RAM ({} MB -> {} MB)",
                    snap.launched_memory_max_mb, record.memory_max_mb
                ));
            }
            if record.startup_preset != snap.launched_startup_preset {
                changed.push("startup preset".to_string());
            }
            let normalized_saved_args =
                validate_startup_config(record.startup_preset, &record.jvm_args)
                    .unwrap_or_else(|_| record.jvm_args.clone());
            if normalized_saved_args != snap.launched_jvm_args {
                changed.push("custom JVM arguments".to_string());
            }
            let (needs_restart, reason) = if changed.is_empty() {
                (false, None)
            } else {
                (
                    true,
                    Some(format!(
                        "Startup settings changed since launch ({}). Restart the server to apply them.",
                        changed.join(", ")
                    )),
                )
            };
            (
                Some(snap.status),
                snap.pid,
                snap.stop_timed_out,
                snap.readiness_state,
                snap.readiness_timed_out,
                snap.startup_elapsed_ms,
                false,
                snap.last_exit_code,
                snap.last_error.clone(),
                snap.effective_launch_args.clone(),
                needs_restart,
                reason,
            )
        }
        Some(snap) => (
            Some(snap.status),
            None,
            false,
            snap.readiness_state,
            false,
            None,
            snap.unexpected_exit,
            snap.last_exit_code,
            snap.last_error.clone(),
            Vec::new(),
            false,
            None,
        ),
        None => (
            None,
            None,
            false,
            if state_file.last_error.is_some()
                && record.lifecycle_state == InstanceLifecycleState::Failed
            {
                ServerReadinessState::Failed
            } else {
                ServerReadinessState::NotRunning
            },
            false,
            None,
            state_file.unexpected_exit,
            state_file.last_exit_code,
            state_file.last_error.clone(),
            Vec::new(),
            false,
            None,
        ),
    };

    let server_initialized = props_exists && state_file.server_initialized_at_epoch_ms.is_some();

    let effective_state = if let Some(st) = proc_state_opt.filter(|s| {
        matches!(
            s,
            InstanceLifecycleState::Starting
                | InstanceLifecycleState::Running
                | InstanceLifecycleState::Stopping
        )
    }) {
        st
    } else if !jar_verified {
        InstanceLifecycleState::InstanceCreated
    } else if eula_status != EulaStatusKind::Accepted {
        InstanceLifecycleState::EulaRequired
    } else if !server_initialized {
        InstanceLifecycleState::EulaAccepted
    } else if proc_state_opt == Some(InstanceLifecycleState::Failed)
        || (state_file.last_error.is_some() && record.lifecycle_state == InstanceLifecycleState::Failed)
    {
        InstanceLifecycleState::Failed
    } else if proc_state_opt == Some(InstanceLifecycleState::Stopped)
        || state_file.last_stopped_at_epoch_ms.is_some()
    {
        InstanceLifecycleState::Stopped
    } else {
        InstanceLifecycleState::ReadyToStart
    };

    let process_running = matches!(
        effective_state,
        InstanceLifecycleState::Starting
            | InstanceLifecycleState::Running
            | InstanceLifecycleState::Stopping
    );

    if record.lifecycle_state != effective_state {
        let _ = update_instance_lifecycle_in_dir(base_data_dir, &valid_id, effective_state, None);
    }

    let can_download = !process_running && !downloading;
    let can_accept_eula = !process_running && !downloading && jar_verified && eula_status != EulaStatusKind::Accepted;
    let can_initialize = !process_running
        && !downloading
        && jar_verified
        && eula_status == EulaStatusKind::Accepted
        && !server_initialized
        && java_preflight.valid
        && java_preflight.compatible;
    let can_start = !process_running
        && !downloading
        && jar_verified
        && eula_status == EulaStatusKind::Accepted
        && server_initialized
        && java_preflight.valid
        && java_preflight.compatible;
    let can_stop = matches!(
        effective_state,
        InstanceLifecycleState::Starting | InstanceLifecycleState::Running
    );
    let can_force_stop = process_running;

    let blocking_reason = if process_running {
        None
    } else if !jar_verified {
        Some(
            jar_note
                .clone()
                .unwrap_or_else(|| "Download and verify a PaperMC server JAR first.".to_string()),
        )
    } else if eula_status != EulaStatusKind::Accepted {
        Some(
            "Accept the Minecraft EULA explicitly before initializing or starting this server."
                .to_string(),
        )
    } else if !java_preflight.valid || !java_preflight.compatible {
        Some(format!(
            "{} {}",
            java_preflight.summary,
            java_preflight.guidance.as_deref().unwrap_or("")
        ))
    } else if !server_initialized {
        Some("Initialize the server configuration before starting.".to_string())
    } else {
        None
    };

    let _ = canonical_dir;

    Ok(InstanceLifecycleSnapshot {
        instance_id: valid_id,
        lifecycle_state: effective_state,
        installed_jar_name: jar_name,
        installed_paper_version: state_file.installed_paper_version,
        installed_paper_build_id: state_file.installed_paper_build_id,
        installed_jar_sha256: state_file.installed_jar_sha256,
        installed_jar_verified: jar_verified,
        jar_verification_note: jar_note,
        eula_status,
        eula_url: MINECRAFT_EULA_URL.to_string(),
        eula_accepted_at_epoch_ms: state_file.eula_accepted_at_epoch_ms,
        server_initialized,
        server_properties_exists: props_exists,
        java_preflight,
        process_running,
        process_pid: proc_pid,
        stop_timed_out,
        readiness_state,
        readiness_timed_out,
        readiness_timeout_secs: process_manager.startup_readiness_timeout_secs(),
        startup_elapsed_ms,
        unexpected_exit,
        restart_required,
        restart_required_reason,
        effective_launch_args,
        can_download,
        can_accept_eula,
        can_initialize,
        can_start,
        can_stop,
        can_force_stop,
        last_exit_code: proc_exit_code,
        last_error: proc_error,
        blocking_reason,
    })
}

trait PathRegularCheck {
    fn pipe_check_regular_file(&self) -> bool;
}

impl PathRegularCheck for PathBuf {
    fn pipe_check_regular_file(&self) -> bool {
        fs::symlink_metadata(self)
            .map(|m| !is_symlink_or_reparse_point(&m) && m.is_file())
            .unwrap_or(false)
    }
}

fn reconcile_instance_lifecycle_lightweight(
    base_data_dir: &Path,
    inst: &mut ServerInstanceRecord,
    process_manager: &ServerProcessManager,
) {
    if let Some((active_state, _, _, _, _)) = process_manager.get_active_override(&inst.instance_id) {
        if matches!(
            active_state,
            InstanceLifecycleState::Starting
                | InstanceLifecycleState::Running
                | InstanceLifecycleState::Stopping
        ) {
            inst.lifecycle_state = active_state;
            return;
        }
    }

    let inst_dir = PathBuf::from(&inst.instance_directory);
    let server_dir = PathBuf::from(&inst.server_directory);
    let Ok(state_file) = read_server_state_file(&inst_dir) else {
        return;
    };
    let (_, jar_verified, _) = verify_installed_jar_integrity(&server_dir, &state_file);
    let eula_ok = inspect_eula_file(&server_dir).is_ok_and(|e| e == EulaStatusKind::Accepted);
    let props_ok = server_dir.join("server.properties").pipe_check_regular_file();
    let initialized = props_ok && state_file.server_initialized_at_epoch_ms.is_some();

    let reconciled = if !jar_verified {
        InstanceLifecycleState::InstanceCreated
    } else if !eula_ok {
        InstanceLifecycleState::EulaRequired
    } else if !initialized {
        InstanceLifecycleState::EulaAccepted
    } else if state_file.last_error.is_some()
        && inst.lifecycle_state == InstanceLifecycleState::Failed
    {
        InstanceLifecycleState::Failed
    } else if state_file.last_stopped_at_epoch_ms.is_some() {
        InstanceLifecycleState::Stopped
    } else {
        InstanceLifecycleState::ReadyToStart
    };

    if inst.lifecycle_state != reconciled {
        inst.lifecycle_state = reconciled;
        let _ = update_instance_lifecycle_in_dir(
            base_data_dir,
            &inst.instance_id,
            reconciled,
            None,
        );
    }
}

pub fn reconcile_instance_list_report(
    base_data_dir: &Path,
    report: &mut crate::server_instances::ServerInstancesListReport,
    process_manager: &ServerProcessManager,
) {
    for inst in &mut report.instances {
        reconcile_instance_lifecycle_lightweight(base_data_dir, inst, process_manager);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::java_detection::PaperCompatibilityStatus;
    use crate::server_instances::{
        create_server_instance_in_dir, CreateServerInstanceInput, ServerSoftwareKind,
    };

    fn temp_base(label: &str) -> PathBuf {
        let seq = LIFECYCLE_OP_COUNTER.fetch_add(1, Ordering::Relaxed);
        std::env::temp_dir().join(format!(
            "shadow_mc_host_lifecycle_{label}_{}_{}",
            std::process::id(),
            seq
        ))
    }

    fn write_minimal_valid_jar(path: &Path) -> String {
        let file = File::create(path).expect("create jar");
        let mut writer = zip::ZipWriter::new(file);
        let options = zip::write::SimpleFileOptions::default();
        writer
            .start_file("META-INF/MANIFEST.MF", options)
            .expect("manifest");
        writer
            .write_all(b"Manifest-Version: 1.0\r\nMain-Class: io.papermc.paperclip.Main\r\n")
            .expect("write manifest");
        writer.finish().expect("finish jar");
        compute_file_sha256(path).expect("hash jar")
    }

    #[test]
    fn parses_eula_txt_strictly_across_accepted_declined_and_malformed() {
        assert_eq!(
            parse_eula_txt("# comment\neula=true\n"),
            EulaStatusKind::Accepted
        );
        assert_eq!(parse_eula_txt("eula=false\n"), EulaStatusKind::Declined);
        assert_eq!(parse_eula_txt("eula=maybe\n"), EulaStatusKind::Malformed);
        assert_eq!(parse_eula_txt("# empty\n"), EulaStatusKind::Malformed);
        assert_eq!(
            parse_eula_txt("eula=true\neula=false\n"),
            EulaStatusKind::Malformed
        );
    }

    #[test]
    fn enforces_eula_init_preservation_and_truthful_disk_reconciliation() {
        let base = temp_base("eula_init");
        let _ = fs::remove_dir_all(&base);
        let pm = ServerProcessManager::default();
        let dm = ServerDownloadManager::default();

        let created = create_server_instance_in_dir(
            &base,
            CreateServerInstanceInput {
                name: "Stage 07 Lifecycle".to_string(),
                minecraft_version: "1.21.11".to_string(),
                server_software: ServerSoftwareKind::Papermc,
                paper_build_id: Some(133),
                selected_java_id: Some("java_21".to_string()),
                selected_java_path: Some(r"C:\Java\21\bin\java.exe".to_string()),
                selected_java_major: Some(21),
                memory_min_mb: 1024,
                memory_max_mb: 2048,
            },
        )
        .expect("create instance");

        let id = &created.instance.instance_id;
        let inst_dir = PathBuf::from(&created.instance.instance_directory);
        let server_dir = PathBuf::from(&created.instance.server_directory);

        // 1. Fresh instance starts at InstanceCreated
        let snap0 =
            get_instance_lifecycle_snapshot_in_dir(&base, id, Some(21), &pm, Some(&dm)).unwrap();
        assert_eq!(snap0.lifecycle_state, InstanceLifecycleState::InstanceCreated);
        assert!(!snap0.can_start);

        // 2. Installing valid JAR without EULA transitions to EulaRequired
        let jar_path = server_dir.join("paper-1.21.11-133.jar");
        let sha = write_minimal_valid_jar(&jar_path);
        let mut st = ServerLifecycleStateFile::new_empty();
        st.installed_jar_name = Some("paper-1.21.11-133.jar".to_string());
        st.installed_paper_version = Some("1.21.11".to_string());
        st.installed_paper_build_id = Some(133);
        st.installed_jar_sha256 = Some(sha);
        st.installed_jar_size_bytes = Some(fs::metadata(&jar_path).unwrap().len());
        write_server_state_file(&inst_dir, &st).unwrap();

        let snap1 =
            get_instance_lifecycle_snapshot_in_dir(&base, id, Some(21), &pm, Some(&dm)).unwrap();
        assert_eq!(snap1.lifecycle_state, InstanceLifecycleState::EulaRequired);
        assert!(snap1.installed_jar_verified);
        assert!(snap1.can_accept_eula);

        // 3. EULA false cannot be accepted silently; explicit true required
        assert!(accept_instance_eula_in_dir(&base, id, false, &pm, &dm).is_err());
        accept_instance_eula_in_dir(&base, id, true, &pm, &dm).expect("accept eula");

        let snap2 =
            get_instance_lifecycle_snapshot_in_dir(&base, id, Some(21), &pm, Some(&dm)).unwrap();
        assert_eq!(snap2.lifecycle_state, InstanceLifecycleState::EulaAccepted);
        assert_eq!(snap2.eula_status, EulaStatusKind::Accepted);

        // 4. Existing custom server.properties is preserved without overwriting
        let custom_props = "# custom user properties\nserver-port=25577\nmotd=Custom\n";
        fs::write(server_dir.join("server.properties"), custom_props).unwrap();
        ensure_baseline_server_properties(&server_dir).unwrap();
        assert_eq!(
            fs::read_to_string(server_dir.join("server.properties")).unwrap(),
            custom_props
        );

        // 5. Missing or tampered JAR demotes ReadyToStart back to InstanceCreated
        fs::remove_file(&jar_path).unwrap();
        let snap3 =
            get_instance_lifecycle_snapshot_in_dir(&base, id, Some(21), &pm, Some(&dm)).unwrap();
        assert_eq!(snap3.lifecycle_state, InstanceLifecycleState::InstanceCreated);
        assert!(!snap3.installed_jar_verified);
        assert!(!snap3.can_start);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn revalidates_java_freshly_and_blocks_missing_or_incompatible_runtimes() {
        let base = temp_base("java_recheck");
        let _ = fs::remove_dir_all(&base);
        let created = create_server_instance_in_dir(
            &base,
            CreateServerInstanceInput {
                name: "Java Recheck".to_string(),
                minecraft_version: "1.21.11".to_string(),
                server_software: ServerSoftwareKind::Papermc,
                paper_build_id: None,
                selected_java_id: Some("java_17".to_string()),
                selected_java_path: Some(r"C:\Java\17\bin\java.exe".to_string()),
                selected_java_major: Some(17),
                memory_min_mb: 1024,
                memory_max_mb: 2048,
            },
        )
        .unwrap();

        // Incompatible Java 17 for Paper 1.21.11 (min 21)
        let incompatible = revalidate_java_with_inspector(&created.instance, Some(21), |_| {
            JavaInstallation {
                id: "java_17".to_string(),
                executable_path: r"C:\Java\17\bin\java.exe".to_string(),
                discovery_sources: vec!["Test".to_string()],
                validation_status: JavaValidationStatus::DetectedValid,
                raw_version: Some("17.0.10".to_string()),
                major_version: Some(17),
                vendor: Some("Eclipse Adoptium".to_string()),
                runtime_name: None,
                architecture: Some("x64".to_string()),
                compatibility_status: PaperCompatibilityStatus::PendingTargetVersion,
                compatibility_note: String::new(),
                diagnostic_message: None,
            }
        });
        assert!(incompatible.valid);
        assert!(!incompatible.compatible);

        // Missing/broken Java executable
        let missing = revalidate_java_with_inspector(&created.instance, Some(21), |_| {
            JavaInstallation {
                id: "java_17".to_string(),
                executable_path: r"C:\Java\17\bin\java.exe".to_string(),
                discovery_sources: vec!["Test".to_string()],
                validation_status: JavaValidationStatus::Invalid,
                raw_version: None,
                major_version: None,
                vendor: None,
                runtime_name: None,
                architecture: None,
                compatibility_status: PaperCompatibilityStatus::PendingTargetVersion,
                compatibility_note: String::new(),
                diagnostic_message: Some("Executable not found".to_string()),
            }
        });
        assert!(!missing.valid);
        assert!(!missing.compatible);

        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(unix)]
    #[test]
    fn manages_live_process_stdout_graceful_stop_timeout_force_stop_and_isolation() {
        use std::os::unix::fs::PermissionsExt;

        let base = temp_base("live_process");
        let _ = fs::remove_dir_all(&base);

        // Create two fake java executables on Unix: one cooperative, one ignoring stop for timeout test
        let bin_dir = base.join("fake_java");
        fs::create_dir_all(&bin_dir).unwrap();
        let coop_java = bin_dir.join("java");
        fs::write(
            &coop_java,
            "#!/bin/sh\necho \"Done (0.5s)! For help, type \\\"help\\\"\"\nwhile IFS= read -r line; do\n  if [ \"$line\" = \"stop\" ]; then\n    echo \"Stopping server cleanly\"\n    exit 0\n  fi\ndone\n",
        )
        .unwrap();
        let mut perms = fs::metadata(&coop_java).unwrap().permissions();
        perms.set_mode(0o755);
        fs::set_permissions(&coop_java, perms).unwrap();

        let created = create_server_instance_in_dir(
            &base,
            CreateServerInstanceInput {
                name: "Process Test".to_string(),
                minecraft_version: "1.21.11".to_string(),
                server_software: ServerSoftwareKind::Papermc,
                paper_build_id: Some(133),
                selected_java_id: Some("fake_java".to_string()),
                selected_java_path: Some(coop_java.to_string_lossy().to_string()),
                selected_java_major: Some(21),
                memory_min_mb: 1024,
                memory_max_mb: 2048,
            },
        )
        .unwrap();

        let id = &created.instance.instance_id;
        let inst_dir = PathBuf::from(&created.instance.instance_directory);
        let server_dir = PathBuf::from(&created.instance.server_directory);
        let jar_path = server_dir.join("paper-1.21.11-133.jar");
        let sha = write_minimal_valid_jar(&jar_path);

        let mut st = ServerLifecycleStateFile::new_empty();
        st.installed_jar_name = Some("paper-1.21.11-133.jar".to_string());
        st.installed_paper_version = Some("1.21.11".to_string());
        st.installed_paper_build_id = Some(133);
        st.installed_jar_sha256 = Some(sha);
        st.installed_jar_size_bytes = Some(fs::metadata(&jar_path).unwrap().len());
        st.eula_accepted_at_epoch_ms = Some(current_epoch_ms());
        st.server_initialized_at_epoch_ms = Some(current_epoch_ms());
        write_server_state_file(&inst_dir, &st).unwrap();
        fs::write(server_dir.join("eula.txt"), "eula=true\n").unwrap();
        ensure_baseline_server_properties(&server_dir).unwrap();

        let pm = ServerProcessManager::with_graceful_stop_timeout(Duration::from_millis(200));
        let dm = ServerDownloadManager::default();

        // Notice: `java` script echoes Done immediately, whereas `revalidate_instance_java_blocking`
        // runs `java -version`; our script above only exits on stdin, so for real spawn test let's
        // test `ServerProcessManager` timeout + force stop directly after inserting/spawning a sleep process,
        // OR make the script handle `-version`! Let's handle `-version` cleanly so start_server_instance works end-to-end!
        fs::write(
            &coop_java,
            "#!/bin/sh\nif [ \"$1\" = \"-version\" ]; then\n  echo 'openjdk version \"21.0.5\"' >&2\n  exit 0\nfi\necho '[12:00:00 INFO]: Done (0.5s)! For help, type \"help\"'\nwhile IFS= read -r line; do\n  if [ \"$line\" = \"stop\" ]; then\n    echo '[12:00:01 INFO]: Stopping server cleanly'\n    exit 0\n  fi\ndone\n",
        )
        .unwrap();

        let started = pm.start_server_instance(&base, id, Some(21), &dm).unwrap();
        assert!(started.process_running);
        assert!(pm.start_server_instance(&base, id, Some(21), &dm).is_err());

        thread::sleep(Duration::from_millis(200));
        let console = pm.get_console_output(&base, id, Some(21)).unwrap();
        assert_eq!(console.lifecycle_state, InstanceLifecycleState::Running);
        assert!(console.lines.iter().any(|l| l.line.contains("Done (0.5s)")));

        pm.stop_server_instance(&base, id, Some(21)).unwrap();
        thread::sleep(Duration::from_millis(250));
        let after_stop =
            get_instance_lifecycle_snapshot_in_dir(&base, id, Some(21), &pm, Some(&dm)).unwrap();
        assert_eq!(after_stop.lifecycle_state, InstanceLifecycleState::Stopped);
        assert!(!after_stop.process_running);

        // Now test graceful stop timeout -> explicit Force Stop
        fs::write(
            &coop_java,
            "#!/bin/sh\nif [ \"$1\" = \"-version\" ]; then\n  echo 'openjdk version \"21.0.5\"' >&2\n  exit 0\nfi\necho '[12:00:00 INFO]: Done (0.5s)! For help, type \"help\"'\nsleep 30\n",
        )
        .unwrap();

        pm.start_server_instance(&base, id, Some(21), &dm).unwrap();
        thread::sleep(Duration::from_millis(150));
        pm.stop_server_instance(&base, id, Some(21)).unwrap();
        thread::sleep(Duration::from_millis(350));

        let timed_out =
            get_instance_lifecycle_snapshot_in_dir(&base, id, Some(21), &pm, Some(&dm)).unwrap();
        assert!(timed_out.stop_timed_out);
        assert!(timed_out.can_force_stop);

        assert!(pm
            .force_stop_server_instance(
                &base,
                ForceStopServerInput {
                    instance_id: id.clone(),
                    confirm_force_stop: false,
                },
                Some(21),
            )
            .is_err());

        pm.force_stop_server_instance(
            &base,
            ForceStopServerInput {
                instance_id: id.clone(),
                confirm_force_stop: true,
            },
            Some(21),
        )
        .unwrap();
        thread::sleep(Duration::from_millis(200));

        let after_force =
            get_instance_lifecycle_snapshot_in_dir(&base, id, Some(21), &pm, Some(&dm)).unwrap();
        assert!(!after_force.process_running);

        // Test shutdown_all_on_exit coordinates cleanly with monitor thread (never reports Failed missing handle)
        pm.start_server_instance(&base, id, Some(21), &dm).unwrap();
        thread::sleep(Duration::from_millis(150));
        pm.shutdown_all_on_exit();
        thread::sleep(Duration::from_millis(200));

        let after_exit_shutdown =
            get_instance_lifecycle_snapshot_in_dir(&base, id, Some(21), &pm, Some(&dm)).unwrap();
        assert_eq!(
            after_exit_shutdown.lifecycle_state,
            InstanceLifecycleState::Stopped
        );
        assert!(!after_exit_shutdown.process_running);
        assert!(after_exit_shutdown
            .last_error
            .as_deref()
            .map(|e| !e.contains("Managed child handle missing"))
            .unwrap_or(true));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn conservative_readiness_matcher_accepts_startup_and_rejects_spoofed_lines() {
        assert!(is_server_ready_log_line(
            "[14:22:01 INFO]: Done (3.412s)! For help, type \"help\""
        ));
        assert!(is_server_ready_log_line(
            "[14:22:01] [Server thread/INFO]: Done (12s)! For help, type \"help\""
        ));
        assert!(is_server_ready_log_line(
            "[14:22:01] [Server thread/INFO]: Done (0.85s)! For help, type \"help\" or \"?\""
        ));
        assert!(is_server_ready_log_line(
            "\x1b[32m[14:22:01 INFO]: Done (2.5s)! For help, type \"help\"\x1b[0m"
        ));

        let rejected = [
            "Done (0.5s)! For help, type \"help\"",
            "[14:22:01 INFO]: <Steve> Done (1.2s)! For help, type \"help\"",
            "[14:22:01 INFO]: [Not Secure] <Alex> Done (1.2s)! For help, type \"help\"",
            "[14:22:01 INFO]: [MyPlugin] Done (1.2s)! For help, type \"help\"",
            "[14:22:01 INFO]: MOTD: Done (1.2s)! For help, type \"help\"",
            "[14:22:01 WARN]: Done (1.2s)! For help, type \"help\"",
            "[14:22:01 ERROR]: Done (1.2s)! For help, type \"help\"",
            "[14:22:01 CHAT]: Done (1.2s)! For help, type \"help\"",
            "[14:22:01 INFO]: Done (abc)! For help, type \"help\"",
            "[14:22:01 INFO]: Done (.5s)! For help, type \"help\"",
            "[14:22:01 INFO]: Done (1.2.3s)! For help, type \"help\"",
            "[14:22:01 INFO]: Done (1.2s)! For help, type \"help\" extra",
            "[14:22:01 INFO]: [Server thread/INFO]: Done (1.2s)! For help, type \"help\"",
        ];
        for line in rejected {
            assert!(
                !is_server_ready_log_line(line),
                "expected line NOT to match readiness: {line}"
            );
        }
    }

    #[test]
    fn bounded_line_reader_caps_memory_drains_remainder_and_handles_utf8_and_eof() {
        let mut long_payload = "A".repeat(80);
        long_payload.push_str("\nsecond line\r\n");
        let mut reader = BufReader::new(long_payload.as_bytes());

        let first = read_bounded_line(&mut reader, 16)
            .expect("first line")
            .expect("some first");
        assert_eq!(first.0.len(), 16);
        assert!(first.1);

        let second = read_bounded_line(&mut reader, 16)
            .expect("second line")
            .expect("some second");
        assert_eq!(second.0, "second line");
        assert!(!second.1);

        assert!(read_bounded_line(&mut reader, 16).unwrap().is_none());

        // Missing trailing newline + invalid UTF-8 bytes
        let raw_bytes: &[u8] = &[b'o', b'k', b' ', 0xFF, 0xFE, b'!'];
        let mut bad_reader = BufReader::new(raw_bytes);
        let third = read_bounded_line(&mut bad_reader, 32)
            .expect("invalid utf8 line")
            .expect("some third");
        assert!(!third.1);
        assert!(third.0.starts_with("ok "));
        assert!(third.0.ends_with('!'));
        assert!(read_bounded_line(&mut bad_reader, 32).unwrap().is_none());
    }

    #[cfg(unix)]
    #[test]
    fn stage10_readiness_timeout_leaves_process_alive_without_auto_kill() {
        use std::os::unix::fs::PermissionsExt;

        let base = temp_base("s10_readiness_timeout");
        let _ = fs::remove_dir_all(&base);

        let bin_dir = base.join("fake_java");
        fs::create_dir_all(&bin_dir).unwrap();
        let slow_java = bin_dir.join("java");
        fs::write(
            &slow_java,
            "#!/bin/sh\nif [ \"$1\" = \"-version\" ]; then\n  echo 'openjdk version \"21.0.5\"' >&2\n  exit 0\nfi\necho '[12:00:00 INFO]: Preparing level \"world\"'\nwhile IFS= read -r line; do\n  if [ \"$line\" = \"stop\" ]; then\n    exit 0\n  fi\ndone\n",
        )
        .unwrap();
        let mut perms = fs::metadata(&slow_java).unwrap().permissions();
        perms.set_mode(0o755);
        fs::set_permissions(&slow_java, perms).unwrap();

        let created = create_server_instance_in_dir(
            &base,
            CreateServerInstanceInput {
                name: "Slow Start".to_string(),
                minecraft_version: "1.21.11".to_string(),
                server_software: ServerSoftwareKind::Papermc,
                paper_build_id: Some(133),
                selected_java_id: Some("fake_java".to_string()),
                selected_java_path: Some(slow_java.to_string_lossy().to_string()),
                selected_java_major: Some(21),
                memory_min_mb: 1024,
                memory_max_mb: 2048,
            },
        )
        .unwrap();

        let id = &created.instance.instance_id;
        let inst_dir = PathBuf::from(&created.instance.instance_directory);
        let server_dir = PathBuf::from(&created.instance.server_directory);
        let jar_path = server_dir.join("paper-1.21.11-133.jar");
        let sha = write_minimal_valid_jar(&jar_path);

        let mut st = ServerLifecycleStateFile::new_empty();
        st.installed_jar_name = Some("paper-1.21.11-133.jar".to_string());
        st.installed_paper_version = Some("1.21.11".to_string());
        st.installed_paper_build_id = Some(133);
        st.installed_jar_sha256 = Some(sha);
        st.installed_jar_size_bytes = Some(fs::metadata(&jar_path).unwrap().len());
        st.eula_accepted_at_epoch_ms = Some(current_epoch_ms());
        st.server_initialized_at_epoch_ms = Some(current_epoch_ms());
        write_server_state_file(&inst_dir, &st).unwrap();
        fs::write(server_dir.join("eula.txt"), "eula=true\n").unwrap();
        ensure_baseline_server_properties(&server_dir).unwrap();

        let pm = ServerProcessManager::with_timeouts(
            Duration::from_millis(500),
            Duration::from_millis(200),
        );
        let dm = ServerDownloadManager::default();

        pm.start_server_instance(&base, id, Some(21), &dm).unwrap();
        thread::sleep(Duration::from_millis(380));

        let snap =
            get_instance_lifecycle_snapshot_in_dir(&base, id, Some(21), &pm, Some(&dm)).unwrap();
        assert_eq!(snap.lifecycle_state, InstanceLifecycleState::Starting);
        assert_eq!(snap.readiness_state, ServerReadinessState::UnknownTimedOut);
        assert!(snap.readiness_timed_out);
        assert!(snap.process_running);
        assert!(snap.can_stop);

        pm.stop_server_instance(&base, id, Some(21)).unwrap();
        thread::sleep(Duration::from_millis(200));
        let stopped =
            get_instance_lifecycle_snapshot_in_dir(&base, id, Some(21), &pm, Some(&dm)).unwrap();
        assert_eq!(stopped.lifecycle_state, InstanceLifecycleState::Stopped);
        assert_eq!(stopped.readiness_state, ServerReadinessState::NotRunning);
        assert!(!stopped.unexpected_exit);

        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(unix)]
    #[test]
    fn stage10_classifies_unexpected_early_exit_zero_and_nonzero_exit_and_allows_restart() {
        use std::os::unix::fs::PermissionsExt;

        let base = temp_base("s10_unexpected_exit");
        let _ = fs::remove_dir_all(&base);

        let bin_dir = base.join("fake_java");
        fs::create_dir_all(&bin_dir).unwrap();
        let fake_java = bin_dir.join("java");
        fs::write(
            &fake_java,
            "#!/bin/sh\nif [ \"$1\" = \"-version\" ]; then\n  echo 'openjdk version \"21.0.5\"' >&2\n  exit 0\nfi\necho '[12:00:00 INFO]: Exiting before ready'\nexit 0\n",
        )
        .unwrap();
        let mut perms = fs::metadata(&fake_java).unwrap().permissions();
        perms.set_mode(0o755);
        fs::set_permissions(&fake_java, perms).unwrap();

        let created = create_server_instance_in_dir(
            &base,
            CreateServerInstanceInput {
                name: "Exit Test".to_string(),
                minecraft_version: "1.21.11".to_string(),
                server_software: ServerSoftwareKind::Papermc,
                paper_build_id: Some(133),
                selected_java_id: Some("fake_java".to_string()),
                selected_java_path: Some(fake_java.to_string_lossy().to_string()),
                selected_java_major: Some(21),
                memory_min_mb: 1024,
                memory_max_mb: 2048,
            },
        )
        .unwrap();

        let id = &created.instance.instance_id;
        let inst_dir = PathBuf::from(&created.instance.instance_directory);
        let server_dir = PathBuf::from(&created.instance.server_directory);
        let jar_path = server_dir.join("paper-1.21.11-133.jar");
        let sha = write_minimal_valid_jar(&jar_path);

        let mut st = ServerLifecycleStateFile::new_empty();
        st.installed_jar_name = Some("paper-1.21.11-133.jar".to_string());
        st.installed_paper_version = Some("1.21.11".to_string());
        st.installed_paper_build_id = Some(133);
        st.installed_jar_sha256 = Some(sha);
        st.installed_jar_size_bytes = Some(fs::metadata(&jar_path).unwrap().len());
        st.eula_accepted_at_epoch_ms = Some(current_epoch_ms());
        st.server_initialized_at_epoch_ms = Some(current_epoch_ms());
        write_server_state_file(&inst_dir, &st).unwrap();
        fs::write(server_dir.join("eula.txt"), "eula=true\n").unwrap();
        ensure_baseline_server_properties(&server_dir).unwrap();

        let pm = ServerProcessManager::default();
        let dm = ServerDownloadManager::default();

        // Exit code 0 before readiness -> Failed + unexpected_exit = true
        pm.start_server_instance(&base, id, Some(21), &dm).unwrap();
        thread::sleep(Duration::from_millis(220));
        let early_zero =
            get_instance_lifecycle_snapshot_in_dir(&base, id, Some(21), &pm, Some(&dm)).unwrap();
        assert_eq!(early_zero.lifecycle_state, InstanceLifecycleState::Failed);
        assert_eq!(early_zero.readiness_state, ServerReadinessState::Failed);
        assert!(early_zero.unexpected_exit);
        assert_eq!(early_zero.last_exit_code, Some(0));
        assert!(early_zero.can_start);

        // Non-zero exit -> Failed + unexpected_exit = true + restartable
        fs::write(
            &fake_java,
            "#!/bin/sh\nif [ \"$1\" = \"-version\" ]; then\n  echo 'openjdk version \"21.0.5\"' >&2\n  exit 0\nfi\necho '[12:00:00 ERROR]: Boom' >&2\nexit 1\n",
        )
        .unwrap();
        pm.start_server_instance(&base, id, Some(21), &dm).unwrap();
        thread::sleep(Duration::from_millis(220));
        let nonzero =
            get_instance_lifecycle_snapshot_in_dir(&base, id, Some(21), &pm, Some(&dm)).unwrap();
        assert_eq!(nonzero.lifecycle_state, InstanceLifecycleState::Failed);
        assert!(nonzero.unexpected_exit);
        assert_eq!(nonzero.last_exit_code, Some(1));
        assert!(nonzero.can_start);

        let persisted = read_server_state_file(&inst_dir).unwrap();
        assert!(persisted.unexpected_exit);
        assert_eq!(persisted.last_exit_code, Some(1));

        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(unix)]
    #[test]
    fn stage10_detects_stage09_restart_required_and_isolates_multiple_instances() {
        use std::os::unix::fs::PermissionsExt;

        let base = temp_base("s10_restart_and_isolation");
        let _ = fs::remove_dir_all(&base);

        let bin_dir = base.join("fake_java");
        fs::create_dir_all(&bin_dir).unwrap();
        let fake_java = bin_dir.join("java");
        fs::write(
            &fake_java,
            "#!/bin/sh\nif [ \"$1\" = \"-version\" ]; then\n  echo 'openjdk version \"21.0.5\"' >&2\n  exit 0\nfi\necho '[12:00:00 INFO]: Done (0.2s)! For help, type \"help\"'\nwhile IFS= read -r line; do\n  if [ \"$line\" = \"stop\" ]; then\n    exit 0\n  fi\ndone\n",
        )
        .unwrap();
        let mut perms = fs::metadata(&fake_java).unwrap().permissions();
        perms.set_mode(0o755);
        fs::set_permissions(&fake_java, perms).unwrap();

        let make_ready_instance = |name: &str| {
            let created = create_server_instance_in_dir(
                &base,
                CreateServerInstanceInput {
                    name: name.to_string(),
                    minecraft_version: "1.21.11".to_string(),
                    server_software: ServerSoftwareKind::Papermc,
                    paper_build_id: Some(133),
                    selected_java_id: Some("fake_java".to_string()),
                    selected_java_path: Some(fake_java.to_string_lossy().to_string()),
                    selected_java_major: Some(21),
                    memory_min_mb: 1024,
                    memory_max_mb: 2048,
                },
            )
            .unwrap();
            let inst_dir = PathBuf::from(&created.instance.instance_directory);
            let server_dir = PathBuf::from(&created.instance.server_directory);
            let jar_path = server_dir.join("paper-1.21.11-133.jar");
            let sha = write_minimal_valid_jar(&jar_path);
            let mut st = ServerLifecycleStateFile::new_empty();
            st.installed_jar_name = Some("paper-1.21.11-133.jar".to_string());
            st.installed_paper_version = Some("1.21.11".to_string());
            st.installed_paper_build_id = Some(133);
            st.installed_jar_sha256 = Some(sha);
            st.installed_jar_size_bytes = Some(fs::metadata(&jar_path).unwrap().len());
            st.eula_accepted_at_epoch_ms = Some(current_epoch_ms());
            st.server_initialized_at_epoch_ms = Some(current_epoch_ms());
            write_server_state_file(&inst_dir, &st).unwrap();
            fs::write(server_dir.join("eula.txt"), "eula=true\n").unwrap();
            ensure_baseline_server_properties(&server_dir).unwrap();
            (created.instance.instance_id, created.instance.updated_at_epoch_ms)
        };

        let (id_a, updated_a) = make_ready_instance("Alpha");
        let (id_b, _) = make_ready_instance("Beta");

        let pm = ServerProcessManager::default();
        let dm = ServerDownloadManager::default();

        pm.start_server_instance(&base, &id_a, Some(21), &dm).unwrap();
        thread::sleep(Duration::from_millis(200));

        // Instance B must remain unaffected while Instance A is running.
        let snap_b =
            get_instance_lifecycle_snapshot_in_dir(&base, &id_b, Some(21), &pm, Some(&dm)).unwrap();
        assert!(!snap_b.process_running);
        assert_eq!(snap_b.readiness_state, ServerReadinessState::NotRunning);

        // Save updated Stage 09 memory settings for running Instance A -> restart_required = true.
        crate::startup_config::save_instance_startup_config_in_dir(
            &base,
            crate::startup_config::SaveInstanceStartupConfigInput {
                instance_id: id_a.clone(),
                memory_min_mb: 1536,
                memory_max_mb: 3072,
                startup_preset: StartupPreset::Balanced,
                jvm_args: Vec::new(),
                expected_updated_at_epoch_ms: updated_a,
                user_confirmed: true,
            },
            &pm,
        )
        .unwrap();

        let snap_a =
            get_instance_lifecycle_snapshot_in_dir(&base, &id_a, Some(21), &pm, Some(&dm)).unwrap();
        assert!(snap_a.process_running);
        assert_eq!(snap_a.readiness_state, ServerReadinessState::Ready);
        assert!(snap_a.restart_required);
        assert!(snap_a
            .restart_required_reason
            .as_deref()
            .unwrap_or("")
            .contains("1024 MB -> 1536 MB"));

        pm.shutdown_all_on_exit();
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn stage10_1_cloning_and_dropping_process_manager_handle_does_not_trigger_shutdown() {
        let pm = ServerProcessManager::default();
        let entry_id = "inst_195a_001_0091".to_string();
        {
            let mut guard = pm.inner.lock().unwrap();
            guard.processes.insert(
                entry_id.clone(),
                ManagedProcessEntry {
                    run_id: 77,
                    instance_id: entry_id.clone(),
                    status: InstanceLifecycleState::Running,
                    readiness_state: ServerReadinessState::Ready,
                    readiness_timed_out: false,
                    ready_at_epoch_ms: Some(current_epoch_ms()),
                    unexpected_exit: false,
                    pid: Some(12345),
                    started_at_epoch_ms: current_epoch_ms(),
                    launched_at_instant: Instant::now(),
                    stop_requested_at: None,
                    stop_timed_out: false,
                    force_killed: false,
                    intentional_shutdown: false,
                    reaped_by_shutdown: false,
                    last_exit_code: None,
                    last_error: None,
                    launched_memory_min_mb: 1024,
                    launched_memory_max_mb: 2048,
                    launched_startup_preset: StartupPreset::Conservative,
                    launched_jvm_args: Vec::new(),
                    effective_launch_args: Vec::new(),
                    launch_java_preflight: JavaPreflightReport {
                        valid: true,
                        compatible: true,
                        required_minimum_java: Some(21),
                        documented_recommended_java: Some(21),
                        selected_java_major: Some(21),
                        selected_java_path: Some("java".to_string()),
                        detected_actual_major: Some(21),
                        summary: "ok".to_string(),
                        guidance: None,
                    },
                    launch_jar_name: "paper.jar".to_string(),
                    child: Arc::new(Mutex::new(None)),
                    stdin: Arc::new(Mutex::new(None)),
                    console: VecDeque::new(),
                    next_seq: 0,
                },
            );
        }

        // Simulate spawn_blocking command cloning and dropping ServerProcessManager repeatedly.
        for _ in 0..5 {
            let cloned = pm.clone();
            assert!(cloned.is_instance_active(&entry_id));
            drop(cloned);
        }

        // Original handle must NOT be in shutting_down mode and active entry must remain untouched.
        let guard = pm.inner.lock().unwrap();
        assert!(!guard.shutting_down);
        let entry = guard.processes.get(&entry_id).unwrap();
        assert_eq!(entry.status, InstanceLifecycleState::Running);
        assert_eq!(entry.readiness_state, ServerReadinessState::Ready);
        assert!(!entry.intentional_shutdown);
    }

    #[test]
    fn stage10_1_stale_run_id_updates_are_rejected_and_late_readiness_after_timeout_succeeds() {
        let pm = ServerProcessManager::default();
        let entry_id = "inst_195a_001_0092".to_string();
        {
            let mut guard = pm.inner.lock().unwrap();
            guard.processes.insert(
                entry_id.clone(),
                ManagedProcessEntry {
                    run_id: 200,
                    instance_id: entry_id.clone(),
                    status: InstanceLifecycleState::Starting,
                    readiness_state: ServerReadinessState::UnknownTimedOut,
                    readiness_timed_out: true,
                    ready_at_epoch_ms: None,
                    unexpected_exit: false,
                    pid: Some(54321),
                    started_at_epoch_ms: current_epoch_ms(),
                    launched_at_instant: Instant::now(),
                    stop_requested_at: None,
                    stop_timed_out: false,
                    force_killed: false,
                    intentional_shutdown: false,
                    reaped_by_shutdown: false,
                    last_exit_code: None,
                    last_error: None,
                    launched_memory_min_mb: 1024,
                    launched_memory_max_mb: 2048,
                    launched_startup_preset: StartupPreset::Conservative,
                    launched_jvm_args: Vec::new(),
                    effective_launch_args: Vec::new(),
                    launch_java_preflight: JavaPreflightReport {
                        valid: true,
                        compatible: true,
                        required_minimum_java: Some(21),
                        documented_recommended_java: Some(21),
                        selected_java_major: Some(21),
                        selected_java_path: Some("java".to_string()),
                        detected_actual_major: Some(21),
                        summary: "ok".to_string(),
                        guidance: None,
                    },
                    launch_jar_name: "paper.jar".to_string(),
                    child: Arc::new(Mutex::new(None)),
                    stdin: Arc::new(Mutex::new(None)),
                    console: VecDeque::new(),
                    next_seq: 0,
                },
            );
        }

        // Stale run_id (199) cannot append console lines or trigger readiness on run 200.
        let stale_transition = ServerProcessManager::push_console_line_with_truncation(
            &pm.inner,
            &entry_id,
            ConsoleStreamKind::Stdout,
            "[12:00:00 INFO]: Done (1.0s)! For help, type \"help\"",
            false,
            Some(199),
        );
        assert!(!stale_transition);
        {
            let guard = pm.inner.lock().unwrap();
            let entry = guard.processes.get(&entry_id).unwrap();
            assert_eq!(entry.console.len(), 0);
            assert_eq!(entry.status, InstanceLifecycleState::Starting);
            assert_eq!(entry.readiness_state, ServerReadinessState::UnknownTimedOut);
        }

        // Late valid readiness line for matching run_id (200) transitions UnknownTimedOut -> Ready atomically.
        let valid_transition = ServerProcessManager::push_console_line_with_truncation(
            &pm.inner,
            &entry_id,
            ConsoleStreamKind::Stdout,
            "[12:02:10 INFO]: Done (130.4s)! For help, type \"help\"",
            false,
            Some(200),
        );
        assert!(valid_transition);
        let guard = pm.inner.lock().unwrap();
        let entry = guard.processes.get(&entry_id).unwrap();
        assert_eq!(entry.console.len(), 1);
        assert_eq!(entry.status, InstanceLifecycleState::Running);
        assert_eq!(entry.readiness_state, ServerReadinessState::Ready);
        assert!(!entry.readiness_timed_out);
        assert!(entry.ready_at_epoch_ms.is_some());
    }
}
