// The desk's Worker. It serves the page (public/) and two kinds of JSON route, and is the only place the Arthara key is used.
//   GET /api/tickers                      every listed company with its sector, industry and themes (cached a day)
//   GET /api/view/BBRI                    an AI-written view from the facts of every tab (Workers AI, cached 10 minutes)
//   GET /api/desk/BBRI/overview           one tab's facts and chart series (cached 10 minutes); tabs are the keys of SECTIONS
// Cached answers are served by Cloudflare before this code runs, so only fresh work reaches the rate limits below.
import { ArtharaError, SECTIONS, SECTION_COST, client, fetchCompanies } from './arthara.js';
import { BUILDERS } from './facts.js';
import { THEME_DRIVERS, driversFor } from './themes.js';
import { INSTRUCTION, MODEL, SHAPE, checkCitations, factLines, readStance, textOf } from './view.js';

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
  // Without a list from the page: the companies in the same sub-industry, widening to the same industry when that gives fewer than 3.
  // Same sub-industry first, then main-board companies: they are the larger, more comparable ones.
  const others = list.list.filter((c) => c.status === 'active' && c.ticker !== company.ticker);
  const sub = others.filter((c) => c.sub_industry_code === company.sub_industry_code);
  const candidates = sub.length >= 3 ? sub : others.filter((c) => c.industry_code === company.industry_code);
  const near = (c) => c.sub_industry_code === company.sub_industry_code;
  const found = candidates.sort((a, b) => near(b) - near(a) || (b.board === 'main') - (a.board === 'main') || a.ticker.localeCompare(b.ticker)).map((c) => c.ticker);
  const peers = asked.length ? asked : found;
  const peerBasis = asked.length ? 'theme' : sub.length >= 3 ? 'sub-industry' : 'industry';
  return { ticker: company.ticker, company, macro, drivers: macro.drivers, peers: peers.slice(0, 10), peerBasis };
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

const VIEW_TABS = ['overview', 'price', 'flow', 'value', 'macro'];

/** The facts of every tab, gathered in parallel, and one question to the model. */
async function view(env, ctx) {
  const parts = await Promise.all(VIEW_TABS.map(async (name) => [name, await section(env, name, ctx)]));
  const facts = {}, missing = [];
  for (const [name, s] of parts) {
    Object.assign(facts, s.facts);
    for (const call of Object.keys(s.errors)) missing.push(`${name}.${call}`);
  }
  const res = await env.AI.run(MODEL, {
    instructions: `${INSTRUCTION}\n\n${SHAPE}`,
    input: `Company: ${ctx.company.name} (${ctx.ticker}).\nFacts, one per line as [fact key] = value (as of date):\n${factLines(facts)}${missing.length ? `\nNot loaded: ${missing.join(', ')}` : ''}`,
    reasoning: { effort: 'low' },
  });
  const text = textOf(res).trim();
  if (!text) throw new Error('The model returned no text.');
  const cited = checkCitations(text, facts);
  return { text, ...readStance(text), cited, invalid_keys: Object.keys(cited).filter((k) => !cited[k].ok), cited_count: Object.keys(cited).length, facts_used: Object.keys(facts).length, model: MODEL };
}

async function handle(request, env) {
  const url = new URL(request.url);
  if (url.pathname === '/api/tickers') {
    const data = await fetchCompanies(env, { themes: true });
    return json({ count: data.companies.length, themes_available: data.themes_available, themes: data.themes, tickers: data.companies }, 200, ONE_DAY);
  }
  const v = url.pathname.match(/^\/api\/view\/([^/]+)$/);
  if (v) {
    const ticker = decodeURIComponent(v[1]).toUpperCase();
    if (!TICKER.test(ticker)) return json({ error: 'bad_ticker', message: 'A ticker is 1 to 8 letters or digits, such as BBRI.' }, 400);
    const list = await companies(env);
    const company = list.byTicker.get(ticker);
    if (!company) return json({ error: 'unknown_ticker', message: `${ticker} is not a listed company. Search by name or code.` }, 404, TEN_MINUTES);
    const limited = await overLimit(env, request, VIEW_TABS.reduce((n, t) => n + SECTION_COST[t], 0));
    if (limited) return json({ error: 'rate_limited', message: limited }, 429);
    return json({ ticker, ...(await view(env, contextFor(url, company, list))), written_at: new Date().toISOString() }, 200, TEN_MINUTES);
  }
  const m = url.pathname.match(/^\/api\/desk\/([^/]+)\/([a-z]+)$/);
  if (!m) return json({ error: 'not_found', message: 'Use /api/tickers or /api/desk/TICKER/SECTION' }, 404);
  const ticker = decodeURIComponent(m[1]).toUpperCase();
  const name = m[2];
  if (!TICKER.test(ticker)) return json({ error: 'bad_ticker', message: 'A ticker is 1 to 8 letters or digits, such as BBRI.' }, 400);
  if (!SECTIONS[name]) return json({ error: 'bad_section', message: `Sections: ${Object.keys(SECTIONS).join(', ')}` }, 404);

  const list = await companies(env);
  const company = list.byTicker.get(ticker);
  if (!company) return json({ error: 'unknown_ticker', message: `${ticker} is not a listed company. Search by name or code.` }, 404, TEN_MINUTES);
  const ctx = contextFor(url, company, list);

  const limited = await overLimit(env, request, SECTION_COST[name]);
  if (limited) return json({ error: 'rate_limited', message: limited }, 429);
  const s = await section(env, name, ctx);
  const body = { ticker, section: name, company, peer_basis: ctx.peerBasis, ...s, fetched_at: new Date().toISOString() };
  return json(body, 200, Object.keys(s.errors).length ? 60 : TEN_MINUTES);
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
