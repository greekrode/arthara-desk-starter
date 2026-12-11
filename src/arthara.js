// The Arthara data API client and the fetchers behind each tab. Runs on the Worker only: the key never reaches the browser.
// Each tab is a section with its own fetcher, so opening one tab spends only that tab's calls.

import { needsSegments } from './valuation.js';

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

export const SNAPSHOT_FIELDS = [
  'income_statement.revenue_ttm', 'income_statement.ebitda_ttm', 'income_statement.profit_to_parent_ttm', 'cash_flow.free_cash_flow_ttm',
  'cash_flow.operating_cash_flow_ttm', 'cash_flow.capex_ttm', 'balance_sheet.net_debt',
  'profitability.gross_margin_pct', 'profitability.ebitda_margin_pct', 'profitability.net_margin_pct', 'profitability.roe_pct',
  'profitability.roa_pct', 'profitability.roic_pct', 'growth.revenue_yoy_pct', 'growth.net_income_yoy_pct', 'growth.revenue_growth_3y_cagr_pct',
  'leverage.net_debt_to_ebitda', 'leverage.net_debt_to_equity', 'leverage.interest_coverage', 'liquidity.current_ratio',
  'dividend.yield_ttm_pct', 'dividend.payout_ttm_pct', 'dividend.years_paid', 'risk.beta',
  'bank.nim_pct', 'bank.loan_growth_pct', 'bank.casa_ratio_pct', 'bank.cost_of_credit_pct', 'bank.ldr_pct', 'industry.npl_gross_pct', 'industry.car_pct',
];
const HISTORY_FIELDS = ['profitability.gross_margin_pct', 'profitability.ebitda_margin_pct', 'profitability.net_margin_pct', 'profitability.roe_pct',
  'leverage.net_debt_to_equity', 'growth.revenue_yoy_quarter_pct'];
const PEER_FIELDS = ['profitability.roe_pct', 'dividend.yield_ttm_pct', 'growth.revenue_yoy_pct', 'profitability.net_margin_pct'];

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

// Five years in one call (Analyst keeps 5 years and pages 5,000 rows; a plan with less history gets what it has). Every tab
// asks with the same address, so the rows are fetched once and shared.
const prices = (c, ticker) => c.all('/prices/daily', { ticker, from: back(1830), adjusted: true, limit: 5000 }, 1);
const ihsg = (c) => c.all('/indexes/IHSG/prices', { from: back(1830), limit: 5000 }, 1);
const foreign = (c, ticker) => c.all('/foreign-flow', { ticker, from: back(90), to: back(0), limit: 250 });
const accumulation = (c, ticker) => optional(c.all('/broker-flow/accumulation', { ticker, from: back(30), to: back(0), limit: 250 }));
const peerList = (ticker, peers) => [ticker, ...peers.filter((p) => p !== ticker)].slice(0, 11);
const valuation = (c, ticker) => c.call('/fundamentals/valuation', { ticker }).then((b) => (b.data[0] ? { ...b.data[0], as_of: b.meta?.as_of } : null));
const snapshot = (c, ticker) => c.call('/fundamentals/snapshot', { ticker, fields: SNAPSHOT_FIELDS.join(',') }).then((b) => b.data);
const profile = (c, ticker) => c.call(`/companies/${ticker}/profile`).then((b) => b.data);

// Business segments, only for a company whose IDX label can hide its real business (industrials: UNTR is mostly mining). One call
// (cost 2), shared by every tab that picks the valuation method. A company the label settles gets null and no call.
const segments = (c, ticker, company) => (needsSegments(company)
  ? optional(c.all('/fundamentals/segments', { ticker, period_type: 'annual', measure: 'revenue', limit: 250 }, 1)) : Promise.resolve(null));

async function brokers(c, ticker) {
  const from = back(30), to = back(0);
  try {
    const rows = await c.all('/broker-summary', { ticker, granularity: 'period', from, to, limit: 250 });
    return { basis: 'period', rows: rows.map((r) => ({ broker: r.broker_code, net_value: r.net_value })) };
  } catch (e) {
    if (e.code !== 'plan_upgrade_required') throw e;
    // Below the Analyst plan: the daily rows, summed per broker over the same window.
    const rows = await c.all('/broker-summary', { ticker, granularity: 'daily', from, to, limit: 250 }, 8);
    const sum = new Map();
    for (const r of rows) sum.set(r.broker_code, (sum.get(r.broker_code) || 0) + (r.net_value || 0));
    return { basis: 'daily, summed', rows: [...sum].map(([broker, net_value]) => ({ broker, net_value })) };
  }
}

// The IDX sector index of each IDX-IC sector (GET /v1/indexes, type sectoral).
export const SECTOR_INDEX = { A: 'IDXENERGY', B: 'IDXBASIC', C: 'IDXINDUST', D: 'IDXNONCYC', E: 'IDXCYCLIC', F: 'IDXHEALTH',
  G: 'IDXFINANCE', H: 'IDXPROPERT', I: 'IDXTECHNO', J: 'IDXINFRA', K: 'IDXTRANS' };

