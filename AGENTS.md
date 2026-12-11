# Instructions for AI coding agents

This repository is a canvas for a company-level stock desk for Indonesian (IDX) listed companies: a Cloudflare Worker that reads the Arthara data API, and a page with a search box, a company header and one tab, Overview. You add the other tabs one at a time, by following "How to add a tab" below. Read this file and DESIGN.md before you change anything. Claude Code, Codex, Gemini CLI, Cursor, Copilot and any other agent follow the same rules.

## How it fits together

| File | Does |
|---|---|
| `src/arthara.js` | The API client (key from the `ARTHARA_API_KEY` secret; a few calls in flight; waits on 429; follows `meta.next_cursor`; keeps answers 10 minutes in memory so tabs share calls; logs every call for the page's Calls list). `fetchCompanies()` lists every company and, on plans with theme data, its Arthara themes. `SECTIONS` holds one fetcher per tab; `SECTION_COST` is what each tab charges the rate limits. `gather()` runs a fetcher's calls so that one failure breaks one panel. `batched()` splits a batched call to the plan's batch size. `optional()` turns "needs a higher plan" into `null`. |
| `src/themes.js` | Which macro series move which business: `THEME_DRIVERS` (every Arthara theme, with the reason) and industry rules for companies without a theme. `driversFor()` picks. |
| `src/indicators.js` | Technical indicators, pure: SMA, EMA, RSI, MACD, Bollinger, ATR, volatility, drawdown, correlation, weekly and monthly resampling. A toolbox: import what a tab needs, do not rewrite it. |
| `src/facts.js` | One builder per tab in `BUILDERS`: raw rows in, named facts and chart series out, no network. Shared helpers: `round`, `change`, `sum`, `median`, `last`, `tail`, `byDate`, `YEAR`. |
| `src/worker.js` | `GET /api/tickers` (every company with its themes, cached a day) and `GET /api/desk/:ticker/:section` (one tab, cached 10 minutes). Unknown codes are refused before any call. Builds each request's context: the macro drivers and the peers. Fresh work passes two rate limits counted in Arthara calls. Everything else is a static file from `public/`. |
| `public/index.html`, `public/style.css` | The page shell, and every design token and class (`.card`, `.grid`, `.s4`...`.s8`, `.facts`, `.legend`, `.chip`, `.seg`, tables). |
| `public/charts.js` | SVG charts, no library: `lineChart`, `barChart`, `groupedBars`, `hbars`, `rangeBar`, `scatter`, `rotationMap`, `attachHover`, and `esc`, `v`. Use these. Do not add a chart library. |
| `public/app.js` | Search, the ticker list, recent chips, the company header, the tab bar built from `TABS`, lazy tab loading, shared helpers (`card`, `facts`, `legend`, `failed`, `skeleton`, formatters `idr` `pct` `pp` `times` `num` `tone` `shortDate`), the Calls list, and one renderer: `renderOverview`. |
| `test/` | `indicators.test.js` (indicators and macro drivers) and `facts.test.js` (the builders). `npm test` runs them in seconds with no network. |
| `wrangler.jsonc` | The Worker's settings. The `AI` binding (used later by the view) and both rate limits are already set; a tab never needs a config change. |
| `DESIGN.md` | The design rules. Follow them for every visual change. |

## How to add a tab

A tab touches five places, in this order. The Overview tab is the worked example: the names in the example are the real ones in the code. Use the tab's id (lowercase, one word, such as `price`) as its name everywhere.

**1. Fetch the rows: `SECTIONS` and `SECTION_COST` in `src/arthara.js`.**
Add a fetcher under the tab's id. It receives the request's client `c` and the context (`{ ticker, company, peers, drivers, ... }`) and returns `gather({ name: () => call })`. One entry per Arthara call, so a failed call breaks one panel, not the tab. Use `c.call(path, params)` for one answer, `c.all(path, params, pages)` for a paged one, `batched(c, path, params, tickers)` for a batched endpoint, `optional(...)` for data that needs a higher plan. Then add the number of calls it makes to `SECTION_COST` under the same id.
```js
const prices = (c, ticker) => c.all('/prices/daily', { ticker, from: back(380), adjusted: true, limit: 500 }, 1);
export const SECTION_COST = { overview: 1 };
export const SECTIONS = {
  overview: (c, { ticker }) => gather({ prices: () => prices(c, ticker) }),
};
```

**2. Turn rows into facts: `BUILDERS` in `src/facts.js`.**
Write `buildX(raw, ctx)` and add it to `BUILDERS` under the same id. `raw` holds what each `gather` entry returned (the same names; a failed one is missing). It returns `{ facts, series }`. It is pure: no network, no clock, so it is testable.
- `facts`: named values, keyed `prefix.name`, such as `px.return_1m_pct`. Pick one short prefix per tab or data family (`px`, `flow`, `own`, `fin`, `val`, `macro`) and never reuse one for another meaning.
- `series`: the rows a chart draws, such as `{ date, close }`.
- **Dates: one prefix, one date.** The newest row a prefix's facts come from is kept in `prefix.last_date` (`px.last_date`). When a builder mixes rows of different dates (prices and a quarterly report), give each its own prefix, each with its own `last_date`. The page shows that date next to every number.
- Use `round`, `change`, `median`, `tail` and friends from the top of the file, and the functions of `src/indicators.js`. Rounding is done here, not on the page.
```js
export function buildOverview(raw) {
  const bars = priceBars(raw.prices);
  const facts = {};
  if (bars.length) {
    const closes = bars.map((b) => b.close);
    facts['px.last_close'] = last(closes);
    facts['px.last_date'] = last(bars).date;
    facts['px.change_1d_pct'] = closes.length > 1 ? change(last(closes), closes[closes.length - 2]) : null;
  }
  return { facts, series: { prices: tail(bars, YEAR).map((b) => ({ date: b.date, close: b.close })) } };
}
export const BUILDERS = { overview: buildOverview };
```

**3. Draw it: a renderer and a `TABS` entry in `public/app.js`.**
Write `renderX(d)`, where `d` is the answer `{ facts, series, errors, calls }`. It fills `$('panel')` with cards in a `<div class="grid">` (`s4` to `s8` are column spans out of 12; a row is 12). Build with the shared helpers: `card(title, sub, body, span)`, `facts([[label, value, tone]])`, `legend`, `failed(d, 'callName')` (shows a failed call's error inside its own card), the formatters, and the charts of `charts.js`. Every card's subtitle says what its data is as of, from the fact's date. Use colours only through `v('--token')`. Then add one line to `TABS`: `{ id: 'price', label: 'Price', render: renderPrice }`. The tab bar, lazy loading, skeleton and error states, and the Calls list come for free. A tab with its own route (not `/api/desk`) gives `open()` instead of `render` and paints `#panel` itself.
```js
function renderOverview(d) {
  const f = d.facts, rows = d.series.prices;
  const chart = lineChart({ id: 'price', dates: rows.map((r) => r.date), fmt: (x) => num(x),
    lines: [{ values: rows.map((r) => r.close), color: v('--data'), width: 2, fill: true }] });
  $('panel').innerHTML = `<div class="grid">
    ${card('Price, one year', `close to ${shortDate(f['px.last_date'])}`, legend([['Close', v('--data')]]) + chart + failed(d, 'prices'), 's8')}
  </div>`;
  attachHover($('panel'), { price: (i) => `<b>${shortDate(rows[i].date)}</b><br>Close ${num(rows[i].close)}` });
}
const TABS = [{ id: 'overview', label: 'Overview', render: renderOverview }];
```

**4. Test it: a test in `test/`.**
Add tests to `test/facts.test.js` (or a new `test/<tab>.test.js`) that feed the builder small hand-made rows and check the facts: the values, the dates, and the empty case. A test that would still pass if the number were wrong is not a test. Check the facts you can compute by hand, such as a return over 1 month from rows that rise 10 a day. Update every existing assertion your change makes stale.

**5. Run and ship.**
Run `npm test`. Then `npm run dev`, open a few companies (a bank such as BBRI, a coal miner such as PTBA, a consumer company such as ICBP) and look at the tab. Then `npx wrangler deploy`. Check two numbers on the live page against the Calls list's dates.

## Rules

1. **The key stays on the server.** Never put an Arthara key in `public/`, in `wrangler.jsonc`, in a commit or in chat. Locally it lives in `.dev.vars` (gitignored); deployed, it is a secret set with `npx wrangler secret put ARTHARA_API_KEY`. Never print it.
2. **Numbers come from facts, never from the model.** Compute every number in `src/facts.js` or `src/indicators.js`. The page formats and draws facts; a model only writes words around facts it is given and cites each by its key in square brackets.
3. **Every number shows its date.** Keep the date of each answer's rows (`prefix.last_date`) and show it.
4. **Spend the plan carefully.** A tab loads only when opened; keep it that way. Keep the cache headers and the rate limits. Add a call only when a panel needs it, say how many calls it adds, and update `SECTION_COST`. The defaults are set for the Analyst plan (150 calls a minute per family, `ARTHARA_CONCURRENCY` 3 in flight, 5 tickers per batched call, monthly 37,000 market, 10,000 financials and 3,000 macro calls); on Investor (60, 2, 3) set `ARTHARA_CONCURRENCY` to 2 and `TOTAL_LIMIT` to 55. A key may be used from 5 addresses a day on Analyst: the deployed Worker is one.
5. **A failed call breaks one panel, not the tab.** Fetchers go through `gather()`; data that needs a higher plan comes back as `null` and the page says which plan it needs.
6. **Macro follows the business.** Drivers come from the company's Arthara theme, else its industry code, never from a fixed list. Show why, and show the measured co-movement, labelled as a measure of the past.
7. **Signals are rules, not predictions.** Each scorecard line keeps its rule in its reading, so a reader can check it. A setup history always shows the number of past cases and the "any day" baseline beside it, never only the hit rate, and counts each entry into the setup once (not every day spent in it). Never look past the data: a case needs its full 20 trading days of outcome.
8. **Banks are different.** Enterprise value and its multiples do not apply to banks (the API says `not_for_financials`); show the reason and use P/B, P/E and bank ratios instead.
9. **Follow DESIGN.md.** Use the tokens in `style.css`; green and red only for signed changes; one accent.
10. **No new dependencies or frameworks** unless the person asks. The page is plain HTML, CSS and JavaScript on purpose.
11. **Test what you change.** `npm test` runs the indicator and facts tests (seconds, no network). For a page change, run `npm run dev` and look at every tab you touched in a browser.
12. **Not investment advice.** Keep that line in the footer and in any written view.

## Arthara API in one screen

Base `https://data.arthara.id/v1`, header `Authorization: Bearer <key>`. Every answer is `{ data, meta: { as_of, cost, next_cursor } }`; an error is `{ error: { code, message } }` (`invalid_key`, `plan_upgrade_required`, `batch_too_large`, `cooldown`, `invalid_params`, `rate_limited`). The full reference: https://arthara.id/api (and `/v1/openapi.json` with your key).

| Endpoint | Good for | Plan |
|---|---|---|
| `/tickers?limit=1000` | search, sectors and industry codes | any |
| `/themes`, `/themes/{slug}/members` | each company's themes, for macro drivers and peers | Analyst |
| `/prices/daily?ticker&from&adjusted=true&limit=1000` | Overview (one year), Price and Macro (two years in one call) | any |
| `/fundamentals/valuation?ticker` | market cap, enterprise value, EV/EBITDA, EV/EBIT, EV/sales, P/E, P/B, yields (batchable); also returns `template`, the company's statement template (bank, insurance, financing, securities, property, infrastructure, general) | any |
| `/fundamentals/segments?ticker` | what the company earns from, by business segment: use it to name its main business | any |
| `/fundamentals/snapshot?ticker&fields=` | latest figures (`/fundamentals/fields` lists them; batchable) | any |
| `/fundamentals/history?ticker&fields=` | margins and ROE by quarter | any |
| `/fundamentals/statements?ticker&statement=income_statement&period_type=quarter` | quarterly revenue and net profit | any |
| `/fundamentals/industry-metrics?ticker` | industry figures (a bank's NPL, a miner's reserves) | any |
| `/prices/beta` | beta against the IHSG | any |
| `/prices/relative-strength` | returns against the IHSG and the sector index | any |
| `/indexes/{index_code}/prices` | the sector index (IDXENERGY, IDXBASIC, IDXINDUST, IDXNONCYC, IDXCYCLIC, IDXHEALTH, IDXFINANCE, IDXPROPERT, IDXTECHNO, IDXINFRA, IDXTRANS for sector codes A to K) and `IHSG` | any |
| `/signals/rotation?universe=sectors[&date]`, `?universe=stocks&sector_code=` | the rotation map (weekly snapshots) and the stock among its sector's stocks | Analyst |
| `/signals/wyckoff` | Wyckoff phase | Analyst |
| `/broker-summary`, `/foreign-flow`, `/broker-flow/accumulation` | who is buying (accumulation and period sums need Analyst) | any |
| `/ownership/holders`, `/ownership/composition`, `/ownership/insider-transactions` | who owns it | any |
| `/dividends` | dividend history | any |
| `/macro/series/{id}?from&limit=1000` | Macro (`/macro/series` lists every series) | any |
| `/companies/{ticker}/profile` | description, boards, subsidiaries, IPO, index lists | any |
| `/calendar/events` (92-day window), `/corporate-actions` | the calendar and corporate actions | any |
