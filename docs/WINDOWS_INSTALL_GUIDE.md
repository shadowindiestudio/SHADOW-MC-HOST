# SHADOW MC HOST — Windows Installation Guide

> **Release status notice:** Native Windows installer testing has **not yet been completed** on Windows 10/11 hardware. Current packaging is configured for **unsigned** builds.
>
> **Full guides:** [Installation Guide](INSTALLATION.md) · [First Launch Guide](FIRST_LAUNCH.md) · [Known Issues](KNOWN_ISSUES.md)

## 1. Supported Operating Systems

- Windows 10 (64-bit)
- Windows 11 (64-bit)

Not required on your PC: Rust, Cargo, Node.js, Bun, or command-line developer tools.

## 2. Downloading & Verifying the Installer

1. Download the NSIS installer executable and `SHA256SUMS.txt` from the official GitHub Release.
2. Verify the download digest in PowerShell before running it:
   ```powershell
   Get-FileHash -Path ".\<installer-filename>.exe" -Algorithm SHA256
   ```
3. Compare the output hash with the matching line in `SHA256SUMS.txt`.
   - **Important:** A matching SHA-256 checksum confirms the file matches the published release artifact. It does **not** prove the file is Authenticode-signed by a verified publisher.
4. **Windows SmartScreen notice (unsigned builds):** Until a real Authenticode code-signing certificate is configured, Windows may show *"Windows protected your PC"*. Only proceed if you downloaded the file from the official release and verified its SHA-256 digest.

## 3. Microsoft Edge WebView2 Prerequisite

- SHADOW MC HOST uses the Windows **WebView2 Runtime** to display its desktop window.
- Most up-to-date Windows 10/11 PCs already include WebView2.
- The NSIS installer is configured with `downloadBootstrapper` (`silent: false`). If WebView2 is missing, the installer notifies you and downloads Microsoft's official WebView2 Evergreen Bootstrapper (an internet connection is required in that case).
- The installer does **not** bundle an offline WebView2 copy.

## 4. Installation Behavior

- **Per-user install (`currentUser`):** Does **not** require administrator privileges.
- Installs application binaries under the current user's local application folder (`%LOCALAPPDATA%`) and creates Start Menu shortcuts under **SHADOW MC HOST**.
- The installer does **not** silently:
  - Install Java or change `PATH` / `JAVA_HOME`.
  - Modify Windows Firewall rules or router port forwarding.
  - Join Tailscale, ZeroTier, or any private network.
  - Start any Minecraft server.
  - Delete existing Minecraft server directories.

## 5. First Launch

1. Open **SHADOW MC HOST** from the Start Menu.
2. Complete first-launch local profile onboarding (stored locally on your PC — no cloud account or subscription required).
3. Use **Java Runtime** to detect Java (or run the guided installer after your explicit confirmation).
4. Use **Server Instances** to create a PaperMC instance, review compatibility, accept the Minecraft EULA explicitly, and launch your server.

## 6. Uninstalling & Preserving Server Data

- You can uninstall SHADOW MC HOST anytime via **Windows Settings → Apps → Installed apps**.
- Uninstalling removes the application binaries and Start Menu shortcuts.
- **Your Minecraft data is NOT automatically deleted on uninstall.** Your local profile, Application Settings, server instances, worlds, configs, logs, and backups live separately under:
  ```text
  %APPDATA%\com.shadowmchost.desktop\
  ```
- To remove your server data completely, make sure any worlds you want to keep are backed up externally, then manually delete that folder yourself.

## 7. Updating (Manual Only in V1)

Automatic in-app updates are **not implemented in V1**.
1. Visit the official GitHub Releases page and check whether a newer version tag exists.
2. Stop all running Minecraft servers cleanly and take a verified backup before upgrading.
3. Download the new installer, verify its SHA-256 digest against `SHA256SUMS.txt`, and run it.
4. Existing `%APPDATA%\com.shadowmchost.desktop\` files are kept separately from the app binaries. Data migration across future schema changes is not promised until tested for the specific release.
