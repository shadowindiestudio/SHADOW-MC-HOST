use crate::error::{AppError, AppResult};
use crate::java_detection::{
    inspect_single_executable_path, scan_java_installations_with_managed_root, JavaInstallation,
    JavaScanReport, JavaValidationStatus,
};
use crate::prerequisites::{
    is_guided_java_install_supported, ActiveJavaInstallStage, JavaInstallSummaryHint,
    ADOPTIUM_RELEASES_URL,
};
use reqwest::redirect;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use zip::ZipArchive;

pub const APPROVED_JAVA_MAJORS: [u32; 5] = [8, 11, 17, 21, 25];
pub const MAX_JAVA_DOWNLOAD_BYTES: u64 = 350 * 1024 * 1024;
pub const MAX_EXTRACTED_BYTES: u64 = 900 * 1024 * 1024;
pub const MAX_EXTRACTED_FILES: usize = 15_000;
const METADATA_TIMEOUT: Duration = Duration::from_secs(12);
const DOWNLOAD_CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const DOWNLOAD_TOTAL_TIMEOUT: Duration = Duration::from_secs(600);
const MAX_CACHED_PLANS: usize = 16;
pub const STALE_ARTIFACT_MAX_AGE: Duration = Duration::from_secs(60 * 60);

const APPROVED_DOWNLOAD_HOSTS: &[&str] = &[
    "api.adoptium.net",
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "github-releases.githubusercontent.com",
];

