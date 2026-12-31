use crate::java_compatibility::{
    assess_compatibility, lookup_documented_paper_rule, JavaCompatibilityCandidate,
    OverallJavaCompatibility,
};
use crate::java_detection::JavaValidationStatus;
use crate::papermc::validate_minecraft_version;
use crate::profile_storage::{StartupProfileState, StartupProfileStatus};
use crate::readiness::{
    ReadinessCheckStatus, SystemReadinessSnapshot, WebView2DetectionState,
    WEBVIEW2_OFFICIAL_GUIDANCE_URL,
};
use serde::{Deserialize, Serialize};
use std::time::{SystemTime, UNIX_EPOCH};

pub const ADOPTIUM_RELEASES_URL: &str =
    "https://adoptium.net/temurin/releases/?os=windows&arch=x64";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PrerequisiteStatus {
    Ready,
    Missing,
    NeedsAttention,
    InstallationAvailable,
    Installing,
    Verifying,
    Failed,
    Cancelled,
    Unknown,
    NotApplicable,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PrerequisiteComponentId {
    LocalProfile,
    AppStorage,
    DesktopRuntime,
    JavaRuntime,
    JavaCompatibility,
    PapermcNetwork,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PrerequisiteItem {
    pub id: PrerequisiteComponentId,
    pub component_name: String,
    pub detected_version: Option<String>,
    pub required_version: Option<String>,
    pub status: PrerequisiteStatus,
    pub guidance_available: bool,
    pub requires_user_consent: bool,
    pub explanation: String,
    pub technical_detail: Option<String>,
    pub official_source_url: Option<String>,
    pub official_source_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PrerequisitesReport {
    pub checked_at_epoch_ms: u64,
    pub host_os: String,
    pub host_arch: String,
    pub selected_paper_version: Option<String>,
    pub recommended_java_major: Option<u32>,
    pub guided_java_install_supported: bool,
    pub items: Vec<PrerequisiteItem>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EvaluatePrerequisitesInput {
    pub selected_paper_version: Option<String>,
    pub minimum_java_version: Option<u32>,
    pub java_scan_run: bool,
    pub installations: Vec<JavaCompatibilityCandidate>,
    pub network_checked: bool,
    pub network_reachable: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ActiveJavaInstallStage {
    Idle,
    Downloading,
    VerifyingArchive,
    Installing,
    VerifyingRuntime,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JavaInstallSummaryHint {
    pub stage: ActiveJavaInstallStage,
    pub target_major: Option<u32>,
    pub detail: Option<String>,
}

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

pub fn is_guided_java_install_supported(host_os: &str, host_arch: &str) -> bool {
    host_os == "windows" && matches!(host_arch, "x86_64" | "aarch64")
}

pub fn recommend_java_major_for_paper(
    selected_paper_version: Option<&str>,
    minimum_java_version: Option<u32>,
) -> Option<u32> {
    if let Some(version) = selected_paper_version {
        if let Some(rule) = lookup_documented_paper_rule(version) {
            return Some(rule.documented_recommended_java);
        }
    }
    minimum_java_version
}

#[allow(clippy::too_many_arguments)]
pub fn build_prerequisites_report(
    profile_state: &StartupProfileState,
    readiness: &SystemReadinessSnapshot,
    selected_paper_version: Option<&str>,
    minimum_java_version: Option<u32>,
    java_scan_run: bool,
    installations: &[JavaCompatibilityCandidate],
    network_checked: bool,
    network_reachable: Option<bool>,
    install_hint: Option<&JavaInstallSummaryHint>,
) -> PrerequisitesReport {
    let guided_supported =
        is_guided_java_install_supported(&readiness.host_os, &readiness.host_arch);

    let validated_paper_version =
        selected_paper_version.and_then(|v| validate_minecraft_version(v).ok());

    let recommended_java_major =
        recommend_java_major_for_paper(validated_paper_version.as_deref(), minimum_java_version);

    // 1. Local Application Profile
    let profile_item = match profile_state.status {
        StartupProfileStatus::ReturningUser => PrerequisiteItem {
            id: PrerequisiteComponentId::LocalProfile,
            component_name: "Application Profile".to_string(),
            detected_version: Some(format!("Schema v{}", profile_state.schema_version)),
            required_version: Some(format!("Schema v{}", profile_state.schema_version)),
            status: PrerequisiteStatus::Ready,
            guidance_available: false,
            requires_user_consent: false,
            explanation: "Local profile is saved on this computer with no cloud account required."
                .to_string(),
            technical_detail: profile_state
                .profile
                .as_ref()
                .map(|p| format!("Profile ID: {}", p.profile_id)),
            official_source_url: None,
            official_source_label: None,
        },
        StartupProfileStatus::InterruptedOnboarding => PrerequisiteItem {
            id: PrerequisiteComponentId::LocalProfile,
            component_name: "Application Profile".to_string(),
            detected_version: Some("Draft saved".to_string()),
            required_version: Some("Completed local profile".to_string()),
            status: PrerequisiteStatus::NeedsAttention,
            guidance_available: true,
            requires_user_consent: false,
            explanation: "Onboarding was started and saved as a draft. Finish setup to activate your local profile."
                .to_string(),
            technical_detail: profile_state
                .onboarding_draft
                .as_ref()
                .map(|d| format!("Saved at step: {:?}", d.current_step)),
            official_source_url: None,
            official_source_label: None,
        },
        StartupProfileStatus::FirstLaunch => PrerequisiteItem {
            id: PrerequisiteComponentId::LocalProfile,
            component_name: "Application Profile".to_string(),
            detected_version: None,
            required_version: Some("Local display name".to_string()),
            status: PrerequisiteStatus::Missing,
            guidance_available: true,
            requires_user_consent: false,
            explanation: "No local profile has been completed yet. Complete onboarding to store preferences locally."
                .to_string(),
            technical_detail: None,
            official_source_url: None,
            official_source_label: None,
        },
        StartupProfileStatus::Corrupted => PrerequisiteItem {
            id: PrerequisiteComponentId::LocalProfile,
            component_name: "Application Profile".to_string(),
            detected_version: None,
            required_version: Some(format!("Schema v{}", profile_state.schema_version)),
            status: PrerequisiteStatus::NeedsAttention,
            guidance_available: true,
            requires_user_consent: true,
            explanation: "Existing profile file could not be loaded and was preserved intact. Back it up before resetting."
                .to_string(),
            technical_detail: profile_state.corruption_error.clone(),
            official_source_url: None,
            official_source_label: None,
        },
    };

    // 2. Application Storage
    let storage_item = PrerequisiteItem {
        id: PrerequisiteComponentId::AppStorage,
        component_name: "Application Storage".to_string(),
        detected_version: Some(if readiness.storage_status == ReadinessCheckStatus::Ready {
            "Writable".to_string()
        } else {
            "Unavailable".to_string()
        }),
        required_version: Some("Writable AppData folder".to_string()),
        status: match readiness.storage_status {
            ReadinessCheckStatus::Ready => PrerequisiteStatus::Ready,
            _ => PrerequisiteStatus::NeedsAttention,
        },
        guidance_available: readiness.storage_status != ReadinessCheckStatus::Ready,
        requires_user_consent: false,
        explanation: readiness.storage_message.clone(),
        technical_detail: if readiness.storage_directory.is_empty() {
            None
        } else {
            Some(readiness.storage_directory.clone())
        },
        official_source_url: None,
        official_source_label: None,
    };

    // 3. WebView2 Desktop Runtime
    let desktop_runtime_item = match readiness.webview2_detection_state {
        WebView2DetectionState::Detected => PrerequisiteItem {
            id: PrerequisiteComponentId::DesktopRuntime,
            component_name: "Microsoft Edge WebView2 Runtime".to_string(),
            detected_version: readiness.webview2_version.clone(),
            required_version: Some("Windows Evergreen Runtime".to_string()),
            status: PrerequisiteStatus::Ready,
            guidance_available: true,
            requires_user_consent: false,
            explanation: readiness.webview2_message.clone(),
            technical_detail: Some(
                "Pre-launch installation is handled by the packaged Windows installer if missing before startup."
                    .to_string(),
            ),
            official_source_url: Some(WEBVIEW2_OFFICIAL_GUIDANCE_URL.to_string()),
            official_source_label: Some("Microsoft WebView2 Runtime Guidance".to_string()),
        },
        WebView2DetectionState::Missing => PrerequisiteItem {
            id: PrerequisiteComponentId::DesktopRuntime,
            component_name: "Microsoft Edge WebView2 Runtime".to_string(),
            detected_version: None,
            required_version: Some("Windows Evergreen Runtime".to_string()),
            status: PrerequisiteStatus::Missing,
            guidance_available: true,
            requires_user_consent: false,
            explanation: readiness.webview2_message.clone(),
            technical_detail: Some(
                "In-app repair is not offered because the packaged Windows installer provides pre-launch WebView2 setup."
                    .to_string(),
            ),
            official_source_url: Some(WEBVIEW2_OFFICIAL_GUIDANCE_URL.to_string()),
            official_source_label: Some("Microsoft WebView2 Official Download".to_string()),
        },
        WebView2DetectionState::Unverified | WebView2DetectionState::Unknown => PrerequisiteItem {
            id: PrerequisiteComponentId::DesktopRuntime,
            component_name: "Microsoft Edge WebView2 Runtime".to_string(),
            detected_version: readiness.webview2_version.clone(),
            required_version: Some("Windows Evergreen Runtime".to_string()),
            status: if readiness.host_os == "windows" {
                PrerequisiteStatus::Unknown
            } else {
                PrerequisiteStatus::NotApplicable
            },
            guidance_available: true,
            requires_user_consent: false,
            explanation: readiness.webview2_message.clone(),
            technical_detail: Some(
                "Pre-launch WebView2 installation belongs to the packaged Windows installer, not in-app self-repair."
                    .to_string(),
            ),
            official_source_url: Some(WEBVIEW2_OFFICIAL_GUIDANCE_URL.to_string()),
            official_source_label: Some("Microsoft WebView2 Runtime Guidance".to_string()),
        },
    };

    // 4. Java Runtime (detection kept separate from installation)
    let valid_java: Vec<&JavaCompatibilityCandidate> = installations
        .iter()
        .filter(|i| i.validation_status == JavaValidationStatus::DetectedValid)
        .collect();
    let best_valid_major = valid_java.iter().filter_map(|i| i.major_version).max();
    let invalid_or_unverified_count = installations
        .iter()
        .filter(|i| i.validation_status != JavaValidationStatus::DetectedValid)
        .count();

    let java_runtime_item = if let Some(hint) = install_hint {
        match hint.stage {
            ActiveJavaInstallStage::Downloading | ActiveJavaInstallStage::Installing => {
                PrerequisiteItem {
                    id: PrerequisiteComponentId::JavaRuntime,
                    component_name: "Java Runtime (Temurin)".to_string(),
                    detected_version: best_valid_major.map(|m| format!("Java {m}")),
                    required_version: hint
                        .target_major
                        .or(recommended_java_major)
                        .map(|m| format!("Java {m}")),
                    status: PrerequisiteStatus::Installing,
                    guidance_available: true,
                    requires_user_consent: true,
                    explanation: hint.detail.clone().unwrap_or_else(|| {
                        "Downloading and installing user-approved Eclipse Adoptium Java runtime."
                            .to_string()
                    }),
                    technical_detail: None,
                    official_source_url: Some(ADOPTIUM_RELEASES_URL.to_string()),
                    official_source_label: Some("Eclipse Adoptium Temurin".to_string()),
                }
            }
            ActiveJavaInstallStage::VerifyingArchive | ActiveJavaInstallStage::VerifyingRuntime => {
                PrerequisiteItem {
                    id: PrerequisiteComponentId::JavaRuntime,
                    component_name: "Java Runtime (Temurin)".to_string(),
                    detected_version: best_valid_major.map(|m| format!("Java {m}")),
                    required_version: hint
                        .target_major
                        .or(recommended_java_major)
                        .map(|m| format!("Java {m}")),
                    status: PrerequisiteStatus::Verifying,
                    guidance_available: true,
                    requires_user_consent: true,
                    explanation: hint.detail.clone().unwrap_or_else(|| {
                        "Verifying SHA-256 checksum and testing Java executable output."
                            .to_string()
                    }),
                    technical_detail: None,
                    official_source_url: Some(ADOPTIUM_RELEASES_URL.to_string()),
                    official_source_label: Some("Eclipse Adoptium Temurin".to_string()),
                }
            }
            ActiveJavaInstallStage::Failed => PrerequisiteItem {
                id: PrerequisiteComponentId::JavaRuntime,
                component_name: "Java Runtime (Temurin)".to_string(),
                detected_version: best_valid_major.map(|m| format!("Java {m}")),
                required_version: hint
                    .target_major
                    .or(recommended_java_major)
                    .map(|m| format!("Java {m}")),
                status: PrerequisiteStatus::Failed,
                guidance_available: true,
                requires_user_consent: true,
                explanation: hint.detail.clone().unwrap_or_else(|| {
                    "Guided Java installation failed before verification succeeded. Existing Java installations were left untouched."
                        .to_string()
                }),
                technical_detail: None,
                official_source_url: Some(ADOPTIUM_RELEASES_URL.to_string()),
                official_source_label: Some("Eclipse Adoptium Official Releases".to_string()),
            },
            ActiveJavaInstallStage::Cancelled => PrerequisiteItem {
                id: PrerequisiteComponentId::JavaRuntime,
                component_name: "Java Runtime (Temurin)".to_string(),
                detected_version: best_valid_major.map(|m| format!("Java {m}")),
                required_version: hint
                    .target_major
                    .or(recommended_java_major)
                    .map(|m| format!("Java {m}")),
                status: PrerequisiteStatus::Cancelled,
                guidance_available: true,
                requires_user_consent: true,
                explanation:
                    "Java installation was cancelled. Temporary files were cleaned up and existing Java runtimes were preserved."
                        .to_string(),
                technical_detail: None,
                official_source_url: Some(ADOPTIUM_RELEASES_URL.to_string()),
                official_source_label: Some("Eclipse Adoptium Official Releases".to_string()),
            },
            ActiveJavaInstallStage::Idle => build_detected_java_item(
                java_scan_run,
                &valid_java,
                best_valid_major,
                invalid_or_unverified_count,
                recommended_java_major,
                guided_supported,
            ),
        }
    } else {
        build_detected_java_item(
            java_scan_run,
            &valid_java,
            best_valid_major,
            invalid_or_unverified_count,
            recommended_java_major,
            guided_supported,
        )
    };

    // 5. PaperMC Java Compatibility (strictly separated from detection!)
    let compat_item = if let Some(paper_ver) = validated_paper_version.as_deref() {
        if !java_scan_run {
            PrerequisiteItem {
                id: PrerequisiteComponentId::JavaCompatibility,
                component_name: "PaperMC Java Compatibility".to_string(),
                detected_version: None,
                required_version: recommended_java_major.map(|m| format!("Java {m}")),
                status: PrerequisiteStatus::Unknown,
                guidance_available: true,
                requires_user_consent: false,
                explanation: format!(
                    "Run a Java scan first to check compatibility with PaperMC {paper_ver}."
                ),
                technical_detail: None,
                official_source_url: Some(ADOPTIUM_RELEASES_URL.to_string()),
                official_source_label: Some("Eclipse Adoptium Temurin".to_string()),
            }
        } else {
            let report = assess_compatibility(paper_ver, minimum_java_version, installations);
            match report.overall_status {
                OverallJavaCompatibility::Ready => PrerequisiteItem {
                    id: PrerequisiteComponentId::JavaCompatibility,
                    component_name: "PaperMC Java Compatibility".to_string(),
                    detected_version: best_valid_major.map(|m| format!("Java {m}")),
                    required_version: recommended_java_major
                        .or(minimum_java_version)
                        .map(|m| format!("Java {m}")),
                    status: PrerequisiteStatus::Ready,
                    guidance_available: false,
                    requires_user_consent: false,
                    explanation: format!(
                        "A verified Java runtime meets the requirement for PaperMC {paper_ver}."
                    ),
                    technical_detail: Some(report.requirement_source_note),
                    official_source_url: None,
                    official_source_label: None,
                },
                OverallJavaCompatibility::ActionRequired => PrerequisiteItem {
                    id: PrerequisiteComponentId::JavaCompatibility,
                    component_name: "PaperMC Java Compatibility".to_string(),
                    detected_version: best_valid_major.map(|m| format!("Java {m}")),
                    required_version: recommended_java_major
                        .or(minimum_java_version)
                        .map(|m| format!("Java {m}")),
                    status: if guided_supported {
                        PrerequisiteStatus::InstallationAvailable
                    } else {
                        PrerequisiteStatus::NeedsAttention
                    },
                    guidance_available: true,
                    requires_user_consent: true,
                    explanation: format!(
                        "Detected Java runtimes do not meet PaperMC {paper_ver}'s Java requirement. Review an official Java installation before hosting."
                    ),
                    technical_detail: Some(report.requirement_source_note),
                    official_source_url: Some(ADOPTIUM_RELEASES_URL.to_string()),
                    official_source_label: Some("Eclipse Adoptium Temurin".to_string()),
                },
                OverallJavaCompatibility::NeedsVerification
                | OverallJavaCompatibility::NotScanned => PrerequisiteItem {
                    id: PrerequisiteComponentId::JavaCompatibility,
                    component_name: "PaperMC Java Compatibility".to_string(),
                    detected_version: best_valid_major.map(|m| format!("Java {m}")),
                    required_version: recommended_java_major
                        .or(minimum_java_version)
                        .map(|m| format!("Java {m}")),
                    status: PrerequisiteStatus::Unknown,
                    guidance_available: true,
                    requires_user_consent: false,
                    explanation: report.requirement_source_note,
                    technical_detail: None,
                    official_source_url: Some(ADOPTIUM_RELEASES_URL.to_string()),
                    official_source_label: Some("Eclipse Adoptium Temurin".to_string()),
                },
            }
        }
    } else {
        PrerequisiteItem {
            id: PrerequisiteComponentId::JavaCompatibility,
            component_name: "PaperMC Java Compatibility".to_string(),
            detected_version: best_valid_major.map(|m| format!("Java {m}")),
            required_version: Some("Depends on PaperMC version".to_string()),
            status: PrerequisiteStatus::Unknown,
            guidance_available: true,
            requires_user_consent: false,
            explanation:
                "The required Java version depends on the Minecraft / PaperMC version you choose (for example, PaperMC 1.20.5–1.21.x uses Java 21; PaperMC 26.x uses Java 25)."
                    .to_string(),
            technical_detail: Some(
                "Select a target version in PaperMC Versions to run version-specific compatibility assessment."
                    .to_string(),
            ),
            official_source_url: None,
            official_source_label: None,
        }
    };

    // 6. Online Network Availability (only checked on explicit user action)
    let network_item = if !network_checked {
        PrerequisiteItem {
            id: PrerequisiteComponentId::PapermcNetwork,
            component_name: "Download & API Network Access".to_string(),
            detected_version: None,
            required_version: Some("HTTPS access (when downloading)".to_string()),
            status: PrerequisiteStatus::Unknown,
            guidance_available: false,
            requires_user_consent: false,
            explanation:
                "Network connectivity is not checked automatically. Check network before fetching PaperMC catalogs or downloading an approved Java runtime."
                    .to_string(),
            technical_detail: None,
            official_source_url: None,
            official_source_label: None,
        }
    } else if network_reachable == Some(true) {
        PrerequisiteItem {
            id: PrerequisiteComponentId::PapermcNetwork,
            component_name: "Download & API Network Access".to_string(),
            detected_version: Some("HTTPS reachable".to_string()),
            required_version: Some("HTTPS access".to_string()),
            status: PrerequisiteStatus::Ready,
            guidance_available: false,
            requires_user_consent: false,
            explanation:
                "PaperMC API endpoint responded over HTTPS. Official Java release metadata can be queried when you request an installation review."
                    .to_string(),
            technical_detail: None,
            official_source_url: None,
            official_source_label: None,
        }
    } else {
        PrerequisiteItem {
            id: PrerequisiteComponentId::PapermcNetwork,
            component_name: "Download & API Network Access".to_string(),
            detected_version: Some("Unreachable".to_string()),
            required_version: Some("HTTPS access".to_string()),
            status: PrerequisiteStatus::NeedsAttention,
            guidance_available: true,
            requires_user_consent: false,
            explanation:
                "Online connectivity check failed. Verify internet connection or Windows Firewall rules before requesting downloads."
                    .to_string(),
            technical_detail: None,
            official_source_url: None,
            official_source_label: None,
        }
    };

    PrerequisitesReport {
        checked_at_epoch_ms: current_epoch_ms(),
        host_os: readiness.host_os.clone(),
        host_arch: readiness.host_arch.clone(),
        selected_paper_version: validated_paper_version,
        recommended_java_major,
        guided_java_install_supported: guided_supported,
        items: vec![
            profile_item,
            storage_item,
            desktop_runtime_item,
            java_runtime_item,
            compat_item,
            network_item,
        ],
    }
}

fn build_detected_java_item(
    java_scan_run: bool,
    valid_java: &[&JavaCompatibilityCandidate],
    best_valid_major: Option<u32>,
    invalid_or_unverified_count: usize,
    recommended_java_major: Option<u32>,
    guided_supported: bool,
) -> PrerequisiteItem {
    if !java_scan_run {
        return PrerequisiteItem {
            id: PrerequisiteComponentId::JavaRuntime,
            component_name: "Java Runtime".to_string(),
            detected_version: None,
            required_version: recommended_java_major.map(|m| format!("Java {m}")),
            status: PrerequisiteStatus::Unknown,
            guidance_available: true,
            requires_user_consent: false,
            explanation:
                "Java has not been scanned yet. Minecraft Java Edition servers require a compatible Java runtime to launch PaperMC."
                    .to_string(),
            technical_detail: None,
            official_source_url: Some(ADOPTIUM_RELEASES_URL.to_string()),
            official_source_label: Some("Eclipse Adoptium Temurin".to_string()),
        };
    }

    if !valid_java.is_empty() {
        let versions_list: Vec<String> = valid_java
            .iter()
            .filter_map(|i| i.major_version.map(|m| format!("Java {m}")))
            .collect();
        return PrerequisiteItem {
            id: PrerequisiteComponentId::JavaRuntime,
            component_name: "Java Runtime".to_string(),
            detected_version: best_valid_major.map(|m| format!("Java {m}")),
            required_version: recommended_java_major.map(|m| format!("Java {m}")),
            status: PrerequisiteStatus::Ready,
            guidance_available: guided_supported,
            requires_user_consent: false,
            explanation: format!(
                "{} verified Java runtime(s) detected ({}).",
                valid_java.len(),
                versions_list.join(", ")
            ),
            technical_detail: if invalid_or_unverified_count > 0 {
                Some(format!(
                    "{invalid_or_unverified_count} additional unverified/invalid path(s) ignored."
                ))
            } else {
                None
            },
            official_source_url: Some(ADOPTIUM_RELEASES_URL.to_string()),
            official_source_label: Some("Eclipse Adoptium Temurin".to_string()),
        };
    }

    if invalid_or_unverified_count > 0 {
        return PrerequisiteItem {
            id: PrerequisiteComponentId::JavaRuntime,
            component_name: "Java Runtime".to_string(),
            detected_version: None,
            required_version: recommended_java_major.map(|m| format!("Java {m}")),
            status: if guided_supported {
                PrerequisiteStatus::InstallationAvailable
            } else {
                PrerequisiteStatus::NeedsAttention
            },
            guidance_available: true,
            requires_user_consent: true,
            explanation:
                "Java paths were discovered, but none passed executable validation. Review guided installation or install an official runtime manually."
                    .to_string(),
            technical_detail: Some(format!(
                "{invalid_or_unverified_count} unverified/invalid executable path(s) found."
            )),
            official_source_url: Some(ADOPTIUM_RELEASES_URL.to_string()),
            official_source_label: Some("Eclipse Adoptium Official Releases".to_string()),
        };
    }

    PrerequisiteItem {
        id: PrerequisiteComponentId::JavaRuntime,
        component_name: "Java Runtime".to_string(),
        detected_version: None,
        required_version: recommended_java_major.map(|m| format!("Java {m}")),
        status: if guided_supported {
            PrerequisiteStatus::InstallationAvailable
        } else {
            PrerequisiteStatus::Missing
        },
        guidance_available: true,
        requires_user_consent: true,
        explanation:
            "No working Java installation was detected. PaperMC needs Java to run Minecraft servers, and the required version depends on your PaperMC release."
                .to_string(),
        technical_detail: None,
        official_source_url: Some(ADOPTIUM_RELEASES_URL.to_string()),
        official_source_label: Some("Eclipse Adoptium Official Releases".to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profile_storage::PROFILE_SCHEMA_VERSION;

    fn sample_profile_state(status: StartupProfileStatus) -> StartupProfileState {
        StartupProfileState {
            status,
            schema_version: PROFILE_SCHEMA_VERSION,
            storage_ready: true,
            storage_directory: r"C:\AppData\profile".to_string(),
            profile_file_path: r"C:\AppData\profile\local-profile.json".to_string(),
            profile: None,
            onboarding_draft: None,
            corruption_error: None,
        }
    }

    fn sample_readiness(webview_state: WebView2DetectionState) -> SystemReadinessSnapshot {
        SystemReadinessSnapshot {
            checked_at_epoch_ms: 1734000000000,
            host_os: "windows".to_string(),
            host_arch: "x86_64".to_string(),
            app_version: "0.1.0".to_string(),
            target_server_software: "PaperMC".to_string(),
            storage_status: ReadinessCheckStatus::Ready,
            storage_directory: r"C:\AppData\profile".to_string(),
            storage_message: "Writable".to_string(),
            webview2_status: match webview_state {
                WebView2DetectionState::Detected => ReadinessCheckStatus::Ready,
                WebView2DetectionState::Missing => ReadinessCheckStatus::Missing,
                _ => ReadinessCheckStatus::Unknown,
            },
            webview2_message: "Probe message".to_string(),
            webview2_version: if webview_state == WebView2DetectionState::Detected {
                Some("131.0.2903.112".to_string())
            } else {
                None
            },
            webview2_detection_state: webview_state,
        }
    }

    #[test]
    fn never_collapses_unknown_webview2_or_unscanned_java_into_ready() {
        let report = build_prerequisites_report(
            &sample_profile_state(StartupProfileStatus::FirstLaunch),
            &sample_readiness(WebView2DetectionState::Unverified),
            None,
            None,
            false,
            &[],
            false,
            None,
            None,
        );

        let webview = report
            .items
            .iter()
            .find(|i| i.id == PrerequisiteComponentId::DesktopRuntime)
            .expect("webview2 item");
        assert_eq!(webview.status, PrerequisiteStatus::Unknown);

        let java = report
            .items
            .iter()
            .find(|i| i.id == PrerequisiteComponentId::JavaRuntime)
            .expect("java item");
        assert_eq!(java.status, PrerequisiteStatus::Unknown);
    }

    #[test]
    fn missing_java_on_windows_offers_installation_available_with_consent() {
        let report = build_prerequisites_report(
            &sample_profile_state(StartupProfileStatus::FirstLaunch),
            &sample_readiness(WebView2DetectionState::Detected),
            Some("1.21.11"),
            Some(21),
            true,
            &[],
            false,
            None,
            None,
        );

        assert!(report.guided_java_install_supported);
        assert_eq!(report.recommended_java_major, Some(21));

        let java = report
            .items
            .iter()
            .find(|i| i.id == PrerequisiteComponentId::JavaRuntime)
            .expect("java item");
        assert_eq!(java.status, PrerequisiteStatus::InstallationAvailable);
        assert!(java.requires_user_consent);
        assert!(java.guidance_available);
    }

    #[test]
    fn incompatible_java_is_flagged_separately_from_valid_detection() {
        let candidates = vec![JavaCompatibilityCandidate {
            id: "j17".to_string(),
            executable_path: r"C:\Java\17\bin\java.exe".to_string(),
            validation_status: JavaValidationStatus::DetectedValid,
            raw_version: Some("17.0.12".to_string()),
            major_version: Some(17),
            vendor: Some("Eclipse Adoptium".to_string()),
        }];

        let report = build_prerequisites_report(
            &sample_profile_state(StartupProfileStatus::ReturningUser),
            &sample_readiness(WebView2DetectionState::Detected),
            Some("1.21.11"),
            Some(21),
            true,
            &candidates,
            true,
            Some(true),
            None,
        );

        let java = report
            .items
            .iter()
            .find(|i| i.id == PrerequisiteComponentId::JavaRuntime)
            .expect("java item");
        assert_eq!(java.status, PrerequisiteStatus::Ready);

        let compat = report
            .items
            .iter()
            .find(|i| i.id == PrerequisiteComponentId::JavaCompatibility)
            .expect("compat item");
        assert_eq!(compat.status, PrerequisiteStatus::InstallationAvailable);
        assert!(compat.requires_user_consent);
    }

    #[test]
    fn active_install_hints_map_to_installing_verifying_failed_and_cancelled() {
        for (stage, expected) in [
            (
                ActiveJavaInstallStage::Downloading,
                PrerequisiteStatus::Installing,
            ),
            (
                ActiveJavaInstallStage::VerifyingArchive,
                PrerequisiteStatus::Verifying,
            ),
            (
                ActiveJavaInstallStage::Installing,
                PrerequisiteStatus::Installing,
            ),
            (
                ActiveJavaInstallStage::VerifyingRuntime,
                PrerequisiteStatus::Verifying,
            ),
            (ActiveJavaInstallStage::Failed, PrerequisiteStatus::Failed),
            (
                ActiveJavaInstallStage::Cancelled,
                PrerequisiteStatus::Cancelled,
            ),
        ] {
            let hint = JavaInstallSummaryHint {
                stage,
                target_major: Some(21),
                detail: Some("Step detail".to_string()),
            };
            let report = build_prerequisites_report(
                &sample_profile_state(StartupProfileStatus::FirstLaunch),
                &sample_readiness(WebView2DetectionState::Detected),
                Some("1.21.11"),
                Some(21),
                true,
                &[],
                true,
                Some(true),
                Some(&hint),
            );
            let java = report
                .items
                .iter()
                .find(|i| i.id == PrerequisiteComponentId::JavaRuntime)
                .expect("java item");
            assert_eq!(java.status, expected);
        }
    }
}
