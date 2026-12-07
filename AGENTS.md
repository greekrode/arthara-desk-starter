# Instructions for AI coding agents

This repository is a stock desk for Indonesian (IDX) tickers: a Cloudflare Worker that reads the Arthara data API and a page that draws five panels (trend, flow, ownership, financials, macro) and a written view. Read this file before you change anything. Claude Code, Codex, Gemini CLI, Cursor, Copilot and any other agent follow the same rules.

## How it fits together

| File | Does |
|---|---|
| `src/arthara.js` | Calls `https://data.arthara.id/v1` with the key from the `ARTHARA_API_KEY` secret. Two calls in flight at most, waits on 429, follows `meta.next_cursor`. `fetchTickers()` lists every company (1 call); `fetchDesk()` makes about 13 calls per ticker; `driversFor()` picks a company's macro series from its industry code. |
| `src/facts.js` | Pure functions: raw rows in, named facts and chart series out. `viewPrompt()` builds the prompt for the view. |
| `src/worker.js` | `GET /api/tickers` (every listed company, cached a day), `GET /api/desk/:ticker` (facts, cached 10 minutes; unknown codes are refused before any call) and `GET /api/view/:ticker` (Workers AI writes the view from the facts). Fresh desks pass two rate limits (`VISITOR_LIMIT`, `TOTAL_LIMIT` in `wrangler.jsonc`). Everything else is a static file from `public/`. |
| `public/` | The page: `index.html`, `style.css` (all design tokens), `app.js` (search over every company, recent tickers, drawing only, SVG charts, no libraries). |
| `DESIGN.md` | The design rules. Follow them for every visual change. |

## Rules

1. **The key stays on the server.** Never put an Arthara key in `public/`, in `wrangler.jsonc`, in a commit or in chat. Locally it lives in `.dev.vars` (gitignored); deployed, it is a secret set with `npx wrangler secret put ARTHARA_API_KEY`. Never print it.
2. **Numbers come from facts, never from the model.** Compute every number in `src/facts.js`. The page formats and draws facts; the model only writes words around facts it is given and cites each by its key in square brackets.
3. **Every number shows its date.** Keep the `as_of` from each answer and show it.
4. **Spend the plan carefully.** Keep the cache headers and the rate limits. Add a call only when a panel needs it; say how many calls a change adds, and lower `TOTAL_LIMIT` to match. The Investor plan allows 60 calls a minute and two at once.
5. **A failed call breaks one panel, not the page.** Keep the per-panel error handling in `fetchDesk()`.
6. **Follow DESIGN.md.** Use the tokens in `style.css`; green and red only for signed changes; one accent.
7. **No new dependencies or frameworks** unless the person asks. The page is plain HTML, CSS and JavaScript on purpose: it deploys anywhere and anyone can read it.
8. **Test what you change.** `npm test` runs the facts tests (seconds, no network). For a page change, run `npm run dev` and look at it in a browser.
9. **Not investment advice.** Keep that line in the footer and in the view.

## Arthara API in one screen

Base `https://data.arthara.id/v1`, header `Authorization: Bearer <key>`. Every answer is `{ data, meta: { as_of, cost, next_cursor } }`; an error is `{ error: { code, message } }` (`invalid_key`, `plan_upgrade_required`, `cooldown`, `invalid_params`, `rate_limited`). Full reference: https://arthara.id/api

| Endpoint | Used for |
|---|---|
| `/tickers?limit=1000` | every company: ticker, name, sector, industry code, board, status |
| `/prices/daily?ticker&from&adjusted=true` | closes, the trend panel |
| `/broker-summary?ticker&granularity=period|daily&from&to` | net value per broker (`period` needs the Analyst plan; the code falls back to daily rows summed) |
| `/foreign-flow?ticker&from&to` | foreign net value per session |
| `/broker-flow/accumulation?ticker&from&to` | top-5 broker accumulation (Analyst plan) |
| `/ownership/holders?ticker&min_stake_pct=1` | holders of 1% or more (KSEI) |
| `/ownership/composition?ticker` | foreign share of issued shares, monthly |
| `/ownership/insider-transactions?ticker&limit=100` | insider buys and sells |
| `/fundamentals/snapshot?ticker&fields=a,b,c` | valuation, profitability, growth, bank ratios (`fields` is required) |
| `/fundamentals/statements?ticker&statement=income_statement&period_type=quarter` | quarterly revenue (`SalesAndRevenue`, banks `InterestIncome`) and net income (`ProfitLossAttributableToParentEntity`) |
| `/dividends?ticker&limit=100` | dividends |
| `/macro/series/{id}?from` | one series; `/macro/series` lists them all (rates, yields, FX, inflation, PMI, coal, oil, nickel, gold, palm oil and more) |
| `/usage` | your plan's calls left (free) |

To change which macro series a kind of company gets, edit `DRIVER_RULES` in `src/arthara.js` (keyed by IDX-IC industry code, most specific first).
