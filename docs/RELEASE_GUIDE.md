# SHADOW MC HOST — Release Guide

This document is the main entry point for versioning, building, verifying, and publishing Windows releases of **SHADOW MC HOST**. Detailed specialized references are linked below to avoid duplication.

> **Current status notice:**
> - **Code signing:** **UNSIGNED** (`bundle.windows.certificateThumbprint: null`). SmartScreen warnings are expected until an Authenticode certificate is configured.
> - **CI execution:** `.github/workflows/windows-release.yml` is authored in the repository, **not yet executed** (no `.git` remote or Windows runner in the authoring sandbox).
> - **Native Windows verification:** Pending on Windows 10/11 hardware.

---

## 1. Release Documentation Map

| Guide | Purpose |
| --- | --- |
| [Release Build Guide](RELEASE_BUILD_GUIDE.md) | Required Windows/Rust tools, exact build commands, output locations, checksums |
| [Release Process Guide](RELEASE_PROCESS_GUIDE.md) | Manifest parity, workflow triggers, draft release safety, withdrawal/rollback rules |
| [Portable / Standalone Build Guide](PORTABLE_BUILD_GUIDE.md) | Details and limitations of the standalone no-installer `.exe` `.zip` |
| [Windows Verification Checklist](WINDOWS_VERIFICATION_CHECKLIST.md) | Mandatory pre-publish manual checks on real Windows 10/11 |
| [Release Notes Template](RELEASE_NOTES_TEMPLATE.md) | Draft GitHub Release body referenced directly by CI |
| [Known Issues](KNOWN_ISSUES.md) | Verified open blockers & limitations to review before tagging |

---

## 2. Versioning & Parity

Keep the exact same Semantic Version (`MAJOR.MINOR.PATCH`, currently `0.1.0`) across all three manifests:
1. `package.json` (`version`)
2. `src-tauri/tauri.conf.json` (`version`)
3. `src-tauri/Cargo.toml` (`[package] version`)

The `validate` job in `.github/workflows/windows-release.yml` fails if any manifest or `vX.Y.Z` tag disagrees.

---

## 3. Release Artifacts & Packaging

Configured in `src-tauri/tauri.conf.json` and `.github/workflows/windows-release.yml`:

1. **`SHADOW MC HOST_<version>_x64-setup.exe`** — Per-user NSIS installer (`currentUser`, LZMA compression, `downloadBootstrapper` WebView2 mode).
2. **`SHADOW-MC-HOST_<version>_x64_standalone-exe.zip`** — Strict allowlist archive containing only:
   - `shadow-mc-host.exe`
   - `WINDOWS_INSTALL_GUIDE.md`
   - `PORTABLE_BUILD_GUIDE.md`
   *(Not a true data-beside-EXE portable mode — data stays in `%APPDATA%\com.shadowmchost.desktop\`.)*
3. **`SHA256SUMS.txt`** — Lowercase SHA-256 digests with Unix LF line endings, generated from the final artifacts and re-verified via `sha256sum -c SHA256SUMS.txt` before creating the draft release.

---

## 4. Unsigned Build Limitations

- Windows Defender SmartScreen displays *"Windows protected your PC"* until an Authenticode certificate is provisioned.
- **SHA-256 checksums** verify download integrity against the release page, **not** publisher identity.
- Never publish release notes claiming a build is signed unless verified with `signtool verify /pa /v <file>`.

---

## 5. Pre-Publish Verification & Draft Releases

Pushing a `vX.Y.Z` tag creates a **DRAFT prerelease** (`draft: true`, `prerelease: true`) — it never auto-publishes. Before removing draft status:
1. Confirm `cargo fmt`, `cargo check`, `cargo clippy -- -D warnings`, and `cargo test` passed on Windows.
2. Complete [Windows Verification Checklist](WINDOWS_VERIFICATION_CHECKLIST.md) on clean Windows 10/11.
3. Paste final `SHA256SUMS.txt` contents into the release notes.
4. Resolve or explicitly waive open blockers listed in [Known Issues](KNOWN_ISSUES.md) (especially `S08-005`, `S171-004`, and `S171-008`).

---

## 6. Rollback & Withdrawal

If a critical bug or corrupted artifact is found after publishing:
1. Revert the release to **Draft** / **Pre-release** or remove affected binaries immediately.
2. Add a prominent warning at the top of the release description.
3. Never silently replace files under an existing version tag — cut a new patch tag (`vX.Y.Z+1`) with fresh SHA-256 checksums.
