# Prompts

Two ways to get your own desk with an AI coding agent that can run commands in a terminal (Claude Code, Codex, Gemini CLI, Cursor, Copilot in VS Code, or similar). Either way you end with a website on Cloudflare's free plan, and your Arthara key never goes into the chat: you type it yourself when Wrangler asks.

## 1. Start from this template (about 10 minutes)

```text
Clone https://github.com/greekrode/arthara-desk-starter into a folder called my-alpha-desk and open it. Read AGENTS.md and DESIGN.md first and follow them. Then:
1. Run npm install and npm test.
2. Change "name" in wrangler.jsonc to my-alpha-desk-<my first name>.
3. Tell me to run `npx wrangler login` and `npx wrangler secret put ARTHARA_API_KEY` myself, and wait. Never ask me to paste the key into this chat.
4. Run npx wrangler deploy and give me the address it prints.
5. Open the address, search a few companies (BBRI, ICBP, PTBA, and one by name such as "telkom"), and tell me if any panel shows an error.
Then make this change, following DESIGN.md: <describe your change, e.g. "add a dividend history chart to Financials">.
```

## 2. Build it from nothing (about 45 minutes)

Paste all of this into an empty folder's agent session.

```text
Build me a stock desk website for Indonesian (IDX) stocks, deployed free on Cloudflare Workers.

WHAT IT DOES
I search any listed company by code or name, or browse the full list grouped by sector, and pick one. The page answers five questions from data, one card each: Trend (is the price going somewhere?), Flow (who is buying and selling?), Ownership (who owns it?), Financials (is it earning its price?), Macro (what moves it from outside?). Then a "Write the view" button asks an AI model for a short written view built only from those facts.

ARCHITECTURE (keep to this)
- One Cloudflare Worker (Wrangler, wrangler.jsonc, plain JavaScript modules, no framework, no npm packages except wrangler as a dev dependency). Static page in public/ served with the "assets" setting and run_worker_first: ["/api/*"].
- The Arthara key is a Worker secret, ARTHARA_API_KEY. It never goes into the page, the config, git or this chat. Tell me to run `npx wrangler secret put ARTHARA_API_KEY` myself, and for local work to put it in .dev.vars (gitignored).
- Routes: GET /api/tickers returns every listed company (code, name, sector, industry), cached a day. GET /api/desk/:ticker refuses codes not in that list before making any call, then returns facts and chart series as JSON with Cache-Control public, max-age=600, and turn on "cache": { "enabled": true } in wrangler.jsonc. GET /api/view/:ticker sends the facts to Workers AI (binding "AI", model @cf/openai/gpt-oss-120b) and returns the text. Validate the ticker with ^[A-Z0-9]{1,8}$. Add two Workers rate limiting bindings ("ratelimits" in wrangler.jsonc): 4 fresh desks a minute per visitor IP and 4 in total, which keeps about 13 calls a desk under the Investor plan's 60 a minute; cached answers do not reach the Worker, so they are free.
- Keep three files apart: an API client, a pure facts module (raw rows in, named facts out, no network), and the Worker routes. Write node --test tests for the facts module with a made-up fixture.

ARTHARA DATA API
Base https://data.arthara.id/v1, header Authorization: Bearer <key>. Answers are { data, meta: { as_of, cost, next_cursor } }; errors are { error: { code, message } }. Follow next_cursor for more pages. At most 2 calls in flight (Investor plan), 60 a minute; on 429 wait for Retry-After and retry. If one call fails, that panel shows the error and the others still load.
- /tickers?limit=1000  (ticker, name, sector_name, industry_name, industry_code, sub_industry_name, board, status; leave out status delisted)
- /prices/daily?ticker=&from=&adjusted=true&limit=250  (6 months; date, close, volume)
- /broker-summary?ticker=&granularity=period&from=&to=  (30 days; broker_code, net_value). If the error is plan_upgrade_required, use granularity=daily and sum net_value per broker.
- /foreign-flow?ticker=&from=&to=  (date, foreign_net_value)
- /broker-flow/accumulation?ticker=&from=&to=  (date, top5_pct; needs the Analyst plan: show "needs the Analyst plan" on plan_upgrade_required)
- /ownership/holders?ticker=&min_stake_pct=1  (name, stake_pct)
- /ownership/composition?ticker=  (date, foreign_issued_pct, monthly)
- /ownership/insider-transactions?ticker=&limit=100  (side buy or sell, value, transaction_date_from)
- /fundamentals/snapshot?ticker=&fields=valuation.pe,valuation.pb,profitability.roe_pct,growth.revenue_yoy_pct,growth.net_income_yoy_pct,leverage.net_debt_to_equity,dividend.yield_ttm_pct,bank.nim_pct,bank.loan_growth_pct  (rows of field, value, period)
- /fundamentals/statements?ticker=&statement=income_statement&period_type=quarter&from= (rows of period, period_end, line_id, value; revenue is SalesAndRevenue, for banks InterestIncome; net income is ProfitLossAttributableToParentEntity; a period like 2025FY is the fourth quarter)
- /dividends?ticker=&limit=100  (ex_date, dps)
- /macro/series/{id}?from=  (date, value). Pick each company's drivers from its industry_code, most specific first: G11 banks id.policy_rate, id.gov_bond_yield.10y, fx.jisdor; other G financials id.gov_bond_yield.10y, id.policy_rate, fx.jisdor; A12 coal commodity.coal_newcastle, commodity.coal_ici1, fx.jisdor; A1 oil and gas commodity.brent_crude, fx.jisdor; B14 metals commodity.nickel, commodity.gold, fx.jisdor; other B and C id.manufacturing_pmi, fx.jisdor; D23 plantations commodity.palm_oil, fx.jisdor; other D id.cpi.yoy, fx.jisdor; E id.consumer_confidence, id.cpi.yoy, fx.jisdor; H property id.policy_rate, id.gov_bond_yield.10y; I technology us.gov_bond_yield.10y, id.gov_bond_yield.10y; anything else id.gov_bond_yield.10y, fx.jisdor.
Docs: https://arthara.id/api

FACTS (computed in code, never by the model; every one keeps its as_of date)
- trend: last close, % against the 20- and 60-session averages, % from the 6-month high, 1-month and 6-month return.
- flow: top 5 net buyers and sellers by broker, foreign net over 20 sessions and how many of those sessions were net buying, top-5 accumulation last session.
- ownership: holders of 1%+, foreign share now and its change over 3 months in percentage points, insider buys and sells in 12 months.
- financials: the snapshot fields, the last 8 quarters of revenue and net income, the last 4 dividends.
- macro: each driver's last value, its date, and its 6-month change (pp for rates and inflation, % otherwise).
Name each fact with a dotted key such as trend.return_1m_pct or fin.valuation.pe.

THE VIEW
System: "Use only the facts given. Cite each number by its fact key in square brackets. If a fact you need is missing, say so. Be sceptical: buy only when at least four panels point the same way. Not investment advice." Shape: Thesis (one sentence); Evidence (five lines, one per panel, each a number, its key and its date); What would change my mind (two conditions with numbers); Stance (none, watch, buy on weakness, buy); Confidence (low, medium, high). Also give a "Copy the prompt for your own AI" button that copies the same system text and facts, for people who prefer their own assistant.

DESIGN (follow exactly)
- Ground #E4E7EC; cards #FEFEFE with a 1px #B5BCC8 outline, 16px radius, no shadow; 48px card header with a 1px #E3E6EB rule; 16px padding and gaps. Ink #16181D (titles), #23262D (body), #565B65 (meta).
- One accent, #007198, for buttons, the selected chip, links and focus. No purple. No gradients except the fade under a line chart.
- Green #007447 and red #C3252E only for signed up and down numbers and bars, always with + or − (U+2212).
- Plus Jakarta Sans for words, IBM Plex Mono for figures and 11px uppercase labels; tabular numerals. Sizes: title 24, card title 15, body 14, meta 13.
- Header: title and "TICKER Company name · industry · data as of DATE" on the left; on the right a search box (combobox: matches code first, then company name, then industry; arrow keys and Enter; an empty box shows every company grouped by sector), an "All tickers (N)" button and a Load button. Recent tickers as small chips under the header. A KPI strip: last close, 1-month return, foreign net 20 sessions, P/E, ROE, stance. Cards on a 12-column grid: Trend 7, Flow 5, Ownership 4, Financials 5, Macro 3, the view 12. Two across under 1,100px, one across under 720px.
- Charts in plain SVG (no chart library): main series #1B84AA, second series #9B4805, a 1px baseline, min/max labels, first and last dates, no gridlines. Money as Rp293B / Rp15.1T, ratios as 7.3×.
- Every card says what its data is as of. Footer: "Not investment advice. Data from Arthara."

DONE MEANS
npm test passes; npx wrangler dev works with my key in .dev.vars; after I set the secret, npx wrangler deploy prints an address where BBRI, ICBP and PTBA load all five panels without errors, searching "telkom" finds TLKM, and "Write the view" returns a view with fact keys. Write a README with these steps.
```
