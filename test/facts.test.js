import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HORIZON, buildFinancials, buildFlow, buildMacro, buildOverview, buildSignals, buildTechnicals, buildValuation, viewPrompt, SYSTEM, valueScore, methodRead } from '../src/facts.js';
import { chooseMethod, miningShare, needsSegments } from '../src/valuation.js';
import { atr, bollinger, correlation, macd, maxDrawdown, resample, rsi, sma } from '../src/indicators.js';
import { MACRO_NAMES, THEME_DRIVERS, driversFor } from '../src/themes.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

/** Weekday bars rising 10 a day from 1,000, with a high and low 5 either side. */
function bars(n = 300, start = '2025-09-01') {
  const out = [];
  const d = new Date(start + 'T00:00:00Z');
  for (let c = 1000; out.length < n; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    out.push({ date: d.toISOString().slice(0, 10), open: c, high: c + 5, low: c - 5, close: c, volume: 1000, value: c * 1000 });
    c += 10;
  }
  return out;
}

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

test('overview: returns, the 52-week range and valuation, with a bank\'s missing EV explained', () => {
  const b = bars(300);
  const { facts, series } = buildOverview({
    prices: b,
    valuation: { template: 'bank', latest_period: '2026Q3', values: { pe: { value: 7.3 }, market_cap: { value: 5e14 },
      enterprise_value: { value: null, display: { kind: 'not_applicable', reason: 'not_for_financials' } } } },
    snapshot: [{ field: 'profitability.roe_pct', value: 19, period: '2026Q3' }],
    profile: { listing_date: '2003-11-10', memberships: [{ index_code: 'IDX30' }], business_description_id: 'Bank' },
  });
  const c = b.at(-1).close;
  assert.equal(facts['px.last_close'], c);
  close(facts['px.return_1w_pct'], Math.round(10000 * (c / b.at(-6).close - 1)) / 100);
  assert.equal(facts['px.high_52w'], c);
  assert.equal(facts['px.range_52w_position_pct'], 100);
  assert.equal(facts['val.enterprise_value'], null);
  assert.equal(facts['val.not_applicable'].enterprise_value, 'not_for_financials');
  assert.equal(facts['fin.profitability.roe_pct'], 19);
  assert.equal(series.prices.length, 300);
  assert.equal(series.prices[198].sma200, null);
  assert.ok(series.prices[199].sma200 > 0);
});

test('technicals: a steady rise reads above every average with a full RSI', () => {
  const { facts, series } = buildTechnicals({ prices: bars(300), beta: [{ window: '1y', beta_adjusted: 0.7, r2: 0.2 }], strength: [], wyckoff: null });
  assert.equal(facts['tech.rsi14'], 100);
  assert.equal(facts['tech.sma50_vs_sma200'], 'above');
  assert.ok(facts['tech.vs_sma200_pct'] > 0);
  assert.equal(facts['tech.beta_1y'], 0.7);
  assert.equal(facts['tech.wyckoff_phase'], 'needs the Analyst plan');
  assert.equal(series.bars.length, 244); // one year is drawn
});

test('flow: ranks brokers, sums foreign flow and keeps insider trades to 12 months', () => {
  const foreign = bars(65).map((b, i) => ({ date: b.date, foreign_net_value: i % 2 ? 1e9 : -5e8 }));
  const { facts, series } = buildFlow({
    brokers: { basis: 'period', rows: [{ broker: 'AA', net_value: 5e9 }, { broker: 'BB', net_value: -2e9 }, { broker: 'CC', net_value: 1e9 }] },
    foreign, accum: null, holders: [{ name: 'B', stake_pct: 5 }, { name: 'A', stake_pct: 60 }],
    composition: [10, 11, 12, 13, 14].map((x, i) => ({ date: `2026-0${i + 5}-30`, foreign_issued_pct: x })),
    insiders: [{ side: 'buy', value: 3e9, transaction_date_from: '2026-11-01' }, { side: 'sell', value: 1e9, transaction_date_from: '2026-10-01' },
      { side: 'buy', value: 9e9, transaction_date_from: '2020-01-01' }],
  }, '2026-12-07');
  assert.deepEqual(facts['flow.top_buyers'].map((r) => r.broker), ['AA', 'CC']);
  assert.deepEqual(facts['flow.top_sellers'].map((r) => r.broker), ['BB']);
  assert.equal(facts['flow.foreign_buy_days_20d'], 10);
  assert.equal(series.foreign.at(-1).cumulative, facts['flow.foreign_net_60d']);
  assert.equal(facts['own.holders_1pct'][0].name, 'A');
  assert.equal(facts['own.foreign_change_3m_pp'], 3);
  assert.equal(facts['own.insider_net_value_12m'], 2e9);
});

