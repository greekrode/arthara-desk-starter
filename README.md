# Alpha Desk starter

A company-level stock desk for every Indonesian (IDX) listed company, on [Arthara](https://arthara.id/api) data, that you deploy as your own website on Cloudflare's free plan.

Search any of the 900-plus listed companies by code, name or theme, or browse them all by sector. Each company gets ten tabs:

| Tab | What it shows |
|---|---|
| Overview | price with 50- and 200-day averages, returns, the business in numbers, what the company does |
| Technicals | Bollinger bands, RSI, MACD, volume, beta, volatility, drawdown, Wyckoff phase |
| Sector | relative strength lines (stock against its sector, sector against the IHSG), a rotation map of the 11 sectors with 4-week tails, where the stock sits among its sector's stocks, returns against the IHSG and the sector index |
| Flow & ownership | brokers, foreign flow, holders, foreign share, insider trades |
| Financials | quarterly revenue and profit, margins, cash flow and balance sheet (or bank health), dividends, industry figures |
| Valuation | the company's own valuation method and why (P/B with ROE for a bank, NAV or P/B for property, EV/EBITDA for a coal miner, P/E for a consumer company), market cap to enterprise value, every other multiple against peers, a sortable peer table, a value-against-return scatter |
| Macro | the outside series that move the company's theme or industry, and how closely the stock moved with each |
| Company | business description, boards, subsidiaries, IPO, index lists, calendar |
| Signals | a scorecard of 8 signals scored by fixed rules (trend, momentum, strength against the IHSG, foreign and big-broker flow, the company's own valuation multiple against its peers), the stock's alpha and beta against the IHSG over a year, and every past time in 5 years it entered today's technical setup, with how it did against the IHSG 20 trading days later |
| The view | an AI model writes a short view from every tab's facts only, each number cited by its key |

Not investment advice.

![The Overview tab for PTBA](docs/desk.png)

| Valuation against theme peers | Macro tied to the theme |
|---|---|
| ![Valuation](docs/valuation.png) | ![Macro](docs/macro.png) |

![The Signals tab for ANTM: a scorecard, alpha against the IHSG, and the setup's history](docs/signals.png)

## What you need

- An Arthara API key on the **Analyst** plan: [arthara.id/api](https://arthara.id/api). Every endpoint the desk calls is in it, including themes (theme-based macro and peers), Wyckoff phases and broker accumulation. The Investor plan works too, with industry rules in place of themes; set `ARTHARA_CONCURRENCY` to 2 and `TOTAL_LIMIT` to 55. A tab costs 3 to 8 calls the first time, then nothing for 10 minutes.
- A free Cloudflare account: [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up).
- Node.js 20 or newer.

## Deploy it (5 commands)

```sh
git clone https://github.com/greekrode/arthara-desk-starter my-alpha-desk
cd my-alpha-desk
npm install
npx wrangler login                          # opens Cloudflare in your browser
npx wrangler secret put ARTHARA_API_KEY     # paste your key when asked; it is stored encrypted on Cloudflare
npx wrangler deploy                         # prints your address: https://my-alpha-desk.<you>.workers.dev
```

Change `"name"` in `wrangler.jsonc` first if you want a different address.

## Run it on your computer

```sh
cp .dev.vars.example .dev.vars    # then put your key in .dev.vars (never commit it; it is gitignored)
npm run dev                       # http://localhost:8787
npm test                          # the facts tests, no network
```

## The view

**Write the view** reads every tab's facts (about 40 Arthara calls the first time, none within 10 minutes) and sends them, about 3,000 tokens, to a Workers AI model with one rule: use only these facts and cite each number by its key. It returns a thesis, one piece of evidence from each of eight areas (the signals and their setup history are the eighth), two conditions that would change its mind, a stance and a confidence. Reading the tabs takes under a second; the model takes about 5 to 10 seconds, and about 150 of Cloudflare's free 10,000 daily neurons (so about 60 views a day per Cloudflare account). The same view within 10 minutes comes back from the cache.

## Your key and addresses

The Analyst plan lets a key be used from 5 different internet addresses a day. Your deployed desk counts as one, whoever opens it: every Cloudflare Worker reaches Arthara from the same address. `npm run dev` on your laptop counts as your laptop's address, and a different network (home, office, phone hotspot) is another. If you see `ip_limit_reached`, the count restarts at 00:00 WIB.

## Change it with an AI agent

The repository carries its own rules for coding agents: [`AGENTS.md`](AGENTS.md) (how it fits together, the API, what never to do) and [`DESIGN.md`](DESIGN.md) (the look). Claude Code, Codex, Gemini CLI, Cursor and Copilot read them. Ready-made prompts, including one that builds the whole desk from nothing, are in [`PROMPTS.md`](PROMPTS.md).

## How it works

```
browser ──► Cloudflare Worker ──► data.arthara.id   (your key stays on the Worker)
   ▲             │
   └── public/   └──► Workers AI                    (writes the view from the facts)
```

- `src/arthara.js` calls the API: one fetcher per tab, two calls at a time, shared answers for 10 minutes.
- `src/themes.js` says which macro series move which theme or industry, and why.
- `src/indicators.js` and `src/facts.js` turn rows into named facts. The model never computes a number.
- `src/worker.js` serves `/api/tickers`, `/api/desk/:ticker/:tab` and `/api/view/:ticker`; everything else is the page in `public/`.

Settings in `wrangler.jsonc`: `VISITOR_LIMIT` and `TOTAL_LIMIT` cap fresh work a minute, counted in Arthara calls (cache hits are free), so a shared address cannot run through your plan; the default fits the Investor plan. Remove the `ai` block if you do not want Workers AI (the page then offers the prompt to copy into your own assistant). Which macro series each theme or industry gets is in `src/themes.js`.

## Costs

Cloudflare's free plan gives 100,000 Worker requests a day and 10,000 Workers AI neurons a day (a view uses a few hundred). Arthara calls count against your plan; the 10-minute cache means a refresh within that time costs nothing.

## Licence

MIT. Data is © its providers via Arthara and subject to Arthara's terms.
