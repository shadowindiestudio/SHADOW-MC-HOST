use crate::error::{AppError, AppResult};
use crate::server_instances::{
    instance_io_lock, read_instance_record_in_dir, resolve_instances_root,
    resolve_managed_instance_dir, validate_instance_id, validate_memory_bounds,
    verify_existing_instance_containment, write_instance_record_atomically, ServerInstanceRecord,
    ServerInstancesListReport,
};
use crate::server_lifecycle::ServerProcessManager;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

pub const MAX_JVM_ARGS_COUNT: usize = 24;
pub const MAX_JVM_ARG_LEN: usize = 128;
pub const MAX_JVM_ARGS_TOTAL_LEN: usize = 1536;
pub const BALANCED_PRESET_FLAGS: &[&str] = &[
    "-XX:+UseG1GC",
    "-XX:+ParallelRefProcEnabled",
    "-XX:MaxGCPauseMillis=200",
    "-XX:+DisableExplicitGC",
];

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum StartupPreset {
    #[default]
    Conservative,
    Balanced,
    Custom,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StartupPresetDescriptor {
    pub id: StartupPreset,
    pub label: String,
    pub description: String,
    pub flags: Vec<String>,
    pub compatibility_note: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HostMemoryInfo {
    pub total_mb: u64,
    pub available_mb: Option<u64>,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InstanceStartupConfigSnapshot {
    pub instance_id: String,
    pub instance_name: String,
    pub memory_min_mb: u32,
    pub memory_max_mb: u32,
    pub startup_preset: StartupPreset,
    pub jvm_args: Vec<String>,
    pub effective_jvm_args: Vec<String>,
    pub effective_launch_args: Vec<String>,
    pub selected_java_id: Option<String>,
    pub selected_java_path: Option<String>,
    pub selected_java_major: Option<u32>,
    pub server_jar_name: Option<String>,
    pub server_running: bool,
    pub host_memory: Option<HostMemoryInfo>,
    pub presets: Vec<StartupPresetDescriptor>,
    pub updated_at_epoch_ms: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveInstanceStartupConfigInput {
    pub instance_id: String,
    pub memory_min_mb: u32,
    pub memory_max_mb: u32,
    pub startup_preset: StartupPreset,
    pub jvm_args: Vec<String>,
    pub expected_updated_at_epoch_ms: u64,
    pub user_confirmed: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SaveInstanceStartupConfigResult {
    pub snapshot: InstanceStartupConfigSnapshot,
    pub instance: ServerInstanceRecord,
    pub report: ServerInstancesListReport,
    pub restart_required: bool,
    pub summary: String,
}

const DISALLOWED_XX_PREFIXES: &[&str] = &[
    "onoutofmemoryerror",
    "onerror",
    "errorfile",
    "heapdumppath",
    "replaydatafile",
    "compilecommandfile",
    "flightrecorderoptions",
    "startflightrecording",
    "archiveclassesatexit",
    "sharedarchivefile",
    "flags",
    "vmoptionsfile",
    "traceclassloading",
    "sharedclasslistfile",
    "extraclasslistfile",
    "dumpclasslist",
    "dumploadedclasslist",
    "jvmti",
    "unlockdiagnosticvmoptions",
    "unlockexperimentalvmoptions",
    "abort",
];

const SAFE_D_PROPERTY_KEYS: &[&str] = &[
    "file.encoding",
    "java.awt.headless",
    "terminal.jline",
    "terminal.ansi",
    "paper.ignorejavaversion",
    "paper.playerconnection.keepalive",
    "paper.explicit-flush",
    "paper.maxconcurrentlogins",
    "paper.disable-watchdog",
];

const GC_SELECTOR_FLAGS: &[&str] = &[
    "useg1gc",
    "usezgc",
    "useparallelgc",
    "useparalleloldgc",
    "useserialgc",
    "useshenandoahgc",
    "useepsilongc",
];

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

pub fn preset_descriptors() -> Vec<StartupPresetDescriptor> {
    vec![
        StartupPresetDescriptor {
            id: StartupPreset::Conservative,
            label: "Conservative (Default)".to_string(),
            description: "No extra JVM flags beyond your minimum and maximum memory limits. Simplest and safest baseline for modest hardware.".to_string(),
            flags: Vec::new(),
            compatibility_note: "Compatible with all supported PaperMC Java versions (Java 17, 21, and 25).".to_string(),
        },
        StartupPresetDescriptor {
            id: StartupPreset::Balanced,
            label: "Balanced (Standard G1GC)".to_string(),
            description: "Enables standard G1 garbage collection, parallel reference processing, a 200ms pause target, and disables explicit System.gc() stalls.".to_string(),
            flags: BALANCED_PRESET_FLAGS.iter().map(|s| (*s).to_string()).collect(),
            compatibility_note: "Uses standard non-experimental HotSpot flags supported across Java 17, 21, and 25. Results vary by world size and CPU.".to_string(),
        },
        StartupPresetDescriptor {
            id: StartupPreset::Custom,
            label: "Advanced / Custom".to_string(),
            description: "Supply your own validated JVM startup flags. Unsafe agent, classpath, arg-file, and duplicate memory flags are rejected automatically.".to_string(),
            flags: Vec::new(),
            compatibility_note: "Only enter flags you understand. All flags are passed directly to Java without a shell.".to_string(),
        },
    ]
}

fn is_valid_mem_size_token(token: &str) -> bool {
    if token.len() < 2 {
        return false;
    }
    let (digits, suffix) = token.split_at(token.len() - 1);
    let last = suffix.chars().next().unwrap_or('\0');
    matches!(last, 'k' | 'K' | 'm' | 'M' | 'g' | 'G')
        && !digits.is_empty()
        && digits.chars().all(|c| c.is_ascii_digit())
        && !digits.starts_with('0')
}

fn validate_single_jvm_arg(raw: &str) -> AppResult<String> {
    let arg = raw.trim();
    if arg.is_empty() {
        return Err(AppError::InvalidInput(
            "Empty JVM argument entries are not allowed.".to_string(),
        ));
    }
    if arg.len() > MAX_JVM_ARG_LEN {
        return Err(AppError::InvalidInput(format!(
            "JVM argument '{arg}' exceeds the {MAX_JVM_ARG_LEN}-character safety limit."
        )));
    }
    if arg.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err(AppError::InvalidInput(format!(
            "JVM argument '{arg}' cannot contain whitespace or control characters."
        )));
    }
    if arg.starts_with('@') {
        return Err(AppError::InvalidInput(
            "Argument-file references starting with '@' are not allowed.".to_string(),
        ));
    }
    if !arg.starts_with('-') {
        return Err(AppError::InvalidInput(format!(
            "JVM argument '{arg}' must start with '-' (bare positional arguments and JAR names are not allowed)."
        )));
    }
    if !arg
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '+' | '_' | '.' | ':' | '=' | ','))
    {
        return Err(AppError::InvalidInput(format!(
            "JVM argument '{arg}' contains disallowed characters. Only letters, digits, and - + _ . : = , are permitted."
        )));
    }

    let lower = arg.to_ascii_lowercase();

    // Explicitly explain dangerous or conflicting categories
    if lower.starts_with("-javaagent")
        || lower.starts_with("-agentpath")
        || lower.starts_with("-agentlib")
        || lower.starts_with("-xdebug")
        || lower.starts_with("-xrunjdwp")
    {
        return Err(AppError::InvalidInput(format!(
            "JVM argument '{arg}' is rejected because Java/native agents and debug attach flags are not permitted."
        )));
    }
    if lower == "-cp"
        || lower.starts_with("-cp:")
        || lower == "-classpath"
        || lower.starts_with("-classpath=")
        || lower == "--class-path"
        || lower.starts_with("--class-path=")
        || lower.starts_with("-xbootclasspath")
        || lower == "-jar"
        || lower == "--jar"
        || lower.starts_with("-jar=")
        || lower == "-p"
        || lower == "--module-path"
        || lower.starts_with("--module-path=")
        || lower.starts_with("--patch-module")
        || lower.starts_with("--upgrade-module-path")
        || lower.starts_with("--limit-modules")
        || lower.starts_with("--add-modules")
        || lower.starts_with("--add-opens")
        || lower.starts_with("--add-exports")
        || lower.starts_with("--add-reads")
    {
        return Err(AppError::InvalidInput(format!(
            "JVM argument '{arg}' is rejected because classpath, module, bootstrap, and JAR overrides are managed by SHADOW MC HOST."
        )));
    }
    if lower.starts_with("-xms") || lower.starts_with("-xmx") {
        return Err(AppError::InvalidInput(format!(
            "Do not place '{arg}' in Additional JVM Arguments. Use the Minimum and Maximum Memory controls instead."
        )));
    }
    if lower.starts_with("-xlog") || lower.starts_with("-xshare") || lower.starts_with("-verbose") {
        return Err(AppError::InvalidInput(format!(
            "JVM argument '{arg}' is rejected because external log/archive output overrides are not permitted."
        )));
    }

    // Strict allowlist of safe JVM flag families
    if arg == "-server" || arg == "-Xnoclassgc" {
        return Ok(arg.to_string());
    }
    if let Some(size) = arg
        .strip_prefix("-Xss")
        .or_else(|| arg.strip_prefix("-Xmn"))
    {
        if is_valid_mem_size_token(size) {
            return Ok(arg.to_string());
        }
        return Err(AppError::InvalidInput(format!(
            "JVM argument '{arg}' must specify a positive whole number with K, M, or G unit (for example -Xss1M)."
        )));
    }
    if let Some(body) = arg.strip_prefix("-XX:") {
        let trimmed_body = body.strip_prefix('+').or_else(|| body.strip_prefix('-'));
        if let Some(flag_name) = trimmed_body {
            if flag_name.is_empty()
                || !flag_name
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '_')
                || !flag_name.starts_with(|c: char| c.is_ascii_alphabetic())
            {
                return Err(AppError::InvalidInput(format!(
                    "JVM flag '{arg}' has an invalid -XX boolean flag name."
                )));
            }
            let lower_flag = flag_name.to_ascii_lowercase();
            if DISALLOWED_XX_PREFIXES
                .iter()
                .any(|blocked| lower_flag.starts_with(blocked))
            {
                return Err(AppError::InvalidInput(format!(
                    "JVM flag '{arg}' is not permitted because it overrides diagnostics, experimental VM options, or external commands/files."
                )));
            }
            return Ok(arg.to_string());
        }
        if let Some((key, val)) = body.split_once('=') {
            if key.is_empty()
                || val.is_empty()
                || !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
                || !key.starts_with(|c: char| c.is_ascii_alphabetic())
                || !val
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '+' | '-' | ','))
            {
                return Err(AppError::InvalidInput(format!(
                    "JVM flag '{arg}' has an invalid -XX key=value format."
                )));
            }
            let lower_key = key.to_ascii_lowercase();
            if DISALLOWED_XX_PREFIXES
                .iter()
                .any(|blocked| lower_key.starts_with(blocked))
            {
                return Err(AppError::InvalidInput(format!(
                    "JVM flag '{arg}' is not permitted because it overrides diagnostics, experimental VM options, or external commands/files."
                )));
            }
            return Ok(arg.to_string());
        }
        return Err(AppError::InvalidInput(format!(
            "JVM flag '{arg}' must use -XX:+Flag, -XX:-Flag, or -XX:Key=Value syntax."
        )));
    }
    if let Some(prop) = arg.strip_prefix("-D") {
        let Some((key, val)) = prop.split_once('=') else {
            return Err(AppError::InvalidInput(format!(
                "System property '{arg}' must use -Dkey=value syntax."
            )));
        };
        let lower_key = key.to_ascii_lowercase();
        if !SAFE_D_PROPERTY_KEYS.contains(&lower_key.as_str()) {
            return Err(AppError::InvalidInput(format!(
                "System property '-D{key}' is not on the approved safe PaperMC property allowlist."
            )));
        }
        if val.is_empty()
            || !val
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        {
            return Err(AppError::InvalidInput(format!(
                "System property '{arg}' contains an unsupported value."
            )));
        }
        return Ok(arg.to_string());
    }

    Err(AppError::InvalidInput(format!(
        "JVM argument '{arg}' is not in the supported safe flag families (-XX:, -Xss, -Xmn, -server, -Xnoclassgc, or approved -D properties)."
    )))
}

