# SHADOW MC HOST — Brand Guide

This guide defines the approved visual identity for **SHADOW MC HOST** and documents how its logos, icons, and UI palette must be used. For exact file hashes, dimensions, and verification tables, see [BRAND_ASSET_MANIFEST.md](../BRAND_ASSET_MANIFEST.md).

---

## 1. Brand Identity & Direction

- **Full Product Name:** `SHADOW MC HOST`
- **Brand Direction:** Minimal Professional — restrained, trustworthy, crisp desktop tooling aesthetic without flashy gradients or game-cliché clutter.
- **Naming Rule:** Always use the full name **`SHADOW MC HOST`** wherever a product name or wordmark is appropriate. Do not shorten the primary product identity to just `"SHADOW"`.

---

## 2. Approved Logo Variants

1. **Primary Horizontal Logo (Full Lockup)**
   - Geometric S symbol + `SHADOW MC HOST` wordmark.
   - Production file: `public/brand/shadow-mc-host-logo.svg` (`948 × 370`, `viewBox="196 204 948 370"`, genuine vector, `164` `<path>` elements).
   - Used in: Expanded sidebar, startup loading screen, onboarding Welcome step, Dashboard header (`sm+`), and Settings → **About SHADOW MC HOST** card.
2. **Standalone Geometric S Symbol**
   - Compact square mark without text for tight spaces.
   - Production file: `public/brand/shadow-mc-host-symbol.svg` (`712 × 712`, `viewBox="156 156 712 712"`, genuine vector, `53` `<path>` elements).
   - Used in: Collapsed sidebar, desktop header breadcrumb (`sm+`), onboarding header, browser dev favicon (`index.html`), and Windows desktop icons (`src-tauri/icons/`).
3. **Approved Source Archives (`brand-assets/approved-source/`)**
   - `shadow-mc-host-master-logo.png` (`1344 × 756`, transparent PNG)
   - `shadow-mc-host-symbol-1024.png` (`1024 × 1024`, transparent PNG)
   - Original 8 owner-supplied root files are preserved byte-for-byte unchanged.

---

## 3. Approved Brand & UI Colors

### UI Surface Palette (`src/index.css`)
| Role | Token | Hex |
| --- | --- | --- |
| App background | `--bg-app` | `#101214` |
| Sidebar / header / secondary | `--bg-secondary` | `#171A1E` |
| Panel surface | `--bg-panel` | `#1C2025` |
| Raised control / active nav | `--bg-raised` | `#22272D` |
| Subtle border | `--border-subtle` | `#262B31` |
| Default border | `--border-default` | `#30363D` |
| Strong border | `--border-strong` | `#424A54` |
| Primary text | `--text-primary` | `#E6E8EB` |
| Secondary text | `--text-secondary` | `#9AA3AD` |
| Muted text | `--text-muted` | `#707984` |

### Approved Mark Colors & Background Compatibility
- Approved mark tones: **Slate S (`#384858`)** and **Navy `SHADOW` (`#182028`)**.
- Because these dark tones fall below WCAG 3:1 contrast directly on dark graphite surfaces (`1.01:1`–`2.00:1`), the frontend `BrandMark` component wraps the unmodified official SVG inside a neutral light **badge surface (`#E6E8EB`)** with a `1px` `#30363D` border (`7.65:1` / `13.41:1` AAA contrast).

---

## 4. Clear Space, Sizing & Component Rules

- Always render logos through `src/components/BrandMark.tsx` (supports `variant="full" | "symbol"`, `size="xs" | "sm" | "md" | "lg"`, `surface="badge" | "plain"`).
- Maintain aspect ratio (`preserveAspectRatio="xMidYMid meet"` — never stretch or squash).
- Provide padding around the logo inside its `#E6E8EB` badge so edges never touch the border.
- **Error fallback:** If an image fails to load, `BrandMark` renders readable text (`SHADOW MC HOST` for `full`, `SMH` for `symbol`) — never a cube placeholder.
- **Note on `index.css` root sizing:** `html { font-size: 13px }` scales Tailwind `rem` dimensions slightly smaller than 16px-root defaults; verify visual legibility whenever changing `BrandMark` size tokens.

---

## 5. Application Icons (`src-tauri/icons/`)

Active Windows/Tauri icon assets referenced by `src-tauri/tauri.conf.json`:
- `src-tauri/icons/32x32.png` (`32 × 32`, 8-bit RGBA, `1,495` B)
- `src-tauri/icons/128x128.png` (`128 × 128`, 8-bit RGBA, `9,350` B)
- `src-tauri/icons/128x128@2x.png` (`256 × 256`, 8-bit RGBA, `23,891` B)
- `src-tauri/icons/icon.ico` (`44,787` B, **7 embedded 32-bit RGBA PNG entries:** `16, 24, 32, 48, 64, 128, 256`)

**Proposed Dark-Taskbar Badge Variant (NOT Active):**
- `brand-assets/variants/proposed-dark-taskbar-symbol-badge-1024.png` (`1024 × 1024`, 8-bit RGBA, `291,952` B) centers the unmodified approved S symbol inside an `#E6E8EB` rounded tile with a `#30363D` border for strong visibility on Windows 11 dark taskbars (`1.81:1` transparent vs. `7.65:1` badge). Do **not** replace `src-tauri/icons/` with this variant without explicit owner approval.

---

## 6. Functional Icons (`lucide-react`)

All everyday action, navigation, status, and toolbar icons use **`lucide-react`**. Do not replace functional UI icons with the brand mark, and do not re-introduce the old isometric cube SVG placeholder as branding.

*(The `'cube'` option inside `src/lib/profile.ts` and `src/components/ProfileAvatarIcon.tsx` is a user-selectable Minecraft-themed profile avatar option, not app branding.)*

---

## 7. Prohibited Alterations

- Do **not** distort, skew, crop, or stretch the S symbol or wordmark.
- Do **not** apply neon gradients, drop shadows, heavy glows, or CSS hue/invert filters to the approved artwork.
- Do **not** shorten the primary product wordmark to `"SHADOW"`.
- Do **not** incorporate copyrighted Mojang / Minecraft logos, creeper faces, or official game textures.
- Do **not** overwrite the 8 original owner-supplied root assets or activate proposed variants without owner approval.
