use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::env;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const PROBE_TIMEOUT: Duration = Duration::from_secs(4);
const MAX_CAPTURE_BYTES: usize = 64 * 1024;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum JavaValidationStatus {
    DetectedValid,
    Unverified,
    Invalid,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PaperCompatibilityStatus {
    PendingTargetVersion,
    NotApplicable,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct JavaInstallation {
    pub id: String,
    pub executable_path: String,
    pub discovery_sources: Vec<String>,
    pub validation_status: JavaValidationStatus,
    pub raw_version: Option<String>,
    pub major_version: Option<u32>,
    pub vendor: Option<String>,
    pub runtime_name: Option<String>,
    pub architecture: Option<String>,
    pub compatibility_status: PaperCompatibilityStatus,
    pub compatibility_note: String,
    pub diagnostic_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct JavaScanReport {
    pub scanned_at_epoch_ms: u64,
    pub host_os: String,
    pub checked_locations: Vec<String>,
    pub installations: Vec<JavaInstallation>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedJavaVersion {
    pub raw_version: String,
    pub major_version: u32,
    pub vendor: Option<String>,
    pub runtime_name: Option<String>,
    pub architecture: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct CandidateExecutable {
    path: PathBuf,
    sources: Vec<String>,
}

#[allow(dead_code)]
pub fn scan_java_installations() -> JavaScanReport {
    scan_java_installations_with_managed_root(None)
}

pub fn scan_java_installations_with_managed_root(
    managed_java_root: Option<&Path>,
) -> JavaScanReport {
    let mut checked_locations = Vec::new();
    let candidates = collect_java_candidates(&mut checked_locations, managed_java_root);

    let mut installations: Vec<JavaInstallation> = candidates
        .into_iter()
        .map(|candidate| inspect_candidate(&candidate))
        .collect();

    installations.sort_by(|a, b| {
        status_rank(a.validation_status)
            .cmp(&status_rank(b.validation_status))
            .then_with(|| b.major_version.cmp(&a.major_version))
            .then_with(|| a.executable_path.cmp(&b.executable_path))
    });

    let scanned_at_epoch_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|d| u64::try_from(d.as_millis()).ok())
        .unwrap_or(0);

    JavaScanReport {
        scanned_at_epoch_ms,
        host_os: env::consts::OS.to_string(),
        checked_locations,
        installations,
    }
}

pub fn inspect_single_executable_path(path: &Path, source_label: &str) -> JavaInstallation {
    let candidate = CandidateExecutable {
        path: path.to_path_buf(),
        sources: vec![source_label.to_string()],
    };
    inspect_candidate(&candidate)
}

fn status_rank(status: JavaValidationStatus) -> u8 {
    match status {
        JavaValidationStatus::DetectedValid => 0,
        JavaValidationStatus::Unverified => 1,
        JavaValidationStatus::Invalid => 2,
    }
}

fn executable_filename() -> &'static str {
    if cfg!(windows) {
        "java.exe"
    } else {
        "java"
    }
}

fn is_windows_store_alias(path: &Path) -> bool {
    let lower = path.to_string_lossy().to_lowercase();
    lower.contains(r"\microsoft\windowsapps\") || lower.contains("/microsoft/windowsapps/")
}

fn collect_java_candidates(
    checked_locations: &mut Vec<String>,
    managed_java_root: Option<&Path>,
) -> Vec<CandidateExecutable> {
    let mut raw_candidates: Vec<(PathBuf, String)> = Vec::new();
    let exe_name = executable_filename();

    if let Some(managed_root) = managed_java_root {
        let label = format!("App-Managed Java ({})", managed_root.display());
        checked_locations.push(label);
        if managed_root.is_dir() {
            if let Ok(entries) = std::fs::read_dir(managed_root) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.is_dir() {
                        let name_str = entry.file_name().to_string_lossy().to_string();
                        if name_str.starts_with(".staging_") {
                            continue;
                        }
                        let bin_exe = path.join("bin").join(exe_name);
                        if bin_exe.exists() {
                            raw_candidates.push((bin_exe, "App-Managed Java Runtime".to_string()));
                        }
                    }
                }
            }
        }
    }

    if let Some(java_home_raw) = env::var_os("JAVA_HOME") {
        let trimmed = java_home_raw.to_string_lossy().trim().to_string();
        if trimmed.is_empty() {
            checked_locations.push("JAVA_HOME (empty)".to_string());
        } else {
            let home_path = PathBuf::from(&trimmed);
            checked_locations.push(format!("JAVA_HOME ({})", home_path.display()));
            if home_path.is_absolute() {
                raw_candidates.push((
                    home_path.join("bin").join(exe_name),
                    "JAVA_HOME".to_string(),
                ));
            }
        }
    } else {
        checked_locations.push("JAVA_HOME (not set)".to_string());
    }

    if let Some(path_var) = env::var_os("PATH") {
        checked_locations.push("System PATH (absolute entries)".to_string());
        for dir in env::split_paths(&path_var) {
            if dir.as_os_str().is_empty() || !dir.is_absolute() {
                continue;
            }
            let candidate = dir.join(exe_name);
            if candidate.exists() {
                raw_candidates.push((candidate, "PATH".to_string()));
            }
        }
    }

    for (root, label) in standard_java_roots() {
        checked_locations.push(label.clone());
        if !root.is_dir() {
            continue;
        }
        if let Ok(entries) = std::fs::read_dir(&root) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    let bin_exe = path.join("bin").join(exe_name);
                    if bin_exe.exists() {
                        raw_candidates.push((bin_exe, label.clone()));
                    }
                }
            }
        }
    }

    deduplicate_candidates(raw_candidates)
}

