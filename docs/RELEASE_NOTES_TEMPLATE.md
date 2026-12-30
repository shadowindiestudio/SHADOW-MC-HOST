# SHADOW MC HOST — vX.Y.Z Release Notes

> **DRAFT TEMPLATE — DO NOT PUBLISH AS-IS.** Replace all placeholder fields and paste the verified `SHA256SUMS.txt` contents before removing draft status.

- **Version:** `0.1.0` *(update to match tag)*
- **Release Date:** `YYYY-MM-DD`
- **Target Platform:** Windows 10 / Windows 11 (64-bit)
- **Server Software:** PaperMC (Minecraft Java Edition)
- **Signing Status:** **UNSIGNED** *(Windows SmartScreen warning expected until Authenticode signing is configured)*

## New Features
- *(Summarize user-visible features added in this release)*

## Improvements
- *(Summarize reliability, UX, or performance improvements)*

## Bug Fixes
- *(List confirmed fixes with issue/audit IDs where applicable)*

## Security Changes
- *(List security hardening, dependency updates, or path/IPC validation changes)*

## Known Issues & Limitations
- Automatic in-app updates are not implemented in V1 (check GitHub Releases manually).
- True portable data-beside-EXE mode is not implemented in V1; the standalone `.exe` still stores data in `%APPDATA%\com.shadowmchost.desktop\`.
- Microsoft Edge WebView2 Runtime is required (NSIS installer uses `downloadBootstrapper` if missing; standalone `.exe` requires WebView2 pre-installed).
- Builds are currently unsigned (no Authenticode certificate configured).
- *(List any open audit blockers such as `S08-005`)*

## Supported Windows Versions
- Windows 10 64-bit
- Windows 11 64-bit

## Download Artifacts
- `SHADOW MC HOST_<version>_x64-setup.exe` — Recommended per-user NSIS installer (`currentUser`, no admin rights required).
- `SHADOW-MC-HOST_<version>_x64_standalone-exe.zip` — No-installer standalone executable for advanced users (stores data in `%APPDATA%\com.shadowmchost.desktop\`).
- `SHA256SUMS.txt` — Final SHA-256 digests for all artifacts above.

## SHA-256 Checksums
```text
<paste exact contents of SHA256SUMS.txt generated from final release artifacts>
```

> **Verification note:** Verify downloads with `Get-FileHash -Path ".\<filename>" -Algorithm SHA256` in PowerShell. A matching SHA-256 digest confirms file integrity against this release page; it does **not** indicate Authenticode publisher signing.
