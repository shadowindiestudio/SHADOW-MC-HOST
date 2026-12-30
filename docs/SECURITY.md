# SHADOW MC HOST — Security Architecture & Practices

> **Honesty notice:** No desktop application can guarantee zero risk. SHADOW MC HOST implements layered local-first protections, explicit validations, and safe defaults, while documenting known remaining limitations transparently.

---

## 1. Local-First Architecture & Minimal Attack Surface

- **No cloud accounts or remote backend:** All state lives locally inside `%APPDATA%\com.shadowmchost.desktop\`.
- **Minimal Tauri v2 capability (`src-tauri/capabilities/default.json`):** Grants only `core:default` to the single `main` window.
- **Content Security Policy (`src-tauri/tauri.conf.json`):**
  ```text
  default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:;
  ```
- **No third-party plugin execution:** `Add-ons & Extensions` is strictly read-only metadata validation (`module.json` max `16 KB`, max `64` directories). No extension code is loaded or executed in V1.

---

## 2. Local Profile Limitations

The local profile (`local-profile.json`) stores only a display name (`2–32` chars) and avatar choice for personalization. It is **not** authentication, encryption, or multi-user access control — anyone with access to your Windows user account can access files in `%APPDATA%\com.shadowmchost.desktop\`.

---

## 3. Filesystem Boundaries & Path Validation

- Managed storage resolves exclusively through Tauri's `app.path().app_data_dir()` inside `src-tauri/src/commands/mod.rs`.
- Backend modules reject path traversal and validate instance IDs, backup IDs, player names, UUIDs, and relative paths before filesystem operations.
- Bounded read/write caps reduce memory exhaustion risks (e.g., `256 KB` profile/instance JSON, `16 KB` EULA/`module.json`, `250 MiB` PaperMC JAR, `128 KB` / `500` lines log reads, `2 MiB` backup manifest).

---

## 4. Symlink & Reparse-Point Protections (and `P18-007`)

- Modules validate directory chains and target files using `fs::symlink_metadata`, `is_symlink_or_reparse_point`, and `validate_directory_chain_no_symlinks` (with post-open metadata re-checks in key paths like `player_admin.rs` and `extensions.rs`).
- **Known limitation (`P18-007` — OPEN):** Kernel-level atomic no-follow opens (`O_NOFOLLOW` / `FILE_FLAG_OPEN_REPARSE_POINT`) are **not** yet implemented in Rust. Current checks substantially reduce risk but cannot completely eliminate theoretical TOCTOU races if a local attacker already controls files inside the user's AppData folder. See [Known Issues](KNOWN_ISSUES.md).

---

## 5. Operation Locking & Backup/Restore Safety

- Shared managers (`JavaInstallManager`, `ServerDownloadManager`, `ServerProcessManager`, `BackupOperationManager`) serialize conflicting operations — preventing concurrent backup/restore corruption on the same instance.
- Downloaded PaperMC JARs and Eclipse Temurin archives are verified against published **SHA-256** checksums before acceptance.
- Backups generate SHA-256 manifests and verify file digests on demand.
- Directory restore uses a **journaled staging and rollback** workflow.
- **Known limitation (`S08-005` — OPEN):** Single-file replacements using `replace_regular_file_safely` fall back to a two-step rename on Windows NTFS when direct atomic overwrite fails; failed rollbacks preserve `.rollback.*.bak` siblings and return `RECOVERY_REQUIRED`.

---

## 6. External Downloads & URL Allowlists

Outbound HTTPS requests are restricted to explicit allowlists in Rust (`reqwest` with `rustls-tls`, no insecure HTTP, no embedded URL credentials, no non-standard ports):
- **PaperMC API & downloads:** `https://fill.papermc.io/v3` and `fill-data.papermc.io`
- **Optional guided Java installs (explicit confirmation required):** `api.adoptium.net`, `github.com`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`, `github-releases.githubusercontent.com`

---

## 7. Error Handling & Secret Redaction

`src-tauri/src/error.rs` centralizes structured error categories (`INTERNAL_ERROR`, `INVALID_INPUT`, `NETWORK_ERROR`, `API_RESPONSE_ERROR`, `VERSION_NOT_FOUND`, `PERMISSION_DENIED`, `NOT_FOUND`, `FILE_ACCESS_ERROR`, `INTEGRITY_ERROR`, `OPERATION_CANCELLED`, `STATE_CONFLICT`, `RECOVERY_REQUIRED`, `UNSUPPORTED_ENVIRONMENT`, `OUTCOME_UNKNOWN`).

Error sanitization redacts sensitive tokens and credentials (including `rcon.password`, `rcon_password`, `api_key`, `access_token`, `refresh_token`, `password`, `secret`, `token`, and `Authorization: Bearer ...` values) and strips bidirectional control characters before sending error messages to the UI.

---

## 8. Release & CI Security Notes

- **Unsigned Windows builds:** `certificateThumbprint` is currently `null` — SmartScreen warnings are expected until Authenticode signing is configured. Verify downloads via `SHA256SUMS.txt`.
- **GitHub Actions pinning (`S171-004` — OPEN):** `.github/workflows/windows-release.yml` currently uses floating major-version/channel tags (`@v4`, `@v2`, `@stable`) rather than full 40-character commit SHAs.
- **Missing license (`S171-008` — OPEN):** Owner has not yet selected and added a repository `LICENSE` file.

---

## 9. Safe Network Exposure Practices

- Keep `online-mode=true` and consider `white-list=true` for private groups.
- Prefer same-network LAN or optional private network tools (Tailscale/ZeroTier) over exposing TCP port `25565` directly to the public internet.
- Never share your `server.properties` or instance folders publicly if they contain credentials (e.g., if you manually enable RCON outside V1).
