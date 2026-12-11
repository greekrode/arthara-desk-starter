import { correlation, resample, rsi, sma } from './indicators.js';
import { MACRO_NAMES } from './themes.js';

// Turns raw Arthara rows into named facts, one builder per tab. Pure: no calls, no clock.
// Every number the page shows and every number the model may cite is computed here, never by the model.
//
// Fact keys are `prefix.name` (px.last_close). One prefix is one date: the newest row its facts come from is kept in
// `prefix.last_date` (px.last_date). When a builder mixes rows from different dates, give each date its own prefix.
// A builder returns { facts, series }: facts are named values, series are the rows a chart draws.

export const round = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
/** Percent change from b to a, rounded; null when either is missing. */
export const change = (a, b) => (a === null || a === undefined || !b ? null : round(100 * (a / b - 1)));
export const sum = (xs) => xs.reduce((a, b) => a + (b || 0), 0);
export const median = (xs) => {
  const s = xs.filter((x) => x !== null && x !== undefined && Number.isFinite(x)).sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null;
};
export const last = (xs) => xs[xs.length - 1];
export const tail = (xs, n) => xs.slice(Math.max(0, xs.length - n));
export const YEAR = 244; // IDX sessions in a year, roughly

export const byDate = (rows, key = 'date') => [...rows].sort((a, b) => (a[key] || '').localeCompare(b[key] || ''));

// ---------------------------------------------------------------- Overview

/** Daily bars with a close, oldest first. */
export const priceBars = (prices) => byDate(prices || []).filter((b) => b.close);

export function buildOverview(raw) {
  const bars = priceBars(raw.prices);
  const facts = {};
  if (bars.length) {
    const closes = bars.map((b) => b.close);
    facts['px.last_close'] = last(closes);
    facts['px.last_date'] = last(bars).date;
    facts['px.change_1d_pct'] = closes.length > 1 ? change(last(closes), closes[closes.length - 2]) : null;
  }
  return { facts, series: { prices: tail(bars, YEAR).map((b) => ({ date: b.date, close: b.close })) } };
}

// ---------------------------------------------------------------- Price

const SESSIONS = { '1m': 21, '6m': 122, '1y': YEAR }; // IDX sessions in 1 month, 6 months and 1 year, roughly

/** Price: returns, position against the 20/60/200-day averages, the 52-week range and RSI 14, all as of the last close. */
export function buildPrice(raw) {
  const bars = priceBars(raw.prices);
  const facts = {};
  if (!bars.length) return { facts, series: { prices: [] } };
  const closes = bars.map((b) => b.close);
  const n = closes.length;
  const lastClose = last(closes);
  facts['px.last_close'] = lastClose;
  facts['px.last_date'] = last(bars).date;
  for (const [label, k] of Object.entries(SESSIONS)) facts[`px.return_${label}_pct`] = n > k ? change(lastClose, closes[n - 1 - k]) : null;
  const avgs = { 20: sma(closes, 20), 60: sma(closes, 60), 200: sma(closes, 200) };
  for (const [len, a] of Object.entries(avgs)) {
    facts[`px.sma${len}`] = round(last(a));
    facts[`px.vs_sma${len}_pct`] = change(lastClose, last(a));
  }
  const year = tail(bars, YEAR);
  const high = Math.max(...year.map((b) => b.high ?? b.close));
  const low = Math.min(...year.map((b) => b.low ?? b.close));
  facts['px.high_52w'] = high;
  facts['px.low_52w'] = low;
  facts['px.below_high_52w_pct'] = change(lastClose, high);
  facts['px.above_low_52w_pct'] = change(lastClose, low);
  facts['px.rsi14'] = round(last(rsi(closes, 14)), 1);
  const offset = Math.max(0, n - YEAR);
  const rows = year.map((b, i) => ({ date: b.date, close: b.close, sma20: round(avgs[20][offset + i]), sma60: round(avgs[60][offset + i]) }));
  return { facts, series: { prices: rows } };
}

