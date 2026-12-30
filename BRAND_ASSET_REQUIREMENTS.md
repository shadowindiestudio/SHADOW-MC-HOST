# SHADOW MC HOST — Brand Asset Requirements & Inventory (Part 18.2 · Historical Archive)

> **Historical notice (superseded in Part 19.1 / 19.2):** This file preserves the **Part 18.2 pre-branding baseline snapshot** taken *before* the owner supplied official artwork. For the **current, active branding state** (verified `public/brand/` SVGs, 7-resolution `icon.ico`, SHA-256 hashes, and usage rules), see **[BRAND_ASSET_MANIFEST.md](BRAND_ASSET_MANIFEST.md)** and **[docs/BRAND_GUIDE.md](docs/BRAND_GUIDE.md)**.
>
> **Original Part 18.2 status:** Inventory complete. **No final brand artwork was generated or replaced in Part 18.2.**
> **Google Drive status:** No Google Drive connector or OAuth session is active in this environment. Use the folder structure below to organize your files manually in Google Drive if desired.

---

## 1. Current Asset Inventory (Verified Directly from Repository)

| Asset / Location | Format & Measured Size | Dimensions / Contents | Current Usage | Status |
| --- | --- | --- | --- | --- |
| `src-tauri/icons/32x32.png` | PNG (8-bit RGBA), `119` bytes | `32×32` px | Referenced in `src-tauri/tauri.conf.json` `bundle.icon` | **Placeholder — Replace** |
| `src-tauri/icons/128x128.png` | PNG (8-bit RGBA), `368` bytes | `128×128` px | Referenced in `src-tauri/tauri.conf.json` `bundle.icon` | **Placeholder — Replace** |
| `src-tauri/icons/128x128@2x.png` | PNG (8-bit RGBA), `1,947` bytes | `256×256` px | Referenced in `src-tauri/tauri.conf.json` `bundle.icon` | **Placeholder — Replace** |
| `src-tauri/icons/icon.ico` | ICO (`type=1`, `count=1`), `141` bytes | **Single entry only:** `32×32` 32bpp (`119` B) | Windows EXE, Taskbar, Explorer, NSIS Installer | **Inadequate Placeholder — Must Replace** |
| `src/components/BrandMark.tsx` | Inline React SVG (`viewBox="0 0 32 32"`), `1,353` bytes | Neutral steel isometric block in `#171A1E` frame | Used at 4 UI locations: `DesktopSidebar.tsx:127` (24×24), `OnboardingFlow.tsx:229` (24×24), `OnboardingFlow.tsx:394` (40×40), `App.tsx:2460` (28×28) | **Placeholder — Replace or Upgrade** |
| `src/components/ProfileAvatarIcon.tsx` | `lucide-react` standard icons (6 choices) | `Box`, `Terminal`, `Shield`, `Server`, `Compass`, `Layers` | Local profile avatar selector & header chip | **Keep (Standard UI Library)** |
| Sidebar / UI action icons | `lucide-react` standard icon library | Scalable SVG icons | All 11 workspace views, buttons, dialogs | **Keep (Standard UI Library)** |
| `index.html` favicon link | None | No `<link rel="icon">` tag present | Browser dev preview tab only (not needed by native Tauri WebView) | **Optional — Add in Part 19** |

**Summary of repo media files:** Outside `node_modules/`, `dist/`, and `.aistudio/`, the **only** image/icon files in the entire repository are the 4 minimal placeholder files in `src-tauri/icons/`.

---

## 2. Missing V1 Production Brand Assets

### A. Required for Windows V1 Release (Blocking Part 19/20 Polish)

1. **Master Vector Logo (SVG)**
   - Editable vector source (`SVG`, square artboard preferred for symbol + wide artboard for lockup).
   - No embedded raster screenshots; clean strokes/fills that stay legible down to `16×16` px.
2. **Standalone App Symbol / Icon Mark (SVG + 1024×1024 PNG)**
   - Used for Windows app icon generation, sidebar (`24×24`), onboarding (`40×40`), and startup loading screen (`28×28`).
   - Transparent background version **and** dark-surface badge version recommended.
   - Replaces `src/components/BrandMark.tsx`.
3. **Multi-Resolution Windows Application Icon (`src-tauri/icons/icon.ico`)**
   - Must contain **7 embedded PNG/BMP sizes**: `16×16`, `24×24`, `32×32`, `48×48`, `64×64`, `128×128`, and `256×256` (32-bit RGBA).
   - Replaces the current `141`-byte single-entry `32×32` placeholder so Windows Explorer, Taskbar, Alt-Tab, Start Menu, and the NSIS installer look sharp at every DPI scaling level (100%–200%).
4. **Tauri Bundle PNG Icons (`src-tauri/icons/`)**
   - `32x32.png` — `32×32` px RGBA PNG, transparent background.
   - `128x128.png` — `128×128` px RGBA PNG, transparent background.
   - `128x128@2x.png` — `256×256` px RGBA PNG, transparent background.
   - Keep exact filenames to stay aligned with `src-tauri/tauri.conf.json`.

