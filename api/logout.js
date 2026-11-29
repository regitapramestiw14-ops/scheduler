const S = require("../lib/server");

module.exports = async (req, res) => {
  if (req.method !== "POST") return S.send(res, 405, { error: "Method not allowed" });
  S.setCookie(res, "", 0);
  S.send(res, 200, { ok: true });
};