// ---------------------------------------------------------------- Flow & owners

/** Flow & owners: foreign flow (flow.*), brokers over 30 days (brk.*), holders of 1% or more (own.*), foreign share (fshare.*). */
export function buildFlow(raw) {
  const facts = {}, series = {};
  const days = byDate(raw.foreign || []).filter((r) => Number.isFinite(r.foreign_net_value));
  series.foreign = tail(days, 30).map((r) => ({ date: r.date, net: r.foreign_net_value }));
  if (days.length) {
    const t = tail(days, 20);
    facts['flow.last_date'] = last(days).date;
    facts['flow.foreign_net_20d_idr'] = sum(t.map((r) => r.foreign_net_value));
    facts['flow.foreign_buy_days_20d'] = t.filter((r) => r.foreign_net_value > 0).length;
    facts['flow.sessions_20d'] = t.length;
  }
  const brokers = (raw.brokers || []).filter((b) => Number.isFinite(b.net_value));
  const pick = (sorted) => sorted.slice(0, 5).map((b) => ({ code: b.broker_code, name: b.broker_name, net: b.net_value }));
  series.buyers = pick([...brokers].filter((b) => b.net_value > 0).sort((a, b) => b.net_value - a.net_value));
  series.sellers = pick([...brokers].filter((b) => b.net_value < 0).sort((a, b) => a.net_value - b.net_value));
  if (brokers.length) {
    facts['brk.last_date'] = brokers.map((b) => b.period_end).filter(Boolean).sort().at(-1) ?? null;
    facts['brk.top_buyer'] = series.buyers[0]?.code ?? null;
    facts['brk.top_buyer_net_idr'] = series.buyers[0]?.net ?? null;
    facts['brk.top_seller'] = series.sellers[0]?.code ?? null;
    facts['brk.top_seller_net_idr'] = series.sellers[0]?.net ?? null;
  }
  const holders = byDate(raw.holders || []);
  const newest = holders.length ? last(holders).date : null;
  series.holders = holders.filter((h) => h.date === newest && h.stake_pct >= 1)
    .sort((a, b) => b.stake_pct - a.stake_pct)
    .map((h) => ({ name: h.name, stake_pct: h.stake_pct, residency: h.residency === 'foreign' ? 'foreign' : 'local' }));
  if (newest) {
    facts['own.last_date'] = newest;
    facts['own.holders_1pct_count'] = series.holders.length;
    facts['own.top_holder'] = series.holders[0]?.name ?? null;
    facts['own.top_holder_stake_pct'] = series.holders[0]?.stake_pct ?? null;
  }
  const comp = byDate(raw.composition || []).filter((r) => Number.isFinite(r.foreign_issued_pct));
  if (comp.length) {
    const now = last(comp);
    // Three months before the newest month, the closest earlier report.
    // Reports are monthly, so compare calendar months (30 Nov back 3 months is the 31 Aug report, not the 31 Jul one).
    const [y, m] = now.date.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1 - 3, 1)).toISOString().slice(0, 7);
    const before = comp.filter((r) => r.date.slice(0, 7) <= t).at(-1) ?? null;
    facts['fshare.last_date'] = now.date;
    facts['fshare.now_pct'] = now.foreign_issued_pct;
    facts['fshare.before_date'] = before?.date ?? null;
    facts['fshare.before_pct'] = before?.foreign_issued_pct ?? null;
    facts['fshare.change_pp'] = before ? round(now.foreign_issued_pct - before.foreign_issued_pct) : null;
  }
  return { facts, series };
}

// ---------------------------------------------------------------- Financials & value

export const YARDSTICKS = {
  pb: { label: 'P/B', field: 'pb' }, pe: { label: 'P/E', field: 'pe' },
  ev_ebitda: { label: 'EV/EBITDA', field: 'ev_ebitda' }, ev_sales: { label: 'EV/Sales', field: 'ev_sales' },
};

