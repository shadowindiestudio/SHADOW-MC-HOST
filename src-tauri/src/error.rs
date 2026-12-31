use serde::Serialize;
use thiserror::Error;

const MAX_SERIALIZED_ERROR_CHARS: usize = 600;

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
    #[error("Permission denied: {0}")]
    PermissionDenied(String),
    #[error("File or resource not found: {0}")]
    NotFound(String),
    #[error("File access failed: {0}")]
    FileAccess(String),
    #[error("Integrity verification failed: {0}")]
    IntegrityError(String),
    #[error("Operation cancelled: {0}")]
    Cancelled(String),
    #[error("State conflict: {0}")]
    Conflict(String),
    #[error("Recovery required: {0}")]
    RecoveryRequired(String),
    #[error("Unsupported environment: {0}")]
    UnsupportedEnvironment(String),
    #[error("Operation outcome is uncertain: {0}")]
    OutcomeUnknown(String),
}

/// Drops control/bidi characters, redacts common secret/token patterns, and caps
/// serialized error text length before returning errors across the Tauri IPC boundary.
pub fn sanitize_error_message(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c == '\r' || c == '\n' || c == '\t' {
                ' '
            } else {
                c
            }
        })
        .filter(|c| {
            !c.is_control()
                && !matches!(
                    *c,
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
        .collect();

    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let redacted = redact_secret_tokens(&collapsed);

    let mut out = String::new();
    for (idx, ch) in redacted.chars().enumerate() {
        if idx >= MAX_SERIALIZED_ERROR_CHARS {
            out.push('…');
            break;
        }
        out.push(ch);
    }
    if out.is_empty() {
        "An unexpected error occurred.".to_string()
    } else {
        out
    }
}

fn redact_secret_tokens(input: &str) -> String {
    let after_kv = redact_sensitive_key_values(input);
    redact_bearer_header(&after_kv)
}

const SENSITIVE_KEY_NAMES: [&str; 15] = [
    "rcon.password",
    "rcon_password",
    "rcon-password",
    "rconpassword",
    "access_token",
    "access-token",
    "accesstoken",
    "refresh_token",
    "refresh-token",
    "refreshtoken",
    "api_key",
    "api-key",
    "apikey",
    "password",
    "secret",
];

/// Checks whether `slice` starts with a known sensitive key name (or `token`)
/// immediately followed by an optional quote, optional whitespace, and `=` or `:`.
/// Returns `(prefix_end_byte_offset, value_start_byte_offset)` if matched.
fn match_sensitive_kv_at(slice: &str) -> Option<(usize, usize)> {
    let bytes = slice.as_bytes();
    if bytes.is_empty() {
        return None;
    }

    // Match compound sensitive keys first, then standalone `token`.
    let matched_key = SENSITIVE_KEY_NAMES
        .iter()
        .copied()
        .chain(std::iter::once("token"))
        .find(|key| {
            if slice.len() < key.len() {
                return false;
            }
            if !slice.is_char_boundary(key.len()) {
                return false;
            }
            slice[..key.len()].eq_ignore_ascii_case(key)
        })?;

    let mut idx = matched_key.len();
    // Optional closing quote right after key name (e.g. "password": "val").
    if idx < bytes.len() && matches!(bytes[idx], b'"' | b'\'') {
        idx += 1;
    }
    // Skip spaces between key and separator.
    while idx < bytes.len() && bytes[idx].is_ascii_whitespace() {
        idx += 1;
    }
    // Must have `=` or `:` so ordinary prose ("token count", "secret garden") stays untouched.
    if idx >= bytes.len() || !matches!(bytes[idx], b'=' | b':') {
        return None;
    }
    idx += 1;
    // Skip spaces between separator and value.
    while idx < bytes.len() && bytes[idx].is_ascii_whitespace() {
        idx += 1;
    }
    Some((idx, idx))
}

fn is_key_boundary(prev: Option<char>) -> bool {
    match prev {
        None => true,
        Some(c) => !c.is_ascii_alphanumeric(),
    }
}

fn consume_secret_value(after_prefix: &str) -> usize {
    let bytes = after_prefix.as_bytes();
    if bytes.is_empty() {
        return 0;
    }
    if matches!(bytes[0], b'"' | b'\'') {
        let quote = bytes[0];
        let mut idx = 1;
        while idx < bytes.len() {
            if bytes[idx] == b'\\' && idx + 1 < bytes.len() {
                idx += 2;
                continue;
            }
            if bytes[idx] == quote {
                return idx + 1;
            }
            idx += 1;
        }
        return after_prefix.len();
    }

    // Unquoted value: stop at delimiter or whitespace so adjacent text survives.
    after_prefix
        .find(|c: char| c.is_whitespace() || matches!(c, ',' | ';' | '"' | '\'' | ')' | ']' | '}'))
        .unwrap_or(after_prefix.len())
}

fn redact_sensitive_key_values(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut pos = 0;
    let mut prev_char: Option<char> = None;

    while pos < input.len() {
        let slice = &input[pos..];
        if is_key_boundary(prev_char) {
            if let Some((prefix_end, value_start)) = match_sensitive_kv_at(slice) {
                let value_slice = &slice[value_start..];
                let value_len = consume_secret_value(value_slice);
                if value_len > 0 {
                    out.push_str(&slice[..prefix_end]);
                    // Preserve surrounding quotes when redacting JSON/quoted values.
                    if let Some(q) = value_slice
                        .chars()
                        .next()
                        .filter(|c| *c == '"' || *c == '\'')
                    {
                        out.push(q);
                        out.push_str("[REDACTED]");
                        if value_len >= 2 && value_slice[..value_len].ends_with(q) {
                            out.push(q);
                        }
                    } else {
                        out.push_str("[REDACTED]");
                    }
                    let consumed = value_start + value_len;
                    prev_char = slice[..consumed].chars().last();
                    pos += consumed;
                    continue;
                }
            }
        }
        let Some(ch) = slice.chars().next() else {
            break;
        };
        out.push(ch);
        prev_char = Some(ch);
        pos += ch.len_utf8();
    }
    out
}

fn redact_bearer_header(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut pos = 0;
    let mut prev_char: Option<char> = None;
    let needle = "bearer";

    while pos < input.len() {
        let slice = &input[pos..];
        if is_key_boundary(prev_char)
            && slice.len() > needle.len()
            && slice.is_char_boundary(needle.len())
            && slice[..needle.len()].eq_ignore_ascii_case(needle)
        {
            let after_word = &slice[needle.len()..];
            if let Some(first_ws) = after_word.chars().next() {
                if first_ws.is_whitespace() {
                    let ws_len = after_word
                        .find(|c: char| !c.is_whitespace())
                        .unwrap_or(after_word.len());
                    let after_ws = &after_word[ws_len..];
                    let val_len = consume_secret_value(after_ws);
                    if val_len > 0 {
                        let prefix_len = needle.len() + ws_len;
                        out.push_str(&slice[..prefix_len]);
                        out.push_str("[REDACTED]");
                        let consumed = prefix_len + val_len;
                        prev_char = slice[..consumed].chars().last();
                        pos += consumed;
                        continue;
                    }
                }
            }
        }
        let Some(ch) = slice.chars().next() else {
            break;
        };
        out.push(ch);
        prev_char = Some(ch);
        pos += ch.len_utf8();
    }
    out
}

impl AppError {
    pub fn code(&self) -> &'static str {
        match self {
            AppError::Internal(_) => "INTERNAL_ERROR",
            AppError::InvalidInput(_) => "INVALID_INPUT",
            AppError::Network(_) => "NETWORK_ERROR",
            AppError::ApiResponse(_) => "API_RESPONSE_ERROR",
            AppError::VersionNotFound(_) => "VERSION_NOT_FOUND",
            AppError::PermissionDenied(_) => "PERMISSION_DENIED",
            AppError::NotFound(_) => "NOT_FOUND",
            AppError::FileAccess(_) => "FILE_ACCESS_ERROR",
            AppError::IntegrityError(_) => "INTEGRITY_ERROR",
            AppError::Cancelled(_) => "OPERATION_CANCELLED",
            AppError::Conflict(_) => "STATE_CONFLICT",
            AppError::RecoveryRequired(_) => "RECOVERY_REQUIRED",
            AppError::UnsupportedEnvironment(_) => "UNSUPPORTED_ENVIRONMENT",
            AppError::OutcomeUnknown(_) => "OUTCOME_UNKNOWN",
        }
    }

    fn raw_message(&self) -> &str {
        match self {
            AppError::Internal(m)
            | AppError::InvalidInput(m)
            | AppError::Network(m)
            | AppError::ApiResponse(m)
            | AppError::VersionNotFound(m)
            | AppError::PermissionDenied(m)
            | AppError::NotFound(m)
            | AppError::FileAccess(m)
            | AppError::IntegrityError(m)
            | AppError::Cancelled(m)
            | AppError::Conflict(m)
            | AppError::RecoveryRequired(m)
            | AppError::UnsupportedEnvironment(m)
            | AppError::OutcomeUnknown(m) => m,
        }
    }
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
        let payload = SerializedError {
            code: self.code(),
            message: sanitize_error_message(self.raw_message()),
        };
        payload.serialize(serializer)
    }
}

