use crate::java_detection::JavaValidationStatus;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DocumentedJavaRule {
    pub documented_recommended_java: u32,
    pub documented_range_label: &'static str,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JavaCompatibilityCandidate {
    pub id: String,
    pub executable_path: String,
    pub validation_status: JavaValidationStatus,
    pub raw_version: Option<String>,
    pub major_version: Option<u32>,
    pub vendor: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CompatibilityAssessmentStatus {
    Compatible,
    Incompatible,
    Unknown,
    ExecutableInvalid,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CompatibilityConfidence {
    Confirmed,
    Incompatible,
    Unknown,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum OverallJavaCompatibility {
    NotScanned,
    Ready,
    NeedsVerification,
    ActionRequired,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct JavaVersionCompatibilityAssessment {
    pub installation_id: String,
    pub executable_path: String,
    pub major_version: Option<u32>,
    pub raw_version: Option<String>,
    pub vendor: Option<String>,
    pub executable_validity: JavaValidationStatus,
    pub minimum_requirement_met: Option<bool>,
    pub matches_recommended: bool,
    pub compatibility_confidence: CompatibilityConfidence,
    pub status: CompatibilityAssessmentStatus,
    pub summary_label: String,
    pub explanation: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PaperJavaCompatibilityReport {
    pub version_id: String,
    pub minimum_java_version: Option<u32>,
    pub documented_recommended_java: Option<u32>,
    pub documented_range_label: Option<String>,
    pub requirement_source_note: String,
    pub overall_status: OverallJavaCompatibility,
    pub recommended_installation_id: Option<String>,
    pub compatible_count: usize,
    pub incompatible_count: usize,
    pub unknown_count: usize,
    pub invalid_executable_count: usize,
    pub assessments: Vec<JavaVersionCompatibilityAssessment>,
}

pub fn parse_mc_version_tuple(version_id: &str) -> Option<(u32, u32, u32)> {
    let base = version_id.trim().split('-').next()?.trim();
    if base.is_empty() {
        return None;
    }
    let mut parts = base.split('.');
    let major: u32 = parts.next()?.parse().ok()?;
    let minor: u32 = parts.next()?.parse().ok()?;
    let patch: u32 = match parts.next() {
        Some(p) => p.parse().ok()?,
        None => 0,
    };
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

/// Maps documented PaperMC "Getting Started" Java recommendations without inventing bounds.
pub fn lookup_documented_paper_rule(version_id: &str) -> Option<DocumentedJavaRule> {
    let (major, minor, patch) = parse_mc_version_tuple(version_id)?;

    match (major, minor, patch) {
        (1, 7..=11, _) => Some(DocumentedJavaRule {
            documented_recommended_java: 8,
            documented_range_label: "PaperMC 1.7.10–1.11 (Documented: Java 8)",
        }),
        (1, 12..=15, _) => Some(DocumentedJavaRule {
            documented_recommended_java: 11,
            documented_range_label: "PaperMC 1.12–1.16.4 (Documented: Java 11)",
        }),
        (1, 16, 0..=4) => Some(DocumentedJavaRule {
            documented_recommended_java: 11,
            documented_range_label: "PaperMC 1.12–1.16.4 (Documented: Java 11)",
        }),
        (1, 16, 5) => Some(DocumentedJavaRule {
            documented_recommended_java: 16,
            documented_range_label: "PaperMC 1.16.5 (Documented: Java 16)",
        }),
        (1, 17..=19, _) => Some(DocumentedJavaRule {
            documented_recommended_java: 17,
            documented_range_label: "PaperMC 1.17–1.19 (Documented: Java 17)",
        }),
        (1, 20..=21, _) => Some(DocumentedJavaRule {
            documented_recommended_java: 21,
            documented_range_label: "PaperMC 1.20–1.21 (Documented: Java 21)",
        }),
        (26, _, _) => Some(DocumentedJavaRule {
            documented_recommended_java: 25,
            documented_range_label: "PaperMC 26.x (Documented: Java 25)",
        }),
        _ => None,
    }
}

pub fn assess_compatibility(
    version_id: &str,
    minimum_java_version: Option<u32>,
    candidates: &[JavaCompatibilityCandidate],
) -> PaperJavaCompatibilityReport {
    let documented = lookup_documented_paper_rule(version_id);
    let documented_recommended_java = documented.map(|d| d.documented_recommended_java);
    let documented_range_label = documented.map(|d| d.documented_range_label.to_string());

    let requirement_source_note = match (minimum_java_version, documented) {
        (Some(min), Some(rule)) => format!(
            "PaperMC API minimum: Java {} for {}. Documented recommendation: Java {} ({}).",
            min, version_id, rule.documented_recommended_java, rule.documented_range_label
        ),
        (Some(min), None) => format!(
            "PaperMC API minimum: Java {} for {}. No documented upper-bound compatibility guidance is available for this version.",
            min, version_id
        ),
        (None, Some(rule)) => format!(
            "PaperMC API did not provide a version-specific minimum Java value for {}. Compatibility cannot be confirmed automatically (documented guidance: Java {}).",
            version_id, rule.documented_recommended_java
        ),
        (None, None) => format!(
            "PaperMC API did not provide Java requirements for {}, and no documented rule matches this version.",
            version_id
        ),
    };

    if candidates.is_empty() {
        return PaperJavaCompatibilityReport {
            version_id: version_id.to_string(),
            minimum_java_version,
            documented_recommended_java,
            documented_range_label,
            requirement_source_note,
            overall_status: OverallJavaCompatibility::NotScanned,
            recommended_installation_id: None,
            compatible_count: 0,
            incompatible_count: 0,
            unknown_count: 0,
            invalid_executable_count: 0,
            assessments: Vec::new(),
        };
    }

    let mut compatible_count = 0usize;
    let mut incompatible_count = 0usize;
    let mut unknown_count = 0usize;
    let mut invalid_executable_count = 0usize;

    let assessments: Vec<JavaVersionCompatibilityAssessment> = candidates
        .iter()
        .map(|candidate| {
            let assessed =
                assess_single_candidate(version_id, minimum_java_version, documented, candidate);
            match assessed.status {
                CompatibilityAssessmentStatus::Compatible => compatible_count += 1,
                CompatibilityAssessmentStatus::Incompatible => incompatible_count += 1,
                CompatibilityAssessmentStatus::Unknown => unknown_count += 1,
                CompatibilityAssessmentStatus::ExecutableInvalid => invalid_executable_count += 1,
            }
            assessed
        })
        .collect();

    let recommended_installation_id = assessments
        .iter()
        .filter(|a| a.status == CompatibilityAssessmentStatus::Compatible)
        .max_by_key(|a| (a.matches_recommended, a.major_version.unwrap_or(0)))
        .map(|a| a.installation_id.clone());

    let overall_status = if compatible_count > 0 {
        OverallJavaCompatibility::Ready
    } else if unknown_count > 0 {
        OverallJavaCompatibility::NeedsVerification
    } else {
        OverallJavaCompatibility::ActionRequired
    };

    PaperJavaCompatibilityReport {
        version_id: version_id.to_string(),
        minimum_java_version,
        documented_recommended_java,
        documented_range_label,
        requirement_source_note,
        overall_status,
        recommended_installation_id,
        compatible_count,
        incompatible_count,
        unknown_count,
        invalid_executable_count,
        assessments,
    }
}

fn assess_single_candidate(
    version_id: &str,
    minimum_java_version: Option<u32>,
    documented: Option<DocumentedJavaRule>,
    candidate: &JavaCompatibilityCandidate,
) -> JavaVersionCompatibilityAssessment {
    if candidate.validation_status == JavaValidationStatus::Invalid {
        return JavaVersionCompatibilityAssessment {
            installation_id: candidate.id.clone(),
            executable_path: candidate.executable_path.clone(),
            major_version: candidate.major_version,
            raw_version: candidate.raw_version.clone(),
            vendor: candidate.vendor.clone(),
            executable_validity: JavaValidationStatus::Invalid,
            minimum_requirement_met: None,
            matches_recommended: false,
            compatibility_confidence: CompatibilityConfidence::Unknown,
            status: CompatibilityAssessmentStatus::ExecutableInvalid,
            summary_label: "Executable Invalid".to_string(),
            explanation: "This Java executable failed validation or could not be executed, so PaperMC compatibility cannot be evaluated.".to_string(),
        };
    }

    if candidate.validation_status == JavaValidationStatus::Unverified {
        return JavaVersionCompatibilityAssessment {
            installation_id: candidate.id.clone(),
            executable_path: candidate.executable_path.clone(),
            major_version: candidate.major_version,
            raw_version: candidate.raw_version.clone(),
            vendor: candidate.vendor.clone(),
            executable_validity: JavaValidationStatus::Unverified,
            minimum_requirement_met: None,
            matches_recommended: false,
            compatibility_confidence: CompatibilityConfidence::Unknown,
            status: CompatibilityAssessmentStatus::Unknown,
            summary_label: "Unverified Runtime".to_string(),
            explanation: "The executable responded, but its Java version could not be parsed reliably, so compatibility with PaperMC cannot be confirmed.".to_string(),
        };
    }

    let Some(installed_major) = candidate.major_version else {
        return JavaVersionCompatibilityAssessment {
            installation_id: candidate.id.clone(),
            executable_path: candidate.executable_path.clone(),
            major_version: None,
            raw_version: candidate.raw_version.clone(),
            vendor: candidate.vendor.clone(),
            executable_validity: JavaValidationStatus::DetectedValid,
            minimum_requirement_met: None,
            matches_recommended: false,
            compatibility_confidence: CompatibilityConfidence::Unknown,
            status: CompatibilityAssessmentStatus::Unknown,
            summary_label: "Unknown Java Version".to_string(),
            explanation: "No major Java version number was detected for this runtime.".to_string(),
        };
    };

    let Some(api_min) = minimum_java_version else {
        return JavaVersionCompatibilityAssessment {
            installation_id: candidate.id.clone(),
            executable_path: candidate.executable_path.clone(),
            major_version: Some(installed_major),
            raw_version: candidate.raw_version.clone(),
            vendor: candidate.vendor.clone(),
            executable_validity: JavaValidationStatus::DetectedValid,
            minimum_requirement_met: None,
            matches_recommended: false,
            compatibility_confidence: CompatibilityConfidence::Unknown,
            status: CompatibilityAssessmentStatus::Unknown,
            summary_label: "Unknown".to_string(),
            explanation: format!(
                "Java {} is a valid executable, but PaperMC did not specify a minimum Java requirement for {}. Compatibility cannot be confirmed without guessing.",
                installed_major, version_id
            ),
        };
    };

    if installed_major < api_min {
        return JavaVersionCompatibilityAssessment {
            installation_id: candidate.id.clone(),
            executable_path: candidate.executable_path.clone(),
            major_version: Some(installed_major),
            raw_version: candidate.raw_version.clone(),
            vendor: candidate.vendor.clone(),
            executable_validity: JavaValidationStatus::DetectedValid,
            minimum_requirement_met: Some(false),
            matches_recommended: false,
            compatibility_confidence: CompatibilityConfidence::Incompatible,
            status: CompatibilityAssessmentStatus::Incompatible,
            summary_label: "Incompatible".to_string(),
            explanation: format!(
                "PaperMC {} requires at least Java {}, but this runtime is Java {}. Launching this server with Java {} will fail.",
                version_id, api_min, installed_major, installed_major
            ),
        };
    }

    match documented {
        Some(rule) if installed_major == rule.documented_recommended_java => {
            JavaVersionCompatibilityAssessment {
                installation_id: candidate.id.clone(),
                executable_path: candidate.executable_path.clone(),
                major_version: Some(installed_major),
                raw_version: candidate.raw_version.clone(),
                vendor: candidate.vendor.clone(),
                executable_validity: JavaValidationStatus::DetectedValid,
                minimum_requirement_met: Some(true),
                matches_recommended: true,
                compatibility_confidence: CompatibilityConfidence::Confirmed,
                status: CompatibilityAssessmentStatus::Compatible,
                summary_label: "Compatible (Recommended)".to_string(),
                explanation: format!(
                    "Java {} meets PaperMC {}'s minimum requirement (Java {}) and matches PaperMC's documented recommendation (Java {}).",
                    installed_major, version_id, api_min, rule.documented_recommended_java
                ),
            }
        }
        Some(rule) if installed_major < rule.documented_recommended_java => {
            JavaVersionCompatibilityAssessment {
                installation_id: candidate.id.clone(),
                executable_path: candidate.executable_path.clone(),
                major_version: Some(installed_major),
                raw_version: candidate.raw_version.clone(),
                vendor: candidate.vendor.clone(),
                executable_validity: JavaValidationStatus::DetectedValid,
                minimum_requirement_met: Some(true),
                matches_recommended: false,
                compatibility_confidence: CompatibilityConfidence::Confirmed,
                status: CompatibilityAssessmentStatus::Compatible,
                summary_label: "Compatible (Minimum Met)".to_string(),
                explanation: format!(
                    "Java {} meets PaperMC {}'s minimum requirement (Java {}). PaperMC documentation recommends Java {} for this branch.",
                    installed_major, version_id, api_min, rule.documented_recommended_java
                ),
            }
        }
        Some(rule) => JavaVersionCompatibilityAssessment {
            installation_id: candidate.id.clone(),
            executable_path: candidate.executable_path.clone(),
            major_version: Some(installed_major),
            raw_version: candidate.raw_version.clone(),
            vendor: candidate.vendor.clone(),
            executable_validity: JavaValidationStatus::DetectedValid,
            minimum_requirement_met: Some(true),
            matches_recommended: false,
            compatibility_confidence: CompatibilityConfidence::Unknown,
            status: CompatibilityAssessmentStatus::Unknown,
            summary_label: "Unknown (Newer Than Recommended)".to_string(),
            explanation: format!(
                "Java {} meets the minimum requirement (Java {}), but is newer than PaperMC's documented recommendation (Java {}) for {}. Compatibility with older PaperMC releases or plugins is unverified.",
                installed_major, api_min, rule.documented_recommended_java, version_id
            ),
        },
        None if installed_major == api_min => JavaVersionCompatibilityAssessment {
            installation_id: candidate.id.clone(),
            executable_path: candidate.executable_path.clone(),
            major_version: Some(installed_major),
            raw_version: candidate.raw_version.clone(),
            vendor: candidate.vendor.clone(),
            executable_validity: JavaValidationStatus::DetectedValid,
            minimum_requirement_met: Some(true),
            matches_recommended: true,
            compatibility_confidence: CompatibilityConfidence::Confirmed,
            status: CompatibilityAssessmentStatus::Compatible,
            summary_label: "Compatible (API Minimum)".to_string(),
            explanation: format!(
                "Java {} matches PaperMC {}'s declared minimum requirement (Java {}).",
                installed_major, version_id, api_min
            ),
        },
        None => JavaVersionCompatibilityAssessment {
            installation_id: candidate.id.clone(),
            executable_path: candidate.executable_path.clone(),
            major_version: Some(installed_major),
            raw_version: candidate.raw_version.clone(),
            vendor: candidate.vendor.clone(),
            executable_validity: JavaValidationStatus::DetectedValid,
            minimum_requirement_met: Some(true),
            matches_recommended: false,
            compatibility_confidence: CompatibilityConfidence::Unknown,
            status: CompatibilityAssessmentStatus::Unknown,
            summary_label: "Unknown (Unverified Upper Bound)".to_string(),
            explanation: format!(
                "Java {} exceeds PaperMC {}'s minimum requirement (Java {}), and no documented upper-bound rule is established for this Minecraft version.",
                installed_major, version_id, api_min
            ),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn valid_java(id: &str, major: u32) -> JavaCompatibilityCandidate {
        JavaCompatibilityCandidate {
            id: id.to_string(),
            executable_path: format!("C:\\Java\\jdk-{major}\\bin\\java.exe"),
            validation_status: JavaValidationStatus::DetectedValid,
            raw_version: Some(format!("{major}.0.1")),
            major_version: Some(major),
            vendor: Some("Eclipse Adoptium".to_string()),
        }
    }

    #[test]
    fn separates_executable_validity_minimum_met_recommended_and_confidence() {
        let candidates = vec![
            valid_java("j17", 17),
            valid_java("j21", 21),
            valid_java("j25", 25),
        ];

        let report_1_21 = assess_compatibility("1.21.11", Some(21), &candidates);
        assert_eq!(report_1_21.overall_status, OverallJavaCompatibility::Ready);
        assert_eq!(
            report_1_21.recommended_installation_id.as_deref(),
            Some("j21")
        );

        assert_eq!(
            report_1_21.assessments[0].executable_validity,
            JavaValidationStatus::DetectedValid
        );
        assert_eq!(
            report_1_21.assessments[0].minimum_requirement_met,
            Some(false)
        );
        assert_eq!(
            report_1_21.assessments[0].compatibility_confidence,
            CompatibilityConfidence::Incompatible
        );
        assert_eq!(
            report_1_21.assessments[0].status,
            CompatibilityAssessmentStatus::Incompatible
        );

        assert_eq!(
            report_1_21.assessments[1].executable_validity,
            JavaValidationStatus::DetectedValid
        );
        assert_eq!(
            report_1_21.assessments[1].minimum_requirement_met,
            Some(true)
        );
        assert!(report_1_21.assessments[1].matches_recommended);
        assert_eq!(
            report_1_21.assessments[1].compatibility_confidence,
            CompatibilityConfidence::Confirmed
        );
        assert_eq!(
            report_1_21.assessments[1].status,
            CompatibilityAssessmentStatus::Compatible
        );

        assert_eq!(
            report_1_21.assessments[2].executable_validity,
            JavaValidationStatus::DetectedValid
        );
        assert_eq!(
            report_1_21.assessments[2].minimum_requirement_met,
            Some(true)
        );
        assert!(!report_1_21.assessments[2].matches_recommended);
        assert_eq!(
            report_1_21.assessments[2].compatibility_confidence,
            CompatibilityConfidence::Unknown
        );
        assert_eq!(
            report_1_21.assessments[2].status,
            CompatibilityAssessmentStatus::Unknown
        );
    }

    #[test]
    fn distinguishes_executable_invalidity_and_unverified_versions_from_compatibility() {
        let candidates = vec![
            JavaCompatibilityCandidate {
                id: "broken".to_string(),
                executable_path: "C:\\Broken\\java.exe".to_string(),
                validation_status: JavaValidationStatus::Invalid,
                raw_version: None,
                major_version: None,
                vendor: None,
            },
            JavaCompatibilityCandidate {
                id: "unverified".to_string(),
                executable_path: "C:\\Custom\\java.exe".to_string(),
                validation_status: JavaValidationStatus::Unverified,
                raw_version: None,
                major_version: None,
                vendor: None,
            },
        ];

        let report = assess_compatibility("1.21.4", Some(21), &candidates);
        assert_eq!(
            report.overall_status,
            OverallJavaCompatibility::NeedsVerification
        );
        assert_eq!(
            report.assessments[0].executable_validity,
            JavaValidationStatus::Invalid
        );
        assert_eq!(report.assessments[0].minimum_requirement_met, None);
        assert_eq!(
            report.assessments[0].compatibility_confidence,
            CompatibilityConfidence::Unknown
        );
        assert_eq!(
            report.assessments[0].status,
            CompatibilityAssessmentStatus::ExecutableInvalid
        );

        assert_eq!(
            report.assessments[1].executable_validity,
            JavaValidationStatus::Unverified
        );
        assert_eq!(
            report.assessments[1].status,
            CompatibilityAssessmentStatus::Unknown
        );
    }

    #[test]
    fn returns_unknown_when_api_minimum_java_is_missing_instead_of_guessing() {
        let candidates = vec![valid_java("j21", 21)];
        let report = assess_compatibility("27.0-experimental", None, &candidates);
        assert_eq!(
            report.overall_status,
            OverallJavaCompatibility::NeedsVerification
        );
        assert_eq!(report.assessments[0].minimum_requirement_met, None);
        assert_eq!(
            report.assessments[0].compatibility_confidence,
            CompatibilityConfidence::Unknown
        );
        assert!(report.assessments[0]
            .explanation
            .contains("without guessing"));
    }

    #[test]
    fn handles_legacy_1_7_10_minimum_6_and_1_20_4_minimum_17() {
        let legacy_report = assess_compatibility("1.7.10", Some(6), &[valid_java("j8", 8)]);
        assert_eq!(
            legacy_report.assessments[0].status,
            CompatibilityAssessmentStatus::Compatible
        );
        assert!(legacy_report.assessments[0].matches_recommended);

        let report_1_20_4 = assess_compatibility(
            "1.20.4",
            Some(17),
            &[valid_java("j17", 17), valid_java("j21", 21)],
        );
        assert_eq!(report_1_20_4.compatible_count, 2);
        assert_eq!(
            report_1_20_4.recommended_installation_id.as_deref(),
            Some("j21")
        );
        assert!(!report_1_20_4.assessments[0].matches_recommended);
        assert!(report_1_20_4.assessments[1].matches_recommended);
    }
}
