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

// ---------------------------------------------------------------- the tabs

// One builder per tab, under the same name as its fetcher in SECTIONS (src/arthara.js).
// It gets what that fetcher returned, { raw, errors }'s raw, and the request context ({ ticker, company, peers, drivers, ... }).
export const BUILDERS = {
  overview: buildOverview,
};
