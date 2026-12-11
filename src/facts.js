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

// ---------------------------------------------------------------- the tabs

// One builder per tab, under the same name as its fetcher in SECTIONS (src/arthara.js).
// It gets what that fetcher returned, { raw, errors }'s raw, and the request context ({ ticker, company, peers, drivers, ... }).
export const BUILDERS = {
  overview: buildOverview,
  price: buildPrice,
};
