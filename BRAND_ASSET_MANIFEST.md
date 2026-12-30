# SHADOW MC HOST — Brand Asset Manifest (Part 19, Phase 1)

> **Phase:** Part 19 — Phase 1 (Official Brand Icon Generation & Tauri Integration)
> **Scope:** Windows application icon generation and Tauri v2 integration only. `BrandMark.tsx` and in-app wordmark integration are intentionally deferred to a later Part 19 phase.

---

## 1. Approved Source Artwork (Preserved Unchanged)

| Archived Path | Original Attachment | Format | Dimensions | Size | Transparency | SHA-256 | Usage in Phase 1 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `brand-assets/approved-source/shadow-mc-host-symbol-1024.png` | `public/assets/aistudio/standalone_without_background_57699255.png` | PNG (8-bit indexed `PLTE` + `tRNS`, 24 chunks, all CRCs valid) | `1024 × 1024` px | `161,917` B | **Genuine transparency** (`79.44%` `alpha=0`, `18.95%` `alpha>=250`, `1.61%` AA edge; all 4 corners `alpha=0`; `0` checkerboard/white residue) | `576992554c5afb440abeda583e76f96adc9d864b316ead3c6376e096ffda8211` | **Used** to generate Tauri icons |
| `brand-assets/approved-source/shadow-mc-host-master-logo.png` | `public/assets/aistudio/master_logo_without_background_b039afa2.png` | PNG (8-bit RGBA `color_type=6`, 54 chunks, all CRCs valid) | `1344 × 756` px | `207,603` B | **Genuine transparency** (`89.78%` `alpha=0`, `9.21%` `alpha=255`, `1.01%` AA edge; all 4 corners `(0,0,0,0)`) | `b039afa26921e3f222f393f982f244da82ff072e78841e3c10fa083272c9dd5b` | **Archived only** (reserved for later wordmark phase) |

### Source Quality & Padding Findings (`shadow-mc-host-symbol-1024.png`)
- **Geometry & crop:** Uncropped and centered. Solid bounding box (`alpha > 16`): `(229, 180)..(796, 844)` (`567 × 664` px).
- **Padding:** Left `229` px (`22.4%`), Right `228` px (`22.3%`), Top `180` px (`17.6%`), Bottom `180` px (`17.6%`).
- **Palette note:** Dominant solid colors are slate blue-grey `#384858` (median RGB `57, 75, 91`) and deep charcoal-navy `#182028` (p25 RGB `29, 37, 45`). Max palette alpha is `254` (from indexed PNG quantization).
- **Small-size visual note:** Because the symbol occupies ~`55%` width × `65%` height of the source canvas, the solid mark inside `16×16` is `10×12` px and inside `24×24` is `14×16` px. Dark slate/navy ink has high contrast on light backgrounds and **low contrast on dark Windows 10/11 taskbars (`#1C1C1C`–`#202020`)**. Approved artwork colors and padding were **preserved unchanged** pending owner visual review on Windows.

---

## 2. Generation Tool & Command

- **Primary Generator:** `@tauri-apps/cli` **`2.13.1`** (`npx --no-install tauri icon`)
- **Command Executed:**
  ```bash
  npx --no-install tauri icon brand-assets/approved-source/shadow-mc-host-symbol-1024.png -o /tmp/shadow_tauri_icons -v
  ```
- **Exit Code:** `0`
- **Important Tauri CLI Finding:** `tauri-cli 2.13.1` generated **6** embedded frames inside `icon.ico` (`16, 24, 32, 48, 64, 256`), **omitting `128×128`**. To meet the exact 7-resolution Windows requirement (`16, 24, 32, 48, 64, 128, 256`), `src-tauri/icons/icon.ico` was packed from Tauri CLI's own 6 PNG frames **plus** Tauri CLI's own generated `128x128.png` (`9,350` B), with `planes=1`, `bpp=32`, and standard PNG-in-ICO framing. All pixel data originates directly from `tauri-cli 2.13.1`.
- **Unneeded platform files excluded:** macOS (`icon.icns`), iOS, Android, and Appx Square/Store PNGs were written only to `/tmp/shadow_tauri_icons` and removed after copying the 4 files required by `src-tauri/tauri.conf.json`.

---

## 3. Generated Application Icons (`src-tauri/icons/`)

