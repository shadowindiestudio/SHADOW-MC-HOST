# SHADOW MC HOST — Server Configuration

Open **Server Configuration** in the left sidebar and select an instance. This module combines `server.properties` management, configuration backups, and JVM startup settings in one place.

If you attempt to leave the screen with unsaved edits, SHADOW MC HOST warns you before discarding your draft.

---

## 1. Sub-Tabs Overview

**Server Configuration** provides four sub-tabs:
1. **Beginner Settings** — guided controls for common gameplay, world, and networking properties
2. **Advanced Properties** — searchable key/value editor for `server.properties`
3. **Backups** — automatic `server.properties` backup history and one-click restore
4. **Startup & JVM Settings** — Java memory allocation (`MiB`) and JVM flag presets

---

## 2. `server.properties` Editing

### Beginner Settings (Guided)
Recommended for everyday changes (such as MOTD, port, max players, difficulty, game mode, whitelist toggle, and similar common settings). Inputs use clear labels and validate values before saving.

### Advanced Properties
Displays all recognized and existing `server.properties` keys with a live search filter so experienced administrators can inspect or adjust values directly.

- Keys like `enable-rcon` (default `false`) and `rcon.port` may appear in `server.properties`, because they are standard Minecraft server keys. However, SHADOW MC HOST does **not** connect via RCON in V1 — it controls live servers via stdin/stdout.
- Secrets such as `rcon.password` are automatically redacted from error/diagnostic messages if present in raw failure text.

### Validation & Safe Editing
- Port numbers (`server-port`, `rcon.port`, `query.port`) are validated in range `1–65535`.
- Boolean and numeric fields are checked before writing to disk.
- Saving validates the instance directory chain against symlinks/reparse points and writes safely.
- **Note (`S08-005`):** On Windows NTFS, the two-step file-replacement fallback is not guaranteed crash-atomic during sudden power loss, though failed rollbacks preserve the original file as a `.rollback.*.bak` sibling and escalate to recovery. See [Known Issues](KNOWN_ISSUES.md).

---

## 3. Configuration Backups & Restore

When you save `server.properties`, SHADOW MC HOST records automatic configuration backups separate from full world backups. Open the **Backups** sub-tab inside **Server Configuration** to list prior `server.properties` snapshots and restore one if a change breaks startup.

For full world + configuration backups, use **Backups & Restoration** in the main sidebar (see [Backup & Restore Guide](BACKUP_AND_RESTORE.md)).

---

## 4. Startup & JVM Settings

Open the **Startup & JVM Settings** sub-tab to control how PaperMC starts:

### Memory Configuration
- **Minimum memory (`-Xms`)** and **Maximum memory (`-Xmx`)** are configured in `MiB`.
- Default new-instance range in Application Settings: **`1024 MiB` min / `2048 MiB` max** (configurable between `512 MiB` and `65,536 MiB`).
- Leave plenty of free RAM for Windows and your Minecraft client if you play on the same PC (for example, on an 8 GB PC, avoid assigning more than `2048–3072 MiB` to a local server).

### JVM Flag Presets
The backend supports three explicit presets:
1. **Conservative (Default)** — minimal, safe startup flags
2. **Balanced (Standard G1GC)** — enables `-XX:+UseG1GC` with balanced garbage collection behavior
3. **Advanced / Custom** — allows custom JVM arguments within strict validation limits:
   - Max **`24`** custom JVM arguments
   - Max **`128`** characters per argument
   - Max **`1,536`** total characters

Invalid or unsafe argument shapes are rejected before launch.

### Applying Changes
Changes to `server.properties` or Startup & JVM Settings apply on the **next server start** (restart the server cleanly if it is currently running).
