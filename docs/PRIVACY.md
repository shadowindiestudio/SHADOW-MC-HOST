# SHADOW MC HOST — Privacy Statement (Technical Data Behavior)

This document describes the **actual verified data behavior** of SHADOW MC HOST (`v0.1.0`) based on the repository source code. It is not a legal privacy policy drafted by counsel.

---

## 1. Summary

- **Telemetry & analytics:** **None.** Verified absence of telemetry, analytics, crash-reporting SDKs (no Sentry, PostHog, Mixpanel, or GA4), or background usage tracking in both `src/` and `src-tauri/src/`.
- **Accounts & cloud sync:** **None.** There is no sign-up, login, cloud database, or remote server storing your data.
- **Local-only storage:** All user and server data stays inside your Windows user profile directory.

---

## 2. Local Data Stored on Your PC

Everything SHADOW MC HOST stores lives under:

```text
%APPDATA%\com.shadowmchost.desktop\
├── profile\        # Display name (2–32 chars), avatar ID, onboarding state (local-profile.json)
├── settings\       # UI preferences, default screen, default memory limits (app-settings.json)
├── instances\      # PaperMC server folders, worlds, JARs, eula.txt, server.properties,
│                   # whitelist/ops/banned-players/usercache JSONs, logs, backups, manifests
└── modules\        # Optional read-only module.json metadata manifests
```

Removing the application binary via Windows Settings does **not** automatically delete this folder. You control and can delete it manually anytime.

---

## 3. Logs

Minecraft server logs (inside each instance's `server/logs/` folder) contain whatever PaperMC logs during gameplay (such as player usernames, chat/command activity, and IP addresses of connecting Minecraft clients). These logs remain strictly on your PC and are never uploaded by SHADOW MC HOST.

---

## 4. External Network Requests (Verified from Rust Source)

SHADOW MC HOST only makes outbound HTTPS requests when you trigger features that require them:

| Feature | Destination | Data Sent |
| --- | --- | --- |
| PaperMC version/build discovery & JAR download | `https://fill.papermc.io/v3` and `fill-data.papermc.io` | Standard HTTPS request + User-Agent identifying `SHADOW MC HOST` |
| Optional guided Java installation *(only after explicit user confirmation)* | `https://api.adoptium.net/v3/...` and GitHub release hosts (`github.com`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`, `github-releases.githubusercontent.com`) | OS/architecture/major Java version requested + User-Agent |
| WebView2 missing during NSIS install *(installer only)* | Microsoft WebView2 Evergreen Bootstrapper | Handled by Tauri/Microsoft installer when WebView2 is absent |

### External Reference Links (Opened Only If You Click Them)
The app shows documentation/download links for Microsoft WebView2, Minecraft EULA (`https://aka.ms/MinecraftEULA`), Eclipse Temurin (`https://adoptium.net/...`), Tailscale (`https://tailscale.com/...`), and ZeroTier (`https://www.zerotier.com/...`). SHADOW MC HOST does **not** send background requests to these sites.

---

## 5. What Is Not Collected (Verified)

Based on inspection of the current codebase:
- No email addresses, passwords, or payment details
- No hardware fingerprinting or advertising identifiers
- No Minecraft/Microsoft account credentials
- No server world files, player lists, or logs uploaded off your PC
- No hidden background analytics pings
- No automatic update check beacons in V1

---

## 6. Third-Party Services & Minecraft Itself

When you run a PaperMC server, **PaperMC itself** (and any Minecraft players connecting to it) follows Mojang/Microsoft's Minecraft EULA and PaperMC's own behavior (for example, verifying player sessions when `online-mode=true`). Those connections happen between the PaperMC Java process and Mojang/players, not through SHADOW MC HOST cloud servers.
