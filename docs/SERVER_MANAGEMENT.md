# SHADOW MC HOST — Server Management

This guide covers creating, organizing, running, monitoring, and troubleshooting local PaperMC Minecraft server instances.

---

## 1. Creating Server Instances

Open **Server Instances** in the sidebar to create a new PaperMC server. Each instance is completely isolated in its own directory and stores:
- Chosen PaperMC version and build metadata
- Assigned Java runtime path
- Startup memory limits and JVM arguments
- Explicit EULA consent status
- Dedicated server files, worlds, logs, and backups

You can update instance settings, open the instance folder in File Explorer, recover damaged metadata (`recover_instance_metadata`), or delete an instance when you no longer need it.

---

## 2. Server Directory Structure

All instances live inside the managed app data directory:

```text
%APPDATA%\com.shadowmchost.desktop\
├── profile\        # Local profile & onboarding state (local-profile.json)
├── settings\       # Application-wide preferences (app-settings.json)
├── modules\        # Read-only extension manifest scaffolding (module.json)
└── instances\
    └── <instance-id>\
        ├── instance.json        # Instance metadata
        ├── server-state.json    # Server lifecycle state
        ├── backups\             # Verified backup archives & manifests
        └── server\              # PaperMC server JAR, eula.txt, server.properties,
                                 # world folders, logs, whitelist/ops/ban JSON files
```

Every path operation is validated by the Rust backend so instances cannot escape their managed directory boundary.

---

## 3. Starting, Stopping & Process Supervision

- **Start:** Launches the assigned Java executable with your configured memory (`-Xms`/`-Xmx`) and JVM arguments inside the instance's `server/` directory. Maximum allowed PaperMC JAR size is validated (`250 MiB` cap).
- **Graceful Stop:** Sends a clean stop command to PaperMC via stdin so worlds save properly before the process exits.
- **Force Stop:** Available only with explicit confirmation if a server becomes unresponsive. Force-stopping may risk unsaved chunk changes, so always try **Stop** first.
- **App Exit Supervision:** When SHADOW MC HOST closes (`RunEvent::Exit`), `ServerProcessManager::shutdown_all_on_exit()` runs to shut down managed server processes cleanly and avoid orphaned `java.exe` processes.

---

## 4. Readiness Detection & Server Status

The backend monitors the managed server process and stdout/stderr output to report accurate lifecycle status (stopped, starting, running/ready, stopping, or failed). It does not report a server as ready until actual process/log indicators confirm startup progressed safely.

If a server exits unexpectedly, its state updates honestly instead of pretending it is still running.

---

## 5. Live Server Console & Historical Logs

Open **Server Console** for the selected instance:

- **Live output:** Streams stdout/stderr with ANSI color formatting.
- **Bounded memory limits (for low-spec PCs):**
  - Up to `1,000` live console lines retained in memory
  - Max `2,000` characters (`4 KB`) per line
- **Controls:** Search console output, pause/resume auto-scroll, and clear the display (clearing the UI does **not** delete server log files on disk).
- **Command input:** Submit commands directly to the running server's stdin (max `512` characters per command).
- **Historical logs:** Browse up to `200` listed log files and read bounded tails (up to `128 KB` / `500` lines per read) without freezing the app on huge logs.

*Note:* SHADOW MC HOST communicates with PaperMC directly over stdin/stdout. It does **not** use an active RCON client in V1.

---

## 6. Common Server Failures

| Symptom | Likely Cause | Safe Resolution |
| --- | --- | --- |
| Refuses to start before EULA step | `eula.txt` not explicitly accepted | Accept the Minecraft EULA checkbox inside the instance workflow |
| Starts then crashes immediately | Incompatible Java version, corrupt JAR, or invalid memory setting | Check **Server Console** / latest log, confirm Java compatibility in **Java Runtime**, and verify `-Xmx` fits your available PC RAM |
| `Address already in use` / bind failure | Another server or process is already using port `25565` (or your configured port) | Stop the other process or change `server-port` in **Server Configuration** |
| OutOfMemoryError in console | Maximum RAM (`-Xmx`) is too low for players/worlds | Increase max memory in **Server Configuration → Startup & JVM Settings** within your PC's free RAM |
| Damaged instance metadata | Unexpected crash or manual file edit | Use metadata recovery inside **Server Instances** or inspect `instance.json` carefully before making changes |
