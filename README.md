# Futures level converter

Type an SPX level or a QQQ level. The page gives you NDX, NQ, MNQ, ES and MES.

- **Live factors** from Yahoo Finance: NDX/SPX, NDX/QQQ, ES − SPX and NQ − NDX.
- **Charts** for SPX, QQQ, NQ and ES (1 day, 5 days, 1 month).
- **Dealer gamma (GEX)** for SPX and NDX: call wall, put wall, gamma flip, the strikes with the most gamma and the most open interest, IV walls, and a bar chart by strike. Windows: 30 days, 90 days or all expiries.
- **Self-check** runs on every change: nine relations must hold.
- Works as a **plain file**: open `public/index.html` and the conversion still works. Live quotes and charts are an extra.

## Files

| Path | What it is |
| --- | --- |
| `public/index.html` | the page markup |
| `public/styles.css` | the look and the animations |
| `public/app.js` | conversion, self-check, live factors, charts and the GEX panel |
| `worker/index.js` | Cloudflare Worker: serves the page and the quote and GEX routes |
| `api/*.js` | the same routes for Node and for Vercel |
| `server.js` | local Node server (`npm start`) |
| `vercel.json` | Vercel: static output `public/`, framework Other |

## Run it locally

```bash
npm start        # or: node server.js
```

Open http://localhost:3000.

## Hosting

Two live copies of the same files:

- **Freebuff Sites**: https://futures-level-converter-1yb4p7.freebuff.site/ (from `sites.manifest.json`, site id `9f2c4a11-5e63-4c2a-9b1d-7d5f0c3a8e21`).
- **Vercel**: https://futures-level-converter-live-elucidly28-ops.vercel.app/ (project `futures-level-converter-live`).
  - `vercel.json` sets `framework: null` (Other) and `outputDirectory: public`, so `public/` is the site and `api/` holds the functions.
  - Node 26 is required by Vercel now: see `engines` in `package.json`.
  - A push to GitHub does not deploy by itself. Make a deployment from the Vercel dashboard, or link the repo there with the GitHub app to turn on automatic deploys.

No keys are needed for either host.

| Route | What it returns |
| --- | --- |
| `GET /api/quotes` | last price for SPX, NDX, QQQ, ES, NQ |
| `GET /api/history?range=1d\|5d\|1mo` | chart points for the four instruments |
| `GET /api/gex?scope=30\|90\|all` | dealer gamma levels for SPX and NDX |

## How the numbers work

```
NDX  = SPX × (NDX/SPX)      or   QQQ × (NDX/QQQ)
QQQ  = NDX ÷ (NDX/QQQ)
ES   = SPX + (ES − SPX)      MES = ES
NQ   = NDX + (NQ − NDX)      MNQ = NQ
```

The bases are measured from live quotes: live future minus the last cash level. When the cash market is closed, the base also holds the overnight gap, so ES and NQ match the live futures and your broker's chart. The bases are rebuilt every 60 seconds, so a contract roll is picked up at the next refresh.

The Nasdaq-100 is not 40 × QQQ. The ratio is about 41 and drifts up over time. If a number does not match your broker, set the factors from two quotes taken at the same minute.

## Dealer gamma (GEX)

`/api/gex` reads the full Cboe delayed option chain for `_SPX` and `_NDX` (about 15 minutes old, no key).

```
GEX of one contract = gamma × open interest × 100 × price² × 1%
calls count plus, puts count minus
```

- **Call wall**: the strike above the price with the most call gamma.
- **Put wall**: the strike below the price with the most put gamma.
- **Gamma flip**: the price where net gamma by strike changes sign, nearest the price.
- **Most open interest**: the strikes where the most contracts are open.
- **IV walls**: the top two strikes within 5% of the price with the most implied volatility × open interest. Options cost the most at those strikes.
- **Negative gamma zone**: the shaded part of the chart where net gamma by strike is below zero. There, dealer hedging adds to moves in both directions.
- **Dealer break-even, 1 day**: two levels, one up and one down. A hedged dealer book earns `½ × gamma × move²` and pays theta. The move where they cancel is the break-even move. Inside the band the book loses and outside it gains when dealer gamma is positive; the sign flips when dealer gamma is negative. Only strikes within 10% of the price count.

The sign is a model, not a fact: no public source shows what dealers hold. The usual guess is that dealers are long calls and short puts. Open interest is from the last close. The chain is cached for five minutes on the server.

Quotes and charts come from Yahoo Finance, and the option chain from Cboe. All can be delayed. Not investment advice.
