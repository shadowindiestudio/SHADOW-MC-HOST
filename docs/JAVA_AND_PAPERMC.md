# SHADOW MC HOST — Java & PaperMC Guide

SHADOW MC HOST currently supports **PaperMC** for Minecraft Java Edition. Modded servers (Forge, Fabric, NeoForge) are outside V1 scope.

---

## 1. Java Runtime Requirements

Minecraft Java Edition requires a matching Java runtime (JRE/JDK) version. **Java Runtime** scans your PC read-only across:
- `JAVA_HOME`
- System `PATH`
- Standard Windows installation folders

For every executable discovered, the backend validates that it actually runs and inspects its reported version and vendor.

---

## 2. Java Version Compatibility Rules

Verified directly from `src-tauri/src/java_compatibility.rs`:

| PaperMC Version Range | Documented Recommended Java |
| --- | --- |
| `1.7.10 – 1.11` | Java `8` |
| `1.12 – 1.16.4` | Java `11` |
| `1.16.5` | Java `16` |
| `1.17 – 1.19` | Java `17` |
| `1.20 – 1.21` | Java `21` |
| `26.x` | Java `25` |

Each assessment reports one of four clear statuses:
- **Compatible** — executable is valid and meets/matches the required Java version
- **Incompatible** — executable works, but its major version does not meet requirements
- **Unknown** — version metadata could not be confirmed automatically
- **Executable Invalid** — the file failed validation and cannot be safely used

---

## 3. Runtime Selection & Optional Guided Install

- You can select any valid compatible Java executable per server instance.
- If you lack a compatible runtime, SHADOW MC HOST offers an **optional guided install** of **Eclipse Temurin JRE** using the official Adoptium API:
  - API endpoint: `https://api.adoptium.net/v3/assets/latest/{major}/hotspot?architecture={arch}&image_type=jre&os=windows&vendor=eclipse`
  - Approved download hosts: `api.adoptium.net`, `github.com`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`, `github-releases.githubusercontent.com`
- Nothing is downloaded until you **explicitly confirm** the installation dialog.
- Progress can be monitored or cancelled safely.
- SHADOW MC HOST does **not** overwrite your system `PATH` or `JAVA_HOME`.

---

## 4. PaperMC Discovery & Download Verification

In **PaperMC Versions**:
- Version and build lists are fetched exclusively over HTTPS from PaperMC's official API:
  - `https://fill.papermc.io/v3`
- Server JAR downloads are restricted to PaperMC's approved HTTPS download hosts (`fill-data.papermc.io`).
- Rejects insecure HTTP links, unexpected hosts, URLs with embedded credentials, or non-standard ports.
- Every downloaded server JAR is **verified against its published SHA-256 hash** and bounded to a safe maximum file size (`250 MiB`).

---

## 5. Common Installation Failures

| Symptom | Possible Cause | Safe Resolution |
| --- | --- | --- |
| No Java installations detected | Java is not installed, or installed in a non-standard folder | Use the optional guided Eclipse Temurin JRE install or install Temurin manually from `https://adoptium.net/temurin/releases/?os=windows&arch=x64`, then re-scan |
| Java marked `Incompatible` | Older/newer Java major version than PaperMC requires | Select or install the recommended Java version shown in the table above |
| PaperMC version list fails to load | Offline PC, DNS issue, firewall, or temporary PaperMC API outage | Check internet access and try refreshing later |
| PaperMC JAR fails integrity check | Interrupted download or mismatched checksum | Delete the partial download / retry cleanly; never bypass SHA-256 verification |
| Guided Java download cancelled or blocked | Network interruption or corporate/antivirus HTTPS inspection | Check connectivity, ensure the approved hosts above are reachable, and retry |
