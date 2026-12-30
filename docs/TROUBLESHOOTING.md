# SHADOW MC HOST — Troubleshooting Guide

Every entry below uses **Symptom → Possible Cause → Safe Resolution** and references only real error categories from `src-tauri/src/error.rs` (such as `NETWORK_ERROR`, `FILE_ACCESS_ERROR`, `INTEGRITY_ERROR`, `PERMISSION_DENIED`, `STATE_CONFLICT`, `RECOVERY_REQUIRED`, `OPERATION_CANCELLED`, `INVALID_INPUT`, `VERSION_NOT_FOUND`, `UNSUPPORTED_ENVIRONMENT`, `OUTCOME_UNKNOWN`).

---

## 1. Application Startup

- **Symptom:** App window does not open on Windows.
  - **Possible Cause:** Microsoft Edge WebView2 Runtime is missing (especially with the standalone `.exe`).
  - **Safe Resolution:** Run the official NSIS installer (which downloads the WebView2 bootstrapper if online) or install WebView2 Evergreen Runtime from Microsoft.
- **Symptom:** Windows SmartScreen warns *"Windows protected your PC"*.
  - **Possible Cause:** Current V1 builds are unsigned (no Authenticode certificate configured).
  - **Safe Resolution:** Confirm you downloaded from the official release page and verify `SHA256SUMS.txt` with `Get-FileHash -Algorithm SHA256` before proceeding.
- **Symptom:** Corrupted local profile error on launch.
  - **Possible Cause:** Unexpected crash or manual edit damaged `local-profile.json`.
  - **Safe Resolution:** Use the built-in profile recovery/reset prompt (the corrupted file is preserved safely before creating a fresh local profile).

## 2. Java Detection & Installation

- **Symptom:** No Java installations detected.
  - **Possible Cause:** Java is not installed, or lives outside `JAVA_HOME`, `PATH`, and standard Windows folders.
  - **Safe Resolution:** Use the optional guided Eclipse Temurin JRE install inside **Java Runtime**, or install Temurin manually and re-scan.
- **Symptom:** Java shows `Executable Invalid` or `Incompatible`.
  - **Possible Cause:** Broken Java binary or wrong major version for the selected PaperMC release.
  - **Safe Resolution:** Match the PaperMC version with the compatibility table in [Java & PaperMC Guide](JAVA_AND_PAPERMC.md).
- **Symptom:** Guided Java installation fails with `NETWORK_ERROR` or `INTEGRITY_ERROR`.
  - **Possible Cause:** Offline PC, blocked GitHub/Adoptium download endpoint, or interrupted archive.
  - **Safe Resolution:** Check internet access, retry the download, and never bypass checksum checks.

## 3. PaperMC Download

- **Symptom:** PaperMC versions fail to load (`NETWORK_ERROR` / `API_RESPONSE_ERROR`).
  - **Possible Cause:** Internet disconnected, firewall blocking HTTPS, or temporary PaperMC API outage.
  - **Safe Resolution:** Verify internet access and retry later.
- **Symptom:** Server JAR download rejected (`INTEGRITY_ERROR` / `VERSION_NOT_FOUND`).
  - **Possible Cause:** Download interrupted, mismatched SHA-256 checksum, or file exceeded `250 MiB` cap.
  - **Safe Resolution:** Retry downloading a valid build from PaperMC inside **Server Instances**.

## 4. Server Startup & Crashes

- **Symptom:** Server refuses to start before launching Java.
  - **Possible Cause:** Minecraft EULA has not been explicitly accepted, or PaperMC JAR is missing/still downloading.
  - **Safe Resolution:** Wait for download completion and explicitly check the EULA consent box.
- **Symptom:** Server starts and immediately exits.
  - **Possible Cause:** Wrong Java version, insufficient RAM (`OutOfMemoryError`), or invalid custom JVM argument.
  - **Safe Resolution:** Read the error in **Server Console** or historical logs, verify Java compatibility, switch JVM preset to **Conservative (Default)**, and check `-Xmx` memory limits.
- **Symptom:** `Address already in use` / bind error.
  - **Possible Cause:** Another Minecraft server or app is already listening on the same `server-port` (default `25565`).
  - **Safe Resolution:** Stop the conflicting process or pick another `server-port` in **Server Configuration**.

## 5. Port & Connectivity Issues

- **Symptom:** Friends on the same Wi-Fi cannot connect.
  - **Possible Cause:** Windows Firewall blocking `java.exe`/port, or `server-ip` set to `127.0.0.1`.
  - **Safe Resolution:** Confirm the server is running and listening in **Connectivity Assistant**, check `server-ip` is blank (all interfaces), and inspect your Windows Firewall Private-network rule manually.
- **Symptom:** Tailscale/ZeroTier shows unavailable.
  - **Possible Cause:** Tool is not installed, not running, or not logged in.
  - **Safe Resolution:** Open Tailscale/ZeroTier directly and verify it is connected. SHADOW MC HOST only reads status.

## 6. Console & Configuration Problems

- **Symptom:** Command rejected in **Server Console**.
  - **Possible Cause:** Server is not running, or command exceeds the `512`-character limit.
  - **Safe Resolution:** Start the server first and shorten/verify the command text.
- **Symptom:** Configuration save warning or conflict (`STATE_CONFLICT` / `INVALID_INPUT`).
  - **Possible Cause:** Invalid port/numeric range or concurrent modification on disk.
  - **Safe Resolution:** Fix the highlighted field value or reload the instance configuration before saving again.
- **Symptom:** `server.properties` change broke server startup.
  - **Possible Cause:** Incompatible gameplay or networking value.
  - **Safe Resolution:** Restore a previous snapshot from **Server Configuration → Backups**.

## 7. Backup & Restore Failures

- **Symptom:** Backup/restore blocked with `STATE_CONFLICT`.
  - **Possible Cause:** Another backup or restore task is currently running for that instance.
  - **Safe Resolution:** Wait until the active operation completes.
- **Symptom:** Verification reports `INTEGRITY_ERROR`.
  - **Possible Cause:** A backup file on disk is missing, edited, or corrupted.
  - **Safe Resolution:** Do **not** restore that backup; select another verified backup.
- **Symptom:** `RECOVERY_REQUIRED` appears after an interrupted save or restore.
  - **Possible Cause:** App crashed or PC lost power during a file swap or journaled restore (`S08-005`).
  - **Safe Resolution:** Stop the server, keep any `.rollback.*.bak` files intact, review the Recovery Status message in **Backups & Restoration**, and verify files before deleting anything.

## 8. Permission & Filesystem Issues

- **Symptom:** `PERMISSION_DENIED` or `FILE_ACCESS_ERROR`.
  - **Possible Cause:** Folder locked by antivirus/another process, read-only permissions, or refused symlink/reparse point.
  - **Safe Resolution:** Close running processes using the instance folder, check standard user ownership of `%APPDATA%\com.shadowmchost.desktop\`, and never place untrusted symlinks inside managed server folders.

## 9. When an Outcome Is Unknown (`OUTCOME_UNKNOWN`)

If a backend operation times out or loses confirmation mid-flight, SHADOW MC HOST reports `OUTCOME_UNKNOWN` rather than pretending it succeeded or failed. Always inspect the live status/files (console, player list, or backup overview) before retrying.
