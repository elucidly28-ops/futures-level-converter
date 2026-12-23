(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const qsa = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));

  const DEFAULTS = {
    inSpx: "7301.33",
    inQqq: "677.90",
    spxToNdx: "3.8112",
    ndxToQqq: "41.0485",
    esBasis: "55.17",
    basis: "177.49",
    ptMoveEs: "50",
    ptMove: "100",
  };
  const FACTOR_IDS = ["spxToNdx", "ndxToQqq", "esBasis", "basis"];
  const LEVEL_IDS = ["inSpx", "inQqq"];
  const STORE_KEY = "spxconv.v2";
  const LIVE_OK = location.protocol === "http:" || location.protocol === "https:";
  const MAX_SKEW = 900; // seconds between the cash time and the futures time

  const num = (id) => {
    const v = parseFloat($(id).value);
    return Number.isFinite(v) ? v : NaN;
  };
  const show = (v) => (Number.isFinite(v) ? v.toFixed(2) : "—");
  const money = (v) => (v >= 0 ? "+$" : "−$") + Math.abs(v).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const pts = (v) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(2) + " pts";
  const signed = (v) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(2);
  const pct = (v) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(2) + "%";

  let anchor = "spx";
  let lastLive = null;

  /* ---------------- state ---------------- */
  function save() {
    try {
      const s = { anchor: anchor, factorsOpen: document.querySelector("details.factors").open };
      LEVEL_IDS.concat(FACTOR_IDS, ["ptMoveEs", "ptMove"]).forEach((id) => { s[id] = $(id).value; });
      localStorage.setItem(STORE_KEY, JSON.stringify(s));
    } catch (e) { /* storage off: fine */ }
  }

  function load() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(STORE_KEY) || "null"); } catch (e) { s = null; }
    if (!s) return;
    LEVEL_IDS.concat(FACTOR_IDS, ["ptMoveEs", "ptMove"]).forEach((id) => {
      if (typeof s[id] === "string" && s[id] !== "") $(id).value = s[id];
    });
    if (typeof s.factorsOpen === "boolean") document.querySelector("details.factors").open = s.factorsOpen;
    if (s.anchor === "qqq" || s.anchor === "spx") setAnchor(s.anchor, true);
  }

  /* ---------------- conversion ---------------- */
  function factors() {
    let a = num("spxToNdx");
    let b = num("ndxToQqq");
    let es = num("esBasis");
    let nq = num("basis");
    if (!(a > 0)) a = Number(DEFAULTS.spxToNdx);
    if (!(b > 0)) b = Number(DEFAULTS.ndxToQqq);
    if (!Number.isFinite(es)) es = 0;
    if (!Number.isFinite(nq)) nq = 0;
    return { a: a, b: b, es: es, nq: nq };
  }

  function convert() {
    const f = factors();
    const spxIn = num("inSpx");
    const qqqIn = num("inQqq");
    const useSpx = anchor === "spx";
    let ndx;
    if (useSpx) ndx = Number.isFinite(spxIn) ? spxIn * f.a : NaN;
    else ndx = Number.isFinite(qqqIn) ? qqqIn * f.b : NaN;
    const spx = ndx / f.a;
    const qqq = ndx / f.b;
    return {
      useSpx: useSpx, spxIn: spxIn, qqqIn: qqqIn,
      ndx: ndx, spx: spx, qqq: qqq,
      es: spx + f.es, mes: spx + f.es,
      nq: ndx + f.nq, mnq: ndx + f.nq,
    };
  }

  function flash(el) {
    if (!el) return;
    el.classList.remove("flash");
    void el.offsetWidth;
    el.classList.add("flash");
  }

  function setText(el, text) {
    if (!el || el.textContent === text) return;
    el.textContent = text;
    flash(el);
  }

  function render() {
    const f = factors();
    const c = convert();
    const ok = Number.isFinite(c.ndx) && c.ndx > 0;

    setText($("oNdx"), show(c.ndx));
    setText($("oNq"), show(c.nq));
    setText($("oMnq"), show(c.mnq));
    setText($("oEs"), show(c.es));
    setText($("oMes"), show(c.mes));
    setText($("oBases"), Number.isFinite(c.spx) ? "ES " + signed(f.es) + " · NQ " + signed(f.nq) : "—");

    $("hintSpx").textContent = ok ? "This level is SPX " + c.spx.toFixed(2) : "";
    $("hintQqq").textContent = ok ? "This level is QQQ " + c.qqq.toFixed(2) : "";

    const mis = $("mismatch");
    mis.className = "mismatch";
    if (Number.isFinite(c.spxIn) && Number.isFinite(c.qqqIn) && c.spxIn > 0 && c.qqqIn > 0) {
      const ndxSpx = c.spxIn * f.a;
      const ndxQqq = c.qqqIn * f.b;
      const diffPct = (Math.abs(ndxSpx - ndxQqq) / ndxSpx) * 100;
      if (diffPct < 0.05) {
        mis.textContent = "Your two levels agree";
        mis.classList.add("ok");
      } else {
        mis.textContent = "Levels " + diffPct.toFixed(2) + "% apart: NDX " + ndxSpx.toFixed(2) + " from SPX, " + ndxQqq.toFixed(2) + " from QQQ";
        if (diffPct > 1) mis.classList.add("warn");
      }
    } else {
      mis.textContent = "";
    }

    $("tEsPx").textContent = show(c.es);
    $("tMesPx").textContent = show(c.mes);
    $("tSpxPx").textContent = show(c.spx);
    $("tNqPx").textContent = show(c.nq);
    $("tMnqPx").textContent = show(c.mnq);
    $("tQqqPx").textContent = show(c.qqq);
    $("tNdxPx").textContent = show(c.ndx);

    const moveEs = num("ptMoveEs");
    const moveNq = num("ptMove");
    const pnl = (el, v) => {
      el.textContent = v;
      const sign = v.indexOf("−") === 0 ? "neg" : "pos";
      el.className = "mono " + (v === "—" ? "" : sign);
    };
    pnl($("tSpxPnl"), Number.isFinite(moveEs) ? pts(moveEs) : "—");
    pnl($("tEsPnl"), Number.isFinite(moveEs) ? money(moveEs * 50) : "—");
    pnl($("tMesPnl"), Number.isFinite(moveEs) ? money(moveEs * 5) : "—");
    pnl($("tNdxPnl"), Number.isFinite(moveNq) ? pts(moveNq) : "—");
    pnl($("tNqPnl"), Number.isFinite(moveNq) ? money(moveNq * 20) : "—");
    pnl($("tMnqPnl"), Number.isFinite(moveNq) ? money(moveNq * 2) : "—");
    pnl($("tQqqPnl"), Number.isFinite(moveNq) && f.b > 0 ? money(moveNq / f.b) : "—");

    let warn = "";
    if (ok && (c.spx < 1000 || c.spx > 20000)) warn = "Check the factors. SPX at " + c.spx.toFixed(2) + " is far from a normal level.";
    else if (ok && (c.ndx < 5000 || c.ndx > 60000)) warn = "Check the factors. NDX at " + c.ndx.toFixed(2) + " is far from a normal level.";
    $("warn").textContent = warn;

    if (ok) {
      $("eqNote").textContent =
        "1 ES = 10 MES, and 1 NQ = 10 MNQ, in dollar exposure. One NQ point = " +
        (20 * f.b).toFixed(1) + " QQQ shares. One ES point = " + ((50 * f.b) / f.a).toFixed(0) + " QQQ shares.";
      $("formulaLine").textContent =
        "NDX = " + (c.useSpx ? "SPX × " + f.a : "QQQ × " + f.b) +
        "  ·  ES = SPX + " + f.es + "  ·  MES = ES  ·  NQ = NDX + " + f.nq + "  ·  MNQ = NQ" +
        "  ·  QQQ = NDX ÷ " + f.b;
    } else {
      $("eqNote").textContent = "—";
      $("formulaLine").textContent = "Type an SPX level or a QQQ level.";
    }

    qsa('[data-anchor]').forEach((b) => {
      b.setAttribute("aria-pressed", b.getAttribute("data-anchor") === anchor ? "true" : "false");
    });

    runSelfCheck();
  }

  /* ---------------- self-check ---------------- */
  function selfCheck() {
    const fails = [];
    let total = 0;
    const near = (x, y, tol) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) <= (tol || 1e-6);
    const check = (ok, name) => { total++; if (!ok) fails.push(name); };
    const f = factors();
    const c = convert();
    if (!Number.isFinite(c.ndx)) return { fails: ["no level typed"], total: 0, typed: false };
    check(near(c.ndx / c.spx, f.a, 1e-6), "NDX/SPX");
    check(near(c.ndx / c.qqq, f.b, 1e-6), "NDX/QQQ");
    check(near(c.es - c.spx, f.es, 1e-6), "ES−SPX");
    check(near(c.mes - c.spx, f.es, 1e-6), "MES−SPX");
    check(near(c.nq - c.ndx, f.nq, 1e-6), "NQ−NDX");
    check(near(c.mnq - c.ndx, f.nq, 1e-6), "MNQ−NDX");
    check(c.mes === c.es, "MES≠ES");
    check(c.mnq === c.nq, "MNQ≠NQ");
    const back = c.useSpx ? c.ndx / f.a : c.ndx / f.b;
    const typed = c.useSpx ? c.spxIn : c.qqqIn;
    check(near(back, typed, 1e-6), c.useSpx ? "SPX round trip" : "QQQ round trip");
    return { fails: fails, total: total, typed: true };
  }

  function runSelfCheck() {
    const el = $("checkLine");
    const r = selfCheck();
    if (!r.typed) el.innerHTML = '<span>·</span> Self-check: waiting for a level.';
    else if (!r.fails.length) el.innerHTML = '<span class="ok">✓</span> Self-check passed: all ' + r.total + " relations hold.";
    else el.innerHTML = '<span class="bad">!</span> Self-check failed: ' + r.fails.join(", ");
  }

  /* ---------------- live factors ---------------- */
  const et = (sec) => new Date(sec * 1000).toLocaleString("en-US", {
    timeZone: "America/New_York", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  });

  function setStatus(kind, text, src) {
    ["liveDot", "liveDot2"].forEach((id) => {
      const d = $(id);
      if (d) d.className = "dot" + (kind ? " " + kind : "");
    });
    const pill = $("livePillText");
    pill.textContent = kind === "on" ? "Live" : kind === "bad" ? "Offline" : "…";
    $("liveStatus").textContent = text;
    $("liveSrc").textContent = src || "";
  }

  function applyLive(data) {
    const q = data.quotes || {};
    lastLive = q;
    const have = (k) => q[k] && Number.isFinite(q[k].price) && q[k].price > 0;
    const notes = [];
    const closedCash = [];
    const lines = [];

    if (have("spx") && have("ndx")) {
      const a = q.ndx.price / q.spx.price;
      $("spxToNdx").value = a.toFixed(4);
      lines.push("NDX/SPX " + a.toFixed(4));
    }
    if (have("ndx") && have("qqq")) {
      const b = q.ndx.price / q.qqq.price;
      $("ndxToQqq").value = b.toFixed(4);
      lines.push("NDX/QQQ " + b.toFixed(4));
    }
    // Basis = live future minus the last cash level. During the session it is the
    // carry. With the cash market closed it also holds the gap from the last cash
    // close, which keeps the futures levels equal to the live quotes.
    if (have("es") && have("spx")) {
      const v = q.es.price - q.spx.price;
      if (Math.abs(v) <= 0.06 * q.spx.price) {
        $("esBasis").value = v.toFixed(2);
        lines.push("ES−SPX " + signed(v));
        if (Math.abs(q.es.time - q.spx.time) > MAX_SKEW) closedCash.push("S&P");
      } else {
        notes.push("S&P basis from the quotes looks wrong; kept the number in the box");
      }
    }
    if (have("nq") && have("ndx")) {
      const v = q.nq.price - q.ndx.price;
      if (Math.abs(v) <= 0.06 * q.ndx.price) {
        $("basis").value = v.toFixed(2);
        lines.push("NQ−NDX " + signed(v));
        if (Math.abs(q.nq.time - q.ndx.time) > MAX_SKEW) closedCash.push("Nasdaq");
      } else {
        notes.push("Nasdaq basis from the quotes looks wrong; kept the number in the box");
      }
    }
    if (closedCash.length) {
      notes.push("cash market closed: the bases carry the gap from the last cash close, so ES and NQ match the live futures");
    }
    if (!lines.length) {
      setStatus("bad", "Live factors: no usable quotes.", notes.join(" · "));
      render();
      return;
    }

    render();
    save();

    const cashBits = [];
    if (have("spx")) cashBits.push("SPX " + q.spx.price.toFixed(2));
    if (have("ndx")) cashBits.push("NDX " + q.ndx.price.toFixed(2));
    if (have("qqq")) cashBits.push("QQQ " + q.qqq.price.toFixed(2));
    const futBits = [];
    if (have("es")) futBits.push("ES " + q.es.price.toFixed(2));
    if (have("nq")) futBits.push("NQ " + q.nq.price.toFixed(2));
    const cashTime = Math.max(q.spx ? q.spx.time : 0, q.ndx ? q.ndx.time : 0, q.qqq ? q.qqq.time : 0);
    const futTime = Math.max(q.es ? q.es.time : 0, q.nq ? q.nq.time : 0);
    let src = "";
    if (cashBits.length) src += "Cash " + cashBits.join(" · ") + (cashTime ? " (" + et(cashTime) + " ET)" : "");
    if (futBits.length) src += (src ? "   |   " : "") + "Futures " + futBits.join(" · ") + (futTime ? " (" + et(futTime) + " ET)" : "");

    setStatus("on", "Live factors " + lines.join(" · ") + (notes.length ? " · " + notes.join(" · ") : ""), src);
  }

  async function refreshLive(manual) {
    if (!LIVE_OK) {
      setStatus("bad", "Live quotes off: this page is open as a plain file.", "The conversion uses the factors in the boxes. For live factors, serve the folder: node server.js");
      $("refreshBtn").disabled = true;
      $("autoUpdate").disabled = true;
      $("useLive").disabled = true;
      showChartMessage("Charts need the live route. Serve the folder to see them.");
      return;
    }
    if (!manual && !$("autoUpdate").checked) return;
    if (manual) setStatus("", "Live factors: loading…", "");
    try {
      const res = await fetch("/api/quotes", { cache: "no-store" });
      const data = await res.json();
      if (!data || !data.ok) throw new Error((data && data.error) || "no quotes");
      applyLive(data);
    } catch (e) {
      setStatus("bad", "Live factors off: " + (e && e.message ? e.message : "request failed") + ". Using the factors in the boxes.", "");
    }
  }

  /* ---------------- charts ---------------- */
  const RANGE_KEY = "spxconv.range";
  let range = "1d";
  const charts = {}; // key -> { pts, prevClose, prog, hover, raf }

  function fmtTime(ts, r) {
    const d = new Date(ts * 1000);
    if (r === "1mo") return d.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });
    const t = d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hour12: false });
    if (r === "5d") return d.toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "short" }) + " " + t;
    return t;
  }

  function showChartMessage(text) {
    qsa("#charts .chart").forEach((tile) => {
      const empty = tile.querySelector(".chart-empty");
      empty.textContent = text;
      empty.style.display = "grid";
    });
  }

  function draw(key) {
    const tile = document.querySelector('.chart[data-key="' + key + '"]');
    if (!tile) return;
    const canvas = tile.querySelector("canvas");
    const st = charts[key];
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 260;
    const h = canvas.clientHeight || 96;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!st || !st.pts || st.pts.length < 2) return;

    const pts = st.pts;
    let min = Infinity, max = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i][1];
      if (p < min) min = p;
      if (p > max) max = p;
    }
    if (min === max) { min -= 1; max += 1; }
    const padY = (max - min) * 0.08;
    min -= padY; max += padY;
    const x = (i) => (i / (pts.length - 1)) * w;
    const y = (p) => h - ((p - min) / (max - min)) * h;

    const rising = pts[pts.length - 1][1] >= (st.prevClose || pts[0][1]);
    const line = rising ? "#3ddc97" : "#ff7285";

    ctx.save();
    const reveal = st.prog === undefined ? 1 : st.prog;
    ctx.beginPath();
    ctx.rect(0, 0, Math.max(1, w * reveal), h);
    ctx.clip();

    // area
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, rising ? "rgba(61,220,151,.24)" : "rgba(255,114,133,.24)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i < pts.length; i++) ctx.lineTo(x(i), y(pts[i][1]));
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // line
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const px = x(i), py = y(pts[i][1]);
      if (i === 0) ctx.moveTo(px, py);
      else {
        const px0 = x(i - 1), py0 = y(pts[i - 1][1]);
        const mx = (px0 + px) / 2;
        ctx.bezierCurveTo(mx, py0, mx, py, px, py);
      }
    }
    ctx.strokeStyle = line;
    ctx.lineWidth = 1.7;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.shadowColor = rising ? "rgba(61,220,151,.45)" : "rgba(255,114,133,.45)";
    ctx.shadowBlur = 8;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.restore();

    // previous close line
    if (st.prevClose && st.prevClose > min && st.prevClose < max) {
      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = "rgba(255,255,255,.20)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y(st.prevClose));
      ctx.lineTo(w, y(st.prevClose));
      ctx.stroke();
      ctx.restore();
    }

    // hover crosshair
    if (st.hover !== null && st.hover !== undefined && st.hover >= 0 && st.hover < pts.length) {
      const hx = x(st.hover), hy = y(pts[st.hover][1]);
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,.28)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, 0);
      ctx.lineTo(hx, h);
      ctx.stroke();
      ctx.fillStyle = line;
      ctx.beginPath();
      ctx.arc(hx, hy, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      // last point dot
      const lx = x(pts.length - 1), ly = y(pts[pts.length - 1][1]);
      ctx.fillStyle = line;
      ctx.beginPath();
      ctx.arc(lx - 1, ly, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function animate(key) {
    const st = charts[key];
    if (!st) return;
    if (st.raf) cancelAnimationFrame(st.raf);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { st.prog = 1; draw(key); return; }
    const start = performance.now();
    const DUR = 720;
    st.prog = 0;
    const step = (now) => {
      const t = Math.min(1, (now - start) / DUR);
      st.prog = 1 - Math.pow(1 - t, 3);
      draw(key);
      if (t < 1) st.raf = requestAnimationFrame(step);
    };
    st.raf = requestAnimationFrame(step);
  }

  function paintCard(key, series, animateIt, prev) {
    const tile = document.querySelector('.chart[data-key="' + key + '"]');
    if (!tile || !series || !series.points || !series.points.length) return;
    const pts = series.points;
    const last = pts[pts.length - 1][1];
    if (!Number.isFinite(prev)) prev = pts[0][1];
    charts[key] = { pts: pts, prevClose: prev, prog: 0, hover: null };
    tile.querySelector(".cval").textContent = last.toFixed(2);
    const chg = tile.querySelector(".cchg");
    if (Number.isFinite(prev) && prev > 0) {
      const d = last - prev;
      chg.textContent = pct((d / prev) * 100);
      chg.className = "cchg " + (Math.abs(d) < 0.005 ? "flat" : d > 0 ? "up" : "down");
    }
    tile.querySelector(".chart-empty").style.display = "none";
    if (animateIt) animate(key);
    else { charts[key].prog = 1; draw(key); }
  }

  async function loadCharts(force) {
    if (!LIVE_OK) return;
    try {
      const res = await fetch("/api/history?range=" + range, { cache: "no-store" });
      const data = await res.json();
      if (!data || !data.ok) throw new Error((data && data.error) || "no chart data");
      const series = data.series || {};
      const keys = Object.keys(series);
      // The futures trade before the cash market opens, so the multi-day windows
      // start at different times. Trim them to one start so the charts compare.
      if (range !== "1d" && keys.length > 1) {
        const latestStart = Math.max.apply(null, keys.map((k) => series[k].points[0][0]));
        keys.forEach((k) => {
          series[k].points = series[k].points.filter((p) => p[0] >= latestStart);
          series[k].prevClose = null;
        });
      }
      const animateIt = force || !Object.keys(charts).length;
      keys.forEach((k) => {
        const prev = Number.isFinite(series[k].prevClose) ? series[k].prevClose : series[k].points[0][1];
        paintCard(k, series[k], animateIt, prev);
      });
    } catch (e) {
      showChartMessage("Charts are off: no live data. The conversion still works.");
    }
  }

  // hover
  qsa("#charts .chart").forEach((tile) => {
    const key = tile.getAttribute("data-key");
    const canvas = tile.querySelector("canvas");
    const tip = tile.querySelector(".tip");
    const box = tile.querySelector(".canvasbox");

    function move(ev) {
      const st = charts[key];
      if (!st || !st.pts) return;
      const rect = canvas.getBoundingClientRect();
      const rx = Math.min(Math.max(0, ev.clientX - rect.left), rect.width);
      const idx = Math.round((rx / rect.width) * (st.pts.length - 1));
      st.hover = idx;
      draw(key);
      const p = st.pts[idx];
      tip.innerHTML = '<span class="tt">' + fmtTime(p[0], range) + " ET</span>" + p[1].toFixed(2);
      tip.style.left = Math.min(Math.max(rect.width * (idx / (st.pts.length - 1)), 30), rect.width - 30) + "px";
      tip.style.top = "8px";
      tip.style.opacity = "1";
    }
    function leave() {
      const st = charts[key];
      if (st) { st.hover = null; draw(key); }
      tip.style.opacity = "0";
    }
    box.addEventListener("pointermove", move);
    box.addEventListener("pointerleave", leave);
    box.addEventListener("touchmove", (e) => { if (e.touches[0]) move(e.touches[0]); }, { passive: true });
  });

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      Object.keys(charts).forEach(draw);
      ["spx", "ndx"].forEach(drawGex);
    }, 120);
  });

  /* ---------------- dealer gamma (GEX) ---------------- */
  const GEX_SCOPE_KEY = "spxconv.gexscope";
  const gexState = { spx: null, ndx: null, prog: { spx: 1, ndx: 1 }, raf: {} };
  // Zoom window per tile, in strike space. null means the full range.
  const gexView = { spx: null, ndx: null };
  // The strike range and pixel box that the last draw used, so the pointer
  // handlers can turn a screen position back into a strike.
  const gexDrawn = { spx: null, ndx: null };
  let gexScope = "90";
  const fmtK = (v) => Math.round(v).toLocaleString("en-US");

  const bn = (v) => {
    const a = Math.abs(v) / 1e9;
    const s = a >= 10 ? a.toFixed(0) : a.toFixed(1);
    return (v >= 0 ? "+$" : "−$") + s + "bn";
  };
  const lv = (v) => (Number.isFinite(v) ? v.toFixed(2) : "—");

  function gexNote(text) {
    const el = $("gexNote");
    if (el) el.textContent = text;
  }

  function gexTile(key) {
    return document.querySelector('.gexbox[data-gex="' + key + '"]');
  }

  function drawGex(key) {
    const box = gexTile(key);
    const d = gexState[key];
    if (!box || !d || !d.rows || d.rows.length < 2) return;
    const canvas = box.querySelector("canvas");
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 320;
    const h = canvas.clientHeight || 190;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const all = d.rows;
    const fullLo = all[0].k;
    const fullHi = all[all.length - 1].k;
    let kMin = fullLo;
    let kMax = fullHi;
    const v = gexView[key];
    if (v) {
      kMin = Math.max(fullLo, v.lo);
      kMax = Math.min(fullHi, v.hi);
    }
    let rows = all.filter((r) => r.k >= kMin - 1e-6 && r.k <= kMax + 1e-6);
    if (rows.length < 2) {
      gexView[key] = null;
      rows = all;
      kMin = fullLo;
      kMax = fullHi;
    }
    const span = Math.max(1e-9, kMax - kMin);
    const y = (k) => h - 6 - ((k - kMin) / span) * (h - 12);
    let maxAbs = 0;
    rows.forEach((r) => { if (Math.abs(r.net) > maxAbs) maxAbs = Math.abs(r.net); });
    if (!(maxAbs > 0)) return;
    gexDrawn[key] = { lo: kMin, hi: kMax, h: h, fullLo: fullLo, fullHi: fullHi, spot: d.spot };
    const gutter = 46; // room for the strike labels on the right
    const plotW = Math.max(40, w - gutter);
    const cx = plotW / 2;
    const half = cx - 8;

    // Short-gamma zone: where the smoothed net gamma sits below zero, dealer
    // hedging adds to moves. Shade it first so the rest sits on top.
    const sm = rows.map((r, i) => {
      let sum = 0;
      let n = 0;
      for (let j = Math.max(0, i - 2); j <= Math.min(rows.length - 1, i + 2); j++) {
        sum += rows[j].net;
        n++;
      }
      return sum / n;
    });
    let shadeFrom = null;
    for (let i = 0; i < rows.length; i++) {
      if (sm[i] < 0 && shadeFrom === null) shadeFrom = rows[i].k;
      if (sm[i] >= 0 && shadeFrom !== null) {
        ctx.fillStyle = "rgba(255,114,133,.07)";
        ctx.fillRect(0, y(rows[i].k), plotW, y(shadeFrom) - y(rows[i].k));
        shadeFrom = null;
      }
    }
    if (shadeFrom !== null) {
      ctx.fillStyle = "rgba(255,114,133,.07)";
      ctx.fillRect(0, 0, plotW, y(shadeFrom));
    }

    // strike grid, under the bars. More lines when zoomed in, and the strike
    // number is printed on every line so the level of a big bar is readable.
    ctx.font = "500 9.5px ui-monospace, SFMono-Regular, Menlo, monospace";
    const lines = Math.min(9, Math.max(4, Math.round(h / 26)));
    for (let i = 0; i < lines; i++) {
      const k = kMin + (span * i) / (lines - 1);
      const yy = y(k);
      ctx.strokeStyle = "rgba(255,255,255,.055)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, yy);
      ctx.lineTo(plotW, yy);
      ctx.stroke();
      ctx.fillStyle = "rgba(143,160,179,.8)";
      ctx.textAlign = "left";
      ctx.fillText(fmtK(k), plotW + 5, Math.min(h - 1, yy + 3));
    }

    // zero line
    ctx.strokeStyle = "rgba(255,255,255,.14)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, h);
    ctx.stroke();

    if (d.spot >= kMin && d.spot <= kMax) {
      const sy = y(d.spot);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = "rgba(232,238,245,.55)";
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(plotW, sy);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = "rgba(232,238,245,.85)";
      ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.fillText("spot " + d.spot.toFixed(0), cx, Math.max(9, sy - 6));
    }

    const p = gexState.prog[key] === undefined ? 1 : gexState.prog[key];
    const bh = Math.max(1.5, ((h - 12) / rows.length) * 0.66);
    rows.forEach((r) => {
      const len = (Math.abs(r.net) / maxAbs) * half * p;
      if (len < 0.4) return;
      const yy = y(r.k);
      ctx.fillStyle = r.net >= 0 ? "rgba(61,220,151,.85)" : "rgba(255,114,133,.85)";
      if (r.net >= 0) ctx.fillRect(cx, yy - bh / 2, len, bh);
      else ctx.fillRect(cx - len, yy - bh / 2, len, bh);
    });

    // Value labels on the bars that carry the most gamma in the window, so the
    // size of each big bar reads without a mouse.
    const big = rows
      .slice()
      .sort((a, b) => Math.abs(b.net) - Math.abs(a.net))
      .slice(0, 4);
    ctx.font = "600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace";
    let lastY = -99;
    big.forEach((r) => {
      const yy = y(r.k);
      if (Math.abs(yy - lastY) < 11) return;
      lastY = yy;
      const len = (Math.abs(r.net) / maxAbs) * half * p;
      const text = fmtK(r.k) + "  " + bn(r.net);
      const tw = ctx.measureText(text).width;
      const room = r.net >= 0 ? plotW - (cx + len) : cx - len;
      const inside = room > tw + 8;
      ctx.textAlign = r.net >= 0 ? "left" : "right";
      const tx = inside ? (r.net >= 0 ? cx + len + 3 : cx - len - 3) : r.net >= 0 ? cx + 3 : cx - 3;
      ctx.fillStyle = inside ? "rgba(232,238,245,.9)" : "rgba(11,15,20,.75)";
      const ty = Math.min(h - 2, Math.max(10, yy + 3));
      if (!inside) {
        const bx = r.net >= 0 ? tx - 1 : tx - tw - 3;
        ctx.fillStyle = "rgba(11,15,20,.72)";
        ctx.fillRect(bx, ty - 9, tw + 6, 12);
        ctx.fillStyle = "rgba(232,238,245,.92)";
      }
      ctx.fillText(text, tx, ty);
    });

    // wall markers: the dashed line, then a readable label that does not stack
    const be = d.breakeven;
    const marks = [
      [d.callWall && d.callWall.strike, "#3ddc97", "call wall"],
      [d.putWall && d.putWall.strike, "#ff7285", "put wall"],
      [d.flip, "#f0b86e", "flip"],
      [be && be.up, "#b7a6ff", "break-even"],
      [be && be.down, "#b7a6ff", "break-even"],
    ]
      .filter((mk) => Number.isFinite(mk[0]) && mk[0] >= kMin && mk[0] <= kMax)
      .map((mk) => ({ y: y(mk[0]), k: mk[0], c: mk[1], t: mk[2] }))
      .sort((a, b) => a.y - b.y);

    marks.forEach((mk) => {
      ctx.save();
      ctx.setLineDash([2, 3]);
      ctx.strokeStyle = mk.c;
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.moveTo(0, mk.y);
      ctx.lineTo(plotW, mk.y);
      ctx.stroke();
      ctx.restore();
    });

    ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "left";
    let lastLabel = -99;
    marks.forEach((mk) => {
      const text = mk.t + " " + fmtK(mk.k);
      const tw = ctx.measureText(text).width;
      let ty = mk.y - 3;
      if (ty < 12) ty = 12;
      if (ty - lastLabel < 12) ty = lastLabel + 12;
      if (ty > h - 2) ty = h - 2;
      lastLabel = ty;
      ctx.fillStyle = "rgba(11,15,20,.78)";
      ctx.fillRect(2, ty - 9, tw + 6, 12);
      ctx.fillStyle = mk.c;
      ctx.fillText(text, 5, ty);
    });
  }

  function animateGex(key) {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (gexState.raf[key]) cancelAnimationFrame(gexState.raf[key]);
    if (reduce) { gexState.prog[key] = 1; drawGex(key); return; }
    const start = performance.now();
    const DUR = 560;
    gexState.prog[key] = 0;
    const step = (now) => {
      const t = Math.min(1, (now - start) / DUR);
      gexState.prog[key] = 1 - Math.pow(1 - t, 3);
      drawGex(key);
      if (t < 1) gexState.raf[key] = requestAnimationFrame(step);
    };
    gexState.raf[key] = requestAnimationFrame(step);
  }

  // Reset chip and pointer controls: wheel or pinch to zoom the strike range,
  // drag up and down to move it, double-click to go back to the full range.
  function markZoom(key) {
    const box = gexTile(key);
    if (!box) return;
    let chip = box.querySelector(".gexreset");
    if (!chip) {
      chip = document.createElement("button");
      chip.type = "button";
      chip.className = "gexreset";
      chip.textContent = "Reset zoom";
      chip.style.cssText =
        "position:absolute;right:8px;bottom:8px;z-index:3;font:600 10px ui-monospace,SFMono-Regular,Menlo,monospace;color:#cfd8e3;background:rgba(20,26,34,.92);border:1px solid rgba(255,255,255,.18);border-radius:6px;padding:3px 7px;cursor:pointer;display:none";
      chip.addEventListener("click", (ev) => {
        ev.stopPropagation();
        gexView[key] = null;
        drawGex(key);
        markZoom(key);
      });
      if (getComputedStyle(box).position === "static") box.style.position = "relative";
      box.appendChild(chip);
    }
    chip.style.display = gexView[key] ? "inline-block" : "none";
  }

  function bindGexZoom(key) {
    const box = gexTile(key);
    if (!box || box.dataset.gzoom === "1") return;
    const canvas = box.querySelector("canvas");
    const host = canvas && canvas.parentElement;
    if (!host) return;
    box.dataset.gzoom = "1";

    const strikeAt = (clientY) => {
      const g = gexDrawn[key];
      if (!g) return null;
      const rect = canvas.getBoundingClientRect();
      const py = Math.min(g.h - 6, Math.max(6, clientY - rect.top));
      return g.lo + ((g.h - 6 - py) / (g.h - 12)) * (g.hi - g.lo);
    };

    const clampView = (lo, hi) => {
      const g = gexDrawn[key];
      if (!g) return null;
      const full = g.fullHi - g.fullLo;
      let span = hi - lo;
      const minSpan = Math.max(2, full * 0.015);
      if (span < minSpan) {
        const c = (lo + hi) / 2;
        lo = c - minSpan / 2;
        hi = c + minSpan / 2;
        span = minSpan;
      }
      if (span >= full * 0.97) return null; // back to the full range
      if (lo < g.fullLo) { hi += g.fullLo - lo; lo = g.fullLo; }
      if (hi > g.fullHi) { lo -= hi - g.fullHi; hi = g.fullHi; }
      return { lo: lo, hi: hi };
    };

    host.addEventListener(
      "wheel",
      (e) => {
        const g = gexDrawn[key];
        if (!g) return;
        e.preventDefault();
        const at = strikeAt(e.clientY);
        if (at === null) return;
        const f = e.deltaY > 0 ? 1.3 : 1 / 1.3;
        gexView[key] = clampView(at - (at - g.lo) * f, at + (g.hi - at) * f);
        drawGex(key);
        markZoom(key);
      },
      { passive: false }
    );

    let drag = null;
    host.addEventListener("pointerdown", (e) => {
      const g = gexDrawn[key];
      if (!g || (e.pointerType && e.pointerType !== "mouse")) return;
      drag = { y: e.clientY, lo: g.lo, hi: g.hi };
      if (host.setPointerCapture) host.setPointerCapture(e.pointerId);
      host.style.cursor = "grabbing";
    });
    host.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const g = gexDrawn[key];
      if (!g) return;
      const shift = ((e.clientY - drag.y) / (g.h - 12)) * (drag.hi - drag.lo);
      gexView[key] = clampView(drag.lo + shift, drag.hi + shift);
      drawGex(key);
      markZoom(key);
      e.preventDefault();
    });
    const end = () => {
      if (drag) { drag = null; host.style.cursor = "grab"; }
    };
    host.addEventListener("pointerup", end);
    host.addEventListener("pointercancel", end);
    host.addEventListener("pointerleave", end);
    host.addEventListener("dblclick", () => {
      gexView[key] = null;
      drawGex(key);
      markZoom(key);
    });
    host.style.cursor = "grab";
    host.title = "Scroll to zoom, drag to move, double-click to reset";
  }

  function paintGex(key, animateIt) {
    const box = gexTile(key);
    const d = gexState[key];
    if (!box || !d) return;
    const put = (sel, text, cls) => {
      const el = box.querySelector(sel);
      if (!el) return;
      el.textContent = text;
      if (cls) el.className = sel.slice(1) + " " + cls;
    };
    box.querySelector(".gexspot").textContent = "spot " + d.spot.toFixed(2) + (d.iv30 ? " · IV30 " + d.iv30.toFixed(1) + "%" : "");
    put(".v-call", d.callWall ? d.callWall.strike.toFixed(0) + "  (" + bn(d.callWall.gex) + ")" : "—");
    put(".v-put", d.putWall ? d.putWall.strike.toFixed(0) + "  (" + bn(-d.putWall.gex) + ")" : "—");
    put(".v-flip", d.flip === null ? "none in range" : lv(d.flip));
    put(".v-top", d.top && d.top.length ? d.top.slice(0, 2).map((r) => r.strike.toFixed(0)).join(" · ") : "—");
    put(".v-oi", d.topOi && d.topOi.length ? d.topOi.slice(0, 2).map((r) => r.strike.toFixed(0)).join(" · ") : "—");
    put(".v-iv", d.ivWalls && d.ivWalls.length ? d.ivWalls.map((r) => r.strike.toFixed(0)).join(" · ") : "—");
    const be = d.breakeven;
    put(
      ".v-be",
      be
        ? be.down.toFixed(0) + " — " + be.up.toFixed(0) + "  (±" + be.pts + " pts, " + be.pct.toFixed(2) + "%) · " + be.inside + " inside"
        : "no band in this window"
    );
    put(".v-net", bn(d.netGex || 0), (d.netGex || 0) >= 0 ? "pos" : "neg");
    const empty = box.querySelector(".gexempty");
    if (empty) empty.style.display = "none";
    bindGexZoom(key);
    markZoom(key);
    if (animateIt) animateGex(key);
    else { gexState.prog[key] = 1; drawGex(key); }
  }

  async function loadGex(animateIt) {
    if (!LIVE_OK) {
      qsa(".gexempty").forEach((el) => { el.textContent = "needs the live route"; el.style.display = "grid"; });
      gexNote("Dealer gamma needs the server route. Open the hosted site, or run node server.js. The conversion still works without it.");
      return;
    }
    try {
      const res = await fetch("/api/gex?scope=" + gexScope, { cache: "no-store" });
      const data = await res.json();
      if (!data || !data.ok) throw new Error((data && data.error) || "no chain data");
      const sym = data.symbols || {};
      let got = 0;
      ["spx", "ndx"].forEach((k) => {
        if (sym[k]) { gexState[k] = sym[k]; paintGex(k, animateIt); got++; }
      });
      if (!got) throw new Error("no chain data");
      const any = sym.spx || sym.ndx;
      const win = gexScope === "all" ? "all expiries" : "next " + gexScope + " days";
      let note = "Window: " + win + ". GEX = gamma × open interest × 100 × price² × 1%. Green bars are call gamma (dealers long), red bars are put gamma (dealers short). The chart marks the call wall, the put wall and the flip, and prints the strike and the value on the four biggest bars. Scroll on a chart to zoom in on the levels near the price, drag to move, double-click to reset. IV walls are the two strikes within 5% of the price with the most IV × open interest: options cost the most there. The shaded zone is where dealers are short gamma, so their hedging adds to moves. The break-even lines are where a hedged book's gamma gain equals one day of theta.";
      if (any && any.chainAt) note += " Cboe delayed chain, " + any.chainAt + " ET.";
      if (data.missing && data.missing.length) note += " Missing: " + data.missing.join(", ") + ".";
      gexNote(note);
    } catch (e) {
      qsa(".gexempty").forEach((el) => { el.textContent = "no chain data"; el.style.display = "grid"; });
      gexNote("Dealer gamma is off: " + (e && e.message ? e.message : "chain request failed") + ". The conversion still works.");
    }
  }

  /* ---------------- toast + copy ---------------- */
  let toastTimer = null;
  function toast(text) {
    const el = $("toast");
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 1400);
  }

  qsa("[data-copy]").forEach((tile) => {
    tile.addEventListener("click", () => {
      const text = $(tile.getAttribute("data-copy")).textContent.trim();
      if (!text || text === "—") return;
      const done = () => toast("Copied " + text);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, () => toast("Copy blocked by the browser"));
      } else {
        toast("Copy is not available here");
      }
    });
  });

  /* ---------------- wiring ---------------- */
  function setAnchor(which, quiet) {
    anchor = which === "qqq" ? "qqq" : "spx";
    qsa("[data-anchor]").forEach((b) => {
      b.setAttribute("aria-pressed", b.getAttribute("data-anchor") === anchor ? "true" : "false");
    });
    if (!quiet) { render(); save(); }
  }

  LEVEL_IDS.forEach((id) => {
    const el = $(id);
    el.addEventListener("input", () => {
      setAnchor(id === "inSpx" ? "spx" : "qqq", true);
      render();
      save();
    });
    el.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      const step = parseFloat(el.getAttribute("step")) || 1;
      const big = e.shiftKey ? 10 : 1;
      const cur = parseFloat(el.value);
      const base = Number.isFinite(cur) ? cur : 0;
      const next = base + (e.key === "ArrowUp" ? 1 : -1) * step * big;
      el.value = next.toFixed(2);
      setAnchor(id === "inSpx" ? "spx" : "qqq", true);
      render();
      save();
    });
  });

  qsa("[data-anchor]").forEach((b) => b.addEventListener("click", () => setAnchor(b.getAttribute("data-anchor"))));

  qsa(".steppers button").forEach((b) => {
    b.addEventListener("click", (e) => {
      e.preventDefault();
      const el = $(b.getAttribute("data-for"));
      const step = parseFloat(b.getAttribute("data-step"));
      const cur = parseFloat(el.value);
      el.value = ((Number.isFinite(cur) ? cur : 0) + step).toFixed(2);
      setAnchor(el.id === "inSpx" ? "spx" : "qqq", true);
      render();
      save();
    });
  });

  FACTOR_IDS.concat(["ptMoveEs", "ptMove"]).forEach((id) => {
    $(id).addEventListener("input", () => { render(); save(); });
  });
  document.querySelector("details.factors").addEventListener("toggle", save);

  $("reset").addEventListener("click", () => {
    FACTOR_IDS.concat(["ptMoveEs", "ptMove"]).forEach((k) => { $(k).value = DEFAULTS[k]; });
    render();
    save();
    toast("Factors reset");
  });
  $("resetAll").addEventListener("click", () => {
    Object.keys(DEFAULTS).forEach((k) => { $(k).value = DEFAULTS[k]; });
    setAnchor("spx", true);
    render();
    save();
    toast("Reset to the starting values");
  });
  $("useLive").addEventListener("click", () => {
    if (!lastLive || !lastLive.spx || !lastLive.qqq) { toast("No live quotes yet"); return; }
    $("inSpx").value = lastLive.spx.price.toFixed(2);
    $("inQqq").value = lastLive.qqq.price.toFixed(2);
    setAnchor("spx", true);
    render();
    save();
    toast("Live levels loaded");
  });

  $("refreshBtn").addEventListener("click", () => { refreshLive(true); loadCharts(true); loadGex(true); });
  $("autoUpdate").addEventListener("change", () => {
    if ($("autoUpdate").checked) { refreshLive(true); loadCharts(true); loadGex(true); }
  });

  qsa("[data-gex-scope]").forEach((b) => {
    b.addEventListener("click", () => {
      gexScope = b.getAttribute("data-gex-scope");
      qsa("[data-gex-scope]").forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false"));
      try { localStorage.setItem(GEX_SCOPE_KEY, gexScope); } catch (e) { /* ignore */ }
      gexNote("Loading the chain…");
      loadGex(true);
    });
  });

  qsa("[data-range]").forEach((b) => {
    b.addEventListener("click", () => {
      range = b.getAttribute("data-range");
      qsa("[data-range]").forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false"));
      try { localStorage.setItem(RANGE_KEY, range); } catch (e) { /* ignore */ }
      showChartMessage("Loading chart…");
      loadCharts(true);
    });
  });

  /* ---------------- start ---------------- */
  try {
    const savedRange = localStorage.getItem(RANGE_KEY);
    if (savedRange === "5d" || savedRange === "1mo" || savedRange === "1d") {
      range = savedRange;
      qsa("[data-range]").forEach((x) => x.setAttribute("aria-pressed", x.getAttribute("data-range") === range ? "true" : "false"));
    }
    const savedGex = localStorage.getItem(GEX_SCOPE_KEY);
    if (savedGex === "30" || savedGex === "90" || savedGex === "all") {
      gexScope = savedGex;
      qsa("[data-gex-scope]").forEach((x) => x.setAttribute("aria-pressed", x.getAttribute("data-gex-scope") === gexScope ? "true" : "false"));
    }
  } catch (e) { /* ignore */ }

  load();
  render();
  refreshLive(true);
  loadCharts(false);
  loadGex(true);
  setInterval(() => {
    if (!$("autoUpdate").checked) return;
    refreshLive(false);
    loadCharts(false);
  }, 60000);
})();
