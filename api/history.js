// GET /api/history?range=1d|5d|1mo -> price points for the four charts.
const { getHistory } = require("./_lib.js");

const cache = new Map();
const TTL = 60000;

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-store");
  const range = String((req.query && req.query.range) || "1d");
  const key = range === "5d" || range === "1mo" ? range : "1d";
  try {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL) {
      res.status(200).json(hit.body);
      return;
    }
    const body = await getHistory(key);
    if (body.ok) cache.set(key, { at: Date.now(), body });
    res.status(body.ok ? 200 : 502).json(body);
  } catch (e) {
    res.status(502).json({ ok: false, error: String(e && e.message ? e.message : e) });
  }
};
