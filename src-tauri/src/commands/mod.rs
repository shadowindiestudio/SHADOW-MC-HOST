use crate::app_info::{get_foundation_info, AppFoundationInfo};
use crate::error::{AppError, AppResult};
use crate::java_compatibility::{
    assess_compatibility, JavaCompatibilityCandidate, PaperJavaCompatibilityReport,
};
use crate::java_detection::{scan_java_installations as run_java_scan, JavaScanReport};
use crate::papermc::{
    get_papermc_version_details as fetch_papermc_version_details,
    get_papermc_versions as fetch_papermc_versions, validate_minecraft_version, PaperCacheState,
    PaperVersionBuildsReport, PaperVersionsCatalog,
};
use tauri::State;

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

#[tauri::command]
pub async fn get_papermc_versions(
    cache: State<'_, PaperCacheState>,
    force_refresh: Option<bool>,
) -> AppResult<PaperVersionsCatalog> {
    fetch_papermc_versions(&cache, force_refresh.unwrap_or(false)).await
}

#[tauri::command]
pub async fn get_papermc_version_details(
    cache: State<'_, PaperCacheState>,
    version: String,
    force_refresh: Option<bool>,
) -> AppResult<PaperVersionBuildsReport> {
    fetch_papermc_version_details(&cache, &version, force_refresh.unwrap_or(false)).await
}

#[tauri::command]
pub fn assess_papermc_java_compatibility(
    cache: State<'_, PaperCacheState>,
    version: String,
    minimum_java_version: Option<u32>,
    installations: Vec<JavaCompatibilityCandidate>,
) -> AppResult<PaperJavaCompatibilityReport> {
    let validated_version = validate_minecraft_version(&version)?;
    let authoritative_min = cache
        .get_cached_minimum_java(&validated_version)
        .unwrap_or(minimum_java_version);
    Ok(assess_compatibility(
        &validated_version,
        authoritative_min,
        &installations,
    ))
}
