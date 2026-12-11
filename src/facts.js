import { rsi, sma } from './indicators.js';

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

// ---------------------------------------------------------------- the tabs

// One builder per tab, under the same name as its fetcher in SECTIONS (src/arthara.js).
// It gets what that fetcher returned, { raw, errors }'s raw, and the request context ({ ticker, company, peers, drivers, ... }).
export const BUILDERS = {
  overview: buildOverview,
  price: buildPrice,
  flow: buildFlow,
};
