# SHADOW MC HOST — Brand Asset Manifest (Part 19.1 / 19.2)

> **Status:** Verified in Part 19.1 and re-confirmed in Part 19.2 (SVG/PNG/ICO audit, contrast remediation, and frontend integration).
> **Brand Identity:** `SHADOW MC HOST` (Minimal Professional; official geometric S symbol + full wordmark).
> **Scope:** Asset validation, `BrandMark.tsx` replacement, frontend integration, and Tauri icon verification. Originals preserved unchanged.
> **Usage Rules:** See [docs/BRAND_GUIDE.md](docs/BRAND_GUIDE.md).

---

## 1. All 8 Owner-Supplied Root Branding Assets (Preserved Unchanged)

### A. PNG Files
| File (Repository Root) | Bytes | Dimensions | Format | Transparency | SHA-256 | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `master_logo_with_background.png` | `376,340` | `1344 × 756` | 8-bit RGB (no alpha) | Opaque white (`255,255,255` corners) | `1672da25a049fd627c1e7993369fee9fa84c9c0f21cf2b9376cccb7774ff8307` | CRC OK; white-bg lockup |
| `master_logo_without_background.png` | `207,603` | `1344 × 756` | 8-bit RGBA | Genuine (`89.8%` `alpha=0`, `9.2%` solid, `1.0%` AA; corners `0`) | `b039afa26921e3f222f393f982f244da82ff072e78841e3c10fa083272c9dd5b` | Matches archived `shadow-mc-host-master-logo.png` |
| `standalone_with_background.png` | `1,476,995` | `1024 × 1024` | 8-bit RGBA | **Misleading filename:** `79.9%` `alpha=0`, corners `[0,0,0,2]` (`bbox=(230,181)..(928,928)`) | `50bdfb156cc93fb463ac36fb72738ab2ad6c0a6a4ec27007e986791c17e7f752` | CRC OK; faint `alpha=2` residue near bottom-right corner; NOT used |
| `standalone_without_background.png` | `161,917` | `1024 × 1024` | 8-bit Indexed (`PLTE`+`tRNS`) | Genuine (`79.4%` `alpha=0`, `19.0%` `alpha>=250`, `1.6%` AA; corners `0`; `bbox=(229,180)..(796,844)`) | `576992554c5afb440abeda583e76f96adc9d864b316ead3c6376e096ffda8211` | Matches archived `shadow-mc-host-symbol-1024.png`; used for Tauri icons |

### B. SVG Files (Authenticity Audit)
| File (Repository Root) | Bytes | Declared Size | `viewBox` | Classification | Primitives | Embedded Raster / Ext Refs | White BG Path | SHA-256 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `master_logo_with_background.svg` | `21,911` | `1344 × 756` | **Missing (`None`)** | **GENUINE VECTOR** | `32` `<path>` | `0` `<image>` / `0` external | Yes (`#FEFEFE` × 1) | `a61586ea9938cd1d…` |
| `master_logo_without_background.svg` | `49,231` | `1344 × 756` | **Missing (`None`)** | **GENUINE VECTOR** | `164` `<path>` | `0` `<image>` / `0` external | None | `470fa1f6727e3bb2…` |
| `standalone_with_background.svg` | `41,108` | `1024 × 1024` | **Missing (`None`)** | **GENUINE VECTOR** | `266` `<path>` | `0` `<image>` / `0` external | Yes (`#FFFFFF` × 1) | `32abe512d11e323a…` |
| `standalone_without_background.svg` | `61,064` | `1024 × 1024` | **Missing (`None`)** | **GENUINE VECTOR** | `53` `<path>` | `0` `<image>` / `0` external | None | `2e405dc279106f73…` |

**Key finding:** All 4 SVGs are genuine XML-valid vector files with zero embedded raster PNGs and zero external resource references. **Defect confirmed:** All 4 omit the `viewBox` attribute, which prevents clean responsive CSS scaling inside `<img>` elements. Originals were preserved untouched; `viewBox`-equipped production copies were created in `public/brand/`.

---

## 2. Archived Approved Source Copies (`brand-assets/approved-source/`)

- `brand-assets/approved-source/shadow-mc-host-symbol-1024.png` — byte-for-byte identical to root `standalone_without_background.png` (`576992554c5afb440abeda583e76f96adc9d864b316ead3c6376e096ffda8211`).
- `brand-assets/approved-source/shadow-mc-host-master-logo.png` — byte-for-byte identical to root `master_logo_without_background.png` (`b039afa26921e3f222f393f982f244da82ff072e78841e3c10fa083272c9dd5b`).

---

## 3. Production Frontend Brand Assets (`public/brand/`)

| Path | Derived From | Dimensions / `viewBox` | Size | Vector Paths | Changes Made |
| --- | --- | --- | --- | --- | --- |
| `public/brand/shadow-mc-host-logo.svg` | `master_logo_without_background.svg` | `948 × 370`, `viewBox="196 204 948 370"` | `49,292` B | `164` `<path>` | Added `xmlns`, matching `width`/`height`, tight `viewBox`, `preserveAspectRatio="xMidYMid meet"`. All path data byte-for-byte intact. |
| `public/brand/shadow-mc-host-symbol.svg` | `standalone_without_background.svg` | `712 × 712`, `viewBox="156 156 712 712"` | `61,124` B | `53` `<path>` | Added `xmlns`, matching `width`/`height`, square `viewBox`, `preserveAspectRatio="xMidYMid meet"`. All path data byte-for-byte intact. |