test('financials: a bank files interest income as revenue; a full year is the fourth quarter', () => {
  const { series } = buildFinancials({
    statements: [
      { period_type: 'quarter', line_id: 'InterestIncome', value: 100, period: '2025FY', period_end: '2025-12-31' },
      { period_type: 'quarter', line_id: 'ProfitLossAttributableToParentEntity', value: 40, period: '2025FY', period_end: '2025-12-31' },
      { period_type: 'annual', line_id: 'SalesAndRevenue', value: 999, period: '2025FY', period_end: '2025-12-31' },
    ],
    history: [{ field: 'profitability.roe_pct', period: '2026Q1', period_end: '2026-03-31', value: 18.123 }],
  });
  assert.deepEqual(series.quarters, [{ period: '2025Q4', period_end: '2025-12-31', revenue: 100, net_income: 40 }]);
  assert.deepEqual(series.history['profitability.roe_pct'], [{ period: '2026Q1', value: 18.12 }]);
});

test('valuation: peer medians leave the company out, and its rank among peers', () => {
  const peer = (ticker, ev_ebitda, pe) => ({ ticker, template: 'general', values: { ev_ebitda: { value: ev_ebitda }, pe: { value: pe } } });
  const { facts } = buildValuation({
    valuation: { template: 'general', values: { ev_ebitda: { value: 4 }, enterprise_value: { value: 90 }, market_cap: { value: 100 } } },
    peers: [peer('ME', 4, 6), peer('A', 2, 5), peer('B', 6, -3), peer('C', 8, 9)],
    peer_snapshot: [{ ticker: 'A', field: 'profitability.roe_pct', value: 10 }],
  }, 'ME');
  assert.equal(facts['val.peer_count'], 3);
  assert.equal(facts['val.peer_median'].ev_ebitda, 6);
  assert.equal(facts['val.peer_median'].pe, 7); // a negative P/E is left out of the median
  assert.equal(facts['val.peer_rank_pct'].ev_ebitda, 33); // cheaper than two of three peers
  assert.equal(facts['val.ev_ebitda_vs_peers_pct'], -33.33);
  assert.equal(facts['val.ev_minus_market_cap'], -10); // net cash
});

