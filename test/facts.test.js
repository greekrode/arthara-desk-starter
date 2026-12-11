import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFlow, buildMacro, buildOverview, driverFacts, buildPrice, buildValue, pickYardstick, quarters } from '../src/facts.js';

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

test('yardstick: a bank gets P/B, a coal miner EV/EBITDA, a food maker P/E, a loss maker EV/Sales', () => {
  assert.equal(pickYardstick({ template: 'bank', industryCode: 'G11', industry: 'Banks' }).key, 'pb');
  assert.equal(pickYardstick({ template: 'general', industryCode: 'A12', industry: 'Coal' }).key, 'ev_ebitda');
  assert.equal(pickYardstick({ template: 'general', industryCode: 'J31', industry: 'Telecommunication Service' }).key, 'ev_ebitda');
  assert.equal(pickYardstick({ template: 'general', industryCode: 'D22', industry: 'Processed Foods' }).key, 'pe');
  assert.equal(pickYardstick({ template: 'general', industryCode: 'I11', lostMoney: true }).key, 'ev_sales');
  assert.equal(pickYardstick({ template: 'general', industryCode: 'C31', industry: 'Multi-sector Holdings' }).key, 'pb');
  const prop = pickYardstick({ template: 'property', industryCode: 'H11', industry: 'Real Estate' });
  assert.equal(prop.key, 'pb');
  assert.match(prop.why, /net asset value/);
  // a bank that lost money is still a bank
  assert.equal(pickYardstick({ template: 'bank', industryCode: 'G11', lostMoney: true }).key, 'pb');
});

const val = (ticker, v) => ({ ticker, template: 'general', latest_period: '2026Q3', latest_period_end: '2026-09-30', values: { pe: { value: v.pe ?? null }, pb: { value: v.pb ?? null }, ev_ebitda: { value: v.ev ?? null, display: v.ev == null ? { reason: 'not_for_financials' } : undefined } } });

test('value: the company value, the median of its peers (not itself) and the gap', () => {
  const raw = { valuation: [val('AAA', { pe: 12, pb: 2, ev: 8 }), val('B', { pe: 10 }), val('C', { pe: 20 }), val('D', { pe: 14 }), val('E', { pe: null })] };
  const income = [];
  for (const [p, e, r, n] of [['2025Q4', '2025-12-31', 10, 1], ['2026Q1', '2026-03-31', 11, 2], ['2026Q2', '2026-06-30', 12, 3], ['2026Q3', '2026-09-30', 13, 4]]) {
    income.push({ period_type: 'quarter', period: p, period_end: e, line_id: 'SalesAndRevenue', value: r }, { period_type: 'quarter', period: p, period_end: e, line_id: 'ProfitLossAttributableToParentEntity', value: n });
  }
  const { facts, series } = buildValue({ ...raw, income }, { ticker: 'AAA', company: { industry_code: 'D22', industry: 'Processed Foods' } });
  assert.equal(facts['val.yardstick'], 'P/E');
  assert.equal(facts['val.value'], 12);
  assert.equal(facts['val.peer_count'], 3); // E has no P/E and AAA is not its own peer
  assert.equal(facts['val.peer_median'], 14);
  assert.equal(facts['val.gap_pct'], -14.29);
  assert.equal(facts['val.last_date'], '2026-09-30');
  assert.equal(facts['qtr.profit_ttm'], 10);
  assert.equal(facts['qtr.currency'], 'IDR');
  assert.equal(series.quarters.length, 4);
  assert.equal(series.peers[0].self, true);
});

test('value: a company that lost money over 12 months is valued on EV/Sales; a bank shows why EV is missing', () => {
  const income = ['2025Q4', '2026Q1', '2026Q2', '2026Q3'].map((p, i) => ({ period_type: 'quarter', period: p, period_end: `2026-0${i * 3 + 3}-28`, line_id: 'ProfitLossAttributableToParentEntity', value: -5 }));
  const loss = buildValue({ valuation: [{ ...val('LOSS', { pe: null }), values: { pe: { value: null }, ev_sales: { value: 3.5 } } }], income }, { ticker: 'LOSS', company: { industry_code: 'I11' } });
  assert.equal(loss.facts['val.yardstick'], 'EV/Sales');
  assert.equal(loss.facts['val.value'], 3.5);
  const bank = buildValue({ valuation: [{ ...val('BANK', { pe: 7, pb: 1.3 }), template: 'bank' }] }, { ticker: 'BANK', company: { industry_code: 'G11', industry: 'Banks' } });
  assert.equal(bank.facts['val.yardstick'], 'P/B');
  assert.equal(bank.facts['val.ev_ebitda'], null);
  assert.equal(bank.facts['val.ev_ebitda_reason'], 'not_for_financials');
});