const shiftDay = (d, n) => day(new Date(new Date(d + 'T00:00:00Z').getTime() + n * 86400000));

/** Every sector's rotation against the IHSG now, and the four weekly snapshots before it (the tails on the map). */
async function sectorRotation(c) {
  const now = (await c.call('/signals/rotation', { universe: 'sectors' })).data;
  const latest = now[0]?.date;
  if (!latest) return { now, tails: [] };
  const tails = await Promise.all([28, 21, 14, 7].map((n) => c.call('/signals/rotation', { universe: 'sectors', date: shiftDay(latest, -n) })
    .then((b) => b.data).catch((e) => { if (e.code === 'not_found') return null; throw e; }))); // a holiday week has no snapshot
  return { now, tails: tails.filter(Boolean) };
}

/** The calls each section makes, roughly: the rate limits charge this much per fresh section. */
export const SECTION_COST = { overview: 4, technicals: 3, sector: 9, flow: 7, financials: 5, valuation: 6, macro: 4, company: 3, signals: 7 };

/** SECTION_COST, plus the segments call (cost 2) in the three tabs that choose the valuation method, for a company that needs it. */
export const sectionCost = (name, company) => SECTION_COST[name] + (['overview', 'valuation', 'signals'].includes(name) && needsSegments(company) ? 2 : 0);

export const SECTIONS = {
  overview: (c, { ticker, company }) => gather({
    prices: () => prices(c, ticker), valuation: () => valuation(c, ticker), snapshot: () => snapshot(c, ticker), profile: () => profile(c, ticker),
    segments: () => segments(c, ticker, company),
  }),
  technicals: (c, { ticker }) => gather({
    prices: () => prices(c, ticker),
    beta: () => c.call('/prices/beta', { ticker }).then((b) => b.data),
    wyckoff: () => optional(c.call('/signals/wyckoff', { ticker }).then((b) => b.data[0] ?? null)),
  }),
  sector: (c, { ticker, company }) => gather({
    prices: () => prices(c, ticker),
    sector_index: () => c.all(`/indexes/${SECTOR_INDEX[company.sector_code]}/prices`, { from: back(400), limit: 1000 }, 1),
    ihsg: () => ihsg(c),
    rotation: () => optional(sectorRotation(c)),
    stocks: () => optional(c.call('/signals/rotation', { universe: 'stocks', sector_code: company.sector_code }).then((b) => b.data)),
    strength: () => c.call('/prices/relative-strength', { ticker }).then((b) => b.data),
  }),
  flow: (c, { ticker }) => gather({
    brokers: () => brokers(c, ticker),
    foreign: () => foreign(c, ticker),
    accum: () => accumulation(c, ticker),
    holders: () => c.call('/ownership/holders', { ticker, min_stake_pct: 1 }).then((b) => b.data),
    composition: () => c.all('/ownership/composition', { ticker, limit: 250 }),
    insiders: () => c.all('/ownership/insider-transactions', { ticker, limit: 100 }),
  }),
  financials: (c, { ticker }) => gather({
    snapshot: () => snapshot(c, ticker),
    history: () => c.all('/fundamentals/history', { ticker, fields: HISTORY_FIELDS.join(',') }),
    statements: () => c.all('/fundamentals/statements', { ticker, statement: 'income_statement', period_type: 'quarter', from: back(1200) }),
    dividends: () => c.all('/dividends', { ticker, limit: 100 }),
    metrics: () => c.call('/fundamentals/industry-metrics', { ticker }).then((b) => b.data[0] ?? null),
  }),
  valuation: (c, { ticker, peers, company }) => {
    const list = peerList(ticker, peers);
    return gather({
      valuation: () => valuation(c, ticker),
      peers: () => batched(c, '/fundamentals/valuation', {}, list),
      peer_snapshot: () => batched(c, '/fundamentals/snapshot', { fields: PEER_FIELDS.join(',') }, list),
      segments: () => segments(c, ticker, company),
    });
  },
  macro: (c, { ticker, drivers }) => gather({
    prices: () => prices(c, ticker),
    ...Object.fromEntries(drivers.map((sid) => [`macro:${sid}`, () => c.all(`/macro/series/${sid}`, { from: back(740), limit: 1000 }, 1)])),
  }),
  // The scorecard, alpha and setup history: mostly rows other tabs already fetched (prices, foreign flow, broker
  // accumulation, peer valuations), plus five years of the IHSG.
  signals: (c, { ticker, peers, company }) => gather({
    prices: () => prices(c, ticker),
    ihsg: () => ihsg(c),
    foreign: () => foreign(c, ticker),
    accum: () => accumulation(c, ticker),
    peers: () => batched(c, '/fundamentals/valuation', {}, peerList(ticker, peers)),
    segments: () => segments(c, ticker, company),
  }),
  company: (c, { ticker }) => gather({
    profile: () => profile(c, ticker),
    events: () => c.all('/calendar/events', { ticker, from: back(30), to: ahead(60), limit: 100 }, 1), // the API allows 92 days
    actions: () => c.all('/corporate-actions', { ticker, from: back(730), limit: 100 }, 1),
  }),
};
