// The Arthara data API client and the fetcher behind each tab. Runs on the Worker only: the key never reaches the browser.
// Each tab is a section with its own fetcher, so opening one tab spends only that tab's calls.

const BASE = 'https://data.arthara.id/v1';
const TEN_MINUTES = 600_000;

export class ArtharaError extends Error {
  constructor(code, message) {
    super(`${code}: ${message}`);
    this.code = code;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Answers kept in the Worker's memory for 10 minutes, so two tabs that need the same rows (prices, the snapshot)
// share one call while the Worker stays warm.
const memo = new Map();

// Calls in flight at once, across every request this Worker is serving: the plan's concurrency (Analyst 3,
// Investor 2), from the ARTHARA_CONCURRENCY setting. Over it, Arthara answers 429. Each request waits on its own
// short timer for a free slot (Workers cancel a request whose promise another request resolves), and a slot held
// longer than 30 seconds, by a request that was cancelled mid-call, is taken back.
let slots = 3;
const inFlight = new Map(); // token -> start time
let tokens = 0;
async function acquire() {
  for (;;) {
    const now = Date.now();
    for (const [k, at] of inFlight) if (now - at > 30_000) inFlight.delete(k);
    if (inFlight.size < slots) {
      const token = ++tokens;
      inFlight.set(token, now);
      return token;
    }
    await sleep(25);
  }
}
const release = (token) => inFlight.delete(token);

/** A client for one request: every call it makes is logged with its date and cost, for the page's Calls list. */
export function client(env) {
  slots = Number(env.ARTHARA_CONCURRENCY) || 3;
  const log = [];
  async function call(path, params = {}) {
    const url = new URL(BASE + path);
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    const key = url.toString();
    const hit = memo.get(key);
    if (hit && Date.now() - hit.at < TEN_MINUTES) {
      log.push({ path, as_of: hit.body.meta?.as_of ?? null, cost: 0, cached: true });
      return hit.body;
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      const token = await acquire();
      let res, body;
      try {
        res = await fetch(url, { headers: { Authorization: `Bearer ${env.ARTHARA_API_KEY}`, Accept: 'application/json' } });
        body = await res.json();
      } finally {
        release(token);
      }
      const code = body?.error?.code;
      if (res.status === 429 && code !== 'cooldown' && attempt < 2) {
        await sleep(Math.min(Number(res.headers.get('Retry-After')) || 2, 5) * 1000);
        continue;
      }
      if (body.error) throw new ArtharaError(code, body.error.message);
      log.push({ path, as_of: body.meta?.as_of ?? null, cost: body.meta?.cost ?? null });
      memo.set(key, { at: Date.now(), body });
      if (memo.size > 250) memo.delete(memo.keys().next().value);
      return body;
    }
    throw new ArtharaError('rate_limited', 'still limited after retries');
  }
  /** Every row of a paged answer, following meta.next_cursor (each page is a call). */
  async function all(path, params, pages = 4) {
    let rows = [];
    let cursor;
    for (let i = 0; i < pages; i++) {
      const body = await call(path, { ...params, cursor });
      rows = rows.concat(body.data);
      cursor = body.meta?.next_cursor;
      if (!cursor) break;
    }
    return rows;
  }
  return { call, all, log };
}

/** Run tasks a few at a time (the shared limit above keeps the total within the plan). A failed task carries its error. */
export async function pool(tasks, size = 3) {
  const out = new Array(tasks.length);
  let next = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (next < tasks.length) {
      const i = next++;
      try {
        out[i] = { ok: true, value: await tasks[i]() };
      } catch (e) {
        out[i] = { ok: false, error: e instanceof ArtharaError ? { code: e.code, message: e.message } : { code: 'error', message: String(e) } };
      }
    }
  }));
  return out;
}

/** Named tasks in, { name: rows } and { name: error } out: one failed call breaks one panel, not the tab. */
async function gather(named) {
  const names = Object.keys(named);
  const results = await pool(names.map((n) => named[n]));
  const raw = {}, errors = {};
  names.forEach((n, i) => (results[i].ok ? (raw[n] = results[i].value) : (errors[n] = results[i].error)));
  return { raw, errors };
}

/** null instead of an error when the data needs a higher plan, so the page can say so. */
const optional = (p) => p.catch((e) => { if (e.code === 'plan_upgrade_required') return null; throw e; });

const day = (d) => d.toISOString().slice(0, 10);
const back = (n) => day(new Date(Date.now() - n * 86400000));
const ahead = (n) => day(new Date(Date.now() + n * 86400000));

// ---------------------------------------------------------------- the list of companies and their themes

