---

# **Software Requirements Specification (SRS)**
## **MCP‑Driven LLM Data Intelligence Tool with Ollama Orchestration**

---

## **1. Executive Summary**
The MCP LLM Data Intelligence Tool is an internal desktop analytics assistant that connects to an MIS PostgreSQL database, learns its schema, and lets the team explore data, spot trends, and generate charts using plain‑English instructions. The system uses:

- **Electron** for the desktop UI
- **Ollama** to serve local LLM models
- **MCP** for structured agent behavior
- **Vega‑Lite** for chart generation
- **Docker + postgres.backup** for a local test database

This is an internal tool. Latency, polish, and production-hardening are not first-class requirements. Correct, inspectable results matter more than speed.

---

# **2. Product Overview**

## **2.1 Purpose**
Enable natural‑language interaction with complex MIS data. Users can ask:

- “Show me revenue trends by quarter.”
- “Which suppliers have increasing lead times.”
- “Chart inventory turnover for the last 12 months.”

The system handles schema discovery, SQL generation, chart rendering, and insight summarization.

## **2.2 Target Users**
Internal team members who need to explore MIS data without writing SQL:

- Operators and managers
- Analysts
- Developers using the tool as a data workbench

## **2.3 Core Capabilities**
- **Schema discovery**
- **Natural‑language query interpretation**
- **SQL generation**
- **Trend detection**
- **Vega‑Lite chart rendering**
- **Ollama model management**
- **Electron UI**

## **2.4 Internal-Use Assumptions**
- Trusted users on a trusted network / local machine
- Slow LLM or query responses are acceptable
- Local-first: developer machine + Docker test DB is enough
- Failures should be visible and recoverable by the user, not fully automated
- Cross-platform packaging, encrypted credential stores, and production SLAs are out of scope for now

---

# **3. System Architecture**

## **3.1 High‑Level Components**
- **Electron Frontend**
- **MCP LLM Engine (powered by Ollama)**
- **PostgreSQL Connector Layer**
- **Vega‑Lite Chart Renderer**
- **Ollama Orchestration Subsystem**
- **Read-only query guard** (lightweight; not a full access-control system)

## **3.2 Data Flow Overview**
1. User enters a plain‑English query
2. MCP agent interprets intent
3. Schema graph consulted
4. SQL generated
5. Query executed
6. Vega‑Lite spec generated
7. Chart rendered
8. Insight summary produced

---

# **4. Functional Requirements**

## **4.1 Schema Discovery**
- Read table/column metadata
- Infer PK/FK relationships
- Build semantic graph
- Provide interactive schema explorer

## **4.2 Natural‑Language Querying**
- Convert user intent → SQL
- Validate SQL against schema
- Preview SQL before execution
- Provide safe read‑only mode

## **4.3 Data Retrieval & Analysis**
- Time‑series trend detection
- Outlier identification
- Aggregation and grouping
- Insight summaries

## **4.4 Chart Generation (Vega‑Lite)**
- Line, bar, scatter, heatmap
- Automatic encoding suggestions
- Export to PNG/SVG when convenient

## **4.5 Electron UI**
- Dashboard
- Query console
- Chart canvas
- Insight panel
- Schema explorer
- Ollama control panel

---

# **5. Ollama Integration & LLM Management**

## **5.1 Purpose**
Give the team enough control over the local LLM to run MCP tasks and swap models when needed.

## **5.2 Core Features**
- **Ollama process control**
- **Model selection**
- **Model installation/removal**
- **Runtime configuration**
- **Basic health / status**

## **5.3 Functional Requirements**

### **5.3.1 Daemon Control**
- Start/stop/restart Ollama
- Detect running state
- Auto-start on app launch is optional, not required
- Shutdown should be orderly when practical; force-stop is acceptable

### **5.3.2 Model Management**
- List installed models
- Pull new models
- Remove unused models
- Rough size / RAM hints if easy to surface
- Optional recommendations for:
  - Schema learning
  - SQL generation
  - Insight summarization

### **5.3.3 Model Selection**
- Simple dropdown or list is enough
- Warn if a model looks too large for available RAM, when that info is available

### **5.3.4 MCP Pipeline Integration**
Selected model powers:
- Schema graph building
- SQL generation
- Trend detection
- Chart spec generation
- Insight summaries

### **5.3.5 Safety**
- Prefer not switching models mid-query
- If the selected model fails, surface the error and let the user pick another — automatic fallback is not required

---

# **6. Non‑Functional Requirements**

These are guidelines for an internal tool, not production SLAs.

## **6.1 Performance**
No hard latency targets. The app should stay usable while work is in progress.

- Show loading / progress while Ollama starts, models load, or queries run
- Database queries should not hang the UI; long-running queries can be cancelled
- Chart rendering should keep up with typical result sets; no millisecond budget
- First token / first chart can take as long as the local model and DB need

## **6.2 Reliability**
- If Ollama or the DB goes down, say so clearly and allow a retry
- Remember the last selected model when convenient
- Automatic crash recovery and DB failover are not required

## **6.3 Security**
Enough guardrails for internal use, not a hardened enterprise posture.

- Default to read-only SQL
- Reject obvious destructive statements (`INSERT` / `UPDATE` / `DELETE` / `DROP` / etc.)
- Store DB credentials in a local config file; encryption is optional and not required

## **6.4 Usability**
- Clear, functional UI is enough — no need for a polished marketing aesthetic
- SQL preview and errors should be easy to inspect
- A short learning curve is fine; “zero learning curve” is not a requirement

---

# **7. Technical Requirements**

## **7.1 Electron**
- Node.js backend
- React or Svelte frontend
- IPC bridge to MCP engine

## **7.2 MCP Engine**
- Schema ingestion
- SQL generator
- Vega‑Lite spec generator
- Insight summarizer

## **7.3 PostgreSQL Integration**
- pg‑node driver
- Docker test DB
- Restore from postgres.backup

## **7.4 Ollama Bridge**
- Node child_process or HTTP API
- Status polling
- Model listing
- Model pulling/removal
- Runtime configuration

## **7.5 Vega‑Lite**
- Embedded renderer
- JSON spec generation
- Theme can be default or lightly customized

---

# **8. UI Requirements**

## **8.1 Dashboard**
- Query input
- Chart canvas
- Insight panel

## **8.2 Schema Explorer**
- Tables
- Columns
- Relationships

## **8.3 Ollama Control Panel**
- Status indicator
- Start/stop/restart
- Model selector
- Model browser
- Basic health / status (detailed metrics optional)

## **8.4 Settings Panel**
- Temperature
- Context window
- Reasoning mode

---

# **9. Deployment Requirements**
- Run locally from source on the developer’s machine (macOS first)
- Packaged Electron builds for other OSes are optional later
- Docker container for the test DB
- Local config file for DB credentials
- Offline use is whatever Ollama + local DB already provide; no extra offline mode work
