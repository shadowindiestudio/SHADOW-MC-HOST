use crate::app_info::{get_foundation_info, AppFoundationInfo};
use crate::error::AppResult;

#[tauri::command]
pub fn get_app_foundation_info() -> AppResult<AppFoundationInfo> {
    Ok(get_foundation_info())
}
