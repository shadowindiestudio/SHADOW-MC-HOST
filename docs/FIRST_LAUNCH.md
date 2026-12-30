# SHADOW MC HOST — First Launch Guide

This guide walks you through your very first launch of SHADOW MC HOST — from opening the window to starting your first PaperMC Minecraft server.

---

## 1. Initial Startup

When you launch **SHADOW MC HOST** from the Start Menu:
1. A brief startup loading screen displays the official **SHADOW MC HOST** wordmark while the local profile and settings are loaded from `%APPDATA%\com.shadowmchost.desktop\`.
2. If you have not completed onboarding yet, the **First-Launch Onboarding Flow** opens automatically.
3. Returning users skip onboarding and land on their configured **Default Launch Section** (default: **Dashboard**).

---

## 2. Local Profile Setup

SHADOW MC HOST does **not** require a cloud account, email address, password, or Minecraft login to manage your local servers.

1. Enter a **local display name** (`2–32` characters).
2. Choose one of the built-in profile avatars (`Box`, `Terminal`, `Shield`, `Server`, `Compass`, or `Layers`).
3. Your profile is stored locally at:
   ```text
   %APPDATA%\com.shadowmchost.desktop\profile\local-profile.json
   ```
   No profile data is uploaded anywhere.

---

## 3. Java Prerequisite Detection

During onboarding (or anytime in **Java Runtime**), SHADOW MC HOST performs a read-only scan of:
- `JAVA_HOME`
- System `PATH`
- Standard Windows Java installation folders

Each detected executable is validated and shown with its version, vendor, and compatibility status.

- If a compatible Java runtime is already installed, select it and continue.
- If no compatible Java runtime is found, you can either install Java yourself or use the optional guided installer below.

---

## 4. Optional Guided Java Installation

When Java is missing or incompatible for your chosen PaperMC version:
1. Review the offered **Eclipse Temurin JRE** option fetched from the official Adoptium API (`https://api.adoptium.net/v3/assets/...`).
2. Confirm explicitly before any download begins — SHADOW MC HOST never silently installs Java or modifies `PATH` / `JAVA_HOME`.
3. Downloaded archives are verified against their SHA-256 digest before extraction.
4. Once complete, the installed runtime appears in **Java Runtime** ready for selection.

For full Java compatibility rules, see [Java & PaperMC Guide](JAVA_AND_PAPERMC.md).

---

## 5. Selecting Java & Creating Your First Server Instance

1. Open **Server Instances**.
2. Click to create a new PaperMC server instance.
3. Choose:
   - An instance name
   - A PaperMC Minecraft version and build (compatibility against your selected Java runtime is checked automatically)
   - Your Java runtime
   - Memory allocation (`min` / `max` in `MiB`; app defaults for new instances are `1024 MiB` min / `2048 MiB` max)
4. Download the PaperMC server JAR. SHADOW MC HOST verifies the download against PaperMC's published **SHA-256** checksum before accepting the file.

---

## 6. Explicit Minecraft EULA Consent

Before any PaperMC server can start for the first time, Minecraft requires you to accept the **Minecraft EULA** (`https://aka.ms/MinecraftEULA`).

- SHADOW MC HOST **never** accepts the EULA automatically.
- You must read the link and explicitly check the EULA acceptance box inside the instance workflow.
- The backend refuses to proceed if the acceptance box is unchecked or while the PaperMC JAR is still downloading.

---

## 7. Starting Your First Server

1. After the JAR finishes downloading and the EULA is accepted, start the instance from **Server Instances** (or the lifecycle panel).
2. Switch to **Server Console** to watch PaperMC initialize the world and confirm it reaches ready state.
3. On first startup, PaperMC generates default server files (including `server.properties`, `whitelist.json`, `ops.json`, `banned-players.json`, and world folders) inside the instance folder.
4. When finished playing, always use **Stop** first for a clean save. Reserve **Force Stop** for frozen processes.

Next steps:
- Customize gameplay and memory in [Server Configuration](SERVER_CONFIGURATION.md).
- Connect friends safely with [Networking Guide](NETWORKING_GUIDE.md).
- Create your first verified backup in [Backup & Restore Guide](BACKUP_AND_RESTORE.md).