/**
 * The valuation yardstick for a company, picked from what it does (its statement template and its IDX-IC industry, which is
 * finer than the sector), never from the sector label alone. A company that lost money gets EV/Sales.
 * Returns { key, why }.
 */
export function pickYardstick({ template = 'general', industryCode = '', industry = '', subIndustry = '', lostMoney = false }) {
  const name = subIndustry && subIndustry !== industry ? `${industry} (${subIndustry})` : industry;
  if (['bank', 'insurance', 'financing', 'securities'].includes(template) || industryCode.startsWith('G')) {
    return { key: 'pb', why: `${name || template} earn from their balance sheet: price to book, read with return on equity. Enterprise value does not apply.` };
  }
  if (/holding/i.test(name) || industryCode.startsWith('C31')) {
    return { key: 'pb', why: `${name} is a holding company: its parts are valued one by one (sum of the parts); price to book stands in for that.` };
  }
  if (template === 'property' || industryCode.startsWith('H')) {
    return { key: 'pb', why: `${name} is a property developer: the yardstick is the discount to net asset value; net asset value is not in the data, so price to book stands in.` };
  }
  if (lostMoney) return { key: 'ev_sales', why: `${name || 'The company'} lost money over the last 12 months, so earnings multiples mean nothing: enterprise value to sales.` };
  if (/^(A|B|J)/.test(industryCode) || industryCode.startsWith('D23')) {
    return { key: 'ev_ebitda', why: `${name} is capital heavy and carries debt: enterprise value to operating cash earnings (EV/EBITDA).` };
  }
  return { key: 'pe', why: `${name || 'The company'} is an ordinary earner (consumer, retail, healthcare, industrial or services): price to earnings.` };
}

const QUARTER_LINES = ['SalesAndRevenue', 'InterestIncome', 'RevenueFromInsurancePremiums'];
const PROFIT_LINE = 'ProfitLossAttributableToParentEntity';
const valueOf = (row, key) => row?.values?.[key]?.value ?? null;
const reasonOf = (row, key) => row?.values?.[key]?.display?.reason ?? null;

/** Quarterly revenue and profit to parent, the last 8 quarters with data, oldest first. */
export function quarters(income) {
  const rows = (income || []).filter((r) => r.period_type === 'quarter' && r.value !== null && r.value !== undefined);
  const revenueLine = QUARTER_LINES.find((l) => rows.some((r) => r.line_id === l));
  const by = new Map();
  for (const r of rows) {
    if (r.line_id !== revenueLine && r.line_id !== PROFIT_LINE) continue;
    const q = by.get(r.period) || { period: r.period, period_end: r.period_end, currency: r.currency || 'IDR' };
    q[r.line_id === PROFIT_LINE ? 'profit' : 'revenue'] = r.value;
    by.set(r.period, q);
  }
  return tail([...by.values()].filter((q) => q.profit !== undefined).sort((a, b) => a.period_end.localeCompare(b.period_end)), 8);
}

/**
 * Financials & value: the yardstick and why (val.*), the other figures with their periods (fin.*), the quarters (qtr.*).
 * Peer multiples are read from the valuation rows; the company is the row for ctx.ticker.
 */
