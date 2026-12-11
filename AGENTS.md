# Instructions for AI coding agents

This repository is a company-level stock desk for Indonesian (IDX) listed companies: a Cloudflare Worker that reads the Arthara data API, and a page with ten tabs (Overview, Technicals, Sector, Flow & ownership, Financials, Valuation, Macro, Company, Signals, The view). Read this file before you change anything. Claude Code, Codex, Gemini CLI, Cursor, Copilot and any other agent follow the same rules.

## How it fits together

| File | Does |
|---|---|
| `src/arthara.js` | The API client (key from the `ARTHARA_API_KEY` secret; two calls in flight; waits on 429; follows `meta.next_cursor`; keeps answers 10 minutes in memory so tabs share calls). `fetchCompanies()` lists every company and, on plans with theme data, its Arthara themes. `SECTIONS` holds one fetcher per tab; `SECTION_COST` is what each tab charges the rate limits. Batched calls split to the plan's batch size by themselves. |
| `src/themes.js` | Which macro series move which business: `THEME_DRIVERS` (every Arthara theme, with the reason) and industry rules for companies without a theme. `driversFor()` picks. |
| `src/indicators.js` | Technical indicators, pure: SMA, EMA, RSI, MACD, Bollinger, ATR, volatility, drawdown, correlation, weekly and monthly resampling. |
| `src/facts.js` | One builder per tab: raw rows in, named facts and chart series out, no network. `viewPrompt()` builds the prompt for the view. |
| `src/valuation.js` | `chooseMethod()`: one valuation method per company, from its statement template, its industry and (for industrials) its business segments. Pure. |
| `src/worker.js` | `GET /api/tickers` (every company with its themes, cached a day), `GET /api/desk/:ticker/:section` (one tab, cached 10 minutes), `GET /api/view/:ticker` (Workers AI writes the view from every tab's facts). Unknown codes are refused before any call. Fresh work passes two rate limits counted in Arthara calls. Everything else is a static file from `public/`. |
| `public/` | `index.html`, `style.css` (all design tokens), `charts.js` (SVG charts, no library), `app.js` (search, tabs, drawing; loads a tab only when it is opened). |
| `DESIGN.md` | The design rules. Follow them for every visual change. |

## Rules

1. **The key stays on the server.** Never put an Arthara key in `public/`, in `wrangler.jsonc`, in a commit or in chat. Locally it lives in `.dev.vars` (gitignored); deployed, it is a secret set with `npx wrangler secret put ARTHARA_API_KEY`. Never print it.
2. **Numbers come from facts, never from the model.** Compute every number in `src/facts.js` or `src/indicators.js`. The page formats and draws facts; the model only writes words around facts it is given and cites each by its key in square brackets.
3. **Every number shows its date.** Keep the `as_of` from each answer and show it.
4. **Spend the plan carefully.** A tab loads only when opened; keep it that way. Keep the cache headers and the rate limits. Add a call only when a panel needs it, say how many calls it adds, and update `SECTION_COST`. The defaults are set for the Analyst plan (150 calls a minute per family, `ARTHARA_CONCURRENCY` 3 in flight, 5 tickers per batched call, monthly 37,000 market, 10,000 financials and 3,000 macro calls); on Investor (60, 2, 3) set `ARTHARA_CONCURRENCY` to 2 and `TOTAL_LIMIT` to 55. A key may be used from 5 addresses a day on Analyst: the deployed Worker is one. The one call added for the valuation method, `/fundamentals/segments` (cost 2), is made only for industrials whose label can hide a mining business, in the Overview, Valuation and Signals tabs, and `sectionCost()` adds it.
5. **A failed call breaks one panel, not the tab.** Fetchers go through `gather()`; data that needs a higher plan comes back as `null` and the page says which plan it needs.
6. **Macro follows the business.** Drivers come from the company's Arthara theme, else its industry code, never from a fixed list. Show why, and show the measured co-movement, labelled as a measure of the past.
7. **Signals are rules, not predictions.** Each scorecard line keeps its rule in its reading, so a reader can check it. A setup history always shows the number of past cases and the "any day" baseline beside it, never only the hit rate, and counts each entry into the setup once (not every day spent in it). Never look past the data: a case needs its full 20 trading days of outcome.
8. **One valuation method per company.** `chooseMethod()` in `src/valuation.js` decides it; every tab, the scorecard and the view prompt use that one multiple. Banks, insurers and finance companies: P/B read with ROE, never EV (the API says `not_for_financials`). Property developers: discount to NAV, with P/B as the stand-in because the data has no NAV, and say so. Holding companies: sum of the parts or discount to NAV, with P/B as the stand-in. Coal, metals, oil and gas, cement, telecoms, towers, utilities, plantations and infrastructure: EV/EBITDA. Consumer, retail, healthcare, industrials and tech with a profit: P/E. A multiple that cannot be read (a loss) falls back to EV/Sales. Decide from the business (template, industry, segments), not only the IDX sector label. Never score a company on a multiple that is wrong for its business.
9. **Follow DESIGN.md.** Use the tokens in `style.css`; green and red only for signed changes; one accent.
10. **No new dependencies or frameworks** unless the person asks. The page is plain HTML, CSS and JavaScript on purpose.
11. **Test what you change.** `npm test` runs the indicator and facts tests (seconds, no network). For a page change, run `npm run dev` and look at every tab you touched in a browser.
12. **Not investment advice.** Keep that line in the footer and in the view.

## Arthara API in one screen

Base `https://data.arthara.id/v1`, header `Authorization: Bearer <key>`. Every answer is `{ data, meta: { as_of, cost, next_cursor } }`; an error is `{ error: { code, message } }` (`invalid_key`, `plan_upgrade_required`, `batch_too_large`, `cooldown`, `invalid_params`, `rate_limited`). The full reference: https://arthara.id/api (and `/v1/openapi.json` with your key).

| Endpoint | Tab | Plan |
|---|---|---|
| `/tickers?limit=1000` | search, sectors and industry codes | any |
| `/themes`, `/themes/{slug}/members` | each company's themes, for macro drivers and peers | Analyst |
| `/prices/daily?ticker&from&adjusted=true&limit=1000` | Overview, Technicals, Macro (two years in one call) | any |
| `/fundamentals/valuation?ticker` | market cap, enterprise value, EV/EBITDA, EV/EBIT, EV/sales, P/E, P/B, yields (batchable) | any |
| `/fundamentals/segments?ticker&period_type=annual&measure=revenue` | revenue by business segment, to see what a company mostly does (Overview, Valuation, Signals; industrials only) | any |
| `/fundamentals/snapshot?ticker&fields=` | latest figures (`/fundamentals/fields` lists them; batchable) | any |
| `/fundamentals/history?ticker&fields=` | margins and ROE by quarter | any |
| `/fundamentals/statements?ticker&statement=income_statement&period_type=quarter` | quarterly revenue and net profit | any |
| `/fundamentals/industry-metrics?ticker` | industry figures (a bank's NPL, a miner's reserves) | any |
| `/prices/beta` | Technicals | any |
| `/prices/relative-strength` | Sector: returns against the IHSG and the sector index | any |
| `/indexes/{index_code}/prices` | Sector: the sector index (`SECTOR_INDEX` in `src/arthara.js`) and `IHSG`, for the relative strength lines | any |
| `/signals/rotation?universe=sectors[&date]`, `?universe=stocks&sector_code=` | Sector: the rotation map (weekly snapshots) and the stock among its sector's stocks | Analyst |
| `/signals/wyckoff` | Technicals | Analyst |
| `/broker-summary`, `/foreign-flow`, `/broker-flow/accumulation` | Flow (accumulation and period sums need Analyst) | any |
| `/ownership/holders`, `/ownership/composition`, `/ownership/insider-transactions` | Ownership | any |
| `/dividends` | Financials | any |
| `/macro/series/{id}?from&limit=1000` | Macro (`/macro/series` lists every series) | any |
| `/companies/{ticker}/profile` | Company: description, boards, subsidiaries, IPO, index lists | any |
| `/calendar/events` (92-day window), `/corporate-actions` | Company | any |
