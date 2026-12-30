# SHADOW MC HOST — Release Build Guide (Windows x64)

> **Verification notice:** This guide documents the actual repository configuration (`@tauri-apps/cli 2.13.1`, Rust edition `2021`, `bun.lock`). A full native Windows Tauri build has **not yet been executed** in the Linux build sandbox because `cargo`, `rustc`, Windows, and WebView2 are unavailable there.

## 1. Required Development Tools (Windows 10/11 64-bit)

- **Windows 10 or Windows 11 (64-bit)** with Microsoft Edge WebView2 Runtime (Evergreen).
- **Microsoft C++ Build Tools** (Desktop development with C++ workload, MSVC + Windows SDK) — required by Rust on Windows (`x86_64-pc-windows-msvc`).
- **Rust stable toolchain** (`rustup`), including `rustfmt` and `clippy`. Edition: `2021` (declared in `src-tauri/Cargo.toml`).
- **Node.js 22 LTS** (required for `npm run lint`, `npm run build`, and `npx tsx --test`).
- **Bun 1.4.x** (matches the committed repository lockfile `bun.lock`; there is no `package-lock.json`).
- **Git** (for cloning and tagging releases once hosted on GitHub).

## 2. Repository Setup

1. Clone your repository and switch to the intended release branch or tag.
2. Install frontend dependencies using the actual lockfile:
   ```powershell
   bun install --frozen-lockfile
   ```
3. Verify `Cargo.lock` note: `src-tauri/Cargo.lock` is **not yet present** in this baseline. On the first successful Windows build, Cargo will generate `src-tauri/Cargo.lock`. Review and commit `src-tauri/Cargo.lock` for reproducible future builds.

## 3. Validation Commands (Must All Pass Before Packaging)

Frontend checks (from repository root):
```powershell
npm run lint
npx --no-install tsx --test src/lib/*.test.ts src/components/*.test.tsx
npm run build
```

Rust checks (from `src-tauri/`):
```powershell
cargo fmt --check
cargo check --all-targets
cargo clippy --all-targets --all-features -- -D warnings
cargo test --all-targets
```

## 4. Windows Packaging Command

From the repository root:
```powershell
npx --no-install tauri build --bundles nsis --ci
```

What this reads:
- `src-tauri/tauri.conf.json` (`productName: "SHADOW MC HOST"`, `version: "0.1.0"`, `identifier: "com.shadowmchost.desktop"`, `targets: ["nsis"]`, `installMode: "currentUser"`, `webviewInstallMode: { "type": "downloadBootstrapper", "silent": false }`).
- `build.beforeBuildCommand`: runs `npm run build` and packages `../dist`.
- Icons from `src-tauri/icons/`.

> **Icon note:** `src-tauri/icons/` contains the official SHADOW MC HOST icons generated in Part 19 Phase 1 and re-verified in Part 19.1 (`32x32.png`, `128x128.png`, `128x128@2x.png`, and a 7-resolution `icon.ico`: `16, 24, 32, 48, 64, 128, 256`). Native Windows taskbar/Explorer visual verification remains pending, and a proposed dark-taskbar badge variant sits inactive in `brand-assets/variants/`. See `BRAND_ASSET_MANIFEST.md` and `docs/BRAND_GUIDE.md`.

## 5. Build Output Locations

- **NSIS Windows Installer:** `src-tauri/target/release/bundle/nsis/` (`SHADOW MC HOST_<version>_x64-setup.exe` or equivalent Tauri-generated NSIS filename).
- **Standalone Release Executable (no installer):** `src-tauri/target/release/shadow-mc-host.exe`.
  - Note: this is **not** a self-contained portable data-beside-EXE build. See `docs/PORTABLE_BUILD_GUIDE.md`.

## 6. Generating SHA-256 Checksums

Run on the **final** artifacts only (never intermediate files). The CI workflow writes `SHA256SUMS.txt` with Unix LF line endings so it validates on both Windows and Linux (`sha256sum -c`):
```powershell
Get-FileHash -Path ".\release-artifacts\dist\*" -Algorithm SHA256 |
  Format-Table Hash, Path -AutoSize
```

## 7. Common Build Failures

- **Missing MSVC linker (`link.exe not found`):** Install Visual Studio Build Tools with *Desktop development with C++*.
- **Version mismatch errors:** Ensure `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml` all share the exact same version string.
- **Tauri CLI / frontend build mismatch:** Always run `bun install --frozen-lockfile` before `tauri build`.
- **SmartScreen warning on output:** Expected while `certificateThumbprint` is `null` (no Authenticode certificate configured).
- **Open blocker (`S08-005`):** Even if compilation passes, review `replace_regular_file_safely` in `src-tauri/src/server_lifecycle.rs:435` on native Windows NTFS before shipping a final public V1 release.
