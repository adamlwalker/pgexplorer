# PG Explorer

PrintSmith MIS explorer: natural-language questions, read-only SQL, charts, alerts, canned reports, and an MCP server.

The folder used to be `pqexplorer`. The product name is now **PG Explorer**.

## Prerequisites

- Node 20+
- Docker (optional local Postgres) or a reachable PrintSmith database
- [Ollama](https://ollama.com) for local models, **or** an OpenAI-compatible API
- Electron is optional (browser works)

Default database settings (change them in **Configuration**):

| Field | Default |
|---|---|
| Host | `localhost` |
| Port | `5432` |
| Database | `printsmith_db` |
| User / password | `printsmith` / `printsmith` |

The live shop database is **PostgreSQL 9.3**. Queries are written for that version (no `FILTER`, no `jsonb`).

Production dumps are **not** in git or installers. Use the **Backup** panel to snapshot live PrintSmith onto this machine and restore it to local Docker (`127.0.0.1:5433` / `printsmith_local`). The sidebar shows how far that copy lags live.

## Development (Mac or Windows)

```bash
docker compose -f docker_compose.yml up -d   # only if you use the bundled backup
npm install
npm test
npm run dev:web          # API :8080 + UI :5173
# or
npm run dev              # same + Electron window
```

Open http://127.0.0.1:5173 (or `http://<this-machine>:5173` from another PC on the LAN)

First run: confirm **Configuration** (DB is already `127.0.0.1:5432` / `printsmith_db` / `printsmith`). The PrintSmith map is baked in — go straight to **Ask**. Default local model is **phi4-mini**.

Dev UI binds on all interfaces (`http://<this-machine>:5173`) so other PCs on the LAN can use it. Production is `0.0.0.0:8080` (in-house: `printsmith.copyquik.com:8080`).

## Production (from source)

```bash
npm install
npm run build
NODE_ENV=production npm start
```

Serves the UI and API on `0.0.0.0:8080` by default (in-house: `printsmith.copyquik.com:8080`). Electron:

```bash
npm run start:app
```

## Headless / MCP service

Separate process. JSON and MCP only — no HTML.

```bash
npm run service
```

- Listen defaults: `192.168.1.8:8080` (bound on `0.0.0.0` when that host is set)
- MCP endpoint: `POST /mcp` (spec `2026-07-28`, Streamable HTTP, JSON-RPC)
- Discover: `GET /mcp`

If you launch the desktop client while the service is running, you only get Configuration plus **Stop headless mode**.

## Packaged apps

```bash
# macOS Tahoe (on a Mac)
npm run dist:mac          # release/PG Explorer-*.dmg and .zip

# Windows 11 (run on Windows, or use a Windows CI agent)
npm run dist:win          # release/*.exe (NSIS) and .zip
```

Cross-compiling Windows from macOS is not reliable. Build Windows on Windows 11.

After install, the app expects Node-less runtime with the bundled server. Keep Ollama installed on the machine if you use local models.

## Tests

```bash
npm test           # unit + MCP protocol (no DB required)
npm run smoke      # live demo SQL against the connected database
```

See [UAT.md](UAT.md) for the printable acceptance script, including Windows/Mac edge cases.

See [implementation.md](implementation.md) for what shipped.
