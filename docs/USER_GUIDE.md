# SHADOW MC HOST — User Guide

This guide explains how to use **SHADOW MC HOST** day to day in plain language. No programming or command-line experience is required.

> **Platform & status:** SHADOW MC HOST (`v0.1.0`) is a local-first Windows 10/11 (64-bit) desktop application built with Rust, Tauri v2, and React/TypeScript for managing **PaperMC** Minecraft Java Edition servers. Native Windows runtime verification is still pending (see [Known Issues](KNOWN_ISSUES.md)).

---

## 1. Application Overview

SHADOW MC HOST runs entirely on your PC. Your profile, settings, server worlds, configuration files, logs, and backups are stored locally inside:

```text
%APPDATA%\com.shadowmchost.desktop\
```

There is no cloud account, no subscription, no telemetry, and no hosted server service in V1.

---

## 2. Navigation Layout

The desktop window has three main areas:

1. **Left Sidebar** — collapsible navigation grouped into three sections (shows the full **SHADOW MC HOST** logo when expanded and the standalone **S** symbol when collapsed):
   - **Overview:** `Dashboard`, `Java Runtime`, `PaperMC Versions`
   - **Server Modules:** `Server Instances`, `Server Console`, `Server Configuration`, `Player Management`, `Connectivity Assistant`, `Backups & Restoration`
   - **System:** `Add-ons & Extensions`, `Application Settings`
2. **Top Header Bar** — displays the compact **SHADOW MC HOST** identity and current screen context.
3. **Main Workspace** — displays the active module's controls, status cards, empty states, and action feedback.

---

## 3. Simple Mode vs. Advanced Mode

SHADOW MC HOST supports two workspace display levels controlled in **Application Settings**:

- **Simple Mode** *(default, recommended for beginners)* — hides technical diagnostic details and emphasizes clear everyday controls such as **Beginner Settings** and guided status summaries.
- **Advanced Mode** — reveals additional technical details and diagnostic views (such as detailed diagnostics in **Application Settings**). You can toggle it quickly inside **Application Settings** or set your preferred default under **General**.

Both modes use the same safe backend validations; switching modes does not change server behavior or bypass safety checks.

---

## 4. Module-by-Module Guide

### Dashboard (`Overview`)
Provides a summary of:
- Java runtime readiness
- PaperMC compatibility status
- Your local server instances and quick entry points into Server Instances

If no instances exist yet, the empty state points you straight to **Server Instances**.

### Java Runtime (`Overview`)
Scans your PC (read-only) for installed Java executables across `JAVA_HOME`, `PATH`, and standard Windows folders, verifies whether each executable works, and shows its version and vendor. Optionally, you can run the guided **Eclipse Temurin JRE** installer after explicitly confirming the download. See [Java & PaperMC Guide](JAVA_AND_PAPERMC.md).

### PaperMC Versions (`Overview`)
Fetches available PaperMC Minecraft versions and builds from PaperMC's official API (`https://fill.papermc.io/v3`) and checks whether your detected Java runtimes are compatible. See [Java & PaperMC Guide](JAVA_AND_PAPERMC.md).

### Server Instances (`Server Modules`)
Creates and manages local PaperMC server folders, handles SHA-256-verified server JAR downloads, requires explicit Minecraft EULA acceptance, starts/stops/force-stops servers, and lets you open the instance folder or recover damaged instance metadata. See [Server Management](SERVER_MANAGEMENT.md).

### Server Console (`Server Modules`)
Streams live stdout/stderr output from your running PaperMC server with ANSI color formatting, search, pause, display clear, direct stdin command submission, and bounded viewing of historical log files. See [Server Management](SERVER_MANAGEMENT.md).

### Server Configuration (`Server Modules`)
Provides four focused sub-tabs for the selected instance:
- **Beginner Settings** — guided form controls for common `server.properties` entries
- **Advanced Properties** — searchable key/value editor for `server.properties`
- **Backups** (config backups) — list and restore automatic `server.properties` backups created on save
- **Startup & JVM Settings** — minimum/maximum memory (`MiB`) and JVM presets (`Conservative (Default)`, `Balanced (Standard G1GC)`, `Advanced / Custom`)

See [Server Configuration](SERVER_CONFIGURATION.md).

### Player Management (`Server Modules`)
Inspects online players (when supported/running), manages `whitelist.json`, `ops.json`, kicks, and `banned-players.json`, and displays local historical identity info from `usercache.json` and bounded logs. See [Player Administration](PLAYER_ADMINISTRATION.md).

### Connectivity Assistant (`Server Modules`)
Read-only assistant that inspects your local LAN IPv4 addresses, `server-port` and `server-ip` settings, Windows listening status, and optional installed **Tailscale** or **ZeroTier** status. It does **not** change firewall rules, router settings, or install VPN software. See [Networking Guide](NETWORKING_GUIDE.md).

### Backups & Restoration (`Server Modules`)
Creates verified local backups with SHA-256 manifests, tracks retention (up to `100`, default `10`), supports **in-app** UTC scheduled backups (only while SHADOW MC HOST stays open), previews and verifies backups, and runs a journaled restore workflow with crash-recovery reporting. See [Backup & Restore Guide](BACKUP_AND_RESTORE.md).

### Add-ons & Extensions (`System`)
*Scaffolding only in V1.* Validates read-only `module.json` metadata inside `%APPDATA%\com.shadowmchost.desktop\modules\` (max `16 KB` per manifest, max `64` directories). There is **no** extension installation, marketplace, or third-party code execution in V1.

### Application Settings (`System`)
Organized into five tabs:
1. **General** — default workspace mode (`Simple` / `Advanced`) and default new-instance memory (`512`–`65,536` MiB; defaults `1024`–`2048` MiB)
2. **Startup & Behavior** — default screen opened on launch and whether diagnostics are expanded by default
3. **Storage & Locations** — read-only display of local `%APPDATA%\com.shadowmchost.desktop\` directories
4. **Notifications & Updates** — **About SHADOW MC HOST** identity card (`v0.1.0`, `Rust + Tauri v2`, `PaperMC`) and manual update information (no auto-updater in V1)
5. **Advanced** — diagnostics visibility and confirmed reset to default application settings (creates a backup before resetting)

---

## 5. What Is Not Included in V1

To keep expectations honest, SHADOW MC HOST V1 does **not** include:
- Automatic in-app updates
- Active RCON client control (live control uses stdin/stdout; offline edits use verified JSON files)
- Modded servers (Forge, Fabric, NeoForge) — PaperMC only
- Extension marketplace, plugin store, or third-party code execution
- Automatic port forwarding, UPnP, firewall changes, or automatic VPN setup
- Commercial hosting, billing, cloud accounts, or remote multi-machine panels
- True portable data-beside-EXE mode (data always resides in `%APPDATA%\com.shadowmchost.desktop\`)

---

## 6. Getting Help

If something behaves unexpectedly, check [Troubleshooting](TROUBLESHOOTING.md) using the symptom → cause → resolution format, or review [Known Issues](KNOWN_ISSUES.md) for documented V1 limitations.
