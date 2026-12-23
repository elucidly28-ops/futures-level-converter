// Local server: serves the page and the quote and GEX routes.
// Run: node server.js   (PORT env var optional, default 3000)
// The same routes run as serverless functions on Vercel (see api/).
const http = require("http");
const fs = require("fs");
const path = require("path");
const { getQuotes, getHistory } = require("./api/_lib.js");
const { getGex } = require("./api/_gex.js");

const PORT = Number(process.env.PORT || 3000);
const ROOT = path.join(__dirname, "public");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

let quoteCache = { at: 0, body: null };
const historyCache = new Map();
const gexCache = new Map();
const GEX_TTL = 300000; // the Cboe chain is delayed and open interest changes once a day

function sendJson(res, code, body) {
  res.writeHead(code, { "Content-Type": TYPES[".json"], "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  let url, pathname;
  try {
    url = new URL(req.url, "http://localhost");
    pathname = decodeURIComponent(url.pathname);
  } catch (e) {
    // A malformed request URL must not stop the server.
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("bad request");
    return;
  }

  if (pathname === "/api/quotes") {
    try {
      if (quoteCache.body && Date.now() - quoteCache.at < 15000) return sendJson(res, 200, quoteCache.body);
      const body = await getQuotes();
      if (body.ok) quoteCache = { at: Date.now(), body };
      sendJson(res, body.ok ? 200 : 502, body);
    } catch (e) {
      sendJson(res, 502, { ok: false, error: String(e && e.message ? e.message : e) });
    }
    return;
  }

  if (pathname === "/api/history") {
    const raw = url.searchParams.get("range") || "1d";
    const key = raw === "5d" || raw === "1mo" ? raw : "1d";
    try {
      const hit = historyCache.get(key);
      if (hit && Date.now() - hit.at < 60000) return sendJson(res, 200, hit.body);
      const body = await getHistory(key);
      if (body.ok) historyCache.set(key, { at: Date.now(), body });
      sendJson(res, body.ok ? 200 : 502, body);
    } catch (e) {
      sendJson(res, 502, { ok: false, error: String(e && e.message ? e.message : e) });
    }
    return;
  }

  if (pathname === "/api/gex") {
    const raw = url.searchParams.get("scope") || "90";
    const key = raw === "30" || raw === "all" ? raw : "90";
    try {
      const hit = gexCache.get(key);
      if (hit && Date.now() - hit.at < GEX_TTL) return sendJson(res, 200, hit.body);
      const body = await getGex(key);
      if (body.ok) gexCache.set(key, { at: Date.now(), body });
      sendJson(res, body.ok ? 200 : 502, body);
    } catch (e) {
      sendJson(res, 502, { ok: false, error: String(e && e.message ? e.message : e) });
    }
    return;
  }

  const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const file = path.resolve(ROOT, rel);
  const inside = path.relative(ROOT, file);
  if (!inside || inside.startsWith("..") || path.isAbsolute(inside)) {
    res.writeHead(403);
    res.end("forbidden");
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": TYPES[path.extname(file)] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(data);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("listening on http://0.0.0.0:" + PORT);
});
