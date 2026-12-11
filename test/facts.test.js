import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildOverview } from '../src/facts.js';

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
