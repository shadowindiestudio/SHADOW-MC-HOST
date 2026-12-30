# SHADOW MC HOST — Networking Guide

Open **Connectivity Assistant** in the left sidebar and select a server instance. This module is **strictly read-only** — it helps you understand how players connect to your local server without silently modifying your PC or router.

> **Important honesty note:** SHADOW MC HOST does **not** automatically configure routers, enable UPnP, edit Windows Firewall rules, install VPN software, or join private networks.

---

## 1. What Connectivity Assistant Checks (Read-Only)

For the selected server instance, Connectivity Assistant inspects:
- `server-port` (default `25565`) and `server-ip` bind address classification from `server.properties`
- Local private LAN IPv4 addresses (parsed from Windows `ipconfig`)
- Local listening port status (parsed from Windows `netstat`)
- Whether **Tailscale** or **ZeroTier** appears to be installed/connected (read-only status detection only)

Subprocess checks run with a strict timeout (`2s`) and bounded output capture (`256 KB`).

---

## 2. Same-Network LAN Hosting (Home Wi-Fi / Ethernet)

Best for playing with family or friends on the **same home network**:
1. Start your PaperMC server in SHADOW MC HOST.
2. Open **Connectivity Assistant** and check your local private LAN IPv4 address and configured port (default `25565`).
3. Confirm the server shows as listening on the expected port.
4. On another PC on the same network, connect to `<LAN-IP>:<port>` (or just `<LAN-IP>` if using default port `25565`).
5. On the same PC hosting the server, connect to `localhost:<port>`.

If another PC on the same Wi-Fi cannot connect, Windows Firewall may be blocking inbound connections to `java.exe` or your server port (check firewall rules yourself — SHADOW MC HOST never alters them automatically).

---

## 3. Optional Private Network Tools (Friends Over the Internet)

To play with friends remotely **without** opening router ports to the entire public internet, you may optionally choose a private virtual network tool yourself:

- **Tailscale** (reference links shown in-app):
  - Download: `https://tailscale.com/download`
  - Docs: `https://tailscale.com/kb`
- **ZeroTier** (reference links shown in-app):
  - Download: `https://www.zerotier.com/download/`
  - Docs: `https://docs.zerotier.com/`

**Clarification:** SHADOW MC HOST does **not** bundle, download, install, start, authenticate, or automatically join Tailscale or ZeroTier networks. You manage your account and invited devices directly inside those tools.

---

## 4. Direct Public Exposure Risks

Exposing port `25565` directly to the public internet (via manual router port forwarding) carries real risks:
- Anyone on the internet can discover and attempt to connect to your home IP address.
- Unwanted bots, griefers, or DDoS traffic can target your home connection.
- Always keep `online-mode=true` and consider enabling `white-list=true` before sharing a server address outside your trusted group.

---

## 5. Firewall Considerations

Windows Defender Firewall commonly prompts the first time `java.exe` opens a listening port.
- Allow **Private networks** for home LAN play.
- Avoid allowing **Public networks** unless you explicitly understand the risk.
- Make sure any manual rule allows TCP traffic on your configured `server-port` (default `25565`).

---

## 6. Connectivity Troubleshooting

| Symptom | Possible Cause | Safe Resolution |
| --- | --- | --- |
| Port not shown as listening | Server is stopped, still starting, or failed to bind | Check **Server Console** for startup completion or port-conflict errors |
| Works on `localhost` but not LAN | Windows Firewall blocking `java.exe`/port, or `server-ip` bound to `127.0.0.1` | Check `server-ip` in **Server Configuration** (usually blank for all interfaces) and inspect Windows Firewall Private-network rule |
| Tailscale / ZeroTier not detected | Not installed, stopped, or CLI unavailable | Verify the tool is installed, signed in, and running — SHADOW MC HOST only reads status |
| Friends outside home cannot join via LAN IP | Private LAN IP (`192.168.x.x` / `10.x.x.x`) is not reachable over the internet | Use a private network tool (Tailscale/ZeroTier) or understand the risks before considering router port forwarding |
