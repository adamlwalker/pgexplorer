# PG Explorer — UAT script

Print this and walk it on **macOS Tahoe** and **Windows 11**. Record pass / fail / notes.

Build under test: _______________  
OS: Mac Tahoe / Windows 11  
Date: _______________  
Tester: _______________

## 0. Install

| # | Step | Expected | P/F |
|---|---|---|---|
| 0.1 | Install from `release/` (dmg or NSIS) **or** `npm install && npm run dev:web` | App or browser UI opens | |
| 0.2 | Confirm Configuration defaults | localhost:5432, `printsmith_db`, user `printsmith` | |
| 0.3 | Point DB at a live PrintSmith copy (or Docker `mydb`/`postgres`) and Test connection | Green / “Connected” | |

## 1. Domain and date

| # | Step | Expected | P/F |
|---|---|---|---|
| 1.1 | Open Ask immediately (no Domain interview) | Ask is enabled; Domain page is read-only PrintSmith facts | |
| 1.2 | Sidebar “Today” date | Matches the machine’s local calendar date | |

## 2. Demo questions

| # | Step | Expected | P/F |
|---|---|---|---|
| 2.1 | Chip: customers > $400 last 30 days + invoices | Grouped customers, invoice rows, no crash. SQL source can be `domain-map` (no LLM) | |
| 2.2 | Chip: 12-month Sales / Postage / Outside Sales | Full-width chart | |
| 2.2b | Chip: top 10 customers this year | Bar chart, ranked spend | |
| 2.2c | Chip: 90-day past due | Account aging rows | |
| 2.3 | X-axis months | Real calendar months (Sep 2025, not Aug if the data is September) | |
| 2.4 | SQL block | Under the chart, not beside it | |
| 2.5 | Export Excel, PDF, CSV | Files open; PDF includes table | |

## 2b. Local backup

| # | Step | Expected | P/F |
|---|---|---|---|
| 2b.1 | Backup → Snapshot live | Progress log; new row in snapshots; file only under `backups/` | |
| 2b.2 | Confirm `postgres.backup` / `backups/` not in git status as a new tracked file | Untracked or ignored | |
| 2b.3 | Deploy latest to local | Docker `pgexplorer-local` on 5433; app switches to `printsmith_local` | |
| 2b.4 | Sidebar | Shows `(local)` and a lag vs live (e.g. “4h 12m behind live”) | |
| 2b.5 | Ask a demo question against local | Same shape of results, no writes to live | |
| 2b.6 | Use live | Connection returns to live host; lag line goes away | |

## 3. LLM

| # | Step | Expected | P/F |
|---|---|---|---|
| 3.1 | Ollama panel → Start | Status running | |
| 3.2 | Default model is `phi4-mini` (or select it if several are installed) | Selected | |
| 3.3 | Paste `https://ollama.com/library/qwen2.5-coder` (already installed is fine) | Pull starts or reports already present | |
| 3.4 | Switch Configuration to OpenAI-compatible with a dummy key, Ask a question | Clear error; Ollama not used | |
| 3.5 | Switch back to Ollama | Ask works again | |

## 4. Alerts

| # | Step | Expected | P/F |
|---|---|---|---|
| 4.1 | Alerts → Run “Counter invoices” | Completes; popup if any `takenby` counter/counter2/counter3 in 24h | |
| 4.2 | Run “90 days past due” | Completes; names containing KEYWORD excluded | |
| 4.3 | Change cron to Every 15 minutes, save | Persists after refresh | |

## 5. Reports

| # | Step | Expected | P/F |
|---|---|---|---|
| 5.1 | Projected sales next week | KPIs + ECharts line + Tabulator rows | |
| 5.2 | Average days to pay | Only customers with ≥ 7 days; balance/phone shown | |
| 5.3 | Click **Pending list** | One click. Posted invoices only (no E# estimates). Grouped by sales rep. Past-wanted dates highlighted. | |
| 5.4 | Average days to pay hover | Days, not dollars. Values are calendar days from pickup to final payment over the last 2 years, not `account.timetopay`. | |
| 5.5 | Overdue pending / press / stock / deposits / new customers / sales by rep | Each Crystal-derived report runs without error and matches shop language | |

## 6. Network UI

| # | Step | Expected | P/F |
|---|---|---|---|
| 6.1 | From another machine, open `http://printsmith.copyquik.com:8080` (or the advertise host) | UI loads if serve-UI is on | |
| 6.2 | Turn serve-UI off, restart, retry | UI should not be offered (API/MCP may remain) | |

## 7. Headless MCP

| # | Step | Expected | P/F |
|---|---|---|---|
| 7.1 | `npm run service` | Log shows service + `/mcp` | |
| 7.2 | `GET /mcp` | JSON with protocolVersion `2026-07-28` and tool names | |
| 7.3 | `POST /mcp` `tools/list` | JSON-RPC result, not HTML | |
| 7.4 | `POST /mcp` `tools/call` `server_time` | `structuredContent.now` | |
| 7.5 | Browser GET `/` on the service port | JSON 404, not the SPA | |
| 7.6 | Launch desktop client while service runs | Config only + Stop headless | |
| 7.7 | Stop headless, relaunch client | Full UI returns | |

### Sample MCP list

```json
{"jsonrpc":"2.0","id":1,"method":"tools/list"}
```

## 8. Auth

| # | Step | Expected | P/F |
|---|---|---|---|
| 8.1 | Auth = none | UI works | |
| 8.2 | Auth = basic, set password, restart | Unauthenticated `/api/schema` → 401 | |
| 8.3 | Correct basic user/password | Access restored | |
| 8.4 | Auth = entra with empty tenant | Login route errors clearly (do not block shop if unused) | |

## 9. OS edge cases

| # | Case | What to watch | P/F |
|---|---|---|---|
| 9.1 | Mac Tahoe first launch | Gatekeeper / “app from unidentified developer” — Open Anyway | |
| 9.2 | Mac sleep / wake | Ollama and DB reconnect; Today date still correct | |
| 9.3 | Windows 11 SmartScreen | More info → Run anyway on unsigned NSIS | |
| 9.4 | Windows firewall | Allow Node/Electron on 8080 for LAN UI | |
| 9.5 | Port 8080 already used (IIS, other) | Bind error in log; change port in Configuration | |
| 9.6 | Postgres not running | Test connection fails; UI stays up | |
| 9.7 | Wrong DB name `printsmith_db` vs Docker `mydb` | Connection error until config matches | |
| 9.8 | Empty result set | “0 rows”, no crash, no blank chart error | |
| 9.9 | Huge result (500-row cap) | Table scrolls; Excel still opens | |
| 9.10 | Clock skew / DST | Month axis still labeled with calendar month | |
| 9.11 | External LLM timeout | Error string, not a hung window | |
| 9.12 | Service killed in Task Manager / Activity Monitor | Lock file should clear on next start; desktop not stuck | |
| 9.13 | Two copies of the app | Second bind on 8080 fails — only one listener | |
| 9.14 | `takenby` null vs “Counter ” with spaces | Alert uses `lower(takenby)` exact tokens; extra spaces will miss — note it | |
| 9.15 | Customer named “KEYWORD Widgets” | Must be excluded from 90-day alert | |

## Sign-off

Mac Tahoe: pass / fail  Windows 11: pass / fail  

Notes:
