// GET /api/gex?scope=30|90|all -> dealer gamma walls from the Cboe delayed chain.
const { getGex } = require("./_lib.js");

const cache = new Map();
const TTL = 300000; // the chain is delayed, and open interest changes once a day

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-store");
  const raw = String((req.query && req.query.scope) || "90");
  const scope = raw === "30" || raw === "all" ? raw : "90";
  try {
    const hit = cache.get(scope);
    if (hit && Date.now() - hit.at < TTL) {
      res.status(200).json(hit.body);
      return;
    }
    const body = await getGex(scope);
    if (body.ok) cache.set(scope, { at: Date.now(), body });
    res.status(body.ok ? 200 : 502).json(body);
  } catch (e) {
    res.status(502).json({ ok: false, error: String(e && e.message ? e.message : e) });
  }
};
