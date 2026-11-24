// Vercel Serverless Function: /api/data
// Env yang dibutuhkan: APP_PASSWORD + Upstash Redis (KV_REST_API_URL/TOKEN
// atau UPSTASH_REDIS_REST_URL/TOKEN, otomatis dibuat saat database dihubungkan)

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const KEY = "jadwal:data";

async function redis(cmd) {
  const r = await fetch(URL_, {
    method: "POST",
    headers: { Authorization: "Bearer " + TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify(cmd),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

async function readRecord() {
  const raw = await redis(["GET", KEY]);
  return raw ? JSON.parse(raw) : { json: null, version: 0, updatedBy: "", updatedAt: "" };
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const db = !!(URL_ && TOKEN && process.env.APP_PASSWORD);

  if (req.query.ping) return res.status(200).json({ api: true, db });
  if (!db) return res.status(500).json({ error: "Database atau APP_PASSWORD belum diatur" });

  if (req.headers["x-app-key"] !== process.env.APP_PASSWORD)
    return res.status(401).json({ error: "Kata sandi salah" });

  let user = "";
  try { user = decodeURIComponent(req.headers["x-user"] || ""); } catch (e) {}

  try {
    const rec = await readRecord();

    if (req.method === "GET") {
      if (req.query.meta)
        return res.status(200).json({ version: rec.version, updatedBy: rec.updatedBy, updatedAt: rec.updatedAt });
      return res.status(200).json(rec);
    }

    if (req.method === "PUT") {
      const { json, baseVersion, force } = req.body || {};
      if (typeof json !== "string") return res.status(400).json({ error: "Data tidak valid" });
      if (!force && baseVersion !== rec.version)
        return res.status(200).json({ ok: false, version: rec.version, updatedBy: rec.updatedBy, updatedAt: rec.updatedAt });
      const next = { json, version: rec.version + 1, updatedBy: user, updatedAt: new Date().toISOString() };
      await redis(["SET", KEY, JSON.stringify(next)]);
      return res.status(200).json({ ok: true, version: next.version });
    }

    return res.status(405).json({ error: "Method tidak didukung" });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
};