static OPERATION_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum JavaInstallPhase {
    Idle,
    Downloading,
    VerifyingArchive,
    Installing,
    VerifyingRuntime,
    CompletedVerified,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct JavaInstallPlan {
    pub plan_id: String,
    pub major_version: u32,
    pub release_name: String,
    pub semver: String,
    pub publisher: String,
    pub image_type: String,
    pub architecture: String,
    pub official_source_name: String,
    pub api_endpoint: String,
    pub download_url: String,
    pub package_file_name: String,
    pub download_size_bytes: u64,
    pub sha256: String,
    pub destination_directory: String,
    pub install_scope: String,
    pub requires_admin: bool,
    pub existing_install_preserved: bool,
    pub changes_summary: Vec<String>,
    pub manual_fallback_url: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct JavaInstallOptionsReport {
    pub checked_at_epoch_ms: u64,
    pub host_os: String,
    pub host_arch: String,
    pub target_major_version: u32,
    pub guided_supported: bool,
    pub plan: Option<JavaInstallPlan>,
    pub unavailable_reason: Option<String>,
    pub manual_instructions_url: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct JavaInstallJobStatus {
    pub operation_id: String,
    pub plan_id: String,
    pub major_version: u32,
    pub phase: JavaInstallPhase,
    pub bytes_downloaded: u64,
    pub total_bytes: Option<u64>,
    pub message: String,
    pub destination_directory: String,
    pub verified_installation: Option<JavaInstallation>,
    pub updated_scan_report: Option<JavaScanReport>,
    pub error_detail: Option<String>,
    pub updated_at_epoch_ms: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GetJavaInstallOptionsInput {
    pub target_major_version: u32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StartJavaInstallInput {
    pub plan_id: String,
    pub user_confirmed: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OperationIdInput {
    pub operation_id: String,
}

#[derive(Debug, Deserialize)]
struct AdoptiumAssetRecord {
    binary: Option<AdoptiumBinary>,
    release_name: Option<String>,
    version: Option<AdoptiumVersion>,
}

#[derive(Debug, Deserialize)]
struct AdoptiumBinary {
    architecture: Option<String>,
    image_type: Option<String>,
    os: Option<String>,
    package: Option<AdoptiumPackage>,
}

#[derive(Debug, Deserialize)]
struct AdoptiumPackage {
    checksum: Option<String>,
    link: Option<String>,
    name: Option<String>,
    size: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct AdoptiumVersion {
    semver: Option<String>,
    openjdk_version: Option<String>,
}

#[derive(Debug)]
struct StoredInstallPlan {
    plan: JavaInstallPlan,
    managed_java_root: PathBuf,
    temp_root: PathBuf,
}

#[derive(Debug)]
struct ActiveOperationRecord {
    status: JavaInstallJobStatus,
    cancel_flag: Arc<AtomicBool>,
}

#[derive(Debug, Default)]
struct ManagerInner {
    plans: HashMap<String, StoredInstallPlan>,
    plan_order: Vec<String>,
    current_job: Option<ActiveOperationRecord>,
}

pub struct JavaInstallManager {
    inner: Arc<Mutex<ManagerInner>>,
    metadata_client: reqwest::Client,
    download_client: reqwest::Client,
}

impl Default for JavaInstallManager {
    fn default() -> Self {
        let user_agent = concat!(
            "SHADOW-MC-HOST/",
            env!("CARGO_PKG_VERSION"),
            " (https://github.com/shadowmchost/shadow-mc-host)"
        );

        let metadata_client = reqwest::Client::builder()
            .user_agent(user_agent)
            .connect_timeout(Duration::from_secs(6))
            .timeout(METADATA_TIMEOUT)
            .redirect(build_approved_redirect_policy())
            .build()
            .expect("build Adoptium metadata HTTP client");

        let download_client = reqwest::Client::builder()
            .user_agent(user_agent)
            .connect_timeout(DOWNLOAD_CONNECT_TIMEOUT)
            .timeout(DOWNLOAD_TOTAL_TIMEOUT)
            .redirect(build_approved_redirect_policy())
            .build()
            .expect("build Adoptium download HTTP client");

        Self {
            inner: Arc::new(Mutex::new(ManagerInner::default())),
            metadata_client,
            download_client,
        }
    }
}

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

fn next_unique_id(prefix: &str) -> String {
    let seq = OPERATION_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!(
        "{prefix}_{:x}_{:x}_{seq:04x}",
        current_epoch_ms(),
        std::process::id()
    )
}

pub fn validate_target_java_major(major: u32) -> AppResult<u32> {
    if APPROVED_JAVA_MAJORS.contains(&major) {
        Ok(major)
    } else {
        Err(AppError::InvalidInput(format!(
            "Unsupported Java feature version {major}. Supported guided LTS/official targets are: 8, 11, 17, 21, 25."
        )))
    }
}

pub fn validate_approved_https_url(raw_url: &str) -> AppResult<reqwest::Url> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() || trimmed.len() > 1024 {
        return Err(AppError::InvalidInput("Download URL is empty or too long.".to_string()));
    }
    let parsed = reqwest::Url::parse(trimmed)
        .map_err(|_| AppError::InvalidInput("Download URL is malformed.".to_string()))?;
    validate_parsed_approved_url(&parsed)?;
    Ok(parsed)
}

fn validate_parsed_approved_url(url: &reqwest::Url) -> AppResult<()> {
    if url.scheme() != "https" {
        return Err(AppError::InvalidInput(
            "Refused non-HTTPS download URL.".to_string(),
        ));
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(AppError::InvalidInput(
            "Refused download URL containing embedded credentials.".to_string(),
        ));
    }
    if let Some(port) = url.port() {
        if port != 443 {
            return Err(AppError::InvalidInput(
                "Refused download URL with non-standard HTTPS port.".to_string(),
            ));
        }
    }
    let Some(host) = url.host_str() else {
        return Err(AppError::InvalidInput(
            "Download URL is missing a hostname.".to_string(),
        ));
    };
    let host_lower = host.to_ascii_lowercase();
    if !APPROVED_DOWNLOAD_HOSTS.iter().any(|allowed| *allowed == host_lower) {
        return Err(AppError::InvalidInput(format!(
            "Refused unapproved download host '{host_lower}'."
        )));
    }
    Ok(())
}

fn build_approved_redirect_policy() -> redirect::Policy {
    redirect::Policy::custom(|attempt| {
        if attempt.previous().len() >= 5 {
            return attempt.error("Too many HTTP redirects while downloading runtime.");
        }
        if let Err(err) = validate_parsed_approved_url(attempt.url()) {
            return attempt.error(err.to_string());
        }
        attempt.follow()
    })
}

pub fn validate_sha256_hex(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim().to_ascii_lowercase();
    if trimmed.len() != 64 || !trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(AppError::ApiResponse(
            "Official release metadata is missing a valid 64-character SHA-256 checksum."
                .to_string(),
        ));
    }
    Ok(trimmed)
}

pub fn validate_package_zip_filename(name: &str) -> AppResult<String> {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
        || !trimmed.to_ascii_lowercase().ends_with(".zip")
    {
        return Err(AppError::ApiResponse(
            "Official release package must be a safe .zip archive filename.".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

pub fn validate_destination_under_managed_root(
    managed_root: &Path,
    dirname: &str,
) -> AppResult<PathBuf> {
    if dirname.is_empty()
        || dirname.len() > 80
        || dirname == "."
        || dirname == ".."
        || dirname.starts_with('.')
        || dirname.contains('/')
        || dirname.contains('\\')
        || !dirname
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(AppError::InvalidInput(
            "Installation directory name contains invalid or unsafe characters.".to_string(),
        ));
    }

    let candidate = managed_root.join(dirname);
    if candidate.parent() != Some(managed_root) {
        return Err(AppError::InvalidInput(
            "Installation destination escaped application-managed Java directory.".to_string(),
        ));
    }
    for comp in candidate.components() {
        if matches!(comp, Component::ParentDir) {
            return Err(AppError::InvalidInput(
                "Path traversal is not permitted in installation destination.".to_string(),
            ));
        }
    }
    Ok(candidate)
}

pub fn resolve_managed_java_root(base_data_dir: &Path) -> PathBuf {
    base_data_dir.join("runtimes").join("java")
}

pub fn resolve_temp_download_root(base_data_dir: &Path) -> PathBuf {
    base_data_dir.join("tmp")
}

pub fn is_symlink_or_reparse_point(meta: &fs::Metadata) -> bool {
    if meta.file_type().is_symlink() {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;
        if (meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0 {
            return true;
        }
    }
    false
}

pub fn validate_directory_chain_no_symlinks(target_dir: &Path) -> AppResult<()> {
    let mut accum = PathBuf::new();
    for comp in target_dir.components() {
        accum.push(comp.as_os_str());
        if matches!(comp, Component::Prefix(_) | Component::RootDir) {
            continue;
        }
        match fs::symlink_metadata(&accum) {
            Ok(meta) => {
                if is_symlink_or_reparse_point(&meta) {
                    return Err(AppError::InvalidInput(format!(
                        "Refused unsafe symbolic link or reparse point in path: {}",
                        accum.display()
                    )));
                }
                if !meta.is_dir() {
                    return Err(AppError::InvalidInput(format!(
                        "Expected directory but found non-directory path: {}",
                        accum.display()
                    )));
                }
            }
            Err(err) if err.kind() == io::ErrorKind::NotFound => {
                // Path does not exist yet; remaining segments will be created cleanly.
                break;
            }
            Err(err) => {
                return Err(AppError::Internal(format!(
                    "Could not inspect directory path '{}': {err}",
                    accum.display()
                )));
            }
        }
    }
    Ok(())
}

pub(crate) fn verify_subtree_has_no_symlinks(root: &Path) -> AppResult<()> {
    let meta = fs::symlink_metadata(root).map_err(|err| {
        AppError::Internal(format!(
            "Failed inspecting directory '{}': {err}",
            root.display()
        ))
    })?;
    if is_symlink_or_reparse_point(&meta) {
        return Err(AppError::InvalidInput(format!(
            "Refused symbolic link or reparse point inside '{}'.",
            root.display()
        )));
    }
    if meta.is_dir() {
        let entries = fs::read_dir(root).map_err(|err| {
            AppError::Internal(format!(
                "Failed reading directory '{}': {err}",
                root.display()
            ))
        })?;
        for entry_res in entries {
            let entry = entry_res.map_err(|err| {
                AppError::Internal(format!(
                    "Failed iterating directory '{}': {err}",
                    root.display()
                ))
            })?;
            verify_subtree_has_no_symlinks(&entry.path())?;
        }
    }
    Ok(())
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ArtifactCleanupReport {
    pub removed_paths: Vec<PathBuf>,
    pub errors: Vec<String>,
}

fn is_older_than_threshold(meta: &fs::Metadata, now: SystemTime, max_age: Duration) -> bool {
    let Ok(modified) = meta.modified() else {
        return false;
    };
    match now.duration_since(modified) {
        Ok(elapsed) => elapsed >= max_age,
        Err(_) => false,
    }
}

/// Conservatively sweeps stale `java_install_*.zip.part` files and `.staging_*` directories.
/// Never follows symlinks/reparse points, never touches active operation artifacts, and reports
/// partial failures explicitly rather than claiming cleanup succeeded.
pub fn cleanup_stale_java_install_artifacts(
    managed_java_root: &Path,
    temp_root: &Path,
    active_operation_id: Option<&str>,
    max_age: Duration,
) -> AppResult<ArtifactCleanupReport> {
    let mut report = ArtifactCleanupReport::default();
    let now = SystemTime::now();
    let active_part_name = active_operation_id.map(|id| format!("java_install_{id}.zip.part"));

    if fs::symlink_metadata(temp_root).is_ok() {
        validate_directory_chain_no_symlinks(temp_root)?;
        match fs::read_dir(temp_root) {
            Ok(entries) => {
                for entry_res in entries {
                    let Ok(entry) = entry_res else {
                        report
                            .errors
                            .push("Failed reading an entry in temporary download directory.".to_string());
                        continue;
                    };
                    let path = entry.path();
                    let name = entry.file_name().to_string_lossy().to_string();
                    if !name.starts_with("java_install_") || !name.ends_with(".zip.part") {
                        continue;
                    }
                    if active_part_name.as_deref() == Some(name.as_str()) {
                        continue;
                    }
                    let Ok(meta) = fs::symlink_metadata(&path) else {
                        report
                            .errors
                            .push(format!("Could not inspect stale temporary file '{name}'."));
                        continue;
                    };
                    if is_symlink_or_reparse_point(&meta) {
                        report.errors.push(format!(
                            "Skipped symbolic link or reparse point in temp directory: {name}"
                        ));
                        continue;
                    }
                    if !meta.is_file() || !is_older_than_threshold(&meta, now, max_age) {
                        continue;
                    }
                    match fs::remove_file(&path) {
                        Ok(()) => report.removed_paths.push(path),
                        Err(err) => report.errors.push(format!(
                            "Failed removing stale temporary download '{name}': {err}"
                        )),
                    }
                }
            }
            Err(err) => {
                report.errors.push(format!(
                    "Could not scan temporary download directory: {err}"
                ));
            }
        }
    }

    if fs::symlink_metadata(managed_java_root).is_ok() {
        validate_directory_chain_no_symlinks(managed_java_root)?;
        match fs::read_dir(managed_java_root) {
            Ok(entries) => {
                for entry_res in entries {
                    let Ok(entry) = entry_res else {
                        report.errors.push(
                            "Failed reading an entry in managed Java directory.".to_string(),
                        );
                        continue;
                    };
                    let path = entry.path();
                    let name = entry.file_name().to_string_lossy().to_string();
                    if !name.starts_with(".staging_") {
                        continue;
                    }
                    let Ok(meta) = fs::symlink_metadata(&path) else {
                        report.errors.push(format!(
                            "Could not inspect stale staging folder '{name}'."
                        ));
                        continue;
                    };
                    if is_symlink_or_reparse_point(&meta) {
                        report.errors.push(format!(
                            "Skipped symbolic link or reparse point staging path: {name}"
                        ));
                        continue;
                    }
                    if !meta.is_dir() || !is_older_than_threshold(&meta, now, max_age) {
                        continue;
                    }
                    if let Err(err) = verify_subtree_has_no_symlinks(&path) {
                        report
                            .errors
                            .push(format!("Skipped unsafe staging folder '{name}': {err}"));
                        continue;
                    }
                    match fs::remove_dir_all(&path) {
                        Ok(()) => report.removed_paths.push(path),
                        Err(err) => report.errors.push(format!(
                            "Failed removing stale staging directory '{name}': {err}"
                        )),
                    }
                }
            }
            Err(err) => {
                report.errors.push(format!(
                    "Could not scan managed Java directory: {err}"
                ));
            }
        }
    }

    Ok(report)
}

fn choose_non_overwriting_destination(
    managed_root: &Path,
    major_version: u32,
    arch_label: &str,
) -> AppResult<PathBuf> {
    let base_name = format!("temurin-{major_version}-jre-{arch_label}");
    let first = validate_destination_under_managed_root(managed_root, &base_name)?;
    if fs::symlink_metadata(&first).is_err() {
        return Ok(first);
    }
    for index in 2..=100 {
        let numbered = format!("{base_name}-{index}");
        let candidate = validate_destination_under_managed_root(managed_root, &numbered)?;
        if fs::symlink_metadata(&candidate).is_err() {
            return Ok(candidate);
        }
    }
    Err(AppError::Internal(
        "Could not allocate a non-overlapping folder inside managed Java runtimes.".to_string(),
    ))
}

fn adoptium_arch_for_host(host_arch: &str) -> Option<&'static str> {
    match host_arch {
        "x86_64" => Some("x64"),
        "aarch64" => Some("aarch64"),
        _ => None,
    }
}

pub fn parse_adoptium_assets_response(
    json_body: &str,
    major_version: u32,
    expected_arch: &str,
    api_endpoint: &str,
    managed_java_root: &Path,
) -> AppResult<JavaInstallPlan> {
    let records: Vec<AdoptiumAssetRecord> = serde_json::from_str(json_body).map_err(|_| {
        AppError::ApiResponse(
            "Could not parse release metadata returned by Eclipse Adoptium API.".to_string(),
        )
    })?;

    for record in records {
        let Some(binary) = record.binary else {
            continue;
        };
        let os_ok = binary
            .os
            .as_deref()
            .is_some_and(|o| o.eq_ignore_ascii_case("windows"));
        let arch_ok = binary
            .architecture
            .as_deref()
            .is_some_and(|a| a.eq_ignore_ascii_case(expected_arch));
        let image_ok = binary
            .image_type
            .as_deref()
            .is_some_and(|t| t.eq_ignore_ascii_case("jre"));

        if !os_ok || !arch_ok || !image_ok {
            continue;
        }

        let Some(pkg) = binary.package else {
            continue;
        };
        let Some(raw_link) = pkg.link.as_deref() else {
            continue;
        };
        let Some(raw_name) = pkg.name.as_deref() else {
            continue;
        };
        let Some(raw_checksum) = pkg.checksum.as_deref() else {
            continue;
        };
        let Some(size) = pkg.size else {
            continue;
        };

        if size == 0 || size > MAX_JAVA_DOWNLOAD_BYTES {
            return Err(AppError::ApiResponse(format!(
                "Release package size ({size} bytes) exceeds allowed safety limits."
            )));
        }

        let parsed_url = validate_approved_https_url(raw_link)?;
        let file_name = validate_package_zip_filename(raw_name)?;
        let sha256 = validate_sha256_hex(raw_checksum)?;
        let dest_dir =
            choose_non_overwriting_destination(managed_java_root, major_version, expected_arch)?;

        let release_name = record
            .release_name
            .unwrap_or_else(|| format!("temurin-{major_version}"));
        let semver = record
            .version
            .and_then(|v| v.semver.or(v.openjdk_version))
            .unwrap_or_else(|| format!("{major_version}"));

        let plan_id = next_unique_id("plan");
        let dest_display = dest_dir.to_string_lossy().to_string();

        return Ok(JavaInstallPlan {
            plan_id,
            major_version,
            release_name,
            semver,
            publisher: "Eclipse Adoptium (Temurin)".to_string(),
            image_type: "JRE".to_string(),
            architecture: expected_arch.to_string(),
            official_source_name: "Eclipse Adoptium API v3".to_string(),
            api_endpoint: api_endpoint.to_string(),
            download_url: parsed_url.to_string(),
            package_file_name: file_name,
            download_size_bytes: size,
            sha256,
            destination_directory: dest_display.clone(),
            install_scope: "application_managed".to_string(),
            requires_admin: false,
            existing_install_preserved: true,
            changes_summary: vec![
                format!(
                    "Downloads Eclipse Adoptium Temurin Java {major_version} JRE (.zip) over HTTPS."
                ),
                "Verifies downloaded archive against Adoptium's published SHA-256 checksum before extraction."
                    .to_string(),
                format!("Extracts runtime strictly inside: {dest_display}"),
                "Does NOT modify Windows system PATH, JAVA_HOME, registry entries, or existing Java installations."
                    .to_string(),
                "Runs read-only `java.exe -version` validation before reporting Java as Ready."
                    .to_string(),
            ],
            manual_fallback_url: ADOPTIUM_RELEASES_URL.to_string(),
        });
    }

    Err(AppError::ApiResponse(format!(
        "No verified Windows {expected_arch} Temurin Java {major_version} JRE .zip package with a SHA-256 checksum was found."
    )))
}

fn compute_file_sha256_hex(path: &Path) -> io::Result<String> {
    let file = File::open(path)?;
    let mut reader = BufReader::new(file);
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 32 * 1024];
    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

fn find_common_zip_root_prefix(archive: &mut ZipArchive<BufReader<File>>) -> Option<String> {
    let mut common_root: Option<String> = None;
    for i in 0..archive.len() {
        let Ok(file) = archive.by_index(i) else {
            return None;
        };
        let Some(rel) = file.enclosed_name() else {
            return None;
        };
        let mut comps = rel.components();
        let Some(Component::Normal(first)) = comps.next() else {
            return None;
        };
        let first_str = first.to_string_lossy().to_string();
        match &common_root {
            None => common_root = Some(first_str),
            Some(prev) if prev == &first_str => {}
            Some(_) => return None,
        }
    }
    common_root
}

fn validate_windows_safe_zip_segment(segment: &str) -> AppResult<()> {
    if segment.is_empty() || segment == "." || segment == ".." {
        return Err(AppError::ApiResponse(
            "Refused Java archive entry with empty or relative path segment.".to_string(),
        ));
    }
    if segment.chars().any(|c| {
        c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*' | '/' | '\\')
    }) {
        return Err(AppError::ApiResponse(
            "Refused Java archive entry containing Windows-unsafe path characters.".to_string(),
        ));
    }
    if segment.ends_with(' ') || segment.ends_with('.') {
        return Err(AppError::ApiResponse(
            "Refused Java archive entry with trailing space or period ambiguous on Windows."
                .to_string(),
        ));
    }
    let stem = segment.split('.').next().unwrap_or(segment);
    let upper = stem.to_ascii_uppercase();
    let is_reserved_device = matches!(
        upper.as_str(),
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
    );
    if is_reserved_device {
        return Err(AppError::ApiResponse(
            "Refused Java archive entry using a Windows reserved device filename.".to_string(),
        ));
    }
    Ok(())
}

/// Safely extracts a verified `.zip` archive into `staging_dir`, enforcing:
/// - `enclosed_name()` Zip-Slip protection
/// - Symlink entry rejection and safe root validation
/// - Unicode + Windows case-insensitive collision detection and reserved name rejection
/// - Total file count and decompressed byte caps
/// - Cooperative cancellation
pub fn extract_zip_safely(
    zip_path: &Path,
    staging_dir: &Path,
    cancel_flag: &AtomicBool,
) -> AppResult<()> {
    if cancel_flag.load(Ordering::Acquire) {
        return Err(AppError::Internal("CANCELLED_BY_USER".to_string()));
    }

    validate_directory_chain_no_symlinks(staging_dir)?;
    fs::create_dir_all(staging_dir).map_err(|err| {
        AppError::Internal(format!("Could not prepare staging directory: {err}"))
    })?;

    let file = File::open(zip_path)
        .map_err(|err| AppError::Internal(format!("Could not open downloaded archive: {err}")))?;
    let mut archive = ZipArchive::new(BufReader::new(file)).map_err(|_| {
        AppError::ApiResponse(
            "Downloaded file is not a valid ZIP archive and cannot be extracted.".to_string(),
        )
    })?;

    if archive.len() > MAX_EXTRACTED_FILES {
        return Err(AppError::ApiResponse(
            "Archive contains more entries than the safety limit allows.".to_string(),
        ));
    }

    let common_prefix = find_common_zip_root_prefix(&mut archive);
    let mut total_extracted: u64 = 0;
    let mut seen_entries: HashMap<String, (String, bool)> = HashMap::new();

    for i in 0..archive.len() {
        if cancel_flag.load(Ordering::Acquire) {
            return Err(AppError::Internal("CANCELLED_BY_USER".to_string()));
        }

        let entry = archive.by_index(i).map_err(|_| {
            AppError::ApiResponse("Failed reading an entry from the Java archive.".to_string())
        })?;

        if entry
            .unix_mode()
            .is_some_and(|mode| (mode & 0o170000) == 0o120000)
        {
            return Err(AppError::ApiResponse(
                "Refused Java archive containing symbolic link entries.".to_string(),
            ));
        }

        let Some(enclosed) = entry.enclosed_name() else {
            return Err(AppError::ApiResponse(
                "Refused Java archive containing unsafe path traversal entries.".to_string(),
            ));
        };

        let rel_path = match &common_prefix {
            Some(prefix) => enclosed
                .strip_prefix(prefix)
                .unwrap_or(&enclosed)
                .to_path_buf(),
            None => enclosed,
        };

        if rel_path.as_os_str().is_empty() {
            continue;
        }

        let mut normalized_parts: Vec<String> = Vec::new();
        for comp in rel_path.components() {
            let Component::Normal(segment) = comp else {
                return Err(AppError::ApiResponse(
                    "Refused Java archive entry with non-normal path component.".to_string(),
                ));
            };
            let segment_str = segment.to_string_lossy().to_string();
            validate_windows_safe_zip_segment(&segment_str)?;
            normalized_parts.push(segment_str);
        }

        let exact_rel = normalized_parts.join("/");
        let unicode_lower_rel = exact_rel.to_lowercase();
        let entry_is_dir = entry.is_dir();
        if let Some((prev_exact, prev_is_dir)) = seen_entries.get(&unicode_lower_rel) {
            if prev_exact != &exact_rel || !*prev_is_dir || !entry_is_dir {
                return Err(AppError::ApiResponse(
                    "Refused Java archive containing duplicate or Windows case-colliding path entries."
                        .to_string(),
                ));
            }
            continue;
        }
        seen_entries.insert(unicode_lower_rel, (exact_rel, entry_is_dir));

        let target_path = staging_dir.join(&rel_path);
        if !target_path.starts_with(staging_dir) {
            return Err(AppError::ApiResponse(
                "Refused archive entry targeting outside staging directory.".to_string(),
            ));
        }

        if entry_is_dir {
            fs::create_dir_all(&target_path).map_err(|err| {
                AppError::Internal(format!("Failed creating runtime directory: {err}"))
            })?;
            continue;
        }

        if let Some(parent) = target_path.parent() {
            fs::create_dir_all(parent).map_err(|err| {
                AppError::Internal(format!("Failed preparing parent runtime folder: {err}"))
            })?;
        }

        let remaining_budget = MAX_EXTRACTED_BYTES.saturating_sub(total_extracted);
        let mut out_file = BufWriter::new(
            OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&target_path)
                .map_err(|err| {
                    AppError::Internal(format!("Failed writing extracted runtime file: {err}"))
                })?,
        );

        let mut bounded_reader = entry.take(remaining_budget.saturating_add(1));
        let copied = io::copy(&mut bounded_reader, &mut out_file).map_err(|err| {
            AppError::Internal(format!("Failed extracting runtime file: {err}"))
        })?;
        out_file.flush().map_err(|err| {
            AppError::Internal(format!("Failed flushing extracted runtime file: {err}"))
        })?;

        #[cfg(unix)]
        if let Some(mode) = entry.unix_mode() {
            if mode & 0o111 != 0 {
                use std::os::unix::fs::PermissionsExt;
                let _ = fs::set_permissions(&target_path, fs::Permissions::from_mode(mode & 0o755));
            }
        }

        total_extracted = total_extracted.saturating_add(copied);
        if total_extracted > MAX_EXTRACTED_BYTES {
            return Err(AppError::ApiResponse(
                "Extracted runtime size exceeds maximum safety limit; operation aborted."
                    .to_string(),
            ));
        }
    }

    Ok(())
}

fn extract_and_validate_verified_archive_with_inspector(
    archive_path: &Path,
    expected_major_version: u32,
    managed_java_root: &Path,
    dest_dir: &Path,
    cancel_flag: &AtomicBool,
    on_before_runtime_check: impl FnOnce(),
    inspector: impl FnOnce(&Path) -> JavaInstallation,
) -> Result<(JavaInstallation, JavaScanReport), String> {
    if cancel_flag.load(Ordering::Acquire) {
        return Err("CANCELLED_BY_USER".to_string());
    }

    validate_directory_chain_no_symlinks(managed_java_root).map_err(|e| e.to_string())?;
    fs::create_dir_all(managed_java_root)
        .map_err(|e| format!("Could not prepare managed Java directory: {e}"))?;
    validate_directory_chain_no_symlinks(managed_java_root).map_err(|e| e.to_string())?;

    if fs::symlink_metadata(dest_dir).is_ok() {
        return Err(
            "Target Java installation folder already exists and was preserved without overwriting."
                .to_string(),
        );
    }

    let staging_dir = managed_java_root.join(format!(".staging_{}", next_unique_id("stage")));
    let extract_res = extract_zip_safely(archive_path, &staging_dir, cancel_flag);
    if let Err(err) = extract_res {
        let _ = fs::remove_dir_all(&staging_dir);
        return Err(err.to_string());
    }

    if cancel_flag.load(Ordering::Acquire) {
        let _ = fs::remove_dir_all(&staging_dir);
        return Err("CANCELLED_BY_USER".to_string());
    }

    if let Err(err) = fs::rename(&staging_dir, dest_dir) {
        let _ = fs::remove_dir_all(&staging_dir);
        return Err(format!(
            "Failed finalizing managed Java directory: {err}"
        ));
    }

    on_before_runtime_check();

    let exe_name = if cfg!(windows) { "java.exe" } else { "java" };
    let exe_path = dest_dir.join("bin").join(exe_name);
    let inspected = inspector(&exe_path);

    if cancel_flag.load(Ordering::Acquire) {
        let _ = fs::remove_dir_all(dest_dir);
        return Err("CANCELLED_BY_USER".to_string());
    }

    if inspected.validation_status != JavaValidationStatus::DetectedValid {
        let _ = fs::remove_dir_all(dest_dir);
        return Err(inspected.diagnostic_message.unwrap_or_else(|| {
            "Extracted Java executable failed post-install validation and was removed."
                .to_string()
        }));
    }

    if inspected.major_version != Some(expected_major_version) {
        let _ = fs::remove_dir_all(dest_dir);
        return Err(format!(
            "Extracted Java reported version {:?} instead of expected Java {}. Unverified runtime was removed.",
            inspected.major_version, expected_major_version
        ));
    }

    if cancel_flag.load(Ordering::Acquire) {
        let _ = fs::remove_dir_all(dest_dir);
        return Err("CANCELLED_BY_USER".to_string());
    }

    let scan_report = scan_java_installations_with_managed_root(Some(managed_java_root));
    Ok((inspected, scan_report))
}

fn extract_and_validate_verified_archive(
    archive_path: &Path,
    expected_major_version: u32,
    managed_java_root: &Path,
    dest_dir: &Path,
    cancel_flag: &AtomicBool,
    on_before_runtime_check: impl FnOnce(),
) -> Result<(JavaInstallation, JavaScanReport), String> {
    extract_and_validate_verified_archive_with_inspector(
        archive_path,
        expected_major_version,
        managed_java_root,
        dest_dir,
        cancel_flag,
        on_before_runtime_check,
        |exe| inspect_single_executable_path(exe, "App-Managed Java Runtime"),
    )
}

/// Verifies checksum of `archive_path`, safely extracts to staging, atomically moves into
/// `dest_dir`, and executes `java -version` validation before reporting success.
pub fn verify_extract_and_validate_java_archive(
    archive_path: &Path,
    expected_sha256: &str,
    expected_major_version: u32,
    managed_java_root: &Path,
    dest_dir: &Path,
    cancel_flag: &AtomicBool,
) -> Result<(JavaInstallation, JavaScanReport), String> {
    if cancel_flag.load(Ordering::Acquire) {
        return Err("CANCELLED_BY_USER".to_string());
    }

    let expected_hex = validate_sha256_hex(expected_sha256).map_err(|e| e.to_string())?;
    let actual_hex = compute_file_sha256_hex(archive_path)
        .map_err(|e| format!("Failed computing downloaded archive checksum: {e}"))?;

    if actual_hex != expected_hex {
        return Err(
            "Downloaded archive SHA-256 checksum did not match official Adoptium metadata. Extraction was blocked for safety."
                .to_string(),
        );
    }

    extract_and_validate_verified_archive(
        archive_path,
        expected_major_version,
        managed_java_root,
        dest_dir,
        cancel_flag,
        || {},
    )
}

fn is_active_phase(phase: JavaInstallPhase) -> bool {
    matches!(
        phase,
        JavaInstallPhase::Downloading
            | JavaInstallPhase::VerifyingArchive
            | JavaInstallPhase::Installing
            | JavaInstallPhase::VerifyingRuntime
    )
}

impl JavaInstallManager {
    pub fn current_summary_hint(&self) -> Option<JavaInstallSummaryHint> {
        let guard = self
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let job = guard.current_job.as_ref()?;
        let stage = match job.status.phase {
            JavaInstallPhase::Idle | JavaInstallPhase::CompletedVerified => {
                ActiveJavaInstallStage::Idle
            }
            JavaInstallPhase::Downloading => ActiveJavaInstallStage::Downloading,
            JavaInstallPhase::VerifyingArchive => ActiveJavaInstallStage::VerifyingArchive,
            JavaInstallPhase::Installing => ActiveJavaInstallStage::Installing,
            JavaInstallPhase::VerifyingRuntime => ActiveJavaInstallStage::VerifyingRuntime,
            JavaInstallPhase::Failed => ActiveJavaInstallStage::Failed,
            JavaInstallPhase::Cancelled => ActiveJavaInstallStage::Cancelled,
        };
        if stage == ActiveJavaInstallStage::Idle {
            return None;
        }
        Some(JavaInstallSummaryHint {
            stage,
            target_major: Some(job.status.major_version),
            detail: Some(job.status.message.clone()),
        })
    }

    pub async fn fetch_install_options(
        &self,
        base_data_dir: &Path,
        target_major_version: u32,
        host_os: &str,
        host_arch: &str,
    ) -> AppResult<JavaInstallOptionsReport> {
        let major = validate_target_java_major(target_major_version)?;
        let checked_at_epoch_ms = current_epoch_ms();

        if !is_guided_java_install_supported(host_os, host_arch) {
            return Ok(JavaInstallOptionsReport {
                checked_at_epoch_ms,
                host_os: host_os.to_string(),
                host_arch: host_arch.to_string(),
                target_major_version: major,
                guided_supported: false,
                plan: None,
                unavailable_reason: Some(format!(
                    "Guided Windows Java installation is not active on host '{host_os} ({host_arch})'. Use official Adoptium downloads on Windows 10/11 64-bit."
                )),
                manual_instructions_url: ADOPTIUM_RELEASES_URL.to_string(),
            });
        }

        let Some(arch) = adoptium_arch_for_host(host_arch) else {
            return Ok(JavaInstallOptionsReport {
                checked_at_epoch_ms,
                host_os: host_os.to_string(),
                host_arch: host_arch.to_string(),
                target_major_version: major,
                guided_supported: false,
                plan: None,
                unavailable_reason: Some(format!(
                    "No guided Temurin package mapping exists for CPU architecture '{host_arch}'."
                )),
                manual_instructions_url: ADOPTIUM_RELEASES_URL.to_string(),
            });
        };

        let api_endpoint = format!(
            "https://api.adoptium.net/v3/assets/latest/{major}/hotspot?architecture={arch}&image_type=jre&os=windows&vendor=eclipse"
        );
        validate_approved_https_url(&api_endpoint)?;

        let response = self
            .metadata_client
            .get(&api_endpoint)
            .header(reqwest::header::ACCEPT, "application/json")
            .send()
            .await
            .map_err(|err| {
                if err.is_timeout() {
                    AppError::Network("Timed out querying Eclipse Adoptium API.".to_string())
                } else {
                    AppError::Network(
                        "Could not reach Eclipse Adoptium API. Check internet access or download manually."
                            .to_string(),
                    )
                }
            })?;

        if !response.status().is_success() {
            return Ok(JavaInstallOptionsReport {
                checked_at_epoch_ms,
                host_os: host_os.to_string(),
                host_arch: host_arch.to_string(),
                target_major_version: major,
                guided_supported: true,
                plan: None,
                unavailable_reason: Some(format!(
                    "Eclipse Adoptium API returned HTTP {} for Java {major} ({arch}). You can use the official download page manually.",
                    response.status().as_u16()
                )),
                manual_instructions_url: ADOPTIUM_RELEASES_URL.to_string(),
            });
        }

        let body = response.text().await.map_err(|_| {
            AppError::Network("Failed reading Eclipse Adoptium release response.".to_string())
        })?;

        let managed_root = resolve_managed_java_root(base_data_dir);
        let temp_root = resolve_temp_download_root(base_data_dir);
        validate_directory_chain_no_symlinks(&managed_root)?;
        validate_directory_chain_no_symlinks(&temp_root)?;
        let active_op_id = {
            let guard = self
                .inner
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            guard
                .current_job
                .as_ref()
                .filter(|j| is_active_phase(j.status.phase))
                .map(|j| j.status.operation_id.clone())
        };
        let _ = cleanup_stale_java_install_artifacts(
            &managed_root,
            &temp_root,
            active_op_id.as_deref(),
            STALE_ARTIFACT_MAX_AGE,
        )?;

        match parse_adoptium_assets_response(&body, major, arch, &api_endpoint, &managed_root) {
            Ok(plan) => {
                let mut guard = self
                    .inner
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                if guard.plan_order.len() >= MAX_CACHED_PLANS {
                    if let Some(oldest) = guard.plan_order.first().cloned() {
                        guard.plan_order.remove(0);
                        guard.plans.remove(&oldest);
                    }
                }
                let plan_id = plan.plan_id.clone();
                guard.plan_order.push(plan_id.clone());
                guard.plans.insert(
                    plan_id,
                    StoredInstallPlan {
                        plan: plan.clone(),
                        managed_java_root: managed_root,
                        temp_root,
                    },
                );

                Ok(JavaInstallOptionsReport {
                    checked_at_epoch_ms,
                    host_os: host_os.to_string(),
                    host_arch: host_arch.to_string(),
                    target_major_version: major,
                    guided_supported: true,
                    plan: Some(plan),
                    unavailable_reason: None,
                    manual_instructions_url: ADOPTIUM_RELEASES_URL.to_string(),
                })
            }
            Err(err) => Ok(JavaInstallOptionsReport {
                checked_at_epoch_ms,
                host_os: host_os.to_string(),
                host_arch: host_arch.to_string(),
                target_major_version: major,
                guided_supported: true,
                plan: None,
                unavailable_reason: Some(err.to_string()),
                manual_instructions_url: ADOPTIUM_RELEASES_URL.to_string(),
            }),
        }
    }

    pub fn start_install(
        &self,
        input: StartJavaInstallInput,
    ) -> AppResult<JavaInstallJobStatus> {
        if !input.user_confirmed {
            return Err(AppError::InvalidInput(
                "Explicit user confirmation is required before downloading or installing Java."
                    .to_string(),
            ));
        }

        let trimmed_plan_id = input.plan_id.trim();
        if trimmed_plan_id.is_empty() {
            return Err(AppError::InvalidInput(
                "Installation plan identifier is missing.".to_string(),
            ));
        }

        let (plan, managed_java_root, temp_root, initial_status, cancel_flag) = {
            let mut guard = self
                .inner
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());

            if let Some(active) = guard.current_job.as_ref() {
                if is_active_phase(active.status.phase) {
                    return Err(AppError::InvalidInput(
                        "Another Java installation operation is already in progress. Wait for it to finish or cancel it first."
                            .to_string(),
                    ));
                }
            }

            let Some(stored) = guard.plans.get(trimmed_plan_id) else {
                return Err(AppError::InvalidInput(
                    "The requested installation plan was not found or expired. Refresh official release details first."
                        .to_string(),
                ));
            };

            let plan = stored.plan.clone();
            let managed_java_root = stored.managed_java_root.clone();
            let temp_root = stored.temp_root.clone();
            validate_directory_chain_no_symlinks(&managed_java_root)?;
            validate_directory_chain_no_symlinks(&temp_root)?;
            let cleanup_report = cleanup_stale_java_install_artifacts(
                &managed_java_root,
                &temp_root,
                None,
                STALE_ARTIFACT_MAX_AGE,
            )?;
            if !cleanup_report.errors.is_empty() {
                return Err(AppError::Internal(format!(
                    "Could not safely clear stale installation artifacts: {}",
                    cleanup_report.errors.join("; ")
                )));
            }

            let operation_id = next_unique_id("op");
            let cancel_flag = Arc::new(AtomicBool::new(false));
            let initial_status = JavaInstallJobStatus {
                operation_id,
                plan_id: plan.plan_id.clone(),
                major_version: plan.major_version,
                phase: JavaInstallPhase::Downloading,
                bytes_downloaded: 0,
                total_bytes: Some(plan.download_size_bytes),
                message: format!(
                    "Downloading Eclipse Adoptium Temurin Java {} JRE...",
                    plan.major_version
                ),
                destination_directory: plan.destination_directory.clone(),
                verified_installation: None,
                updated_scan_report: None,
                error_detail: None,
                updated_at_epoch_ms: current_epoch_ms(),
            };

            guard.current_job = Some(ActiveOperationRecord {
                status: initial_status.clone(),
                cancel_flag: Arc::clone(&cancel_flag),
            });

            (
                plan,
                managed_java_root,
                temp_root,
                initial_status,
                cancel_flag,
            )
        };

        let inner_arc = Arc::clone(&self.inner);
        let client = self.download_client.clone();
        let operation_id = initial_status.operation_id.clone();

        tauri::async_runtime::spawn(async move {
            run_install_job(
                inner_arc,
                client,
                operation_id,
                plan,
                managed_java_root,
                temp_root,
                cancel_flag,
            )
            .await;
        });

        Ok(initial_status)
    }

    pub fn get_progress(&self, operation_id: Option<&str>) -> AppResult<Option<JavaInstallJobStatus>> {
        let guard = self
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let Some(active) = guard.current_job.as_ref() else {
            return Ok(None);
        };
        if let Some(requested) = operation_id {
            if active.status.operation_id != requested.trim() {
                return Err(AppError::InvalidInput(
                    "Requested Java installation operation ID was not found.".to_string(),
                ));
            }
        }
        Ok(Some(active.status.clone()))
    }

    pub fn cancel_install(&self, operation_id: &str) -> AppResult<JavaInstallJobStatus> {
        let trimmed = operation_id.trim();
        let mut guard = self
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let Some(active) = guard.current_job.as_mut() else {
            return Err(AppError::InvalidInput(
                "No Java installation operation is currently active.".to_string(),
            ));
        };
        if active.status.operation_id != trimmed {
            return Err(AppError::InvalidInput(
                "Requested Java installation operation ID does not match active operation."
                    .to_string(),
            ));
        }
        if is_active_phase(active.status.phase) {
            active.cancel_flag.store(true, Ordering::Release);
            active.status.message =
                "Cancelling Java installation and cleaning up temporary files...".to_string();
            active.status.updated_at_epoch_ms = current_epoch_ms();
        }
        Ok(active.status.clone())
    }

    pub fn reset_finished_state(&self) -> AppResult<()> {
        let mut guard = self
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(active) = guard.current_job.as_ref() {
            if is_active_phase(active.status.phase) {
                return Err(AppError::InvalidInput(
                    "Cannot reset state while a Java installation is actively running."
                        .to_string(),
                ));
            }
        }
        guard.current_job = None;
        Ok(())
    }
}

fn update_job_status(
    inner: &Arc<Mutex<ManagerInner>>,
    operation_id: &str,
    updater: impl FnOnce(&mut JavaInstallJobStatus),
) {
    let mut guard = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(active) = guard.current_job.as_mut() {
        if active.status.operation_id == operation_id {
            updater(&mut active.status);
            active.status.updated_at_epoch_ms = current_epoch_ms();
        }
    }
}

async fn run_install_job(
    inner: Arc<Mutex<ManagerInner>>,
    client: reqwest::Client,
    operation_id: String,
    plan: JavaInstallPlan,
    managed_java_root: PathBuf,
    temp_root: PathBuf,
    cancel_flag: Arc<AtomicBool>,
) {
    if let Err(err) = validate_approved_https_url(&plan.download_url) {
        update_job_status(&inner, &operation_id, |s| {
            s.phase = JavaInstallPhase::Failed;
            s.message = "Download URL failed security validation.".to_string();
            s.error_detail = Some(err.to_string());
        });
        return;
    }

    if let Err(err) = validate_directory_chain_no_symlinks(&temp_root) {
        update_job_status(&inner, &operation_id, |s| {
            s.phase = JavaInstallPhase::Failed;
            s.message = "Temporary download directory failed safety validation.".to_string();
            s.error_detail = Some(err.to_string());
        });
        return;
    }

    if let Err(err) = fs::create_dir_all(&temp_root) {
        update_job_status(&inner, &operation_id, |s| {
            s.phase = JavaInstallPhase::Failed;
            s.message = "Could not create temporary download directory.".to_string();
            s.error_detail = Some(err.to_string());
        });
        return;
    }

    let part_path = temp_root.join(format!("java_install_{operation_id}.zip.part"));

    let download_outcome = stream_download_to_temp(
        &inner,
        &client,
        &operation_id,
        &plan,
        &part_path,
        &cancel_flag,
    )
    .await;

    if let Err(err_msg) = download_outcome {
        let _ = fs::remove_file(&part_path);
        let is_cancel = err_msg == "CANCELLED_BY_USER" || cancel_flag.load(Ordering::Acquire);
        update_job_status(&inner, &operation_id, |s| {
            if is_cancel {
                s.phase = JavaInstallPhase::Cancelled;
                s.message =
                    "Java download cancelled. Temporary files were cleaned up.".to_string();
                s.error_detail = None;
            } else {
                s.phase = JavaInstallPhase::Failed;
                s.message = "Java download failed before verification.".to_string();
                s.error_detail = Some(err_msg);
            }
        });
        return;
    }

    update_job_status(&inner, &operation_id, |s| {
        s.phase = JavaInstallPhase::VerifyingArchive;
        s.message = "Verifying downloaded archive against published SHA-256 checksum...".to_string();
    });

    let dest_dir = PathBuf::from(&plan.destination_directory);
    let expected_sha = plan.sha256.clone();
    let expected_major = plan.major_version;
    let part_for_blocking = part_path.clone();
    let root_for_blocking = managed_java_root.clone();
    let dest_for_blocking = dest_dir.clone();
    let cancel_for_blocking = Arc::clone(&cancel_flag);
    let inner_for_blocking = Arc::clone(&inner);
    let op_for_blocking = operation_id.clone();

    let verify_result = tauri::async_runtime::spawn_blocking(move || {
        // Verify checksum first, then transition to Installing phase before extracting
        let expected_hex = validate_sha256_hex(&expected_sha).map_err(|e| e.to_string())?;
        let actual_hex = compute_file_sha256_hex(&part_for_blocking)
            .map_err(|e| format!("Failed computing archive checksum: {e}"))?;
        if actual_hex != expected_hex {
            return Err(
                "Downloaded archive SHA-256 checksum did not match Eclipse Adoptium metadata. Archive was deleted without extracting."
                    .to_string(),
            );
        }

        if cancel_for_blocking.load(Ordering::Acquire) {
            return Err("CANCELLED_BY_USER".to_string());
        }

        update_job_status(&inner_for_blocking, &op_for_blocking, |s| {
            s.phase = JavaInstallPhase::Installing;
            s.message = "Extracting verified Java archive into application-managed folder..."
                .to_string();
        });

        let inner_clone = Arc::clone(&inner_for_blocking);
        let op_clone = op_for_blocking.clone();
        extract_and_validate_verified_archive(
            &part_for_blocking,
            expected_major,
            &root_for_blocking,
            &dest_for_blocking,
            &cancel_for_blocking,
            move || {
                update_job_status(&inner_clone, &op_clone, |s| {
                    s.phase = JavaInstallPhase::VerifyingRuntime;
                    s.message = "Validating extracted Java executable...".to_string();
                });
            },
        )
    })
    .await;

    let _ = fs::remove_file(&part_path);

    match verify_result {
        Ok(Ok((installed, scan_report))) => {
            let cancelled_at_commit = commit_verified_install_outcome(
                &inner,
                &operation_id,
                plan.major_version,
                &cancel_flag,
                installed,
                scan_report,
            );
            if cancelled_at_commit
                && dest_dir.parent() == Some(managed_java_root.as_path())
                && validate_directory_chain_no_symlinks(&dest_dir).is_ok()
            {
                let _ = fs::remove_dir_all(&dest_dir);
            }
        }
        Ok(Err(err_msg)) => {
            let is_cancel = err_msg == "CANCELLED_BY_USER" || cancel_flag.load(Ordering::Acquire);
            update_job_status(&inner, &operation_id, |s| {
                if is_cancel {
                    s.phase = JavaInstallPhase::Cancelled;
                    s.message =
                        "Java installation cancelled and temporary files were removed."
                            .to_string();
                    s.error_detail = None;
                } else {
                    s.phase = JavaInstallPhase::Failed;
                    s.message = "Java verification or extraction failed.".to_string();
                    s.error_detail = Some(err_msg);
                }
            });
        }
        Err(_) => {
            update_job_status(&inner, &operation_id, |s| {
                s.phase = JavaInstallPhase::Failed;
                s.message = "Background installation task stopped unexpectedly.".to_string();
                s.error_detail = Some(
                    "Internal installation worker did not complete.".to_string(),
                );
            });
        }
    }
}

fn commit_verified_install_outcome(
    inner: &Arc<Mutex<ManagerInner>>,
    operation_id: &str,
    fallback_major: u32,
    cancel_flag: &AtomicBool,
    installed: JavaInstallation,
    scan_report: JavaScanReport,
) -> bool {
    let mut guard = inner
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let is_cancelled = cancel_flag.load(Ordering::Acquire);
    if let Some(active) = guard.current_job.as_mut() {
        if active.status.operation_id == operation_id {
            if is_cancelled {
                active.status.phase = JavaInstallPhase::Cancelled;
                active.status.message =
                    "Java installation cancelled during runtime verification and temporary files were removed."
                        .to_string();
                active.status.verified_installation = None;
                active.status.updated_scan_report = None;
                active.status.error_detail = None;
            } else {
                active.status.phase = JavaInstallPhase::CompletedVerified;
                active.status.message = format!(
                    "Java {} ({}) installed and verified successfully.",
                    installed.major_version.unwrap_or(fallback_major),
                    installed.raw_version.as_deref().unwrap_or("verified")
                );
                active.status.verified_installation = Some(installed);
                active.status.updated_scan_report = Some(scan_report);
                active.status.error_detail = None;
            }
            active.status.updated_at_epoch_ms = current_epoch_ms();
        }
    }
    is_cancelled
}

async fn stream_download_to_temp(
    inner: &Arc<Mutex<ManagerInner>>,
    client: &reqwest::Client,
    operation_id: &str,
    plan: &JavaInstallPlan,
    part_path: &Path,
    cancel_flag: &AtomicBool,
) -> Result<(), String> {
    if cancel_flag.load(Ordering::Acquire) {
        return Err("CANCELLED_BY_USER".to_string());
    }

    let mut response = client
        .get(&plan.download_url)
        .send()
        .await
        .map_err(|err| {
            if err.is_timeout() {
                "Java download timed out before completing.".to_string()
            } else {
                "Network connection failed while starting Java download.".to_string()
            }
        })?;

    if !response.status().is_success() {
        return Err(format!(
            "Official download server returned HTTP {}.",
            response.status().as_u16()
        ));
    }

    if let Some(len) = response.content_length() {
        if len > MAX_JAVA_DOWNLOAD_BYTES {
            return Err("Remote archive size exceeds maximum allowed download limit.".to_string());
        }
    }

    let file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(part_path)
        .map_err(|e| format!("Failed creating temporary download file: {e}"))?;
    let mut writer = BufWriter::new(file);
    let mut downloaded: u64 = 0;

    loop {
        if cancel_flag.load(Ordering::Acquire) {
            return Err("CANCELLED_BY_USER".to_string());
        }

        let maybe_chunk = response
            .chunk()
            .await
            .map_err(|_| "Interrupted while streaming Java archive from official server.".to_string())?;

        let Some(chunk) = maybe_chunk else {
            break;
        };

        downloaded = downloaded.saturating_add(u64::try_from(chunk.len()).unwrap_or(u64::MAX));
        if downloaded > MAX_JAVA_DOWNLOAD_BYTES {
            return Err("Download exceeded maximum allowed file size limit.".to_string());
        }

        writer
            .write_all(&chunk)
            .map_err(|e| format!("Failed writing downloaded bytes to disk: {e}"))?;

        update_job_status(inner, operation_id, |s| {
            s.bytes_downloaded = downloaded;
        });
    }

    writer
        .flush()
        .and_then(|_| writer.into_inner().map_err(|e| e.into_error()).and_then(|f| f.sync_all()))
        .map_err(|e| format!("Failed flushing downloaded archive to disk: {e}"))?;

    if downloaded != plan.download_size_bytes {
        return Err(format!(
            "Download ended early ({downloaded} bytes received, expected {} bytes).",
            plan.download_size_bytes
        ));
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    fn sample_adoptium_json(link: &str, name: &str, checksum: &str, size: u64) -> String {
        format!(
            r#"[
              {{
                "release_name": "jdk-21.0.5+11",
                "version": {{ "semver": "21.0.5+11", "openjdk_version": "21.0.5" }},
                "binary": {{
                  "os": "windows",
                  "architecture": "x64",
                  "image_type": "jre",
                  "package": {{
                    "name": "{name}",
                    "link": "{link}",
                    "checksum": "{checksum}",
                    "size": {size}
                  }}
                }}
              }}
            ]"#
        )
    }

    fn write_test_zip(path: &Path, entries: &[(&str, &[u8])]) -> String {
        let file = File::create(path).expect("create test zip");
        let mut zip = ZipWriter::new(file);
        let options = SimpleFileOptions::default();
        for (name, content) in entries {
            zip.start_file(*name, options).expect("start zip file");
            zip.write_all(content).expect("write zip entry");
        }
        zip.finish().expect("finish zip");
        compute_file_sha256_hex(path).expect("hash zip")
    }

    #[test]
    fn rejects_unapproved_download_sources_and_non_https_urls() {
        assert!(validate_approved_https_url("https://api.adoptium.net/v3/assets").is_ok());
        assert!(validate_approved_https_url("https://github.com/adoptium/temurin21-binaries/releases/download/x/y.zip").is_ok());
        assert!(validate_approved_https_url("http://api.adoptium.net/v3/assets").is_err());
        assert!(validate_approved_https_url("https://evil.example.com/java.zip").is_err());
        assert!(validate_approved_https_url("https://user:pass@github.com/x.zip").is_err());
        assert!(validate_approved_https_url("https://github.com:8443/x.zip").is_err());
    }

    #[test]
    fn rejects_path_traversal_and_invalid_destination_names() {
        let root = PathBuf::from(r"C:\AppData\runtimes\java");
        assert!(validate_destination_under_managed_root(&root, "temurin-21-jre-x64").is_ok());
        assert!(validate_destination_under_managed_root(&root, "../escape").is_err());
        assert!(validate_destination_under_managed_root(&root, "sub/dir").is_err());
        assert!(validate_destination_under_managed_root(&root, r"sub\dir").is_err());
        assert!(validate_destination_under_managed_root(&root, ".hidden").is_err());
    }

    #[test]
    fn rejects_invalid_adoptium_metadata_and_missing_checksums() {
        let root = std::env::temp_dir().join("shadow_mc_host_meta_test");
        let valid_sha = "a".repeat(64);
        let api = "https://api.adoptium.net/v3/assets/latest/21/hotspot";

        // Bad host
        let bad_host_json = sample_adoptium_json(
            "https://untrusted.example.org/temurin.zip",
            "temurin.zip",
            &valid_sha,
            1024,
        );
        assert!(parse_adoptium_assets_response(&bad_host_json, 21, "x64", api, &root).is_err());

        // Bad checksum
        let bad_sha_json = sample_adoptium_json(
            "https://github.com/adoptium/temurin21.zip",
            "temurin21.zip",
            "not-a-sha256",
            1024,
        );
        assert!(parse_adoptium_assets_response(&bad_sha_json, 21, "x64", api, &root).is_err());

        // Valid metadata
        let ok_json = sample_adoptium_json(
            "https://github.com/adoptium/temurin21.zip",
            "OpenJDK21U-jre_x64_windows_hotspot_21.0.5_11.zip",
            &valid_sha,
            42_000_000,
        );
        let plan =
            parse_adoptium_assets_response(&ok_json, 21, "x64", api, &root).expect("valid plan");
        assert_eq!(plan.major_version, 21);
        assert!(!plan.requires_admin);
        assert_eq!(plan.install_scope, "application_managed");
    }

    #[test]
    fn checksum_mismatch_prevents_extraction_and_preserves_existing_installs() {
        let base = std::env::temp_dir().join(format!(
            "shadow_mc_host_sha_mismatch_{}",
            next_unique_id("t")
        ));
        let managed = base.join("runtimes").join("java");
        let existing_dir = managed.join("existing-java");
        fs::create_dir_all(&existing_dir).expect("create existing");
        fs::write(existing_dir.join("marker.txt"), b"keep").expect("write marker");

        let zip_path = base.join("sample.zip");
        let _real_sha = write_test_zip(
            &zip_path,
            &[("jdk-21/bin/java", b"#!/bin/sh\necho 'openjdk version \"21.0.5\"'\n")],
        );
        let wrong_sha = "0".repeat(64);
        let dest = managed.join("temurin-21-jre-x64");
        let cancel = AtomicBool::new(false);

        let res =
            verify_extract_and_validate_java_archive(&zip_path, &wrong_sha, 21, &managed, &dest, &cancel);
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("checksum did not match"));
        assert!(!dest.exists());
        assert!(existing_dir.join("marker.txt").exists());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn cancellation_cleans_up_staging_and_leaves_no_partial_install() {
        let base = std::env::temp_dir().join(format!(
            "shadow_mc_host_cancel_{}",
            next_unique_id("t")
        ));
        let managed = base.join("runtimes").join("java");
        fs::create_dir_all(&managed).expect("create managed");

        let zip_path = base.join("sample.zip");
        let real_sha = write_test_zip(
            &zip_path,
            &[("jdk-21/bin/java", b"dummy")],
        );
        let dest = managed.join("temurin-21-jre-x64");
        let cancel = AtomicBool::new(true);

        let res = verify_extract_and_validate_java_archive(
            &zip_path, &real_sha, 21, &managed, &dest, &cancel,
        );
        assert_eq!(res.unwrap_err(), "CANCELLED_BY_USER");
        assert!(!dest.exists());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn rejects_non_executable_or_wrong_version_post_install_and_cleans_up() {
        let base = std::env::temp_dir().join(format!(
            "shadow_mc_host_invalid_post_{}",
            next_unique_id("t")
        ));
        let managed = base.join("runtimes").join("java");
        let zip_path = base.join("bad_runtime.zip");
        let exe_entry = if cfg!(windows) {
            "jdk-21/bin/java.exe"
        } else {
            "jdk-21/bin/java"
        };
        let real_sha = write_test_zip(&zip_path, &[(exe_entry, b"not an executable binary")]);
        let dest = managed.join("temurin-21-jre-x64");
        let cancel = AtomicBool::new(false);

        let res = verify_extract_and_validate_java_archive(
            &zip_path, &real_sha, 21, &managed, &dest, &cancel,
        );
        assert!(res.is_err());
        assert!(!dest.exists());

        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(unix)]
    #[test]
    fn verifies_valid_extracted_runtime_on_unix_and_adds_to_managed_scan() {
        use std::os::unix::fs::PermissionsExt;

        let base = std::env::temp_dir().join(format!(
            "shadow_mc_host_valid_post_{}",
            next_unique_id("t")
        ));
        let managed = base.join("runtimes").join("java");
        let zip_path = base.join("good_runtime.zip");

        let file = File::create(&zip_path).expect("create zip");
        let mut zip = ZipWriter::new(file);
        let options = SimpleFileOptions::default().unix_permissions(0o755);
        zip.start_file("jdk-21/bin/java", options).expect("start");
        zip.write_all(b"#!/bin/sh\necho 'openjdk version \"21.0.5\" 2024-10-15' >&2\necho 'OpenJDK Runtime Environment Temurin-21.0.5+11' >&2\n")
            .expect("write");
        zip.finish().expect("finish");
        let real_sha = compute_file_sha256_hex(&zip_path).expect("sha");

        let dest = managed.join("temurin-21-jre-x64");
        let cancel = AtomicBool::new(false);
        let (installed, scan) = verify_extract_and_validate_java_archive(
            &zip_path, &real_sha, 21, &managed, &dest, &cancel,
        )
        .expect("verified install");

        // Confirm permissions preserved / executable ran
        let meta = fs::metadata(dest.join("bin").join("java")).expect("meta");
        assert_ne!(meta.permissions().mode() & 0o100, 0);
        assert_eq!(installed.validation_status, JavaValidationStatus::DetectedValid);
        assert_eq!(installed.major_version, Some(21));
        assert!(scan.installations.iter().any(|i| i.executable_path == installed.executable_path));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn manager_refuses_unconfirmed_and_conflicting_operations() {
        let manager = JavaInstallManager::default();
        let unconfirmed = manager.start_install(StartJavaInstallInput {
            plan_id: "plan_1".to_string(),
            user_confirmed: false,
        });
        assert!(unconfirmed.is_err());
        assert!(unconfirmed
            .unwrap_err()
            .to_string()
            .contains("Explicit user confirmation"));

        // Seed an active job directly and confirm duplicate start is refused
        {
            let mut guard = manager.inner.lock().unwrap();
            guard.current_job = Some(ActiveOperationRecord {
                status: JavaInstallJobStatus {
                    operation_id: "op_active".to_string(),
                    plan_id: "plan_1".to_string(),
                    major_version: 21,
                    phase: JavaInstallPhase::Downloading,
                    bytes_downloaded: 100,
                    total_bytes: Some(1000),
                    message: "Downloading".to_string(),
                    destination_directory: r"C:\AppData\runtimes\java\temurin-21".to_string(),
                    verified_installation: None,
                    updated_scan_report: None,
                    error_detail: None,
                    updated_at_epoch_ms: 1,
                },
                cancel_flag: Arc::new(AtomicBool::new(false)),
            });
        }

        let conflict = manager.start_install(StartJavaInstallInput {
            plan_id: "plan_1".to_string(),
            user_confirmed: true,
        });
        assert!(conflict.is_err());
        assert!(conflict
            .unwrap_err()
            .to_string()
            .contains("already in progress"));
    }

    #[test]
    fn rejects_windows_case_colliding_zip_entries() {
        let base = std::env::temp_dir().join(format!(
            "shadow_mc_host_case_collision_{}",
            next_unique_id("t")
        ));
        fs::create_dir_all(&base).expect("create temp base");
        let zip_path = base.join("colliding.zip");
        let staging = base.join("staging");

        let _sha = write_test_zip(
            &zip_path,
            &[
                ("jdk-21/bin/Readme.txt", b"first"),
                ("jdk-21/bin/readme.txt", b"second"),
            ],
        );

        let cancel = AtomicBool::new(false);
        let res = extract_zip_safely(&zip_path, &staging, &cancel);
        assert!(res.is_err());
        assert!(res
            .unwrap_err()
            .to_string()
            .contains("case-colliding"));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn cancellation_during_runtime_verification_removes_new_dest_and_preserves_existing() {
        let base = std::env::temp_dir().join(format!(
            "shadow_mc_host_cancel_verify_{}",
            next_unique_id("t")
        ));
        let managed = base.join("runtimes").join("java");
        let existing = managed.join("existing-user-jdk");
        fs::create_dir_all(&existing).expect("create existing");
        fs::write(existing.join("keep.txt"), b"user-jdk").expect("write existing marker");

        let zip_path = base.join("valid.zip");
        let exe_entry = if cfg!(windows) {
            "jdk-21/bin/java.exe"
        } else {
            "jdk-21/bin/java"
        };
        let _sha = write_test_zip(&zip_path, &[(exe_entry, b"stub")]);
        let dest = managed.join("temurin-21-jre-x64");
        let cancel = AtomicBool::new(false);
        let cancel_ref = &cancel;

        let res = extract_and_validate_verified_archive_with_inspector(
            &zip_path,
            21,
            &managed,
            &dest,
            &cancel,
            || {},
            |exe| {
                // Simulate user clicking Cancel while java -version inspection is executing.
                cancel_ref.store(true, Ordering::Release);
                JavaInstallation {
                    id: "temp".to_string(),
                    executable_path: exe.to_string_lossy().to_string(),
                    discovery_sources: vec!["App-Managed Java Runtime".to_string()],
                    validation_status: JavaValidationStatus::DetectedValid,
                    raw_version: Some("21.0.5".to_string()),
                    major_version: Some(21),
                    vendor: Some("Eclipse Adoptium".to_string()),
                    runtime_name: Some("OpenJDK".to_string()),
                    architecture: Some("64-bit".to_string()),
                    compatibility_status: crate::java_detection::PaperCompatibilityStatus::PendingTargetVersion,
                    compatibility_note: "ok".to_string(),
                    diagnostic_message: None,
                }
            },
        );

        assert_eq!(res.unwrap_err(), "CANCELLED_BY_USER");
        assert!(!dest.exists());
        assert!(existing.join("keep.txt").exists());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn stale_artifact_cleanup_respects_active_age_unrelated_and_unsafe_paths() {
        let base = std::env::temp_dir().join(format!(
            "shadow_mc_host_cleanup_{}",
            next_unique_id("t")
        ));
        let managed = base.join("runtimes").join("java");
        let temp_root = base.join("tmp");
        fs::create_dir_all(&managed).expect("managed");
        fs::create_dir_all(&temp_root).expect("temp");

        let active_part = temp_root.join("java_install_op_active.zip.part");
        let stale_part = temp_root.join("java_install_op_old.zip.part");
        let unrelated_temp = temp_root.join("user_notes.txt");
        fs::write(&active_part, b"active").expect("active part");
        fs::write(&stale_part, b"old").expect("stale part");
        fs::write(&unrelated_temp, b"keep").expect("unrelated");

        let stale_staging = managed.join(".staging_old");
        let real_jdk = managed.join("temurin-21-jre-x64");
        fs::create_dir_all(&stale_staging).expect("staging");
        fs::write(stale_staging.join("partial.txt"), b"x").expect("staging file");
        fs::create_dir_all(&real_jdk).expect("real jdk");
        fs::write(real_jdk.join("release"), b"21").expect("release");

        // Fresh artifacts preserved under 1-hour threshold
        let fresh_report = cleanup_stale_java_install_artifacts(
            &managed,
            &temp_root,
            Some("op_active"),
            Duration::from_secs(3600),
        )
        .expect("fresh sweep");
        assert!(fresh_report.removed_paths.is_empty());
        assert!(stale_part.exists());
        assert!(stale_staging.exists());

        // With 0s threshold (simulating stale files), inactive stale artifacts are removed while active & unrelated remain
        let stale_report = cleanup_stale_java_install_artifacts(
            &managed,
            &temp_root,
            Some("op_active"),
            Duration::ZERO,
        )
        .expect("stale sweep");
        assert!(!stale_part.exists());
        assert!(!stale_staging.exists());
        assert!(active_part.exists());
        assert!(unrelated_temp.exists());
        assert!(real_jdk.join("release").exists());
        assert_eq!(stale_report.removed_paths.len(), 2);

        // Symlink inside managed root refuses operation
        #[cfg(unix)]
        {
            let link_root = base.join("symlink_root");
            std::os::unix::fs::symlink(&managed, &link_root).expect("symlink");
            assert!(validate_directory_chain_no_symlinks(&link_root).is_err());
        }

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn rejects_windows_reserved_trailing_dot_and_unicode_case_colliding_zip_entries() {
        let base = std::env::temp_dir().join(format!(
            "shadow_mc_host_zip_names_{}",
            next_unique_id("t")
        ));
        fs::create_dir_all(&base).expect("base");

        // Windows reserved device name
        let reserved_zip = base.join("reserved.zip");
        write_test_zip(&reserved_zip, &[("jdk-21/bin/CON.txt", b"bad")]);
        let cancel = AtomicBool::new(false);
        assert!(extract_zip_safely(&reserved_zip, &base.join("s1"), &cancel).is_err());

        // Trailing period ambiguous on Windows
        let dot_zip = base.join("trailing_dot.zip");
        write_test_zip(&dot_zip, &[("jdk-21/bin/file.", b"bad")]);
        assert!(extract_zip_safely(&dot_zip, &base.join("s2"), &cancel).is_err());

        // Non-ASCII Unicode case collision
        let unicode_zip = base.join("unicode_case.zip");
        write_test_zip(
            &unicode_zip,
            &[("jdk-21/bin/Café.txt", b"1"), ("jdk-21/bin/café.txt", b"2")],
        );
        assert!(extract_zip_safely(&unicode_zip, &base.join("s3"), &cancel).is_err());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn commit_window_respects_cancellation_arriving_before_lock_acquisition() {
        let dummy_install = JavaInstallation {
            id: "managed-21".to_string(),
            executable_path: "C:\\shadow\\java\\21\\bin\\java.exe".to_string(),
            discovery_sources: vec!["SHADOW MC HOST managed runtime".to_string()],
            validation_status: crate::java_detection::JavaValidationStatus::DetectedValid,
            raw_version: Some("21.0.5".to_string()),
            major_version: Some(21),
            vendor: Some("Eclipse Adoptium".to_string()),
            runtime_name: Some("OpenJDK".to_string()),
            architecture: Some("64-bit".to_string()),
            compatibility_status: crate::java_detection::PaperCompatibilityStatus::PendingTargetVersion,
            compatibility_note: "Compatibility will be checked against selected PaperMC version."
                .to_string(),
            diagnostic_message: None,
        };
        let dummy_report = JavaScanReport {
            scanned_at_epoch_ms: 0,
            host_os: "windows".to_string(),
            checked_locations: vec![],
            installations: vec![dummy_install.clone()],
        };

        let make_job = |op_id: &str, cancel: Arc<AtomicBool>| ActiveOperationRecord {
            status: JavaInstallJobStatus {
                operation_id: op_id.to_string(),
                plan_id: "plan-21".to_string(),
                major_version: 21,
                phase: JavaInstallPhase::VerifyingRuntime,
                bytes_downloaded: 100,
                total_bytes: Some(100),
                message: "Verifying".to_string(),
                destination_directory: "C:\\shadow\\java\\21".to_string(),
                verified_installation: None,
                updated_scan_report: None,
                error_detail: None,
                updated_at_epoch_ms: 0,
            },
            cancel_flag: cancel,
        };

        // Case 1: Cancelled just before commit acquires inner.lock() (simulated via held lock + barrier).
        let cancel_flag = Arc::new(AtomicBool::new(false));
        let inner = Arc::new(Mutex::new(ManagerInner {
            current_job: Some(make_job("op-cancel", Arc::clone(&cancel_flag))),
            ..ManagerInner::default()
        }));
        let barrier = Arc::new(std::sync::Barrier::new(2));

        let inner_worker = Arc::clone(&inner);
        let cancel_worker = Arc::clone(&cancel_flag);
        let barrier_worker = Arc::clone(&barrier);
        let inst_worker = dummy_install.clone();
        let report_worker = dummy_report.clone();

        let held = inner.lock().unwrap();
        let worker = std::thread::spawn(move || {
            barrier_worker.wait();
            commit_verified_install_outcome(
                &inner_worker,
                "op-cancel",
                21,
                &cancel_worker,
                inst_worker,
                report_worker,
            )
        });
        barrier.wait();
        cancel_flag.store(true, Ordering::Release);
        drop(held);

        let cancelled = worker.join().expect("worker joined");
        assert!(cancelled);
        let status = inner
            .lock()
            .unwrap()
            .current_job
            .as_ref()
            .unwrap()
            .status
            .clone();
        assert_eq!(status.phase, JavaInstallPhase::Cancelled);
        assert!(status.verified_installation.is_none());
        assert!(status.updated_scan_report.is_none());

        // Case 2: Not cancelled commits CompletedVerified cleanly.
        let ok_flag = Arc::new(AtomicBool::new(false));
        let ok_inner = Arc::new(Mutex::new(ManagerInner {
            current_job: Some(make_job("op-ok", Arc::clone(&ok_flag))),
            ..ManagerInner::default()
        }));
        let ok_cancelled = commit_verified_install_outcome(
            &ok_inner,
            "op-ok",
            21,
            &ok_flag,
            dummy_install.clone(),
            dummy_report.clone(),
        );
        assert!(!ok_cancelled);
        let ok_status = ok_inner
            .lock()
            .unwrap()
            .current_job
            .as_ref()
            .unwrap()
            .status
            .clone();
        assert_eq!(ok_status.phase, JavaInstallPhase::CompletedVerified);
        assert!(ok_status.verified_installation.is_some());

        // Case 3: Stale operation_id does not overwrite a newer active operation.
        let stale_flag = Arc::new(AtomicBool::new(false));
        let stale_inner = Arc::new(Mutex::new(ManagerInner {
            current_job: Some(make_job("op-newer", Arc::clone(&stale_flag))),
            ..ManagerInner::default()
        }));
        let _ = commit_verified_install_outcome(
            &stale_inner,
            "op-older",
            21,
            &stale_flag,
            dummy_install,
            dummy_report,
        );
        let preserved = stale_inner
            .lock()
            .unwrap()
            .current_job
            .as_ref()
            .unwrap()
            .status
            .clone();
        assert_eq!(preserved.operation_id, "op-newer");
        assert_eq!(preserved.phase, JavaInstallPhase::VerifyingRuntime);
        assert!(preserved.verified_installation.is_none());
    }
}
