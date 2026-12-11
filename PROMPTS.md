# Prompts

Two ways to get your own desk with an AI coding agent that can run commands in a terminal (Claude Code, Codex, Gemini CLI, Cursor, Copilot in VS Code, or similar). Either way you end with a website on Cloudflare's free plan, and your Arthara key never goes into the chat: you type it yourself when Wrangler asks.

## 1. Start from this template (about 15 minutes)

```text
Set up my Arthara alpha desk website from the template at https://github.com/greekrode/arthara-desk-starter, in a new folder called my-alpha-desk. Read AGENTS.md and DESIGN.md in it first and follow them. Then, one step at a time:
1. Check that Node.js 20 or newer is installed (node -v). If it is missing or older, stop and tell me how to install it on my computer.
2. Get the code: git clone the repository into my-alpha-desk. If git is not installed, download https://github.com/greekrode/arthara-desk-starter/archive/refs/heads/main.zip, unzip it, and rename the folder it makes (arthara-desk-starter-main) to my-alpha-desk.
3. In my-alpha-desk, run npm install and npm test.
4. Change "name" in wrangler.jsonc to my-alpha-desk-<my first name in lowercase letters>.
5. Tell me to run these two commands myself, in my own terminal inside my-alpha-desk, and wait until I say done: npx wrangler login, then npx wrangler secret put ARTHARA_API_KEY. Never ask me to paste the key into this chat.
6. Run npx wrangler deploy and give me the address it prints.
7. Open the address, search BBRI, open every tab (Signals too), and tell me if any panel shows an error.
```

## 2. Build it from nothing (about 90 minutes)

Paste all of this into an empty folder's agent session.

