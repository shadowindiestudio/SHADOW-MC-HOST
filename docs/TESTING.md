# SHADOW MC HOST — Testing Guide

This guide documents all test layers and clearly distinguishes checks **actually executed** in the Linux/browser development sandbox from checks that **still require Windows and Rust**.

---

## 1. Frontend Automated Tests & Checks (Executed in Current Environment)

### TypeScript Type Check
```bash
npm run lint
```
Runs `tsc --noEmit` across the frontend and tests.

### Unit & Component SSR Tests
```bash
npx --no-install tsx --test src/lib/*.test.ts src/components/*.test.tsx
```
Covers typed validators, IPC bridge behavior, navigation, profile/settings logic, error redaction, PaperMC/Java compatibility logic, console ANSI parsing, backups, connectivity parsers, extensions, release config integrity, and `BrandMark` rendering/SVG authenticity regression tests.

**Latest verified status (Part 19.2):** See the Part 19.2 verification report for exact pass/fail counts from the run completed after documentation and manifest updates.

### Production Frontend Build
```bash
npm run build
```
Runs `vite build` and verifies bundling of `src/`, `index.html` favicon, and `public/brand/` SVGs into `dist/`.

### Browser Preview Visual Checks
When running `npm run dev` (port `3000`), headless Chromium (`playwright-cli`) can verify:
- Onboarding flow rendering and branding
- Expanded/collapsed sidebar (`BrandMark` full vs. symbol)
- Dashboard header and Settings **About SHADOW MC HOST** card
- Zero console errors or warnings

*Limitation:* Browser preview runs without Tauri IPC, so real Java detection, PaperMC downloads, server launches, and filesystem operations cannot be tested end-to-end in a browser alone.

---

## 2. Rust Backend Checks (**NOT YET EXECUTED** — Requires Rust Toolchain)

From `src-tauri/` on a machine with Rust (`edition 2021`), `rustfmt`, and `clippy`:
```powershell
cargo fmt --check
cargo check --all-targets
cargo clippy --all-targets --all-features -- -D warnings
cargo test --all-targets
```

Every Rust module includes unit tests (covering path validation, symlink/reparse checks, error sanitization, PaperMC URL allowlists, backup verification, player JSON validation, etc.), **but these have not yet been compiled or run in the Linux sandbox**.

---

## 3. Native Windows Validation (**NOT YET EXECUTED** — Requires Windows 10/11)

Before publishing any public V1 release, complete every item in [Windows Verification Checklist](WINDOWS_VERIFICATION_CHECKLIST.md), including:
- Per-user NSIS installation without admin rights & WebView2 bootstrapper behavior
- Standalone `.exe` launch (including from read-only folder) and honest `%APPDATA%` storage check
- Uninstall data preservation (`%APPDATA%\com.shadowmchost.desktop\` stays intact)
- Full end-to-end Tauri workflows (onboarding, Java detect/install, PaperMC download, EULA consent, start/stop/force-stop, clean exit with no orphaned `java.exe`, console, config, players, connectivity, backup/restore/recovery, read-only extensions)
- Visual verification of `.exe` / Explorer / Start Menu / Windows 11 dark-taskbar icon legibility
- SHA-256 verification and `signtool verify` (honestly labeled **UNSIGNED** while no certificate is configured)

---

## 4. Documentation & Asset Checks

Run after documentation or branding edits:
- Verify all relative Markdown links resolve to existing files.
- Confirm `public/brand/*.svg` files remain genuine vectors with valid `viewBox` and no embedded rasters or external URLs.
- Confirm `src-tauri/icons/icon.ico` retains all 7 contiguous 32-bit RGBA PNG entries (`16, 24, 32, 48, 64, 128, 256`).
