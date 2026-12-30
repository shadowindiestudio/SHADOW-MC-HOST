# SHADOW MC HOST — Installation Guide

> **Verification & signing status:**
> - **Signing:** Builds are currently **UNSIGNED** (`bundle.windows.certificateThumbprint: null`). Windows SmartScreen warnings are expected until an Authenticode certificate is configured.
> - **Native Windows testing:** End-to-end installer testing on physical Windows 10/11 hardware has **not yet been completed**. See [Windows Verification Checklist](WINDOWS_VERIFICATION_CHECKLIST.md).

This guide explains how to install SHADOW MC HOST safely on Windows. For the concise installer-bundled reference shipped alongside the standalone `.zip` package, see [WINDOWS_INSTALL_GUIDE.md](WINDOWS_INSTALL_GUIDE.md).

---

## 1. Windows System Requirements

- **Operating system:** Windows 10 (64-bit) or Windows 11 (64-bit)
- **Web runtime:** Microsoft Edge **WebView2 Runtime** (Evergreen)
- **Storage & memory:** Sufficient disk space and RAM for your PaperMC Minecraft server worlds and backups (the desktop app itself is lightweight; Minecraft server memory depends on your chosen settings, defaulting to `1024–2048 MiB` for new instances)
- **Internet connection:** Needed only when downloading installers, WebView2 (if missing), optional Java runtimes, or PaperMC versions/builds
- **Not required:** Rust, Cargo, Node.js, Bun, or command-line developer tools

---

## 2. Downloading Official Releases

1. Download release artifacts **only** from the official GitHub Releases page once published:
   - `SHADOW MC HOST_<version>_x64-setup.exe` — Recommended per-user NSIS installer
   - `SHADOW-MC-HOST_<version>_x64_standalone-exe.zip` — Optional no-installer executable for advanced users (see [Portable / Standalone Build Guide](PORTABLE_BUILD_GUIDE.md))
   - `SHA256SUMS.txt` — Final SHA-256 integrity digests
2. Verify the downloaded file's SHA-256 checksum in PowerShell **before** running it:
   ```powershell
   Get-FileHash -Path ".\<downloaded-filename>" -Algorithm SHA256
   ```
3. Compare the resulting hash character-for-character with the matching entry in `SHA256SUMS.txt`.

> **Checksum vs. signature:** A matching SHA-256 checksum proves the file matches the published artifact. It does **not** mean the installer is digitally signed with Authenticode.

---

## 3. Running the NSIS Installer

1. Double-click `SHADOW MC HOST_<version>_x64-setup.exe`.
2. If Windows displays **Windows protected your PC** (SmartScreen), this is expected for currently unsigned builds. Only click **More info → Run anyway** if you downloaded from the official release page and verified its SHA-256 hash.
3. Because the installer uses **per-user mode (`currentUser`)**:
   - No administrator privileges are required.
   - Binaries are installed under `%LOCALAPPDATA%`.
   - Start Menu shortcuts are added under **SHADOW MC HOST**.
4. The installer will **not** silently install Java, edit `PATH`/`JAVA_HOME`, modify Windows Firewall rules, alter router settings, join Tailscale/ZeroTier, start Minecraft servers, or delete existing server folders.

---

## 4. WebView2 Runtime Requirements

SHADOW MC HOST renders its desktop interface with **Microsoft Edge WebView2**.

- Most updated Windows 10 and Windows 11 computers already have WebView2 installed.
- The NSIS installer uses `downloadBootstrapper` (`silent: false`). If WebView2 is missing, it informs you and downloads Microsoft's official WebView2 Evergreen Bootstrapper (requires an active internet connection).
- The installer does **not** bundle an offline copy of WebView2.
- The standalone `.exe` inside the `.zip` archive does **not** install WebView2 — it requires WebView2 to already be installed on the PC.

---

## 5. Safe Installation Practices

- Always verify `SHA256SUMS.txt` before executing any downloaded installer or `.exe`.
- Never run unsigned binaries forwarded by third parties or unofficial mirror sites.
- Stop running Minecraft servers and create a verified backup before upgrading.
- Keep separate off-PC backups of important worlds.

---

## 6. Installation Troubleshooting

| Symptom | Likely Cause | Safe Resolution |
| --- | --- | --- |
| SmartScreen blocks the installer | Current builds are unsigned | Confirm official source + verify SHA-256 before proceeding |
| WebView2 download fails during setup | No internet access or blocked Microsoft download endpoint | Connect to the internet and re-run the installer, or install Microsoft Edge WebView2 Evergreen Runtime directly from Microsoft |
| Installer refuses to write files | Insufficient user permissions or security software quarantine | Confirm you are running under a standard writable Windows account and check antivirus logs |
| Standalone `.exe` fails to open | WebView2 Runtime missing on the PC | Install WebView2 Runtime or use the NSIS installer instead |

---

## 7. First Launch & Uninstalling

- After installation, open **SHADOW MC HOST** from the Start Menu and follow [First Launch Guide](FIRST_LAUNCH.md).
- To uninstall, open **Windows Settings → Apps → Installed apps** and remove **SHADOW MC HOST**. Your local data under `%APPDATA%\com.shadowmchost.desktop\` is intentionally **preserved** so uninstalling never deletes Minecraft worlds. Delete that folder manually only after backing up anything you want to keep.
- **Updates:** Automatic in-app updating is **not** implemented in V1; check GitHub Releases manually.
