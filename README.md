# Alpha Desk starter

A five-panel stock desk for Indonesian (IDX) tickers, on [Arthara](https://arthara.id/api) data, that you deploy as your own website on Cloudflare's free plan.

Search any of the 900-plus listed companies by code or name (or browse them all by sector) and the desk answers five questions from data: **Trend** (is the price going somewhere?), **Flow** (who is buying and selling?), **Ownership** (who owns it?), **Financials** (is it earning its price?) and **Macro** (what moves it from outside?). **Write the view** asks an AI model for a short view built only from those facts, each number cited by its key. Not investment advice.

![The desk for ICBP](docs/desk.png)

## What you need

- An Arthara API key: [arthara.id/api](https://arthara.id/api) (Investor plan or above for the daily use this desk makes; one ticker costs about 13 calls, cached for 10 minutes).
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

## Change it with an AI agent

The repository carries its own rules for coding agents: [`AGENTS.md`](AGENTS.md) (how it fits together, the API, what never to do) and [`DESIGN.md`](DESIGN.md) (the look). Claude Code, Codex, Gemini CLI, Cursor and Copilot read them. Ready-made prompts, including one that builds the whole desk from nothing, are in [`PROMPTS.md`](PROMPTS.md).

## How it works

```
browser ──► Cloudflare Worker ──► data.arthara.id   (your key stays on the Worker)
   ▲             │
   └── public/   └──► Workers AI                    (writes the view from the facts)
```

- `src/arthara.js` calls the API (two at a time, waits when rate limited, follows pages).
- `src/facts.js` turns rows into named facts. The model never computes a number.
- `src/worker.js` serves `/api/tickers`, `/api/desk/:ticker` and `/api/view/:ticker`; everything else is the page in `public/`.

Settings in `wrangler.jsonc`: `VISITOR_LIMIT` and `TOTAL_LIMIT` cap fresh desks a minute (cache hits are free) so a shared address cannot run through your plan; the default fits the Investor plan. Remove the `ai` block if you do not want Workers AI (the page then offers the prompt to copy into your own assistant). Which macro series each kind of company gets is `DRIVER_RULES` in `src/arthara.js`.

## Costs

Cloudflare's free plan gives 100,000 Worker requests a day and 10,000 Workers AI neurons a day (a view uses about 150). Arthara calls count against your plan; the 10-minute cache means a refresh within that time costs nothing.

## Licence

MIT. Data is © its providers via Arthara and subject to Arthara's terms.