test('quarters: banks use interest income, only the last 8 quarters with a profit are kept, oldest first', () => {
  const rows = [];
  for (let i = 1; i <= 10; i++) {
    const period = `${2024 + Math.floor((i - 1) / 4)}Q${((i - 1) % 4) + 1}`;
    const end = `${2024 + Math.floor((i - 1) / 4)}-${String(((i - 1) % 4) * 3 + 3).padStart(2, '0')}-28`;
    rows.push({ period_type: 'quarter', period, period_end: end, line_id: 'InterestIncome', value: i * 100 }, { period_type: 'quarter', period, period_end: end, line_id: 'ProfitLossAttributableToParentEntity', value: i });
  }
  const q = quarters(rows.reverse());
  assert.equal(q.length, 8);
  assert.equal(q[0].period, '2024Q3');
  assert.equal(q.at(-1).revenue, 1000);
});

/** Weekday bars with a given close for each of n sessions from 2026-01-05. */
function closes(values) {
  const out = [];
  const d = new Date('2026-01-05T00:00:00Z');
  for (const c of values) {
    while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
    out.push({ date: d.toISOString().slice(0, 10), close: c });
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

test('macro: a series that moves with the stock correlates +1, one that moves against it -1, and the 6-month change is read from the date', () => {
  // 40 weeks, 5 sessions each. The stock's weekly close is 100 * 1.02^k with a wobble; the driver copies it and its mirror.
  const weekly = Array.from({ length: 40 }, (_, k) => 100 * (1 + 0.05 * Math.sin(k)) ** 1);
  const bars = closes(weekly.flatMap((w) => [w, w, w, w, w]));
  const dates = bars.filter((_, i) => i % 5 === 4).map((b) => b.date);
  const same = dates.map((date, k) => ({ date, value: weekly[k] * 2 }));
  const mirror = dates.map((date, k) => ({ date, value: 1000 / weekly[k] }));
  const up = driverFacts('x.same', same, bars, 'index');
  const down = driverFacts('x.mirror', mirror, bars, 'index');
  assert.ok(up['macro.x.same.correlation_1y'] > 0.97, String(up['macro.x.same.correlation_1y']));
  assert.ok(down['macro.x.mirror.correlation_1y'] < -0.9, String(down['macro.x.mirror.correlation_1y']));
  assert.equal(up['macro.x.same.correlation_basis'], 'weekly changes');
  assert.equal(up['macro.x.same.last'], round2(same.at(-1).value));
  const ago = same.filter((r) => r.date <= new Date(new Date(same.at(-1).date).getTime() - 182 * 86400000).toISOString().slice(0, 10)).at(-1);
  assert.equal(up['macro.x.same.change_6m'], round2(100 * (same.at(-1).value / ago.value - 1)));
});
const round2 = (x) => Math.round(x * 100) / 100;

test('macro: a monthly rate changes in points and is correlated on monthly changes; no overlap gives no correlation', () => {
  const bars = closes(Array.from({ length: 300 }, (_, i) => 1000 + i));
  const months = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08'];
  const rate = months.map((m, i) => ({ date: `${m}-01`, value: 5 + i * 0.25 }));
  const f = driverFacts('id.policy_rate', rate, bars, 'pct');
  assert.equal(f['macro.id.policy_rate.change_6m_unit'], 'points');
  assert.equal(f['macro.id.policy_rate.change_6m'], 1.75);
  assert.equal(f['macro.id.policy_rate.correlation_basis'], 'monthly changes');
  assert.deepEqual(driverFacts('none', [], bars, 'pct'), {});
});

test('macro: the chart scales the stock into the driver range, and a driver that failed is left out', () => {
  const bars = closes([10, 20, 30]);
  const rows = bars.map((b, i) => ({ date: b.date, value: 100 + i * 10 }));
  const { facts, series } = buildMacro({ prices: bars, 'commodity.x': { data: rows, meta: { series: { unit: 'currency' } } } },
    { drivers: ['commodity.x', 'fx.gone'], macro: { basis: 'theme', label: 'Coal', why: 'Because.' } });
  assert.equal(series.drivers.length, 1);
  assert.deepEqual(series.drivers[0].stock, [100, 110, 120]);
  assert.equal(facts['macro.why'], 'Because.');
  assert.equal(facts['macro.driver_ids'], 'commodity.x,fx.gone');
});

test('quarters: a company that reports in dollars keeps USD, and the facts do not call it rupiah', () => {
  const income = ['2025Q4', '2026Q1', '2026Q2', '2026Q3'].map((p, i) => ({ period_type: 'quarter', period: p, period_end: `2026-${String(i * 3 + 3).padStart(2, '0')}-28`, line_id: 'ProfitLossAttributableToParentEntity', value: 100 + i, currency: 'USD' }));
  const { facts } = buildValue({ valuation: [val('TPI', { pe: 76 })], income }, { ticker: 'TPI', company: { industry_code: 'B11' } });
  assert.equal(facts['qtr.currency'], 'USD');
  assert.equal(facts['qtr.profit'], 103);
  assert.ok(!Object.keys(facts).some((k) => k.endsWith('_idr') && k.startsWith('qtr.')));
});
