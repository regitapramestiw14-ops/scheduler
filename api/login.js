const S = require("../lib/server");

module.exports = async (req, res) => {
  if (req.method !== "POST") return S.send(res, 405, { error: "Method not allowed" });
  if (!S.configured()) return S.send(res, 503, { error: "Server belum dikonfigurasi (cek Environment Variables di Vercel)." });
  if (!S.sameOrigin(req)) return S.send(res, 403, { error: "Origin tidak diizinkan" });

  // batasi percobaan login: maks 10 per 15 menit per IP
  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
  try {
    if ((await S.hitLogin(ip)) > 10) return S.send(res, 429, { error: "Terlalu banyak percobaan. Coba lagi dalam 15 menit." });
  } catch (e) {
    console.error(e);
    return S.send(res, 503, { error: "Database tidak dapat dihubungi." });
  }

  const b = S.readBody(req);
  const password = typeof b.password === "string" ? b.password : "";
  let role = null;
  if (password && S.safeEq(password, S.ADMIN())) role = "admin";
  else if (password && S.safeEq(password, S.VIEWER())) role = "viewer";
  if (!role) return S.send(res, 401, { error: "Kata sandi salah." });

  S.clearLogin(ip).catch(() => {});
  const name = String(b.name || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 40) || (role === "admin" ? "Admin" : "Viewer");
  S.setCookie(res, S.sign({ r: role, n: name, e: Math.floor(Date.now() / 1000) + S.MAX_AGE }), S.MAX_AGE);
  S.send(res, 200, { ok: true, role, name });
};
