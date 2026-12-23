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

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

async function chartOnce(symbol, window) {
  const result = await getJson(yahooUrl(symbol, "interval=" + window.interval + "&range=" + window.range));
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

// A futures symbol can come back with no bars, and the data source sometimes
// fails. Try the same window again, then a wider interval, then a wider window,
// so the chart fills instead of staying empty.
const FALLBACKS = {
  "1d": [{ range: "1d", interval: "15m" }, { range: "5d", interval: "30m" }],
  "5d": [{ range: "5d", interval: "1h" }, { range: "1mo", interval: "1d" }],
  "1mo": [{ range: "1mo", interval: "1d" }, { range: "3mo", interval: "1d" }],
};

// Keep only the last 24 hours of a wider window, so a futures 1-day chart shows
// the whole session instead of the few bars the source gives for "1d".
function lastDay(series) {
  const pts = series.points;
  if (pts.length < 2) return series;
  const from = pts[pts.length - 1][0] - 24 * 3600;
  const cut = pts.filter((p) => p[0] >= from);
  return cut.length > 1 ? { points: cut, prevClose: series.prevClose } : series;
}

async function chart(symbol, rangeKey) {
  const main = RANGES[rangeKey] || RANGES["1d"];
  const order = [main].concat(FALLBACKS[rangeKey] || FALLBACKS["1d"]);
  let best = { points: [], prevClose: null };
  for (let i = 0; i < order.length; i++) {
    if (i) await sleep(150);
    let got = null;
    for (let n = 0; n < 2 && !got; n++) {
      if (n) await sleep(300);
      try {
        const r = await chartOnce(symbol, order[i]);
        if (r.points.length > 1) got = r;
        else best = best.points.length ? best : r;
      } catch (e) {
        // keep going
      }
    }
    if (!got) continue;
    if (rangeKey === "1d" && i > 0) got = lastDay(got);
    if (got.points.length > best.points.length) best = got;
    if (best.points.length >= 20) break;
  }
  return best;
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

module.exports = { SYMBOLS, getQuotes, getHistory };