fn standard_java_roots() -> Vec<(PathBuf, String)> {
    let mut roots = Vec::new();
    let mut seen_roots = HashSet::new();

    if cfg!(windows) {
        let vendor_dirs = [
            "Java",
            "Eclipse Adoptium",
            "AdoptOpenJDK",
            "Microsoft",
            "Zulu",
            "Amazon Corretto",
            "BellSoft",
            "SapMachine",
            "Semeru",
        ];

        let base_vars = ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"];
        for var in base_vars {
            if let Some(base) = env::var_os(var) {
                if base.is_empty() {
                    continue;
                }
                let base_path = PathBuf::from(base);
                let search_base = if var == "LOCALAPPDATA" {
                    base_path.join("Programs")
                } else {
                    base_path
                };

                for vendor in vendor_dirs {
                    let candidate_root = search_base.join(vendor);
                    let key = candidate_root.to_string_lossy().to_lowercase();
                    if seen_roots.insert(key) {
                        roots.push((
                            candidate_root.clone(),
                            candidate_root.to_string_lossy().to_string(),
                        ));
                    }
                }
            }
        }

        if let Some(user_profile) = env::var_os("USERPROFILE") {
            if !user_profile.is_empty() {
                let jdks = PathBuf::from(user_profile).join(".jdks");
                let key = jdks.to_string_lossy().to_lowercase();
                if seen_roots.insert(key) {
                    roots.push((jdks.clone(), jdks.to_string_lossy().to_string()));
                }
            }
        }
    } else {
        for unix_root in ["/usr/lib/jvm", "/Library/Java/JavaVirtualMachines"] {
            let path = PathBuf::from(unix_root);
            let key = path.to_string_lossy().to_string();
            if seen_roots.insert(key.clone()) {
                roots.push((path, key));
            }
        }
    }

    roots
}

