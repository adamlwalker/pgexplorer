# Implementation

Written against `changes.md` and the earlier SRS. Product name: **PG Explorer** (repo folder `pgexplorer`, formerly `pqexplorer`).

## Already in place before this pass

- Electron + Vite + React workbench
- Schema discovery and explorer
- Domain-mapping interview with PrintSmith defaults (retired — mapping is now baked in)
- NL → SQL via Ollama, read-only guard, SQL preview
- Demo intents: $400 / 30-day customers + invoices; 12-month Sales / Postage / Outside Sales
- Vega-Lite charts (timezone-safe month labels, full-width chart, SQL underneath)
- Export: Excel, PDF, CSV, JSON, chart PNG
- Insight summaries

## Added for `changes.md`

### Configuration screen

- PostgreSQL host, port, database, user, password
- Defaults: `localhost:5432` / `printsmith_db` / `printsmith` / `printsmith`  
  (`changes.md` wrote “printmith”; treated as a typo for `printsmith`. Change the password in Configuration if yours is different.)
- Test connection
- LLM provider: local Ollama **or** external OpenAI-compatible (disables local)
- Temperature + context window
- Network listen host/port, advertise host (`printsmith.copyquik.com`), serve-UI toggle (on by default)
- LAN listen host/port (`0.0.0.0:3000`, advertised `printsmith.copyquik.com`)
- Auth: none, basic (single user), single-tenant Entra ID (tenant, client, secret, redirect)

### Ollama

- Start / stop daemon
- Install from model name or `https://ollama.com/library/...` URL
- Remove installed models
- Selecting an external OpenAI-compatible LLM skips Ollama for chat

### Current date tracking

- Health payload includes `now` and `localDate`
- Sidebar shows today’s date
- SQL planner prompt includes the server clock so “past 30 days” is unambiguous
- SQL still uses `CURRENT_DATE` / `NOW()`

### MCP server (2026-07-28)

- Streamable HTTP at `POST /mcp`
- `initialize`, `ping`, `tools/list`, `tools/call`
- Tools: `ask_data`, `run_sql`, `list_schema`, `get_mapping`, `list_reports`, `run_report`, `list_alerts`, `run_alert`, `server_time`
- Tool results use `resultType: complete`, `content[]`, and `structuredContent`
- Headless mode refuses non-API HTML with JSON only

### Headless / service mode

- `npm run service` or `node server/service.js`
- Lock file `config/service.lock`
- Desktop client detects the lock and shows config + stop button

### Alerts

- Cron (presets + raw expression) via Croner
- Preloaded:
  1. Invoices in the last 24 hours with `takenby` in `counter`, `counter2`, `counter3`
  2. Accounts with `balance90day > 0` unless the name contains `KEYWORD`
- Run now + popup when an alert fires

### Reports (ECharts + Tabulator)

- Projected sales next week (2-year seasonal week + last-3-weeks trend)
- Average days to pay for customers with `timetopay >= 7`, plus balance and contact phone

### Auth

- `none` (default, internal LAN)
- `basic` — HTTP Basic or session cookie
- `entra` — OIDC authorize/callback against a single tenant

### Hardening

- Read-only SQL still enforced
- Auth middleware on API/MCP when enabled
- DB pool rebuilds when connection settings change
- Unit tests for SQL guard, dates, intents, Ollama URL parse, MCP protocol
- Date serialization no longer shifts months across timezones

### Local backup (not shipped)

- Snapshot the live PrintSmith DB with `pg_dump -Fc` (or Dockerized `postgres:16` if client tools are missing)
- Files land in `backups/` on this computer only — `*.backup` / `postgres.backup` are gitignored and excluded from electron-builder
- Deploy starts `pgexplorer-local` on port 5433 and switches the app to that sandbox
- Watermark = latest `invoicebase` created/modified/pickup; UI and sidebar show **how far the local copy lags live**
- Use live / use local without taking a new dump

### Packaging

- `electron-builder` targets: macOS dmg/zip, Windows NSIS/zip
- Build Windows **on** Windows 11

## Tightening pass (web + phi4)

- PrintSmith schema is treated as fixed. `server/printsmith.js` is the catalog the planner sees (core tables + shop glossary + few-shot SQL). No user interview.
- Common questions compile to SQL without calling the model (top customers, 90-day aging, counter tickets, sales by category, open estimates, unpaid / recent invoices, monthly sales).
- Live PrintSmith is **PostgreSQL 9.3.4**. Aggregates use `SUM(CASE WHEN …)` (no `FILTER`), and the session no longer sets `idle_in_transaction_session_timeout`.
- Default Ollama model is `phi4-mini:latest`. Planner prompts stay small enough for that model.
- Web is the primary UI: Vite binds `0.0.0.0`, Ask is the home screen, sidebar shows the LAN advertise URL.
- **Pending list** report: shop Crystal query (`onpendinglist`, invoices only, bill-to `address.name`), grouped by sales rep, overdue wanted dates highlighted.
- Shop reports lifted from i-net Crystal Clear `.rpt` files in `rpt/`: overdue pending, press schedule, stock schedule, pending by category, pending deposits, new customers this month, sales by sales rep.
- LLM catalog now includes the work-order job tree (`parentinvoice_id` / `parentjob_id`), real-charge flags (`fromaccount/frompress/fromstock <> -1`), deposits, press/stock schedules, and walk-in handling.
- Domain page is now a read-only map of shop words → tables.

## Not claimed as done

- Visual schema graph (list + FKs exist)
- First-class heatmap
- Query cancel mid-flight
- Signed Apple notarization / Windows Authenticode
- Full Entra group/role mapping (single-tenant login only)