test('macro: a rate changes in points, a price in percent, and co-movement is measured', () => {
  const b = bars(500, '2024-12-02');
  const rate = b.filter((_, i) => i % 21 === 0).map((x, i) => ({ date: x.date, value: 6 + i * 0.05, unit: 'pct' }));
  const coal = b.map((x) => ({ date: x.date, value: x.close / 10, unit: 'currency_per_tonne' }));
  const { facts, series } = buildMacro({ prices: b, 'macro:id.policy_rate': rate, 'macro:commodity.coal_newcastle': coal },
    { drivers: ['id.policy_rate', 'commodity.coal_newcastle'], why: 'w', basis: 'theme', label: 'Coal' });
  assert.ok(facts['macro.id.policy_rate.change_1y'] > 0.5 && facts['macro.id.policy_rate.change_1y'] < 0.7); // points, not percent
  assert.match(facts['macro.id.policy_rate.corr_basis'], /monthly/);
  assert.match(facts['macro.commodity.coal_newcastle.corr_basis'], /weekly/);
  assert.equal(facts['macro.commodity.coal_newcastle.corr_with_stock'], 1); // the same shape as the stock
  assert.equal(series.drivers.length, 2);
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

test('the view prompt carries the company and the date', () => {
  const p = viewPrompt('PTBA', { name: 'Bukit Asam Tbk.', sub_industry: 'Coal Production' }, { 'px.last_close': 3100 }, '2026-12-07');
  assert.match(p, /PTBA, Bukit Asam Tbk\. \(Coal Production\)/);
  assert.match(p, /Data as of 2026-12-07/);
});

test('sector strength: relative lines rebased to 100, the sector\'s and the stock\'s place in the rotation', async () => {
  const { buildSector } = await import('../src/facts.js');
  const b = bars(300);
  // The stock doubles while its sector rises half as fast and the IHSG stays flat.
  const prices = b.map((x, i) => ({ date: x.date, close: 100 * (1 + i / 299) }));
  const sectorIdx = b.map((x, i) => ({ date: x.date, close: 1000 * (1 + i / 598) }));
  const ihsg = b.map((x) => ({ date: x.date, close: 7000 }));
  const row = (code, ratio, momentum, rr3m, quadrant, ticker = null) => ({ sector_code: code, ticker, name: ticker || code, relative_strength_ratio: ratio,
    relative_strength_momentum: momentum, quadrant, quadrant_started_on: '2026-11-01', relative_return_1m_pct: 1, relative_return_3m_pct: rr3m,
    date: '2026-12-04', breadth_members: 10, breadth_strength_above_100: 4 });
  const { facts, series } = buildSector({
    prices, sector_index: sectorIdx, ihsg,
    rotation: { now: [row('A', 101, 100.5, 5, 'leading'), row('B', 99, 99, -2, 'lagging'), row('C', 100.2, 99, 8, 'weakening')],
      tails: [[row('A', 100, 99, 0, 'improving')], [row('A', 100.5, 100, 0, 'leading')]] },
    stocks: [row('A', 103, 101, 12, 'leading', 'AAA'), row('A', 101, 100, 4, 'leading', 'ME'), row('A', 98, 99, -3, 'lagging', 'ZZZ')],
    strength: [{ benchmark_code: 'IHSG', benchmark_type: 'market', window: '1M', stock_return_pct: 5, benchmark_return_pct: 1, excess_pp: 4 }],
  }, { company: { ticker: 'ME', sector_code: 'A', sector: 'Energy' } });
  assert.equal(series.lines[0].stock_vs_sector, 100);
  assert.ok(series.lines.at(-1).stock_vs_sector > 100 && series.lines.at(-1).sector_vs_ihsg > 100);
  assert.ok(facts['sec.stock_vs_sector_3m_pp'] > 0 && facts['sec.sector_vs_ihsg_3m_pp'] > 0);
  assert.equal(facts['sec.sector_quadrant'], 'leading');
  assert.equal(facts['sec.sector_rank_3m'], '2 of 3'); // C's 3-month return is higher
  assert.equal(facts['sec.stock_rank_in_sector'], '2 of 3');
  assert.deepEqual(series.rotation[0].tail.map((t) => t.ratio), [100, 100.5]); // oldest first
  assert.equal(facts['sec.excess_vs_ihsg_1m_pp'], 4);
  const plain = buildSector({ prices, sector_index: sectorIdx, ihsg, rotation: null, stocks: null, strength: [] }, { company: { ticker: 'ME', sector_code: 'A', sector: 'Energy' } });
  assert.equal(plain.facts['sec.rotation'], 'needs the Analyst plan');
});

test('signals: beta and alpha against the IHSG come from daily returns', () => {
  const b = bars(400);
  // The IHSG alternates +1% and -1% a day; the stock moves 1.5 times as much plus 0.1% a day of its own.
  let m = 7000, s = 1000;
  const ihsg = [], prices = [];
  b.forEach((x, i) => {
    const rm = i === 0 ? 0 : i % 2 ? 0.01 : -0.01;
    m *= 1 + rm;
    s *= 1 + (i === 0 ? 0 : 1.5 * rm + 0.001);
    ihsg.push({ date: x.date, close: m });
    prices.push({ ...x, close: s });
  });
  const { facts } = buildSignals({ prices, ihsg }, { ticker: 'ME' });
  close(facts['sig.beta_1y'], 1.5, 0.01);
  close(facts['sig.alpha_1y_pct'], 24.4, 0.2); // 0.1% a day over 244 trading days
  close(facts['sig.correlation_1y'], 1, 0.01);
});

test('signals: each scorecard rule scores +1, 0 or -1, and a missing input is left out of the score', () => {
  const b = bars(300);
  const ihsg = b.map((x) => ({ date: x.date, close: 7000 })); // flat: a rising stock is ahead of the market
  const foreign = b.slice(-20).map((x) => ({ date: x.date, foreign_net_value: 1e9 }));
  const accum = b.slice(-10).map((x, i) => ({ date: x.date, top5_net_value: i < 7 ? 1 : -1 }));
  const peers = [{ ticker: 'ME', values: { pe: { value: 8 } } }, { ticker: 'P1', values: { pe: { value: 12 } } }, { ticker: 'P2', values: { pe: { value: 12 } } },
    { ticker: 'P3', values: { pe: { value: -5 } } }]; // a loss-maker's P/E is not a peer's price
  const { facts, series } = buildSignals({ prices: b, ihsg, foreign, accum, peers }, { ticker: 'ME' });
  const score = Object.fromEntries(series.scorecard.map((x) => [x.key, x.score]));
  assert.equal(score['sig.vs_sma200_pct'], 1);
  assert.equal(score['sig.sma50_vs_sma200'], 1);
  assert.equal(score['sig.rsi14'], 0); // only rises: RSI 100, stretched
  assert.equal(score['sig.excess_3m_vs_ihsg_pp'], 1);
  assert.equal(score['sig.foreign_net_20d'], 1);
  assert.equal(score['sig.top5_accum_days_10'], 1);
  close(facts['sig.valuation_vs_peers_pct'], -33.33, 0.01);
  assert.equal(score['sig.valuation_vs_peers_pct'], 1);
  assert.equal(facts['sig.valuation_multiple'], 'P/E'); // no company given: the default method
  assert.equal(facts['sig.score_of'], 8);
  const plain = buildSignals({ prices: b, ihsg, accum: null, peers: [{ ticker: 'ME', values: { pe: { value: -3 } } }] }, { ticker: 'ME' });
  assert.equal(plain.facts['sig.top5_accum_days_10'], 'needs the Analyst plan');
  assert.equal(plain.facts['sig.valuation_vs_peers_pct'], null);
  assert.equal(plain.facts['sig.score_of'], 5); // no foreign rows, no accumulation, no P/E
});

test('signals: the setup history counts each entry into today\'s setup once, and never looks past the data', () => {
  const b = bars(900);
  // A slow wave on a rising line: the stock moves in and out of the same setups many times.
  const prices = b.map((x, i) => ({ ...x, close: 1000 + 150 * Math.sin((2 * Math.PI * i) / 70) + 0.8 * i }));
  const ihsg = b.map((x) => ({ date: x.date, close: 7000 })); // flat, so the lead over the IHSG is the stock's own return
  const { facts, series } = buildSignals({ prices, ihsg }, { ticker: 'ME' });
  assert.ok(facts['sig.setup_cases'] >= 5, `${facts['sig.setup_cases']} cases`);
  assert.equal(series.cases.length, facts['sig.setup_cases']);
  const index = new Map(b.map((x, i) => [x.date, i]));
  const at = series.cases.map((c) => index.get(c.date));
  for (let k = 1; k < at.length; k++) assert.ok(at[k] - at[k - 1] > 1, 'two entries on consecutive days'); // entries, not days in the setup
  assert.ok(at.every((i) => i + HORIZON <= b.length - 1)); // each case has its full 20 days of outcome
  for (const c of series.cases) close(c.excess_pp, c.return_pct, 0.02);
  assert.ok(facts['sig.setup_since'] <= facts['sig.date']);
  assert.ok(Number.isFinite(facts['sig.any_day_beat_ihsg_pct']));
});

// ---------------------------------------------------------------- one valuation method per company

const co = (industry_code, sub_industry_code, extra = {}) => ({ industry_code, sub_industry_code, industry_name: 'x', sector_code: industry_code[0], ...extra });
const row = (template, values = {}, ticker = 'ME') => ({ ticker, template, values: Object.fromEntries(Object.entries(values).map(([k, x]) => [k, { value: x }])) });
const methodOf = (company, valuation, segments) => chooseMethod({ company, valuation, segments }).key;

test('method: banks, insurers and finance companies use P/B with ROE, by template or by industry', () => {
  assert.equal(methodOf(co('G11', 'G111'), row('bank', { pe: 7, pb: 1.3 })), 'pb_roe');
  assert.equal(methodOf(co('G41', 'G412'), row('insurance', { pe: 9, pb: 1.1 })), 'pb_roe');
  assert.equal(methodOf(co('G21', 'G211'), row('general', { pe: 9, pb: 1.1, ev_ebitda: 5 })), 'pb_roe'); // a finance company filed on the general template
  assert.equal(methodOf(co('X99', 'X999'), row('securities', { pe: 9, pb: 1.1 })), 'pb_roe');
  assert.equal(chooseMethod({ company: co('G11', 'G111'), valuation: row('bank', { pb: 1.3 }) }).multiple, 'pb');
});

test('method: property uses NAV with P/B as the stand-in, even when the template says general (PWON)', () => {
  for (const template of ['property', 'general']) {
    const m = chooseMethod({ company: co('H11', 'H111'), valuation: row(template, { pe: 7, pb: 0.6, ev_ebitda: 3 }) });
    assert.equal(m.key, 'nav_discount');
    assert.equal(m.multiple, 'pb');
    assert.equal(m.standin, true);
    assert.match(m.note, /no NAV/); // it says P/B is a stand-in
  }
});

test('method: a holding company is valued on the parts, with P/B as the stand-in (ASII)', () => {
  const m = chooseMethod({ company: co('C31', 'C311'), valuation: row('general', { pe: 7.5, pb: 0.94, ev_ebitda: 6.5 }) });
  assert.equal(m.key, 'holding');
  assert.equal(m.multiple, 'pb');
  assert.match(m.note, /sum of the parts/);
});

test('method: coal, metals, oil and gas, cement, telecoms, towers, utilities, plantations and infrastructure use EV/EBITDA', () => {
  const v = row('general', { pe: 6, pb: 1.2, ev_ebitda: 4 });
  for (const [ind, sub] of [['A12', 'A121'], ['A11', 'A111'], ['B14', 'B143'], ['B12', 'B121'], ['J31', 'J312'], ['J32', 'J321'], ['J41', 'J411'], ['D23', 'D232']]) {
    assert.equal(methodOf(co(ind, sub), v), 'ev_ebitda', `${ind} ${sub}`);
  }
  assert.equal(methodOf(co('Z1', 'Z11'), row('infrastructure', { pe: 6, ev_ebitda: 4 })), 'ev_ebitda'); // the template alone is enough
  assert.equal(methodOf(co('D23', 'D231'), v), 'pe'); // poultry shares the plantations' industry code but is a consumer business
});

test('method: consumer, retail, healthcare and industrial companies use P/E (ICBP)', () => {
  const v = row('general', { pe: 10, pb: 1.5, ev_ebitda: 6.3 });
  for (const [ind, sub] of [['D22', 'D222'], ['E74', 'E741'], ['F21', 'F211'], ['C13', 'C131']]) assert.equal(methodOf(co(ind, sub), v), 'pe', ind);
});

test('method: an industrial whose segments are mostly mining uses EV/EBITDA, whatever its IDX label says (UNTR)', () => {
  const seg = (name, value, extra = {}) => ({ period_type: 'annual', measure: 'revenue', axis: 'product', parent_segment_id: null, period_end: '2025-12-31', name, segment_id: name, value, ...extra });
  const untr = [seg('Mining contracting', 65), seg('Thermal and metallurgical coal mining', 29), seg('Gold and Mineral Mining', 14), seg('Construction machinery', 51), seg('Other', 3), seg('Elimination', -31),
    seg('Mining contracting', 40, { period_end: '2024-12-31' })];
  assert.equal(miningShare(untr).share, 67); // 108 of 162: eliminations and the older year are left out
  const v = row('general', { pe: 12, pb: 1, ev_ebitda: 4.2 });
  assert.equal(methodOf(co('C14', 'C141'), v, untr), 'ev_ebitda');
  assert.match(chooseMethod({ company: co('C14', 'C141'), valuation: v, segments: untr }).basis, /67% of its segment revenue/);
  assert.equal(methodOf(co('C14', 'C141'), v), 'pe'); // no segments read: the label decides
  assert.equal(methodOf(co('C14', 'C141'), v, [seg('Machinery', 90), seg('Parts', 10)]), 'pe');
  assert.equal(needsSegments(co('C14', 'C141')), true);
  assert.equal(needsSegments(co('G11', 'G111')), false); // the label settles a bank: no extra call
});

test('method: a loss falls back to EV/Sales, a profit-making tech company stays on P/E (GOTO)', () => {
  const tech = co('I11', 'I111');
  assert.equal(methodOf(tech, row('general', { pe: 39.5, ev_sales: 0.36, ev_ebitda: 4.9 })), 'pe');
  assert.equal(chooseMethod({ company: tech, valuation: row('general', { pe: 39.5 }) }).note.includes('very high'), true);
  const loss = chooseMethod({ company: tech, valuation: { template: 'general', values: { pe: { value: null }, ev_sales: { value: 2.1 } } } });
  assert.equal(loss.key, 'ev_sales');
  assert.match(loss.why, /P\/E cannot be read/);
  assert.equal(methodOf(co('D22', 'D222'), row('general', { pe: -4, ev_sales: 1.2 })), 'ev_sales'); // any P/E company that lost money
  assert.equal(methodOf(co('A12', 'A121'), row('general', { ev_ebitda: -2, ev_sales: 1.2 })), 'ev_sales'); // negative EBITDA
  assert.equal(methodOf(co('G11', 'G111'), row('bank', { pe: -3, pb: 0.8 })), 'pb_roe'); // a bank never falls back to EV
});

test('valuation facts: the method, its multiple against peers, and no enterprise value for a lender', () => {
  const peer = (ticker, pe, pb, ev_ebitda) => row('bank', { pe, pb, ev_ebitda }, ticker);
  // An insurer-like row for which the API did return an enterprise value: the desk still shows none.
  const self = row('insurance', { pe: 10, pb: 1, ev_ebitda: 5, enterprise_value: 90, market_cap: 100 });
  const { facts, series } = buildValuation({ valuation: self, peers: [self, peer('A', 8, 1.6, 4), peer('B', 12, 1.8, 6), peer('C', 10, 0.5, 6), peer('D', -2, 0.9, 6)] }, 'ME', { company: co('G41', 'G412') });
  assert.equal(facts['val.method'], 'pb_roe');
  assert.equal(facts['val.method_multiple'], 'pb');
  assert.equal(facts['val.method_value'], 1);
  assert.equal(facts['val.method_peer_median'], 1.25); // 0.5, 0.9, 1.6, 1.8
  assert.equal(facts['val.method_vs_peers_pct'], -20);
  assert.equal(facts['val.method_peer_count'], 4);
  assert.equal(facts['val.roe_implied_pct'], 10); // P/B 1 over P/E 10
  assert.equal(facts['val.roe_implied_peer_median_pct'], 15); // 20, 15 and 5 (D lost money, so it has no ROE here)
  assert.equal(facts['val.enterprise_value'], null);
  assert.equal(facts['val.ev_ebitda'], null);
  assert.equal(facts['val.not_applicable'].enterprise_value, 'not_for_financials');
  assert.equal(facts['val.ev_minus_market_cap'], undefined);
  assert.ok(series.peers.every((p) => p.ev_ebitda === null && p.enterprise_value === null));
});

test('valuation facts: a coal miner is read on EV/EBITDA against its peers, not on P/E', () => {
  const peer = (ticker, pe, ev_ebitda) => row('general', { pe, ev_ebitda }, ticker);
  const self = row('general', { pe: 5, ev_ebitda: 4, ev_sales: 0.7, enterprise_value: 90, market_cap: 100 });
  const { facts } = buildValuation({ valuation: self, peers: [self, peer('A', 9, 3), peer('B', 9, 5), peer('C', 9, -1)] }, 'ME', { company: co('A12', 'A121') });
  assert.equal(facts['val.method'], 'ev_ebitda');
  assert.equal(facts['val.method_peer_median'], 4); // the negative EBITDA is not a price
  assert.equal(facts['val.method_vs_peers_pct'], 0);
  assert.equal(facts['val.enterprise_value'], 90); // an ordinary company keeps its EV
});

test('scorecard valuation line: each method compares its own multiple, and the reading carries the rule', () => {
  const b = bars(300);
  const ihsg = b.map((x) => ({ date: x.date, close: 7000 }));
  const line = (company, peers, ticker = 'ME') => {
    const { facts, series } = buildSignals({ prices: b, ihsg, peers }, { ticker, company });
    return { facts, card: series.scorecard.find((x) => x.key === 'sig.valuation_vs_peers_pct') };
  };
  // A coal miner dear on P/E but cheap on EV/EBITDA: the EV/EBITDA decides.
  const coal = line(co('A12', 'A121'), [row('general', { pe: 12, ev_ebitda: 3 }), row('general', { pe: 6, ev_ebitda: 5 }, 'P1'), row('general', { pe: 6, ev_ebitda: 5 }, 'P2')]);
  assert.equal(coal.card.score, 1);
  assert.equal(coal.card.value, -40);
  assert.match(coal.card.name, /^EV\/EBITDA against/);
  assert.match(coal.card.reading, /Rule: \+1 at 10% or more below/);
  assert.match(coal.card.reading, /2 peers.*Fewer than 3 peers: weak evidence/); // a median of two is said to be thin
  // A property developer: P/B stands in for NAV, and the reading says so.
  const prop = line(co('H11', 'H111'), [row('property', { pe: 4, pb: 0.2 }), row('property', { pe: 4, pb: 0.5 }, 'P1'), row('property', { pe: 4, pb: 0.5 }, 'P2')]);
  assert.equal(prop.card.score, 1);
  assert.match(prop.card.reading, /P\/B stands in for it/);
  assert.equal(prop.facts['sig.valuation_method'], 'nav_discount');
  // No peer with the multiple: nothing to score, and the score is left out of the total.
  const none = line(co('A12', 'A121'), [row('general', { pe: 5, ev_ebitda: 3 })]);
  assert.equal(none.card.score, null);
});

test('scorecard valuation line for a bank: a discount to peers on P/B is held at 0 when its ROE is lower too', () => {
  const peers = [row('bank', { pe: 10, pb: 2 }, 'P1'), row('bank', { pe: 10, pb: 2 }, 'P2')]; // ROE 20%
  const cheapAndLow = methodRead(chooseMethod({ company: co('G11', 'G111'), valuation: row('bank', { pe: 10, pb: 1 }) }), row('bank', { pe: 10, pb: 1 }), peers);
  const m = chooseMethod({ company: co('G11', 'G111'), valuation: row('bank', { pe: 10, pb: 1 }) });
  assert.equal(cheapAndLow.vs, -50);
  assert.equal(cheapAndLow.roe, 10);
  assert.equal(cheapAndLow.roe_median, 20);
  const low = valueScore(m, cheapAndLow);
  assert.equal(low.score, 0); // cheaper because it earns half as much
  assert.match(low.reading, /may be deserved/);
  const cheapAndSame = valueScore(m, { ...cheapAndLow, roe: 19, vs: -50 });
  assert.equal(cheapAndSame.score, 1);
  const dearAndHigh = valueScore(m, { ...cheapAndLow, roe: 25, vs: 40 });
  assert.equal(dearAndHigh.score, 0); // dearer because it earns more
  assert.equal(valueScore(m, { ...cheapAndLow, roe: 20, vs: 40 }).score, -1);
  assert.equal(valueScore(m, { ...cheapAndLow, vs: 5 }).score, 0); // inside the 10% band
});

test('overview: the method facts are there even when the valuation call failed, and a bank shows no EV', () => {
  const failed = buildOverview({ prices: bars(10) }, { company: co('G11', 'G111') });
  assert.equal(failed.facts['val.method'], 'pb_roe');
  assert.equal(failed.facts['val.method_value'], null);
  const ok = buildOverview({ prices: bars(10), valuation: { template: 'bank', values: { pe: { value: 7 }, pb: { value: 1.3 }, enterprise_value: { value: 5 } } } }, { company: co('G11', 'G111') });
  assert.equal(ok.facts['val.method_value'], 1.3);
  assert.equal(ok.facts['val.enterprise_value'], null);
});

test('the view is told which multiple to use, and the system prompt no longer steers every company to EV/EBITDA', () => {
  const facts = { 'val.method': 'pb_roe', 'val.method_name': 'P/B', 'val.method_label': 'P/B, read with return on equity', 'val.method_why': 'Loans are the business.', 'val.method_note': null, 'val.method_value': 1.3 };
  const p = viewPrompt('BBRI', { name: 'Bank Rakyat Indonesia', sub_industry: 'Banks' }, facts, '2026-12-11');
  assert.match(p, /Valuation method for P\/B: P\/B, read with return on equity\. Why: Loans are the business\./);
  assert.match(p, /\[val\.method_value\] against the peer median \[val\.method_peer_median\]/);
  assert.match(p, /\[val\.roe_implied_pct\]/);
  assert.ok(!viewPrompt('X', { name: 'X' }, { 'px.last_close': 1 }, '2026-12-11').includes('Valuation method for'));
  assert.ok(!SYSTEM.includes('[val.ev_ebitda]'));
  assert.match(SYSTEM, /never use enterprise value or EV\/EBITDA for a bank/);
});
