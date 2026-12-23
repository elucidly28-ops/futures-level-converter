// Shared quote + chart helpers for the converter.
// Used by server.js (local) and by the Vercel functions in this folder.
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";

const SYMBOLS = {
  spx: "%5EGSPC",
  ndx: "%5ENDX",
  qqq: "QQQ",
  es: "ES%3DF",
  nq: "NQ%3DF",
};

const BASE = "https://query1.finance.yahoo.com/v8/finance/chart/";

function yahooUrl(symbol, params) {
  return BASE + symbol + "?" + params;
}

async function getJson(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "application/json" },
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const json = await res.json();
  const result = json && json.chart && json.chart.result && json.chart.result[0];
  if (!result) throw new Error("no data");
  return result;
}

async function quote(symbol) {
  const result = await getJson(yahooUrl(symbol, "interval=1m&range=1d"));
  const meta = result.meta || {};
  if (typeof meta.regularMarketPrice !== "number") throw new Error("no price");
  return {
    price: meta.regularMarketPrice,
    prevClose:
      typeof meta.chartPreviousClose === "number"
        ? meta.chartPreviousClose
        : typeof meta.previousClose === "number"
          ? meta.previousClose
          : null,
    time: meta.regularMarketTime,
    name: meta.symbol,
  };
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
  if (out.missing.length === keys.length) {
    out.ok = false;
    out.error = out.missing.join(" | ");
  }
  return out;
}

// The chart ranges the page can ask for.
const RANGES = {
  "1d": { range: "1d", interval: "5m" },
  "5d": { range: "5d", interval: "30m" },
  "1mo": { range: "1mo", interval: "1d" },
};

async function chart(symbol, rangeKey) {
  const r = RANGES[rangeKey] || RANGES["1d"];
  const result = await getJson(yahooUrl(symbol, "interval=" + r.interval + "&range=" + r.range));
  const stamps = result.timestamp || [];
  const closes =
    (result.indicators && result.indicators.quote && result.indicators.quote[0] && result.indicators.quote[0].close) || [];
  const points = [];
  for (let i = 0; i < stamps.length; i++) {
    const p = closes[i];
    if (typeof p === "number" && Number.isFinite(p)) points.push([stamps[i], Math.round(p * 100) / 100]);
  }
  const meta = result.meta || {};
  const prevClose =
    typeof meta.chartPreviousClose === "number"
      ? meta.chartPreviousClose
      : typeof meta.previousClose === "number"
        ? meta.previousClose
        : points.length
          ? points[0][1]
          : null;
  return { points, prevClose };
}

async function getHistory(rangeKey) {
  const keys = Object.keys(SYMBOLS);
  const all = await Promise.allSettled(keys.map((k) => chart(SYMBOLS[k], rangeKey)));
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

/* ---------------- options: dealer gamma (GEX) ---------------- */
// The Cboe delayed chain has one row per contract with IV, open interest and the
// greeks. GEX for a contract is gamma x open interest x 100 x price^2 x 1%:
// the dollars of stock a dealer must trade for a 1% move. Calls count plus and
// puts count minus (the usual guess: dealers are long calls and short puts).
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
  return {
    expMs: Date.UTC(y, mo - 1, day),
    type: m[5],
    k: Number(m[6]) / 1000,
  };
}

async function chainRaw(chainName) {
  const res = await fetch(CBOE + chainName + ".json", {
    headers: {
      "User-Agent": UA,
      Accept: "*/*",
      Referer: "https://www.cboe.com/delayed_quotes/" + chainName.replace(/^_/, "").toLowerCase() + "/quote_table",
    },
    signal: AbortSignal.timeout(25000),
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
  let dealerGamma = 0; // dollars of delta per 1 index point, calls minus puts
  let dealerTheta = 0; // dollars per day, calls minus puts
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
    // IV wall weight: implied volatility times open interest at this strike.
    if (c.iv > 0) row.ivOi += c.iv * oi;

    // Dealer book terms, counted only near the price: at far strikes the
    // gamma/theta balance of one day no longer holds.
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

  // Gamma flip: the price where net gamma by strike changes sign, nearest the
  // price. Smooth over five strikes so one small strike does not move the level.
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

  const top = rows
    .slice()
    .sort((a, b) => Math.abs(b.net) - Math.abs(a.net))
    .slice(0, 5)
    .map((r) => ({ strike: r.k, net: r.net }));

  const topOi = rows
    .slice()
    .sort((a, b) => b.callOi + b.putOi - (a.callOi + a.putOi))
    .slice(0, 5)
    .map((r) => ({ strike: r.k, callOi: r.callOi, putOi: r.putOi }));

  // IV walls: the strikes near the price with the most IV x open interest.
  // "Near" is within 5% of the price, so a far strike cannot win.
  const nearRows = rows.filter((r) => r.k >= spot * 0.95 && r.k <= spot * 1.05);
  const ivPool = nearRows.length ? nearRows : rows;
  const ivWalls = ivPool
    .slice()
    .sort((a, b) => b.ivOi - a.ivOi)
    .slice(0, 2)
    .filter((r) => r.ivOi > 0)
    .map((r) => ({ strike: r.k, ivOi: Math.round(r.ivOi) }));

  // Chart rows: the strikes near the price. Far strikes would squash the bars.
  const lo = spot * 0.93;
  const hi = spot * 1.07;
  let chartRows = rows.filter((r) => r.k >= lo && r.k <= hi);
  if (chartRows.length > 70) {
    const step = Math.ceil(chartRows.length / 70);
    chartRows = chartRows.filter((r, i) => i % step === 0 || Math.abs(r.k - spot) < 5);
  }

  // Break-even band: a hedged book earns 0.5 x gamma x move^2 and pays theta.
  // The move where they cancel gives an upper and a lower price level.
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

  const round = (v) => Math.round(v / 1e5) / 1e4; // $ -> $m to 1 decimal
  return {
    spot: spot,
    iv30: Number.isFinite(d.iv30) ? d.iv30 : null,
    netGex: round(netGex) * 1e9,
    callWall: callWall ? { strike: callWall.strike, gex: round(callWall.gex) * 1e9 } : null,
    putWall: putWall ? { strike: putWall.strike, gex: round(putWall.gex) * 1e9 } : null,
    flip: flip === null ? null : Math.round(flip * 100) / 100,
    top: top.map((r) => ({ strike: r.strike, net: round(r.net) * 1e9 })),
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

module.exports = { SYMBOLS, getQuotes, getHistory, getGex };