Served via root-relative URLs (`/brand/...`) so Vite dev, Vite/Tauri `dist/` bundles (strict CSP `img-src 'self' data:`), TypeScript, and Node `tsx --test` all work identically with zero loader hacks.

---

## 4. Proposed Contrast Variant (NOT Active Without Owner Approval)

| Path | Size | Dimensions | Format | Status |
| --- | --- | --- | --- | --- |
| `brand-assets/variants/proposed-dark-taskbar-symbol-badge-1024.png` | `291,952` B | `1024 × 1024` | 8-bit RGBA PNG | **PROPOSED ONLY** — unmodified approved S symbol centered on rounded `#E6E8EB` tile with `#30363D` border. `src-tauri/icons/` was **not** replaced. |

### Measured WCAG Contrast Ratios
| Background | Slate S (`#384858`) | Navy `SHADOW` (`#182028`) | Result |
| --- | --- | --- | --- |
| App background (`#101214`) | `2.00:1` | `1.14:1` | Fails WCAG 3:1 UI graphic minimum |
| Sidebar graphite (`#171A1E`) | `1.86:1` | `1.06:1` | Fails WCAG 3:1 |
| Windows 11 dark taskbar (`#1C1C1C`) | `1.81:1` | `1.04:1` | Fails WCAG 3:1 (low visibility on dark taskbars) |
| Panel surface (`#1C2025`) | `1.74:1` | `1.01:1` | Fails WCAG 3:1 |
| **UI badge (`#E6E8EB`)** | **`7.65:1`** | **`13.41:1`** | **PASS (AAA contrast)** |
| Light card (`#F1F3F5`) | `8.44:1` | `14.79:1` | PASS |
| White (`#FFFFFF`) | `9.39:1` | `16.46:1` | PASS |

**Frontend remediation:** `BrandMark.tsx` wraps the exact unmodified approved SVG inside a restrained neutral `#E6E8EB` tile with a `1px` `#30363D` border (`surface="badge"` default), preserving exact approved brand colors with zero CSS filters.

---

## 5. Independently Verified Tauri Icons (`src-tauri/icons/`)

All 4 files referenced by `src-tauri/tauri.conf.json` (`bundle.icon`) were independently re-verified (PNG signature, IHDR, CRC32, trailing bytes, alpha, ICO header, contiguous offsets):

| Path | Format | Dimensions | Size | Status |
| --- | --- | --- | --- | --- |
| `src-tauri/icons/32x32.png` | PNG (8-bit RGBA) | `32 × 32` | `1,495` B | PASS |
| `src-tauri/icons/128x128.png` | PNG (8-bit RGBA) | `128 × 128` | `9,350` B | PASS |
| `src-tauri/icons/128x128@2x.png` | PNG (8-bit RGBA) | `256 × 256` | `23,891` B | PASS |
| `src-tauri/icons/icon.ico` | Windows ICO (`type=1`, `7` entries) | `16, 24, 32, 48, 64, 128, 256` | `44,787` B | PASS (`7/7` contiguous RGBA PNG entries, `planes=1`, `bpp=32`) |

---

## 6. Frontend Integration Sites

| Component / File | Mode | Notes |
| --- | --- | --- |
| `src/components/BrandMark.tsx` | `full` & `symbol` | Old isometric cube SVG removed; graceful textual fallback (`SHADOW MC HOST` / `SMH`) |
| `src/components/DesktopSidebar.tsx` | `full` (expanded), `symbol` (collapsed) | `SHADOW MC HOST` lockup when expanded; S symbol stays visible when collapsed |
| `src/components/DesktopHeader.tsx` | `symbol` (`xs`, decorative) | Compact S symbol beside `SHADOW MC HOST` breadcrumb (`sm+`) |
| `src/App.tsx` (loading screen) | `full` (`md`) | Full official wordmark on startup screen |
| `src/components/OnboardingFlow.tsx` | `symbol` (header), `full` (`lg`, Welcome) | Header + Welcome screen identity |
| `src/components/DashboardView.tsx` | `full` (`md`, decorative, `sm+`) | Restrained workbench header brand mark |
| `src/components/SettingsView.tsx` | `full` (`md`) | About `SHADOW MC HOST` card inside `Notifications & Updates` tab |
| `src/components/BackupsView.tsx` | Copy fix | `'Runs only while SHADOW is open'` → `'Runs only while SHADOW MC HOST is open'` |
| `index.html` | Favicon | Added `<link rel="icon" type="image/svg+xml" href="/brand/shadow-mc-host-symbol.svg" />` |

Functional UI icons remain on **`lucide-react`**. Profile avatar `'cube'` in `src/lib/profile.ts` and `src/components/ProfileAvatarIcon.tsx` is a user-selectable Minecraft-themed avatar option (not app branding) and was intentionally preserved.

---

## 7. Known Limitations
- **Windows 10/11 verification pending:** Native `.exe` icon embedding, Explorer view modes, Start Menu, dark-mode taskbar contrast, and NSIS installer icon visuals remain unverified without Windows.
- **Rust compilation pending:** `cargo`/`rustc` are unavailable in this environment.
