# SHADOW MC HOST — Known Issues & Open Limitations

Every item below was **verified directly against the current repository** during Part 19.2. Resolved issues are not carried forward as open; unresolved issues are never silently marked fixed.

---

## 1. Open Technical & Release Issues

| ID | Severity | Status | Evidence / Location | Plain-Language Summary & Impact |
| --- | --- | --- | --- | --- |
| **`S08-005`** | HIGH | **OPEN** | `src-tauri/src/server_lifecycle.rs:435-486` (`replace_regular_file_safely`), `src-tauri/src/backups.rs` (`s08_005_note`), `src-tauri/src/profile_storage.rs:322-347` | On Windows NTFS, single-file replacement falls back to a two-step rename (`dest -> rollback`, `tmp -> dest`). Sudden power loss between steps could temporarily leave the target missing while preserving the original as `.rollback.*.bak` (`RECOVERY_REQUIRED`). Directory restore uses a separate journaled staging/rollback workflow. |
| **`P18-007`** | MEDIUM | **OPEN** | `src-tauri/src/` (`O_NOFOLLOW` / `FILE_FLAG_OPEN_REPARSE_POINT` absent) | Symlink/reparse-point safety currently relies on `fs::symlink_metadata` + `is_symlink_or_reparse_point` + `validate_directory_chain_no_symlinks` pre-checks (and post-open re-checks in several modules) rather than kernel-level atomic no-follow file opens. Reduces risk substantially, but does not eliminate theoretical TOCTOU races if a local attacker already controls AppData files. |
| **`S171-004`** | MEDIUM | **OPEN** | `.github/workflows/windows-release.yml` | GitHub Actions steps currently use floating major-version/channel tags (`@v4`, `@v2`, `@stable`) instead of pinned 40-character commit SHAs. Pin once connected to GitHub with API access. |
| **`S171-008`** | MEDIUM | **OPEN** | Repository root (no `LICENSE` file found) | No open-source or proprietary `LICENSE` file exists yet. Owner must select and add the intended license before public distribution. |
| **`WINDOWS-VERIFY`** | HIGH | **OPEN (Unverified)** | [Windows Verification Checklist](WINDOWS_VERIFICATION_CHECKLIST.md) | No native Windows 10/11 test run has been performed yet. Installer, WebView2 bootstrapper, standalone `.exe`, `.exe`/Explorer/taskbar icons, uninstall data preservation, and NTFS behavior remain unverified. |
| **`RUST-VERIFY`** | HIGH | **OPEN (Unverified)** | `src-tauri/` (`cargo`/`rustc` unavailable) | `cargo fmt --check`, `cargo check`, `cargo clippy`, and `cargo test` could not be executed in the Linux AI Studio sandbox. `src-tauri/Cargo.lock` also needs to be generated and committed on the first Windows/Rust build. |
| **`BRAND-BADGE`** | LOW | **OPEN (Decision Needed)** | `brand-assets/variants/proposed-dark-taskbar-symbol-badge-1024.png` | Approved dark slate S symbol has `1.81:1` contrast against Windows 11 dark taskbars (`#1C1C1C`). A non-destructive badge variant (`#E6E8EB` tile, `7.65:1` contrast) is prepared but **not** applied to `src-tauri/icons/` pending owner approval. |

---

## 2. Documented V1 Product Limitations (By Design)

These are honest scope boundaries, not crashes:

- **Unsigned Windows builds:** `bundle.windows.certificateThumbprint` is `null` — SmartScreen warnings are expected until Authenticode signing is configured.
- **No automatic in-app updates:** Check GitHub Releases manually for newer versions.
- **No true data-beside-EXE portable mode:** The standalone `.exe` inside `.zip` still stores all data in `%APPDATA%\com.shadowmchost.desktop\`.
- **In-app UTC scheduled backups only:** Scheduled backups run **only while SHADOW MC HOST stays open** and use UTC clock time; no Windows service or startup entry is installed.
- **No automatic free disk-space pre-check for backups:** `disk_space_check_supported: false` in `src-tauri/src/backups.rs`.
- **No active RCON client:** Live control uses stdin/stdout; offline player edits use verified JSON files.
- **No automatic firewall/router/VPN setup:** Connectivity Assistant is read-only. Tailscale and ZeroTier are never bundled, installed, or joined automatically.
- **Read-only Extensions scaffolding:** `Add-ons & Extensions` validates `module.json` metadata only (zero installation, marketplace, or code execution).
- **PaperMC only:** Modded server types (Forge, Fabric, NeoForge) are outside V1.
- **No telemetry, cloud accounts, or hosted billing:** Local-first desktop application only.

---

## 3. Recently Verified / Resolved Notes (For Context)

- **Placeholder cube branding & missing SVG `viewBox` (Part 19.1):** **RESOLVED.** Replaced `BrandMark.tsx` with genuine vector SVGs in `public/brand/` (with proper `viewBox`), replaced `src-tauri/icons/` with 7-resolution `icon.ico`, and fixed shortened `"SHADOW"` copy in `BackupsView.tsx`.
- **Stale brand docs (Part 19.2):** Updated `docs/RELEASE_BUILD_GUIDE.md`, `BRAND_ASSET_REQUIREMENTS.md`, and `docs/brand-asset-manifest.json` so repository docs no longer contradict Part 19.1.
- **Misleading source filename (`standalone_with_background.png`):** Documented in `BRAND_ASSET_MANIFEST.md` (file is actually `79.9%` transparent with faint `alpha=2` residue; preserved untouched and unused).
