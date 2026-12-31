use crate::error::{sanitize_error_message, AppError, AppResult};
use crate::java_installer::{is_symlink_or_reparse_point, validate_directory_chain_no_symlinks};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};

/// Canonical extension scaffolding manifest schema version.
pub const MODULE_MANIFEST_SCHEMA_VERSION: u32 = 1;
/// Hard ceiling for a single `module.json` metadata file (16 KiB).
pub const MAX_MODULE_MANIFEST_BYTES: u64 = 16 * 1024;
/// Hard ceiling on immediate subdirectories inspected under `<app_data_dir>/modules/`.
pub const MAX_MODULE_DIRS: usize = 64;
/// Relative name of the canonical extension metadata directory inside app data.
pub const MODULES_DIR_NAME: &str = "modules";
/// Relative name of the manifest file inside each module subfolder.
pub const MODULE_MANIFEST_FILE_NAME: &str = "module.json";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExtensionModuleType {
    Tool,
    Integration,
    Theme,
    Utility,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExtensionDiscoveryStatus {
    Valid,
    Invalid,
    UnsupportedSchema,
    DuplicateId,
    UnsafePath,
}

/// Strictly validated `module.json` metadata schema.
///
/// Manifests are metadata only. SHADOW MC HOST V1 does NOT execute third-party
/// extension code, load dynamic libraries, or spawn extension executables.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExtensionManifest {
    pub schema_version: u32,
    pub id: String,
    pub name: String,
    pub version: String,
    #[serde(rename = "type")]
    pub module_type: ExtensionModuleType,
    pub enabled: bool,
    pub description: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredExtension {
    pub directory_name: String,
    pub status: ExtensionDiscoveryStatus,
    pub manifest: Option<ExtensionManifest>,
    /// Always explicitly states whether any code execution occurred (always false in V1).
    pub executable: bool,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionDiscoveryReport {
    pub canonical_directory: String,
    pub directory_exists: bool,
    pub execution_supported: bool,
    pub truncated: bool,
    pub valid_count: usize,
    pub invalid_count: usize,
    pub duplicate_count: usize,
    pub extensions: Vec<DiscoveredExtension>,
    pub lifecycle_hooks: Vec<&'static str>,
    pub note: String,
}

/// Minimal inert lifecycle events reserved for future extension integration.
#[allow(dead_code)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ExtensionLifecycleEvent {
    BeforeServerStart { instance_id: String },
    AfterServerReady { instance_id: String },
    BeforeServerStop { instance_id: String },
    AfterServerStop { instance_id: String },
    ApplicationShutdown,
}

/// Inert internal Rust trait for future lifecycle hook integration.
/// No dynamic loading, scripting, or subprocess execution is allowed in V1.
#[allow(dead_code)]
pub trait ExtensionLifecycleHook: Send + Sync {
    fn id(&self) -> &str;
    fn on_lifecycle_event(&self, event: &ExtensionLifecycleEvent) -> AppResult<()>;
}

/// Default no-op registry ensuring V1 extension scaffolding stays completely inert.
#[derive(Default)]
pub struct NoopExtensionRegistry;

impl NoopExtensionRegistry {
    pub fn supported_event_names() -> Vec<&'static str> {
        vec![
            "before_server_start",
            "after_server_ready",
            "before_server_stop",
            "after_server_stop",
            "application_shutdown",
        ]
    }

    #[allow(dead_code)]
    pub fn dispatch(&self, _event: &ExtensionLifecycleEvent) -> AppResult<usize> {
        // V1 strictly executes zero extension hooks.
        Ok(0)
    }
}

pub fn resolve_modules_dir(base_data_dir: &Path) -> PathBuf {
    base_data_dir.join(MODULES_DIR_NAME)
}

