# SHADOW MC HOST — Release Process Guide

> **Related:** [Release Guide](RELEASE_GUIDE.md) · [Release Build Guide](RELEASE_BUILD_GUIDE.md) · [Known Issues](KNOWN_ISSUES.md)

## 1. Current Repository Status

- **Git metadata:** This workspace currently has **no `.git` directory** and **no GitHub remote URL**. Do not claim commits, tags, CI runs, or GitHub Releases have been published until the project is connected to a real GitHub repository.
- **Workflow file:** `.github/workflows/windows-release.yml` is authored and ready to activate once pushed to GitHub. It has **not yet been executed**.
- **Code signing:** No Authenticode certificate is configured (`bundle.windows.certificateThumbprint: null`). All releases are **unsigned** until a valid certificate is acquired and wired securely via GitHub Secrets.

## 2. Versioning Rules

Keep the exact same Semantic Version (`MAJOR.MINOR.PATCH`) in all three manifests before tagging:
1. `package.json` (`version`)
2. `src-tauri/tauri.conf.json` (`version`)
3. `src-tauri/Cargo.toml` (`[package] version`)

The GitHub Actions `validate` job fails immediately if any of the three manifests or the `vX.Y.Z` Git tag disagree.

## 3. Release Preparation Checklist

1. Resolve or explicitly document all open release blockers (currently **`S08-005`** in `src-tauri/src/server_lifecycle.rs:435`, **`S171-004`** GitHub Actions commit-SHA pinning once hosted on GitHub, and Windows/Rust verification of **`S161-002`**/`S171-006` in `src-tauri/src/profile_storage.rs`).
2. Confirm `src-tauri/Cargo.lock` has been generated and committed on a Windows/Rust build machine for reproducible builds.
3. Update `docs/RELEASE_NOTES_TEMPLATE.md` copy for the release (version, date, verified changes, known issues, signing status).
4. Run all frontend checks (`npm run lint`, `npx --no-install tsx --test src/lib/*.test.ts src/components/*.test.tsx`, `npm run build`).
5. Run all Rust checks on Windows (`cargo fmt --check`, `cargo check`, `cargo clippy --all-targets --all-features -- -D warnings`, `cargo test`).
6. Ensure no secrets, `.env` files, `.pfx`/`.key`/`.pem` files, personal worlds, backups, or settings files are tracked.

## 4. Triggering the Windows Release Workflow

- **Pull request to `main`:** Runs validation only (`validate` job). Produces no release assets.
- **Manual run (`workflow_dispatch`):** Runs validation + Windows packaging + SHA-256 generation and uploads CI artifacts for inspection (does **not** create a GitHub Release).
- **Version tag push (`vX.Y.Z`):** Runs validation + Windows packaging + SHA-256 generation + verifies `sha256sum -c SHA256SUMS.txt` + creates a **DRAFT** prerelease on GitHub (`draft: true`, `prerelease: true`). It never publishes publicly automatically.

## 5. Artifact Verification & Integrity

- The workflow enforces a strict release allowlist and inspects entries inside the standalone `.zip` archive before hashing.
- `SHA256SUMS.txt` is generated from the **final** artifacts in `release-artifacts/dist/` using `Get-FileHash -Algorithm SHA256` with Unix LF line endings, and re-verified with `sha256sum -c SHA256SUMS.txt` before creating the draft release.
- Include the full contents of `SHA256SUMS.txt` in the GitHub Release notes.
- Distinguish clearly in release notes:
  - **SHA-256 checksum:** Proves the downloaded file matches the published digest.
  - **Authenticode signature:** Proves publisher identity via a trusted certificate (currently **not signed**).

## 6. Code Signing Path (Future Requirement)

When a valid Windows Authenticode certificate is obtained:
1. Store the PFX/certificate credentials strictly in encrypted GitHub Actions secrets — never in source files or logs.
2. Add an explicitly gated signing step after building the NSIS installer and standalone executable (and before generating `SHA256SUMS.txt`).
3. Verify signatures with `signtool verify /pa /v <file>` before creating `SHA256SUMS.txt`.

## 7. Publishing, Rollback & Withdrawal

- **Publish:** Manually inspect build logs, verify the installer on a clean Windows 10/11 VM/PC using `docs/WINDOWS_VERIFICATION_CHECKLIST.md`, paste the verified `SHA256SUMS.txt`, remove the draft flag only after verification passes.
- **Withdrawal / Rollback:** If a critical defect or corrupted artifact is discovered:
  1. Mark the GitHub Release as **Pre-release** or **Draft** / delete bad assets immediately.
  2. Post a clear warning at the top of the release description explaining the issue and instructing users not to run the withdrawn build.
  3. Never silently replace an asset under the same version tag — publish a new patch version (`vX.Y.Z+1`) with updated checksums.
