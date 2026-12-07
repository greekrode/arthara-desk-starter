// The Arthara data API client and the one function that fetches every panel's rows for one ticker.
// Runs on the Worker only: the API key never reaches the browser.

const BASE = 'https://data.arthara.id/v1';

export class ArtharaError extends Error {
  constructor(code, message) {
    super(`${code}: ${message}`);
    this.code = code;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** One call. Returns the whole answer, { data, meta }. Waits and retries when the plan's rate is exceeded. */
async function call(env, log, path, params = {}) {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${env.ARTHARA_API_KEY}`, Accept: 'application/json' } });
    const body = await res.json();
    const code = body?.error?.code;
    if (res.status === 429 && code !== 'cooldown' && attempt < 2) {
      await sleep(Math.min(Number(res.headers.get('Retry-After')) || 2, 5) * 1000);
      continue;
    }
    if (body.error) throw new ArtharaError(code, body.error.message);
    log.push({ path, as_of: body.meta?.as_of ?? null, cost: body.meta?.cost ?? null });
    return body;
  }
  throw new ArtharaError('rate_limited', 'still limited after retries');
}

/** Every row of a paged answer, following meta.next_cursor (each page is a call). */
async function all(env, log, path, params, pages = 4) {
  let rows = [];
  let cursor;
  for (let i = 0; i < pages; i++) {
    const body = await call(env, log, path, { ...params, cursor });
    rows = rows.concat(body.data);
    cursor = body.meta?.next_cursor;
    if (!cursor) break;
  }
  return rows;
}

const day = (d) => d.toISOString().slice(0, 10);
const back = (d, n) => day(new Date(d.getTime() - n * 86400000));

/** Run tasks two at a time: the Investor plan allows two calls in flight. */
async function pool(tasks, size = 2) {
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

export const SNAPSHOT_FIELDS = [
  'valuation.pe', 'valuation.pb', 'profitability.roe_pct', 'profitability.net_margin_pct', 'growth.revenue_yoy_pct',
  'growth.net_income_yoy_pct', 'leverage.net_debt_to_equity', 'dividend.yield_ttm_pct', 'dividend.years_without_cut',
  'bank.nim_pct', 'bank.casa_ratio_pct', 'bank.cost_of_credit_pct', 'bank.loan_growth_pct', 'bank.ldr_pct',
];

/** Every listed company (one call): code, name, sector and industry. Delisted companies are left out. */
export async function fetchTickers(env) {
  const rows = await all(env, [], '/tickers', { limit: 1000 });
  return rows
    .filter((r) => r.status !== 'delisted')
    .map((r) => ({
      ticker: r.ticker, name: r.name, sector: r.sector_name, industry: r.industry_name, industry_code: r.industry_code,
      sub_industry: r.sub_industry_name, board: r.board, status: r.status,
    }))
    .sort((a, b) => a.ticker.localeCompare(b.ticker));
}

// The outside series that move each kind of business, chosen from the company's IDX-IC industry code
// (first letter = sector, then industry). The most specific match wins. Edit to taste: any /macro/series id works.
const DRIVER_RULES = [
  ['G11', ['id.policy_rate', 'id.gov_bond_yield.10y', 'fx.jisdor']], // banks
  ['G', ['id.gov_bond_yield.10y', 'id.policy_rate', 'fx.jisdor']], // other financials
  ['A12', ['commodity.coal_newcastle', 'commodity.coal_ici1', 'fx.jisdor']], // coal
  ['A1', ['commodity.brent_crude', 'fx.jisdor']], // oil and gas
  ['B14', ['commodity.nickel', 'commodity.gold', 'fx.jisdor']], // metals and mining
  ['B', ['id.manufacturing_pmi', 'fx.jisdor']], // other materials
  ['D23', ['commodity.palm_oil', 'fx.jisdor']], // plantations
  ['D', ['id.cpi.yoy', 'fx.jisdor']], // food, drink, staples
  ['E', ['id.consumer_confidence', 'id.cpi.yoy', 'fx.jisdor']], // cars, retail, leisure, media
  ['H', ['id.policy_rate', 'id.gov_bond_yield.10y']], // property
  ['I', ['us.gov_bond_yield.10y', 'id.gov_bond_yield.10y']], // technology
  ['C', ['id.manufacturing_pmi', 'fx.jisdor']], // industrials
];
export const DEFAULT_DRIVERS = ['id.gov_bond_yield.10y', 'fx.jisdor'];
export const driversFor = (industryCode = '') =>
  DRIVER_RULES.filter(([code]) => industryCode.startsWith(code)).sort((a, b) => b[0].length - a[0].length)[0]?.[1] || DEFAULT_DRIVERS;

export const MACRO_NAMES = {
  'id.policy_rate': 'BI policy rate',
  'id.gov_bond_yield.10y': 'Indonesia 10-year bond yield',
  'us.gov_bond_yield.10y': 'US 10-year Treasury yield',
  'fx.jisdor': 'USD/IDR (JISDOR)',
  'id.cpi.yoy': 'Inflation, year on year',
  'id.consumer_confidence': 'Consumer confidence index',
  'id.manufacturing_pmi': 'Manufacturing PMI',
  'commodity.coal_newcastle': 'Newcastle coal, US$/t',
  'commodity.coal_ici1': 'Indonesian Coal Index 1, US$/t',
  'commodity.brent_crude': 'Brent crude, US$/barrel',
  'commodity.nickel': 'Nickel, US$/t',
  'commodity.gold': 'Gold, US$/oz',
  'commodity.palm_oil': 'Crude palm oil, per tonne',
};

/** Every panel's raw rows for one ticker: about 13 calls. A panel whose call fails carries its error instead. */
export async function fetchDesk(env, ticker, industryCode) {
  const log = [];
  const prices = await all(env, log, '/prices/daily', { ticker, from: back(new Date(), 190), adjusted: true, limit: 250 });
  if (!prices.length) throw new ArtharaError('no_data', `no prices for ${ticker}`);
  prices.sort((a, b) => a.date.localeCompare(b.date));
  const D = new Date(prices.at(-1).date + 'T00:00:00Z');
  const drivers = driversFor(industryCode);

  const brokers = async () => {
    try {
      const rows = await all(env, log, '/broker-summary', { ticker, granularity: 'period', from: back(D, 30), to: day(D), limit: 250 });
      return { basis: 'period', rows: rows.map((r) => ({ broker: r.broker_code, net_value: r.net_value })) };
    } catch (e) {
      if (e.code !== 'plan_upgrade_required') throw e;
      // Below the Analyst plan: the daily rows, summed per broker over the same window.
      const rows = await all(env, log, '/broker-summary', { ticker, granularity: 'daily', from: back(D, 30), to: day(D), limit: 250 }, 8);
      const sum = new Map();
      for (const r of rows) sum.set(r.broker_code, (sum.get(r.broker_code) || 0) + (r.net_value || 0));
      return { basis: 'daily, summed', rows: [...sum].map(([broker, net_value]) => ({ broker, net_value })) };
    }
  };
  const accum = async () => {
    try {
      return await all(env, log, '/broker-flow/accumulation', { ticker, from: back(D, 30), to: day(D), limit: 250 });
    } catch (e) {
      if (e.code === 'plan_upgrade_required') return null;
      throw e;
    }
  };

  const names = ['brokers', 'foreign', 'accum', 'holders', 'composition', 'insiders', 'snapshot', 'statements', 'dividends', ...drivers.map((d) => 'macro:' + d)];
  const tasks = [
    brokers,
    () => all(env, log, '/foreign-flow', { ticker, from: back(D, 45), to: day(D), limit: 250 }),
    accum,
    () => call(env, log, '/ownership/holders', { ticker, min_stake_pct: 1 }).then((b) => b.data),
    () => all(env, log, '/ownership/composition', { ticker, limit: 250 }),
    () => all(env, log, '/ownership/insider-transactions', { ticker, limit: 100 }),
    () => call(env, log, '/fundamentals/snapshot', { ticker, fields: SNAPSHOT_FIELDS.join(',') }).then((b) => b.data),
    () => all(env, log, '/fundamentals/statements', { ticker, statement: 'income_statement', period_type: 'quarter', from: back(D, 800) }),
    () => all(env, log, '/dividends', { ticker, limit: 100 }),
    ...drivers.map((sid) => () => all(env, log, '/macro/series/' + sid, { from: back(D, 190), limit: 250 })),
  ];
  const results = await pool(tasks);
  const raw = { ticker, as_of: day(D), prices, drivers };
  const errors = {};
  names.forEach((n, i) => {
    if (results[i].ok) raw[n] = results[i].value;
    else errors[n] = results[i].error;
  });
  return { raw, errors, calls: log };
}
