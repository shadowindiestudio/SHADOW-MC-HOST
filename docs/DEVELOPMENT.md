# SHADOW MC HOST — Development Guide

This guide uses exact scripts and tool versions copied from the repository (`package.json`, `bun.lock`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`).

---

## 1. Required Tools

### Frontend / Browser Preview (All OSes)
- **Node.js 22 LTS**
- **Bun 1.4.x** (matches committed `bun.lock`; there is no `package-lock.json`)
- **Git**

### Full Desktop / Tauri Build (Windows 10/11 64-bit)
- **Windows 10 or Windows 11 (64-bit)** with Microsoft Edge WebView2 Runtime
- **Microsoft C++ Build Tools** (*Desktop development with C++* workload, MSVC + Windows SDK)
- **Rust stable toolchain** (`rustup`) with `rustfmt` and `clippy` (Rust edition `2021`)

---

## 2. Repository Setup

1. Clone the repository.
2. Install frontend dependencies from the committed lockfile:
   ```bash
   bun install --frozen-lockfile
   ```
3. **Note on `Cargo.lock`:** `src-tauri/Cargo.lock` is not yet committed in the current baseline. On your first Windows/Rust build, Cargo will generate it — review and commit it for reproducible builds.

---

## 3. Actual Scripts in `package.json`

| Script | Exact Command | Purpose |
| --- | --- | --- |
| `dev` | `vite --port=3000 --host=0.0.0.0` | Start Vite frontend dev server on port `3000` (browser preview mode) |
| `build` | `vite build` | Build production frontend into `dist/` |
| `preview` | `vite preview` | Preview built `dist/` locally |
| `clean` | `rm -rf dist server.js` | Remove build outputs |
| `lint` | `tsc --noEmit` | TypeScript type checking |
| `tauri` | `tauri` | Invoke `@tauri-apps/cli` (`^2.13.1`) |

Key dependencies: `react ^19.0.1`, `react-dom ^19.0.1`, `@tauri-apps/api ^2.13.0`, `lucide-react ^0.546.0`, `tailwindcss ^4.3.3`, `vite ^8.3.0`, `typescript ^7.0.2`, `tsx ^4.21.0`.

---

## 4. Common Development Commands

### Frontend Checks (Repository Root)
```bash
npm run lint
npx --no-install tsx --test src/lib/*.test.ts src/components/*.test.tsx
npm run build
```

### Tauri Desktop Development (Windows with Rust Installed)
```powershell
npm run tauri dev
```
Reads `src-tauri/tauri.conf.json` (`beforeDevCommand: "npm run dev"`, `devUrl: "http://localhost:3000"`).

### Rust Checks (From `src-tauri/`)
```powershell
cargo fmt --check
cargo check --all-targets
cargo clippy --all-targets --all-features -- -D warnings
cargo test --all-targets
```

### Windows Production Build (Repository Root)
```powershell
npx --no-install tauri build --bundles nsis --ci
```
See [Release Guide](RELEASE_GUIDE.md) and [Release Build Guide](RELEASE_BUILD_GUIDE.md) for full packaging details.

---

## 5. Key Project Paths

- `src/` — React 19 + TypeScript frontend
- `public/brand/` — Official `viewBox`-equipped SVG logos copied into `dist/brand/`
- `src-tauri/src/` — Rust backend modules & Tauri IPC commands
- `src-tauri/icons/` — Tauri desktop PNG icons & 7-resolution `icon.ico`
- `src-tauri/capabilities/default.json` — Minimal Tauri v2 window capability
- `brand-assets/approved-source/` — Archived unchanged transparent master PNGs
- `brand-assets/variants/` — Proposed dark-taskbar icon variant (inactive pending owner approval)
- `.github/workflows/windows-release.yml` — Authored CI validation, packaging & draft release workflow (not yet executed)

---

## 6. Environment Limitations (Current Authoring Sandbox)

- **No Rust toolchain (`cargo`/`rustc`):** Rust checks and native compilation cannot execute in the Linux AI Studio sandbox.
- **No Windows / WebView2:** Native desktop windowing, `.exe` execution, NSIS installers, taskbar icon rendering, and NTFS crash-behavior tests require a real Windows 10/11 machine or GitHub Windows runner.
- **Browser preview mode:** `npm run dev` runs in `browser-preview` mode without Tauri IPC access to local Windows files or Java processes.
