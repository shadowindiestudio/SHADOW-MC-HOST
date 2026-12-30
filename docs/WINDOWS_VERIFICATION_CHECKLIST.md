# SHADOW MC HOST — Native Windows Release Verification Checklist

> **Current status:** **NOT YET EXECUTED** — no native Windows 10/11 test machine or Rust toolchain is available in the development sandbox. Do not mark any item `[x]` until actually observed on Windows hardware or a clean Windows VM.

## 1. Installation Verification (NSIS `currentUser`)
- [ ] Run installer on a clean Windows 10 (64-bit) or Windows 11 (64-bit) account **without administrator rights**.
- [ ] Verify installer displays product name **SHADOW MC HOST**, version `0.1.0`, publisher metadata, and valid icon.
- [ ] Confirm installation path is per-user (`%LOCALAPPDATA%`) and requires no elevation prompt.
- [ ] Confirm Start Menu shortcut is created inside **SHADOW MC HOST**.
- [ ] Confirm installer does **not** install Java, modify `PATH`/`JAVA_HOME`, alter firewall rules, or start any Minecraft server.
- [ ] Launch the app from the Start Menu and confirm the desktop window opens cleanly.
- [ ] Test **WebView2 behavior** on a machine without WebView2 (or verify detection on an updated Windows 11 machine).
- [ ] Uninstall via **Windows Settings → Apps → Installed apps** and confirm binaries/shortcuts are removed.
- [ ] Confirm `%APPDATA%\com.shadowmchost.desktop\` (profile, settings, instances, worlds, backups) is **preserved** after uninstall.
- [ ] Reinstall the same version and confirm existing user data and instances reappear intact.

## 2. Standalone Executable Verification (`.zip`)
- [ ] Extract `SHADOW-MC-HOST_<version>_x64_standalone-exe.zip` to a normal writable folder and launch `shadow-mc-host.exe`.
- [ ] Launch from a read-only / non-writable folder and confirm app still works cleanly without failing on writes beside the `.exe`.
- [ ] (If supported) Test launching from a removable drive and verify data is still safely stored in `%APPDATA%\com.shadowmchost.desktop\`, not silently beside the `.exe`.
- [ ] Confirm deleting the extracted `.exe` folder does **not** remove `%APPDATA%\com.shadowmchost.desktop\`.
- [ ] Confirm behavior clearly fails/informs when WebView2 Runtime is missing (documented limitation).

## 3. Application Functional Verification (Tauri v2 Desktop)
- [ ] First-launch onboarding completes and persists across app restarts.
- [ ] Returning-user startup skips onboarding and respects `defaultLaunchSection`.
- [ ] **Application Settings:** Save, reload, restart persistence, optimistic conflict handling, corrupted-file preservation, and confirmed backup-and-reset.
- [ ] **Server Configuration:** Standalone sidebar navigation, instance switcher, Stage 08 `server.properties` editing/backups/restore, Stage 09 startup/JVM settings, and unsaved-edits leave warning.
- [ ] **Java Runtime:** Local Java detection (and optional guided install with explicit confirmation).
- [ ] **PaperMC:** Version/build fetch, Java compatibility evaluation, and SHA-256-verified server JAR download.
- [ ] **EULA & Instance Creation:** Explicit EULA acceptance and safe instance directory creation.
- [ ] **Server Lifecycle:** Start, graceful stop, force stop (confirmed), and clean shutdown on app exit (no orphaned `java.exe`).
- [ ] **Console:** Live output streaming, search, command submission, and historical log reading.
- [ ] **Player Management:** Online query, whitelist, operators, kick, and ban workflows (live and offline JSON).
- [ ] **Connectivity Assistant:** Honest LAN/private-network diagnostics and listening-port checks.
- [ ] **Backup & Restore:** Verified backup creation, SHA-256 manifest verification, retention/scheduling, restore, and crash recovery.
- [ ] **Extensions Scaffolding:** Confirms read-only `module.json` validation with zero code execution.

## 4. Release Integrity & Trust Verification
- [ ] `Get-FileHash -Algorithm SHA256` on every downloaded artifact matches `SHA256SUMS.txt` byte-for-byte.
- [ ] Installer file properties (Product Name, File Version, Description) match `0.1.0` and `SHADOW MC HOST`.
- [ ] Authenticode signature status verified with `signtool verify /pa /v <file>` (document honestly as **UNSIGNED** if no cert exists).
- [ ] Version parity confirmed across `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, Git tag, and GitHub Release title.
- [ ] Release notes match actual features, limitations, checksums, and signing status.
- [ ] Download links work cleanly from an unauthenticated browser window.
- [ ] Confirm release blockers (`S08-005` NTFS file replacement, Rust `cargo test`/`clippy` pass) are resolved or explicitly waived before promoting from draft/prerelease.
