<p align="center">
  <img src="public/brand/shadow-mc-host-logo.svg" alt="SHADOW MC HOST" width="320" />
</p>

# SHADOW MC HOST

**SHADOW MC HOST** (`v0.1.0`) is a lightweight, local-first **Windows 10/11 (64-bit)** desktop application for setting up, configuring, backing up, and managing **PaperMC** Minecraft Java Edition servers — without requiring cloud accounts, subscriptions, or command-line tools.

> **Current status (`Part 19.2`):** Frontend implementation, branding integration, documentation, TypeScript checks, Vite production build, and unit/regression tests pass in the authoring environment. **Native Rust compilation (`cargo`) and physical Windows 10/11 installer/runtime/taskbar verification remain pending**, and current release packaging is configured as **unsigned** (no Authenticode certificate yet). See [Known Issues](docs/KNOWN_ISSUES.md) for details.

---

## Key Capabilities (Implemented in V1)

- **Java Runtime Discovery & Guided Install** — Read-only detection across `JAVA_HOME`, `PATH`, and standard Windows folders, plus optional explicitly confirmed **Eclipse Temurin JRE** downloads.
- **PaperMC Discovery & Verification** — Fetches official PaperMC releases (`https://fill.papermc.io/v3`), evaluates Java version compatibility, and verifies JAR downloads with **SHA-256**.
- **Server Instance Management & Lifecycle** — Isolated instance directories, explicit Minecraft EULA consent, controlled start/stop/force-stop, and clean process shutdown on app exit.
- **Live Server Console & Logs** — Streaming ANSI stdout/stderr, search, pause, display clear, direct stdin command input, and bounded historical log viewing.
- **Server Configuration** — Beginner guided settings, searchable `server.properties` editor, automatic config backups, and JVM memory/flag presets (`Conservative`, `Balanced G1GC`, `Advanced / Custom`).
- **Player Administration** — Online player inspection, kicks, whitelist (`whitelist.json`), operators (`ops.json`), and bans (`banned-players.json`) via live stdin or verified offline JSON editing.
- **Connectivity Assistant (Read-Only)** — Local LAN IPv4 inspection, bind/port checks, and read-only detection of optional Tailscale/ZeroTier tools (never alters firewall, router, or VPN settings).
- **Backups & Restoration** — SHA-256-manifested local backups, retention (default `10`, max `100`), in-app UTC scheduling (while app stays open), verification, and journaled restore with crash recovery.
- **Application Settings & Profiles** — Local-only profile onboarding (`2–32` chars, no cloud account), Simple vs. Advanced workspace modes, default launch screen, and default new-instance memory (`1024–2048 MiB`).
- **Read-Only Extensions Scaffolding** — Metadata validation (`module.json`) only; no marketplace or third-party code execution in V1.

---

## Architecture Summary

