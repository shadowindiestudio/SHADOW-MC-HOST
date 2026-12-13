use crate::app_info::{get_foundation_info, AppFoundationInfo};
use crate::error::{AppError, AppResult};
use crate::java_detection::{scan_java_installations as run_java_scan, JavaScanReport};

#[tauri::command]
pub fn get_app_foundation_info() -> AppResult<AppFoundationInfo> {
    Ok(get_foundation_info())
}

#[tauri::command]
pub async fn scan_java_installations() -> AppResult<JavaScanReport> {
    tauri::async_runtime::spawn_blocking(run_java_scan)
        .await
        .map_err(|err| AppError::Internal(format!("Java scan task failed: {err}")))
}