export function buildValue(raw, ctx = {}) {
  const facts = {}, series = {};
  const rows = raw.valuation || [];
  const own = rows.find((r) => r.ticker === ctx.ticker) || null;
  const qs = quarters(raw.income);
  const ttm = qs.length >= 4 ? sum(tail(qs, 4).map((q) => q.profit)) : null;
  const co = ctx.company || {};
  const pe = valueOf(own, 'pe');
  const lostMoney = (ttm !== null && ttm < 0) || (own && !(pe > 0) && reasonOf(own, 'pe') !== 'not_for_financials');
  const pick = pickYardstick({ template: own?.template, industryCode: co.industry_code || '', industry: co.industry || '', subIndustry: co.sub_industry || '', lostMoney });
  const y = YARDSTICKS[pick.key];
  facts['val.yardstick'] = y.label;
  facts['val.yardstick_why'] = pick.why;
  if (own) {
    facts['val.last_date'] = own.latest_period_end;
    facts['val.period'] = own.latest_period;
    facts['val.template'] = own.template;
    facts['val.value'] = round(valueOf(own, y.field));
    facts['val.pe'] = round(pe);
    facts['val.pb'] = round(valueOf(own, 'pb'));
    facts['val.ev_ebitda'] = round(valueOf(own, 'ev_ebitda'));
    facts['val.ev_ebitda_reason'] = reasonOf(own, 'ev_ebitda');
    const peers = rows.filter((r) => r.ticker !== ctx.ticker).map((r) => valueOf(r, y.field)).filter((x) => x !== null && x > 0);
    facts['val.peer_count'] = peers.length;
    facts['val.peer_median'] = round(median(peers));
    facts['val.gap_pct'] = facts['val.value'] !== null && facts['val.peer_median'] ? change(facts['val.value'], facts['val.peer_median']) : null;
  }
  const snap = Object.fromEntries((raw.snapshot || []).map((r) => [r.field, r]));
  for (const [key, field] of [['roe_pct', 'profitability.roe_pct'], ['net_margin_pct', 'profitability.net_margin_pct'], ['revenue_growth_pct', 'growth.revenue_yoy_pct'],
    ['profit_growth_pct', 'growth.net_income_yoy_pct'], ['dividend_yield_pct', 'dividend.yield_ttm_pct'], ['net_debt_to_equity', 'leverage.net_debt_to_equity']]) {
    facts[`fin.${key}`] = round(snap[field]?.value);
    facts[`fin.${key}_period`] = snap[field] ? `${snap[field].period} (${snap[field].period_type.replace('_', ' ')})` : null;
  }
  if (qs.length) {
    facts['qtr.last_date'] = last(qs).period_end;
    facts['qtr.last_period'] = last(qs).period;
    facts['qtr.revenue'] = last(qs).revenue ?? null;
    facts['qtr.profit'] = last(qs).profit;
    facts['qtr.profit_ttm'] = ttm;
    facts['qtr.currency'] = last(qs).currency;
  }
  series.quarters = qs;
  series.peers = rows.map((r) => ({
    ticker: r.ticker, yardstick: valueOf(r, y.field), reason: reasonOf(r, y.field), pe: valueOf(r, 'pe'), pb: valueOf(r, 'pb'),
    ev_ebitda: valueOf(r, 'ev_ebitda'), ev_ebitda_reason: reasonOf(r, 'ev_ebitda'), period: r.latest_period, self: r.ticker === ctx.ticker,
  }));
  return { facts, series };
}

// ---------------------------------------------------------------- Macro

const dayShift = (date, days) => new Date(new Date(date + 'T00:00:00Z').getTime() + days * 86400000).toISOString().slice(0, 10);

/** The last row on or before a date. */
const asOfDate = (rows, date) => { let hit = null; for (const r of rows) { if (r.date <= date) hit = r; else break; } return hit; };

/**
 * One driver against the stock: its latest value, its change over 6 months and the correlation over one year of its changes
 * with the stock's returns, weekly for daily and weekly series and monthly for monthly ones. A measure of the past only.
 */