fn normalize_dedup_key(path: &Path) -> String {
    let resolved = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let raw = resolved.to_string_lossy().to_string();
    if cfg!(windows) {
        let stripped = raw.strip_prefix(r"\\?\").unwrap_or(&raw);
        stripped.to_lowercase()
    } else {
        raw
    }
}

fn deduplicate_candidates(raw_candidates: Vec<(PathBuf, String)>) -> Vec<CandidateExecutable> {
    let mut order: Vec<String> = Vec::new();
    let mut map: HashMap<String, CandidateExecutable> = HashMap::new();

    for (path, source) in raw_candidates {
        let key = normalize_dedup_key(&path);
        if let Some(existing) = map.get_mut(&key) {
            if !existing.sources.contains(&source) {
                existing.sources.push(source);
            }
        } else {
            let display_path = std::fs::canonicalize(&path)
                .map(|p| {
                    let s = p.to_string_lossy().to_string();
                    if cfg!(windows) {
                        PathBuf::from(s.strip_prefix(r"\\?\").unwrap_or(&s))
                    } else {
                        p
                    }
                })
                .unwrap_or(path);
            order.push(key.clone());
            map.insert(
                key,
                CandidateExecutable {
                    path: display_path,
                    sources: vec![source],
                },
            );
        }
    }

    order
        .into_iter()
        .filter_map(|key| map.remove(&key))
        .collect()
}

fn inspect_candidate(candidate: &CandidateExecutable) -> JavaInstallation {
    let exe_str = candidate.path.to_string_lossy().to_string();
    let id = normalize_dedup_key(&candidate.path);

    if is_windows_store_alias(&candidate.path) {
        return build_invalid_installation(
            id,
            exe_str,
            candidate.sources.clone(),
            "Skipped WindowsApps execution alias stub to avoid launching Windows Store."
                .to_string(),
        );
    }

    if !candidate.path.is_absolute() {
        return build_invalid_installation(
            id,
            exe_str,
            candidate.sources.clone(),
            "Refused non-absolute Java executable path for safety.".to_string(),
        );
    }

    if !candidate.path.exists() {
        return build_invalid_installation(
            id,
            exe_str,
            candidate.sources.clone(),
            "Java executable path does not exist on disk.".to_string(),
        );
    }

    if !candidate.path.is_file() {
        return build_invalid_installation(
            id,
            exe_str,
            candidate.sources.clone(),
            "Target path exists but is not an executable file.".to_string(),
        );
    }

    match run_java_version_probe(&candidate.path, PROBE_TIMEOUT) {
        Ok((exit_success, combined_output)) => {
            if !exit_success {
                let detail = summarize_diagnostic(&combined_output).unwrap_or_else(|| {
                    "Java executable exited with a non-zero status.".to_string()
                });
                return build_invalid_installation(id, exe_str, candidate.sources.clone(), detail);
            }

            if let Some(parsed) = parse_java_version_output(&combined_output) {
                let compatibility_note = format!(
                    "Java {} (version {}) detected. PaperMC compatibility will be evaluated once a target Minecraft version is selected in a future stage.",
                    parsed.major_version, parsed.raw_version
                );

                JavaInstallation {
                    id,
                    executable_path: exe_str,
                    discovery_sources: candidate.sources.clone(),
                    validation_status: JavaValidationStatus::DetectedValid,
                    raw_version: Some(parsed.raw_version),
                    major_version: Some(parsed.major_version),
                    vendor: parsed.vendor,
                    runtime_name: parsed.runtime_name,
                    architecture: parsed.architecture,
                    compatibility_status: PaperCompatibilityStatus::PendingTargetVersion,
                    compatibility_note,
                    diagnostic_message: None,
                }
            } else {
                let detail = summarize_diagnostic(&combined_output).unwrap_or_else(|| {
                    "Executable responded, but its Java version string could not be parsed."
                        .to_string()
                });
                JavaInstallation {
                    id,
                    executable_path: exe_str,
                    discovery_sources: candidate.sources.clone(),
                    validation_status: JavaValidationStatus::Unverified,
                    raw_version: None,
                    major_version: None,
                    vendor: None,
                    runtime_name: None,
                    architecture: None,
                    compatibility_status: PaperCompatibilityStatus::NotApplicable,
                    compatibility_note:
                        "Compatibility cannot be evaluated because the Java version could not be verified."
                            .to_string(),
                    diagnostic_message: Some(detail),
                }
            }
        }
        Err(err_msg) => build_invalid_installation(id, exe_str, candidate.sources.clone(), err_msg),
    }
}

fn build_invalid_installation(
    id: String,
    executable_path: String,
    discovery_sources: Vec<String>,
    diagnostic: String,
) -> JavaInstallation {
    JavaInstallation {
        id,
        executable_path,
        discovery_sources,
        validation_status: JavaValidationStatus::Invalid,
        raw_version: None,
        major_version: None,
        vendor: None,
        runtime_name: None,
        architecture: None,
        compatibility_status: PaperCompatibilityStatus::NotApplicable,
        compatibility_note:
            "This executable could not be validated and cannot be used for PaperMC servers."
                .to_string(),
        diagnostic_message: Some(diagnostic),
    }
}

fn read_bounded_stream<R: Read>(mut reader: R) -> String {
    let mut buffer = Vec::new();
    let mut chunk = [0u8; 2048];
    while buffer.len() < MAX_CAPTURE_BYTES {
        match reader.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                let remaining = MAX_CAPTURE_BYTES - buffer.len();
                buffer.extend_from_slice(&chunk[..n.min(remaining)]);
            }
            Err(_) => break,
        }
    }
    String::from_utf8_lossy(&buffer).into_owned()
}

fn run_java_version_probe(path: &Path, timeout: Duration) -> Result<(bool, String), String> {
    let mut cmd = Command::new(path);
    cmd.arg("-version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to launch Java executable: {e}"))?;

    let stdout_handle = child
        .stdout
        .take()
        .map(|s| thread::spawn(move || read_bounded_stream(s)));
    let stderr_handle = child
        .stderr
        .take()
        .map(|s| thread::spawn(move || read_bounded_stream(s)));

    let start = Instant::now();
    let exit_success = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status.success()),
            Ok(None) => {
                if start.elapsed() >= timeout {
                    let _ = child.kill();
                    let _ = child.wait();
                    break Err("Timed out while querying Java version.".to_string());
                }
                thread::sleep(Duration::from_millis(25));
            }
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                break Err(format!("Failed while waiting for Java process: {e}"));
            }
        }
    };

    let stdout = stdout_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();
    let stderr = stderr_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();

    let success = exit_success?;
    let combined = format!("{stderr}\n{stdout}").trim().to_string();
    Ok((success, combined))
}

