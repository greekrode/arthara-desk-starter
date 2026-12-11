# Build your desk, one prompt at a time

You start from a simple canvas: a page with a search box and one Overview tab, the server that keeps your Arthara key secret, and the tests. Each prompt below adds one tab. Paste them in order into your coding agent (Claude Code, Codex, Gemini CLI, Cursor, Copilot in VS Code), inside your my-alpha-desk folder. After each one, open your desk and check two numbers.

Behind, or a step went wrong? Use the catch-up prompt at the end to jump to the template's copy of any step.

## Step 1 · Put the canvas online (about 12 minutes)

```text
Set up my Arthara alpha desk from the template at https://github.com/greekrode/arthara-desk-starter, in a new folder called my-alpha-desk. Read AGENTS.md and DESIGN.md in it first and follow them. Then, one step at a time:
1. Check that Node.js 20 or newer is installed (node -v). If it is missing or older, stop and tell me how to install it.
2. Get the code: git clone the repository into my-alpha-desk. If git is not installed, download https://github.com/greekrode/arthara-desk-starter/archive/refs/heads/main.zip, unzip it, and rename the folder it makes (arthara-desk-starter-main) to my-alpha-desk.
3. In my-alpha-desk, run npm install and npm test.
4. Change "name" in wrangler.jsonc to my-alpha-desk-<my first name in lowercase letters>.
5. Tell me to run these two commands myself, in my own terminal inside my-alpha-desk, and wait until I say done: npx wrangler login, then npx wrangler secret put ARTHARA_API_KEY. Never ask me to paste the key into this chat.
6. Run npx wrangler deploy and give me the address it prints.
7. Open the address, search BBRI, and tell me its last close and the date shown.
```

## Step 2 · Price: is it going somewhere? (about 8 minutes)

```text
Add a Price tab to my desk. Read AGENTS.md first and follow "How to add a tab".
The tab answers one question: is the price going somewhere?
Data: two years of adjusted daily prices from /prices/daily (one call).
Facts, computed in src/facts.js with src/indicators.js, each with its date:
- the last close and its date
- the return over 1 month, 6 months and 1 year (21, 122 and 244 trading days back, so a person can name the start date)
- the price against its 20-, 60- and 200-day averages, in %
- how far it is below its 52-week high and above its 52-week low
- RSI over 14 days
Show a one-year line chart of the close with its 20- and 60-day averages, and the facts beside it.
Add a test for the new facts, run npm test, then npx wrangler deploy. Open BBRI on my desk and tell me the last close, its date and the 1-month return, so I can check them.
```

## Step 3 · Flow and owners: who is buying, who owns it? (about 9 minutes)

```text
Add a Flow & owners tab to my desk. Read AGENTS.md first and follow "How to add a tab".
The tab answers two questions: who is buying, and who owns it?
Data: /foreign-flow for the last 30 days, /broker-summary for the last 30 days, /ownership/holders and /ownership/composition.
Facts, each with its date:
- foreign net buying over the last 20 trading days, in rupiah, and on how many of those days foreigners bought more than they sold
- the 5 brokers that bought the most and the 5 that sold the most over 30 days, with their net value
- every shareholder with 1% or more, with their stake and whether they are local or foreign
- the foreign share of the company now and three months ago, and the change in percentage points
Show bars of foreign net buying for each day (green when foreigners bought, red when they sold), a table of the top brokers and a table of the big shareholders.
Add a test, run npm test, then npx wrangler deploy. Open BBRI and tell me the 20-day foreign net and its date.
```

## Step 4 · Financials and value: is it earning its price? (about 11 minutes)

```text
Add a Financials & value tab to my desk. Read AGENTS.md first and follow "How to add a tab".
The tab answers: is the business earning its price?
First pick the company's yardstick from its main business, not its IDX sector label. Read its statement template from /fundamentals/valuation (bank, insurance, financing, securities, property, infrastructure, general) and its industry; if the label is unclear, read /fundamentals/segments. Use:
- banks, insurers and finance companies: P/B, read with return on equity. Never EV.
- property developers: discount to net asset value; use P/B when NAV isn't available, and say so.
- holding companies: sum of the parts, with P/B as the stand-in.
- coal, metals, oil and gas, chemicals, cement, paper, telecoms, towers, utilities and plantations: EV/EBITDA.
- consumer, retail, healthcare and industrials: P/E.
- a company that lost money: EV/Sales.
Data: /fundamentals/valuation for the company and its peers (the server already gives you up to 10 peers), /fundamentals/snapshot for return on equity, net margin, revenue and profit growth, dividend yield and net debt to equity, and the quarterly income statement for the last 8 quarters.
Facts: the yardstick and the reason for it; its value now, the peer median and the gap in %; the other figures above, each with its period.
Show a card "How this company is valued" at the top, a peer table with the yardstick column first, and bars of revenue and net profit by quarter.
Add a test, run npm test, then npx wrangler deploy. Open BBRI, PTBA and ICBP and tell me the yardstick each one got, its value and the peer median.
```

## Step 5 · Macro: what outside the company moves it? (about 8 minutes)

```text
Add a Macro tab to my desk. Read AGENTS.md first and follow "How to add a tab".
The tab answers: what outside the company moves it?
Use driversFor() in src/themes.js to pick the macro series that move this company's business. It also says why.
Data: /macro/series/{id} for each driver over the last 2 years, and the stock's daily prices.
Facts, each with its date: each driver's latest value, its change over 6 months, and the correlation of its weekly changes with the stock's weekly returns over one year. Label the correlation as a measure of the past, not a forecast.
Show one small chart per driver with the stock's price scaled behind it, the reason the driver matters, and its facts.
Add a test, run npm test, then npx wrangler deploy. Open BBRI and PTBA and tell me which drivers each one got.
```

