const crypto = require("crypto");

const SB_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ADMIN = process.env.ADMIN_PASSWORD;
const VIEWER = process.env.VIEWER_PASSWORD;
const SECRET = process.env.SESSION_SECRET;

const COOKIE = "jtk_session";
const MAX_AGE = 14 * 86400; // sesi login 14 hari

const configured = () =>
  !!(SB_URL && SB_KEY && ADMIN && VIEWER && SECRET && SECRET.length >= 32 && ADMIN !== VIEWER);

// Panggilan ke Supabase hanya dari server, memakai kunci rahasia (tidak pernah dikirim ke browser).
async function sb(path, opts = {}) {
  const headers = { apikey: SB_KEY, "Content-Type": "application/json" };
  if (SB_KEY.startsWith("eyJ")) headers.Authorization = "Bearer " + SB_KEY; // kunci lama (JWT)
  const r = await fetch(SB_URL + "/rest/v1/" + path, { ...opts, headers: { ...headers, ...(opts.headers || {}) } });
  const text = await r.text();
  let j = null;
  try { j = text ? JSON.parse(text) : null; } catch (e) {}
  if (!r.ok) throw new Error((j && (j.message || j.error)) || "Supabase HTTP " + r.status);
  return j;
}
const rpc = (fn, args) => sb("rpc/" + fn, { method: "POST", body: JSON.stringify(args) });

async function getRow(meta) {
  const cols = meta ? "version,updated_by,updated_at" : "json,version,updated_by,updated_at";
  const rows = await sb("jadwal_data?id=eq.1&select=" + cols);
  const r = (rows && rows[0]) || {};
  return { json: r.json || "", version: +r.version || 0, updatedBy: r.updated_by || "", updatedAt: r.updated_at || "" };
}

async function saveRow(json, base, force, by) {
  const rows = await rpc("save_jadwal", { p_json: json, p_base: base, p_force: !!force, p_by: by });
  const r = rows && rows[0];
  if (!r) throw new Error("Respons kosong dari database");
  return { ok: r.r_ok, version: r.r_version, updatedBy: r.r_by || "", updatedAt: r.r_at || "" };
}

const hitLogin = async (ip) => +(await rpc("hit_login", { p_ip: ip }));
const clearLogin = (ip) => sb("jadwal_login_rl?ip=eq." + encodeURIComponent(ip), { method: "DELETE" });

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  return b && typeof b === "object" ? b : {};
}

function safeEq(a, b) {
  const h = (x) => crypto.createHash("sha256").update(String(x)).digest();
  return crypto.timingSafeEqual(h(a), h(b));
}

function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  return body + "." + sig;
}

function verify(tok) {
  if (!tok || tok.indexOf(".") < 0) return null;
  const [body, sig] = tok.split(".");
  const exp = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  const a = Buffer.from(sig || ""), b = Buffer.from(exp);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString());
    if (!p.e || p.e < Date.now() / 1000) return null;
    if (p.r !== "admin" && p.r !== "viewer") return null;
    return p;
  } catch (e) { return null; }
}

function getSession(req) {
  const m = (req.headers.cookie || "").split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  return m ? verify(m.slice(COOKIE.length + 1)) : null;
}

function setCookie(res, val, maxAge) {
  res.setHeader("Set-Cookie", `${COOKIE}=${val}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`);
}

// tolak request lintas-situs (perlindungan CSRF tambahan di atas SameSite=Strict)
function sameOrigin(req) {
  const o = req.headers.origin;
  if (!o) return true;
  try { return new URL(o).host === req.headers.host; } catch (e) { return false; }
}

module.exports = { MAX_AGE, configured, getRow, saveRow, hitLogin, clearLogin, send, readBody, safeEq, sign, getSession, setCookie, sameOrigin, ADMIN: () => ADMIN, VIEWER: () => VIEWER };