fn summarize_diagnostic(output: &str) -> Option<String> {
    output
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(|line| line.chars().take(220).collect())
}

pub fn parse_java_version_output(output: &str) -> Option<ParsedJavaVersion> {
    let mut raw_version: Option<String> = None;
    let mut specific_vendor: Option<String> = None;
    let mut fallback_openjdk = false;
    let mut runtime_name: Option<String> = None;
    let mut architecture: Option<String> = None;

    for raw_line in output.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }

        if raw_version.is_none() {
            if let Some(extracted) = extract_quoted_version(line) {
                raw_version = Some(extracted);
            }
        }

        let lower = line.to_lowercase();
        if runtime_name.is_none()
            && (lower.contains("runtime environment")
                || lower.contains("server vm")
                || lower.contains("client vm"))
        {
            runtime_name = Some(line.to_string());
        }

        if specific_vendor.is_none() {
            specific_vendor = infer_specific_vendor(&lower);
        }
        if lower.contains("openjdk") {
            fallback_openjdk = true;
        }

        if architecture.is_none() {
            architecture = infer_architecture(&lower);
        }
    }

    let raw = raw_version?;
    let major = parse_major_version(&raw)?;
    let vendor = specific_vendor.or_else(|| {
        if fallback_openjdk {
            Some("OpenJDK".to_string())
        } else {
            None
        }
    });

    Some(ParsedJavaVersion {
        raw_version: raw,
        major_version: major,
        vendor,
        runtime_name,
        architecture,
    })
}

