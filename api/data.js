const S = require("../lib/server");

const MAX_JSON = 4200000; // di bawah batas body Vercel (4,5 MB)

module.exports = async (req, res) => {
  const q = req.query || {};
  if (req.method === "GET" && q.ping) return S.send(res, 200, { api: true, db: S.configured() });
  if (!S.configured()) return S.send(res, 503, { error: "Server belum dikonfigurasi (cek Environment Variables di Vercel)." });

  const sess = S.getSession(req);
  if (!sess) return S.send(res, 401, { error: "Belum masuk" });

  try {
    if (req.method === "GET") {
      const r = await S.getRow(!!q.meta);
      return S.send(res, 200, { ...r, role: sess.r });
    }

    if (req.method === "PUT") {
      if (sess.r !== "admin") return S.send(res, 403, { error: "Hanya Admin yang dapat mengubah data." });
      if (!S.sameOrigin(req)) return S.send(res, 403, { error: "Origin tidak diizinkan" });
      const b = S.readBody(req);
      const json = b.json;
      if (typeof json !== "string" || !json.length) return S.send(res, 400, { error: "Data kosong." });
      if (json.length > MAX_JSON) return S.send(res, 413, { error: "Data terlalu besar." });
      let ok = false;
      try { const d = JSON.parse(json); ok = !!d && Array.isArray(d.techs) && Array.isArray(d.clients); } catch (e) {}
      if (!ok) return S.send(res, 400, { error: "Format data tidak valid." });

      const r = await S.saveRow(json, Number(b.baseVersion) || 0, !!b.force, sess.n);
      if (r.ok) return S.send(res, 200, { ok: true, version: r.version });
      return S.send(res, 200, { ok: false, version: r.version, updatedBy: r.updatedBy, updatedAt: r.updatedAt });
    }

    return S.send(res, 405, { error: "Method not allowed" });
  } catch (e) {
    console.error(e);
    return S.send(res, 502, { error: "Database error" });
  }
};