### B. Strongly Recommended for Brand Consistency

5. **Primary Horizontal Wordmark (`SVG` + PNG)**
   - Symbol + `SHADOW MC HOST` typography lockup for dark backgrounds (`#101214` / `#171A1E`).
   - Useful for onboarding welcome header, README header, and GitHub Releases page.
6. **Compact Square Logo (`SVG` + 512×512 PNG)**
   - Balanced square lockup for installer shortcuts, docs, and GitHub repository icon.
7. **Monochrome Light & Monochrome Dark Variants (`SVG`)**
   - Single-color white/light (`#E6E8EB`) and single-color dark (`#101214`) marks for future installer graphics, print/docs, or light-surface contexts.
8. **NSIS Installer Graphics (Optional, Windows BMP)**
   - If you want custom installer visuals later:
     - Sidebar/Welcome banner (`164×314` px BMP, 24-bit)
     - Header icon (`150×57` px BMP, 24-bit)
   - Note: `tauri.conf.json` currently uses default NSIS visuals and does not require these to build.

### C. Optional / Nice-to-Have

9. **Onboarding / Empty-State Illustration (SVG)** — subtle minimalist dark-graphite illustration matching the workbench tone (keep under ~25 KB; low-end PC friendly).
10. **README / Release Banner PNG** — `1280×640` px for GitHub repository social preview & release announcements.
11. **Browser Dev Favicon** — `favicon.svg` or `32x32` PNG referenced from `index.html` for clean dev-mode browser tabs.

---

## 3. Existing Desktop UI Palette (Design Reference)

Supply artwork that sits comfortably on the existing neutral dark-graphite palette (`src/index.css`):

| Role | Token | Hex |
| --- | --- | --- |
| Window / app background | `--bg-app` | `#101214` |
| Sidebar / header / panel headers | `--bg-secondary` | `#171A1E` |
| Panel surface | `--bg-panel` | `#1C2025` |
| Raised control / active nav | `--bg-raised` | `#22272D` |
| Default border | `--border-default` | `#30363D` |
| Primary text | `--text-primary` | `#E6E8EB` |
| Secondary text | `--text-secondary` | `#9AA3AD` |
| Muted text | `--text-muted` | `#707984` |

*(No harsh neon gradients or oversized glow effects — clean geometric marks scale best at 16–32 px on Windows.)*

---

## 4. Recommended Google Drive Intake Folder Structure

Create this folder tree in Google Drive so files are easy to review before Part 19:

```text
SHADOW_MC_HOST_BRAND_ASSETS/
├── 01_MASTER_LOGO/              # Editable master source files (SVG, AI, Figma export, PDF)
├── 02_SYMBOL_AND_ICON/          # Standalone square symbol (SVG + 1024×1024 PNG transparent)
├── 03_WORDMARK_AND_LOCKUPS/     # Horizontal wordmark & compact square lockups (dark/light)
├── 04_MONOCHROME_VARIANTS/      # Single-color light (#E6E8EB) and dark (#101214) SVGs
├── 05_WINDOWS_ICONS/            # Multi-size icon.ico (16–256) + 32/128/256 PNGs
├── 06_INSTALLER_AND_SPLASH/     # Optional NSIS BMP banners & startup splash mark
├── 07_UI_ILLUSTRATIONS/         # Optional onboarding / empty-state lightweight SVGs
├── 08_DOCS_AND_RELEASES/        # README banner / GitHub social preview (1280×640 PNG)
└── 09_APPROVED_EXPORTS/         # Final owner-approved files ready to copy into repo in Part 19
```

---

## 5. Plain-Language Owner Supply Checklist (Before Part 19)

You do **not** need to supply normal UI icons (settings gear, folder, trash can, terminal, etc.) — those already come from the crisp open-source `lucide-react` icon library and should stay as-is.

Please gather and approve **only**:
- [ ] **1 main logo design** (preferably editable `SVG` + high-res transparent `PNG`, `1024×1024` px).
- [ ] **1 simplified small icon version** that still looks sharp when shrunk to Windows taskbar size (`16×16` and `32×32` px).
- [ ] **1 light-on-dark wordmark** (`SHADOW MC HOST`) if you want a custom logo lockup on the welcome screen and GitHub page.
- [ ] **Explicit confirmation** of whether you want to supply custom artwork or have Part 19 craft a refined geometric SVG/ICO set from your direction.

*Notice:* Do **not** include copyrighted Mojang / Minecraft logos, creeper faces, or official game textures in any app icon or logo asset.

---

## 6. Verification Notes
- All file sizes, PNG dimensions, and ICO entry counts in Section 1 were measured directly from `src-tauri/icons/*` during Part 18.2.
- `BrandMark` usage sites were verified across `src/App.tsx`, `src/components/DesktopSidebar.tsx`, and `src/components/OnboardingFlow.tsx`.
- Native Windows visual inspection of taskbar, Explorer, and NSIS installer icons remains **pending** until Part 19 assets are generated and tested on Windows 10/11.