fn extract_quoted_version(line: &str) -> Option<String> {
    let lower = line.to_lowercase();
    if !lower.contains("version") {
        return None;
    }
    let first_quote = line.find('"')?;
    let rest = &line[first_quote + 1..];
    let second_quote = rest.find('"')?;
    let candidate = rest[..second_quote].trim();
    if candidate.is_empty() {
        None
    } else {
        Some(candidate.to_string())
    }
}

pub fn parse_major_version(raw_version: &str) -> Option<u32> {
    let cleaned = raw_version.trim();
    if cleaned.is_empty() {
        return None;
    }

    let numeric_prefix: String = cleaned
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '.')
        .collect();

    let mut parts = numeric_prefix.split('.').filter(|p| !p.is_empty());
    let first: u32 = parts.next()?.parse().ok()?;
    if first == 1 {
        let second: u32 = parts.next()?.parse().ok()?;
        Some(second)
    } else if first > 1 {
        Some(first)
    } else {
        None
    }
}

fn infer_specific_vendor(lower_line: &str) -> Option<String> {
    if lower_line.contains("temurin") || lower_line.contains("adoptium") {
        Some("Eclipse Adoptium".to_string())
    } else if lower_line.contains("corretto") {
        Some("Amazon Corretto".to_string())
    } else if lower_line.contains("zulu") {
        Some("Azul Zulu".to_string())
    } else if lower_line.contains("microsoft") {
        Some("Microsoft".to_string())
    } else if lower_line.contains("liberica") || lower_line.contains("bellsoft") {
        Some("BellSoft Liberica".to_string())
    } else if lower_line.contains("semeru") {
        Some("IBM Semeru".to_string())
    } else if lower_line.contains("graalvm") {
        Some("GraalVM".to_string())
    } else if lower_line.contains("java(tm)") || lower_line.contains("hotspot(tm)") {
        Some("Oracle".to_string())
    } else {
        None
    }
}

