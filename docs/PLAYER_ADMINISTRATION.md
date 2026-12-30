# SHADOW MC HOST — Player Administration

Open **Player Management** in the left sidebar and select a server instance. This module lets you inspect online players and manage whitelist, operators, kicks, and bans safely — without needing an active RCON connection.

---

## 1. How Player Actions Work (Live vs. Offline)

- **When the server is running:** SHADOW MC HOST sends validated commands to PaperMC over **stdin** (and reports command feedback honestly).
- **When the server is stopped:** Whitelist, operator, and ban edits update the server's JSON permission files directly (`whitelist.json`, `ops.json`, `banned-players.json`) after validating the directory chain against symlinks/reparse points and saving a safety backup (`<stem>-<timestamp>-<seq>.bak.json`).
- **No active RCON client:** SHADOW MC HOST does **not** enable or connect via RCON in V1.

---

## 2. Online Players

When a server instance is running, use the online player query to check who is currently connected. Statuses clearly distinguish live online presence from historical local records.

You can **kick** an online player with an optional validated reason.

---

## 3. Whitelist Management (`whitelist.json`)

Manage which players are allowed to join when `white-list=true` is enabled in `server.properties`:
- Add players to the whitelist
- Remove players from the whitelist
- Review entries loaded from `whitelist.json`

*Note:* Changing `white-list` itself (on/off) is handled in **Server Configuration**.

---

## 4. Operator Management (`ops.json`)

Grant or revoke server operator (admin) permissions:
- Add an operator (writes/sends op action)
- Remove an operator (writes/sends deop action)
- Inspect current operator entries in `ops.json`

Only grant operator status to people you fully trust, since operators can run administrative Minecraft commands.

---

## 5. Bans & Unbans (`banned-players.json`)

- Ban a player (with an optional reason)
- Unban / pardon a previously banned player
- Inspect current banned player records in `banned-players.json`

---

## 6. UUID & Local Player Identity Handling

- Player names, UUIDs, and optional action reasons are validated by the Rust backend before any command or file write runs.
- Historical identity mappings come from local `usercache.json` and bounded tails of recent server logs — the UI clearly labels historical records as **not live presence**.
- Permission files (`whitelist.json`, `ops.json`, `banned-players.json`) are validated against non-object malformed entries, symlinks, and directory escapes before modification.

---

## 7. Command Feedback & Safety Limits

Every action reports its actual execution outcome (whether executed via live command or offline JSON edit, or rejected/unknown). If an outcome cannot be confirmed immediately, SHADOW MC HOST reports it honestly rather than displaying a fake success message.
