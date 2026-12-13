use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("Internal application error: {0}")]
    Internal(String),
    #[error("Invalid input: {0}")]
    InvalidInput(String),
    #[error("Network request failed: {0}")]
    Network(String),
    #[error("PaperMC API response error: {0}")]
    ApiResponse(String),
    #[error("Requested PaperMC version was not found: {0}")]
    VersionNotFound(String),
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SerializedError {
    code: &'static str,
    message: String,
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        let payload = match self {
            AppError::Internal(message) => SerializedError {
                code: "INTERNAL_ERROR",
                message: message.clone(),
            },
            AppError::InvalidInput(message) => SerializedError {
                code: "INVALID_INPUT",
                message: message.clone(),
            },
            AppError::Network(message) => SerializedError {
                code: "NETWORK_ERROR",
                message: message.clone(),
            },
            AppError::ApiResponse(message) => SerializedError {
                code: "API_RESPONSE_ERROR",
                message: message.clone(),
            },
            AppError::VersionNotFound(message) => SerializedError {
                code: "VERSION_NOT_FOUND",
                message: message.clone(),
            },
        };
        payload.serialize(serializer)
    }
}

pub type AppResult<T> = Result<T, AppError>;