fn gc_selector_name(flag: &str) -> Option<&'static str> {
    let body = flag.strip_prefix("-XX:+")?;
    let lower = body.to_ascii_lowercase();
    GC_SELECTOR_FLAGS
        .iter()
        .copied()
        .find(|name| *name == lower.as_str())
}

pub fn validate_jvm_args(raw_args: &[String]) -> AppResult<Vec<String>> {
    if raw_args.len() > MAX_JVM_ARGS_COUNT {
        return Err(AppError::InvalidInput(format!(
            "Too many JVM arguments (maximum {MAX_JVM_ARGS_COUNT})."
        )));
    }
    let mut validated = Vec::with_capacity(raw_args.len());
    let mut seen_lower = HashSet::new();
    let mut selected_gc: Option<(&'static str, String)> = None;
    let mut total_len = 0usize;

    for raw in raw_args {
        let arg = validate_single_jvm_arg(raw)?;
        total_len += arg.len();
        if total_len > MAX_JVM_ARGS_TOTAL_LEN {
            return Err(AppError::InvalidInput(format!(
                "Combined JVM arguments exceed the {MAX_JVM_ARGS_TOTAL_LEN}-character limit."
            )));
        }
        let key_lower = arg.to_ascii_lowercase();
        if !seen_lower.insert(key_lower) {
            return Err(AppError::InvalidInput(format!(
                "Duplicate JVM argument '{arg}' is not allowed."
            )));
        }
        if let Some(gc_name) = gc_selector_name(&arg) {
            if let Some((prev_gc, prev_arg)) = &selected_gc {
                if *prev_gc != gc_name {
                    return Err(AppError::InvalidInput(format!(
                        "Conflicting garbage collector flags: '{prev_arg}' and '{arg}' cannot be enabled together."
                    )));
                }
            } else {
                selected_gc = Some((gc_name, arg.clone()));
            }
        }
        validated.push(arg);
    }

    Ok(validated)
}

pub fn validate_startup_config(
    preset: StartupPreset,
    raw_args: &[String],
) -> AppResult<Vec<String>> {
    let validated = validate_jvm_args(raw_args)?;
    match preset {
        StartupPreset::Conservative | StartupPreset::Balanced => {
            if !validated.is_empty() {
                return Err(AppError::InvalidInput(
                    "Custom JVM arguments can only be saved when the preset is set to Advanced / Custom."
                        .to_string(),
                ));
            }
            Ok(Vec::new())
        }
        StartupPreset::Custom => Ok(validated),
    }
}

pub fn effective_jvm_flags(preset: StartupPreset, custom_args: &[String]) -> Vec<String> {
    match preset {
        StartupPreset::Conservative => Vec::new(),
        StartupPreset::Balanced => BALANCED_PRESET_FLAGS
            .iter()
            .map(|s| (*s).to_string())
            .collect(),
        StartupPreset::Custom => custom_args.to_vec(),
    }
}

pub fn build_effective_launch_args(
    memory_min_mb: u32,
    memory_max_mb: u32,
    preset: StartupPreset,
    custom_args: &[String],
    jar_name: &str,
) -> Vec<String> {
    let mut args = Vec::with_capacity(5 + custom_args.len() + BALANCED_PRESET_FLAGS.len());
    args.push(format!("-Xms{memory_min_mb}M"));
    args.push(format!("-Xmx{memory_max_mb}M"));
    args.extend(effective_jvm_flags(preset, custom_args));
    args.push("-jar".to_string());
    args.push(jar_name.to_string());
    args.push("nogui".to_string());
    args
}

#[cfg(unix)]
pub fn detect_host_memory() -> Option<HostMemoryInfo> {
    use std::io::Read;
    let file = std::fs::File::open("/proc/meminfo").ok()?;
    let mut text = String::new();
    file.take(16 * 1024).read_to_string(&mut text).ok()?;
    let mut total_kb: Option<u64> = None;
    let mut avail_kb: Option<u64> = None;
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix("MemTotal:") {
            total_kb = rest.split_whitespace().next().and_then(|v| v.parse().ok());
        } else if let Some(rest) = line.strip_prefix("MemAvailable:") {
            avail_kb = rest.split_whitespace().next().and_then(|v| v.parse().ok());
        }
    }
    let total_mb = total_kb? / 1024;
    if total_mb == 0 {
        return None;
    }
    Some(HostMemoryInfo {
        total_mb,
        available_mb: avail_kb.map(|kb| kb / 1024),
        source: "/proc/meminfo".to_string(),
    })
}

