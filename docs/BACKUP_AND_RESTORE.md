# SHADOW MC HOST — Backup & Restore Guide

Open **Backups & Restoration** in the left sidebar and select a server instance. Backups protect your Minecraft worlds, configurations, and player permission files inside local, checksum-verified storage.

---

## 1. Manual Backups

Click to create a backup of the selected server instance whenever you want a safe snapshot (for example, before upgrading PaperMC, changing configurations, or inviting new players).

- Each backup creates a **manifest** containing file entries and **SHA-256** checksums.
- Safety bounds protect low-spec PCs and prevent runaway archives:
  - Max `100,000` files per backup
  - Max `2 MiB` manifest size
  - Max `64`-character backup ID / label
  - Max `240`-character relative path length
- Cross-module operation locking prevents conflicting backup and restore operations from running simultaneously on the same instance.

---

## 2. Automatic & Scheduled Backups

SHADOW MC HOST supports **application-based scheduled backups** configured per instance inside **Backups & Restoration**:
- **Enable/disable schedule** (`schedule_enabled`, default `false`)
- **Frequency:** Daily (and supported frequency options in the UI)
- **Preferred time:** Hour and minute (**UTC clock time**)

> **Important limitation (verified from `src-tauri/src/backups.rs`):**
> Application-based scheduling runs **ONLY while SHADOW MC HOST stays open** and uses **UTC clock time**.
> - No Windows service, startup registry entry, or background daemon is installed.
> - Scheduled backups **never** stop a running server silently.

---

## 3. Backup Locations & Retention

- Backups are stored inside the managed instance directory under:
  ```text
  %APPDATA%\com.shadowmchost.desktop\instances\<instance-id>\backups\
  ```
- **Retention:** Default keep count is **`10`** backups (configurable up to **`100`**).
- SHADOW MC HOST also does **not** currently expose automatic free disk-space pre-checks (`disk_space_check_supported: false`), so periodically confirm your drive has enough free space for world archives.

---

## 4. Backup Verification

Select any backup to inspect its details or run **Verify Backup**. Verification recalculates file SHA-256 digests and compares them against the recorded manifest to confirm nothing is missing or corrupted.

Never rely on an unverified backup before a risky change or OS reinstall.

---

## 5. Safe Restore Workflow & Recovery Status

Restoring a backup replaces files inside the selected instance's server folder:
1. **Stop the server** first so active world files are closed safely.
2. Open the backup details/preview and **verify** the backup before restoring.
3. Confirm the restore operation explicitly.
4. Directory restoration uses a **journaled staging and rollback workflow** so interrupted restores record recovery state instead of silently losing your existing world.
5. If a previous restore was interrupted (e.g., power loss or crash), open **Backups & Restoration** to view the **Recovery Status** panel and follow its guidance before starting the server.

---

## 6. Known Data-Safety Limitation (`S08-005`)

Individual file replacements (such as metadata/config writes via `replace_regular_file_safely` and backup metadata writes) fall back to a two-step rename on Windows NTFS when direct atomic overwrite is unavailable. If power fails mid-swap, the original file is preserved as a `.rollback.*.bak` sibling and flagged as `RECOVERY_REQUIRED` rather than silently discarded. See [Known Issues](KNOWN_ISSUES.md).

---

## 7. Failure Handling

| Symptom | Possible Cause | Safe Resolution |
| --- | --- | --- |
| Backup fails with `STATE_CONFLICT` | Another backup or restore operation is already active | Wait for the active operation to finish and retry |
| Verification reports `INTEGRITY_ERROR` | Backup file was altered, truncated, or corrupted on disk | Do **not** restore the corrupted backup; choose another verified snapshot |
| Backup/restore asks for `RECOVERY_REQUIRED` | Previous file replacement or restore was interrupted | Read the exact recovery notice, inspect the preserved rollback file/backup, and avoid deleting files blindly |
| Scheduled backup did not run | App was closed at the scheduled UTC time, or server was running | Keep SHADOW MC HOST open at the scheduled UTC time or take a manual backup |
| Disk runs low | Large world backups accumulating | Lower retention count or remove old verified backups after copying an external archive elsewhere |
