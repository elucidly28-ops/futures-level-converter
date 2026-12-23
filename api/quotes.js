// GET /api/quotes -> last prices for SPX, NDX, QQQ, ES, NQ.
const { getQuotes } = require("./_lib.js");

let cache = { at: 0, body: null };
const TTL = 15000;

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-store");
  try {
    if (cache.body && Date.now() - cache.at < TTL) {
      res.status(200).json(cache.body);
      return;
    }
    const body = await getQuotes();
    if (body.ok) cache = { at: Date.now(), body };
    res.status(body.ok ? 200 : 502).json(body);
  } catch (e) {
    res.status(502).json({ ok: false, error: String(e && e.message ? e.message : e) });
  }
};
