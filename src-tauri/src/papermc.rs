use crate::error::{AppError, AppResult};
use serde::{Deserialize, Deserializer, Serialize};
use std::cmp::Ordering;
use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const PAPERMC_API_BASE: &str = "https://fill.papermc.io/v3";
pub const PAPERMC_PROJECT_ID: &str = "paper";

const HTTP_TIMEOUT: Duration = Duration::from_secs(10);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const CACHE_TTL: Duration = Duration::from_secs(300);
const MAX_API_RESPONSE_BYTES: usize = 2 * 1024 * 1024;
const MAX_CACHED_VERSIONS: usize = 24;
const APP_USER_AGENT: &str = concat!(
    "SHADOW-MC-HOST/",
    env!("CARGO_PKG_VERSION"),
    " (https://github.com/shadowmchost/shadow-mc-host)"
);

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PaperVersionGroup {
    pub group: String,
    pub versions: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PaperVersionsCatalog {
    pub project_id: String,
    pub project_name: String,
    pub fetched_at_epoch_ms: u64,
    pub from_cache: bool,
    pub latest_version: Option<String>,
    pub groups: Vec<PaperVersionGroup>,
    pub versions: Vec<String>,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PaperSupportStatus {
    Supported,
    Unsupported,
    Unknown,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PaperBuildChannel {
    Alpha,
    Beta,
    Stable,
    Recommended,
    Unknown,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PaperBuildSummary {
    pub id: u64,
    pub time: String,
    pub channel: PaperBuildChannel,
    pub channel_raw: String,
    pub file_name: Option<String>,
    pub file_size_bytes: Option<u64>,
    pub sha256: Option<String>,
    pub download_url: Option<String>,
    pub commit_count: usize,
    pub latest_commit_summary: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PaperVersionBuildsReport {
    pub version_id: String,
    pub support_status: PaperSupportStatus,
    pub support_status_raw: Option<String>,
    pub support_end: Option<String>,
    pub minimum_java_version: Option<u32>,
    pub recommended_flags_count: usize,
    pub fetched_at_epoch_ms: u64,
    pub from_cache: bool,
    pub latest_stable_build_id: Option<u64>,
    pub latest_build_id: Option<u64>,
    pub builds: Vec<PaperBuildSummary>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedVersionDetails {
    pub version_id: String,
    pub support_status: PaperSupportStatus,
    pub support_status_raw: Option<String>,
    pub support_end: Option<String>,
    pub minimum_java_version: Option<u32>,
    pub recommended_flags_count: usize,
}

#[derive(Debug, Clone)]
struct CachedItem<T> {
    stored_at: Instant,
    value: T,
}

#[derive(Debug, Default)]
struct PaperCacheInner {
    versions_catalog: Option<CachedItem<PaperVersionsCatalog>>,
    version_details: HashMap<String, CachedItem<PaperVersionBuildsReport>>,
}

pub struct PaperCacheState {
    inner: Mutex<PaperCacheInner>,
    client: reqwest::Client,
}

impl Default for PaperCacheState {
    fn default() -> Self {
        let client = reqwest::Client::builder()
            .user_agent(APP_USER_AGENT)
            .connect_timeout(CONNECT_TIMEOUT)
            .timeout(HTTP_TIMEOUT)
            .redirect(build_papermc_api_redirect_policy())
            .build()
            .or_else(|_| {
                reqwest::Client::builder()
                    .redirect(reqwest::redirect::Policy::none())
                    .build()
            })
            .expect("Failed to initialize HTTP client for PaperMC API");

        Self {
            inner: Mutex::new(PaperCacheInner::default()),
            client,
        }
    }
}

impl PaperCacheState {
    pub fn client(&self) -> &reqwest::Client {
        &self.client
    }

    pub fn get_cached_minimum_java(&self, version_id: &str) -> Option<Option<u32>> {
        let guard = self.inner.lock().ok()?;
        let entry = guard.version_details.get(version_id)?;
        if entry.stored_at.elapsed() <= CACHE_TTL {
            Some(entry.value.minimum_java_version)
        } else {
            None
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HttpFetchOutcome {
    Ok(String),
    NotFound,
}

pub trait PaperTransport: Send + Sync {
    fn get_text<'a>(
        &'a self,
        url: &'a str,
    ) -> Pin<Box<dyn Future<Output = AppResult<HttpFetchOutcome>> + Send + 'a>>;
}

pub struct ReqwestPaperTransport<'a> {
    client: &'a reqwest::Client,
}

impl<'a> PaperTransport for ReqwestPaperTransport<'a> {
    fn get_text<'b>(
        &'b self,
        url: &'b str,
    ) -> Pin<Box<dyn Future<Output = AppResult<HttpFetchOutcome>> + Send + 'b>> {
        Box::pin(async move {
            let mut response = self
                .client
                .get(url)
                .header(reqwest::header::ACCEPT, "application/json")
                .send()
                .await
                .map_err(map_reqwest_error)?;

            let status = response.status();
            if status == reqwest::StatusCode::NOT_FOUND {
                return Ok(HttpFetchOutcome::NotFound);
            }
            if !status.is_success() {
                return Err(AppError::ApiResponse(format!(
                    "PaperMC API returned HTTP {} ({}).",
                    status.as_u16(),
                    status.canonical_reason().unwrap_or("Unexpected Status")
                )));
            }

            if let Some(len) = response.content_length() {
                if len as usize > MAX_API_RESPONSE_BYTES {
                    return Err(AppError::ApiResponse(
                        "PaperMC API response exceeded the maximum allowed size.".to_string(),
                    ));
                }
            }

            let mut buffer: Vec<u8> = Vec::new();
            while let Some(chunk) = response.chunk().await.map_err(map_reqwest_error)? {
                if buffer.len().saturating_add(chunk.len()) > MAX_API_RESPONSE_BYTES {
                    return Err(AppError::ApiResponse(
                        "PaperMC API response exceeded the maximum allowed size.".to_string(),
                    ));
                }
                buffer.extend_from_slice(&chunk);
            }

            let text = String::from_utf8(buffer).map_err(|_| {
                AppError::ApiResponse("PaperMC API returned non-UTF-8 response text.".to_string())
            })?;
            Ok(HttpFetchOutcome::Ok(text))
        })
    }
}

fn map_reqwest_error(err: reqwest::Error) -> AppError {
    if err.is_timeout() {
        AppError::Network(
            "Timed out waiting for PaperMC API. Check your internet connection and retry."
                .to_string(),
        )
    } else if err.is_connect() {
        AppError::Network(
            "Could not connect to PaperMC API (fill.papermc.io). Check your internet connection."
                .to_string(),
        )
    } else {
        AppError::Network("Network error while communicating with PaperMC API.".to_string())
    }
}

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|d| u64::try_from(d.as_millis()).ok())
        .unwrap_or(0)
}

pub const APPROVED_PAPERMC_API_HOSTS: &[&str] = &["fill.papermc.io"];
pub const APPROVED_PAPERMC_DOWNLOAD_HOSTS: &[&str] = &["fill.papermc.io", "fill-data.papermc.io"];
const MAX_PAPERMC_API_REDIRECTS: usize = 3;

fn validate_parsed_url_with_allowlist(
    url: &reqwest::Url,
    allowed_hosts: &[&str],
    context_label: &str,
) -> AppResult<()> {
    if url.scheme() != "https" {
        return Err(AppError::InvalidInput(format!(
            "Refused non-HTTPS PaperMC {context_label} URL."
        )));
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(AppError::InvalidInput(format!(
            "Refused PaperMC {context_label} URL with embedded credentials."
        )));
    }
    if let Some(port) = url.port() {
        if port != 443 {
            return Err(AppError::InvalidInput(format!(
                "Refused PaperMC {context_label} URL with non-standard HTTPS port."
            )));
        }
    }
    let Some(host) = url.host_str() else {
        return Err(AppError::InvalidInput(format!(
            "PaperMC {context_label} URL is missing a hostname."
        )));
    };
    let host_lower = host.to_ascii_lowercase();
    if !allowed_hosts.iter().any(|allowed| *allowed == host_lower) {
        return Err(AppError::InvalidInput(format!(
            "Refused unapproved PaperMC {context_label} host '{host_lower}'."
        )));
    }
    Ok(())
}

pub(crate) fn validate_parsed_papermc_api_url(url: &reqwest::Url) -> AppResult<()> {
    validate_parsed_url_with_allowlist(url, APPROVED_PAPERMC_API_HOSTS, "API")
}

pub(crate) fn validate_parsed_papermc_url(url: &reqwest::Url) -> AppResult<()> {
    validate_parsed_url_with_allowlist(url, APPROVED_PAPERMC_DOWNLOAD_HOSTS, "download")
}

fn validate_papermc_api_redirect_target(
    previous_count: usize,
    target: &reqwest::Url,
) -> Result<(), String> {
    if previous_count >= MAX_PAPERMC_API_REDIRECTS {
        return Err("Too many redirects while querying PaperMC API.".to_string());
    }
    validate_parsed_papermc_api_url(target).map_err(|err| err.to_string())
}

pub(crate) fn build_papermc_api_redirect_policy() -> reqwest::redirect::Policy {
    reqwest::redirect::Policy::custom(|attempt| {
        if let Err(reason) =
            validate_papermc_api_redirect_target(attempt.previous().len(), attempt.url())
        {
            return attempt.error(reason);
        }
        attempt.follow()
    })
}

pub fn validate_papermc_download_url(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    let parsed = reqwest::Url::parse(trimmed).map_err(|_| {
        AppError::InvalidInput("PaperMC download URL could not be parsed.".to_string())
    })?;
    validate_parsed_papermc_url(&parsed)?;
    Ok(trimmed.to_string())
}

pub fn validate_minecraft_version(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput(
            "Minecraft version cannot be empty.".to_string(),
        ));
    }
    if trimmed.len() > 32 {
        return Err(AppError::InvalidInput(
            "Minecraft version identifier is too long.".to_string(),
        ));
    }
    if trimmed.contains("..") {
        return Err(AppError::InvalidInput(
            "Minecraft version contains an invalid sequence.".to_string(),
        ));
    }
    if !trimmed.as_bytes().first().is_some_and(u8::is_ascii_digit) {
        return Err(AppError::InvalidInput(
            "Minecraft version must begin with a version number.".to_string(),
        ));
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
    {
        return Err(AppError::InvalidInput(
            "Minecraft version contains unsupported characters.".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

pub async fn get_papermc_versions(
    cache: &PaperCacheState,
    force_refresh: bool,
) -> AppResult<PaperVersionsCatalog> {
    let transport = ReqwestPaperTransport {
        client: &cache.client,
    };
    get_papermc_versions_with_transport(cache, &transport, force_refresh).await
}

pub async fn get_papermc_versions_with_transport(
    cache: &PaperCacheState,
    transport: &dyn PaperTransport,
    force_refresh: bool,
) -> AppResult<PaperVersionsCatalog> {
    if !force_refresh {
        if let Ok(guard) = cache.inner.lock() {
            if let Some(entry) = &guard.versions_catalog {
                if entry.stored_at.elapsed() <= CACHE_TTL {
                    let mut cached = entry.value.clone();
                    cached.from_cache = true;
                    return Ok(cached);
                }
            }
        }
    }

    let catalog = fetch_papermc_versions_with_transport(transport).await?;

    if let Ok(mut guard) = cache.inner.lock() {
        guard.versions_catalog = Some(CachedItem {
            stored_at: Instant::now(),
            value: catalog.clone(),
        });
    }

    Ok(catalog)
}

pub async fn get_papermc_version_details(
    cache: &PaperCacheState,
    version: &str,
    force_refresh: bool,
) -> AppResult<PaperVersionBuildsReport> {
    let transport = ReqwestPaperTransport {
        client: &cache.client,
    };
    get_papermc_version_details_with_transport(cache, &transport, version, force_refresh).await
}

pub async fn get_papermc_version_details_with_transport(
    cache: &PaperCacheState,
    transport: &dyn PaperTransport,
    version: &str,
    force_refresh: bool,
) -> AppResult<PaperVersionBuildsReport> {
    let validated_version = validate_minecraft_version(version)?;

    if !force_refresh {
        if let Ok(guard) = cache.inner.lock() {
            if let Some(entry) = guard.version_details.get(&validated_version) {
                if entry.stored_at.elapsed() <= CACHE_TTL {
                    let mut cached = entry.value.clone();
                    cached.from_cache = true;
                    return Ok(cached);
                }
            }
        }
    }

    let report =
        fetch_papermc_version_details_with_transport(transport, &validated_version).await?;

    if let Ok(mut guard) = cache.inner.lock() {
        if guard.version_details.len() >= MAX_CACHED_VERSIONS
            && !guard.version_details.contains_key(&validated_version)
        {
            if let Some(oldest_key) = guard
                .version_details
                .iter()
                .min_by_key(|(_, entry)| entry.stored_at)
                .map(|(k, _)| k.clone())
            {
                guard.version_details.remove(&oldest_key);
            }
        }
        guard.version_details.insert(
            validated_version,
            CachedItem {
                stored_at: Instant::now(),
                value: report.clone(),
            },
        );
    }

    Ok(report)
}

pub async fn fetch_papermc_versions_with_transport(
    transport: &dyn PaperTransport,
) -> AppResult<PaperVersionsCatalog> {
    let url = format!("{PAPERMC_API_BASE}/projects/{PAPERMC_PROJECT_ID}");
    match transport.get_text(&url).await? {
        HttpFetchOutcome::Ok(body) => parse_versions_catalog_json(&body, current_epoch_ms()),
        HttpFetchOutcome::NotFound => Err(AppError::ApiResponse(
            "PaperMC project endpoint returned 404 Not Found.".to_string(),
        )),
    }
}

pub async fn fetch_papermc_version_details_with_transport(
    transport: &dyn PaperTransport,
    version: &str,
) -> AppResult<PaperVersionBuildsReport> {
    let validated_version = validate_minecraft_version(version)?;
    let details_url =
        format!("{PAPERMC_API_BASE}/projects/{PAPERMC_PROJECT_ID}/versions/{validated_version}");
    let builds_url = format!("{details_url}/builds");

    // Fetch version details first so unknown (404) or unreachable failures short-circuit immediately.
    let details_raw = match transport.get_text(&details_url).await? {
        HttpFetchOutcome::Ok(text) => text,
        HttpFetchOutcome::NotFound => {
            return Err(AppError::VersionNotFound(format!(
                "PaperMC does not list Minecraft version '{validated_version}'."
            )));
        }
    };

    let details = parse_version_details_json(&details_raw, &validated_version)?;

    let builds_raw = match transport.get_text(&builds_url).await? {
        HttpFetchOutcome::Ok(text) => text,
        HttpFetchOutcome::NotFound => {
            return Err(AppError::VersionNotFound(format!(
                "No PaperMC build list found for Minecraft version '{validated_version}'."
            )));
        }
    };

    let builds = parse_builds_json(&builds_raw)?;

    let latest_build_id = builds.first().map(|b| b.id);
    let latest_stable_build_id = builds
        .iter()
        .find(|b| {
            matches!(
                b.channel,
                PaperBuildChannel::Stable | PaperBuildChannel::Recommended
            )
        })
        .map(|b| b.id);

    Ok(PaperVersionBuildsReport {
        version_id: details.version_id,
        support_status: details.support_status,
        support_status_raw: details.support_status_raw,
        support_end: details.support_end,
        minimum_java_version: details.minimum_java_version,
        recommended_flags_count: details.recommended_flags_count,
        fetched_at_epoch_ms: current_epoch_ms(),
        from_cache: false,
        latest_stable_build_id,
        latest_build_id,
        builds,
    })
}

fn deserialize_null_default<'de, D, T>(deserializer: D) -> Result<T, D::Error>
where
    T: Default + Deserialize<'de>,
    D: Deserializer<'de>,
{
    let opt = Option::<T>::deserialize(deserializer)?;
    Ok(opt.unwrap_or_default())
}

#[derive(Debug, Deserialize)]
struct RawProjectResponse {
    project: RawProjectMeta,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    versions: HashMap<String, Vec<String>>,
}

#[derive(Debug, Deserialize)]
struct RawProjectMeta {
    id: String,
    name: String,
}

#[derive(Debug, Deserialize)]
struct RawVersionDetailsResponse {
    version: RawVersionMeta,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    #[allow(dead_code)]
    builds: Vec<u64>,
}

#[derive(Debug, Deserialize)]
struct RawVersionMeta {
    id: String,
    support: Option<RawSupportMeta>,
    java: Option<RawJavaMeta>,
}

#[derive(Debug, Deserialize)]
struct RawSupportMeta {
    status: Option<String>,
    end: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawJavaMeta {
    version: Option<RawJavaVersionBound>,
    flags: Option<RawJavaFlags>,
}

#[derive(Debug, Deserialize)]
struct RawJavaVersionBound {
    minimum: Option<u32>,
}

#[derive(Debug, Deserialize)]
struct RawJavaFlags {
    #[serde(default, deserialize_with = "deserialize_null_default")]
    recommended: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct RawBuildEntry {
    id: u64,
    time: String,
    channel: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    commits: Vec<RawBuildCommit>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    downloads: HashMap<String, RawBuildDownload>,
}

#[derive(Debug, Deserialize)]
struct RawBuildCommit {
    message: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawBuildDownload {
    name: Option<String>,
    size: Option<u64>,
    url: Option<String>,
    checksums: Option<RawBuildChecksums>,
}

#[derive(Debug, Deserialize)]
struct RawBuildChecksums {
    sha256: Option<String>,
}

fn parse_group_tuple(group: &str) -> Option<(u32, u32)> {
    let mut parts = group.trim().split('.');
    let major: u32 = parts.next()?.parse().ok()?;
    let minor: u32 = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    Some((major, minor))
}

fn compare_groups_desc(a: &str, b: &str) -> Ordering {
    match (parse_group_tuple(a), parse_group_tuple(b)) {
        (Some(ta), Some(tb)) => tb.cmp(&ta),
        (Some(_), None) => Ordering::Less,
        (None, Some(_)) => Ordering::Greater,
        (None, None) => b.cmp(a),
    }
}

fn is_prerelease_version(version: &str) -> bool {
    let lower = version.to_ascii_lowercase();
    lower.contains("-rc")
        || lower.contains("-pre")
        || lower.contains("-snapshot")
        || lower.contains("-alpha")
        || lower.contains("-beta")
}

pub fn parse_versions_catalog_json(
    raw: &str,
    fetched_at_epoch_ms: u64,
) -> AppResult<PaperVersionsCatalog> {
    let parsed: RawProjectResponse = serde_json::from_str(raw).map_err(|_| {
        AppError::ApiResponse("PaperMC versions payload could not be parsed.".to_string())
    })?;

    let project_id = parsed.project.id.trim().to_string();
    let project_name = parsed.project.name.trim().to_string();
    if project_id.is_empty()
        || project_name.is_empty()
        || !project_id.eq_ignore_ascii_case(PAPERMC_PROJECT_ID)
    {
        return Err(AppError::ApiResponse(
            "PaperMC API returned unexpected project metadata.".to_string(),
        ));
    }

    let mut groups: Vec<PaperVersionGroup> = parsed
        .versions
        .into_iter()
        .filter_map(|(group_name, versions)| {
            let group_clean = group_name.trim().to_string();
            if group_clean.is_empty() {
                return None;
            }
            let valid_versions: Vec<String> = versions
                .into_iter()
                .filter_map(|v| validate_minecraft_version(&v).ok())
                .collect();
            if valid_versions.is_empty() {
                None
            } else {
                Some(PaperVersionGroup {
                    group: group_clean,
                    versions: valid_versions,
                })
            }
        })
        .collect();

    groups.sort_by(|a, b| compare_groups_desc(&a.group, &b.group));

    let flattened: Vec<String> = groups
        .iter()
        .flat_map(|g| g.versions.iter().cloned())
        .collect();

    let latest_version = flattened
        .iter()
        .find(|v| !is_prerelease_version(v))
        .cloned()
        .or_else(|| flattened.first().cloned());

    Ok(PaperVersionsCatalog {
        project_id,
        project_name,
        fetched_at_epoch_ms,
        from_cache: false,
        latest_version,
        groups,
        versions: flattened,
    })
}

pub fn parse_version_details_json(
    raw: &str,
    expected_version: &str,
) -> AppResult<ParsedVersionDetails> {
    let parsed: RawVersionDetailsResponse = serde_json::from_str(raw).map_err(|_| {
        AppError::ApiResponse("PaperMC version details payload could not be parsed.".to_string())
    })?;

    let version_id = validate_minecraft_version(&parsed.version.id).map_err(|_| {
        AppError::ApiResponse("PaperMC returned an invalid version identifier.".to_string())
    })?;
    if version_id != expected_version {
        return Err(AppError::ApiResponse(format!(
            "PaperMC returned details for '{version_id}' instead of '{expected_version}'."
        )));
    }

    let (support_status, support_status_raw, support_end) = match parsed.version.support {
        Some(support) => {
            let raw_status = support
                .status
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let mapped = match raw_status
                .as_deref()
                .map(str::to_ascii_uppercase)
                .as_deref()
            {
                Some("SUPPORTED") => PaperSupportStatus::Supported,
                Some("UNSUPPORTED") => PaperSupportStatus::Unsupported,
                _ => PaperSupportStatus::Unknown,
            };
            let end = support
                .end
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            (mapped, raw_status, end)
        }
        None => (PaperSupportStatus::Unknown, None, None),
    };

    let (minimum_java_version, recommended_flags_count) = match parsed.version.java {
        Some(java_meta) => {
            let min = java_meta.version.and_then(|v| v.minimum).filter(|&m| m > 0);
            let flags_count = java_meta.flags.map(|f| f.recommended.len()).unwrap_or(0);
            (min, flags_count)
        }
        None => (None, 0),
    };

    Ok(ParsedVersionDetails {
        version_id,
        support_status,
        support_status_raw,
        support_end,
        minimum_java_version,
        recommended_flags_count,
    })
}

pub fn parse_builds_json(raw: &str) -> AppResult<Vec<PaperBuildSummary>> {
    let parsed: Vec<RawBuildEntry> = serde_json::from_str(raw).map_err(|_| {
        AppError::ApiResponse("PaperMC builds payload could not be parsed.".to_string())
    })?;

    let mut builds = Vec::with_capacity(parsed.len());
    for entry in parsed {
        if entry.id == 0 {
            return Err(AppError::ApiResponse(
                "PaperMC build list contained an invalid build ID (0).".to_string(),
            ));
        }
        let time = entry.time.trim().to_string();
        let channel_raw = entry.channel.trim().to_string();
        if time.is_empty() || channel_raw.is_empty() {
            return Err(AppError::ApiResponse(
                "PaperMC build list contained incomplete build metadata.".to_string(),
            ));
        }

        let channel = match channel_raw.to_ascii_uppercase().as_str() {
            "ALPHA" => PaperBuildChannel::Alpha,
            "BETA" => PaperBuildChannel::Beta,
            "STABLE" => PaperBuildChannel::Stable,
            "RECOMMENDED" => PaperBuildChannel::Recommended,
            _ => PaperBuildChannel::Unknown,
        };

        let server_dl = entry.downloads.get("server:default");
        let file_name = server_dl
            .and_then(|d| d.name.as_ref())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let file_size_bytes = server_dl.and_then(|d| d.size);
        let sha256 = server_dl
            .and_then(|d| d.checksums.as_ref())
            .and_then(|c| c.sha256.as_ref())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let download_url = server_dl
            .and_then(|d| d.url.as_ref())
            .and_then(|raw_url| validate_papermc_download_url(raw_url).ok());

        let commit_count = entry.commits.len();
        let latest_commit_summary = entry
            .commits
            .first()
            .and_then(|c| c.message.as_ref())
            .and_then(|msg| msg.lines().map(str::trim).find(|l| !l.is_empty()))
            .map(|line| line.chars().take(140).collect());

        builds.push(PaperBuildSummary {
            id: entry.id,
            time,
            channel,
            channel_raw,
            file_name,
            file_size_bytes,
            sha256,
            download_url,
            commit_count,
            latest_commit_summary,
        });
    }

    builds.sort_by_key(|a| std::cmp::Reverse(a.id));
    Ok(builds)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering as AtomicOrdering};

    #[allow(clippy::type_complexity)]
    struct MockTransport {
        handler: Box<dyn Fn(&str) -> AppResult<HttpFetchOutcome> + Send + Sync>,
    }

    impl PaperTransport for MockTransport {
        fn get_text<'a>(
            &'a self,
            url: &'a str,
        ) -> Pin<Box<dyn Future<Output = AppResult<HttpFetchOutcome>> + Send + 'a>> {
            let result = (self.handler)(url);
            Box::pin(async move { result })
        }
    }

    fn run_async<F: Future>(fut: F) -> F::Output {
        tauri::async_runtime::block_on(fut)
    }

    #[test]
    fn validates_minecraft_version_identifiers_safely() {
        assert_eq!(validate_minecraft_version(" 1.21.11 ").unwrap(), "1.21.11");
        assert_eq!(
            validate_minecraft_version("26.3-rc-3").unwrap(),
            "26.3-rc-3"
        );
        assert!(validate_minecraft_version("").is_err());
        assert!(validate_minecraft_version("abc").is_err());
        assert!(validate_minecraft_version(&"1".repeat(33)).is_err());
        assert!(validate_minecraft_version("../etc").is_err());
        assert!(validate_minecraft_version("1.21/builds").is_err());
        assert!(validate_minecraft_version("1.21?foo=bar").is_err());
        assert!(validate_minecraft_version("1.21 #frag").is_err());
    }

    #[test]
    fn parses_valid_versions_catalog_newest_first() {
        let raw = r#"{
            "project": { "id": "paper", "name": "Paper" },
            "versions": {
                "1.20": ["1.20.6", "1.20.4"],
                "26.4": ["26.4-rc-1"],
                "1.21": ["1.21.11", "1.21.10"],
                "26.3": ["26.3", "26.3-rc-3"]
            }
        }"#;

        let catalog = parse_versions_catalog_json(raw, 1734000000000).expect("valid catalog");
        assert_eq!(catalog.project_id, "paper");
        assert_eq!(catalog.groups[0].group, "26.4");
        assert_eq!(catalog.groups[1].group, "26.3");
        assert_eq!(catalog.groups[2].group, "1.21");
        assert_eq!(catalog.groups[3].group, "1.20");
        assert_eq!(catalog.latest_version.as_deref(), Some("26.3"));
        assert_eq!(catalog.versions.len(), 7);
    }

    #[test]
    fn handles_empty_versions_and_null_nullable_fields_gracefully() {
        let raw = r#"{
            "project": { "id": "paper", "name": "Paper" },
            "versions": {}
        }"#;
        let catalog = parse_versions_catalog_json(raw, 1734000000000).expect("empty catalog ok");
        assert!(catalog.groups.is_empty());
        assert!(catalog.versions.is_empty());
        assert_eq!(catalog.latest_version, None);

        let details_null = r#"{
            "version": {
                "id": "1.7.10",
                "support": { "status": "UNSUPPORTED", "end": null },
                "java": { "version": { "minimum": null }, "flags": { "recommended": null } }
            },
            "builds": null
        }"#;
        let parsed_details =
            parse_version_details_json(details_null, "1.7.10").expect("null fields ok");
        assert_eq!(parsed_details.minimum_java_version, None);
        assert_eq!(parsed_details.support_end, None);
        assert_eq!(parsed_details.recommended_flags_count, 0);

        let builds_null = r#"[{
            "id": 2025,
            "time": "2025-08-10T17:15:13Z",
            "channel": "STABLE",
            "commits": null,
            "downloads": null
        }]"#;
        let parsed_builds = parse_builds_json(builds_null).expect("null commits/downloads ok");
        assert_eq!(parsed_builds.len(), 1);
        assert_eq!(parsed_builds[0].commit_count, 0);
        assert_eq!(parsed_builds[0].file_name, None);
    }

    #[test]
    fn rejects_invalid_api_json_responses() {
        assert!(parse_versions_catalog_json("not json", 0).is_err());
        assert!(parse_versions_catalog_json(r#"{"versions":{}}"#, 0).is_err());
        assert!(parse_versions_catalog_json(
            r#"{"project":{"id":"velocity","name":"Velocity"},"versions":{}}"#,
            0
        )
        .is_err());
        assert!(parse_version_details_json(r#"{"version":{"id":"1.20.4"}}"#, "1.21.4").is_err());
        assert!(parse_builds_json(
            r#"[{"id":0,"time":"2026-01-01T00:00:00Z","channel":"STABLE"}]"#
        )
        .is_err());
    }

    #[test]
    fn parses_version_details_and_builds_correctly() {
        let details_raw = r#"{
            "version": {
                "id": "1.21.11",
                "support": { "status": "UNSUPPORTED", "end": "2026-06-15" },
                "java": {
                    "version": { "minimum": 21 },
                    "flags": { "recommended": ["-XX:+UseG1GC"] }
                }
            },
            "builds": [133, 132]
        }"#;

        let details = parse_version_details_json(details_raw, "1.21.11").expect("details");
        assert_eq!(details.support_status, PaperSupportStatus::Unsupported);
        assert_eq!(details.support_end.as_deref(), Some("2026-06-15"));
        assert_eq!(details.minimum_java_version, Some(21));
        assert_eq!(details.recommended_flags_count, 1);

        let builds_raw = r#"[
            {
                "id": 132,
                "time": "2026-06-01T10:00:00Z",
                "channel": "BETA",
                "commits": [],
                "downloads": {}
            },
            {
                "id": 133,
                "time": "2026-06-02T12:00:00Z",
                "channel": "STABLE",
                "commits": [{ "message": "Fix chunk loading bug\nDetailed body" }],
                "downloads": {
                    "server:default": {
                        "name": "paper-1.21.11-133.jar",
                        "size": 52000000,
                        "url": "https://fill-data.papermc.io/v1/objects/abc123/paper-1.21.11-133.jar",
                        "checksums": { "sha256": "abc123" }
                    }
                }
            }
        ]"#;

        let builds = parse_builds_json(builds_raw).expect("builds");
        assert_eq!(builds.len(), 2);
        assert_eq!(builds[0].id, 133);
        assert_eq!(builds[0].channel, PaperBuildChannel::Stable);
        assert_eq!(
            builds[0].file_name.as_deref(),
            Some("paper-1.21.11-133.jar")
        );
        assert_eq!(
            builds[0].download_url.as_deref(),
            Some("https://fill-data.papermc.io/v1/objects/abc123/paper-1.21.11-133.jar")
        );
        assert_eq!(
            builds[0].latest_commit_summary.as_deref(),
            Some("Fix chunk loading bug")
        );
        assert_eq!(builds[1].id, 132);
        assert_eq!(builds[1].channel, PaperBuildChannel::Beta);
        assert!(validate_papermc_download_url("https://evil.example/paper.jar").is_err());
        assert!(validate_papermc_download_url("http://fill-data.papermc.io/paper.jar").is_err());
    }

    #[test]
    fn mock_transport_short_circuits_on_404_and_network_failure() {
        let calls = AtomicUsize::new(0);
        let failing_transport = MockTransport {
            handler: Box::new(|_| {
                Err(AppError::Network(
                    "Could not connect to PaperMC API.".to_string(),
                ))
            }),
        };
        let err = run_async(fetch_papermc_versions_with_transport(&failing_transport))
            .expect_err("should propagate network failure");
        assert!(matches!(err, AppError::Network(_)));

        let not_found_transport = MockTransport {
            handler: Box::new(move |_| {
                calls.fetch_add(1, AtomicOrdering::SeqCst);
                Ok(HttpFetchOutcome::NotFound)
            }),
        };
        let not_found = run_async(fetch_papermc_version_details_with_transport(
            &not_found_transport,
            "1.99.9",
        ))
        .expect_err("should return VersionNotFound");
        assert!(matches!(not_found, AppError::VersionNotFound(_)));
    }

    #[test]
    fn cache_returns_cached_results_and_honors_force_refresh() {
        let cache = PaperCacheState::default();
        let hits = AtomicUsize::new(0);
        let transport = MockTransport {
            handler: Box::new(move |_| {
                hits.fetch_add(1, AtomicOrdering::SeqCst);
                Ok(HttpFetchOutcome::Ok(
                    r#"{"project":{"id":"paper","name":"Paper"},"versions":{"26.3":["26.3"]}}"#
                        .to_string(),
                ))
            }),
        };

        let first = run_async(get_papermc_versions_with_transport(
            &cache, &transport, false,
        ))
        .expect("first fetch");
        assert!(!first.from_cache);

        let second = run_async(get_papermc_versions_with_transport(
            &cache, &transport, false,
        ))
        .expect("cached fetch");
        assert!(second.from_cache);

        let third = run_async(get_papermc_versions_with_transport(
            &cache, &transport, true,
        ))
        .expect("forced refresh");
        assert!(!third.from_cache);
    }

    #[test]
    fn mock_transport_builds_full_version_report() {
        let transport = MockTransport {
            handler: Box::new(|url| {
                if url.ends_with("/builds") {
                    Ok(HttpFetchOutcome::Ok(
                        r#"[{"id":277,"time":"2026-12-12T21:58:22Z","channel":"STABLE","commits":[{"message":"Fix entity bug"}],"downloads":{"server:default":{"name":"paper-26.3-277.jar","size":55327850,"checksums":{"sha256":"deadbeef"}}}}]"#.to_string(),
                    ))
                } else {
                    Ok(HttpFetchOutcome::Ok(
                        r#"{"version":{"id":"26.3","support":{"status":"SUPPORTED"},"java":{"version":{"minimum":25},"flags":{"recommended":["-XX:+UseCompactObjectHeaders"]}}},"builds":[277]}"#.to_string(),
                    ))
                }
            }),
        };

        let report = run_async(fetch_papermc_version_details_with_transport(
            &transport, "26.3",
        ))
        .expect("should build report");
        assert_eq!(report.version_id, "26.3");
        assert_eq!(report.support_status, PaperSupportStatus::Supported);
        assert_eq!(report.minimum_java_version, Some(25));
        assert_eq!(report.latest_stable_build_id, Some(277));
        assert_eq!(report.builds.len(), 1);
    }

    #[test]
    fn papermc_api_redirect_validation_enforces_strict_allowlist_and_hop_limit() {
        let ok_url = reqwest::Url::parse("https://fill.papermc.io/v3/projects/paper").unwrap();
        assert!(validate_papermc_api_redirect_target(0, &ok_url).is_ok());
        assert!(validate_papermc_api_redirect_target(2, &ok_url).is_ok());
        assert!(validate_papermc_api_redirect_target(3, &ok_url).is_err());

        // Download CDN host is allowed for JAR downloads but refused for metadata API redirects.
        let cdn_url =
            reqwest::Url::parse("https://fill-data.papermc.io/v1/objects/abc/paper.jar").unwrap();
        assert!(validate_parsed_papermc_url(&cdn_url).is_ok());
        assert!(validate_papermc_api_redirect_target(0, &cdn_url).is_err());

        let rejected = [
            "http://fill.papermc.io/v3/projects/paper",
            "https://user:pass@fill.papermc.io/v3/projects/paper",
            "https://fill.papermc.io:8443/v3/projects/paper",
            "https://evil.example/v3/projects/paper",
            "https://fill.papermc.io.evil.example/v3/projects/paper",
        ];
        for raw in rejected {
            let parsed = reqwest::Url::parse(raw).unwrap();
            assert!(
                validate_papermc_api_redirect_target(0, &parsed).is_err(),
                "expected API redirect target to be rejected: {raw}"
            );
        }
    }
}