pub type AppResult<T> = Result<T, AppError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_error_message_redacts_secrets_and_control_chars() {
        let raw = "Failed connecting\n\u{202E}with Bearer abc.def.ghi and rcon.password=hunter2 api_key=XYZ123";
        let sanitized = sanitize_error_message(raw);
        assert!(!sanitized.contains("abc.def.ghi"));
        assert!(!sanitized.contains("hunter2"));
        assert!(!sanitized.contains("XYZ123"));
        assert!(!sanitized.contains('\u{202E}'));
        assert!(!sanitized.contains('\n'));
        assert!(sanitized.contains("[REDACTED]"));
    }

    #[test]
    fn error_codes_preserve_legacy_and_expose_stage15_categories() {
        assert_eq!(AppError::Internal("x".into()).code(), "INTERNAL_ERROR");
        assert_eq!(AppError::InvalidInput("x".into()).code(), "INVALID_INPUT");
        assert_eq!(AppError::Network("x".into()).code(), "NETWORK_ERROR");
        assert_eq!(
            AppError::ApiResponse("x".into()).code(),
            "API_RESPONSE_ERROR"
        );
        assert_eq!(
            AppError::VersionNotFound("x".into()).code(),
            "VERSION_NOT_FOUND"
        );
        assert_eq!(
            AppError::PermissionDenied("x".into()).code(),
            "PERMISSION_DENIED"
        );
        assert_eq!(AppError::NotFound("x".into()).code(), "NOT_FOUND");
        assert_eq!(AppError::FileAccess("x".into()).code(), "FILE_ACCESS_ERROR");
        assert_eq!(
            AppError::IntegrityError("x".into()).code(),
            "INTEGRITY_ERROR"
        );
        assert_eq!(
            AppError::Cancelled("x".into()).code(),
            "OPERATION_CANCELLED"
        );
        assert_eq!(AppError::Conflict("x".into()).code(), "STATE_CONFLICT");
        assert_eq!(
            AppError::RecoveryRequired("x".into()).code(),
            "RECOVERY_REQUIRED"
        );
        assert_eq!(
            AppError::UnsupportedEnvironment("x".into()).code(),
            "UNSUPPORTED_ENVIRONMENT"
        );
        assert_eq!(
            AppError::OutcomeUnknown("x".into()).code(),
            "OUTCOME_UNKNOWN"
        );
    }

    #[test]
    fn sanitize_error_message_caps_length() {
        let long = "a".repeat(900);
        let sanitized = sanitize_error_message(&long);
        assert!(sanitized.chars().count() <= MAX_SERIALIZED_ERROR_CHARS + 1);
        assert!(sanitized.ends_with('…'));
    }

    #[test]
    fn s151_sanitize_redacts_variants_preserves_prose_and_protects_truncation_boundary() {
        let variants = concat!(
            "password = secretOne; ",
            "PASSWORD: secretTwo, ",
            "\"password\": \"my spaced pass\", ",
            "api-key=keyDash ",
            "apiKey=keyCamel ",
            "access_token=accTok123 ",
            "refresh_token=refTok456 ",
            "RCON_PASSWORD=rconBang! ",
            "Authorization: Bearer jwt.part.sig",
        );
        let cleaned = sanitize_error_message(variants);
        for leaked in [
            "secretOne",
            "secretTwo",
            "my spaced pass",
            "keyDash",
            "keyCamel",
            "accTok123",
            "refTok456",
            "rconBang!",
            "jwt.part.sig",
        ] {
            assert!(
                !cleaned.contains(leaked),
                "leaked secret: {leaked} in {cleaned}"
            );
        }

        // Ordinary prose without `=` / `:` separator or Bearer prefix must remain readable.
        let prose = "Invalid token count in manifest near secret garden setting.";
        assert_eq!(sanitize_error_message(prose), prose);

        // Credential straddling MAX_SERIALIZED_ERROR_CHARS must be redacted before truncation.
        let prefix = "p".repeat(MAX_SERIALIZED_ERROR_CHARS - 12);
        let boundary = format!("{prefix} password=SUPERSECRETVALUE999999999");
        let truncated = sanitize_error_message(&boundary);
        assert!(!truncated.contains("SUPERSECRET"));
        assert!(truncated.ends_with('…'));
    }
}
