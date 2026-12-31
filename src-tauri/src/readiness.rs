use crate::app_info::get_foundation_info;
use crate::papermc::PAPERMC_API_BASE;
use crate::profile_storage::resolve_profile_paths;
use serde::Serialize;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

#[allow(dead_code)]
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ReadinessCheckStatus {
    Ready,
    Missing,
    Incompatible,
    Unknown,
    ActionRequired,
    NotChecked,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum WebView2DetectionState {
    Detected,
    Missing,
    Unknown,
    Unverified,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WebView2ProbeResult {
    pub detection_state: WebView2DetectionState,
    pub readiness_status: ReadinessCheckStatus,
    pub detected_version: Option<String>,
    pub message: String,
    pub guidance_url: String,
}

pub const WEBVIEW2_OFFICIAL_GUIDANCE_URL: &str =
    "https://developer.microsoft.com/en-us/microsoft-edge/webview2/";

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SystemReadinessSnapshot {
    pub checked_at_epoch_ms: u64,
    pub host_os: String,
    pub host_arch: String,
    pub app_version: String,
    pub target_server_software: String,
    pub storage_status: ReadinessCheckStatus,
    pub storage_directory: String,
    pub storage_message: String,
    pub webview2_status: ReadinessCheckStatus,
    pub webview2_message: String,
    pub webview2_version: Option<String>,
    pub webview2_detection_state: WebView2DetectionState,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NetworkAvailabilityReport {
    pub checked_at_epoch_ms: u64,
    pub status: ReadinessCheckStatus,
    pub endpoint: String,
    pub message: String,
}

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

pub fn parse_webview2_version_folder(folder_name: &str) -> Option<(u32, u32, u32, u32)> {
    let trimmed = folder_name.trim();
    if trimmed.is_empty() {
        return None;
    }
    let parts: Vec<&str> = trimmed.split('.').collect();
    if parts.len() != 4 {
        return None;
    }
    Some((
        parts[0].parse().ok()?,
        parts[1].parse().ok()?,
        parts[2].parse().ok()?,
        parts[3].parse().ok()?,
    ))
}

pub fn detect_webview2_in_roots(
    roots: &[std::path::PathBuf],
    running_in_desktop_shell: bool,
) -> WebView2ProbeResult {
    let mut best: Option<((u32, u32, u32, u32), String)> = None;

    for root in roots {
        let app_dir = root
            .join("Microsoft")
            .join("EdgeWebView")
            .join("Application");
        if !app_dir.is_dir() {
            continue;
        }
        let Ok(entries) = fs::read_dir(&app_dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            let folder_name = entry.file_name().to_string_lossy().to_string();
            let Some(tuple) = parse_webview2_version_folder(&folder_name) else {
                continue;
            };
            let exe = path.join("msedgewebview2.exe");
            if exe.is_file() {
                let replace = match &best {
                    Some((prev_tuple, _)) => tuple > *prev_tuple,
                    None => true,
                };
                if replace {
                    best = Some((tuple, folder_name));
                }
            }
        }
    }

    if let Some((_, version)) = best {
        return WebView2ProbeResult {
            detection_state: WebView2DetectionState::Detected,
            readiness_status: ReadinessCheckStatus::Ready,
            detected_version: Some(version.clone()),
            message: format!(
                "Microsoft Edge WebView2 Runtime ({version}) detected in standard Windows runtime folders."
            ),
            guidance_url: WEBVIEW2_OFFICIAL_GUIDANCE_URL.to_string(),
        };
    }

    if running_in_desktop_shell {
        WebView2ProbeResult {
            detection_state: WebView2DetectionState::Unverified,
            readiness_status: ReadinessCheckStatus::Unknown,
            detected_version: None,
            message: "Desktop shell is running, but Microsoft Edge WebView2 was not found in standard per-user or Program Files runtime folders. Version remains unverified."
                .to_string(),
            guidance_url: WEBVIEW2_OFFICIAL_GUIDANCE_URL.to_string(),
        }
    } else {
        WebView2ProbeResult {
            detection_state: WebView2DetectionState::Missing,
            readiness_status: ReadinessCheckStatus::Missing,
            detected_version: None,
            message: "Microsoft Edge WebView2 Runtime was not found in standard Windows installation directories. Pre-launch installation is handled by the packaged Windows installer."
                .to_string(),
            guidance_url: WEBVIEW2_OFFICIAL_GUIDANCE_URL.to_string(),
        }
    }
}

pub fn probe_webview2_runtime(host_os: &str) -> WebView2ProbeResult {
    if host_os != "windows" {
        return WebView2ProbeResult {
            detection_state: WebView2DetectionState::Unknown,
            readiness_status: ReadinessCheckStatus::Unknown,
            detected_version: None,
            message: format!(
                "Host OS is '{host_os}'. Windows 10/11 WebView2 runtime checks only run on target Windows machines."
            ),
            guidance_url: WEBVIEW2_OFFICIAL_GUIDANCE_URL.to_string(),
        };
    }

    let mut roots = Vec::new();
    for var in ["ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"] {
        if let Some(val) = std::env::var_os(var) {
            if !val.is_empty() {
                roots.push(std::path::PathBuf::from(val));
            }
        }
    }

    // Inside a Tauri desktop command on Windows, WebView2 is hosting this window;
    // still never claim Ready without locating an actual msedgewebview2.exe runtime folder.
    detect_webview2_in_roots(&roots, true)
}

pub fn probe_storage_readiness(base_data_dir: &Path) -> (ReadinessCheckStatus, String, String) {
    let (profile_dir, _) = resolve_profile_paths(base_data_dir);
    let dir_str = profile_dir.to_string_lossy().to_string();

    if let Err(err) = fs::create_dir_all(&profile_dir) {
        return (
            ReadinessCheckStatus::ActionRequired,
            dir_str,
            format!("Application profile storage folder could not be created: {err}"),
        );
    }

    let probe_path = profile_dir.join(format!(".readiness_probe.{}.tmp", std::process::id()));
    let write_res = (|| -> std::io::Result<()> {
        let mut f = OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .open(&probe_path)?;
        f.write_all(b"ok")?;
        Ok(())
    })();
    let _ = fs::remove_file(&probe_path);

    match write_res {
        Ok(()) => (
            ReadinessCheckStatus::Ready,
            dir_str,
            "Application profile directory is writable and isolated from server instance folders."
                .to_string(),
        ),
        Err(err) => (
            ReadinessCheckStatus::ActionRequired,
            dir_str,
            format!("Application storage folder is not writable: {err}"),
        ),
    }
}

pub fn get_system_readiness_snapshot_in_dir(base_data_dir: &Path) -> SystemReadinessSnapshot {
    let info = get_foundation_info();
    let (storage_status, storage_directory, storage_message) =
        probe_storage_readiness(base_data_dir);

    let webview2 = probe_webview2_runtime(info.host_os);

    SystemReadinessSnapshot {
        checked_at_epoch_ms: current_epoch_ms(),
        host_os: info.host_os.to_string(),
        host_arch: info.host_arch.to_string(),
        app_version: info.app_version.to_string(),
        target_server_software: info.target_server_software.to_string(),
        storage_status,
        storage_directory,
        storage_message,
        webview2_status: webview2.readiness_status,
        webview2_message: webview2.message,
        webview2_version: webview2.detected_version,
        webview2_detection_state: webview2.detection_state,
    }
}

pub async fn check_papermc_network_availability(
    client: &reqwest::Client,
) -> NetworkAvailabilityReport {
    let endpoint = format!("{PAPERMC_API_BASE}/projects/paper");
    let checked_at_epoch_ms = current_epoch_ms();

    match client
        .get(&endpoint)
        .header(reqwest::header::ACCEPT, "application/json")
        .send()
        .await
    {
        Ok(response) if response.status().is_success() => NetworkAvailabilityReport {
            checked_at_epoch_ms,
            status: ReadinessCheckStatus::Ready,
            endpoint,
            message: format!(
                "PaperMC Fill v3 API is reachable (HTTP {}).",
                response.status().as_u16()
            ),
        },
        Ok(response) => NetworkAvailabilityReport {
            checked_at_epoch_ms,
            status: ReadinessCheckStatus::ActionRequired,
            endpoint,
            message: format!(
                "PaperMC API returned unexpected HTTP status {}. Check service status or proxy settings.",
                response.status().as_u16()
            ),
        },
        Err(err) => {
            let reason = if err.is_timeout() {
                "Connection to fill.papermc.io timed out."
            } else if err.is_connect() {
                "Could not connect to fill.papermc.io. Verify internet access or Windows firewall rules."
            } else {
                "Online PaperMC connectivity check failed."
            };
            NetworkAvailabilityReport {
                checked_at_epoch_ms,
                status: ReadinessCheckStatus::ActionRequired,
                endpoint,
                message: reason.to_string(),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn storage_readiness_succeeds_on_writable_temp_directory() {
        let dir = std::env::temp_dir().join(format!(
            "shadow_mc_host_readiness_test_{}_{}",
            std::process::id(),
            current_epoch_ms()
        ));
        let snapshot = get_system_readiness_snapshot_in_dir(&dir);
        assert_eq!(snapshot.storage_status, ReadinessCheckStatus::Ready);
        assert!(!snapshot.storage_directory.is_empty());
        assert_eq!(snapshot.target_server_software, "PaperMC");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn webview2_detection_distinguishes_detected_unverified_and_missing() {
        let dir = std::env::temp_dir().join(format!(
            "shadow_mc_host_wv2_test_{}_{}",
            std::process::id(),
            current_epoch_ms()
        ));
        let _ = fs::remove_dir_all(&dir);

        // Empty root: unverified when running inside desktop shell, missing outside
        let unverified = detect_webview2_in_roots(std::slice::from_ref(&dir), true);
        assert_eq!(
            unverified.detection_state,
            WebView2DetectionState::Unverified
        );
        assert_eq!(unverified.readiness_status, ReadinessCheckStatus::Unknown);

        let missing = detect_webview2_in_roots(std::slice::from_ref(&dir), false);
        assert_eq!(missing.detection_state, WebView2DetectionState::Missing);
        assert_eq!(missing.readiness_status, ReadinessCheckStatus::Missing);

        // Populate standard folder structure with msedgewebview2.exe
        let ver_dir = dir
            .join("Microsoft")
            .join("EdgeWebView")
            .join("Application")
            .join("131.0.2903.112");
        fs::create_dir_all(&ver_dir).expect("create wv2 dir");
        fs::write(ver_dir.join("msedgewebview2.exe"), b"stub").expect("write exe stub");

        let detected = detect_webview2_in_roots(std::slice::from_ref(&dir), true);
        assert_eq!(detected.detection_state, WebView2DetectionState::Detected);
        assert_eq!(detected.readiness_status, ReadinessCheckStatus::Ready);
        assert_eq!(detected.detected_version.as_deref(), Some("131.0.2903.112"));

        let _ = fs::remove_dir_all(&dir);
    }
}