/** Every listed company, and its Arthara themes when the plan includes them (Analyst and up: 2 + one call per theme). */
export async function fetchCompanies(env, { themes: withThemes = true } = {}) {
  const c = client(env);
  const rows = (await c.all('/tickers', { limit: 1000 })).filter((r) => r.status !== 'delisted');
  const companies = rows.map((r) => ({
    ticker: r.ticker, name: r.name, sector: r.sector_name, sector_code: r.sector_code, industry: r.industry_name,
    industry_code: r.industry_code, sub_industry: r.sub_industry_name, sub_industry_code: r.sub_industry_code,
    board: r.board, status: r.status, listed: r.listing_date, themes: [], theme: null,
  })).sort((a, b) => a.ticker.localeCompare(b.ticker));

  let themes = [];
  if (!withThemes) return { companies, themes: [], themes_available: false };
  try {
    themes = (await c.call('/themes')).data.filter((t) => t.level === 'leaf');
  } catch (e) {
    if (e.code !== 'plan_upgrade_required') throw e;
    return { companies, themes: [], themes_available: false };
  }
  const byTicker = new Map(companies.map((x) => [x.ticker, x]));
  const members = await pool(themes.map((t) => () => c.call(`/themes/${t.slug}/members`)));
  themes.forEach((t, i) => {
    if (!members[i].ok) return;
    const list = members[i].value.data.members;
    const count = {};
    for (const m of list) count[m.sector_code] = (count[m.sector_code] || 0) + 1;
    t.main_sector = Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    t.size = list.length;
    for (const m of list) byTicker.get(m.ticker)?.themes.push(t.slug);
  });
  const bySlug = new Map(themes.map((t) => [t.slug, t]));
  for (const co of companies) {
    // The main theme: one whose members are mostly in the company's own sector, the most specific (smallest) first.
    const own = co.themes.map((s) => bySlug.get(s)).sort((a, b) =>
      (b.main_sector === co.sector_code) - (a.main_sector === co.sector_code) || a.size - b.size);
    co.theme = own[0]?.slug ?? null;
  }
  return { companies, themes: themes.map(({ slug, name, parent, size }) => ({ slug, name, parent, size })), themes_available: true };
}

// ---------------------------------------------------------------- the sections (one per tab)

// How many tickers one batched call may carry. Plans differ (Investor 3, Analyst 5, Quant 15, Desk 25); the first
// batch_too_large answer says the number, and it is remembered.
let batchMax = 25;

/** A batched endpoint called for many tickers, in as many calls as the plan's batch size needs. */
async function batched(c, path, params, tickers) {
  for (;;) {
    const chunks = [];
    for (let i = 0; i < tickers.length; i += batchMax) chunks.push(tickers.slice(i, i + batchMax));
    try {
      const out = [];
      for (const chunk of chunks) out.push(...(await c.call(path, { ...params, ticker: chunk.join(',') })).data);
      return out;
    } catch (e) {
      const n = Number(/up to (\d+) tickers/.exec(e.message)?.[1]);
      if (e.code !== 'batch_too_large' || !n || n >= batchMax) throw e;
      batchMax = n;
    }
  }
}

/** The tickers to compare a company with: itself first, then its peers, at most 11 in all. */
const peerList = (ticker, peers) => [ticker, ...peers.filter((p) => p !== ticker)].slice(0, 11);

// About a year of adjusted daily prices in one call. A tab that asks with the same address as another shares its rows
// (answers are kept 10 minutes in memory); a different `from` is a different call.
const prices = (c, ticker) => c.all('/prices/daily', { ticker, from: back(380), adjusted: true, limit: 500 }, 1);

// Two years of adjusted daily prices in one call, for the Price tab (a different address from the Overview's, so a separate call).
const prices2y = (c, ticker) => c.all('/prices/daily', { ticker, from: back(740), adjusted: true, limit: 1000 }, 1);

const SNAPSHOT_FIELDS = ['profitability.roe_pct', 'profitability.net_margin_pct', 'growth.revenue_yoy_pct', 'growth.net_income_yoy_pct',
  'dividend.yield_ttm_pct', 'leverage.net_debt_to_equity'];

/** The calls each section makes, roughly: the rate limits charge this much per fresh section. Keep it in step with SECTIONS. */
export const SECTION_COST = { overview: 1, price: 1, flow: 4, value: 6, macro: 8 };

/**
 * One fetcher per tab, under the tab's name. It gets the request's client and context ({ ticker, company, peers, drivers, ... })
 * and returns gather({ name: () => call, ... }): { raw, errors }. The plain company row is already in the context,
 * so the Overview needs only prices.
 */
export const SECTIONS = {
  overview: (c, { ticker }) => gather({ prices: () => prices(c, ticker) }),
  price: (c, { ticker }) => gather({ prices: () => prices2y(c, ticker) }),
  // The stock's two years of prices (the same call as the Price tab) and each macro driver over two years: one call per driver
  // (a daily series costs a few units, a monthly one 1), so cost is about 1 + 3 x 2.
  macro: (c, { ticker, drivers }) => gather({
    prices: () => prices2y(c, ticker),
    ...Object.fromEntries(drivers.map((id) => [id, () => c.call(`/macro/series/${id}`, { from: back(740), limit: 1000 })])),
  }),
  // Valuation of the company and its peers (batched: up to 11 tickers, 3 calls on the Analyst plan), the company's latest
  // figures, and its quarterly income statement (one call returns every line for every quarter).
  value: (c, { ticker, peers }) => gather({
    valuation: () => batched(c, '/fundamentals/valuation', {}, peerList(ticker, peers)),
    snapshot: () => c.call('/fundamentals/snapshot', { ticker, fields: SNAPSHOT_FIELDS.join(',') }).then((b) => b.data),
    income: () => c.all('/fundamentals/statements', { ticker, statement: 'income_statement', period_type: 'quarter', limit: 1000 }, 2),
  }),
  // Foreign flow (about 6 weeks of days), broker net values summed over 30 days (granularity=period needs the Analyst plan),
  // holders of 1% or more, and the foreign share of issued shares by month (4 months back, for "three months ago").
  flow: (c, { ticker }) => gather({
    foreign: () => c.all('/foreign-flow', { ticker, from: back(45), limit: 150 }, 1),
    brokers: () => c.all('/broker-summary', { ticker, from: back(30), granularity: 'period', limit: 150 }, 1),
    holders: () => c.all('/ownership/holders', { ticker, min_stake_pct: 1, limit: 150 }, 1),
    composition: () => c.all('/ownership/composition', { ticker, from: back(130), limit: 20 }, 1),
  }),
};