#[cfg(windows)]
pub fn detect_host_memory() -> Option<HostMemoryInfo> {
    #[repr(C)]
    struct MemoryStatusEx {
        dw_length: u32,
        dw_memory_load: u32,
        ull_total_phys: u64,
        ull_avail_phys: u64,
        ull_total_page_file: u64,
        ull_avail_page_file: u64,
        ull_total_virtual: u64,
        ull_avail_virtual: u64,
        ull_avail_extended_virtual: u64,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalMemoryStatusEx(lp_buffer: *mut MemoryStatusEx) -> i32;
    }

    let mut status = MemoryStatusEx {
        dw_length: std::mem::size_of::<MemoryStatusEx>() as u32,
        dw_memory_load: 0,
        ull_total_phys: 0,
        ull_avail_phys: 0,
        ull_total_page_file: 0,
        ull_avail_page_file: 0,
        ull_total_virtual: 0,
        ull_avail_virtual: 0,
        ull_avail_extended_virtual: 0,
    };

    // SAFETY: `status` is a valid, properly sized stack-allocated MEMORYSTATUSEX struct.
    let ok = unsafe { GlobalMemoryStatusEx(&mut status) };
    if ok == 0 {
        return None;
    }
    let total_mb = status.ull_total_phys / (1024 * 1024);
    if total_mb == 0 {
        return None;
    }
    Some(HostMemoryInfo {
        total_mb,
        available_mb: Some(status.ull_avail_phys / (1024 * 1024)),
        source: "Windows GlobalMemoryStatusEx".to_string(),
    })
}