fn infer_architecture(lower_line: &str) -> Option<String> {
    if lower_line.contains("aarch64") || lower_line.contains("arm64") {
        Some("ARM64".to_string())
    } else if lower_line.contains("64-bit")
        || lower_line.contains("amd64")
        || lower_line.contains("x86_64")
    {
        Some("64-bit".to_string())
    } else if lower_line.contains("32-bit") || lower_line.contains("x86") {
        Some("32-bit".to_string())
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_modern_temurin_java_21_prioritizing_specific_vendor_over_openjdk() {
        let output = r#"
openjdk version "21.0.5" 2024-10-15 LTS
OpenJDK Runtime Environment Temurin-21.0.5+11 (build 21.0.5+11-LTS)
OpenJDK 64-Bit Server VM Temurin-21.0.5+11 (build 21.0.5+11-LTS, mixed mode, sharing)
"#;
        let parsed = parse_java_version_output(output).expect("should parse Java 21");
        assert_eq!(parsed.raw_version, "21.0.5");
        assert_eq!(parsed.major_version, 21);
        assert_eq!(parsed.vendor.as_deref(), Some("Eclipse Adoptium"));
        assert_eq!(parsed.architecture.as_deref(), Some("64-bit"));
    }

    #[test]
    fn falls_back_to_openjdk_when_no_specific_vendor_is_present() {
        let output = r#"
openjdk version "17.0.12" 2024-07-16
OpenJDK Runtime Environment (build 17.0.12+7)
OpenJDK 64-Bit Server VM (build 17.0.12+7, mixed mode, sharing)
"#;
        let parsed = parse_java_version_output(output).expect("should parse OpenJDK 17");
        assert_eq!(parsed.major_version, 17);
        assert_eq!(parsed.vendor.as_deref(), Some("OpenJDK"));
    }

    #[test]
    fn parses_legacy_java_8_version() {
        let output = r#"
java version "1.8.0_412"
Java(TM) SE Runtime Environment (build 1.8.0_412-b08)
Java HotSpot(TM) 64-Bit Server VM (build 25.412-b08, mixed mode)
"#;
        let parsed = parse_java_version_output(output).expect("should parse Java 8");
        assert_eq!(parsed.raw_version, "1.8.0_412");
        assert_eq!(parsed.major_version, 8);
        assert_eq!(parsed.vendor.as_deref(), Some("Oracle"));
        assert_eq!(parsed.architecture.as_deref(), Some("64-bit"));
    }

    #[test]
    fn parses_early_access_version_tag() {
        let output = r#"openjdk version "22-ea" 2024-03-19"#;
        let parsed = parse_java_version_output(output).expect("should parse EA version");
        assert_eq!(parsed.raw_version, "22-ea");
        assert_eq!(parsed.major_version, 22);
    }

    #[test]
    fn returns_none_for_invalid_version_output() {
        assert_eq!(parse_java_version_output("not a java runtime"), None);
        assert_eq!(parse_java_version_output("version \"\""), None);
        assert_eq!(parse_major_version("abc"), None);
    }

    #[test]
    fn deduplicates_identical_paths_with_spaces_and_merges_sources() {
        let dir = env::temp_dir().join("Shadow MC Host Java Spaces");
        let path_a = dir.join("bin").join("java.exe");
        let path_b = dir.join("bin").join("java.exe");
        let deduped = deduplicate_candidates(vec![
            (path_a, "JAVA_HOME".to_string()),
            (path_b, "PATH".to_string()),
        ]);
        assert_eq!(deduped.len(), 1);
        assert_eq!(deduped[0].sources, vec!["JAVA_HOME", "PATH"]);
    }

    #[test]
    fn rejects_windowsapps_alias_and_relative_paths_without_executing() {
        let alias = CandidateExecutable {
            path: PathBuf::from(r"C:\Users\Test\AppData\Local\Microsoft\WindowsApps\java.exe"),
            sources: vec!["PATH".to_string()],
        };
        let alias_result = inspect_candidate(&alias);
        assert_eq!(
            alias_result.validation_status,
            JavaValidationStatus::Invalid
        );
        assert!(alias_result
            .diagnostic_message
            .as_deref()
            .unwrap_or("")
            .contains("WindowsApps"));

        let relative = CandidateExecutable {
            path: PathBuf::from("relative/bin/java.exe"),
            sources: vec!["PATH".to_string()],
        };
        let rel_result = inspect_candidate(&relative);
        assert_eq!(rel_result.validation_status, JavaValidationStatus::Invalid);
    }

    #[test]
    fn missing_executable_is_reported_as_invalid_and_not_applicable() {
        let candidate = CandidateExecutable {
            path: PathBuf::from("/nonexistent/shadow_mc_host_test/java.exe"),
            sources: vec!["JAVA_HOME".to_string()],
        };
        let result = inspect_candidate(&candidate);
        assert_eq!(result.validation_status, JavaValidationStatus::Invalid);
        assert_eq!(
            result.compatibility_status,
            PaperCompatibilityStatus::NotApplicable
        );
        assert!(result.diagnostic_message.is_some());
    }

    #[cfg(unix)]
    #[test]
    fn probe_terminates_and_reaps_timed_out_process() {
        use std::os::unix::fs::PermissionsExt;

        let script_path = env::temp_dir().join("shadow_mc_host_timeout_probe.sh");
        if std::fs::write(&script_path, "#!/bin/sh\nsleep 2\n").is_ok() {
            let _ = std::fs::set_permissions(&script_path, std::fs::Permissions::from_mode(0o700));
            let res = run_java_version_probe(&script_path, Duration::from_millis(60));
            let _ = std::fs::remove_file(&script_path);
            assert!(res.is_err());
            assert!(res
                .unwrap_err()
                .contains("Timed out while querying Java version"));
        }
    }
}
