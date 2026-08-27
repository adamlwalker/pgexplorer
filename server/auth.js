import crypto from "node:crypto";
import { loadAppConfig } from "./config.js";

const sessions = new Map();
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function parseCookies(req) {
  const header = req.headers.cookie || "";
  const out = {};
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k) out[k] = decodeURIComponent(rest.join("="));
  }
  return out;
}

function createSession(user) {
  const id = crypto.randomBytes(24).toString("hex");
  sessions.set(id, { user, exp: Date.now() + SESSION_TTL_MS });
  return id;
}

function getSession(req) {
  const id = parseCookies(req).pgexplorer;
  if (!id) return null;
  const s = sessions.get(id);
  if (!s || s.exp < Date.now()) {
    sessions.delete(id);
    return null;
  }
  return s;
}

function unauthorized(res, message = "Authentication required") {
  res.setHeader("WWW-Authenticate", 'Basic realm="PG Explorer"');
  return res.status(401).json({ error: message });
}

function checkBasic(req, cfg) {
  const header = req.headers.authorization || "";
  if (header.startsWith("Basic ")) {
    const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
    const idx = decoded.indexOf(":");
    const user = decoded.slice(0, idx);
    const pass = decoded.slice(idx + 1);
    return user === cfg.auth.basic.username && pass === cfg.auth.basic.password;
  }
  const session = getSession(req);
  return Boolean(session);
}

export function authMiddleware(req, res, next) {
  const cfg = loadAppConfig();
  const open =
    req.path === "/api/health" ||
    req.path === "/guide.html" ||
    req.path === "/api/auth/login" ||
    req.path === "/api/auth/entra/login" ||
    req.path === "/api/auth/entra/callback" ||
    req.path.startsWith("/assets/");
  if (open) return next();

  if (req.method === "OPTIONS") return next();
  if (cfg.auth.mode === "none") return next();

  if (cfg.auth.mode === "basic") {
    if (!cfg.auth.basic.password) return next();
    if (checkBasic(req, cfg)) return next();
    return unauthorized(res);
  }

  if (cfg.auth.mode === "entra") {
    if (req.headers.authorization?.startsWith("Bearer ") || getSession(req)) return next();
    if (req.path.startsWith("/api/") || req.path === "/mcp") {
      return res.status(401).json({ error: "Entra ID sign-in required" });
    }
    return res.redirect("/api/auth/entra/login");
  }

  return next();
}

export function mountAuth(app) {
  app.post("/api/auth/login", (req, res) => {
    const cfg = loadAppConfig();
    if (cfg.auth.mode !== "basic") return res.status(400).json({ error: "Basic auth is not enabled" });
    const { username, password } = req.body || {};
    if (username !== cfg.auth.basic.username || password !== cfg.auth.basic.password) {
      return res.status(401).json({ error: "Invalid credentials" });
    }
    const id = createSession({ username });
    res.setHeader("Set-Cookie", `pgexplorer=${id}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}`);
    res.json({ ok: true, username });
  });

  app.post("/api/auth/logout", (req, res) => {
    const id = parseCookies(req).pgexplorer;
    if (id) sessions.delete(id);
    res.setHeader("Set-Cookie", "pgexplorer=; HttpOnly; Path=/; Max-Age=0");
    res.json({ ok: true });
  });

  app.get("/api/auth/entra/login", (req, res) => {
    const cfg = loadAppConfig();
    const e = cfg.auth.entra;
    if (!e.tenantId || !e.clientId) {
      return res.status(400).json({ error: "Entra ID is not configured" });
    }
    const state = crypto.randomBytes(12).toString("hex");
    const url = new URL(`https://login.microsoftonline.com/${e.tenantId}/oauth2/v2.0/authorize`);
    url.searchParams.set("client_id", e.clientId);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("redirect_uri", e.redirectUri);
    url.searchParams.set("response_mode", "query");
    url.searchParams.set("scope", "openid profile email");
    url.searchParams.set("state", state);
    res.redirect(url.toString());
  });

  app.get("/api/auth/entra/callback", async (req, res) => {
    const cfg = loadAppConfig();
    const e = cfg.auth.entra;
    const code = req.query.code;
    if (!code) return res.status(400).send("Missing code");
    try {
      const body = new URLSearchParams({
        client_id: e.clientId,
        client_secret: e.clientSecret,
        grant_type: "authorization_code",
        code: String(code),
        redirect_uri: e.redirectUri,
      });
      const tokenRes = await fetch(`https://login.microsoftonline.com/${e.tenantId}/oauth2/v2.0/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });
      const tokens = await tokenRes.json();
      if (!tokenRes.ok) {
        return res.status(401).send(tokens.error_description || "Entra token exchange failed");
      }
      const id = createSession({ provider: "entra", tokens: { id_token: tokens.id_token } });
      res.setHeader("Set-Cookie", `pgexplorer=${id}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}`);
      res.redirect("/");
    } catch (err) {
      res.status(500).send(err.message);
    }
  });
}
