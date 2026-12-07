import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFacts, viewPrompt } from '../src/facts.js';

// Seven weeks of weekday closes that rise 10 a day from 1,000, with the panels a desk needs.
function fixture() {
  const prices = [];
  const d = new Date('2026-09-01T00:00:00Z');
  for (let close = 1000; prices.length < 70; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    prices.push({ date: d.toISOString().slice(0, 10), close });
    close += 10;
  }
  const as_of = prices.at(-1).date;
  return {
    ticker: 'TEST', as_of, prices, drivers: ['id.policy_rate', 'fx.jisdor'],
    brokers: { basis: 'period', rows: [{ broker: 'AA', net_value: 5e9 }, { broker: 'BB', net_value: -2e9 }, { broker: 'CC', net_value: 1e9 }] },
    foreign: prices.slice(-25).map((p, i) => ({ date: p.date, foreign_net_value: i % 2 ? 1e9 : -5e8 })),
    accum: null,
    holders: [{ name: 'B HOLDER', stake_pct: 5 }, { name: 'A HOLDER', stake_pct: 60 }],
    composition: [10, 11, 12, 13, 14].map((v, i) => ({ date: `2026-0${i + 5}-30`, foreign_issued_pct: v })),
    insiders: [
      { side: 'buy', value: 3e9, transaction_date_from: as_of },
      { side: 'sell', value: 1e9, transaction_date_from: as_of },
      { side: 'buy', value: 9e9, transaction_date_from: '2020-01-01' },
    ],
    snapshot: [{ field: 'valuation.pe', value: 8.5 }, { field: 'profitability.roe_pct', value: 18, period: '2026Q3' }],
    statements: [
      { period_type: 'quarter', line_id: 'InterestIncome', value: 100, period: '2025FY', period_end: '2025-12-31' },
      { period_type: 'quarter', line_id: 'ProfitLossAttributableToParentEntity', value: 40, period: '2025FY', period_end: '2025-12-31' },
      { period_type: 'quarter', line_id: 'SalesAndRevenue', value: 120, period: '2026Q1', period_end: '2026-03-31' },
      { period_type: 'annual', line_id: 'SalesAndRevenue', value: 999, period: '2025FY', period_end: '2025-12-31' },
    ],
    dividends: [{ ex_date: '2026-04-01', dps: 100 }],
    'macro:id.policy_rate': [{ date: '2026-06-01', value: 5.75 }, { date: '2026-11-01', value: 6 }],
    'macro:fx.jisdor': [{ date: '2026-06-01', value: 16000 }, { date: '2026-12-01', value: 16800 }],
  };
}

test('trend facts come from the closes', () => {
  const { facts } = buildFacts(fixture());
  assert.equal(facts['trend.last_close'], 1690);
  assert.equal(facts['trend.from_6m_high_pct'], 0); // the last close is the high
  assert.equal(facts['trend.return_6m_pct'], 69); // 1,690 against 1,000
  assert.equal(facts['trend.return_1m_pct'], round(100 * (1690 / 1480 - 1)));
});

test('flow ranks brokers and sums the last 20 foreign sessions', () => {
  const { facts } = buildFacts(fixture());
  assert.deepEqual(facts['flow.top_buyers'].map((r) => r.broker), ['AA', 'CC']);
  assert.deepEqual(facts['flow.top_sellers'].map((r) => r.broker), ['BB']);
  assert.equal(facts['flow.foreign_buy_days_20d'], 10);
  assert.equal(facts['flow.foreign_net_20d'], 10 * 1e9 - 10 * 5e8);
  assert.equal(facts['flow.top5_accum_pct_last'], 'needs the Analyst plan');
});

test('ownership sorts holders, measures the 3-month change and keeps insider trades to 12 months', () => {
  const { facts } = buildFacts(fixture());
  assert.equal(facts['own.holders_1pct'][0].name, 'A HOLDER');
  assert.equal(facts['own.foreign_pct'], 14);
  assert.equal(facts['own.foreign_change_3m_pp'], 3);
  assert.equal(facts['own.insider_buys_12m'], 1);
  assert.equal(facts['own.insider_net_value_12m'], 2e9);
});

test('a bank files interest income as revenue; a full-year period is the fourth quarter', () => {
  const { facts } = buildFacts(fixture());
  assert.deepEqual(facts['fin.quarters'], [
    { period: '2025Q4', period_end: '2025-12-31', revenue: 100, net_income: 40 },
    { period: '2026Q1', period_end: '2026-03-31', revenue: 120 },
  ]);
  assert.equal(facts['fin.period'], '2026Q3');
});

test('rates change in percentage points, prices in percent', () => {
  const { facts } = buildFacts(fixture());
  assert.equal(facts['macro.id.policy_rate.change_6m_pp'], 0.25);
  assert.equal(facts['macro.fx.jisdor.change_6m_pct'], 5);
  assert.equal(facts['macro.fx.jisdor.change_6m_pp'], undefined);
});

test('a panel that failed leaves its facts out instead of breaking the desk', () => {
  const raw = fixture();
  delete raw.holders;
  delete raw.statements;
  delete raw['macro:fx.jisdor'];
  const desk = buildFacts(raw);
  assert.equal(desk.facts['own.holders_1pct'], undefined);
  assert.equal(desk.facts['fin.quarters'], undefined);
  assert.equal(desk.series.macro['fx.jisdor'], undefined);
  assert.ok(viewPrompt(desk).includes(`Data as of ${raw.as_of}`));
});

function round(v) {
  return Math.round(v * 100) / 100;
}

test('macro drivers follow the industry code, most specific rule first', async () => {
  const { driversFor, DEFAULT_DRIVERS } = await import('../src/arthara.js');
  assert.deepEqual(driversFor('G11'), ['id.policy_rate', 'id.gov_bond_yield.10y', 'fx.jisdor']); // a bank
  assert.equal(driversFor('G41')[0], 'id.gov_bond_yield.10y'); // an insurer falls to the financials rule
  assert.equal(driversFor('A12')[0], 'commodity.coal_newcastle');
  assert.equal(driversFor('A11')[0], 'commodity.brent_crude');
  assert.equal(driversFor('D23')[0], 'commodity.palm_oil');
  assert.equal(driversFor('D22')[0], 'id.cpi.yoy');
  assert.deepEqual(driversFor('J31'), DEFAULT_DRIVERS);
  assert.deepEqual(driversFor(undefined), DEFAULT_DRIVERS);
});