export function driverFacts(id, series, bars, unit) {
  const rows = byDate((series || []).filter((r) => Number.isFinite(r.value)));
  const out = {};
  if (!rows.length) return out;
  const lastRow = last(rows);
  const p = `macro.${id}`;
  out[`${p}.last`] = round(lastRow.value);
  out[`${p}.last_date`] = lastRow.date;
  const ago = asOfDate(rows, dayShift(lastRow.date, -182));
  // Rates and growth rates change in points; levels and prices in percent.
  const inPoints = unit === 'pct' || rows.some((r) => r.value <= 0);
  out[`${p}.change_6m`] = ago ? (inPoints ? round(lastRow.value - ago.value) : change(lastRow.value, ago.value)) : null;
  out[`${p}.change_6m_unit`] = inPoints ? 'points' : 'percent';
  const monthly = rows.length > 1 && (new Date(rows[rows.length - 1].date) - new Date(rows[0].date)) / (rows.length - 1) / 86400000 > 20;
  const period = monthly ? 'M' : 'W';
  const since = dayShift(last(bars).date, -365);
  const a = resample(rows.filter((r) => r.date >= dayShift(since, monthly ? -31 : -7)), period);
  const b = resample(bars.filter((r) => r.date >= dayShift(since, monthly ? -31 : -7)).map((r) => ({ date: r.date, value: r.close })), period);
  const keys = [...a.keys()].filter((k) => b.has(k)).sort();
  const dx = [], dy = [];
  for (let i = 1; i < keys.length; i++) {
    const [x0, x1, y0, y1] = [a.get(keys[i - 1]), a.get(keys[i]), b.get(keys[i - 1]), b.get(keys[i])];
    dx.push(inPoints ? x1 - x0 : x1 / x0 - 1);
    dy.push(y1 / y0 - 1);
  }
  const r = correlation(dx, dy);
  out[`${p}.correlation_1y`] = r === null ? null : round(r);
  out[`${p}.correlation_obs`] = dx.length;
  out[`${p}.correlation_basis`] = monthly ? 'monthly changes' : 'weekly changes';
  return out;
}

/** Macro: the drivers picked for the company (ctx.macro, from src/themes.js), each with its facts and a chart with the stock scaled behind it. */
export function buildMacro(raw, ctx = {}) {
  const facts = {}, series = { drivers: [] };
  const bars = priceBars(raw.prices);
  const macro = ctx.macro || {};
  facts['macro.basis'] = macro.basis ?? null;
  facts['macro.label'] = macro.label ?? null;
  facts['macro.why'] = macro.why ?? null;
  facts['macro.driver_ids'] = (ctx.drivers || []).join(',');
  if (bars.length) facts['px.last_date'] = last(bars).date;
  for (const id of ctx.drivers || []) {
    const data = raw[id];
    if (!data) continue;
    const rows = byDate((data.data || []).filter((r) => Number.isFinite(r.value)));
    if (!rows.length) continue;
    Object.assign(facts, bars.length ? driverFacts(id, rows, bars, data.meta?.series?.unit ?? rows[0].unit) : {});
    const lo = Math.min(...rows.map((r) => r.value)), hi = Math.max(...rows.map((r) => r.value));
    const cLo = Math.min(...bars.map((b) => b.close)), cHi = Math.max(...bars.map((b) => b.close));
    let j = 0, close = null;
    const scaled = rows.map((r) => {
      while (j < bars.length && bars[j].date <= r.date) close = bars[j++].close;
      return close === null || cHi === cLo ? null : round(lo + ((close - cLo) / (cHi - cLo)) * (hi - lo), 4);
    });
    series.drivers.push({ id, name: MACRO_NAMES[id] || id, unit: data.meta?.series?.unit ?? rows[0].unit, dates: rows.map((r) => r.date), values: rows.map((r) => r.value), stock: scaled });
  }
  return { facts, series };
}

// ---------------------------------------------------------------- the tabs

// One builder per tab, under the same name as its fetcher in SECTIONS (src/arthara.js).
// It gets what that fetcher returned, { raw, errors }'s raw, and the request context ({ ticker, company, peers, drivers, ... }).
export const BUILDERS = {
  overview: buildOverview,
  price: buildPrice,
  flow: buildFlow,
  value: buildValue,
  macro: buildMacro,
};