| File | Format | Dimensions | Size | Transparency | Solid Mark Box | SHA-256 |
| --- | --- | --- | --- | --- | --- | --- |
| `src-tauri/icons/32x32.png` | PNG (8-bit RGBA) | `32 × 32` px | `1,495` B | Yes (`66.9%` `alpha=0`) | `18 × 22` px (`7,5`) | `035dc2ef535e116ac4969cb6dd93a27f31c5282b5da300108d3f5ef853c968d4` |
| `src-tauri/icons/128x128.png` | PNG (8-bit RGBA) | `128 × 128` px | `9,350` B | Yes (`75.4%` `alpha=0`) | `72 × 84` px (`28,22`) | `34cf0dfc21e898127bdcdfe9b9ba2142c7a0834f61ec9ab72fb528e3c079a519` |
| `src-tauri/icons/128x128@2x.png` | PNG (8-bit RGBA) | `256 × 256` px | `23,891` B | Yes (`77.8%` `alpha=0`) | `142 × 166` px (`57,45`) | `d98373d2eabac7fe419bc96af38cc519daf549d0f598463e56c509ac1a9e30ab` |
| `src-tauri/icons/icon.ico` | Windows ICO (`type=1`, `7` entries) | `16, 24, 32, 48, 64, 128, 256` px | `44,787` B | Yes (all 7 frames 8-bit RGBA PNG) | See Section 4 | `001c28c2ac253e4b911be1ab496cde2058d54d9d3c0660f3b303db0c04c26741` |

---

## 4. `src-tauri/icons/icon.ico` Internal Directory Verification

Verified by both a binary ICO/PNG parser (header, offsets, CRC32, IHDR, pixel alpha) and ImageMagick `identify`:

| Entry | Directory Size | Format | Bits/Pixel | Bytes | Transparent % | Solid Mark Box | Offset |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `0` | `16 × 16` | PNG (8-bit RGBA) | `32` | `757` B | `55.1%` | `10 × 12` px (`3,2`) | `118` |
| `1` | `24 × 24` | PNG (8-bit RGBA) | `32` | `1,211` B | `61.8%` | `14 × 16` px (`5,4`) | `875` |
| `2` | `32 × 32` | PNG (8-bit RGBA) | `32` | `1,723` B | `66.9%` | `18 × 22` px (`7,5`) | `2,086` |
| `3` | `48 × 48` | PNG (8-bit RGBA) | `32` | `3,161` B | `69.6%` | `28 × 32` px (`10,8`) | `3,809` |
| `4` | `64 × 64` | PNG (8-bit RGBA) | `32` | `4,576` B | `71.8%` | `36 × 42` px (`14,11`) | `6,970` |
| `5` | `128 × 128` | PNG (8-bit RGBA) | `32` | `9,350` B | `75.4%` | `72 × 84` px (`28,22`) | `11,546` |
| `6` | `256 × 256` | PNG (8-bit RGBA) | `32` | `23,891` B | `77.8%` | `142 × 166` px (`57,45`) | `20,896` |

- `reserved = 0`, `type = 1` (ICO), `count = 7`, `planes = 1`, `bpp = 32`.
- Contiguous non-overlapping payload offsets summing exactly to `44,787` bytes (`0` trailing bytes).
- All 7 embedded PNG signatures, IHDR headers, chunk CRCs, and corner transparency (`alpha = 0`) passed.

---

## 5. Tauri Configuration Integration

`src-tauri/tauri.conf.json` required **no modification** — all 4 existing entries under `bundle.icon` already resolve directly to the newly generated files:
- `icons/32x32.png` → `src-tauri/icons/32x32.png`
- `icons/128x128.png` → `src-tauri/icons/128x128.png`
- `icons/128x128@2x.png` → `src-tauri/icons/128x128@2x.png`
- `icons/icon.ico` → `src-tauri/icons/icon.ico`

`productName`, `version`, `identifier`, `nsis`, `webviewInstallMode`, `csp`, and `.github/workflows/windows-release.yml` remain completely unchanged.

---

## 6. Known Limitations & Pending Verification
- **Windows visual verification pending:** Real Windows 10/11 EXE embedding, Explorer icons (small/medium/large/extra-large), Start Menu/Taskbar rendering (especially dark-mode taskbar contrast for `#182028`–`#384858`), Alt-Tab, and NSIS installer icon verification cannot be executed in this Linux environment.
- **Rust compilation pending:** `cargo`/`rustc` are unavailable in this environment; no native Tauri bundle build was run.
- **Deferred to later Part 19 phases:** `src/components/BrandMark.tsx` replacement, wordmark integration, dark-background light/badge icon variant (if desired after Windows review), and optional browser dev favicon.