```text
Build me a company-level stock desk website for Indonesian (IDX) listed companies, deployed free on Cloudflare Workers.

WHAT IT DOES
I search any listed company by code, name or theme (or browse the full list grouped by sector) and pick one. The page shows a hero (code, board, name, industry, sector, theme chips, main index lists, price, today's change, close date, 52-week range bar), a strip of key figures (market cap, enterprise value, EV/EBITDA, P/E, P/B, ROE, dividend yield, beta) and ten tabs, each loaded only when opened:
- Overview: price with 50- and 200-day averages and a 3M/6M/1Y/5Y switch, volume, returns (1W to 1Y, YTD), the business in numbers, the company description.
- Technicals: price with 20/50/200-day averages and Bollinger bands 20/2, volume, RSI 14, MACD 12/26/9 with histogram; readings (RSI, MACD against signal, distance from each average, 50 against 200, band position and width, volume 5 days against 60); risk (beta 1y and 2y, 60-day volatility, ATR 14, deepest fall in a year, Wyckoff phase).
- Sector: relative strength lines over a year rebased to 100 (the stock against its sector index, the sector against the IHSG, the stock against the IHSG) with a table of 1M/3M/6M/1Y percentage points ahead or behind; a relative rotation map of the 11 sectors against the IHSG (strength ratio across, momentum up, quadrants leading, weakening, lagging, improving) with each sector's last 4 weekly positions as a tail; the same map for the stocks of the company's sector against the sector index, with the company highlighted; the strongest and weakest stocks in the sector over 3 months with the company's place; returns against the IHSG and the sector index (1W, 1M, 3M, YTD).
- Flow & ownership: net value by broker (30 days), foreign net each session and cumulative (60), holders of 1%+, foreign share of issued shares, insider trades.
- Financials: quarterly revenue and net profit, margins and ROE by quarter, cash flow and balance sheet (for banks: NIM, loan growth, CASA, LDR, NPL, CAR, cost of credit), dividends, industry figures.
- Valuation: one valuation method per company, chosen from its statement template, industry and business segments (bank, insurer, finance company: P/B read with ROE, never EV; property developer: discount to NAV, P/B as the stand-in when NAV is missing; holding company: sum of the parts or discount to NAV, P/B as the stand-in; coal, metals, oil and gas, cement, telecoms, towers, utilities, plantations: EV/EBITDA; consumer, retail, healthcare, industrials, profitable tech: P/E; a loss falls back to EV/Sales). A card says which multiple matters and why, with its peer median. Then the market cap to enterprise value bridge, every multiple against the peer median with the company's rank (its own multiple first), a sortable peer table, and its own multiple against ROE scatter.
- Macro: the outside series that move the company's theme or industry, why, each charted with the stock scaled behind it, its 6-month and 1-year change, and the correlation of their weekly (monthly for monthly series) changes, labelled as a measure of the past.
- Company: description, directors and commissioners, subsidiaries, IPO facts, registrar, ultimate owners, index lists, calendar and corporate actions.
- Signals: a scorecard of 8 signals, each scored +1 (supports owning the stock), 0 or −1 by a fixed rule shown beside it: price against its 200-day average (above +1); the 50-day against the 200-day (above +1); RSI 14 (50 to 70 +1, 30 to 50 −1, above 70 or below 30 0); MACD against its signal (above +1); return against the IHSG over 3 months (+2 points or more +1, −2 or less −1); foreign net buying over 20 sessions (positive +1); days the five biggest brokers were net buyers in the last 10 (6+ +1, 4 or fewer −1); the company's own valuation multiple against the median of its peers, losses left out (10% cheaper +1, 10% dearer −1; a bank's P/B is held at 0 when its ROE is more than 2 points the other way). Show the total ("mostly supportive" at +3 or more, "mostly against" at −3 or less, else "mixed"). Then alpha against the market: a year of daily returns against the IHSG gives beta (covariance over variance), Jensen's alpha a year (average daily return minus beta times the IHSG's, times 244), the correlation, and both one-year returns, with a chart of both rebased to 100. Then "Did this setup pay before?": today's setup is three rules (above or below the 200-day average, the RSI band, MACD above or below its signal); over the 5 years of prices find every day the stock ENTERED that setup (not every day in it), and for each the return over the next 20 sessions and its lead over the IHSG; show the number of cases, how often it beat the IHSG, the median lead and the median return, the same two numbers for any day as the baseline, and a bar per case (green ahead, red behind). Under 5 cases say it is too few to read.
- The view: an AI model writes a view from every tab's facts only.

ARCHITECTURE (keep to this)
- One Cloudflare Worker (Wrangler, wrangler.jsonc, plain JavaScript modules, no framework, no npm packages except wrangler as a dev dependency). Static page in public/ served with the "assets" setting and run_worker_first: ["/api/*"]. Plain SVG charts, no chart library.
- The Arthara key is a Worker secret, ARTHARA_API_KEY. It never goes into the page, the config, git or this chat. Tell me to run `npx wrangler secret put ARTHARA_API_KEY` myself, and for local work to put it in .dev.vars (gitignored).
- Routes: GET /api/tickers (every company with sector, industry code and themes; cached a day), GET /api/desk/:ticker/:tab (one tab's facts and chart series; cached 10 minutes with Cache-Control public, max-age=600 and "cache": { "enabled": true }), GET /api/view/:ticker (Workers AI, binding "AI", model @cf/openai/gpt-oss-120b, from every tab's facts, read in parallel; pass reasoning_effort: "low", which writes the same shape in about 5 seconds instead of 20). Refuse codes not in the company list before any call. The page passes the company's theme and theme peers as query parameters.
- Files: an API client with one fetcher per tab (keep answers 10 minutes in memory so tabs share calls), a themes file (drivers per theme and per industry), pure indicator functions, pure facts builders (one per tab), the Worker routes. node --test tests for the indicators and every builder.
- Two Workers rate limiting bindings ("ratelimits"), charged in Arthara calls with limit({ key, delta }): 80 a minute per visitor IP and 140 in total (the Analyst plan allows 150 per family). Cached answers never reach the Worker.

ARTHARA DATA API
Base https://data.arthara.id/v1, header Authorization: Bearer <key>. Answers are { data, meta: { as_of, cost, next_cursor } }; errors are { error: { code, message } }. At most 3 calls in flight across the whole Worker (the Analyst plan's concurrency; a shared limit, not per request); on 429 wait for Retry-After. If one call fails, that panel shows the error. Data a plan lacks answers plan_upgrade_required: show which plan it needs. Batched calls (comma-separated ticker) are capped per plan (Investor 3, Analyst 5): on batch_too_large read the number from the message and split. Docs: https://arthara.id/api; /v1/openapi.json with the key.
- /tickers?limit=1000 (ticker, name, sector_name, sector_code, industry_code, sub_industry_name, board, status; leave out delisted)
- /themes and /themes/{slug}/members (Analyst; members carry sector_code). A company's main theme: one whose members are mostly in its own sector, smallest first.
- /prices/daily?ticker=&from=&adjusted=true&limit=5000 (five years in one call on Analyst; a plan with less history gets what it has; every tab asks with the same address so the rows are fetched once)
- /fundamentals/valuation?ticker= (values.market_cap, enterprise_value, ev_ebitda, ev_ebit, ev_sales, pe, pb, ps, pfcf, peg, earnings_yield_pct, fcf_yield_pct, price_to_graham; a null value has display.reason, e.g. not_for_financials for a bank's EV)
- /fundamentals/snapshot?ticker=&fields= (ids from /fundamentals/fields: income_statement.revenue_ttm, ebitda_ttm, profit_to_parent_ttm, cash_flow.free_cash_flow_ttm, balance_sheet.net_debt, profitability.*_margin_pct, roe_pct, roic_pct, growth.revenue_yoy_pct, leverage.net_debt_to_ebitda, interest_coverage, dividend.yield_ttm_pct, risk.beta, bank.nim_pct and more)
- /fundamentals/history?ticker=&fields= (margins and ROE by quarter), /fundamentals/statements?statement=income_statement&period_type=quarter (SalesAndRevenue, banks InterestIncome; ProfitLossAttributableToParentEntity; 2025FY is Q4), /fundamentals/industry-metrics?ticker=, /dividends
- /prices/beta, /prices/relative-strength, /signals/wyckoff (Analyst)
- /indexes/{index_code}/prices (sector indexes IDXENERGY, IDXBASIC, IDXINDUST, IDXNONCYC, IDXCYCLIC, IDXHEALTH, IDXFINANCE, IDXPROPERT, IDXTECHNO, IDXINFRA, IDXTRANS by sector code A to K, and IHSG: five years in one call, shared by Sector and Signals), /signals/rotation?universe=sectors (add date= for earlier weekly snapshots; a week without one answers not_found) and ?universe=stocks&sector_code= (Analyst; relative_strength_ratio, relative_strength_momentum, quadrant, quadrant_started_on, relative_return_1m_pct, relative_return_3m_pct, breadth_*)
- /broker-summary (granularity=period needs Analyst: else daily rows summed), /foreign-flow, /broker-flow/accumulation (Analyst), /ownership/holders?min_stake_pct=1, /ownership/composition, /ownership/insider-transactions (holder, holder_role, side, value)
- /companies/{ticker}/profile, /calendar/events (windows of at most 92 days), /corporate-actions
- /macro/series/{id}?from=&limit=1000

MACRO DRIVERS (tie them to the business, never a fixed list)
Give every Arthara theme its drivers and a one-line reason, for example coal: commodity.coal_newcastle, commodity.coal_ici1, fx.jisdor; cpo-palm-oil: commodity.palm_oil, commodity.brent_crude, fx.jisdor; conventional-big-banks: id.policy_rate, id.gov_bond_yield.10y, id.loan_growth.yoy; property-developers: id.policy_rate, id.gov_bond_yield.10y, id.house_price.yoy; nickel-complex: commodity.nickel, cn.industrial_production.yoy, fx.jisdor; hotels-leisure: id.tourist_arrivals, id.consumer_confidence, id.policy_rate; auto-components: id.car_sales, id.motorbike_sales, id.policy_rate. Companies without a theme (or plans without theme data) fall back to rules on the IDX-IC industry code, most specific first (G11 banks, A12 coal, A1 oil and gas, B14 metals, D23 plantations, D staples, E discretionary, H property, I technology...). Rates, yields and spreads change in points; prices and indexes in percent.

FACTS (computed in code, never by the model; every one keeps its as_of date)
Name each with a dotted key by tab: px.* (returns, 52-week range), tech.* (indicators, beta), sec.* (ahead or behind the sector and the IHSG, quadrants, ranks), flow.* and own.*, fin.*, val.* (multiples, peer medians, rank among peers, EV minus market cap), macro.<series>.* (last, change, correlation), co.*, sig.* (each scorecard value, the score, beta, alpha, the setup, its cases and the any-day baseline).

THE VIEW
System: "Use only the facts given. Cite each number by its fact key in square brackets. If a fact you need is missing, say so. Be sceptical: buy only when at least five of the eight areas point the same way. A setup history with fewer than 10 past cases is weak evidence: say so if you use it. Not investment advice." Shape: Thesis; Evidence (eight lines, one per area: price and technicals, strength against the sector, flow and ownership, financials, valuation against peers, macro, the company, the signals with their setup history); What would change my mind (two conditions with numbers); Stance (none, watch, buy on weakness, buy); Confidence. Also a "Copy the prompt for your own AI" button.

DESIGN (follow exactly)
- Ground #E4E7EC; cards #FEFEFE with a 1px #B5BCC8 outline, 16px radius, no shadow; 48px card header with a 1px #E3E6EB rule; 16px padding and gaps. Ink #16181D (titles), #23262D (body), #565B65 (meta).
- One accent, #007198, for buttons, the selected tab and chip, links, focus and the company's own row and dot. No purple. No gradients except the fade under a line chart.
- Green #007447 and red #C3252E only for signed up and down numbers and bars, always with + or − (U+2212).
- Plus Jakarta Sans for words, IBM Plex Mono for figures and 11px uppercase labels; tabular numerals. Sizes: company name 26, card title 15, body 14, meta 13.
- Series colours: #1B84AA main, #9CCBDD background series, #9B4805, #AD900D, #0FA19B for further series. Line charts: quiet ticks on the right, first, middle and last dates, a hover read-out. Money as Rp293B / Rp15.1T, multiples as 7.3×.
- A sticky top bar and a sticky tab bar; tabs load with skeleton rows; under 1,100px cards go one across.
- Every card says what its data is as of. Footer: "Not investment advice. Data from Arthara."

DONE MEANS
npm test passes; npx wrangler dev works with my key in .dev.vars; after I set the secret, npx wrangler deploy prints an address where PTBA, BBRI and ICBP open every tab without errors, BBRI's EV shows "not used for banks", PTBA's Macro tab shows coal prices with their correlation, its Sector tab shows Energy on the rotation map, searching "telkom" finds TLKM, BBRI's Signals tab shows a score out of 8, its alpha and beta against the IHSG and its setup history with the any-day baseline, and "Write the view" returns eight evidence lines with fact keys. Write a README with these steps.
```