fn contains_unsafe_control_or_bidi(raw: &str) -> bool {
    raw.chars().any(|c| {
        c.is_control()
            || matches!(
                c,
                '\u{2028}'
                    | '\u{2029}'
                    | '\u{202A}'
                    | '\u{202B}'
                    | '\u{202C}'
                    | '\u{202D}'
                    | '\u{202E}'
                    | '\u{2066}'
                    | '\u{2067}'
                    | '\u{2068}'
                    | '\u{2069}'
            )
    })
}

pub fn validate_module_id(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed != raw {
        return Err(AppError::InvalidInput(
            "Module ID must not contain leading or trailing whitespace.".to_string(),
        ));
    }
    if !(3..=48).contains(&trimmed.len()) {
        return Err(AppError::InvalidInput(
            "Module ID must be between 3 and 48 characters.".to_string(),
        ));
    }
    let mut chars = trimmed.chars();
    let Some(first) = chars.next() else {
        return Err(AppError::InvalidInput("Module ID is required.".to_string()));
    };
    if !first.is_ascii_lowercase() && !first.is_ascii_digit() {
        return Err(AppError::InvalidInput(
            "Module ID must start with a lowercase ASCII letter or digit.".to_string(),
        ));
    }
    if !chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_') {
        return Err(AppError::InvalidInput(
            "Module ID may only contain lowercase ASCII letters, digits, hyphens, and underscores."
                .to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

/// Validates a strict numeric `MAJOR.MINOR.PATCH` version string (1–8 digits per
/// segment, no leading zeros except `0`, and no prerelease/build suffixes in V1).
pub fn validate_module_version(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed != raw || trimmed.is_empty() || trimmed.len() > 32 {
        return Err(AppError::InvalidInput(
            "Module version must be a valid MAJOR.MINOR.PATCH string (max 32 chars).".to_string(),
        ));
    }
    let parts: Vec<&str> = trimmed.split('.').collect();
    if parts.len() != 3 {
        return Err(AppError::InvalidInput(
            "Module version must use MAJOR.MINOR.PATCH format (e.g. 0.1.0).".to_string(),
        ));
    }
    for part in parts {
        if part.is_empty() || part.len() > 8 || !part.chars().all(|c| c.is_ascii_digit()) {
            return Err(AppError::InvalidInput(
                "Module version segments must be numeric (1–8 digits each).".to_string(),
            ));
        }
        if part.len() > 1 && part.starts_with('0') {
            return Err(AppError::InvalidInput(
                "Module version segments must not have leading zeros (e.g. use 1.2.3, not 01.02.03).".to_string(),
            ));
        }
    }
    Ok(trimmed.to_string())
}

pub fn validate_extension_manifest(manifest: &ExtensionManifest) -> AppResult<()> {
    if manifest.schema_version != MODULE_MANIFEST_SCHEMA_VERSION {
        return Err(AppError::InvalidInput(format!(
            "Unsupported module schemaVersion {} (expected {}).",
            manifest.schema_version, MODULE_MANIFEST_SCHEMA_VERSION
        )));
    }
    validate_module_id(&manifest.id)?;
    validate_module_version(&manifest.version)?;

    let name_len = manifest.name.chars().count();
    if manifest.name.trim().is_empty()
        || name_len > 64
        || contains_unsafe_control_or_bidi(&manifest.name)
    {
        return Err(AppError::InvalidInput(
            "Module name must be 1–64 printable characters without control characters.".to_string(),
        ));
    }

    let desc_len = manifest.description.chars().count();
    if manifest.description.trim().is_empty()
        || desc_len > 280
        || contains_unsafe_control_or_bidi(&manifest.description)
    {
        return Err(AppError::InvalidInput(
            "Module description must be 1–280 printable characters without control characters."
                .to_string(),
        ));
    }

    Ok(())
}

fn is_windows_reserved_device_name(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or(name).to_ascii_uppercase();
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

fn validate_entry_dir_name(name: &str) -> bool {
    if name.is_empty() || name.chars().count() > 64 {
        return false;
    }
    if name == "." || name == ".." || name.contains('/') || name.contains('\\') {
        return false;
    }
    if name.contains(':')
        || name
            .chars()
            .any(|c| matches!(c, '<' | '>' | '"' | '|' | '?' | '*'))
    {
        return false;
    }
    if name.ends_with('.') || name.ends_with(' ') || contains_unsafe_control_or_bidi(name) {
        return false;
    }
    if is_windows_reserved_device_name(name) {
        return false;
    }
    true
}

fn read_manifest_bytes_safely(manifest_path: &Path) -> AppResult<Vec<u8>> {
    let pre_meta = fs::symlink_metadata(manifest_path).map_err(|e| match e.kind() {
        std::io::ErrorKind::PermissionDenied => {
            AppError::PermissionDenied("Permission denied reading module.json.".to_string())
        }
        std::io::ErrorKind::NotFound => {
            AppError::NotFound("module.json was not found.".to_string())
        }
        _ => AppError::FileAccess("Could not inspect module.json metadata.".to_string()),
    })?;
    if is_symlink_or_reparse_point(&pre_meta) || !pre_meta.is_file() {
        return Err(AppError::InvalidInput(
            "module.json must be a regular file (symbolic links and reparse points are rejected)."
                .to_string(),
        ));
    }
    if pre_meta.len() > MAX_MODULE_MANIFEST_BYTES {
        return Err(AppError::InvalidInput(format!(
            "module.json exceeds the maximum allowed size ({MAX_MODULE_MANIFEST_BYTES} bytes)."
        )));
    }

    let file = File::open(manifest_path).map_err(|e| match e.kind() {
        std::io::ErrorKind::PermissionDenied => {
            AppError::PermissionDenied("Permission denied opening module.json.".to_string())
        }
        std::io::ErrorKind::NotFound => {
            AppError::NotFound("module.json disappeared while opening.".to_string())
        }
        _ => AppError::FileAccess("Could not open module.json.".to_string()),
    })?;

    // Re-validate opened handle metadata to reduce TOCTOU symlink swaps.
    let open_meta = file.metadata().map_err(|_| {
        AppError::FileAccess("Could not verify opened module.json metadata.".to_string())
    })?;
    if is_symlink_or_reparse_point(&open_meta) || !open_meta.is_file() {
        return Err(AppError::InvalidInput(
            "module.json changed into an unsafe target while opening.".to_string(),
        ));
    }
    if open_meta.len() > MAX_MODULE_MANIFEST_BYTES {
        return Err(AppError::InvalidInput(format!(
            "module.json exceeds the maximum allowed size ({MAX_MODULE_MANIFEST_BYTES} bytes)."
        )));
    }

    let mut bytes = Vec::new();
    file.take(MAX_MODULE_MANIFEST_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| AppError::FileAccess("Could not read module.json contents.".to_string()))?;
    if bytes.len() as u64 > MAX_MODULE_MANIFEST_BYTES {
        return Err(AppError::InvalidInput(format!(
            "module.json exceeds the maximum allowed size ({MAX_MODULE_MANIFEST_BYTES} bytes)."
        )));
    }
    Ok(bytes)
}

/// Strictly parses and validates raw JSON bytes into an `ExtensionManifest`.
pub fn parse_extension_manifest_bytes(
    bytes: &[u8],
) -> Result<ExtensionManifest, (ExtensionDiscoveryStatus, String)> {
    if bytes.len() as u64 > MAX_MODULE_MANIFEST_BYTES {
        return Err((
            ExtensionDiscoveryStatus::Invalid,
            format!("Manifest exceeds maximum size ({MAX_MODULE_MANIFEST_BYTES} bytes)."),
        ));
    }
    let text = std::str::from_utf8(bytes).map_err(|_| {
        (
            ExtensionDiscoveryStatus::Invalid,
            "Manifest is not valid UTF-8 text.".to_string(),
        )
    })?;

    // Peek schemaVersion first so unsupported versions are classified clearly.
    if let Ok(value) = serde_json::from_str::<serde_json::Value>(text) {
        if let Some(version) = value.get("schemaVersion").and_then(|v| v.as_u64()) {
            if version != MODULE_MANIFEST_SCHEMA_VERSION as u64 {
                return Err((
                    ExtensionDiscoveryStatus::UnsupportedSchema,
                    format!(
                        "Unsupported schemaVersion {version} (this version of SHADOW MC HOST supports schemaVersion {MODULE_MANIFEST_SCHEMA_VERSION})."
                    ),
                ));
            }
        }
    }

    let manifest: ExtensionManifest = serde_json::from_str(text).map_err(|err| {
        (
            ExtensionDiscoveryStatus::Invalid,
            sanitize_error_message(&format!(
                "Invalid module.json format or unknown field: {err}"
            )),
        )
    })?;

    if let Err(err) = validate_extension_manifest(&manifest) {
        return Err((
            ExtensionDiscoveryStatus::Invalid,
            sanitize_error_message(&err.to_string()),
        ));
    }

    Ok(manifest)
}

/// Performs read-only, bounded discovery of `module.json` manifests inside
/// `<base_data_dir>/modules/`. Never creates directories, modifies files, loads
/// dynamic libraries, or executes any extension code.
pub fn discover_extensions_in_dir(base_data_dir: &Path) -> ExtensionDiscoveryReport {
    let modules_dir = resolve_modules_dir(base_data_dir);
    let canonical_label = modules_dir.to_string_lossy().to_string();
    let hooks = NoopExtensionRegistry::supported_event_names();
    let base_note = "Extension scaffolding is metadata-only in V1. No extension code is downloaded, installed, loaded, or executed.".to_string();

    if fs::symlink_metadata(&modules_dir).is_err() {
        return ExtensionDiscoveryReport {
            canonical_directory: canonical_label,
            directory_exists: false,
            execution_supported: false,
            truncated: false,
            valid_count: 0,
            invalid_count: 0,
            duplicate_count: 0,
            extensions: Vec::new(),
            lifecycle_hooks: hooks,
            note: base_note,
        };
    }

    let root_meta = match fs::symlink_metadata(&modules_dir) {
        Ok(m) => m,
        Err(_) => {
            return ExtensionDiscoveryReport {
                canonical_directory: canonical_label,
                directory_exists: false,
                execution_supported: false,
                truncated: false,
                valid_count: 0,
                invalid_count: 1,
                duplicate_count: 0,
                extensions: vec![DiscoveredExtension {
                    directory_name: MODULES_DIR_NAME.to_string(),
                    status: ExtensionDiscoveryStatus::UnsafePath,
                    manifest: None,
                    executable: false,
                    message: "Could not inspect modules directory metadata.".to_string(),
                }],
                lifecycle_hooks: hooks,
                note: base_note,
            };
        }
    };

    if is_symlink_or_reparse_point(&root_meta)
        || !root_meta.is_dir()
        || validate_directory_chain_no_symlinks(&modules_dir).is_err()
    {
        return ExtensionDiscoveryReport {
            canonical_directory: canonical_label,
            directory_exists: true,
            execution_supported: false,
            truncated: false,
            valid_count: 0,
            invalid_count: 1,
            duplicate_count: 0,
            extensions: vec![DiscoveredExtension {
                directory_name: MODULES_DIR_NAME.to_string(),
                status: ExtensionDiscoveryStatus::UnsafePath,
                manifest: None,
                executable: false,
                message: "Refused to scan modules directory because it is a symbolic link, reparse point, or non-directory.".to_string(),
            }],
            lifecycle_hooks: hooks,
            note: base_note,
        };
    }

    let read_dir = match fs::read_dir(&modules_dir) {
        Ok(rd) => rd,
        Err(err) => {
            return ExtensionDiscoveryReport {
                canonical_directory: canonical_label,
                directory_exists: true,
                execution_supported: false,
                truncated: false,
                valid_count: 0,
                invalid_count: 1,
                duplicate_count: 0,
                extensions: vec![DiscoveredExtension {
                    directory_name: MODULES_DIR_NAME.to_string(),
                    status: ExtensionDiscoveryStatus::UnsafePath,
                    manifest: None,
                    executable: false,
                    message: sanitize_error_message(&format!(
                        "Could not read modules directory: {err}"
                    )),
                }],
                lifecycle_hooks: hooks,
                note: base_note,
            };
        }
    };

    let mut entries: Vec<(String, PathBuf)> = Vec::new();
    for entry in read_dir.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        entries.push((name, entry.path()));
    }
    entries.sort_by(|a, b| a.0.cmp(&b.0));

    let truncated = entries.len() > MAX_MODULE_DIRS;
    if truncated {
        entries.truncate(MAX_MODULE_DIRS);
    }

    let mut seen_ids = HashSet::new();
    let mut seen_dir_names_lower = HashSet::new();
    let mut extensions = Vec::new();
    let mut valid_count = 0usize;
    let mut invalid_count = 0usize;
    let mut duplicate_count = 0usize;

    let canon_root = fs::canonicalize(&modules_dir).ok();

    for (dir_name, path) in entries {
        if !validate_entry_dir_name(&dir_name) {
            invalid_count += 1;
            extensions.push(DiscoveredExtension {
                directory_name: dir_name,
                status: ExtensionDiscoveryStatus::UnsafePath,
                manifest: None,
                executable: false,
                message: "Directory name contains invalid or unsafe path characters.".to_string(),
            });
            continue;
        }

        let meta = match fs::symlink_metadata(&path) {
            Ok(m) => m,
            Err(_) => {
                invalid_count += 1;
                extensions.push(DiscoveredExtension {
                    directory_name: dir_name,
                    status: ExtensionDiscoveryStatus::UnsafePath,
                    manifest: None,
                    executable: false,
                    message: "Could not inspect module directory metadata.".to_string(),
                });
                continue;
            }
        };

        if is_symlink_or_reparse_point(&meta) {
            invalid_count += 1;
            extensions.push(DiscoveredExtension {
                directory_name: dir_name,
                status: ExtensionDiscoveryStatus::UnsafePath,
                manifest: None,
                executable: false,
                message: "Skipped symbolic link or reparse point inside modules directory."
                    .to_string(),
            });
            continue;
        }

        if !meta.is_dir() {
            // Ignore loose non-directory files safely without executing or failing the scan.
            continue;
        }

        let dir_key_lower = dir_name.to_ascii_lowercase();
        if !seen_dir_names_lower.insert(dir_key_lower) {
            duplicate_count += 1;
            extensions.push(DiscoveredExtension {
                directory_name: sanitize_error_message(&dir_name),
                status: ExtensionDiscoveryStatus::UnsafePath,
                manifest: None,
                executable: false,
                message: "Case-insensitive folder name collision detected (unsafe on Windows); entry skipped.".to_string(),
            });
            continue;
        }

        let Some(root_c) = canon_root.as_ref() else {
            invalid_count += 1;
            extensions.push(DiscoveredExtension {
                directory_name: dir_name,
                status: ExtensionDiscoveryStatus::UnsafePath,
                manifest: None,
                executable: false,
                message: "Could not verify canonical modules root directory; entry skipped."
                    .to_string(),
            });
            continue;
        };
        let Ok(child_c) = fs::canonicalize(&path) else {
            invalid_count += 1;
            extensions.push(DiscoveredExtension {
                directory_name: dir_name,
                status: ExtensionDiscoveryStatus::UnsafePath,
                manifest: None,
                executable: false,
                message: "Could not verify canonical module directory path; entry skipped."
                    .to_string(),
            });
            continue;
        };
        if !child_c.starts_with(root_c) {
            invalid_count += 1;
            extensions.push(DiscoveredExtension {
                directory_name: dir_name,
                status: ExtensionDiscoveryStatus::UnsafePath,
                manifest: None,
                executable: false,
                message: "Module directory escapes the managed modules root.".to_string(),
            });
            continue;
        }

        let manifest_path = path.join(MODULE_MANIFEST_FILE_NAME);
        if fs::symlink_metadata(&manifest_path).is_err() {
            invalid_count += 1;
            extensions.push(DiscoveredExtension {
                directory_name: dir_name,
                status: ExtensionDiscoveryStatus::Invalid,
                manifest: None,
                executable: false,
                message: "Missing module.json manifest file.".to_string(),
            });
            continue;
        }

        let bytes = match read_manifest_bytes_safely(&manifest_path) {
            Ok(b) => b,
            Err(err) => {
                invalid_count += 1;
                let status = if matches!(err, AppError::InvalidInput(_)) {
                    ExtensionDiscoveryStatus::UnsafePath
                } else {
                    ExtensionDiscoveryStatus::Invalid
                };
                extensions.push(DiscoveredExtension {
                    directory_name: dir_name,
                    status,
                    manifest: None,
                    executable: false,
                    message: sanitize_error_message(&err.to_string()),
                });
                continue;
            }
        };

        match parse_extension_manifest_bytes(&bytes) {
            Ok(manifest) => {
                if !seen_ids.insert(manifest.id.to_ascii_lowercase()) {
                    duplicate_count += 1;
                    extensions.push(DiscoveredExtension {
                        directory_name: dir_name,
                        status: ExtensionDiscoveryStatus::DuplicateId,
                        manifest: Some(manifest),
                        executable: false,
                        message: "Duplicate module ID detected; conflicting entries remain inert."
                            .to_string(),
                    });
                } else {
                    valid_count += 1;
                    let note_msg = if manifest.enabled {
                        "Valid manifest metadata (enabled flag is ignored in V1; no code is executed)."
                    } else {
                        "Valid manifest metadata (inactive; no code is executed)."
                    };
                    extensions.push(DiscoveredExtension {
                        directory_name: dir_name,
                        status: ExtensionDiscoveryStatus::Valid,
                        manifest: Some(manifest),
                        executable: false,
                        message: note_msg.to_string(),
                    });
                }
            }
            Err((status, msg)) => {
                invalid_count += 1;
                extensions.push(DiscoveredExtension {
                    directory_name: dir_name,
                    status,
                    manifest: None,
                    executable: false,
                    message: msg,
                });
            }
        }
    }

    ExtensionDiscoveryReport {
        canonical_directory: canonical_label,
        directory_exists: true,
        execution_supported: false,
        truncated,
        valid_count,
        invalid_count,
        duplicate_count,
        extensions,
        lifecycle_hooks: hooks,
        note: base_note,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("shadow_mc_ext_{label}_{nanos}"));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn valid_manifest_parses_and_remains_inert() {
        let raw = r#"{
            "schemaVersion": 1,
            "id": "example-module",
            "name": "Example Module",
            "version": "0.1.0",
            "type": "tool",
            "enabled": true,
            "description": "Metadata-only test module."
        }"#;
        let parsed = parse_extension_manifest_bytes(raw.as_bytes()).expect("valid manifest");
        assert_eq!(parsed.id, "example-module");
        assert_eq!(parsed.module_type, ExtensionModuleType::Tool);

        let registry = NoopExtensionRegistry;
        assert_eq!(
            registry
                .dispatch(&ExtensionLifecycleEvent::ApplicationShutdown)
                .expect("dispatch"),
            0
        );
    }

    #[test]
    fn rejects_unknown_fields_traversal_ids_bad_versions_and_oversized_manifests() {
        let unknown_field = r#"{
            "schemaVersion": 1,
            "id": "bad-mod",
            "name": "Bad",
            "version": "0.1.0",
            "type": "tool",
            "enabled": false,
            "description": "Has exec field",
            "entrypoint": "evil.exe"
        }"#;
        assert!(parse_extension_manifest_bytes(unknown_field.as_bytes()).is_err());

        let wrong_schema = r#"{
            "schemaVersion": 99,
            "id": "future-mod",
            "name": "Future",
            "version": "1.0.0",
            "type": "utility",
            "enabled": false,
            "description": "Future schema"
        }"#;
        let err =
            parse_extension_manifest_bytes(wrong_schema.as_bytes()).expect_err("wrong schema");
        assert_eq!(err.0, ExtensionDiscoveryStatus::UnsupportedSchema);

        assert!(validate_module_id("../escape").is_err());
        assert!(validate_module_id("UPPER").is_err());
        assert!(validate_module_id("a").is_err());
        assert!(validate_module_version("1.2").is_err());
        assert!(validate_module_version("1.2.3-evil").is_err());

        let oversized = vec![b' '; (MAX_MODULE_MANIFEST_BYTES as usize) + 10];
        assert!(parse_extension_manifest_bytes(&oversized).is_err());
    }

    #[test]
    fn discovery_detects_duplicates_missing_directory_and_invalid_entries() {
        let base = make_temp_dir("dup");
        let missing = discover_extensions_in_dir(&base);
        assert!(!missing.directory_exists);
        assert!(!missing.execution_supported);
        assert!(missing.extensions.is_empty());

        let mod_a = base.join(MODULES_DIR_NAME).join("alpha");
        let mod_b = base.join(MODULES_DIR_NAME).join("beta");
        fs::create_dir_all(&mod_a).expect("mod_a");
        fs::create_dir_all(&mod_b).expect("mod_b");
        let manifest = r#"{
            "schemaVersion": 1,
            "id": "shared-id",
            "name": "Shared",
            "version": "0.1.0",
            "type": "utility",
            "enabled": false,
            "description": "Duplicate ID test."
        }"#;
        fs::write(mod_a.join(MODULE_MANIFEST_FILE_NAME), manifest).expect("write a");
        fs::write(mod_b.join(MODULE_MANIFEST_FILE_NAME), manifest).expect("write b");

        let report = discover_extensions_in_dir(&base);
        assert!(report.directory_exists);
        assert!(!report.execution_supported);
        assert_eq!(report.valid_count, 1);
        assert_eq!(report.duplicate_count, 1);
        assert!(report.extensions.iter().all(|e| !e.executable));

        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(unix)]
    #[test]
    fn discovery_rejects_symlinked_module_directory_and_manifest() {
        let base = make_temp_dir("symlink");
        let outside = base.join("outside");
        fs::create_dir_all(&outside).expect("outside");
        let modules_root = base.join(MODULES_DIR_NAME);
        fs::create_dir_all(&modules_root).expect("modules root");

        let link_dir = modules_root.join("evil-link");
        std::os::unix::fs::symlink(&outside, &link_dir).expect("symlink dir");

        let report = discover_extensions_in_dir(&base);
        assert_eq!(report.valid_count, 0);
        assert_eq!(report.invalid_count, 1);
        assert_eq!(
            report.extensions[0].status,
            ExtensionDiscoveryStatus::UnsafePath
        );

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn s151_rejects_windows_reserved_names_ads_leading_zeros_and_case_collisions() {
        for bad_dir in [
            "CON",
            "prn",
            "AUX.txt",
            "nul.json",
            "COM1",
            "com9.mod",
            "LPT1",
            "lpt9",
            "mod:stream",
            "C:mod",
            "bad<name",
            "bad>name",
            "bad|name",
            "bad?name",
            "bad*name",
            "trailing.",
            "trailing ",
            "bad\u{202E}bidi",
        ] {
            assert!(
                !validate_entry_dir_name(bad_dir),
                "expected rejection for {bad_dir}"
            );
        }
        assert!(validate_entry_dir_name("valid-module_1"));

        assert!(validate_module_version("0.1.0").is_ok());
        assert!(validate_module_version("01.2.3").is_err());
        assert!(validate_module_version("1.02.3").is_err());
        assert!(validate_module_version("1.2.03").is_err());

        // Bad sibling (invalid UTF-8 + reserved name) must not block discovering a valid sibling.
        let base = make_temp_dir("s151_mixed");
        let root = base.join(MODULES_DIR_NAME);
        fs::create_dir_all(root.join("alpha-valid")).expect("alpha");
        fs::create_dir_all(root.join("beta-bad-utf8")).expect("beta");
        fs::create_dir_all(root.join("gamma-dup-a")).expect("gamma a");
        fs::create_dir_all(root.join("gamma-dup-b")).expect("gamma b");

        fs::write(
            root.join("alpha-valid").join(MODULE_MANIFEST_FILE_NAME),
            r#"{"schemaVersion":1,"id":"alpha-mod","name":"Alpha","version":"0.1.0","type":"tool","enabled":true,"description":"Valid sibling."}"#,
        )
        .expect("write alpha");
        fs::write(
            root.join("beta-bad-utf8").join(MODULE_MANIFEST_FILE_NAME),
            [0xFF, 0xFE, 0xFD],
        )
        .expect("write bad utf8");
        fs::write(
            root.join("gamma-dup-a").join(MODULE_MANIFEST_FILE_NAME),
            r#"{"schemaVersion":1,"id":"dup-mod","name":"Dup A","version":"1.0.0","type":"utility","enabled":false,"description":"First."}"#,
        )
        .expect("write dup a");
        fs::write(
            root.join("gamma-dup-b").join(MODULE_MANIFEST_FILE_NAME),
            r#"{"schemaVersion":1,"id":"dup-mod","name":"Dup B","version":"1.0.0","type":"utility","enabled":false,"description":"Second."}"#,
        )
        .expect("write dup b");

        let report = discover_extensions_in_dir(&base);
        assert_eq!(report.valid_count, 2);
        assert_eq!(report.invalid_count, 1);
        assert_eq!(report.duplicate_count, 1);
        assert!(!report.execution_supported);
        assert!(report.extensions.iter().all(|e| !e.executable));

        // Case-insensitive folder collision on case-sensitive filesystems (Linux test).
        #[cfg(unix)]
        {
            let col_base = make_temp_dir("s151_case");
            let col_root = col_base.join(MODULES_DIR_NAME);
            fs::create_dir_all(col_root.join("MyMod")).expect("MyMod");
            fs::create_dir_all(col_root.join("mymod")).expect("mymod");
            fs::write(
                col_root.join("MyMod").join(MODULE_MANIFEST_FILE_NAME),
                r#"{"schemaVersion":1,"id":"mymod-one","name":"One","version":"1.0.0","type":"tool","enabled":false,"description":"First."}"#,
            )
            .expect("write MyMod");
            fs::write(
                col_root.join("mymod").join(MODULE_MANIFEST_FILE_NAME),
                r#"{"schemaVersion":1,"id":"mymod-two","name":"Two","version":"1.0.0","type":"tool","enabled":false,"description":"Second."}"#,
            )
            .expect("write mymod");
            let col_report = discover_extensions_in_dir(&col_base);
            assert_eq!(col_report.valid_count, 1);
            assert_eq!(col_report.duplicate_count, 1);
            let _ = fs::remove_dir_all(&col_base);
        }

        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(unix)]
    #[test]
    fn s151_discovery_rejects_symlinked_manifest_inside_valid_directory() {
        let base = make_temp_dir("s151_link_manifest");
        let outside = base.join("outside.json");
        fs::write(
            &outside,
            r#"{"schemaVersion":1,"id":"evil-mod","name":"Evil","version":"1.0.0","type":"tool","enabled":false,"description":"Escaped."}"#,
        )
        .expect("write outside");
        let mod_dir = base.join(MODULES_DIR_NAME).join("valid-dir");
        fs::create_dir_all(&mod_dir).expect("mod_dir");
        std::os::unix::fs::symlink(&outside, mod_dir.join(MODULE_MANIFEST_FILE_NAME))
            .expect("symlink manifest");

        let report = discover_extensions_in_dir(&base);
        assert_eq!(report.valid_count, 0);
        assert_eq!(report.invalid_count, 1);
        assert_eq!(
            report.extensions[0].status,
            ExtensionDiscoveryStatus::UnsafePath
        );

        let _ = fs::remove_dir_all(&base);
    }
}
