# PG Explorer

PrintSmith MIS explorer: natural-language questions, read-only SQL, charts, alerts, canned reports, PrintSmith manuals (RAG), and an optional MCP server.

## Preferred production launch (this shop)

LAN workbench **without Electron**. Serves the UI and API. Listen address comes from `config/local.json` (defaults: **0.0.0.0:3000**, advertised as `printsmith.copyquik.com`).

```bat
cd C:\pgexplorer
npm install
npm run build
npm start
```

Open http://printsmith.copyquik.com:3000 (or http://192.168.1.8:3000).

`npm start` is `node server/index.js`. On Windows do **not** use `NODE_ENV=production npm start` — that Unix env syntax fails in cmd/PowerShell. `npm start` after `npm run build` is enough; the UI is the `dist/` folder.

### Windows auto-start (app + Ollama) — use this on the shop PC

This is the durable way to run production. It survives reboot, a closed terminal, and Ollama dying after idle. Do **not** leave a manual `npm start` / `node server/index.js` running at the same time.

1. Rebuild the UI if you just pulled or changed the front end: `npm run build`
2. Stop any manual server on port 3000 (Task Manager → `node`, or close that terminal).
3. Open **PowerShell as Administrator**, `cd C:\pgexplorer`, then:

```bat
npm run windows:install
```

That registers two restart-on-failure scheduled tasks (start at boot, restart after 1 minute if they crash):

| Task | What it runs |
|---|---|
| `PGExplorer` | `node server\index.js` as SYSTEM, cwd `C:\pgexplorer`, port **3000** |
| `PGExplorer-Ollama` | `ollama serve` (or turns an existing Ollama Windows service to Automatic + restart) |

4. Check they are up:

```bat
npm run windows:status
```

You want `PGExplorer` and Ollama running, port **3000** and **11434** listening. Then open http://printsmith.copyquik.com:3000

```bat
npm run windows:uninstall
```

removes our scheduled tasks (it does not uninstall the official Ollama app).

Logs: `logs/pgexplorer.log` (gitignored).

If Ask shows **Ollama offline**, either the Ollama task is down (`npm run windows:status`) or something else is bound to 11434. Re-run `npm run windows:install` from an elevated prompt after Ollama is installed.

## What not to launch for the shop UI

| Command | Use |
|---|---|
| `npm start` | **Preferred.** LAN UI + API on port 3000 |
| `npm run windows:install` | Same process, as a boot task with auto-restart |
| `npm run service` | **MCP-only.** JSON/MCP, no HTML. Do not use this as the shop website |
| `npm run start:app` / Electron | Optional desktop window. Not how the LAN server runs |
| `npm run dev:web` | Development only (Vite :5173 + API :3000) |

## Prerequisites

- Node 20+
- PrintSmith PostgreSQL **9.3** (queries avoid `FILTER` / `jsonb`)
- [Ollama](https://ollama.com) for local models, **or** an OpenAI-compatible API

Default database (change in **Configuration**):

| Field | Default |
|---|---|
| Host | `localhost` |
| Port | `5432` |
| Database | `printsmith_db` |
| User / password | `printsmith` / `printsmith` |

Production dumps are **not** in git. Use the **Backup** panel to snapshot live PrintSmith onto this machine.

## Development

```bash
npm install
npm test
npm run dev:web          # API :3000 + UI :5173
```

Open http://127.0.0.1:5173 (Vite proxies `/api` to :3000). The PrintSmith map is baked in — go straight to **Ask**. Default local model is **phi4-mini**.

`npm run dev` is the same plus an Electron window.

## Ask modes

- **Ask the shop data** (default) — SQL against PrintSmith.
- **Ask a PrintSmith question** (checkbox) — answers from `documents/*.pdf` only, no queries.

## MCP-only process

Separate from the LAN UI. JSON and MCP only — no HTML.

```bash
npm run service
```

- Uses `config` `service.host` / `service.port` (also 3000 by default; do not run this at the same time as `npm start`)
- MCP: `POST /mcp` (spec `2026-07-28`)

## Packaged apps

```bash
npm run dist:win          # Windows NSIS / zip (build on Windows)
npm run dist:mac          # macOS dmg / zip (build on a Mac)
```

## Tests

```bash
npm test           # unit + MCP protocol (no DB required)
npm run smoke      # live demo SQL against the connected database
```

See [UAT.md](UAT.md) for the acceptance script.
