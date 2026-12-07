// The desk's Worker. It serves the page (public/) and three JSON routes, and is the only place the Arthara key is used.
//   GET /api/tickers     every listed company: code, name, sector (1 Arthara call, cached a day)
//   GET /api/desk/BBRI   every panel's facts and chart series for one ticker (about 13 Arthara calls, cached 10 minutes)
//   GET /api/view/BBRI   the written view from Workers AI, built from those facts only (cached 10 minutes)
// Cached answers are served by Cloudflare before this code runs, so only fresh work reaches the rate limits below.
import { ArtharaError, fetchDesk, fetchTickers } from './arthara.js';
import { SYSTEM, buildFacts, viewPrompt } from './facts.js';

const MODEL = '@cf/openai/gpt-oss-120b'; // a Workers AI model; about 150 of the free 10,000 daily neurons per view
const TICKER = /^[A-Z0-9]{1,8}$/;
const TEN_MINUTES = 600;
const ONE_DAY = 86400;

const json = (body, status = 200, maxAge = 0) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store' },
  });

// Kept in the Worker's memory between requests while it stays warm: the company list (refreshed every 6 hours)
// and the last desks built, so writing a view right after loading a desk costs no second round of calls.
let companies = { at: 0, list: [], byTicker: new Map() };
const desks = new Map();

async function companyList(env) {
  if (Date.now() - companies.at < 6 * 3600 * 1000 && companies.list.length) return companies;
  const list = await fetchTickers(env);
  companies = { at: Date.now(), list, byTicker: new Map(list.map((c) => [c.ticker, c])) };
  return companies;
}

function warmDesk(ticker) {
  const hit = desks.get(ticker);
  return hit && Date.now() - hit.at < TEN_MINUTES * 1000 ? hit.desk : null;
}

async function desk(env, company) {
  const { raw, errors, calls } = await fetchDesk(env, company.ticker, company.industry_code);
  const facts = buildFacts(raw);
  const d = { ...facts, company, errors, calls, fetched_at: new Date().toISOString() };
  const full = { ...d, system: SYSTEM, prompt: viewPrompt(d) }; // the prompt lets the page offer "copy into your own agent"
  desks.set(company.ticker, { at: Date.now(), desk: full });
  if (desks.size > 50) desks.delete(desks.keys().next().value);
  return full;
}

/** Limits fresh work per visitor and in total, so a shared address cannot run through your Arthara plan. */
async function overLimit(env, request) {
  const visitor = request.headers.get('CF-Connecting-IP') || 'local';
  if (env.VISITOR_LIMIT && !(await env.VISITOR_LIMIT.limit({ key: visitor })).success) return 'You are loading desks too fast. Wait a minute.';
  if (env.TOTAL_LIMIT && !(await env.TOTAL_LIMIT.limit({ key: 'all' })).success) return 'The desk is busy. Try again in a minute.';
  return null;
}

async function handle(request, env) {
  const url = new URL(request.url);
  if (url.pathname === '/api/tickers') {
    const { list } = await companyList(env);
    return json({ count: list.length, tickers: list }, 200, ONE_DAY);
  }
  const m = url.pathname.match(/^\/api\/(desk|view)\/([^/]+)$/);
  if (!m) return json({ error: 'not_found', message: 'Use /api/tickers, /api/desk/TICKER or /api/view/TICKER' }, 404);
  const ticker = decodeURIComponent(m[2]).toUpperCase();
  if (!TICKER.test(ticker)) return json({ error: 'bad_ticker', message: 'A ticker is 1 to 8 letters or digits, such as BBRI.' }, 400);

  const company = (await companyList(env)).byTicker.get(ticker);
  if (!company) return json({ error: 'unknown_ticker', message: `${ticker} is not a listed company. Search by name or code.` }, 404, TEN_MINUTES);
  let d = warmDesk(ticker);
  if (!d) {
    const limited = await overLimit(env, request);
    if (limited) return json({ error: 'rate_limited', message: limited }, 429);
    d = await desk(env, company);
  }
  if (m[1] === 'desk') return json(d, 200, Object.keys(d.errors).length ? 60 : TEN_MINUTES);

  if (!env.AI) return json({ error: 'no_ai', message: 'Workers AI is not bound. Copy the prompt into your own AI agent instead.', system: d.system, prompt: d.prompt }, 501);
  const out = await env.AI.run(MODEL, {
    messages: [{ role: 'system', content: d.system }, { role: 'user', content: d.prompt }],
    max_tokens: 2000,
    temperature: 0.2,
  });
  const view = String(out.response ?? out.choices?.[0]?.message?.content ?? '').trim();
  return json({ ticker, as_of: d.as_of, model: MODEL, view, system: d.system, prompt: d.prompt }, 200, TEN_MINUTES);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
    if (!env.ARTHARA_API_KEY) {
      return json({ error: 'missing_key', message: 'The Arthara key is not set. Run: npx wrangler secret put ARTHARA_API_KEY' }, 500);
    }
    try {
      return await handle(request, env);
    } catch (e) {
      const code = e instanceof ArtharaError ? e.code : 'error';
      console.log(JSON.stringify({ level: 'error', path: url.pathname, code, message: String(e.message || e) }));
      const status = { invalid_key: 401, cooldown: 429, rate_limited: 429, no_data: 404, invalid_params: 400 }[code] || 502;
      return json({ error: code, message: String(e.message || e) }, status);
    }
  },
};
