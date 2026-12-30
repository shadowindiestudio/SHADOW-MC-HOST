# SHADOW MC HOST — Standalone Executable ("Portable") Guide

> **Important honesty notice:** A **true portable data-beside-EXE mode** (storing settings, profiles, and Minecraft server worlds inside the folder next to the `.exe`) is **NOT implemented in V1** and remains **OPEN**.

## 1. What Is Provided Today

Alongside the standard NSIS installer, the Windows release workflow packages the compiled release executable directly inside a zip archive:
- `SHADOW-MC-HOST_<version>_x64_standalone-exe.zip`
  - Contains `shadow-mc-host.exe` (no installation wizard required).

This is a **standalone (no-installer) executable**, intended for advanced users who prefer not to run the NSIS installer.

## 2. Why Data Is NOT Stored Beside the Executable

In the current Rust backend (`src-tauri/src/commands/mod.rs`), every module resolves storage through Tauri's standard OS directory API:
```text
%APPDATA%\com.shadowmchost.desktop\
  ├── profile\      (local profile & onboarding state)
  ├── settings\     (app-settings.json)
  ├── instances\    (PaperMC server instances, worlds, configs, backups, logs)
  └── modules\      (inert extension manifest metadata folder)
```

Keeping data in `%APPDATA%\com.shadowmchost.desktop\` prevents:
- Failing when launched from read-only directories (e.g., locked folders or archives).
- Accidentally writing multi-gigabyte Minecraft worlds onto removable USB drives.
- Losing server worlds when deleting or replacing the executable file.

## 3. Known Limitations of Standalone Mode

- **Requires WebView2 Runtime:** Unlike the NSIS installer (which runs Microsoft's WebView2 bootstrapper if missing), the standalone `.exe` will fail to open if Windows Edge WebView2 Runtime is not already installed.
- **Not self-contained on USB drives:** Running from a USB stick still reads and writes data in the host PC's `%APPDATA%\com.shadowmchost.desktop\`, not on the USB stick.
- **No Start Menu shortcuts or Add/Remove Programs entry:** Delete the unzipped executable folder manually to remove the app binary.
- **Deleting the `.exe` does NOT delete server data:** `%APPDATA%\com.shadowmchost.desktop\` stays intact.
- **Unsigned build caveat:** Same Windows SmartScreen warning applies until Authenticode signing is configured.
- **Not yet tested on native Windows hardware** (build and runtime verification remain pending).

## 4. Installer vs. Standalone Executable

| Capability | NSIS Installer (`currentUser`) | Standalone EXE (`.zip`) |
|---|---|---|
| Requires administrator rights | No | No |
| Installs WebView2 if missing | Yes (`downloadBootstrapper`) | No (prerequisite must exist) |
| Start Menu shortcuts | Yes (`SHADOW MC HOST`) | No |
| Uninstall via Windows Settings | Yes | Manual file deletion |
| Data location | `%APPDATA%\com.shadowmchost.desktop\` | `%APPDATA%\com.shadowmchost.desktop\` |
| Deletes server data on removal | No | No |
| True data-beside-EXE portable mode | Not applicable | **OPEN — not implemented in V1** |
