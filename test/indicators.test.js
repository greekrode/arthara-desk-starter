import assert from 'node:assert/strict';
import { test } from 'node:test';
import { atr, bollinger, correlation, macd, maxDrawdown, resample, rsi, sma } from '../src/indicators.js';
import { MACRO_NAMES, THEME_DRIVERS, driversFor } from '../src/themes.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('moving averages and Bollinger bands', () => {
  assert.deepEqual(sma([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  const bb = bollinger([2, 2, 2, 2], 2);
  assert.deepEqual([bb.mid[3], bb.upper[3], bb.lower[3]], [2, 2, 2]); // no spread, no band
});

test('RSI is 100 when a price only rises and near 50 when it alternates evenly', () => {
  assert.equal(rsi(Array.from({ length: 30 }, (_, i) => i + 1)).at(-1), 100);
  const zigzag = Array.from({ length: 200 }, (_, i) => (i % 2 ? 11 : 10));
  close(rsi(zigzag).at(-1), 50, 3);
});

test('MACD of a straight line settles to a constant gap with a zero histogram', () => {
  const m = macd(Array.from({ length: 200 }, (_, i) => 100 + i));
  close(m.hist.at(-1), 0, 1e-6);
  assert.ok(m.line.at(-1) > 0);
  assert.equal(m.line[24], null); // 26 bars before the slow average exists
});

test('ATR uses the true range across gaps', () => {
  const a = atr([{ high: 10, low: 8, close: 9 }, { high: 15, low: 14, close: 14 }, { high: 15, low: 14, close: 14 }], 2);
  close(a[1], (2 + 6) / 2); // the second bar's true range reaches back to the first close
  close(a[2], (4 + 1) / 2);
});

test('drawdown, correlation and weekly resampling', () => {
  close(maxDrawdown([100, 120, 90, 130]), -25);
  close(correlation([1, 2, 3, 4], [2, 4, 6, 8]), 1);
  close(correlation([1, 2, 3, 4], [8, 6, 4, 2]), -1);
  const weeks = resample([{ date: '2026-12-07', value: 1 }, { date: '2026-12-11', value: 2 }, { date: '2026-12-14', value: 3 }], 'W');
  assert.deepEqual([...weeks.values()], [2, 3]); // Monday to Friday is one week, the next Monday starts another
  assert.equal([...weeks.keys()][0], '2026-W50');
});

test('drivers follow the theme first, then the most specific industry rule', () => {
  assert.equal(driversFor({ theme: 'coal', themeName: 'Coal' }).drivers[0], 'commodity.coal_newcastle');
  assert.equal(driversFor({ theme: 'coal' }).basis, 'theme');
  const insurer = driversFor({ theme: 'not-a-theme', industryCode: 'G41', industry: 'Insurance' });
  assert.equal(insurer.basis, 'industry');
  assert.equal(insurer.drivers[0], 'id.gov_bond_yield.10y');
  assert.equal(driversFor({ industryCode: 'G11' }).drivers[0], 'id.policy_rate');
  assert.equal(driversFor({}).basis, 'default');
});

test('every theme driver has a name to show', () => {
  for (const [slug, [drivers, why]] of Object.entries(THEME_DRIVERS)) {
    assert.ok(why.length > 10, slug);
    for (const id of drivers) assert.ok(MACRO_NAMES[id], `${slug}: ${id} has no name`);
  }
});
