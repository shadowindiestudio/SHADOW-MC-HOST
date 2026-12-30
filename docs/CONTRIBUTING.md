# Contributing to SHADOW MC HOST

Thank you for helping improve **SHADOW MC HOST**. This repository stays intentionally lean and methodical — keep contributions focused, reviewable, and honest about what was actually tested.

---

## 1. Repository Layout

- `src/` — React 19 + TypeScript frontend (`components/` and `lib/` with co-located `*.test.ts(x)`)
- `public/brand/` — Production `viewBox`-fixed SVG brand assets
- `src-tauri/src/` — Rust backend modules & `commands/mod.rs` IPC handlers
- `src-tauri/icons/` — Multi-resolution Tauri desktop icons
- `docs/` — User, security, developer, release, and brand documentation
- `.github/workflows/` — Windows release/validation workflow

---

## 2. Core Principles & Scope Control

- **Preserve architecture:** Rust + Tauri v2 + React/TypeScript, local-first, Windows 10/11 64-bit, PaperMC. Do not replace Rust with Node.js, switch away from Tauri, or add cloud dependencies.
- **No V2 drift in V1 fixes:** Commercial hosting, billing, plugin marketplaces, modded servers, and automatic third-party code execution are outside V1.
- **Small, focused changes:** Keep edits targeted to one task. Avoid rewriting unrelated modules.
- **Preserve brand & UI:** Keep the graphite/charcoal palette, `lucide-react` functional icons, and the official `SHADOW MC HOST` identity. Never overwrite the 8 original owner-supplied root assets or activate proposed variants without owner approval.

---

## 3. Coding Conventions

- **TypeScript/React:** Strict types, functional components, pure helpers/validators in `src/lib/`, Tailwind CSS v4 utilities (no unnecessary CSS files).
- **Rust:** Clear naming, explicit error handling via `AppError` (`src-tauri/src/error.rs`), input validation, avoid `unsafe` Rust unless genuinely required.
- **Zero fake functionality:** Never add placeholder buttons, mocked success responses, or fabricated diagnostics. If something is unimplemented or unverified, state it plainly.

---

## 4. Security Expectations

- Validate all frontend inputs and filesystem paths in Rust.
- Keep storage inside `app.path().app_data_dir()` and preserve symlink/reparse checks.
- Keep external HTTPS downloads on explicit allowlists with SHA-256 verification.
- Never hardcode secrets, tokens, or signing certificates in source files or docs.
- Never bypass EULA consent, backup verification, or error redaction.

---

## 5. Testing & Review Expectations

Before submitting a change:
1. Run frontend checks (`npm run lint`, `npx --no-install tsx --test src/lib/*.test.ts src/components/*.test.tsx`, `npm run build`).
2. When Rust/Windows tooling is available, run `cargo fmt --check`, `cargo check --all-targets`, `cargo clippy --all-targets --all-features -- -D warnings`, and `cargo test --all-targets`.
3. Update documentation whenever user-visible behavior, settings, or limitations change.
4. Clearly list **what was actually verified** vs. **what could not be tested** in your environment.

---

## 6. Reporting Defects

When reporting a bug, include:
- App version (`0.1.0`) and Windows version (10/11 64-bit)
- Whether you used the NSIS installer or standalone `.exe`
- Steps to reproduce and what happened vs. what you expected
- Any sanitized error category/message shown in the UI (redact any personal info or passwords before sharing logs)
