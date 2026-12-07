// The desk's Worker. It serves the page (public/) and two JSON routes, and is the only place the Arthara key is used.
//   GET /api/desk/BBRI   every panel's facts and chart series for one ticker (about 13 Arthara calls, cached 10 minutes)
//   GET /api/view/BBRI   the written view from Workers AI, built from those facts only (cached 10 minutes)
import { ArtharaError, fetchDesk } from './arthara.js';
import { SYSTEM, buildFacts, viewPrompt } from './facts.js';

const MODEL = '@cf/openai/gpt-oss-120b'; // a Workers AI model; about 150 of the free 10,000 daily neurons per view
const TICKER = /^[A-Z0-9]{1,8}$/;

const json = (body, status = 200, maxAge = 0) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store' },
  });

function allowed(env, ticker) {
  // ALLOWED_TICKERS (optional, comma-separated) limits a public demo to a few tickers so strangers cannot spend your plan.
  const list = (env.ALLOWED_TICKERS || '').split(',').map((t) => t.trim()).filter(Boolean);
  return !list.length || list.includes(ticker);
}

async function desk(env, ticker) {
  const { raw, errors, calls } = await fetchDesk(env, ticker);
  const d = { ...buildFacts(raw), errors, calls, fetched_at: new Date().toISOString() };
  return { ...d, system: SYSTEM, prompt: viewPrompt(d) }; // the prompt lets the page offer "copy into your own agent"
}

async function handle(request, env) {
  const url = new URL(request.url);
  const m = url.pathname.match(/^\/api\/(desk|view)\/([^/]+)$/);
  if (!m) return json({ error: 'not_found', message: 'Use /api/desk/TICKER or /api/view/TICKER' }, 404);
  const ticker = decodeURIComponent(m[2]).toUpperCase();
  if (!TICKER.test(ticker)) return json({ error: 'bad_ticker', message: 'A ticker is 1 to 8 letters or digits, such as BBRI.' }, 400);
  if (!allowed(env, ticker)) return json({ error: 'not_allowed', message: `This demo only shows ${env.ALLOWED_TICKERS}.` }, 403);
  if (!env.ARTHARA_API_KEY) {
    return json({ error: 'missing_key', message: 'The Arthara key is not set. Run: npx wrangler secret put ARTHARA_API_KEY' }, 500);
  }

  try {
    const d = await desk(env, ticker);
    if (m[1] === 'desk') return json(d, 200, Object.keys(d.errors).length ? 60 : 600);

    const prompt = d.prompt;
    if (!env.AI) return json({ error: 'no_ai', message: 'Workers AI is not bound. Copy the prompt into your own AI agent instead.', system: SYSTEM, prompt }, 501);
    const out = await env.AI.run(MODEL, {
      messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }],
      max_tokens: 2000,
      temperature: 0.2,
    });
    return json({ ticker, as_of: d.as_of, model: MODEL, view: String(out.response ?? out.choices?.[0]?.message?.content ?? '').trim(), system: SYSTEM, prompt }, 200, 600);
  } catch (e) {
    const code = e instanceof ArtharaError ? e.code : 'error';
    console.log(JSON.stringify({ level: 'error', route: m[1], ticker, code, message: String(e.message || e) }));
    const status = code === 'invalid_key' ? 401 : code === 'cooldown' || code === 'rate_limited' ? 429 : code === 'no_data' ? 404 : code === 'invalid_params' ? 400 : 502;
    return json({ error: code, message: String(e.message || e) }, status);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
      return handle(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};