- **Desktop framework:** Tauri v2 (`src-tauri/tauri.conf.json`, minimal `core:default` capability, strict `'self'` CSP)
- **Backend:** Rust (Edition `2021`, `18` domain modules, `63` registered IPC commands)
- **Frontend:** React 19 + TypeScript + Tailwind CSS v4 (rendered by Microsoft Edge WebView2)
- **Server software:** PaperMC (Minecraft Java Edition)
- **Local data location:** `%APPDATA%\com.shadowmchost.desktop\`
- **Telemetry / cloud accounts:** None

---

## Installation Entry Points

- **Recommended (Windows 10/11 64-bit):** Per-user NSIS installer (`SHADOW MC HOST_<version>_x64-setup.exe`, no admin rights required, `downloadBootstrapper` WebView2 mode).
- **Advanced (no installer):** Standalone executable archive (`SHADOW-MC-HOST_<version>_x64_standalone-exe.zip` — still stores data in `%APPDATA%\com.shadowmchost.desktop\`).

See [Installation Guide](docs/INSTALLATION.md) and [First Launch Guide](docs/FIRST_LAUNCH.md). *(Builds are currently unsigned and not yet verified on native Windows hardware.)*

---

## Documentation Index

### User Guides
- [User Guide](docs/USER_GUIDE.md) — Complete beginner-friendly walkthrough
- [Installation Guide](docs/INSTALLATION.md) — Requirements, NSIS installer, WebView2, checksums, unsigned warning
- [Windows Install Reference (Bundled)](docs/WINDOWS_INSTALL_GUIDE.md) — Concise guide bundled inside standalone `.zip`
- [First Launch Guide](docs/FIRST_LAUNCH.md) — Profile setup, Java detection/install, EULA, first server
- [Server Management](docs/SERVER_MANAGEMENT.md) — Instances, folders, lifecycle, console, logs
- [Server Configuration](docs/SERVER_CONFIGURATION.md) — `server.properties`, config backups, JVM presets
- [Java & PaperMC Guide](docs/JAVA_AND_PAPERMC.md) — Compatibility table, Temurin & PaperMC verification
- [Player Administration](docs/PLAYER_ADMINISTRATION.md) — Whitelist, operators, kicks, bans, identity records
- [Networking Guide](docs/NETWORKING_GUIDE.md) — LAN hosting, optional Tailscale/ZeroTier, exposure risks
- [Backup & Restore Guide](docs/BACKUP_AND_RESTORE.md) — Manual/scheduled backups, verification, recovery
- [Troubleshooting Guide](docs/TROUBLESHOOTING.md) — Symptom → cause → safe resolution reference

### Security & Privacy
- [Security](docs/SECURITY.md) — Local-first boundaries, path/symlink checks, allowlists, redaction, open risks
- [Privacy](docs/PRIVACY.md) — Verified local storage, outbound HTTPS requests, zero telemetry

### Developer Documentation
- [Architecture](docs/ARCHITECTURE.md) — Tauri v2, Rust modules, IPC commands, frontend & storage layout
- [Development Guide](docs/DEVELOPMENT.md) — Exact tools, scripts, setup, and environment limitations
- [Testing Guide](docs/TESTING.md) — Executed frontend checks vs. pending Rust & Windows tests
- [Contributing Guide](docs/CONTRIBUTING.md) — Conventions, scope control, security expectations, bug reports

### Release & Brand Documentation
- [Release Guide](docs/RELEASE_GUIDE.md) — Versioning, packaging, unsigned build caveats, draft release flow
- [Release Build Guide](docs/RELEASE_BUILD_GUIDE.md) — Windows/Rust build prerequisites and commands
- [Release Process Guide](docs/RELEASE_PROCESS_GUIDE.md) — CI workflow triggers, verification, rollback
- [Portable / Standalone Build Guide](docs/PORTABLE_BUILD_GUIDE.md) — Standalone `.exe` `.zip` limitations
- [Windows Verification Checklist](docs/WINDOWS_VERIFICATION_CHECKLIST.md) — Pre-publish manual Windows checklist
- [Release Notes Template](docs/RELEASE_NOTES_TEMPLATE.md) — Draft GitHub Release body
- [Known Issues](docs/KNOWN_ISSUES.md) — Verified open issues (`S08-005`, `P18-007`, `S171-004`, `S171-008`, etc.)
- [Brand Guide](docs/BRAND_GUIDE.md) — Identity, approved artwork, palette, contrast, prohibitions
- [Brand Asset Manifest](BRAND_ASSET_MANIFEST.md) — Complete SHA-256, SVG, PNG, ICO & UI usage audit
- [Machine-Readable Brand Manifest](docs/brand-asset-manifest.json) — JSON manifest synced to Part 19.1/19.2
- [Historical Part 18.2 Brand Requirements](BRAND_ASSET_REQUIREMENTS.md) — Archived pre-branding intake notes

---

## Known Limitations (Summary)

- Unsigned Windows builds (SmartScreen warning expected until Authenticode signing is configured).
- Native Windows & Rust verification pending (`S08-005`, `P18-007`, `S171-004`, `S171-008` open).
- No automatic in-app updates, no active RCON client, no extension marketplace, no modded servers, no commercial hosting/billing, and no true data-beside-EXE portable mode in V1.
- License decision pending (no `LICENSE` file in repository root yet — `S171-008`).
