# Alpha Desk canvas

A starting point for your own stock desk for Indonesian (IDX) listed companies, on [Arthara](https://arthara.id/api) data. You build it one tab at a time with an AI coding agent, then deploy it as your own website on Cloudflare's free plan.

The canvas gives you:

- a search box for all listed companies (by code, name or theme) and a company header with the last price,
- one tab, Overview, with a one-year price chart,
- a small server (a Cloudflare Worker) that keeps your Arthara key secret and caches answers,
- the rules your coding agent follows (`AGENTS.md`, `DESIGN.md`) and the tests.

Not investment advice.

## The 7 steps

Each step is a prompt you paste into your coding agent. All of them are in [`PROMPTS.md`](PROMPTS.md).

1. **Put the canvas online.** Set it up, add your key yourself, deploy, check BBRI.
2. **Price.** Returns, moving averages, 52-week range and RSI, with a chart.
3. **Flow and owners.** Foreign flow, top brokers, big shareholders.
4. **Financials and value.** The right valuation yardstick for the business, against its peers.
5. **Macro.** The outside series that move the company, and how closely the stock followed them.
6. **The view.** AI writes a short view from your facts only, citing each number.
7. **Check the AI's work.** Audit the desk against the API and fix what is wrong.

Done early? Add a Signals tab (also in `PROMPTS.md`).

## Class kit

[`class-kit/`](class-kit/) has the class handout ([`Arthara_Class_Handout.pdf`](class-kit/Arthara_Class_Handout.pdf)) and every prompt as a text file in [`class-kit/prompts/`](class-kit/prompts/), numbered in class order. Copy from those files, not from the PDF.

## What you need

- An Arthara API key (Analyst plan gives every endpoint the steps use): [arthara.id/api](https://arthara.id/api).
- A free Cloudflare account: [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up).
- Node.js 20 or newer.

## Run it on your computer

```sh
npm install
cp .dev.vars.example .dev.vars    # then put your key in .dev.vars (never commit it; it is gitignored)
npm run dev                       # http://localhost:8787
npm test                          # the tests, no network
```

## Put it online

```sh
npx wrangler login                          # opens Cloudflare in your browser
npx wrangler secret put ARTHARA_API_KEY     # paste your key when asked; it is stored encrypted on Cloudflare
npx wrangler deploy                         # prints your address: https://my-alpha-desk.<you>.workers.dev
```

Change `"name"` in `wrangler.jsonc` first if you want a different address. Never paste your key into a chat with an AI agent.

## Licence

MIT. Data is © its providers via Arthara and subject to Arthara's terms.
