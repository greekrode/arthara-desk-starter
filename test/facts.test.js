import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFlow, buildOverview, buildPrice } from '../src/facts.js';

/** Weekday bars rising 10 a day from 1,000. */
function bars(n, start = '2025-09-01') {
  const out = [];
  const d = new Date(start + 'T00:00:00Z');
  for (let c = 1000; out.length < n; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    out.push({ date: d.toISOString().slice(0, 10), close: c });
    c += 10;
  }
  return out;
}

test('overview: last close, its date and the move on the last day', () => {
  const b = bars(300);
  const { facts } = buildOverview({ prices: b });
  assert.equal(facts['px.last_close'], b.at(-1).close);
  assert.equal(facts['px.last_date'], b.at(-1).date);
  const prev = b.at(-2).close;
  assert.equal(facts['px.change_1d_pct'], Math.round(100 * (b.at(-1).close / prev - 1) * 100) / 100);
});

test('overview: rows arrive in any order and the chart keeps one year of closes', () => {
  const b = bars(300);
  const { facts, series } = buildOverview({ prices: [...b].reverse() });
  assert.equal(facts['px.last_date'], b.at(-1).date);
  assert.equal(series.prices.length, 244);
  assert.deepEqual(series.prices.at(-1), { date: b.at(-1).date, close: b.at(-1).close });
  assert.ok(series.prices[0].date < series.prices[1].date);
});

test('overview: rows without a close are left out, and no prices gives no facts', () => {
  const b = bars(5);
  b[4].close = null;
  assert.equal(buildOverview({ prices: b }).facts['px.last_date'], b[3].date);
  const empty = buildOverview({});
  assert.deepEqual(empty.facts, {});
  assert.deepEqual(empty.series.prices, []);
});

test('overview: a single day has a close but no daily change', () => {
  const { facts } = buildOverview({ prices: bars(1) });
  assert.equal(facts['px.last_close'], 1000);
  assert.equal(facts['px.change_1d_pct'], null);
});

test('price: returns, averages and range from a series rising 10 a day', () => {
  const b = bars(300); // closes 1000, 1010, ... 3990
  const { facts, series } = buildPrice({ prices: b });
  const c = b.map((x) => x.close);
  const last = c.at(-1);
  const pctOf = (a, base) => Math.round(100 * (a / base - 1) * 100) / 100;
  assert.equal(facts['px.last_date'], b.at(-1).date);
  assert.equal(facts['px.return_1m_pct'], pctOf(last, last - 21 * 10));
  assert.equal(facts['px.return_6m_pct'], pctOf(last, last - 122 * 10));
  assert.equal(facts['px.return_1y_pct'], pctOf(last, last - 244 * 10));
  assert.equal(facts['px.sma20'], last - 95); // mean of the last 20 closes
  assert.equal(facts['px.vs_sma20_pct'], pctOf(last, last - 95));
  assert.equal(facts['px.below_high_52w_pct'], 0);
  assert.equal(facts['px.above_low_52w_pct'], pctOf(last, last - 243 * 10));
  assert.equal(facts['px.rsi14'], 100); // only gains
  assert.equal(series.prices.length, 244);
  assert.equal(series.prices.at(-1).sma20, last - 95);
});

test('price: a short history leaves the long figures empty instead of guessing', () => {
  const { facts } = buildPrice({ prices: bars(50) });
  assert.equal(facts['px.return_1y_pct'], null);
  assert.equal(facts['px.vs_sma200_pct'], null);
  assert.notEqual(facts['px.return_1m_pct'], null);
  assert.deepEqual(buildPrice({}).facts, {});
});

test('flow: foreign net over the last 20 sessions, with the days foreigners bought', () => {
  // 25 sessions: the first 5 are huge sells that must stay out of the 20-day window; then +100, -50 alternating.
  const foreign = Array.from({ length: 25 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, foreign_net_value: i < 5 ? -1e12 : i % 2 ? -50 : 100 }));
  const { facts, series } = buildFlow({ foreign: [...foreign].reverse() });
  const w = foreign.slice(5);
  assert.equal(facts['flow.foreign_net_20d_idr'], w.reduce((a, r) => a + r.foreign_net_value, 0));
  assert.equal(facts['flow.foreign_buy_days_20d'], w.filter((r) => r.foreign_net_value > 0).length);
  assert.equal(facts['flow.last_date'], '2026-11-25');
  assert.equal(series.foreign.length, 25);
});

test('flow: the 5 biggest net buyers and sellers, shareholders of 1% or more, and the foreign share change', () => {
  const brokers = [['A', 500], ['B', -900], ['C', 300], ['D', 100], ['E', -10], ['F', 700], ['G', -400], ['H', 50], ['I', 20], ['J', -1], ['K', 10]]
    .map(([c, n]) => ({ broker_code: c, broker_name: c + ' Sekuritas', net_value: n, period_end: '2026-12-11' }));
  const holders = [
    { name: 'SMALL', stake_pct: 0.4, residency: 'local', date: '2026-11-30' },
    { name: 'BIG', stake_pct: 53.08, residency: 'local', date: '2026-11-30' },
    { name: 'FUND', stake_pct: 1.1, residency: 'foreign', date: '2026-11-30' },
    { name: 'OLD', stake_pct: 9, residency: 'local', date: '2026-10-31' },
  ];
  const composition = [
    { date: '2026-11-30', foreign_issued_pct: 25.26 }, { date: '2026-08-31', foreign_issued_pct: 26.24 },
    { date: '2026-10-31', foreign_issued_pct: 25.48 }, { date: '2026-09-30', foreign_issued_pct: 26.4 },
  ];
  const { facts, series } = buildFlow({ brokers, holders, composition });
  assert.deepEqual(series.buyers.map((b) => b.code), ['F', 'A', 'C', 'D', 'H']);
  assert.deepEqual(series.sellers.map((b) => b.code), ['B', 'G', 'E', 'J']);
  assert.deepEqual(series.holders.map((h) => [h.name, h.residency]), [['BIG', 'local'], ['FUND', 'foreign']]);
  assert.equal(facts['own.last_date'], '2026-11-30');
  assert.equal(facts['fshare.before_date'], '2026-08-31');
  assert.equal(facts['fshare.change_pp'], -0.98);
});

test('flow: empty answers give no facts', () => {
  assert.deepEqual(buildFlow({}).facts, {});
});