#[cfg(not(any(unix, windows)))]
pub fn detect_host_memory() -> Option<HostMemoryInfo> {
    None
}

fn read_installed_jar_name_if_present(instance_dir: &Path) -> Option<String> {
    use std::io::Read;
    let state_path = instance_dir.join("server-state.json");
    let meta = std::fs::symlink_metadata(&state_path).ok()?;
    if crate::java_installer::is_symlink_or_reparse_point(&meta)
        || !meta.is_file()
        || meta.len() > 64 * 1024
    {
        return None;
    }
    let file = std::fs::File::open(&state_path).ok()?;
    let mut text = String::new();
    file.take(64 * 1024).read_to_string(&mut text).ok()?;
    let val: serde_json::Value = serde_json::from_str(&text).ok()?;
    val.get("installedJarName")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
}

fn build_snapshot(
    record: &ServerInstanceRecord,
    instance_dir: &Path,
    server_running: bool,
) -> InstanceStartupConfigSnapshot {
    let server_jar_name = read_installed_jar_name_if_present(instance_dir);
    let preview_jar = server_jar_name.as_deref().unwrap_or("paper.jar");
    let effective_jvm_args = effective_jvm_flags(record.startup_preset, &record.jvm_args);
    let effective_launch_args = build_effective_launch_args(
        record.memory_min_mb,
        record.memory_max_mb,
        record.startup_preset,
        &record.jvm_args,
        preview_jar,
    );

    InstanceStartupConfigSnapshot {
        instance_id: record.instance_id.clone(),
        instance_name: record.name.clone(),
        memory_min_mb: record.memory_min_mb,
        memory_max_mb: record.memory_max_mb,
        startup_preset: record.startup_preset,
        jvm_args: record.jvm_args.clone(),
        effective_jvm_args,
        effective_launch_args,
        selected_java_id: record.selected_java_id.clone(),
        selected_java_path: record.selected_java_path.clone(),
        selected_java_major: record.selected_java_major,
        server_jar_name,
        server_running,
        host_memory: detect_host_memory(),
        presets: preset_descriptors(),
        updated_at_epoch_ms: record.updated_at_epoch_ms,
    }
}

