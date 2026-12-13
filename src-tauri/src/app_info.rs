use serde::Serialize;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppFoundationInfo {
    pub app_name: &'static str,
    pub app_version: &'static str,
    pub runtime_framework: &'static str,
    pub target_server_software: &'static str,
    pub host_os: &'static str,
    pub host_arch: &'static str,
}

pub fn get_foundation_info() -> AppFoundationInfo {
    AppFoundationInfo {
        app_name: "SHADOW MC HOST",
        app_version: env!("CARGO_PKG_VERSION"),
        runtime_framework: "Tauri v2",
        target_server_software: "PaperMC",
        host_os: std::env::consts::OS,
        host_arch: std::env::consts::ARCH,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn foundation_info_reports_expected_metadata() {
        let info = get_foundation_info();
        assert_eq!(info.app_name, "SHADOW MC HOST");
        assert_eq!(info.runtime_framework, "Tauri v2");
        assert_eq!(info.target_server_software, "PaperMC");
        assert!(!info.app_version.is_empty());
        assert!(!info.host_os.is_empty());
        assert!(!info.host_arch.is_empty());
    }
}
