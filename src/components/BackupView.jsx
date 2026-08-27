import { useEffect, useState } from "react";
import { api, deployStream, snapshotStream } from "../api.js";

function mb(n) {
  if (!n) return "";
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function when(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export default function BackupView({ onChanged }) {
  const [status, setStatus] = useState(null);
  const [log, setLog] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  async function load() {
    setStatus(await api.backup());
  }

  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, []);

  async function snapshot() {
    setBusy("snapshot");
    setError("");
    setLog("Starting snapshot…\n");
    try {
      await snapshotStream({
        progress: (d) => setLog((s) => s + (d.chunk || "")),
        error: (d) => setError(d.error),
        done: (d) => setStatus(d.status),
      });
      onChanged?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function deploy(id) {
    setBusy("deploy");
    setError("");
    setLog("Deploying to local Docker Postgres…\n");
    try {
      await deployStream(id, {
        progress: (d) => setLog((s) => s + (d.chunk || "")),
        error: (d) => setError(d.error),
        done: (d) => setStatus(d.status),
      });
      onChanged?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function use(source) {
    setBusy(source);
    setError("");
    try {
      const r = await api.useBackupSource(source);
      setStatus(r.status);
      onChanged?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  const latest = status?.latest;
  const usingLocal = status?.source === "local";

  return (
    <>
      <header className="topbar">
        <div>
          <h1>Local backup</h1>
          <p>
            Snapshot the live PrintSmith database onto this computer, then restore it to a local Docker
            Postgres so you can explore without touching production. Dumps stay in <code>backups/</code> and
            are never shipped with the app.
          </p>
        </div>
      </header>
      <div className="stage stack">
        {error && <div className="err">{error}</div>}

        <div className="card stack">
          <strong>How far behind is the copy?</strong>
          <div className="kpi-row">
            <div className="kpi">
              <div className="muted">App is using</div>
              <div>{usingLocal ? "Local sandbox" : "Live PrintSmith"}</div>
              <div className="muted">
                {status?.using?.host}:{status?.using?.port}/{status?.using?.database}
              </div>
            </div>
            <div className="kpi">
              <div className="muted">Backup vs live data</div>
              <div>{status?.lag?.label || "Take a snapshot to compare"}</div>
              <div className="muted">
                Live watermark {when(status?.liveWatermark?.watermark)} · backup {when(latest?.watermark?.watermark || latest?.createdAt)}
              </div>
            </div>
            <div className="kpi">
              <div className="muted">Snapshot age</div>
              <div>{latest ? status?.snapshotAge?.text || "—" : "No snapshot yet"}</div>
              <div className="muted">{latest ? `Taken ${when(latest.createdAt)} · ${mb(latest.sizeBytes)}` : ""}</div>
            </div>
          </div>
          {status?.liveError && <div className="muted">Live DB check: {status.liveError}</div>}
        </div>

        {status?.devBackup && (
          <div className="card stack">
            <div className="q-index">Temporary · testing only</div>
            <strong>Use postgres.backup on this computer</strong>
            <p className="muted">
              Found {status.devBackup.file} ({mb(status.devBackup.sizeBytes)}, file date {when(status.devBackup.createdAt)}).
              This is not shipped with the app. Drop this button later.
            </p>
            <div className="row-actions">
              <button className="btn accent" disabled={Boolean(busy)} onClick={() => deploy(status.devBackup.id)}>
                {busy === "deploy" ? "Deploying…" : "Deploy postgres.backup to local and switch"}
              </button>
            </div>
          </div>
        )}

        <div className="card stack">
          <strong>Actions</strong>
          <p className="muted">
            Snapshot reads the live connection saved in Configuration. Deploy starts Docker on port 5433
            (`printsmith_local`) and switches the app to that copy.
          </p>
          <div className="row-actions">
            <button className="btn accent" disabled={Boolean(busy)} onClick={snapshot}>
              {busy === "snapshot" ? "Snapshotting…" : "Snapshot live database"}
            </button>
            <button className="btn" disabled={Boolean(busy) || !latest} onClick={() => deploy(latest?.id)}>
              {busy === "deploy" ? "Deploying…" : "Deploy latest to local and switch"}
            </button>
            <button className="btn ghost" disabled={Boolean(busy) || !usingLocal} onClick={() => use("live")}>
              Use live
            </button>
            <button className="btn ghost" disabled={Boolean(busy) || usingLocal || !(latest || status?.devBackup)} onClick={() => use("local")}>
              Use local
            </button>
          </div>
          {log && <pre className="sql-block">{log}</pre>}
        </div>

        <div className="card">
          <strong>Snapshots on this machine</strong>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="data">
              <thead>
                <tr>
                  <th>Taken</th>
                  <th>Source</th>
                  <th>Data as of</th>
                  <th>Size</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {(status?.snapshots || []).map((s) => (
                  <tr key={s.id}>
                    <td>{when(s.createdAt)}</td>
                    <td>{s.source?.host}/{s.source?.database}</td>
                    <td>{when(s.watermark?.watermark)}</td>
                    <td>{mb(s.sizeBytes)}</td>
                    <td>
                      <button className="btn ghost" disabled={Boolean(busy)} onClick={() => deploy(s.id)}>
                        Deploy
                      </button>
                    </td>
                  </tr>
                ))}
                {!status?.snapshots?.length && (
                  <tr>
                    <td colSpan={5} className="muted">No snapshots yet. Nothing from this machine is included in git or installers.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