## Step 6 · The view: AI writes, from your facts only (about 10 minutes)

```text
Add a tab called The view to my desk, where AI writes a short view of the company from the desk's facts. Read AGENTS.md first.
Add a route /api/view/:ticker on the server. It gathers the facts of every tab and sends them to Workers AI (the AI binding is already in wrangler.jsonc; use the model @cf/openai/gpt-oss-120b) with this instruction: "Use only the facts given. Cite each number by its fact key in square brackets. If a fact you need is missing, say so. Not investment advice."
Ask for exactly this shape:
Thesis: one sentence.
Evidence: five lines, one each for price, flow, ownership, value on the company's own yardstick, and macro, each with its number, its fact key and its date.
What would change my mind: two conditions, each with a number.
Stance: none, watch, buy on weakness or buy.
Confidence: low, medium or high.
On the server, check that every fact key the model cites exists, and mark any that does not. Show the view, with each cited key shown beside its number.
Add a test for the key check, run npm test, then npx wrangler deploy. Open BBRI, then tell me its stance and two of the numbers it cites, so I can find them on the other tabs.
```

## Step 7 · Check the AI's work (about 8 minutes)

```text
Audit my desk, then fix what is wrong. The AI built it fast; now check it.
1. Read AGENTS.md first.
2. For BBRI, BBCA, BSDE, ASII, PTBA, TLKM, TPIA, ICBP and GOTO, show me a table: the main business, the yardstick the Financials & value tab picked, and whether that fits the business. A bank on P/E, a coal miner on P/E or a property company on EV/EBITDA is a mistake.
3. For BBRI, call the Arthara API directly and compare three numbers on my desk with it: the last close, the 20-day foreign net and P/B. Show both values side by side, with their dates.
4. Mark every mismatch. Fix them, add a test for each fix, run npm test, then npx wrangler deploy.
5. Tell me anything you could not check.
```

## Done early

### Add a Signals tab

```text
Add a Signals tab to my desk. Read AGENTS.md first and follow "How to add a tab".
Score eight rules, each +1 (supports owning the stock), 0 or -1, and show each rule beside its score so I can check it:
1. price against its 200-day average: above +1, below -1
2. the 50-day average against the 200-day: above +1, below -1
3. RSI 14: 50 to 70 +1, 30 to 50 -1, otherwise 0
4. MACD 12/26/9 against its signal line: above +1, below -1
5. return against the IHSG over 3 months: 2 points or more ahead +1, 2 or more behind -1
6. foreign net buying over 20 trading days: positive +1, negative -1
7. days the 5 biggest brokers were net buyers in the last 10: 6 or more +1, 4 or fewer -1
8. the company's own yardstick (from the Financials & value tab) against its peer median: 10% or more cheaper +1, 10% or more dearer -1
Show the total out of 8, with "mostly supportive" at +3 or more, "mostly against" at -3 or less, and "mixed" between.
Add a test, run npm test, then npx wrangler deploy. Open BBRI and tell me its score.
```

### Build the whole desk from nothing

Homework, about 90 minutes: the last prompt in this file.

## Catch up to a step

```text
My desk is behind or broken. Bring my-alpha-desk to step N of the template at https://github.com/greekrode/arthara-desk-starter: if the folder is a git clone, run git fetch --tags and git checkout -f step-N; if not, download https://github.com/greekrode/arthara-desk-starter/archive/refs/tags/step-N.zip and replace the code with it. Keep my name in wrangler.jsonc. Then run npm install, npm test and npx wrangler deploy, and tell me the address.
```

## Build the whole desk from nothing (homework, about 90 minutes)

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
- Valuation: market cap to enterprise value bridge, every multiple against the peer median with the company's rank, a sortable peer table, EV/EBITDA (P/B for banks) against ROE scatter.
- Macro: the outside series that move the company's theme or industry, why, each charted with the stock scaled behind it, its 6-month and 1-year change, and the correlation of their weekly (monthly for monthly series) changes, labelled as a measure of the past.
- Company: description, directors and commissioners, subsidiaries, IPO facts, registrar, ultimate owners, index lists, calendar and corporate actions.
- Signals: a scorecard of 8 signals, each scored +1 (supports owning the stock), 0 or −1 by a fixed rule shown beside it: price against its 200-day average (above +1); the 50-day against the 200-day (above +1); RSI 14 (50 to 70 +1, 30 to 50 −1, above 70 or below 30 0); MACD against its signal (above +1); return against the IHSG over 3 months (+2 points or more +1, −2 or less −1); foreign net buying over 20 sessions (positive +1); days the five biggest brokers were net buyers in the last 10 (6+ +1, 4 or fewer −1); P/E against the median P/E of its peers, losses left out (10% cheaper +1, 10% dearer −1). Show the total ("mostly supportive" at +3 or more, "mostly against" at −3 or less, else "mixed"). Then alpha against the market: a year of daily returns against the IHSG gives beta (covariance over variance), Jensen's alpha a year (average daily return minus beta times the IHSG's, times 244), the correlation, and both one-year returns, with a chart of both rebased to 100. Then "Did this setup pay before?": today's setup is three rules (above or below the 200-day average, the RSI band, MACD above or below its signal); over the 5 years of prices find every day the stock ENTERED that setup (not every day in it), and for each the return over the next 20 sessions and its lead over the IHSG; show the number of cases, how often it beat the IHSG, the median lead and the median return, the same two numbers for any day as the baseline, and a bar per case (green ahead, red behind). Under 5 cases say it is too few to read.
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
