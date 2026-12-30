# SHADOW MC HOST — Architecture Overview

SHADOW MC HOST is a **local-first Windows desktop application** built with **Rust**, **Tauri v2**, and a **React 19 + TypeScript** frontend rendered by **Microsoft Edge WebView2**.

---

## 1. High-Level Architecture

```text
┌────────────────────────────────────────────────────────────────┐
│  Tauri v2 Main Window ("main", 1280×800, min 1024×680)         │
│  WebView2 Rendering Engine · Strict CSP ('self')               │
│                                                                │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │  React 19 + TypeScript + Tailwind CSS v4 Frontend (src/) │  │
│  │  - 11 Workspace Views (DesktopSidebar / DesktopHeader)   │  │
│  │  - Typed Validation & Bridge Layer (src/lib/)            │  │
│  │  - BrandMark (public/brand/*.svg) + lucide-react icons   │  │
│  └──────────────────────────┬───────────────────────────────┘  │
└─────────────────────────────┼──────────────────────────────────┘
                              │ Tauri IPC (invoke, 63 commands)
                              ▼
┌────────────────────────────────────────────────────────────────┐
│  Rust Backend (src-tauri/src/) · Edition 2021                  │
│  Managed State: PaperCacheState, JavaInstallManager,           │
│    ServerDownloadManager, ServerProcessManager,                │
│    BackupOperationManager                                      │
│                                                                │
│  Commands (commands/mod.rs) ──► Domain Modules (18 modules)    │
│                                 │                              │
│         ┌───────────────────────┼───────────────────────┐      │
│         ▼                       ▼                       ▼      │
│  Local Filesystem        Managed Child Proc      HTTPS Allowlist│
│  %APPDATA%\              (PaperMC Java via       (PaperMC API,  │
│  com.shadowmchost.       stdin/stdout, clean     Adoptium JRE)  │
│  desktop\                exit on RunEvent::Exit)                │
└────────────────────────────────────────────────────────────────┘
```

---

## 2. Backend Organization (`src-tauri/src/`)

`src-tauri/src/lib.rs` wires **5 managed state objects** and registers **63 Tauri IPC commands** exposed through `src-tauri/src/commands/mod.rs`:

| Module | Responsibility |
| --- | --- |
| `app_info.rs` | Product name, version (`CARGO_PKG_VERSION`), framework, OS/arch metadata |
| `app_settings.rs` | Application-wide preferences (`app-settings.json`, defaults, backup-and-reset) |
| `profile_storage.rs` | Local onboarding & profile state (`local-profile.json`, corruption preservation) |
| `readiness.rs` / `prerequisites.rs` | System readiness checks and prerequisite evaluation |
| `java_detection.rs` | Read-only local Java runtime discovery & executable validation |
| `java_compatibility.rs` | PaperMC version → documented recommended Java major rules |
| `java_installer.rs` | Optional confirmed Eclipse Temurin JRE download/install + symlink helpers |
| `papermc.rs` | PaperMC v3 API discovery (`fill.papermc.io/v3`), caching, SHA-256 verification |
| `server_instances.rs` | Instance directory lifecycle, `instance.json`, recovery |
| `server_lifecycle.rs` | PaperMC JAR download, EULA enforcement, process start/stop/force-stop, live console, bounded logs, `replace_regular_file_safely` |
| `server_config.rs` | `server.properties` parsing, validation, editing, config backups/restore |
| `startup_config.rs` | Memory (`MiB`) and JVM flag presets (`Conservative`, `Balanced`, `Advanced / Custom`) |
| `player_admin.rs` | Live stdin player commands & offline validated JSON (`whitelist.json`, `ops.json`, `banned-players.json`, `usercache.json`) |
| `connectivity.rs` | Read-only LAN `ipconfig`, `netstat`, and Tailscale/ZeroTier status inspection |
| `backups.rs` | SHA-256-manifested backups, retention, in-app UTC scheduling, verification, journaled restore & recovery status |
| `extensions.rs` | Read-only `module.json` scaffolding validation (zero code execution) |
| `error.rs` | Centralized `AppError` enum (14 error codes) & credential/control-char sanitization |

---

## 3. Frontend Organization (`src/`)

- `src/App.tsx` — Root shell coordinating startup loading, onboarding gate, navigation state, and module views.
- `src/components/` — Modular React views (`DashboardView`, `JavaRuntimeView`, `PaperMcView`, `InstancesView`, `ServerConsoleView`, `ServerConfigurationView`, `ServerConfigPanel`, `StartupSettingsSection`, `PlayerAdminView`, `ConnectivityView`, `BackupsView`, `ExtensionsView`, `SettingsView`, `OnboardingFlow`, `DesktopSidebar`, `DesktopHeader`, `BrandMark`, dialogs/modals).
- `src/lib/` — Pure TypeScript domain types, validators, error sanitizer, navigation model, and `tauriBridge.ts` (typed wrapper around `@tauri-apps/api/core` with honest `browser-preview` mode detection when running outside Tauri).
- `public/brand/` — Official `viewBox`-equipped production SVGs served via `/brand/...`.

---

## 4. State Management & IPC

- **Frontend state:** React hooks/state synchronized with backend responses; no external state library or cloud database.
- **IPC bridge (`src/lib/tauriBridge.ts`):** Uses `@tauri-apps/api` when inside the Tauri WebView and detects non-desktop browser preview explicitly so previews never fabricate fake backend successes.
- **Optimistic concurrency:** Settings and config saves pass expected timestamps/state checks to guard against silent overwrites (`STATE_CONFLICT`).
- **Tauri capability:** Single minimal `src-tauri/capabilities/default.json` granting `core:default` to `main`.

---

## 5. Filesystem Boundaries

Every backend command resolves storage through `app.path().app_data_dir()` (`%APPDATA%\com.shadowmchost.desktop\` on Windows):

```text
%APPDATA%\com.shadowmchost.desktop\
├── profile\local-profile.json
├── settings\app-settings.json
├── modules\<module-dir>\module.json      (read-only metadata only)
└── instances\<instance-id>\
    ├── instance.json
    ├── server-state.json
    ├── backups\
    └── server\
```

Path validation, directory-chain symlink/reparse checks, and bounded read/write caps protect every module. See [Security](SECURITY.md) for remaining limitations (`S08-005`, `P18-007`).

---

## 6. Process & Backup Lifecycle

- **Server process lifecycle:** Managed child process owned by `ServerProcessManager`, controlled via stdin/stdout (no active RCON client in V1). On app exit (`RunEvent::Exit`), `shutdown_all_on_exit()` runs clean shutdown to prevent orphaned `java.exe` processes.
- **Backup & restore lifecycle:** Serialized by `BackupOperationManager`. Backups produce SHA-256 manifests; restores use a journaled staging and rollback workflow that records crash-recovery state.
