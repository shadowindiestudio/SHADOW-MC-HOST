use crate::error::{AppError, AppResult};
use crate::java_installer::is_symlink_or_reparse_point;
use crate::server_config::{load_server_properties_in_dir, ServerPropertiesStatus};
use crate::server_instances::{
    read_instance_record_in_dir, resolve_instances_root, resolve_managed_instance_dir,
    validate_instance_id, verify_existing_instance_containment, InstanceLifecycleState,
};
use crate::server_lifecycle::ServerProcessManager;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::env;
use std::fs;
use std::io::Read;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub const DEFAULT_MINECRAFT_PORT: u16 = 25565;
const SUBPROCESS_TIMEOUT: Duration = Duration::from_secs(2);
const MAX_CAPTURE_BYTES: usize = 256 * 1024;
const MAX_INTERFACES: usize = 32;
const MAX_PRIVATE_IPS: usize = 16;

pub const TAILSCALE_DOWNLOAD_URL: &str = "https://tailscale.com/download";
pub const TAILSCALE_DOCS_URL: &str = "https://tailscale.com/kb";
pub const ZEROTIER_DOWNLOAD_URL: &str = "https://www.zerotier.com/download/";
pub const ZEROTIER_DOCS_URL: &str = "https://docs.zerotier.com/";

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GetNetworkConnectivitySnapshotInput {
    pub instance_id: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DetectionConfidence {
    High,
    Medium,
    Low,
    None,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LanDetectionStatus {
    Detected,
    NoUsableInterfaces,
    Unavailable,
    Unsupported,
    Failed,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PrivateNetworkClientStatus {
    NotDetected,
    InstalledStatusUnknown,
    InstalledDisconnected,
    ConnectedUsable,
    ConnectedNoAddress,
    DetectionUnavailable,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ListeningStatus {
    ServerStopped,
    ServerStarting,
    ServerStopping,
    ServerFailed,
    Listening,
    NotListening,
    Unknown,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum BindAddressKind {
    BlankAllInterfaces,
    UnspecifiedAllInterfaces,
    PrivateIpv4,
    LoopbackOnly,
    SpecificIpv4OrIpv6,
    Invalid,
    Unknown,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SuitabilityStatus {
    Suitable,
    Caution,
    Blocked,
    Unknown,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum UnknownCheckStatus {
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LanInterfaceCandidate {
    pub interface_id: String,
    pub adapter_name: String,
    pub ipv4_address: String,
    pub is_primary_hint: bool,
    pub audience_explanation: String,
    pub prerequisites: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LanDiagnostics {
    pub status: LanDetectionStatus,
    pub confidence: DetectionConfidence,
    pub interfaces: Vec<LanInterfaceCandidate>,
    pub multiple_interfaces_detected: bool,
    pub summary: String,
    pub evidence: Vec<String>,
    pub unknown_reasons: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PrivateNetworkDiagnostics {
    pub provider: String,
    pub status: PrivateNetworkClientStatus,
    pub confidence: DetectionConfidence,
    pub client_detected: bool,
    pub addresses: Vec<String>,
    pub primary_address: Option<String>,
    pub summary: String,
    pub guidance: String,
    pub official_download_url: String,
    pub official_docs_url: String,
    pub evidence: Vec<String>,
    pub unknown_reasons: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MethodSuitability {
    pub method: String,
    pub status: SuitabilityStatus,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DirectConnectionDiagnostics {
    pub configured_port: Option<u16>,
    pub raw_server_port: Option<String>,
    pub port_valid: bool,
    pub port_using_default: bool,
    pub server_ip_raw: Option<String>,
    pub bind_address_kind: BindAddressKind,
    pub bind_address_explanation: String,
    pub server_properties_status: String,
    pub online_mode: Option<bool>,
    pub whitelist_enabled: Option<bool>,
    pub process_running: bool,
    pub process_pid: Option<u32>,
    pub listening_status: ListeningStatus,
    pub listening_address: Option<String>,
    pub listening_confidence: DetectionConfidence,
    pub listening_evidence: Vec<String>,
    pub listening_unknown_reason: Option<String>,
    pub port_forwarding_status: UnknownCheckStatus,
    pub firewall_status: UnknownCheckStatus,
    pub public_reachability_status: UnknownCheckStatus,
    pub public_reachability_note: String,
    pub suitabilities: Vec<MethodSuitability>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NetworkConnectivitySnapshot {
    pub instance_id: String,
    pub instance_name: String,
    pub host_os: String,
    pub checked_at_epoch_ms: u64,
    pub lifecycle_state: InstanceLifecycleState,
    pub server_running: bool,
    pub lan: LanDiagnostics,
    pub tailscale: PrivateNetworkDiagnostics,
    pub zerotier: PrivateNetworkDiagnostics,
    pub direct: DirectConnectionDiagnostics,
    pub privacy_note: String,
}

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

fn sanitize_single_line(raw: &str, max_chars: usize) -> String {
    raw.chars()
        .filter(|c| {
            !c.is_control()
                && !matches!(
                    *c,
                    '\u{2028}'
                        | '\u{2029}'
                        | '\u{202A}'..='\u{202E}'
                        | '\u{2066}'..='\u{2069}'
                )
        })
        .take(max_chars)
        .collect::<String>()
        .trim()
        .to_string()
}

pub fn is_usable_private_lan_ipv4(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    if ip.is_loopback()
        || ip.is_unspecified()
        || ip.is_link_local()
        || ip.is_multicast()
        || ip.is_broadcast()
    {
        return false;
    }
    // Exclude RFC 6598 CGNAT (100.64.0.0/10) so Tailscale/ISP CGNAT addresses are not mislabeled as LAN.
    if o[0] == 100 && (64..=127).contains(&o[1]) {
        return false;
    }
    // Strictly allow RFC 1918 private LAN ranges only.
    o[0] == 10 || (o[0] == 172 && (16..=31).contains(&o[1])) || (o[0] == 192 && o[1] == 168)
}

pub fn is_tailscale_ipv4(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    o[0] == 100 && (64..=127).contains(&o[1])
}

pub fn is_tailscale_ipv6(ip: Ipv6Addr) -> bool {
    let s = ip.segments();
    s[0] == 0xfd7a && s[1] == 0x115c && s[2] == 0xa1e0
}

pub fn is_usable_private_vpn_ipv4(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    if ip.is_loopback()
        || ip.is_unspecified()
        || ip.is_link_local()
        || ip.is_multicast()
        || ip.is_broadcast()
    {
        return false;
    }
    // RFC 1918 or RFC 6598 CGNAT (used by Tailscale and some ZeroTier managed routes).
    o[0] == 10
        || (o[0] == 172 && (16..=31).contains(&o[1]))
        || (o[0] == 192 && o[1] == 168)
        || (o[0] == 100 && (64..=127).contains(&o[1]))
}

pub fn is_usable_private_vpn_ipv6(ip: Ipv6Addr) -> bool {
    if ip.is_loopback() || ip.is_unspecified() || ip.is_multicast() {
        return false;
    }
    let s = ip.segments();
    // Reject IPv4-mapped IPv6 (::ffff:0:0/96) and link-local (fe80::/10).
    if s[0] == 0 && s[1] == 0 && s[2] == 0 && s[3] == 0 && s[4] == 0 && s[5] == 0xffff {
        return false;
    }
    if (s[0] & 0xffc0) == 0xfe80 {
        return false;
    }
    // Accept ULA fc00::/7 (includes Tailscale fd7a:115c:a1e0::/48).
    (s[0] & 0xfe00) == 0xfc00
}

fn parse_strict_cidr_ip(raw_cidr: &str) -> Option<IpAddr> {
    let trimmed = raw_cidr.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some((ip_part, prefix_part)) = trimmed.split_once('/') {
        if prefix_part.contains('/')
            || prefix_part.is_empty()
            || !prefix_part.bytes().all(|b| b.is_ascii_digit())
        {
            return None;
        }
        let prefix = prefix_part.parse::<u8>().ok()?;
        let ip = ip_part.trim().parse::<IpAddr>().ok()?;
        match ip {
            IpAddr::V4(_) if prefix <= 32 => Some(ip),
            IpAddr::V6(_) if prefix <= 128 => Some(ip),
            _ => None,
        }
    } else {
        trimmed.parse::<IpAddr>().ok()
    }
}

pub fn parse_server_port_setting(
    raw_port: Option<&str>,
    props_present: bool,
) -> (Option<u16>, bool, bool) {
    if !props_present {
        return (Some(DEFAULT_MINECRAFT_PORT), true, true);
    }
    let Some(raw) = raw_port else {
        return (Some(DEFAULT_MINECRAFT_PORT), true, true);
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return (Some(DEFAULT_MINECRAFT_PORT), true, true);
    }
    match trimmed.parse::<u16>() {
        Ok(port) if port >= 1 => (Some(port), true, false),
        _ => (None, false, false),
    }
}

pub fn classify_bind_address(raw_server_ip: Option<&str>) -> (BindAddressKind, String) {
    let Some(raw) = raw_server_ip else {
        return (
            BindAddressKind::BlankAllInterfaces,
            "server-ip is blank (the normal PaperMC default). Minecraft listens on all local network interfaces, which allows LAN, Tailscale, ZeroTier, and properly forwarded direct connections.".to_string(),
        );
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return (
            BindAddressKind::BlankAllInterfaces,
            "server-ip is blank (the normal PaperMC default). Minecraft listens on all local network interfaces, which allows LAN, Tailscale, ZeroTier, and properly forwarded direct connections.".to_string(),
        );
    }
    let Ok(ip) = trimmed.parse::<IpAddr>() else {
        let safe = sanitize_single_line(trimmed, 80);
        return (
            BindAddressKind::Invalid,
            format!("server-ip value '{safe}' is not a valid IPv4 or IPv6 address. PaperMC may fail to bind until this is cleared or corrected."),
        );
    };
    match ip {
        IpAddr::V4(v4) if v4.is_unspecified() => (
            BindAddressKind::UnspecifiedAllInterfaces,
            "server-ip is set to 0.0.0.0, which binds to all IPv4 interfaces (similar to leaving it blank).".to_string(),
        ),
        IpAddr::V6(v6) if v6.is_unspecified() => (
            BindAddressKind::UnspecifiedAllInterfaces,
            "server-ip is set to ::, which binds to all IPv6 interfaces (dual-stack behavior depends on OS/Java settings).".to_string(),
        ),
        IpAddr::V4(v4) if v4.is_loopback() => (
            BindAddressKind::LoopbackOnly,
            "server-ip is set to a loopback address (127.x.x.x). Only players on this exact PC can connect; LAN, Tailscale, ZeroTier, and internet players will be blocked.".to_string(),
        ),
        IpAddr::V6(v6) if v6.is_loopback() => (
            BindAddressKind::LoopbackOnly,
            "server-ip is set to ::1 (loopback). Only players on this exact PC can connect; other devices will be blocked.".to_string(),
        ),
        IpAddr::V4(v4) if is_usable_private_lan_ipv4(v4) => (
            BindAddressKind::PrivateIpv4,
            format!("server-ip is pinned to private IPv4 {v4}. Only connections arriving on that specific address can reach Minecraft; other interfaces (such as Tailscale or another LAN adapter) may not work unless you leave server-ip blank."),
        ),
        other => (
            BindAddressKind::SpecificIpv4OrIpv6,
            format!("server-ip is pinned to {other}. Only connections arriving on that exact address can reach Minecraft."),
        ),
    }
}

fn read_bounded_stream<R: Read>(mut reader: R) -> String {
    let mut buffer = Vec::new();
    let mut chunk = [0u8; 4096];
    while buffer.len() < MAX_CAPTURE_BYTES {
        match reader.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                let remaining = MAX_CAPTURE_BYTES - buffer.len();
                buffer.extend_from_slice(&chunk[..n.min(remaining)]);
            }
            Err(_) => break,
        }
    }
    String::from_utf8_lossy(&buffer).into_owned()
}

fn path_is_symlink_or_reparse_point(path: &Path) -> bool {
    match fs::symlink_metadata(path) {
        Ok(meta) => is_symlink_or_reparse_point(&meta),
        Err(_) => true,
    }
}

fn run_fixed_readonly_command(
    executable: &Path,
    args: &[&str],
    timeout: Duration,
) -> Result<(bool, String, String), String> {
    if !executable.is_absolute() {
        return Err("Refused to execute a non-absolute binary path.".to_string());
    }
    let meta =
        fs::symlink_metadata(executable).map_err(|e| format!("Executable unavailable: {e}"))?;
    if is_symlink_or_reparse_point(&meta) {
        return Err("Refused to execute a symbolic link or reparse point.".to_string());
    }
    if !meta.is_file() {
        return Err("Target path is not a regular file.".to_string());
    }

    let mut cmd = Command::new(executable);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start read-only diagnostic command: {e}"))?;

    let stdout_handle = child
        .stdout
        .take()
        .map(|s| thread::spawn(move || read_bounded_stream(s)));
    let stderr_handle = child
        .stderr
        .take()
        .map(|s| thread::spawn(move || read_bounded_stream(s)));

    let start = Instant::now();
    let exit_ok = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status.success()),
            Ok(None) => {
                if start.elapsed() >= timeout {
                    let _ = child.kill();
                    let _ = child.wait();
                    break Err("Diagnostic command timed out.".to_string());
                }
                thread::sleep(Duration::from_millis(20));
            }
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                break Err(format!("Failed while waiting for diagnostic command: {e}"));
            }
        }
    };

    // Only block on pipe reader joins when the child exited cleanly.
    // After a timeout kill, a grandchild process could still hold the pipe open and hang join().
    let ok = match exit_ok {
        Ok(status_ok) => status_ok,
        Err(err) => {
            drop(stdout_handle);
            drop(stderr_handle);
            return Err(err);
        }
    };
    let stdout = stdout_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();
    let stderr = stderr_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();
    Ok((ok, stdout, stderr))
}

#[cfg(windows)]
fn system32_binary(name: &str) -> Option<PathBuf> {
    // Targets 64-bit Windows builds where SystemRoot\System32 resolves natively (no WOW64 redirection).
    let root = env::var_os("SystemRoot")
        .or_else(|| env::var_os("WINDIR"))
        .map(PathBuf::from)?;
    if !root.is_absolute() {
        return None;
    }
    let sys32 = root.join("System32");
    if !sys32.is_dir() || path_is_symlink_or_reparse_point(&sys32) {
        return None;
    }
    let path = sys32.join(name);
    if path.is_file() && !path_is_symlink_or_reparse_point(&path) {
        Some(path)
    } else {
        None
    }
}

pub fn make_lan_interface_id(adapter_name: &str, ipv4: &str) -> String {
    let cleaned: String = format!("{adapter_name}_{ipv4}")
        .to_ascii_lowercase()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.' {
                c
            } else {
                '_'
            }
        })
        .take(64)
        .collect();
    if cleaned.is_empty() {
        "lan_iface".to_string()
    } else {
        cleaned
    }
}

fn is_likely_virtual_adapter_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.contains("tailscale")
        || lower.contains("zerotier")
        || lower.contains("vethernet")
        || lower.contains("virtualbox")
        || lower.contains("vmware")
        || lower.contains("hyper-v")
        || lower.contains("loopback")
        || lower.contains("wsl")
        || lower.contains("docker")
}

#[allow(dead_code)]
pub fn parse_windows_ipconfig_interfaces(
    output: &str,
) -> (Vec<LanInterfaceCandidate>, Vec<String>) {
    let (ifaces, skipped, _recognized) = parse_windows_ipconfig_interfaces_checked(output);
    (ifaces, skipped)
}

pub fn parse_windows_ipconfig_interfaces_checked(
    output: &str,
) -> (Vec<LanInterfaceCandidate>, Vec<String>, bool) {
    let mut results = Vec::new();
    let mut skipped_notes = Vec::new();
    let mut seen_ips = HashSet::new();
    let mut current_adapter: Option<String> = None;
    let mut adapter_disconnected = false;
    let mut recognized_format = false;

    for raw_line in output.lines() {
        let trimmed_end = raw_line.trim_end();
        if trimmed_end.is_empty() {
            continue;
        }
        let lower_line = trimmed_end.to_ascii_lowercase();
        if lower_line.contains("windows ip configuration")
            || lower_line.contains("subnet mask")
            || lower_line.contains("default gateway")
        {
            recognized_format = true;
        }
        // Adapter headers start at column 0 and end with ':'.
        if !raw_line.starts_with(' ')
            && !raw_line.starts_with('\t')
            && trimmed_end.ends_with(':')
            && !lower_line.starts_with("windows ip configuration")
        {
            let name = trimmed_end.trim_end_matches(':').trim();
            current_adapter = Some(sanitize_single_line(name, 80));
            adapter_disconnected = false;
            continue;
        }

        let trimmed = trimmed_end.trim();
        let lower = trimmed.to_ascii_lowercase();
        if lower.contains("media disconnected") {
            recognized_format = true;
            adapter_disconnected = true;
            continue;
        }
        if adapter_disconnected {
            continue;
        }

        if lower.contains("ipv4") {
            recognized_format = true;
            if let Some(idx) = trimmed.rfind(':') {
                let candidate_raw = trimmed[idx + 1..]
                    .trim()
                    .split('(')
                    .next()
                    .unwrap_or("")
                    .trim();
                let Ok(ip) = candidate_raw.parse::<Ipv4Addr>() else {
                    continue;
                };
                let adapter = current_adapter
                    .clone()
                    .unwrap_or_else(|| "Local Network Adapter".to_string());
                if is_tailscale_ipv4(ip) {
                    skipped_notes.push(format!(
                        "Excluded {ip} on '{adapter}' from LAN list (Tailscale/CGNAT range)."
                    ));
                    continue;
                }
                if !is_usable_private_lan_ipv4(ip) {
                    skipped_notes.push(format!(
                        "Excluded {ip} on '{adapter}' from LAN list (not a private RFC 1918 LAN address)."
                    ));
                    continue;
                }
                if is_likely_virtual_adapter_name(&adapter)
                    && (adapter.to_ascii_lowercase().contains("zerotier")
                        || adapter.to_ascii_lowercase().contains("tailscale"))
                {
                    skipped_notes.push(format!(
                        "Excluded {ip} on '{adapter}' from LAN list (private VPN virtual adapter)."
                    ));
                    continue;
                }
                if !seen_ips.insert(ip) {
                    continue;
                }
                if results.len() >= MAX_INTERFACES {
                    break;
                }
                let is_primary_hint = !is_likely_virtual_adapter_name(&adapter);
                results.push(LanInterfaceCandidate {
                    interface_id: make_lan_interface_id(&adapter, &ip.to_string()),
                    adapter_name: adapter,
                    ipv4_address: ip.to_string(),
                    is_primary_hint,
                    audience_explanation: "For friends or family connected to the same home Wi-Fi or router network.".to_string(),
                    prerequisites: vec![
                        "Both devices must be on the same local router/Wi-Fi network (not a guest network with device isolation).".to_string(),
                        "The Minecraft server must be running and listening on the configured port.".to_string(),
                        "Windows Firewall on this PC must allow incoming connections for Java/Minecraft on your Private network.".to_string(),
                    ],
                });
            }
        }
    }

    // Prefer non-virtual adapters first.
    results.sort_by(|a, b| {
        b.is_primary_hint
            .cmp(&a.is_primary_hint)
            .then_with(|| a.adapter_name.cmp(&b.adapter_name))
            .then_with(|| a.ipv4_address.cmp(&b.ipv4_address))
    });

    (results, skipped_notes, recognized_format)
}

fn detect_lan_interfaces() -> LanDiagnostics {
    #[cfg(windows)]
    {
        let Some(ipconfig) = system32_binary("ipconfig.exe") else {
            return LanDiagnostics {
                status: LanDetectionStatus::Unavailable,
                confidence: DetectionConfidence::None,
                interfaces: Vec::new(),
                multiple_interfaces_detected: false,
                summary: "Windows ipconfig.exe was not found in System32, so local LAN adapters could not be enumerated.".to_string(),
                evidence: Vec::new(),
                unknown_reasons: vec!["System32/ipconfig.exe unavailable.".to_string()],
            };
        };

        match run_fixed_readonly_command(&ipconfig, &[], SUBPROCESS_TIMEOUT) {
            Ok((true, stdout, _stderr)) => {
                let (interfaces, skipped, recognized) =
                    parse_windows_ipconfig_interfaces_checked(&stdout);
                if !recognized {
                    return LanDiagnostics {
                        status: LanDetectionStatus::Unavailable,
                        confidence: DetectionConfidence::None,
                        interfaces: Vec::new(),
                        multiple_interfaces_detected: false,
                        summary: "LAN adapter output could not be parsed reliably (empty or non-English/unrecognized Windows ipconfig format).".to_string(),
                        evidence: vec!["Read-only System32\\ipconfig.exe returned no recognized English adapter structure.".to_string()],
                        unknown_reasons: vec!["Localized or unrecognized ipconfig output is not guessed; check your local IPv4 address in Windows Network Settings.".to_string()],
                    };
                }
                if interfaces.is_empty() {
                    return LanDiagnostics {
                        status: LanDetectionStatus::NoUsableInterfaces,
                        confidence: DetectionConfidence::Medium,
                        interfaces: Vec::new(),
                        multiple_interfaces_detected: false,
                        summary: "No private IPv4 LAN addresses were detected. Connect to a Wi-Fi or Ethernet network and refresh.".to_string(),
                        evidence: skipped,
                        unknown_reasons: vec!["No active RFC 1918 IPv4 addresses reported by ipconfig.".to_string()],
                    };
                }
                let multiple = interfaces.len() > 1;
                let summary = if multiple {
                    format!(
                        "Detected {} possible private LAN IPv4 addresses. Multiple active adapters exist (for example Wi-Fi, Ethernet, or virtual adapters), so friends on your home network may need the primary router adapter address.",
                        interfaces.len()
                    )
                } else {
                    "Detected 1 private IPv4 LAN address. Having an address does not guarantee reachability until the server is running and Windows Firewall allows local connections.".to_string()
                };
                let mut evidence = vec![format!(
                    "Enumerated via read-only System32\\ipconfig.exe ({} usable private IPv4 interface(s)).",
                    interfaces.len()
                )];
                evidence.extend(skipped);
                LanDiagnostics {
                    status: LanDetectionStatus::Detected,
                    confidence: DetectionConfidence::Medium,
                    interfaces,
                    multiple_interfaces_detected: multiple,
                    summary,
                    evidence,
                    unknown_reasons: vec![
                        "Presence of a local IP does not verify router guest-isolation settings or Windows Firewall rules.".to_string(),
                    ],
                }
            }
            Ok((false, _stdout, stderr)) => {
                let sanitized = sanitize_single_line(&stderr, 160);
                let reason = if sanitized.is_empty() {
                    "Windows ipconfig.exe exited unsuccessfully.".to_string()
                } else {
                    sanitized
                };
                LanDiagnostics {
                    status: LanDetectionStatus::Failed,
                    confidence: DetectionConfidence::None,
                    interfaces: Vec::new(),
                    multiple_interfaces_detected: false,
                    summary: "Could not read local network adapters from Windows.".to_string(),
                    evidence: Vec::new(),
                    unknown_reasons: vec![reason],
                }
            }
            Err(err) => {
                let sanitized = sanitize_single_line(&err, 160);
                let reason = if sanitized.is_empty() {
                    "Local network interface detection failed or timed out.".to_string()
                } else {
                    sanitized
                };
                LanDiagnostics {
                    status: LanDetectionStatus::Failed,
                    confidence: DetectionConfidence::None,
                    interfaces: Vec::new(),
                    multiple_interfaces_detected: false,
                    summary: "Local network interface detection failed or timed out.".to_string(),
                    evidence: Vec::new(),
                    unknown_reasons: vec![reason],
                }
            }
        }
    }

    #[cfg(not(windows))]
    {
        LanDiagnostics {
            status: LanDetectionStatus::Unsupported,
            confidence: DetectionConfidence::None,
            interfaces: Vec::new(),
            multiple_interfaces_detected: false,
            summary:
                "Read-only LAN adapter enumeration is implemented for Windows 10/11 desktop hosts."
                    .to_string(),
            evidence: Vec::new(),
            unknown_reasons: vec![format!("Host OS '{}' is not Windows.", env::consts::OS)],
        }
    }
}

pub fn parse_tailscale_status_json(raw_json: &str) -> PrivateNetworkDiagnostics {
    let base = |status,
                confidence,
                summary: String,
                unknown_reasons: Vec<String>,
                evidence: Vec<String>,
                addresses: Vec<String>| {
        let primary_address = addresses
            .iter()
            .find(|a| a.parse::<Ipv4Addr>().is_ok())
            .cloned()
            .or_else(|| addresses.first().cloned());
        PrivateNetworkDiagnostics {
            provider: "tailscale".to_string(),
            status,
            confidence,
            client_detected: true,
            addresses,
            primary_address,
            summary,
            guidance: "To play over Tailscale, each friend generally needs the Tailscale client installed and authorized access to your same private Tailnet (or a shared device). SHADOW MC HOST never joins networks or accesses your Tailscale credentials.".to_string(),
            official_download_url: TAILSCALE_DOWNLOAD_URL.to_string(),
            official_docs_url: TAILSCALE_DOCS_URL.to_string(),
            evidence,
            unknown_reasons,
        }
    };

    let Ok(val) = serde_json::from_str::<Value>(raw_json) else {
        return base(
            PrivateNetworkClientStatus::InstalledStatusUnknown,
            DetectionConfidence::Low,
            "Tailscale appears to be installed, but its status output could not be parsed."
                .to_string(),
            vec!["tailscale status --json did not return valid JSON.".to_string()],
            Vec::new(),
            Vec::new(),
        );
    };

    let backend_state = val
        .get("BackendState")
        .and_then(Value::as_str)
        .unwrap_or("");
    let self_online = val
        .get("Self")
        .and_then(|s| s.get("Online"))
        .and_then(Value::as_bool);

    let mut addresses = Vec::new();
    let mut seen = HashSet::new();
    if let Some(arr) = val.get("TailscaleIPs").and_then(Value::as_array) {
        for item in arr {
            let Some(s) = item.as_str() else { continue };
            let trimmed = s.trim();
            let valid = match trimmed.parse::<IpAddr>() {
                Ok(IpAddr::V4(v4)) => is_tailscale_ipv4(v4),
                Ok(IpAddr::V6(v6)) => is_tailscale_ipv6(v6),
                Err(_) => false,
            };
            if valid && seen.insert(trimmed.to_string()) && addresses.len() < MAX_PRIVATE_IPS {
                addresses.push(trimmed.to_string());
            }
        }
    }

    match backend_state {
        "Running" => {
            if self_online == Some(false) {
                base(
                    PrivateNetworkClientStatus::InstalledDisconnected,
                    DetectionConfidence::Medium,
                    "Tailscale is installed, but reports this PC as offline/disconnected from the coordination network.".to_string(),
                    vec!["Self.Online reported false.".to_string()],
                    vec!["BackendState=Running, Self.Online=false.".to_string()],
                    Vec::new(),
                )
            } else if self_online.is_none() {
                base(
                    PrivateNetworkClientStatus::InstalledStatusUnknown,
                    DetectionConfidence::Low,
                    "Tailscale is installed and reports Running, but online connectivity could not be confirmed.".to_string(),
                    vec!["Self.Online field was missing or non-boolean in tailscale status --json.".to_string()],
                    vec!["BackendState=Running, Self.Online unavailable.".to_string()],
                    Vec::new(),
                )
            } else if !addresses.is_empty() {
                base(
                    PrivateNetworkClientStatus::ConnectedUsable,
                    DetectionConfidence::Medium,
                    "Tailscale is connected with a private Tailscale address detected. Friends must be authorized on your same Tailnet to use it.".to_string(),
                    vec!["Presence of a Tailscale IP does not prove a friend is authorized or that Windows Firewall allows Minecraft.".to_string()],
                    vec!["BackendState=Running, Self.Online=true via tailscale status --json (no keys, peers, or user identities read).".to_string()],
                    addresses,
                )
            } else {
                base(
                    PrivateNetworkClientStatus::ConnectedNoAddress,
                    DetectionConfidence::Medium,
                    "Tailscale appears connected, but no usable Tailscale IP address was reported yet.".to_string(),
                    vec!["TailscaleIPs list contained no usable 100.64.0.0/10 or fd7a:115c:a1e0::/48 address.".to_string()],
                    vec!["BackendState=Running, Self.Online=true.".to_string()],
                    Vec::new(),
                )
            }
        }
        "Stopped" | "NeedsLogin" | "NeedsMachineAuth" | "Starting" => base(
            PrivateNetworkClientStatus::InstalledDisconnected,
            DetectionConfidence::Medium,
            "Tailscale is installed on this PC, but it is currently stopped, signed out, or still connecting.".to_string(),
            Vec::new(),
            vec![format!("BackendState={}", sanitize_single_line(backend_state, 32))],
            Vec::new(),
        ),
        "" => base(
            PrivateNetworkClientStatus::InstalledStatusUnknown,
            DetectionConfidence::Low,
            "Tailscale appears to be installed, but its current connection state is unknown.".to_string(),
            vec!["BackendState field was absent from status output.".to_string()],
            Vec::new(),
            Vec::new(),
        ),
        other => base(
            PrivateNetworkClientStatus::InstalledStatusUnknown,
            DetectionConfidence::Low,
            "Tailscale appears to be installed, but reported an unrecognized connection state.".to_string(),
            vec![format!("Unrecognized BackendState: {}", sanitize_single_line(other, 32))],
            Vec::new(),
            Vec::new(),
        ),
    }
}

fn find_tailscale_executable() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    #[cfg(windows)]
    {
        if let Some(pf) = env::var_os("ProgramFiles") {
            candidates.push(PathBuf::from(pf).join("Tailscale").join("tailscale.exe"));
        }
        if let Some(pf86) = env::var_os("ProgramFiles(x86)") {
            candidates.push(PathBuf::from(pf86).join("Tailscale").join("tailscale.exe"));
        }
    }
    #[cfg(not(windows))]
    {
        candidates.push(PathBuf::from("/usr/bin/tailscale"));
        candidates.push(PathBuf::from("/usr/local/bin/tailscale"));
    }
    candidates
        .into_iter()
        .find(|p| p.is_absolute() && p.is_file() && !path_is_symlink_or_reparse_point(p))
}

fn detect_tailscale() -> PrivateNetworkDiagnostics {
    let Some(exe) = find_tailscale_executable() else {
        return PrivateNetworkDiagnostics {
            provider: "tailscale".to_string(),
            status: PrivateNetworkClientStatus::NotDetected,
            confidence: DetectionConfidence::Medium,
            client_detected: false,
            addresses: Vec::new(),
            primary_address: None,
            summary: "Tailscale was not detected in standard installation folders on this PC.".to_string(),
            guidance: "Tailscale is completely optional. It lets invited friends connect over an encrypted private network without router port forwarding.".to_string(),
            official_download_url: TAILSCALE_DOWNLOAD_URL.to_string(),
            official_docs_url: TAILSCALE_DOCS_URL.to_string(),
            evidence: vec!["Checked standard documented installation paths only (read-only).".to_string()],
            unknown_reasons: vec!["If Tailscale is installed in a custom folder, it will not be detected automatically.".to_string()],
        };
    };

    match run_fixed_readonly_command(&exe, &["status", "--json"], SUBPROCESS_TIMEOUT) {
        Ok((true, stdout, _stderr)) => parse_tailscale_status_json(&stdout),
        Ok((false, _stdout, stderr)) => PrivateNetworkDiagnostics {
            provider: "tailscale".to_string(),
            status: PrivateNetworkClientStatus::InstalledStatusUnknown,
            confidence: DetectionConfidence::Low,
            client_detected: true,
            addresses: Vec::new(),
            primary_address: None,
            summary: "Tailscale is installed, but its current connection status could not be checked (service may be stopped or restricted).".to_string(),
            guidance: "Open the Tailscale desktop app to check whether you are signed in and connected. SHADOW MC HOST never accesses Tailscale credentials or modifies your network.".to_string(),
            official_download_url: TAILSCALE_DOWNLOAD_URL.to_string(),
            official_docs_url: TAILSCALE_DOCS_URL.to_string(),
            evidence: vec!["Tailscale executable found at a standard installation path.".to_string()],
            unknown_reasons: vec![if stderr.trim().is_empty() {
                "tailscale status --json exited unsuccessfully.".to_string()
            } else {
                "Tailscale CLI returned a non-zero exit status.".to_string()
            }],
        },
        Err(_) => PrivateNetworkDiagnostics {
            provider: "tailscale".to_string(),
            status: PrivateNetworkClientStatus::DetectionUnavailable,
            confidence: DetectionConfidence::None,
            client_detected: true,
            addresses: Vec::new(),
            primary_address: None,
            summary: "Tailscale was found, but status detection timed out or was unavailable.".to_string(),
            guidance: "Check the Tailscale desktop app directly to see your connection status and private IPv4 address.".to_string(),
            official_download_url: TAILSCALE_DOWNLOAD_URL.to_string(),
            official_docs_url: TAILSCALE_DOCS_URL.to_string(),
            evidence: vec!["Tailscale executable found at a standard installation path.".to_string()],
            unknown_reasons: vec!["Read-only status query did not complete within the timeout.".to_string()],
        },
    }
}

pub fn parse_zerotier_status_json(
    info_json: &str,
    networks_json: Option<&str>,
) -> PrivateNetworkDiagnostics {
    let base = |status,
                confidence,
                summary: String,
                unknown_reasons: Vec<String>,
                evidence: Vec<String>,
                addresses: Vec<String>| {
        let primary_address = addresses
            .iter()
            .find(|a| a.parse::<Ipv4Addr>().is_ok())
            .cloned()
            .or_else(|| addresses.first().cloned());
        PrivateNetworkDiagnostics {
            provider: "zerotier".to_string(),
            status,
            confidence,
            client_detected: true,
            addresses,
            primary_address,
            summary,
            guidance: "To play over ZeroTier, each friend generally needs ZeroTier installed and authorized membership in the same ZeroTier network. SHADOW MC HOST never joins networks or accesses authentication secrets.".to_string(),
            official_download_url: ZEROTIER_DOWNLOAD_URL.to_string(),
            official_docs_url: ZEROTIER_DOCS_URL.to_string(),
            evidence,
            unknown_reasons,
        }
    };

    let Ok(info_val) = serde_json::from_str::<Value>(info_json) else {
        return base(
            PrivateNetworkClientStatus::InstalledStatusUnknown,
            DetectionConfidence::Low,
            "ZeroTier appears to be installed, but its status output could not be parsed."
                .to_string(),
            vec!["zerotier-cli info did not return valid JSON.".to_string()],
            Vec::new(),
            Vec::new(),
        );
    };

    let online = info_val.get("online").and_then(Value::as_bool);
    if online == Some(false) {
        return base(
            PrivateNetworkClientStatus::InstalledDisconnected,
            DetectionConfidence::Medium,
            "ZeroTier is installed, but reports that it is currently offline/disconnected."
                .to_string(),
            Vec::new(),
            vec!["info.online=false (node ID and secrets intentionally discarded).".to_string()],
            Vec::new(),
        );
    }
    if online != Some(true) {
        return base(
            PrivateNetworkClientStatus::InstalledStatusUnknown,
            DetectionConfidence::Low,
            "ZeroTier is installed, but its online status could not be confirmed.".to_string(),
            vec!["info.online field was missing or non-boolean.".to_string()],
            Vec::new(),
            Vec::new(),
        );
    }

    let Some(raw_nets) = networks_json else {
        return base(
            PrivateNetworkClientStatus::InstalledStatusUnknown,
            DetectionConfidence::Low,
            "ZeroTier appears online, but its joined network list could not be read.".to_string(),
            vec!["zerotier-cli -j listnetworks failed, timed out, or was unavailable.".to_string()],
            vec!["info.online=true.".to_string()],
            Vec::new(),
        );
    };

    let Ok(Value::Array(nets)) = serde_json::from_str::<Value>(raw_nets) else {
        return base(
            PrivateNetworkClientStatus::InstalledStatusUnknown,
            DetectionConfidence::Low,
            "ZeroTier appears online, but its joined network output could not be parsed."
                .to_string(),
            vec!["zerotier-cli -j listnetworks did not return a valid JSON array.".to_string()],
            vec!["info.online=true.".to_string()],
            Vec::new(),
        );
    };

    let mut addresses = Vec::new();
    let mut seen = HashSet::new();
    let mut joined_ok = false;

    for net in nets {
        let status = net.get("status").and_then(Value::as_str).unwrap_or("");
        if status != "OK" {
            continue;
        }
        joined_ok = true;
        if let Some(assigned) = net.get("assignedAddresses").and_then(Value::as_array) {
            for entry in assigned {
                let Some(raw_cidr) = entry.as_str() else {
                    continue;
                };
                let Some(ip) = parse_strict_cidr_ip(raw_cidr) else {
                    continue;
                };
                let usable = match ip {
                    IpAddr::V4(v4) => is_usable_private_vpn_ipv4(v4),
                    IpAddr::V6(v6) => is_usable_private_vpn_ipv6(v6),
                };
                let ip_str = ip.to_string();
                if usable && seen.insert(ip_str.clone()) && addresses.len() < MAX_PRIVATE_IPS {
                    addresses.push(ip_str);
                }
            }
        }
    }

    if !addresses.is_empty() {
        base(
            PrivateNetworkClientStatus::ConnectedUsable,
            DetectionConfidence::Medium,
            "ZeroTier is connected with a private assigned address detected. Friends must be authorized on your same ZeroTier network to use it.".to_string(),
            vec!["An assigned address does not verify firewall rules or peer authorization.".to_string()],
            vec!["info.online=true and active OK network assigned private IP (network IDs and secrets intentionally discarded).".to_string()],
            addresses,
        )
    } else if joined_ok {
        base(
            PrivateNetworkClientStatus::ConnectedNoAddress,
            DetectionConfidence::Medium,
            "ZeroTier is connected to an active network, but no usable private IP address was reported.".to_string(),
            vec!["No private IPv4/ULA IPv6 address appeared in assignedAddresses.".to_string()],
            vec!["info.online=true, network status=OK.".to_string()],
            Vec::new(),
        )
    } else {
        base(
            PrivateNetworkClientStatus::ConnectedNoAddress,
            DetectionConfidence::Medium,
            "ZeroTier is online, but no authorized private network with a usable IP address was detected.".to_string(),
            vec!["No network reported status OK with an assigned private address.".to_string()],
            vec!["info.online=true.".to_string()],
            Vec::new(),
        )
    }
}

fn detect_zerotier() -> PrivateNetworkDiagnostics {
    let mut native_cli: Option<PathBuf> = None;
    let mut install_dir_present = false;

    #[cfg(windows)]
    {
        for env_key in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Some(base) = env::var_os(env_key) {
                let dir = PathBuf::from(base).join("ZeroTier").join("One");
                if dir.is_dir() && !path_is_symlink_or_reparse_point(&dir) {
                    install_dir_present = true;
                    let exe = dir.join("zerotier-cli.exe");
                    if exe.is_file() && !path_is_symlink_or_reparse_point(&exe) {
                        native_cli = Some(exe);
                        break;
                    }
                }
            }
        }
    }
    #[cfg(not(windows))]
    {
        for path in ["/usr/sbin/zerotier-cli", "/usr/bin/zerotier-cli"] {
            let p = PathBuf::from(path);
            if p.is_file() && !path_is_symlink_or_reparse_point(&p) {
                install_dir_present = true;
                native_cli = Some(p);
                break;
            }
        }
    }

    if !install_dir_present {
        return PrivateNetworkDiagnostics {
            provider: "zerotier".to_string(),
            status: PrivateNetworkClientStatus::NotDetected,
            confidence: DetectionConfidence::Medium,
            client_detected: false,
            addresses: Vec::new(),
            primary_address: None,
            summary: "ZeroTier was not detected in standard installation folders on this PC.".to_string(),
            guidance: "ZeroTier is completely optional. It creates an encrypted virtual LAN for invited friends without router port forwarding.".to_string(),
            official_download_url: ZEROTIER_DOWNLOAD_URL.to_string(),
            official_docs_url: ZEROTIER_DOCS_URL.to_string(),
            evidence: vec!["Checked standard installation folders only (no secret files read).".to_string()],
            unknown_reasons: vec!["Custom ZeroTier install locations are not scanned.".to_string()],
        };
    }

    // On Windows, ZeroTier commonly ships zerotier-cli.bat. We intentionally never spawn cmd.exe.
    let Some(cli_exe) = native_cli else {
        return PrivateNetworkDiagnostics {
            provider: "zerotier".to_string(),
            status: PrivateNetworkClientStatus::InstalledStatusUnknown,
            confidence: DetectionConfidence::Low,
            client_detected: true,
            addresses: Vec::new(),
            primary_address: None,
            summary: "ZeroTier appears to be installed, but its live status cannot be read safely without invoking a shell script or accessing ZeroTier secret files.".to_string(),
            guidance: "Open the ZeroTier desktop tray app to check whether you are connected and view your managed IPv4 address. SHADOW MC HOST never reads ZeroTier authtoken.secret or runs CMD/batch scripts.".to_string(),
            official_download_url: ZEROTIER_DOWNLOAD_URL.to_string(),
            official_docs_url: ZEROTIER_DOCS_URL.to_string(),
            evidence: vec!["Standard ZeroTier installation folder detected (existence check only; zero files read).".to_string()],
            unknown_reasons: vec!["No shell-free native zerotier-cli executable was available.".to_string()],
        };
    };

    let info_out = match run_fixed_readonly_command(&cli_exe, &["-j", "info"], SUBPROCESS_TIMEOUT) {
        Ok((true, stdout, _)) => stdout,
        Ok((false, _, _)) => {
            return PrivateNetworkDiagnostics {
                provider: "zerotier".to_string(),
                status: PrivateNetworkClientStatus::InstalledStatusUnknown,
                confidence: DetectionConfidence::Low,
                client_detected: true,
                addresses: Vec::new(),
                primary_address: None,
                summary: "ZeroTier is installed, but its live status could not be queried (service may be stopped or require elevated permission).".to_string(),
                guidance: "Open the ZeroTier app to confirm connection status. SHADOW MC HOST never reads authentication secrets.".to_string(),
                official_download_url: ZEROTIER_DOWNLOAD_URL.to_string(),
                official_docs_url: ZEROTIER_DOCS_URL.to_string(),
                evidence: vec!["Native ZeroTier CLI found.".to_string()],
                unknown_reasons: vec!["zerotier-cli -j info exited unsuccessfully.".to_string()],
            };
        }
        Err(_) => {
            return PrivateNetworkDiagnostics {
                provider: "zerotier".to_string(),
                status: PrivateNetworkClientStatus::DetectionUnavailable,
                confidence: DetectionConfidence::None,
                client_detected: true,
                addresses: Vec::new(),
                primary_address: None,
                summary: "ZeroTier was found, but status detection timed out or was unavailable.".to_string(),
                guidance: "Open the ZeroTier app directly to inspect your connection status and assigned IP.".to_string(),
                official_download_url: ZEROTIER_DOWNLOAD_URL.to_string(),
                official_docs_url: ZEROTIER_DOCS_URL.to_string(),
                evidence: vec!["Native ZeroTier CLI found.".to_string()],
                unknown_reasons: vec!["Read-only status query did not complete within the timeout.".to_string()],
            };
        }
    };

    let nets_out =
        run_fixed_readonly_command(&cli_exe, &["-j", "listnetworks"], SUBPROCESS_TIMEOUT)
            .ok()
            .and_then(|(ok, stdout, _)| if ok { Some(stdout) } else { None });

    parse_zerotier_status_json(&info_out, nets_out.as_deref())
}

fn is_known_windows_tcp_state(token: &str) -> bool {
    matches!(
        token.to_ascii_uppercase().as_str(),
        "LISTENING"
            | "ESTABLISHED"
            | "TIME_WAIT"
            | "CLOSE_WAIT"
            | "SYN_SENT"
            | "SYN_RECEIVED"
            | "FIN_WAIT_1"
            | "FIN_WAIT_2"
            | "LAST_ACK"
            | "CLOSING"
            | "CLOSED"
    )
}

pub fn parse_windows_netstat_listening(
    output: &str,
    target_port: u16,
    expected_pid: Option<u32>,
) -> (ListeningStatus, Option<String>, Vec<String>) {
    let mut recognized_tcp_rows: usize = 0;
    let mut matching_pid_addrs: Vec<String> = Vec::new();
    let mut other_pid_entries: Vec<(Option<u32>, String)> = Vec::new();

    for raw_line in output.lines() {
        let parts: Vec<&str> = raw_line.split_whitespace().collect();
        // TCP <local_addr> <foreign_addr> <state> <pid>
        if parts.len() < 5 {
            continue;
        }
        if !parts[0].eq_ignore_ascii_case("TCP") {
            continue;
        }
        let local_addr = parts[1];
        let Some(colon_idx) = local_addr.rfind(':') else {
            continue;
        };
        let port_str = &local_addr[colon_idx + 1..];
        let Ok(port) = port_str.parse::<u16>() else {
            continue;
        };
        if !is_known_windows_tcp_state(parts[3]) {
            continue;
        }
        recognized_tcp_rows += 1;
        if !parts[3].eq_ignore_ascii_case("LISTENING") || port != target_port {
            continue;
        }
        let bind_host = local_addr[..colon_idx].trim_matches(|c| c == '[' || c == ']');
        let formatted_addr = if bind_host.contains(':') {
            format!("[{bind_host}]:{port}")
        } else {
            format!("{bind_host}:{port}")
        };
        let pid = parts[4].parse::<u32>().ok();
        if let Some(exp_pid) = expected_pid {
            if pid == Some(exp_pid) {
                matching_pid_addrs.push(formatted_addr);
            } else {
                other_pid_entries.push((pid, formatted_addr));
            }
        } else {
            other_pid_entries.push((pid, formatted_addr));
        }
    }

    if recognized_tcp_rows == 0 {
        return (
            ListeningStatus::Unknown,
            None,
            vec!["netstat output was empty or used an unrecognized/localized format; TCP listening status cannot be confirmed.".to_string()],
        );
    }

    if let Some(exp_pid) = expected_pid {
        if !matching_pid_addrs.is_empty() {
            let primary = matching_pid_addrs[0].clone();
            let mut evidence = vec![format!(
                "netstat confirmed PID {exp_pid} is LISTENING on {primary}."
            )];
            if matching_pid_addrs.len() > 1 {
                evidence.push(format!(
                    "Additional bindings for PID {exp_pid} on port {target_port}: {}.",
                    matching_pid_addrs[1..].join(", ")
                ));
            }
            for (other_pid, addr) in &other_pid_entries {
                evidence.push(format!(
                    "Warning: another PID ({other_pid:?}) is also LISTENING on {addr}."
                ));
            }
            return (ListeningStatus::Listening, Some(primary), evidence);
        }
        if !other_pid_entries.is_empty() {
            let evidence = other_pid_entries
                .into_iter()
                .map(|(pid, addr)| {
                    format!(
                        "Port {target_port} is listening on {addr} by a different PID ({pid:?}), not this server PID ({exp_pid})."
                    )
                })
                .collect();
            return (ListeningStatus::NotListening, None, evidence);
        }
    } else if !other_pid_entries.is_empty() {
        let primary = other_pid_entries[0].1.clone();
        let evidence = other_pid_entries
            .into_iter()
            .map(|(pid, addr)| {
                format!(
                    "Port {target_port} is LISTENING on {addr} (PID {pid:?}), but server PID was unavailable to confirm ownership."
                )
            })
            .collect();
        return (ListeningStatus::Unknown, Some(primary), evidence);
    }

    (
        ListeningStatus::NotListening,
        None,
        vec![format!(
            "No TCP LISTENING socket found for port {target_port} in netstat output."
        )],
    )
}

#[cfg(unix)]
/// Decodes Linux `/proc/net/tcp` and `/proc/net/tcp6` local addresses.
/// Linux formats IPv4 addresses as one host-endian 32-bit hex word and IPv6 addresses
/// as four host-endian 32-bit hex words.
fn parse_proc_net_tcp_listening(content: &str, target_port: u16, is_v6: bool) -> Option<String> {
    for line in content.lines().skip(1) {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() < 4 || parts[3] != "0A" {
            continue;
        }
        let Some((addr_hex, port_hex)) = parts[1].split_once(':') else {
            continue;
        };
        let Ok(port) = u16::from_str_radix(port_hex, 16) else {
            continue;
        };
        if port != target_port {
            continue;
        }
        if !is_v6 && addr_hex.len() == 8 {
            if let Ok(raw) = u32::from_str_radix(addr_hex, 16) {
                let ip = Ipv4Addr::from(raw.to_ne_bytes());
                return Some(format!("{ip}:{port}"));
            }
        }
        if is_v6 && addr_hex.len() == 32 {
            let mut bytes = [0u8; 16];
            let mut ok = true;
            for i in 0..4 {
                let start = i * 8;
                if let Ok(word) = u32::from_str_radix(&addr_hex[start..start + 8], 16) {
                    bytes[i * 4..i * 4 + 4].copy_from_slice(&word.to_ne_bytes());
                } else {
                    ok = false;
                    break;
                }
            }
            if ok {
                let ip = Ipv6Addr::from(bytes);
                return Some(format!("[{ip}]:{port}"));
            }
        }
        return Some(format!("*:{port}"));
    }
    None
}

fn check_listening_state(
    lifecycle_state: InstanceLifecycleState,
    process_pid: Option<u32>,
    configured_port: Option<u16>,
) -> (
    ListeningStatus,
    Option<String>,
    DetectionConfidence,
    Vec<String>,
    Option<String>,
) {
    match lifecycle_state {
        InstanceLifecycleState::Starting => {
            return (
                ListeningStatus::ServerStarting,
                None,
                DetectionConfidence::High,
                vec!["Server lifecycle state is Starting.".to_string()],
                Some(
                    "Wait until the server finishes starting before checking listening sockets."
                        .to_string(),
                ),
            );
        }
        InstanceLifecycleState::Stopping => {
            return (
                ListeningStatus::ServerStopping,
                None,
                DetectionConfidence::High,
                vec!["Server lifecycle state is Stopping.".to_string()],
                Some("Server is shutting down.".to_string()),
            );
        }
        InstanceLifecycleState::Failed => {
            return (
                ListeningStatus::ServerFailed,
                None,
                DetectionConfidence::High,
                vec!["Server lifecycle state is Failed.".to_string()],
                Some("Server process failed to stay running.".to_string()),
            );
        }
        InstanceLifecycleState::Running => {}
        _ => {
            return (
                ListeningStatus::ServerStopped,
                None,
                DetectionConfidence::High,
                vec!["Server process is not running.".to_string()],
                Some(
                    "Start the server to verify whether it opens the configured TCP port."
                        .to_string(),
                ),
            );
        }
    }

    let Some(port) = configured_port else {
        return (
            ListeningStatus::Unknown,
            None,
            DetectionConfidence::None,
            Vec::new(),
            Some(
                "Configured server-port is invalid, so listening state cannot be checked."
                    .to_string(),
            ),
        );
    };

    #[cfg(windows)]
    {
        let Some(netstat) = system32_binary("netstat.exe") else {
            return (
                ListeningStatus::Unknown,
                None,
                DetectionConfidence::None,
                Vec::new(),
                Some(
                    "System32\\netstat.exe was unavailable to inspect listening sockets."
                        .to_string(),
                ),
            );
        };
        match run_fixed_readonly_command(&netstat, &["-ano", "-p", "TCP"], SUBPROCESS_TIMEOUT) {
            Ok((true, stdout, _)) => {
                let (status, addr, evidence) =
                    parse_windows_netstat_listening(&stdout, port, process_pid);
                let conf = match status {
                    ListeningStatus::Listening | ListeningStatus::NotListening => {
                        DetectionConfidence::High
                    }
                    ListeningStatus::Unknown if addr.is_none() => DetectionConfidence::None,
                    _ => DetectionConfidence::Low,
                };
                let unknown_reason = if status == ListeningStatus::Unknown {
                    if addr.is_none() {
                        Some("netstat output could not be parsed reliably (empty or unrecognized/localized format).".to_string())
                    } else {
                        Some(
                            "Could not match listening socket owner PID to this server instance."
                                .to_string(),
                        )
                    }
                } else {
                    None
                };
                (status, addr, conf, evidence, unknown_reason)
            }
            _ => (
                ListeningStatus::Unknown,
                None,
                DetectionConfidence::None,
                Vec::new(),
                Some("Read-only netstat socket check failed or timed out.".to_string()),
            ),
        }
    }

    #[cfg(unix)]
    {
        let tcp4 = fs::read_to_string("/proc/net/tcp").ok();
        let tcp6 = fs::read_to_string("/proc/net/tcp6").ok();
        if tcp4.is_none() && tcp6.is_none() {
            return (
                ListeningStatus::Unknown,
                None,
                DetectionConfidence::None,
                Vec::new(),
                Some("Operating system socket table was unreadable.".to_string()),
            );
        }
        let found = tcp4
            .as_deref()
            .and_then(|c| parse_proc_net_tcp_listening(c, port, false))
            .or_else(|| {
                tcp6.as_deref()
                    .and_then(|c| parse_proc_net_tcp_listening(c, port, true))
            });
        match found {
            Some(addr) => (
                ListeningStatus::Unknown,
                Some(addr),
                DetectionConfidence::Low,
                vec![format!("TCP port {port} appears in /proc/net/tcp*, but PID ownership is not mapped without root/fd scan.")],
                Some("Process ownership of the listening socket cannot be confirmed on this platform.".to_string()),
            ),
            None => (
                ListeningStatus::Unknown,
                None,
                DetectionConfidence::Low,
                vec![format!("TCP port {port} was not observed in /proc/net/tcp*.")],
                Some("Full listening verification is designed for Windows netstat PID matching.".to_string()),
            ),
        }
    }
}

fn parse_socket_host_ip(addr: &str) -> Option<IpAddr> {
    let trimmed = addr.trim();
    if let Some(rest) = trimmed.strip_prefix('[') {
        let (host, _port) = rest.split_once("]:")?;
        host.parse::<IpAddr>().ok()
    } else {
        let (host, _port) = trimmed.rsplit_once(':')?;
        host.parse::<IpAddr>().ok()
    }
}

#[allow(dead_code)]
pub fn build_method_suitabilities(
    bind_kind: BindAddressKind,
    port_valid: bool,
    lifecycle_state: InstanceLifecycleState,
    listening_status: ListeningStatus,
    lan: &LanDiagnostics,
    tailscale: &PrivateNetworkDiagnostics,
    zerotier: &PrivateNetworkDiagnostics,
) -> Vec<MethodSuitability> {
    build_method_suitabilities_with_bindings(
        bind_kind,
        None,
        None,
        port_valid,
        lifecycle_state,
        listening_status,
        lan,
        tailscale,
        zerotier,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn build_method_suitabilities_with_bindings(
    bind_kind: BindAddressKind,
    server_ip_raw: Option<&str>,
    listening_address: Option<&str>,
    port_valid: bool,
    lifecycle_state: InstanceLifecycleState,
    listening_status: ListeningStatus,
    lan: &LanDiagnostics,
    tailscale: &PrivateNetworkDiagnostics,
    zerotier: &PrivateNetworkDiagnostics,
) -> Vec<MethodSuitability> {
    let server_running = lifecycle_state == InstanceLifecycleState::Running;
    let listening_ip = listening_address.and_then(parse_socket_host_ip);
    let listening_is_loopback = listening_ip.map(|ip| ip.is_loopback()).unwrap_or(false);
    let pinned_ip = server_ip_raw
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|s| s.parse::<IpAddr>().ok());
    let bind_blocks_remote = matches!(
        bind_kind,
        BindAddressKind::LoopbackOnly | BindAddressKind::Invalid
    ) || listening_is_loopback;

    let eval_common = |has_addr: bool,
                       addr_label: &str,
                       client_connected: bool,
                       method_ips: &[String]|
     -> (SuitabilityStatus, String) {
        if !port_valid {
            return (
                SuitabilityStatus::Blocked,
                "server-port is invalid or unreadable in server.properties.".to_string(),
            );
        }
        if listening_is_loopback {
            return (
                SuitabilityStatus::Blocked,
                format!(
                    "The server socket is currently bound to loopback ({}), which blocks other devices.",
                    listening_address.unwrap_or("127.0.0.1")
                ),
            );
        }
        if bind_blocks_remote {
            return (
                SuitabilityStatus::Blocked,
                "server-ip is invalid or set to loopback (127.0.0.1 / ::1), which blocks other devices.".to_string(),
            );
        }
        if !server_running {
            return (
                SuitabilityStatus::Unknown,
                "Server is not running yet. Start the server to check active listening status."
                    .to_string(),
            );
        }
        if !client_connected {
            return (
                SuitabilityStatus::Unknown,
                format!("{addr_label} is not currently connected with a usable private address."),
            );
        }
        if !has_addr {
            return (
                SuitabilityStatus::Unknown,
                format!("No usable {addr_label} address was detected."),
            );
        }
        if listening_status == ListeningStatus::NotListening {
            return (
                SuitabilityStatus::Blocked,
                "Server is running, but was not detected listening on the configured TCP port."
                    .to_string(),
            );
        }
        if matches!(
            bind_kind,
            BindAddressKind::PrivateIpv4 | BindAddressKind::SpecificIpv4OrIpv6
        ) {
            if let Some(pin) = pinned_ip {
                let pin_str = pin.to_string();
                if !method_ips.iter().any(|ip| ip == &pin_str) {
                    return (
                        SuitabilityStatus::Blocked,
                        format!(
                            "server-ip is pinned to {pin_str}, which does not match the detected {addr_label} address(es). Leave server-ip blank so {addr_label} can connect."
                        ),
                    );
                }
            }
            return (
                SuitabilityStatus::Caution,
                "server-ip is pinned to a specific IP that matches this method. Verify Windows Firewall and peer reachability.".to_string(),
            );
        }
        if listening_status == ListeningStatus::Listening {
            return (
                SuitabilityStatus::Caution,
                "Local configuration and listening socket look compatible, but Windows Firewall and peer/network reachability are still unverified.".to_string(),
            );
        }
        (
            SuitabilityStatus::Unknown,
            "Listening status could not be verified automatically.".to_string(),
        )
    };

    let lan_ips: Vec<String> = lan
        .interfaces
        .iter()
        .map(|i| i.ipv4_address.clone())
        .collect();
    let (lan_status, lan_reason) = eval_common(
        !lan.interfaces.is_empty(),
        "LAN",
        lan.status == LanDetectionStatus::Detected,
        &lan_ips,
    );
    let (ts_status, ts_reason) = eval_common(
        tailscale.primary_address.is_some(),
        "Tailscale",
        tailscale.status == PrivateNetworkClientStatus::ConnectedUsable,
        &tailscale.addresses,
    );
    let (zt_status, zt_reason) = eval_common(
        zerotier.primary_address.is_some(),
        "ZeroTier",
        zerotier.status == PrivateNetworkClientStatus::ConnectedUsable,
        &zerotier.addresses,
    );

    let (direct_status, direct_reason) = if !port_valid || bind_blocks_remote {
        (
            SuitabilityStatus::Blocked,
            "Fix invalid/unreadable server-port or loopback binding before attempting direct/public connections.".to_string(),
        )
    } else if !server_running {
        (
            SuitabilityStatus::Unknown,
            "Server is stopped. Public reachability, router forwarding, and firewall status remain unknown.".to_string(),
        )
    } else {
        (
            SuitabilityStatus::Unknown,
            "Public internet reachability, router port forwarding, ISP CGNAT, and Windows Firewall are NOT tested automatically.".to_string(),
        )
    };

    vec![
        MethodSuitability {
            method: "lan".to_string(),
            status: lan_status,
            reason: lan_reason,
        },
        MethodSuitability {
            method: "tailscale".to_string(),
            status: ts_status,
            reason: ts_reason,
        },
        MethodSuitability {
            method: "zerotier".to_string(),
            status: zt_status,
            reason: zt_reason,
        },
        MethodSuitability {
            method: "direct_public".to_string(),
            status: direct_status,
            reason: direct_reason,
        },
    ]
}

fn capture_lifecycle_guard(
    pm: &ServerProcessManager,
    instance_id: &str,
) -> Option<(u64, InstanceLifecycleState, Option<u32>)> {
    let cursor = pm.get_console_cursor_snapshot(instance_id)?;
    let details = pm.get_active_snapshot_details(instance_id)?;
    if cursor.1 != details.status {
        return None;
    }
    Some((cursor.0, details.status, details.pid))
}

pub fn get_network_connectivity_snapshot_in_dir(
    base_data_dir: &Path,
    instance_id: &str,
    pm: &ServerProcessManager,
) -> AppResult<NetworkConnectivitySnapshot> {
    let valid_id = validate_instance_id(instance_id)?;
    let root = resolve_instances_root(base_data_dir);
    let dir = resolve_managed_instance_dir(&root, &valid_id)?;
    let canonical_dir = verify_existing_instance_containment(&root, &dir)?;
    let record =
        read_instance_record_in_dir(&canonical_dir, &valid_id).map_err(AppError::InvalidInput)?;

    let before_guard = capture_lifecycle_guard(pm, &valid_id);
    let (mut lifecycle_state, mut process_pid) = match before_guard {
        Some((_run_id, status, pid)) => (status, pid),
        None => match pm.get_active_snapshot_details(&valid_id) {
            Some(details) => (details.status, details.pid),
            None => (InstanceLifecycleState::Stopped, None),
        },
    };
    let mut server_running = lifecycle_state == InstanceLifecycleState::Running;

    let props_snap = load_server_properties_in_dir(base_data_dir, &valid_id, pm).ok();
    let props_status = match props_snap.as_ref().map(|s| s.status) {
        Some(ServerPropertiesStatus::Present) => "present",
        Some(ServerPropertiesStatus::Missing) => "missing",
        Some(ServerPropertiesStatus::Malformed) => "malformed",
        None => "unavailable",
    };
    let props_available = props_snap.is_some();
    let props_present = props_snap
        .as_ref()
        .map(|s| s.status != ServerPropertiesStatus::Missing)
        .unwrap_or(false);

    let find_prop = |key: &str| -> Option<String> {
        props_snap
            .as_ref()
            .and_then(|s| s.properties.iter().rev().find(|p| p.key == key))
            .map(|p| sanitize_single_line(&p.value, 128))
    };

    let raw_server_port = find_prop("server-port");
    let (configured_port, port_valid, port_using_default) = if !props_available {
        (None, false, false)
    } else {
        parse_server_port_setting(raw_server_port.as_deref(), props_present)
    };
    let server_ip_raw = find_prop("server-ip");
    let (bind_address_kind, mut bind_address_explanation) = if !props_available {
        (
            BindAddressKind::Unknown,
            "server.properties could not be read, so server-ip and server-port could not be verified.".to_string(),
        )
    } else {
        classify_bind_address(server_ip_raw.as_deref())
    };
    if let Some(snap) = props_snap.as_ref() {
        let mut dup_notes = Vec::new();
        if snap.duplicate_keys.iter().any(|k| k == "server-port") {
            dup_notes.push("duplicate server-port entries exist (last value used)");
        }
        if snap.duplicate_keys.iter().any(|k| k == "server-ip") {
            dup_notes.push("duplicate server-ip entries exist (last value used)");
        }
        if !dup_notes.is_empty() {
            bind_address_explanation.push_str(&format!(" Note: {}.", dup_notes.join("; ")));
        }
        if snap.status == ServerPropertiesStatus::Malformed {
            bind_address_explanation.push_str(
                " Note: server.properties contains malformed lines; verify settings in Server Configuration.",
            );
        }
    }

    let online_mode =
        find_prop("online-mode").and_then(|v| match v.trim().to_ascii_lowercase().as_str() {
            "true" => Some(true),
            "false" => Some(false),
            _ => None,
        });
    let whitelist_enabled =
        find_prop("white-list").and_then(|v| match v.trim().to_ascii_lowercase().as_str() {
            "true" => Some(true),
            "false" => Some(false),
            _ => None,
        });

    let (
        mut listening_status,
        mut listening_address,
        mut listening_confidence,
        mut listening_evidence,
        mut listening_unknown_reason,
    ) = check_listening_state(lifecycle_state, process_pid, configured_port);

    // Re-verify run_id, status, and PID after socket probing to prevent stale/PID-reuse results.
    let after_guard = capture_lifecycle_guard(pm, &valid_id);
    if before_guard != after_guard {
        let after_state = match after_guard {
            Some((_run_id, status, pid)) => (status, pid),
            None => match pm.get_active_snapshot_details(&valid_id) {
                Some(details) => (details.status, details.pid),
                None => (InstanceLifecycleState::Stopped, None),
            },
        };
        lifecycle_state = after_state.0;
        process_pid = after_state.1;
        server_running = lifecycle_state == InstanceLifecycleState::Running;
        listening_status = match lifecycle_state {
            InstanceLifecycleState::Stopped => ListeningStatus::ServerStopped,
            InstanceLifecycleState::Starting => ListeningStatus::ServerStarting,
            InstanceLifecycleState::Stopping => ListeningStatus::ServerStopping,
            InstanceLifecycleState::Failed => ListeningStatus::ServerFailed,
            _ => ListeningStatus::Unknown,
        };
        listening_address = None;
        listening_confidence = DetectionConfidence::None;
        listening_evidence.push(
            "Server lifecycle state, run ID, or PID changed while checking listening sockets; previous probe discarded.".to_string(),
        );
        listening_unknown_reason = Some(
            "Server process changed during connectivity inspection. Refresh diagnostics to check the current process.".to_string(),
        );
    }

    let lan = detect_lan_interfaces();
    let tailscale = detect_tailscale();
    let zerotier = detect_zerotier();

    let suitabilities = build_method_suitabilities_with_bindings(
        bind_address_kind,
        server_ip_raw.as_deref(),
        listening_address.as_deref(),
        port_valid,
        lifecycle_state,
        listening_status,
        &lan,
        &tailscale,
        &zerotier,
    );

    let direct = DirectConnectionDiagnostics {
        configured_port,
        raw_server_port,
        port_valid,
        port_using_default,
        server_ip_raw,
        bind_address_kind,
        bind_address_explanation,
        server_properties_status: props_status.to_string(),
        online_mode,
        whitelist_enabled,
        process_running: matches!(
            lifecycle_state,
            InstanceLifecycleState::Starting
                | InstanceLifecycleState::Running
                | InstanceLifecycleState::Stopping
        ),
        process_pid,
        listening_status,
        listening_address,
        listening_confidence,
        listening_evidence,
        listening_unknown_reason,
        port_forwarding_status: UnknownCheckStatus::Unknown,
        firewall_status: UnknownCheckStatus::Unknown,
        public_reachability_status: UnknownCheckStatus::Unknown,
        public_reachability_note: "Public internet reachability is NOT checked automatically. Allowing players over the open internet requires router port forwarding (or a private VPN like Tailscale/ZeroTier), carries security exposure risks, and may be blocked by ISP CGNAT or Windows Firewall.".to_string(),
        suitabilities,
    };

    Ok(NetworkConnectivitySnapshot {
        instance_id: valid_id,
        instance_name: record.name,
        host_os: env::consts::OS.to_string(),
        checked_at_epoch_ms: current_epoch_ms(),
        lifecycle_state,
        server_running,
        lan,
        tailscale,
        zerotier,
        direct,
        privacy_note: "All diagnostics run locally on this PC. No IP addresses, network details, or settings are sent to external servers or saved to disk. No firewall, router, or VPN settings are changed.".to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lan_ipv4_accepts_rfc1918_and_rejects_unsuitable_ranges() {
        assert!(is_usable_private_lan_ipv4(Ipv4Addr::new(192, 168, 1, 25)));
        assert!(is_usable_private_lan_ipv4(Ipv4Addr::new(10, 0, 0, 42)));
        assert!(is_usable_private_lan_ipv4(Ipv4Addr::new(172, 16, 0, 5)));
        assert!(is_usable_private_lan_ipv4(Ipv4Addr::new(172, 31, 255, 1)));

        // Rejected ranges
        assert!(!is_usable_private_lan_ipv4(Ipv4Addr::new(127, 0, 0, 1)));
        assert!(!is_usable_private_lan_ipv4(Ipv4Addr::new(0, 0, 0, 0)));
        assert!(!is_usable_private_lan_ipv4(Ipv4Addr::new(169, 254, 10, 5)));
        assert!(!is_usable_private_lan_ipv4(Ipv4Addr::new(224, 0, 0, 1)));
        assert!(!is_usable_private_lan_ipv4(Ipv4Addr::new(
            255, 255, 255, 255
        )));
        assert!(!is_usable_private_lan_ipv4(Ipv4Addr::new(100, 64, 1, 2)));
        assert!(!is_usable_private_lan_ipv4(Ipv4Addr::new(8, 8, 8, 8)));
        assert!(!is_usable_private_lan_ipv4(Ipv4Addr::new(172, 32, 0, 1)));
    }

    #[test]
    fn parse_ipconfig_handles_multiple_adapters_and_filters_unsuitable() {
        let sample = r#"
Windows IP Configuration

Ethernet adapter Ethernet:
   IPv4 Address. . . . . . . . . . . : 192.168.1.50(Preferred)

Wireless LAN adapter Wi-Fi:
   Media State . . . . . . . . . . . : Media disconnected

Unknown adapter Tailscale:
   IPv4 Address. . . . . . . . . . . : 100.88.12.34(Preferred)

Ethernet adapter vEthernet (WSL):
   IPv4 Address. . . . . . . . . . . : 172.24.16.1(Preferred)

Ethernet adapter DisconnectedLink:
   IPv4 Address. . . . . . . . . . . : 169.254.12.3(Preferred)
"#;
        let (ifaces, skipped) = parse_windows_ipconfig_interfaces(sample);
        assert_eq!(ifaces.len(), 2);
        assert_eq!(ifaces[0].ipv4_address, "192.168.1.50");
        assert!(ifaces[0].is_primary_hint);
        assert_eq!(ifaces[1].ipv4_address, "172.24.16.1");
        assert!(!ifaces[1].is_primary_hint);
        assert!(skipped.iter().any(|s| s.contains("100.88.12.34")));
        assert!(skipped.iter().any(|s| s.contains("169.254.12.3")));
    }

    #[test]
    fn tailscale_status_json_maps_all_states_and_strips_credentials() {
        let connected = r#"{
            "BackendState": "Running",
            "AuthKey": "tskey-auth-SECRET",
            "Self": { "Online": true, "PublicKey": "nodekey:SECRET", "UserID": 999 },
            "TailscaleIPs": ["100.101.102.103", "fd7a:115c:a1e0::1", "127.0.0.1"],
            "MagicDNSSuffix": "secret.ts.net"
        }"#;
        let res = parse_tailscale_status_json(connected);
        assert_eq!(res.status, PrivateNetworkClientStatus::ConnectedUsable);
        assert_eq!(res.primary_address.as_deref(), Some("100.101.102.103"));
        let serialized = serde_json::to_string(&res).expect("serialize");
        assert!(!serialized.contains("SECRET"));
        assert!(!serialized.contains("ts.net"));
        assert!(!res.addresses.contains(&"127.0.0.1".to_string()));

        let no_ip = r#"{"BackendState":"Running","Self":{"Online":true},"TailscaleIPs":[]}"#;
        assert_eq!(
            parse_tailscale_status_json(no_ip).status,
            PrivateNetworkClientStatus::ConnectedNoAddress
        );

        let stopped = r#"{"BackendState":"NeedsLogin","TailscaleIPs":[]}"#;
        assert_eq!(
            parse_tailscale_status_json(stopped).status,
            PrivateNetworkClientStatus::InstalledDisconnected
        );

        assert_eq!(
            parse_tailscale_status_json("not json").status,
            PrivateNetworkClientStatus::InstalledStatusUnknown
        );
    }

    #[test]
    fn zerotier_status_json_maps_all_states_and_strips_ids_and_secrets() {
        let info_ok = r#"{"online":true,"address":"deadbeef01","version":"1.12"}"#;
        let nets_ok = r#"[{
            "id": "abcdef0123456789",
            "name": "Private Secret Net",
            "status": "OK",
            "assignedAddresses": ["10.147.17.5/24", "127.0.0.1/8"]
        }]"#;
        let res = parse_zerotier_status_json(info_ok, Some(nets_ok));
        assert_eq!(res.status, PrivateNetworkClientStatus::ConnectedUsable);
        assert_eq!(res.primary_address.as_deref(), Some("10.147.17.5"));
        let serialized = serde_json::to_string(&res).expect("serialize");
        assert!(!serialized.contains("deadbeef01"));
        assert!(!serialized.contains("abcdef0123456789"));
        assert!(!serialized.contains("Private Secret Net"));

        assert_eq!(
            parse_zerotier_status_json(r#"{"online":false}"#, None).status,
            PrivateNetworkClientStatus::InstalledDisconnected
        );
        assert_eq!(
            parse_zerotier_status_json(
                info_ok,
                Some(r#"[{"status":"OK","assignedAddresses":[]}]"#)
            )
            .status,
            PrivateNetworkClientStatus::ConnectedNoAddress
        );
        assert_eq!(
            parse_zerotier_status_json("bad", None).status,
            PrivateNetworkClientStatus::InstalledStatusUnknown
        );
    }

    #[test]
    fn bind_address_and_port_classification_and_stopped_listening() {
        assert_eq!(
            classify_bind_address(Some("")).0,
            BindAddressKind::BlankAllInterfaces
        );
        assert_eq!(
            classify_bind_address(Some("127.0.0.1")).0,
            BindAddressKind::LoopbackOnly
        );
        assert_eq!(
            classify_bind_address(Some("192.168.1.50")).0,
            BindAddressKind::PrivateIpv4
        );
        assert_eq!(
            classify_bind_address(Some("not-an-ip")).0,
            BindAddressKind::Invalid
        );

        assert_eq!(
            parse_server_port_setting(None, false),
            (Some(25565), true, true)
        );
        assert_eq!(
            parse_server_port_setting(Some("0"), true),
            (None, false, false)
        );
        assert_eq!(
            parse_server_port_setting(Some("70000"), true),
            (None, false, false)
        );
        assert_eq!(
            parse_server_port_setting(Some("25566"), true),
            (Some(25566), true, false)
        );

        let (st, addr, _, _, _) =
            check_listening_state(InstanceLifecycleState::Stopped, None, Some(25565));
        assert_eq!(st, ListeningStatus::ServerStopped);
        assert!(addr.is_none());
    }

    #[test]
    fn netstat_parser_matches_exact_pid_and_rejects_other_owner() {
        let out = r#"
Active Connections
  Proto  Local Address          Foreign Address        State           PID
  TCP    0.0.0.0:25565          0.0.0.0:0              LISTENING       4321
"#;
        let (ok_st, ok_addr, _) = parse_windows_netstat_listening(out, 25565, Some(4321));
        assert_eq!(ok_st, ListeningStatus::Listening);
        assert_eq!(ok_addr.as_deref(), Some("0.0.0.0:25565"));

        let (other_st, other_addr, _) = parse_windows_netstat_listening(out, 25565, Some(9999));
        assert_eq!(other_st, ListeningStatus::NotListening);
        assert!(other_addr.is_none());

        let out_v6 = "  TCP    [::]:25565    [::]:0    LISTENING    7777\n";
        let (v6_st, v6_addr, _) = parse_windows_netstat_listening(out_v6, 25565, Some(7777));
        assert_eq!(v6_st, ListeningStatus::Listening);
        assert_eq!(v6_addr.as_deref(), Some("[::]:25565"));
    }

    #[test]
    fn input_struct_denies_unknown_fields() {
        let ok: Result<GetNetworkConnectivitySnapshotInput, _> =
            serde_json::from_str(r#"{"instanceId":"inst_abc_123"}"#);
        assert!(ok.is_ok());

        let bad: Result<GetNetworkConnectivitySnapshotInput, _> =
            serde_json::from_str(r#"{"instanceId":"inst_abc_123","extra":true}"#);
        assert!(bad.is_err());
    }

    // --- Stage 13.1 Regression Tests ---

    #[test]
    fn cgnat_boundaries_and_ipv4_mapped_ipv6_rejected() {
        assert!(!is_tailscale_ipv4(Ipv4Addr::new(100, 63, 255, 255)));
        assert!(is_tailscale_ipv4(Ipv4Addr::new(100, 64, 0, 0)));
        assert!(is_tailscale_ipv4(Ipv4Addr::new(100, 127, 255, 255)));
        assert!(!is_tailscale_ipv4(Ipv4Addr::new(100, 128, 0, 0)));

        assert!(!is_usable_private_lan_ipv4(Ipv4Addr::new(100, 64, 0, 0)));
        assert!(!is_usable_private_lan_ipv4(Ipv4Addr::new(
            100, 127, 255, 255
        )));

        let mapped: Ipv6Addr = "::ffff:192.168.1.5".parse().expect("ipv6");
        assert!(!is_usable_private_vpn_ipv6(mapped));
        let ula: Ipv6Addr = "fd7a:115c:a1e0::42".parse().expect("ipv6");
        assert!(is_usable_private_vpn_ipv6(ula));
    }

    #[test]
    fn localized_or_empty_ipconfig_marked_unrecognized() {
        let german = r#"
Windows-IP-Konfiguration

Ethernet-Adapter Ethernet:
   Verbindungsspezifisches DNS-Suffix: local
   IPv4-Adresse  . . . . . . . . . . : 192.168.1.50(Bevorzugt)
"#;
        // Contains "ipv4", so verify empty and non-ipv4 localized output are strictly unrecognized.
        let (empty_ifaces, _, empty_ok) = parse_windows_ipconfig_interfaces_checked("");
        assert!(empty_ifaces.is_empty());
        assert!(!empty_ok);

        let unrecognized = "Configuration IP de Windows\nCarte inconnue : aucune donnee\n";
        let (unk_ifaces, _, unk_ok) = parse_windows_ipconfig_interfaces_checked(unrecognized);
        assert!(unk_ifaces.is_empty());
        assert!(!unk_ok);

        let (de_ifaces, _, de_ok) = parse_windows_ipconfig_interfaces_checked(german);
        assert!(de_ok);
        assert_eq!(de_ifaces.len(), 1);
    }

    #[test]
    fn localized_or_empty_netstat_returns_unknown_and_detects_dual_and_conflict() {
        let localized = "  TCP    0.0.0.0:25565    0.0.0.0:0    ABHOEREN    4321\n";
        let (loc_st, loc_addr, loc_ev) =
            parse_windows_netstat_listening(localized, 25565, Some(4321));
        assert_eq!(loc_st, ListeningStatus::Unknown);
        assert!(loc_addr.is_none());
        assert!(loc_ev.iter().any(|l| l.contains("unrecognized/localized")));

        let (empty_st, empty_addr, _) = parse_windows_netstat_listening("", 25565, Some(4321));
        assert_eq!(empty_st, ListeningStatus::Unknown);
        assert!(empty_addr.is_none());

        let dual_and_conflict = r#"
  TCP    0.0.0.0:25565    0.0.0.0:0    LISTENING    4321
  TCP    [::]:25565       [::]:0       LISTENING    4321
  TCP    127.0.0.1:25565  0.0.0.0:0    LISTENING    9999
"#;
        let (st, addr, ev) = parse_windows_netstat_listening(dual_and_conflict, 25565, Some(4321));
        assert_eq!(st, ListeningStatus::Listening);
        assert_eq!(addr.as_deref(), Some("0.0.0.0:25565"));
        assert!(ev.iter().any(|l| l.contains("Additional bindings")));
        assert!(ev.iter().any(|l| l.contains("Warning: another PID")));
    }

    #[test]
    fn tailscale_requires_explicit_self_online_true() {
        let missing_online = r#"{"BackendState":"Running","TailscaleIPs":["100.88.12.34"]}"#;
        assert_eq!(
            parse_tailscale_status_json(missing_online).status,
            PrivateNetworkClientStatus::InstalledStatusUnknown
        );

        let non_bool_online =
            r#"{"BackendState":"Running","Self":{"Online":"yes"},"TailscaleIPs":["100.88.12.34"]}"#;
        assert_eq!(
            parse_tailscale_status_json(non_bool_online).status,
            PrivateNetworkClientStatus::InstalledStatusUnknown
        );
    }

    #[test]
    fn zerotier_handles_missing_or_malformed_networks_and_invalid_cidr() {
        let info_ok = r#"{"online":true}"#;
        assert_eq!(
            parse_zerotier_status_json(info_ok, None).status,
            PrivateNetworkClientStatus::InstalledStatusUnknown
        );
        assert_eq!(
            parse_zerotier_status_json(info_ok, Some("not-json")).status,
            PrivateNetworkClientStatus::InstalledStatusUnknown
        );
        assert_eq!(
            parse_zerotier_status_json(info_ok, Some(r#"{"not":"array"}"#)).status,
            PrivateNetworkClientStatus::InstalledStatusUnknown
        );

        let bad_cidrs = r#"[{"status":"OK","assignedAddresses":["10.147.17.5/99","10.147.17.6/abc","10.147.17.7/"]}]"#;
        let res = parse_zerotier_status_json(info_ok, Some(bad_cidrs));
        assert_eq!(res.status, PrivateNetworkClientStatus::ConnectedNoAddress);
        assert!(res.addresses.is_empty());

        assert!(parse_strict_cidr_ip("10.147.17.5/24").is_some());
        assert!(parse_strict_cidr_ip("fd12::1/64").is_some());
        assert!(parse_strict_cidr_ip("10.147.17.5/33").is_none());
        assert!(parse_strict_cidr_ip("fd12::1/129").is_none());
    }

    #[test]
    fn suitability_blocks_loopback_socket_and_mismatched_pinned_ip() {
        let lan = LanDiagnostics {
            status: LanDetectionStatus::Detected,
            confidence: DetectionConfidence::Medium,
            interfaces: vec![LanInterfaceCandidate {
                interface_id: "eth".to_string(),
                adapter_name: "Ethernet".to_string(),
                ipv4_address: "192.168.1.50".to_string(),
                is_primary_hint: true,
                audience_explanation: String::new(),
                prerequisites: Vec::new(),
            }],
            multiple_interfaces_detected: false,
            summary: String::new(),
            evidence: Vec::new(),
            unknown_reasons: Vec::new(),
        };
        let ts = PrivateNetworkDiagnostics {
            provider: "tailscale".to_string(),
            status: PrivateNetworkClientStatus::ConnectedUsable,
            confidence: DetectionConfidence::Medium,
            client_detected: true,
            addresses: vec!["100.88.12.34".to_string()],
            primary_address: Some("100.88.12.34".to_string()),
            summary: String::new(),
            guidance: String::new(),
            official_download_url: TAILSCALE_DOWNLOAD_URL.to_string(),
            official_docs_url: TAILSCALE_DOCS_URL.to_string(),
            evidence: Vec::new(),
            unknown_reasons: Vec::new(),
        };
        let zt = PrivateNetworkDiagnostics {
            provider: "zerotier".to_string(),
            status: PrivateNetworkClientStatus::NotDetected,
            confidence: DetectionConfidence::Medium,
            client_detected: false,
            addresses: Vec::new(),
            primary_address: None,
            summary: String::new(),
            guidance: String::new(),
            official_download_url: ZEROTIER_DOWNLOAD_URL.to_string(),
            official_docs_url: ZEROTIER_DOCS_URL.to_string(),
            evidence: Vec::new(),
            unknown_reasons: Vec::new(),
        };

        // Even with blank server-ip, loopback listening socket blocks all remote methods.
        let loop_res = build_method_suitabilities_with_bindings(
            BindAddressKind::BlankAllInterfaces,
            None,
            Some("127.0.0.1:25565"),
            true,
            InstanceLifecycleState::Running,
            ListeningStatus::Listening,
            &lan,
            &ts,
            &zt,
        );
        assert!(loop_res
            .iter()
            .all(|m| m.status == SuitabilityStatus::Blocked));

        // Pinned to LAN IP allows LAN (caution) and blocks Tailscale.
        let pin_res = build_method_suitabilities_with_bindings(
            BindAddressKind::PrivateIpv4,
            Some("192.168.1.50"),
            Some("192.168.1.50:25565"),
            true,
            InstanceLifecycleState::Running,
            ListeningStatus::Listening,
            &lan,
            &ts,
            &zt,
        );
        let lan_m = pin_res.iter().find(|m| m.method == "lan").expect("lan");
        let ts_m = pin_res
            .iter()
            .find(|m| m.method == "tailscale")
            .expect("ts");
        assert_eq!(lan_m.status, SuitabilityStatus::Caution);
        assert_eq!(ts_m.status, SuitabilityStatus::Blocked);
    }

    #[test]
    fn bind_error_sanitizes_control_and_bidi_characters() {
        let (_, msg) = classify_bind_address(Some("bad\n\r\u{202E}ip"));
        assert!(!msg.contains('\n'));
        assert!(!msg.contains('\r'));
        assert!(!msg.contains('\u{202E}'));
    }

    #[cfg(unix)]
    #[test]
    fn proc_net_tcp6_decodes_wildcard_and_loopback() {
        let header = "  sl  local_address                         remote_address                        st\n";
        let wildcard = format!("{header}   0: 00000000000000000000000000000000:63DD 00000000000000000000000000000000:0000 0A\n");
        assert_eq!(
            parse_proc_net_tcp_listening(&wildcard, 25565, true).as_deref(),
            Some("[::]:25565")
        );

        let loop_hex = if cfg!(target_endian = "little") {
            "00000000000000000000000001000000"
        } else {
            "00000000000000000000000000000001"
        };
        let loopback =
            format!("{header}   0: {loop_hex}:63DD 00000000000000000000000000000000:0000 0A\n");
        assert_eq!(
            parse_proc_net_tcp_listening(&loopback, 25565, true).as_deref(),
            Some("[::1]:25565")
        );
    }

    #[cfg(unix)]
    #[test]
    fn path_is_symlink_or_reparse_point_fails_closed_and_rejects_symlinks() {
        let dir = std::env::temp_dir().join(format!("shadow_s141_conn_sym_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create dir");
        let real_file = dir.join("real.bin");
        fs::write(&real_file, b"ok").expect("write real");
        let link = dir.join("link.bin");
        std::os::unix::fs::symlink(&real_file, &link).expect("create symlink");

        assert!(!path_is_symlink_or_reparse_point(&real_file));
        assert!(path_is_symlink_or_reparse_point(&link));
        assert!(path_is_symlink_or_reparse_point(&dir.join("missing.bin")));

        let _ = fs::remove_dir_all(&dir);
    }
}
