// Cloudflare Worker for the converter site: serves the static page and the quote
// and GEX routes. The same routes exist for local Node use in ../api/.
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";

const SYMBOLS = {
  spx: "%5EGSPC",
  ndx: "%5ENDX",
  qqq: "QQQ",
  es: "ES%3DF",
  nq: "NQ%3DF",
};

const RANGES = {
  "1d": "interval=5m&range=1d",
  "5d": "interval=30m&range=5d",
  "1mo": "interval=1d&range=1mo",
};

const cache = new Map(); // key -> { at, body }

// ---- dealer gamma (GEX) from the Cboe delayed chain ----
const CBOE = "https://cdn.cboe.com/api/global/delayed_quotes/options/";
const GEX_SYMBOLS = { spx: { chain: "_SPX", name: "SPX" }, ndx: { chain: "_NDX", name: "NDX" } };
const GEX_SCOPES = { "30": 30, "90": 90, all: 3650 };

function parseOption(sym) {
  const m = /^([A-Z]+)(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/.exec(sym || "");
  if (!m) return null;
  const y = 2000 + Number(m[2]);
  const mo = Number(m[3]);
  const day = Number(m[4]);
  if (mo < 1 || mo > 12 || day < 1 || day > 31) return null;
  return { expMs: Date.UTC(y, mo - 1, day), type: m[5], k: Number(m[6]) / 1000 };
}

async function chainRaw(chainName) {
  const res = await fetch(CBOE + chainName + ".json", {
    headers: {
      "User-Agent": UA,
      Accept: "*/*",
      Referer: "https://www.cboe.com/delayed_quotes/" + chainName.replace(/^_/, "").toLowerCase() + "/quote_table",
    },
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

function gexFromChain(json, scopeDays) {
  const d = json && json.data;
  if (!d || !Array.isArray(d.options) || !(d.current_price > 0)) throw new Error("bad chain");
  const spot = d.current_price;
  const stamp = String(json.timestamp || "");
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(stamp);
  const base = m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : Date.now();
  const cutoff = base + scopeDays * 86400000;
  const scale = 100 * spot * spot * 0.01;

  const byK = new Map();
  let used = 0;
  let dealerGamma = 0;
  let dealerTheta = 0;
  for (let i = 0; i < d.options.length; i++) {
    const c = d.options[i];
    const p = parseOption(c.option);
    if (!p || p.expMs < base || p.expMs > cutoff) continue;
    const g = c.gamma;
    const oi = c.open_interest;
    if (!(g > 0) || !(oi > 0)) continue;
    const v = g * oi * scale;
    let row = byK.get(p.k);
    if (!row) {
      row = { k: p.k, call: 0, put: 0, callOi: 0, putOi: 0, ivOi: 0 };
      byK.set(p.k, row);
    }
    if (p.type === "C") {
      row.call += v;
      row.callOi += oi;
    } else {
      row.put += v;
      row.putOi += oi;
    }
    if (c.iv > 0) row.ivOi += c.iv * oi;

    if (p.k >= spot * 0.9 && p.k <= spot * 1.1) {
      const sign = p.type === "C" ? 1 : -1;
      dealerGamma += sign * g * oi * 100;
      dealerTheta += sign * (Number.isFinite(c.theta) ? c.theta : 0) * oi * 100;
    }
    used++;
  }
  if (!used) throw new Error("no contracts in this window");

  const rows = Array.from(byK.values()).sort((a, b) => a.k - b.k);
  let netGex = 0;
  let callWall = null;
  let putWall = null;
  rows.forEach((r) => {
    r.net = r.call - r.put;
    netGex += r.net;
    if (r.k >= spot && (!callWall || r.call > callWall.gex)) callWall = { strike: r.k, gex: r.call };
    if (r.k <= spot && (!putWall || r.put > putWall.gex)) putWall = { strike: r.k, gex: r.put };
  });

  // Gamma flip: where net gamma by strike changes sign, nearest the price.
  const smooth = rows.map((r, i) => {
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, i - 2); j <= Math.min(rows.length - 1, i + 2); j++) {
      sum += rows[j].net;
      n++;
    }
    return sum / n;
  });
  let flip = null;
  for (let i = 1; i < rows.length; i++) {
    if ((smooth[i - 1] < 0) !== (smooth[i] < 0) && smooth[i - 1] !== smooth[i]) {
      const t = -smooth[i - 1] / (smooth[i] - smooth[i - 1]);
      const x = rows[i - 1].k + (rows[i].k - rows[i - 1].k) * t;
      if (Math.abs(x - spot) <= spot * 0.1 && (flip === null || Math.abs(x - spot) < Math.abs(flip - spot))) flip = x;
    }
  }

  let breakeven = null;
  if (dealerGamma !== 0 && dealerTheta !== 0) {
    const be = Math.sqrt((-2 * dealerTheta) / dealerGamma);
    if (Number.isFinite(be) && be > 0 && be < spot * 0.2) {
      breakeven = {
        up: Math.round((spot + be) * 100) / 100,
        down: Math.round((spot - be) * 100) / 100,
        pts: Math.round(be),
        pct: Math.round((be / spot) * 10000) / 100,
        inside: dealerGamma > 0 ? "loss" : "gain",
      };
    }
  }

  const round = (v) => Math.round(v / 1e5) / 1e4;
  const top = rows
    .slice()
    .sort((a, b) => Math.abs(b.net) - Math.abs(a.net))
    .slice(0, 5)
    .map((r) => ({ strike: r.k, net: round(r.net) * 1e9 }));
  const topOi = rows
    .slice()
    .sort((a, b) => b.callOi + b.putOi - (a.callOi + a.putOi))
    .slice(0, 5)
    .map((r) => ({ strike: r.k, callOi: r.callOi, putOi: r.putOi }));

  const nearRows = rows.filter((r) => r.k >= spot * 0.95 && r.k <= spot * 1.05);
  const ivPool = nearRows.length ? nearRows : rows;
  const ivWalls = ivPool
    .slice()
    .sort((a, b) => b.ivOi - a.ivOi)
    .slice(0, 2)
    .filter((r) => r.ivOi > 0)
    .map((r) => ({ strike: r.k, ivOi: Math.round(r.ivOi) }));

  const lo = spot * 0.93;
  const hi = spot * 1.07;
  let chartRows = rows.filter((r) => r.k >= lo && r.k <= hi);
  if (chartRows.length > 70) {
    const step = Math.ceil(chartRows.length / 70);
    chartRows = chartRows.filter((r, i) => i % step === 0 || Math.abs(r.k - spot) < 5);
  }

  return {
    name: "",
    spot: spot,
    iv30: Number.isFinite(d.iv30) ? d.iv30 : null,
    netGex: round(netGex) * 1e9,
    callWall: callWall ? { strike: callWall.strike, gex: round(callWall.gex) * 1e9 } : null,
    putWall: putWall ? { strike: putWall.strike, gex: round(putWall.gex) * 1e9 } : null,
    flip: flip === null ? null : Math.round(flip * 100) / 100,
    top: top,
    topOi: topOi,
    ivWalls: ivWalls,
    breakeven: breakeven,
    rows: chartRows.map((r) => ({ k: r.k, net: Math.round(r.net / 1e6) * 1e6 })),
    contracts: used,
    chainAt: stamp || null,
  };
}

async function getGex(scopeKey) {
  const key = GEX_SCOPES[scopeKey] ? scopeKey : "90";
  const days = GEX_SCOPES[key];
  const names = Object.keys(GEX_SYMBOLS);
  const all = await Promise.allSettled(names.map((n) => chainRaw(GEX_SYMBOLS[n].chain)));
  const out = { ok: true, at: Math.floor(Date.now() / 1000), scope: key, delayed: true, symbols: {}, missing: [] };
  all.forEach((r, i) => {
    const n = names[i];
    if (r.status !== "fulfilled") {
      out.missing.push(n + ": " + (r.reason && r.reason.message ? r.reason.message : "chain failed"));
      return;
    }
    try {
      const body = gexFromChain(r.value, days);
      body.name = GEX_SYMBOLS[n].name;
      out.symbols[n] = body;
    } catch (e) {
      out.missing.push(n + ": " + (e && e.message ? e.message : "chain failed"));
    }
  });
  if (!Object.keys(out.symbols).length) {
    out.ok = false;
    out.error = out.missing.join(" | ") || "no chain data";
  }
  return out;
}

function json(body, code) {
  return new Response(JSON.stringify(body), {
    status: code || 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": "*",
    },
  });
}

async function yahoo(symbol, params) {
  const res = await fetch("https://query1.finance.yahoo.com/v8/finance/chart/" + symbol + "?" + params, {
    headers: { "User-Agent": UA, Accept: "application/json" },
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const data = await res.json();
  const result = data && data.chart && data.chart.result && data.chart.result[0];
  if (!result) throw new Error("no data");
  return result;
}

async function quote(symbol) {
  const result = await yahoo(symbol, "interval=1m&range=1d");
  const meta = result.meta || {};
  if (typeof meta.regularMarketPrice !== "number") throw new Error("no price");
  const prev =
    typeof meta.chartPreviousClose === "number"
      ? meta.chartPreviousClose
      : typeof meta.previousClose === "number"
        ? meta.previousClose
        : null;
  return { price: meta.regularMarketPrice, prevClose: prev, time: meta.regularMarketTime, name: meta.symbol };
}

async function series(symbol, rangeKey) {
  const result = await yahoo(symbol, RANGES[rangeKey] || RANGES["1d"]);
  const stamps = result.timestamp || [];
  const q = result.indicators && result.indicators.quote && result.indicators.quote[0];
  const closes = (q && q.close) || [];
  const points = [];
  for (let i = 0; i < stamps.length; i++) {
    const p = closes[i];
    if (typeof p === "number" && Number.isFinite(p)) points.push([stamps[i], Math.round(p * 100) / 100]);
  }
  const meta = result.meta || {};
  const prevClose =
    typeof meta.chartPreviousClose === "number" ? meta.chartPreviousClose : points.length ? points[0][1] : null;
  return { points, prevClose };
}

async function getQuotes() {
  const keys = Object.keys(SYMBOLS);
  const all = await Promise.allSettled(keys.map((k) => quote(SYMBOLS[k])));
  const out = { ok: true, at: Math.floor(Date.now() / 1000), quotes: {}, missing: [] };
  all.forEach((r, i) => {
    const k = keys[i];
    if (r.status === "fulfilled") out.quotes[k] = r.value;
    else out.missing.push(k + ": " + (r.reason && r.reason.message ? r.reason.message : "failed"));
  });
  if (!out.quotes || !Object.keys(out.quotes).length) {
    out.ok = false;
    out.error = out.missing.join(" | ") || "no quotes";
  }
  return out;
}

async function getHistory(rangeKey) {
  const keys = Object.keys(SYMBOLS);
  const all = await Promise.allSettled(keys.map((k) => series(SYMBOLS[k], rangeKey)));
  const out = { ok: true, at: Math.floor(Date.now() / 1000), range: rangeKey, series: {}, missing: [] };
  all.forEach((r, i) => {
    const k = keys[i];
    if (r.status === "fulfilled" && r.value.points.length > 1) out.series[k] = r.value;
    else out.missing.push(k);
  });
  if (!Object.keys(out.series).length) {
    out.ok = false;
    out.error = "no chart data";
  }
  return out;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/gex") {
      const rawScope = url.searchParams.get("scope") || "90";
      const scope = rawScope === "30" || rawScope === "all" ? rawScope : "90";
      const key = "g:" + scope;
      const hit = cache.get(key);
      if (hit && Date.now() - hit.at < 300000) return json(hit.body);
      try {
        const body = await getGex(scope);
        if (body.ok) cache.set(key, { at: Date.now(), body });
        return json(body, body.ok ? 200 : 502);
      } catch (e) {
        return json({ ok: false, error: String(e && e.message ? e.message : e) }, 502);
      }
    }

    if (url.pathname === "/api/quotes" || url.pathname === "/api/history") {
      const isHistory = url.pathname === "/api/history";
      const raw = url.searchParams.get("range") || "1d";
      const rangeKey = raw === "5d" || raw === "1mo" ? raw : "1d";
      const key = isHistory ? "h:" + rangeKey : "q";
      const ttl = isHistory ? 60000 : 15000;
      const hit = cache.get(key);
      if (hit && Date.now() - hit.at < ttl) return json(hit.body);
      try {
        const body = isHistory ? await getHistory(rangeKey) : await getQuotes();
        if (body.ok) cache.set(key, { at: Date.now(), body });
        return json(body, body.ok ? 200 : 502);
      } catch (e) {
        return json({ ok: false, error: String(e && e.message ? e.message : e) }, 502);
      }
    }

    return env.ASSETS.fetch(request);
  },
};