pub fn get_instance_startup_config_in_dir(
    base_data_dir: &Path,
    instance_id: &str,
    process_manager: &ServerProcessManager,
) -> AppResult<InstanceStartupConfigSnapshot> {
    let valid_id = validate_instance_id(instance_id)?;
    let _guard = instance_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let server_running = process_manager.is_instance_active(&valid_id);
    let instances_root = resolve_instances_root(base_data_dir);
    let instance_dir = resolve_managed_instance_dir(&instances_root, &valid_id)?;
    let canonical_dir = verify_existing_instance_containment(&instances_root, &instance_dir)?;
    let record =
        read_instance_record_in_dir(&canonical_dir, &valid_id).map_err(AppError::InvalidInput)?;
    Ok(build_snapshot(&record, &canonical_dir, server_running))
}

pub fn save_instance_startup_config_in_dir(
    base_data_dir: &Path,
    input: SaveInstanceStartupConfigInput,
    process_manager: &ServerProcessManager,
) -> AppResult<SaveInstanceStartupConfigResult> {
    if !input.user_confirmed {
        return Err(AppError::InvalidInput(
            "Explicit confirmation is required before saving startup settings.".to_string(),
        ));
    }
    let valid_id = validate_instance_id(&input.instance_id)?;
    let (memory_min_mb, memory_max_mb) =
        validate_memory_bounds(input.memory_min_mb, input.memory_max_mb)?;
    let validated_args = validate_startup_config(input.startup_preset, &input.jvm_args)?;

    let _guard = instance_io_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let server_running = process_manager.is_instance_active(&valid_id);

    let instances_root = resolve_instances_root(base_data_dir);
    let instance_dir = resolve_managed_instance_dir(&instances_root, &valid_id)?;
    let canonical_dir = verify_existing_instance_containment(&instances_root, &instance_dir)?;

    let mut current =
        read_instance_record_in_dir(&canonical_dir, &valid_id).map_err(AppError::InvalidInput)?;

    if current.updated_at_epoch_ms != input.expected_updated_at_epoch_ms {
        return Err(AppError::InvalidInput(
            "This instance's startup settings changed outside this view since they were loaded. Reload before saving."
                .to_string(),
        ));
    }

    let unchanged = current.memory_min_mb == memory_min_mb
        && current.memory_max_mb == memory_max_mb
        && current.startup_preset == input.startup_preset
        && current.jvm_args == validated_args;

    if !unchanged {
        current.memory_min_mb = memory_min_mb;
        current.memory_max_mb = memory_max_mb;
        current.startup_preset = input.startup_preset;
        current.jvm_args = validated_args;
        current.updated_at_epoch_ms =
            current_epoch_ms().max(current.updated_at_epoch_ms.saturating_add(1));
        write_instance_record_atomically(&canonical_dir, &current)?;
    }

    let report = crate::server_instances::collect_instances_unlocked(&instances_root)?;
    let snapshot = build_snapshot(&current, &canonical_dir, server_running);
    let restart_required = server_running && !unchanged;
    let summary = if unchanged {
        "No startup settings differed from the saved instance configuration.".to_string()
    } else if restart_required {
        "Startup settings saved for this instance. Restart the running server for new memory limits and JVM flags to take effect."
            .to_string()
    } else {
        "Startup settings saved. They will be used the next time this server starts.".to_string()
    };

    Ok(SaveInstanceStartupConfigResult {
        snapshot,
        instance: current,
        report,
        restart_required,
        summary,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::server_instances::{
        create_server_instance_in_dir, CreateServerInstanceInput, ServerSoftwareKind,
    };

    fn temp_base(tag: &str) -> std::path::PathBuf {
        use std::sync::atomic::{AtomicU64, Ordering};
        static COUNTER: AtomicU64 = AtomicU64::new(0);
        let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
        std::env::temp_dir().join(format!(
            "shadow_mc_host_startup_{tag}_{}_{}_{}",
            std::process::id(),
            current_epoch_ms(),
            seq
        ))
    }

    fn setup_instance(tag: &str) -> (std::path::PathBuf, ServerInstanceRecord) {
        let base = temp_base(tag);
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&base).unwrap();
        let created = create_server_instance_in_dir(
            &base,
            CreateServerInstanceInput {
                name: format!("Startup {tag}"),
                minecraft_version: "1.21.4".to_string(),
                server_software: ServerSoftwareKind::Papermc,
                paper_build_id: Some(120),
                selected_java_id: None,
                selected_java_path: None,
                selected_java_major: None,
                memory_min_mb: 1024,
                memory_max_mb: 2048,
            },
        )
        .unwrap();
        (base, created.instance)
    }

    #[test]
    fn validates_safe_jvm_args_and_rejects_dangerous_categories() {
        let ok = validate_jvm_args(&[
            "-XX:+UseG1GC".to_string(),
            "-XX:MaxGCPauseMillis=150".to_string(),
            "-Xss1M".to_string(),
            "-Dfile.encoding=UTF-8".to_string(),
        ])
        .unwrap();
        assert_eq!(ok.len(), 4);

        // Dangerous / disallowed categories must all fail
        for bad in [
            "-javaagent:evil.jar",
            "-agentpath:evil.dll",
            "-agentlib:jdwp=transport=dt_socket",
            "@args.txt",
            "-cp",
            "-classpath=foo",
            "--class-path=foo",
            "-Xbootclasspath/a:evil.jar",
            "--patch-module=java.base=evil",
            "--add-opens=java.base/java.lang=ALL-UNNAMED",
            "-jar",
            "-Xms2G",
            "-Xmx4G",
            "-XX:OnOutOfMemoryError=calc.exe",
            "-XX:OnError=cmd.exe",
            "-XX:ErrorFile=out.log",
            "-XX:HeapDumpPath=dump.hprof",
            "-XX:+UnlockExperimentalVMOptions",
            "-Xlog:gc*:file=gc.log",
            "-Djava.security.manager=allow",
            "-Duser.dir=C:/evil",
            "server.jar",
            "foo;bar",
        ] {
            assert!(
                validate_jvm_args(&[bad.to_string()]).is_err(),
                "expected rejection for '{bad}'"
            );
        }

        // Conflicting GC selectors rejected
        assert!(
            validate_jvm_args(&["-XX:+UseG1GC".to_string(), "-XX:+UseZGC".to_string(),]).is_err()
        );

        // Duplicates rejected
        assert!(
            validate_jvm_args(&["-XX:+UseG1GC".to_string(), "-XX:+useg1gc".to_string(),]).is_err()
        );
    }

    #[test]
    fn builds_effective_launch_args_in_safe_order_without_shell() {
        let args = build_effective_launch_args(
            2048,
            4096,
            StartupPreset::Balanced,
            &[],
            "paper-1.21.4-120.jar",
        );
        assert_eq!(args[0], "-Xms2048M");
        assert_eq!(args[1], "-Xmx4096M");
        assert!(args.contains(&"-XX:+UseG1GC".to_string()));
        assert_eq!(
            &args[args.len() - 3..],
            &["-jar", "paper-1.21.4-120.jar", "nogui"]
        );
    }

    #[test]
    fn persists_per_instance_startup_settings_and_preserves_server_properties() {
        let (base, inst) = setup_instance("persist_iso");
        let (base2, inst2) = setup_instance("persist_other");
        let pm = ServerProcessManager::default();
        let props_path = std::path::PathBuf::from(&inst.server_directory).join("server.properties");
        std::fs::write(&props_path, "motd=Keep Me Unchanged\nserver-port=25565\n").unwrap();

        // Reject unconfirmed save
        assert!(save_instance_startup_config_in_dir(
            &base,
            SaveInstanceStartupConfigInput {
                instance_id: inst.instance_id.clone(),
                memory_min_mb: 2048,
                memory_max_mb: 4096,
                startup_preset: StartupPreset::Balanced,
                jvm_args: vec![],
                expected_updated_at_epoch_ms: inst.updated_at_epoch_ms,
                user_confirmed: false,
            },
            &pm,
        )
        .is_err());

        // Reject custom args when preset is Balanced
        assert!(save_instance_startup_config_in_dir(
            &base,
            SaveInstanceStartupConfigInput {
                instance_id: inst.instance_id.clone(),
                memory_min_mb: 2048,
                memory_max_mb: 4096,
                startup_preset: StartupPreset::Balanced,
                jvm_args: vec!["-XX:+UseZGC".to_string()],
                expected_updated_at_epoch_ms: inst.updated_at_epoch_ms,
                user_confirmed: true,
            },
            &pm,
        )
        .is_err());

        // Save valid Custom settings
        let saved = save_instance_startup_config_in_dir(
            &base,
            SaveInstanceStartupConfigInput {
                instance_id: inst.instance_id.clone(),
                memory_min_mb: 2048,
                memory_max_mb: 4096,
                startup_preset: StartupPreset::Custom,
                jvm_args: vec![
                    "-XX:+UseG1GC".to_string(),
                    "-XX:MaxGCPauseMillis=100".to_string(),
                ],
                expected_updated_at_epoch_ms: inst.updated_at_epoch_ms,
                user_confirmed: true,
            },
            &pm,
        )
        .unwrap();
        assert_eq!(saved.instance.startup_preset, StartupPreset::Custom);
        assert_eq!(saved.instance.memory_max_mb, 4096);
        assert_eq!(
            std::fs::read_to_string(&props_path).unwrap(),
            "motd=Keep Me Unchanged\nserver-port=25565\n"
        );

        // Stale update rejected
        assert!(save_instance_startup_config_in_dir(
            &base,
            SaveInstanceStartupConfigInput {
                instance_id: inst.instance_id.clone(),
                memory_min_mb: 1024,
                memory_max_mb: 2048,
                startup_preset: StartupPreset::Conservative,
                jvm_args: vec![],
                expected_updated_at_epoch_ms: inst.updated_at_epoch_ms,
                user_confirmed: true,
            },
            &pm,
        )
        .is_err());

        // Other instance remains untouched
        let other = get_instance_startup_config_in_dir(&base2, &inst2.instance_id, &pm).unwrap();
        assert_eq!(other.startup_preset, StartupPreset::Conservative);
        assert!(other.jvm_args.is_empty());

        let _ = std::fs::remove_dir_all(&base);
        let _ = std::fs::remove_dir_all(&base2);
    }

    #[test]
    fn deserializes_legacy_instance_json_without_startup_fields_with_safe_defaults() {
        let (base, inst) = setup_instance("legacy_json");
        let path = std::path::PathBuf::from(&inst.instance_directory).join("instance.json");
        let mut raw: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        raw.as_object_mut().unwrap().remove("startupPreset");
        raw.as_object_mut().unwrap().remove("jvmArgs");
        std::fs::write(&path, serde_json::to_string_pretty(&raw).unwrap()).unwrap();

        let loaded = get_instance_startup_config_in_dir(
            &base,
            &inst.instance_id,
            &ServerProcessManager::default(),
        )
        .unwrap();
        assert_eq!(loaded.startup_preset, StartupPreset::Conservative);
        assert!(loaded.jvm_args.is_empty());

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn rejects_tampered_invalid_jvm_args_in_instance_json() {
        let (base, inst) = setup_instance("tampered_args");
        let path = std::path::PathBuf::from(&inst.instance_directory).join("instance.json");
        let mut raw: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        let map = raw.as_object_mut().unwrap();
        map.insert("startupPreset".to_string(), serde_json::json!("custom"));
        map.insert(
            "jvmArgs".to_string(),
            serde_json::json!(["-javaagent:evil.jar"]),
        );
        std::fs::write(&path, serde_json::to_string_pretty(&raw).unwrap()).unwrap();

        assert!(get_instance_startup_config_in_dir(
            &base,
            &inst.instance_id,
            &ServerProcessManager::default(),
        )
        .is_err());

        let _ = std::fs::remove_dir_all(&base);
    }
}
