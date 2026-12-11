// The desk's Worker. It serves the page (public/) and three kinds of JSON route, and is the only place the Arthara key is used.
//   GET /api/tickers                      every listed company with its sector, industry and themes (cached a day)
//   GET /api/desk/BBRI/overview           one tab's facts and chart series (cached 10 minutes); tabs are the keys of SECTIONS
//   GET /api/view/BBRI                    the written view from Workers AI, built from every tab's facts (cached 10 minutes)
// Cached answers are served by Cloudflare before this code runs, so only fresh work reaches the rate limits below.
import { ArtharaError, SECTIONS, client, fetchCompanies, sectionCost } from './arthara.js';
import { BUILDERS, SYSTEM, viewPrompt } from './facts.js';
import { THEME_DRIVERS, driversFor } from './themes.js';

// A Workers AI model. It reasons before it writes; low effort writes the same shape in about 5 seconds instead of 20,
// for about 120 of the free 10,000 daily neurons per view.
const MODEL = '@cf/openai/gpt-oss-120b';
const TICKER = /^[A-Z0-9]{1,8}$/;
const TEN_MINUTES = 600;
const ONE_DAY = 86400;

const json = (body, status = 200, maxAge = 0) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store' },
  });

// The plain company list (one call), kept in memory for 6 hours: it checks codes and picks default peers.
let listing = { at: 0, byTicker: new Map(), list: [] };
async function companies(env) {
  if (Date.now() - listing.at < 6 * 3600 * 1000 && listing.list.length) return listing;
  const { companies: list } = await fetchCompanies(env, { themes: false });
  listing = { at: Date.now(), list, byTicker: new Map(list.map((c) => [c.ticker, c])) };
  return listing;
}

/** What a tab needs besides the ticker: the macro drivers for its theme or industry, and the peers to compare with. */
function contextFor(url, company, list) {
  const theme = url.searchParams.get('theme');
  const themeName = (url.searchParams.get('tname') || '').slice(0, 60);
  const macro = driversFor({ theme: THEME_DRIVERS[theme] ? theme : null, themeName, industryCode: company.industry_code, industry: company.sub_industry });
  const asked = (url.searchParams.get('peers') || '').split(',').map((p) => p.trim().toUpperCase()).filter((p) => list.byTicker.has(p));
  // Without a list from the page: the companies in the same sub-industry, or the whole industry when the sub-industry has
  // fewer than 3 (TLKM is alone in its sub-industry). Main-board companies first: they are the larger, more comparable ones.
  const same = (key) => list.list.filter((c) => c[key] === company[key] && c.status === 'active' && c.ticker !== company.ticker)
    .sort((a, b) => (b.board === 'main') - (a.board === 'main') || a.ticker.localeCompare(b.ticker)).map((c) => c.ticker);
  const bySub = asked.length ? [] : same('sub_industry_code');
  const wide = !asked.length && bySub.length < 3;
  const peers = asked.length ? asked : wide ? same('industry_code') : bySub;
  return { ticker: company.ticker, company, macro, drivers: macro.drivers, peers: peers.slice(0, 10), peerBasis: asked.length ? 'theme' : wide ? 'industry' : 'sub-industry' };
}

/** Limits fresh work per visitor and in total, charged in Arthara calls, so a shared address cannot run through your plan. */
async function overLimit(env, request, cost) {
  const visitor = request.headers.get('CF-Connecting-IP') || 'local';
  if (env.VISITOR_LIMIT && !(await env.VISITOR_LIMIT.limit({ key: visitor, delta: cost })).success) return 'You are loading too fast. Wait a minute.';
  if (env.TOTAL_LIMIT && !(await env.TOTAL_LIMIT.limit({ key: 'all', delta: cost })).success) return 'The desk is busy. Try again in a minute.';
  return null;
}

async function section(env, name, ctx) {
  const c = client(env);
  const { raw, errors } = await SECTIONS[name](c, ctx);
  const built = BUILDERS[name](raw, ctx);
  return { ...built, errors, calls: c.log };
}

async function handle(request, env) {
  const url = new URL(request.url);
  if (url.pathname === '/api/tickers') {
    const data = await fetchCompanies(env, { themes: true });
    return json({ count: data.companies.length, themes_available: data.themes_available, themes: data.themes, tickers: data.companies }, 200, ONE_DAY);
  }
  const m = url.pathname.match(/^\/api\/(?:desk\/([^/]+)\/([a-z]+)|view\/([^/]+))$/);
  if (!m) return json({ error: 'not_found', message: 'Use /api/tickers, /api/desk/TICKER/SECTION or /api/view/TICKER' }, 404);
  const ticker = decodeURIComponent(m[1] || m[3]).toUpperCase();
  const name = m[2];
  if (!TICKER.test(ticker)) return json({ error: 'bad_ticker', message: 'A ticker is 1 to 8 letters or digits, such as BBRI.' }, 400);
  if (name && !SECTIONS[name]) return json({ error: 'bad_section', message: `Sections: ${Object.keys(SECTIONS).join(', ')}` }, 404);

  const list = await companies(env);
  const company = list.byTicker.get(ticker);
  if (!company) return json({ error: 'unknown_ticker', message: `${ticker} is not a listed company. Search by name or code.` }, 404, TEN_MINUTES);
  const ctx = contextFor(url, company, list);

  if (name) {
    const limited = await overLimit(env, request, sectionCost(name, company));
    if (limited) return json({ error: 'rate_limited', message: limited }, 429);
    const s = await section(env, name, ctx);
    const body = { ticker, section: name, company, peer_basis: ctx.peerBasis, ...s, fetched_at: new Date().toISOString() };
    return json(body, 200, Object.keys(s.errors).length ? 60 : TEN_MINUTES);
  }

  // The view reads every tab at once (calls already made for open tabs are reused from memory), then writes.
  const limited = await overLimit(env, request, 12);
  if (limited) return json({ error: 'rate_limited', message: limited }, 429);
  const facts = {};
  const read = Date.now();
  for (const s of await Promise.all(Object.keys(SECTIONS).map((n) => section(env, n, ctx)))) Object.assign(facts, s.facts);
  const readMs = Date.now() - read;
  delete facts['co.description'];
  const asOf = facts['px.last_date'] || new Date().toISOString().slice(0, 10);
  const prompt = viewPrompt(ticker, company, facts, asOf);
  if (!env.AI) return json({ error: 'no_ai', message: 'Workers AI is not bound. Copy the prompt into your own AI agent instead.', system: SYSTEM, prompt }, 501);
  const out = await env.AI.run(MODEL, {
    messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }],
    reasoning_effort: 'low',
    max_tokens: 1500,
    temperature: 0.2,
  });
  const view = String(out.response ?? out.choices?.[0]?.message?.content ?? '').trim();
  const timing = { read_ms: readMs, write_ms: Date.now() - read - readMs, tokens: out.usage ?? null };
  return json({ ticker, as_of: asOf, model: MODEL, view, timing, system: SYSTEM, prompt }, 200, TEN_MINUTES);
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
      const status = { invalid_key: 401, ip_limit_reached: 403, quota_exhausted: 429, cooldown: 429, rate_limited: 429, no_data: 404, invalid_params: 400 }[code] || 502;
      return json({ error: code, message: String(e.message || e) }, status);
    }
  },
};
