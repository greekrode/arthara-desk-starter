// Turns raw Arthara rows into named facts, one builder per tab. Pure: no calls, no clock.
// Every number the page shows and every number the model may cite is computed here, never by the model.
import { atr, bollinger, correlation, macd, maxDrawdown, resample, rsi, sma, volatility } from './indicators.js';
import { MACRO_NAMES } from './themes.js';
import { chooseMethod } from './valuation.js';

const round = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
const change = (a, b) => (a === null || a === undefined || !b ? null : round(100 * (a / b - 1)));
const sum = (xs) => xs.reduce((a, b) => a + (b || 0), 0);
const median = (xs) => {
  const s = xs.filter((x) => x !== null && x !== undefined && Number.isFinite(x)).sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null;
};
const last = (xs) => xs[xs.length - 1];
const tail = (xs, n) => xs.slice(Math.max(0, xs.length - n));
const YEAR = 244; // IDX sessions in a year, roughly

const byDate = (rows, key = 'date') => [...rows].sort((a, b) => (a[key] || '').localeCompare(b[key] || ''));

// ---------------------------------------------------------------- shared pieces

function priceFacts(prices) {
  const bars = byDate(prices).filter((b) => b.close);
  const closes = bars.map((b) => b.close);
  const f = {};
  if (!bars.length) return { f, bars, closes };
  const c = last(closes);
  const at = (n) => (closes.length > n ? closes[closes.length - 1 - n] : null);
  const year = tail(closes, YEAR);
  const ytdStart = bars.find((b) => b.date.slice(0, 4) === last(bars).date.slice(0, 4));
  Object.assign(f, {
    'px.last_close': c,
    'px.last_date': last(bars).date,
    'px.change_1d_pct': change(c, at(1)),
    'px.return_1w_pct': change(c, at(5)),
    'px.return_1m_pct': change(c, at(21)),
    'px.return_3m_pct': change(c, at(63)),
    'px.return_6m_pct': change(c, at(126)),
    'px.return_1y_pct': change(c, at(YEAR - 1)),
    'px.return_ytd_pct': change(c, ytdStart?.close),
    'px.high_52w': Math.max(...year),
    'px.low_52w': Math.min(...year),
    'px.value_traded_20d_avg': round(sum(tail(bars, 20).map((b) => b.value)) / Math.min(20, bars.length), 0),
  });
  f['px.from_52w_high_pct'] = change(c, f['px.high_52w']);
  f['px.range_52w_position_pct'] = f['px.high_52w'] === f['px.low_52w'] ? null
    : round((100 * (c - f['px.low_52w'])) / (f['px.high_52w'] - f['px.low_52w']), 1);
  return { f, bars, closes };
}

const VAL_KEYS = ['market_cap', 'enterprise_value', 'ev_ebitda', 'ev_ebit', 'ev_sales', 'pe', 'pb', 'ps', 'pcf', 'pfcf', 'peg',
  'earnings_yield_pct', 'fcf_yield_pct', 'graham_number', 'price_to_graham'];

// The company's valuation method and, for a bank, no enterprise value at all: it is never shown, never read.
const NO_EV = ['enterprise_value', 'ev_ebitda', 'ev_ebit', 'ev_sales'];

function methodFacts(m, v) {
  const x = v?.values?.[m.multiple]?.value;
  return {
    'val.method': m.key, 'val.method_label': m.label, 'val.method_short': m.short, 'val.method_multiple': m.multiple, 'val.method_name': m.name,
    'val.method_value': Number.isFinite(x) ? round(x, 4) : null, 'val.method_why': m.why, 'val.method_basis': m.basis, 'val.method_note': m.note,
  };
}

function valuationFacts(v, method) {
  const f = {};
  if (method) Object.assign(f, methodFacts(method, v));
  if (!v) return f;
  f['val.template'] = v.template;
  f['val.as_of'] = v.as_of ?? null;
  f['val.period'] = v.latest_period;
  const why = {};
  for (const k of VAL_KEYS) {
    const x = v.values?.[k];
    if (!x) continue;
    f['val.' + k] = x.value === null ? null : round(x.value, 4);
    if (x.value === null && x.display) why[k] = x.display.reason || x.display.kind;
  }
  if (method?.key === 'pb_roe') for (const k of NO_EV) { f['val.' + k] = null; why[k] = 'not_for_financials'; }
  if (Object.keys(why).length) f['val.not_applicable'] = why; // e.g. EV for a bank: not_for_financials
  if (f['val.enterprise_value'] != null && f['val.market_cap']) f['val.ev_minus_market_cap'] = f['val.enterprise_value'] - f['val.market_cap'];
  return f;
}

function snapshotFacts(rows) {
  const f = {};
  for (const r of rows || []) {
    f['fin.' + r.field] = r.value === null ? null : round(r.value, 4);
    if (r.period && !f['fin.period']) f['fin.period'] = r.period;
  }
  return f;
}

// ---------------------------------------------------------------- Overview

export function buildOverview(raw, ctx = {}) {
  const { f, bars, closes } = priceFacts(raw.prices || []);
  const method = chooseMethod({ company: ctx.company, valuation: raw.valuation, segments: raw.segments });
  Object.assign(f, valuationFacts(raw.valuation, method), snapshotFacts(raw.snapshot));
  const p = raw.profile;
  if (p) {
    f['co.listing_date'] = p.listing_date;
    f['co.indexes'] = (p.memberships || []).map((m) => m.index_code || m.name);
    f['co.description'] = p.business_description_id || p.business_description || null;
  }
  const s50 = sma(closes, 50), s200 = sma(closes, 200);
  return {
    facts: f,
    series: { prices: bars.map((b, i) => ({ date: b.date, close: b.close, volume: b.volume, sma50: round(s50[i]), sma200: round(s200[i]) })) },
  };
}

// ---------------------------------------------------------------- Technicals

export function buildTechnicals(raw) {
  const { f: pf, bars, closes } = priceFacts(raw.prices || []);
  const f = {};
  for (const k of ['px.last_close', 'px.last_date', 'px.high_52w', 'px.low_52w', 'px.from_52w_high_pct', 'px.range_52w_position_pct']) f[k] = pf[k];
  const series = {};
  if (closes.length > 30) {
    const s20 = sma(closes, 20), s50 = sma(closes, 50), s200 = sma(closes, 200);
    const r = rsi(closes), m = macd(closes), bb = bollinger(closes), a = atr(bars);
    const c = last(closes), i = closes.length - 1;
    const vol = bars.map((b) => b.volume || 0);
    Object.assign(f, {
      'tech.rsi14': round(r[i], 1),
      'tech.macd': round(m.line[i]),
      'tech.macd_signal': round(m.signal[i]),
      'tech.macd_hist': round(m.hist[i]),
      'tech.macd_vs_signal': m.hist[i] === null ? null : m.hist[i] >= 0 ? 'above' : 'below',
      'tech.sma20': round(s20[i]), 'tech.sma50': round(s50[i]), 'tech.sma200': round(s200[i]),
      'tech.vs_sma20_pct': change(c, s20[i]), 'tech.vs_sma50_pct': change(c, s50[i]), 'tech.vs_sma200_pct': change(c, s200[i]),
      'tech.sma50_vs_sma200': s200[i] === null ? null : s50[i] >= s200[i] ? 'above' : 'below',
      'tech.bollinger_position_pct': bb.upper[i] === bb.lower[i] || bb.upper[i] === null ? null : round((100 * (c - bb.lower[i])) / (bb.upper[i] - bb.lower[i]), 1),
      'tech.bollinger_width_pct': bb.mid[i] ? round((100 * (bb.upper[i] - bb.lower[i])) / bb.mid[i], 1) : null,
      'tech.atr14': round(a[i]),
      'tech.atr14_pct': a[i] ? round((100 * a[i]) / c) : null,
      'tech.volatility_60d_pct': round(volatility(closes, 60), 1),
      'tech.max_drawdown_1y_pct': round(maxDrawdown(tail(closes, YEAR)), 1),
      'tech.volume_5d_vs_60d': round(sum(tail(vol, 5)) / 5 / (sum(tail(vol, 60)) / Math.min(60, vol.length))),
    });
    const from = Math.max(0, closes.length - YEAR);
    const cut = (xs) => xs.slice(from).map((v) => round(v));
    series.bars = bars.slice(from).map((b) => ({ date: b.date, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume }));
    Object.assign(series, { sma20: cut(s20), sma50: cut(s50), sma200: cut(s200), bb_upper: cut(bb.upper), bb_lower: cut(bb.lower),
      rsi: cut(r), macd: cut(m.line), macd_signal: cut(m.signal), macd_hist: cut(m.hist) });
  }
  for (const b of raw.beta || []) {
    f[`tech.beta_${b.window}`] = round(b.beta_adjusted);
    f[`tech.beta_${b.window}_r2`] = round(b.r2);
  }
  if (raw.wyckoff === null) f['tech.wyckoff_phase'] = 'needs the Analyst plan';
  else if (raw.wyckoff) {
    f['tech.wyckoff_phase'] = raw.wyckoff.phase;
    f['tech.wyckoff_since'] = raw.wyckoff.phase_started_on;
    f['tech.wyckoff_sessions'] = raw.wyckoff.phase_sessions;
  }
  return { facts: f, series };
}

// ---------------------------------------------------------------- Sector strength

const SR_WINDOWS = { '1m': 21, '3m': 63, '6m': 126, '1y': YEAR - 1 };
const rankOf = (rows, key, pick) => {
  const sorted = rows.filter((r) => Number.isFinite(r[key])).sort((a, b) => b[key] - a[key]);
  const i = sorted.findIndex(pick);
  return i < 0 ? null : { rank: i + 1, of: sorted.length };
};
const rotationRow = (r) => ({ code: r.sector_code, ticker: r.ticker, name: r.name, ratio: r.relative_strength_ratio, momentum: r.relative_strength_momentum,
  quadrant: r.quadrant, since: r.quadrant_started_on, rr1m: r.relative_return_1m_pct, rr3m: r.relative_return_3m_pct });

export function buildSector(raw, { company }) {
  const f = { 'sec.code': company.sector_code, 'sec.name': company.sector };
  const series = {};
  // Relative strength lines: the stock against its sector index, the sector against the IHSG, the stock against the IHSG,
  // each rebased to 100 a year ago. Above 100 and rising means beating the benchmark.
  const stock = new Map(byDate(raw.prices || []).map((r) => [r.date, r.close]));
  const sector = new Map(byDate(raw.sector_index || []).map((r) => [r.date, r.close]));
  const ihsg = new Map(byDate(raw.ihsg || []).map((r) => [r.date, r.close]));
  const dates = tail([...sector.keys()].filter((d) => stock.has(d) && ihsg.has(d)), YEAR);
  if (dates.length > 2) {
    const d0 = dates[0];
    const rel = (a, b, d) => (a.get(d) / b.get(d)) / (a.get(d0) / b.get(d0)) * 100;
    series.lines = dates.map((d) => ({ date: d, stock_vs_sector: round(rel(stock, sector, d)), sector_vs_ihsg: round(rel(sector, ihsg, d)), stock_vs_ihsg: round(rel(stock, ihsg, d)) }));
    const ret = (m, d1, d2) => 100 * (m.get(d2) / m.get(d1) - 1);
    const lastD = last(dates);
    for (const [w, n] of Object.entries(SR_WINDOWS)) {
      if (dates.length <= n) continue;
      const from = dates[dates.length - 1 - n];
      f[`sec.stock_vs_sector_${w}_pp`] = round(ret(stock, from, lastD) - ret(sector, from, lastD));
      f[`sec.sector_vs_ihsg_${w}_pp`] = round(ret(sector, from, lastD) - ret(ihsg, from, lastD));
    }
    f['sec.rs_line_date'] = lastD;
  }
  if (raw.rotation === null) f['sec.rotation'] = 'needs the Analyst plan';
  else if (raw.rotation) {
    const now = raw.rotation.now.map(rotationRow);
    // Each sector's last four weekly positions, oldest first, for the tails on the map.
    series.rotation = now.map((r) => ({ ...r, tail: raw.rotation.tails.map((t) => t.find((x) => x.sector_code === r.code)).filter(Boolean)
      .map((x) => ({ date: x.date, ratio: x.relative_strength_ratio, momentum: x.relative_strength_momentum })) }));
    const mine = now.find((r) => r.code === company.sector_code);
    const raw0 = raw.rotation.now.find((r) => r.sector_code === company.sector_code);
    if (mine) {
      Object.assign(f, {
        'sec.rotation_date': raw0.date, 'sec.sector_quadrant': mine.quadrant, 'sec.sector_quadrant_since': mine.since,
        'sec.sector_strength_ratio': mine.ratio, 'sec.sector_strength_momentum': mine.momentum,
        'sec.sector_relative_return_1m_pct': mine.rr1m, 'sec.sector_relative_return_3m_pct': mine.rr3m,
        'sec.sector_members': raw0.breadth_members, 'sec.sector_members_strength_above_100': raw0.breadth_strength_above_100,
      });
      const r3 = rankOf(now, 'rr3m', (r) => r.code === company.sector_code);
      if (r3) f['sec.sector_rank_3m'] = `${r3.rank} of ${r3.of}`;
    }
  }
  if (raw.stocks === null) f['sec.stock_rotation'] = 'needs the Analyst plan';
  else if (raw.stocks) {
    series.stocks = raw.stocks.map(rotationRow);
    const me = series.stocks.find((r) => r.ticker === company.ticker);
    if (me) {
      Object.assign(f, { 'sec.stock_quadrant': me.quadrant, 'sec.stock_quadrant_since': me.since, 'sec.stock_strength_ratio': me.ratio,
        'sec.stock_strength_momentum': me.momentum, 'sec.stock_relative_return_3m_pct': me.rr3m });
      const r = rankOf(series.stocks, 'ratio', (x) => x.ticker === company.ticker);
      if (r) f['sec.stock_rank_in_sector'] = `${r.rank} of ${r.of}`;
    }
  }
  series.strength = (raw.strength || []).map((s) => ({ benchmark: s.benchmark_code, type: s.benchmark_type, window: s.window,
    stock: round(s.stock_return_pct), bench: round(s.benchmark_return_pct), excess: round(s.excess_pp) }));
  for (const s of series.strength) f[`sec.excess_vs_${s.type === 'market' ? 'ihsg' : 'sector'}_${s.window.toLowerCase()}_pp`] = s.excess;
  return { facts: f, series };
}

// ---------------------------------------------------------------- Flow and ownership

export function buildFlow(raw, asOf = new Date().toISOString().slice(0, 10)) {
  const f = {}, series = {};
  if (raw.brokers) {
    const ranked = [...raw.brokers.rows].sort((a, b) => b.net_value - a.net_value);
    f['flow.basis'] = raw.brokers.basis;
    f['flow.top_buyers'] = ranked.filter((r) => r.net_value > 0).slice(0, 5);
    f['flow.top_sellers'] = [...ranked].reverse().filter((r) => r.net_value < 0).slice(0, 5);
  }
  if (raw.foreign) {
    const rows = byDate(raw.foreign);
    const l20 = tail(rows, 20), l60 = tail(rows, 60);
    f['flow.foreign_net_20d'] = sum(l20.map((r) => r.foreign_net_value));
    f['flow.foreign_net_60d'] = sum(l60.map((r) => r.foreign_net_value));
    f['flow.foreign_buy_days_20d'] = l20.filter((r) => (r.foreign_net_value || 0) > 0).length;
    let run = 0;
    series.foreign = l60.map((r) => ({ date: r.date, value: r.foreign_net_value || 0, cumulative: (run += r.foreign_net_value || 0) }));
  }
  if (raw.accum === null) f['flow.top5_accum_pct_last'] = 'needs the Analyst plan';
  else if (raw.accum?.length) {
    const rows = byDate(raw.accum);
    f['flow.top5_accum_pct_last'] = round(last(rows).top5_pct);
    f['flow.top5_accum_days_10'] = tail(rows, 10).filter((r) => (r.top5_net_value || 0) > 0).length;
  }
  if (raw.holders) {
    f['own.holders_1pct'] = [...raw.holders].sort((a, b) => b.stake_pct - a.stake_pct).slice(0, 12)
      .map((h) => ({ name: h.name, stake_pct: h.stake_pct, residency: h.residency || null }));
    f['own.top_holder_pct'] = f['own.holders_1pct'][0]?.stake_pct ?? null;
  }
  if (raw.composition) {
    const rows = byDate(raw.composition.filter((r) => r.foreign_issued_pct !== null));
    if (rows.length) {
      f['own.foreign_pct'] = last(rows).foreign_issued_pct;
      f['own.foreign_pct_date'] = last(rows).date;
      if (rows.length > 3) f['own.foreign_change_3m_pp'] = round(last(rows).foreign_issued_pct - rows[rows.length - 4].foreign_issued_pct);
      if (rows.length > 12) f['own.foreign_change_12m_pp'] = round(last(rows).foreign_issued_pct - rows[rows.length - 13].foreign_issued_pct);
      series.foreignShare = tail(rows, 24).map((r) => ({ date: r.date, value: r.foreign_issued_pct }));
    }
  }
  if (raw.insiders) {
    const cutoff = new Date(new Date(asOf + 'T00:00:00Z').getTime() - 365 * 86400000).toISOString().slice(0, 10);
    const rows = raw.insiders.filter((r) => (r.transaction_date_from || r.filing_date || '') >= cutoff);
    f['own.insider_buys_12m'] = rows.filter((r) => r.side === 'buy').length;
    f['own.insider_sells_12m'] = rows.filter((r) => r.side === 'sell').length;
    f['own.insider_net_value_12m'] = sum(rows.filter((r) => r.side === 'buy' || r.side === 'sell').map((r) => (r.value || 0) * (r.side === 'buy' ? 1 : -1)));
    series.insiders = byDate(rows, 'transaction_date_from').reverse().slice(0, 8)
      .map((r) => ({ date: r.transaction_date_from || r.filing_date, name: r.holder || '', role: r.holder_role || '', side: r.side, value: r.value }));
  }
  return { facts: f, series };
}

// ---------------------------------------------------------------- Financials

const REVENUE_LINES = ['SalesAndRevenue', 'InterestIncome']; // a bank files interest income instead of sales
const NET_INCOME_LINE = 'ProfitLossAttributableToParentEntity';
const quarterName = (p) => p.replace('FY', 'Q4');

export function buildFinancials(raw) {
  const f = snapshotFacts(raw.snapshot);
  const series = {};
  if (raw.statements) {
    const q = new Map();
    for (const r of raw.statements) {
      if (r.period_type !== 'quarter' || r.value === null) continue;
      const isRev = REVENUE_LINES.includes(r.line_id);
      if (!isRev && r.line_id !== NET_INCOME_LINE) continue;
      const row = q.get(r.period_end) || { period: quarterName(r.period), period_end: r.period_end };
      row[isRev ? 'revenue' : 'net_income'] = r.value;
      q.set(r.period_end, row);
    }
    series.quarters = tail([...q.values()].sort((a, b) => a.period_end.localeCompare(b.period_end)), 12);
    f['fin.quarters'] = tail(series.quarters, 8);
  }
  if (raw.history) {
    const hist = {};
    for (const r of byDate(raw.history, 'period_end')) {
      if (r.value === null) continue;
      (hist[r.field] ||= []).push({ period: quarterName(r.period), value: round(r.value) });
    }
    series.history = Object.fromEntries(Object.entries(hist).map(([k, v]) => [k, tail(v, 12)]));
  }
  if (raw.dividends) {
    series.dividends = tail(byDate(raw.dividends.filter((r) => r.ex_date), 'ex_date'), 8).map((r) => ({ ex_date: r.ex_date, dps: r.dps }));
    f['fin.dividends'] = tail(series.dividends, 4);
  }
  if (raw.metrics?.fields) {
    series.metrics = raw.metrics.fields.filter((m) => m.value !== null && m.field.startsWith('m:'))
      .map((m) => ({ label: m.label, value: round(m.value), unit: m.unit, basis: m.basis }));
    f['fin.industry_profile'] = raw.metrics.profile;
    f['fin.industry_metrics'] = series.metrics.slice(0, 12);
  }
  return { facts: f, series };
}

// ---------------------------------------------------------------- Valuation and peers

const PEER_COLUMNS = ['market_cap', 'enterprise_value', 'ev_ebitda', 'ev_sales', 'pe', 'pb'];

const positive = (x) => (Number.isFinite(x) && x > 0 ? x : null);
/** Return on equity implied by a valuation row: P/B divided by P/E is earnings over book value. */
const impliedRoe = (r) => {
  const pb = positive(r?.values?.pb?.value), pe = positive(r?.values?.pe?.value);
  return pb && pe ? round((100 * pb) / pe, 1) : null;
};

/**
 * The company's main multiple against the median of its peers' same multiple. A loss or a negative book value is not a
 * price, so only positive multiples count, for the company and for the peers. A bank also gets its ROE (implied by P/B and P/E).
 * `self` and each peer are rows of /fundamentals/valuation; `peers` leaves the company out.
 */
export function methodRead(method, self, peers) {
  const own = positive(self?.values?.[method.multiple]?.value);
  const vals = peers.map((p) => positive(p?.values?.[method.multiple]?.value)).filter((x) => x !== null);
  const med = vals.length ? round(median(vals), 4) : null;
  const out = { own: own === null ? null : round(own, 4), median: med, peers: vals.length, vs: own && med ? change(own, med) : null, roe: null, roe_median: null };
  if (method.key === 'pb_roe') {
    out.roe = impliedRoe(self);
    out.roe_median = round(median(peers.map(impliedRoe)), 1);
  }
  return out;
}

export const CHEAP_PCT = -10, DEAR_PCT = 10, ROE_GAP_PTS = 2;

/** The scorecard's valuation line: +1 cheaper than peers, -1 dearer, 0 alike, null nothing to compare. The reading carries the rule. */
export function valueScore(method, r) {
  const note = method.note ? ` ${method.note}` : '';
  if (r.own === null) return { score: null, reading: `${method.name} is not positive or not available, so there is nothing to compare.${note}` };
  if (r.median === null) return { score: null, reading: `no peer has a positive ${method.name} to compare with.${note}` };
  const bank = method.key === 'pb_roe';
  let score = r.vs <= CHEAP_PCT ? 1 : r.vs >= DEAR_PCT ? -1 : 0;
  let says = score === 1 ? 'cheaper than its peers' : score === -1 ? 'dearer than its peers' : 'priced like its peers';
  if (bank && r.roe !== null && r.roe_median !== null) {
    const gap = r.roe - r.roe_median;
    if (score === 1 && gap < -ROE_GAP_PTS) { score = 0; says = 'cheaper than its peers, but it earns less on its equity, so the discount may be deserved'; }
    if (score === -1 && gap > ROE_GAP_PTS) { score = 0; says = 'dearer than its peers, but it earns more on its equity, so the premium may be deserved'; }
  }
  const roe = bank && r.roe !== null ? `; ROE implied by P/B and P/E ${r.roe}% against a peer median of ${r.roe_median}%` : '';
  return {
    score,
    reading: `${says}: ${method.name} ${r.own.toFixed(2)}× against a peer median of ${r.median.toFixed(2)}× (${r.peers === 1 ? '1 peer' : r.peers + ' peers'}, ${Math.abs(r.vs)}% ${r.vs < 0 ? 'below' : 'above'})${roe}. `
      + `Rule: +1 at 10% or more below the peer median, -1 at 10% or more above${bank ? ', held at 0 when its ROE is more than 2 points the other way' : ''}.${r.peers < 3 ? ' Fewer than 3 peers: weak evidence.' : ''}${note}`,
  };
}

export function buildValuation(raw, ticker, ctx = {}) {
  const method = chooseMethod({ company: ctx.company, valuation: raw.valuation, segments: raw.segments });
  const f = valuationFacts(raw.valuation, method);
  const snap = {};
  for (const r of raw.peer_snapshot || []) (snap[r.ticker] ||= {})[r.field] = r.value;
  const rows = (raw.peers || []).map((p) => {
    const row = { ticker: p.ticker, template: p.template };
    for (const k of PEER_COLUMNS) row[k] = method.key === 'pb_roe' && NO_EV.includes(k) ? null : p.values?.[k]?.value ?? null;
    const s = snap[p.ticker] || {};
    row.roe_pct = s['profitability.roe_pct'] ?? null;
    row.dividend_yield_pct = s['dividend.yield_ttm_pct'] ?? null;
    row.revenue_yoy_pct = s['growth.revenue_yoy_pct'] ?? null;
    row.net_margin_pct = s['profitability.net_margin_pct'] ?? null;
    return row;
  });
  const cols = [...PEER_COLUMNS, 'roe_pct', 'dividend_yield_pct', 'revenue_yoy_pct', 'net_margin_pct'];
  const others = rows.filter((r) => r.ticker !== ticker);
  const self = rows.find((r) => r.ticker === ticker);
  const medians = Object.fromEntries(cols.map((k) => [k, round(median(others.map((r) => (k === 'pe' && r[k] < 0 ? null : r[k]))), 4)]));
  f['val.peer_count'] = others.length;
  f['val.peer_median'] = medians;
  if (self) {
    // Where the company sits among its peers: 0 = lowest, 100 = highest.
    f['val.peer_rank_pct'] = Object.fromEntries(cols.filter((k) => self[k] !== null).map((k) => {
      const vals = others.map((r) => r[k]).filter((v) => v !== null);
      return [k, vals.length ? round((100 * vals.filter((v) => v < self[k]).length) / vals.length, 0) : null];
    }));
    for (const k of ['ev_ebitda', 'ev_sales', 'pe', 'pb']) {
      if (self[k] !== null && medians[k]) f[`val.${k}_vs_peers_pct`] = change(self[k], medians[k]);
    }
  }
  // The one multiple that matters for this company, against the same multiple of its peers.
  const read = methodRead(method, raw.valuation, (raw.peers || []).filter((p) => p.ticker !== ticker));
  f['val.method_peer_median'] = read.median;
  f['val.method_peer_count'] = read.peers;
  f['val.method_vs_peers_pct'] = read.vs;
  if (method.key === 'pb_roe') {
    f['val.roe_implied_pct'] = read.roe;
    f['val.roe_implied_peer_median_pct'] = read.roe_median;
  }
  return { facts: f, series: { peers: rows, medians } };
}

// ---------------------------------------------------------------- Macro, tied to the company's theme

const LEVEL_UNITS = new Set(['pct', 'bps']); // rates and yields change in points; prices and indexes in percent
const changeOf = (unit, a, b) => (a === null || b === null || b === undefined ? null : LEVEL_UNITS.has(unit) ? round(a - b) : change(a, b));

export function buildMacro(raw, context) {
  const { drivers, why, basis, label } = context;
  const f = { 'macro.basis': basis, 'macro.theme': label, 'macro.why': why };
  const stock = byDate(raw.prices || []).filter((b) => b.close).map((b) => ({ date: b.date, value: b.close }));
  const series = { drivers: [] };
  for (const sid of drivers) {
    const rows = byDate((raw[`macro:${sid}`] || []).filter((r) => r.value !== null));
    if (!rows.length) continue;
    const unit = rows[0].unit;
    const lv = last(rows);
    const d = new Date(lv.date + 'T00:00:00Z');
    const ago = (days) => {
      const cut = new Date(d.getTime() - days * 86400000).toISOString().slice(0, 10);
      return [...rows].reverse().find((r) => r.date <= cut)?.value ?? null;
    };
    // How closely the stock moved with it: changes per week for a daily or weekly series, per month otherwise.
    const gaps = rows.slice(1).map((r, i) => (new Date(r.date) - new Date(rows[i].date)) / 86400000).sort((x, y) => x - y);
    const daily = (gaps[Math.floor(gaps.length / 2)] ?? 31) <= 8;
    const period = daily ? 'W' : 'M';
    const sMap = resample(stock, period), mMap = resample(rows, period);
    const keys = [...mMap.keys()].filter((k) => sMap.has(k));
    const window = daily ? tail(keys, 53) : tail(keys, 25);
    const a = [], b = [];
    for (let i = 1; i < window.length; i++) {
      const [k0, k1] = [window[i - 1], window[i]];
      a.push(sMap.get(k1) / sMap.get(k0) - 1);
      b.push(LEVEL_UNITS.has(unit) ? mMap.get(k1) - mMap.get(k0) : mMap.get(k1) / mMap.get(k0) - 1);
    }
    const corr = round(correlation(a, b));
    const key = `macro.${sid}`;
    Object.assign(f, {
      [`${key}.last`]: lv.value, [`${key}.date`]: lv.date, [`${key}.unit`]: unit,
      [`${key}.change_6m`]: changeOf(unit, lv.value, ago(182)), [`${key}.change_1y`]: changeOf(unit, lv.value, ago(365)),
      [`${key}.corr_with_stock`]: corr, [`${key}.corr_basis`]: `${a.length} ${daily ? 'weekly' : 'monthly'} changes`,
    });
    const show = daily ? rows.filter((r) => r.date >= new Date(d.getTime() - 365 * 86400000).toISOString().slice(0, 10)) : rows;
    const stockShow = stock.filter((s) => s.date >= show[0].date);
    series.drivers.push({ id: sid, name: MACRO_NAMES[sid] || sid, unit, corr, corr_basis: f[`${key}.corr_basis`],
      rows: show.map((r) => ({ date: r.date, value: r.value })), stock: stockShow });
  }
  return { facts: f, series };
}

// ---------------------------------------------------------------- Company

export function buildCompany(raw) {
  const p = raw.profile || {};
  const f = {
    'co.listing_date': p.listing_date ?? null, 'co.board': p.board ?? null, 'co.registrar': p.registrar ?? null,
    'co.ipo_price': p.ipo_price ?? null, 'co.ipo_proceeds': p.ipo_proceeds ?? null, 'co.ipo_shares': p.ipo_shares ?? null,
    'co.beneficial_owners': p.beneficial_owners || [], 'co.indexes': (p.memberships || []).map((m) => m.index_code || m.name),
    'co.subsidiary_count': (p.subsidiaries || []).length,
  };
  const people = (p.executives || []).map((e) => ({ name: e.name, role: e.role, body: e.body, independent: e.independent }));
  return {
    facts: f,
    series: {
      description: p.business_description_id || p.business_description || '',
      directors: people.filter((e) => e.body === 'directors'),
      commissioners: people.filter((e) => e.body === 'commissioners'),
      subsidiaries: [...(p.subsidiaries || [])].sort((a, b) => (b.ownership_pct || 0) - (a.ownership_pct || 0)).slice(0, 15)
        .map((s) => ({ name: s.name, business: s.business, ownership_pct: s.ownership_pct })),
      insider_holdings: (p.insider_holdings || []).slice(0, 10),
      underwriters: p.ipo_underwriters || [],
      events: byDate(raw.events || []).map((e) => ({ type: e.type, date: e.ex_date || e.date, amount: e.amount, currency: e.currency, ratio: e.ratio, price: e.price })),
      actions: byDate(raw.actions || [], 'ex_date').reverse().map((a) => ({ type: a.type, ex_date: a.ex_date, status: a.status, ratio: a.ratio ?? null })),
    },
  };
}

// ---------------------------------------------------------------- Signals: a scorecard, alpha against the IHSG, and the setup's history

export const HORIZON = 20; // the setup history looks this many trading days ahead (about a month)
const rsiBand = (x) => (x === null ? null : x < 30 ? 'below 30' : x < 50 ? '30 to 50' : x <= 70 ? '50 to 70' : 'above 70');
const mean = (xs) => (xs.length ? sum(xs) / xs.length : null);

/** The close of a date-sorted series on a day, or on the last day before it (an index can miss a day the stock traded). */
function closeOn(dates, values, d) {
  let lo = 0, hi = dates.length - 1, at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (dates[mid] <= d) { at = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return at < 0 ? null : values[at];
}

/**
 * Eight signals scored by fixed rules (+1 supports owning the stock, 0 neutral, −1 argues against, null no data), the
 * stock's beta and alpha against the IHSG over a year, and every past time in the price history the stock entered
 * today's technical setup, with how it did against the IHSG in the next 20 trading days.
 */
export function buildSignals(raw, ctx = {}) {
  const bars = byDate(raw.prices || []).filter((b) => b.close);
  const closes = bars.map((b) => b.close);
  const f = {}, series = {};
  if (closes.length < 220) return { facts: { 'sig.note': 'needs at least 220 trading days of prices' }, series };
  const n = closes.length, i = n - 1, c = closes[i];
  const s50 = sma(closes, 50), s200 = sma(closes, 200), r = rsi(closes), m = macd(closes);
  const ix = byDate(raw.ihsg || []).filter((x) => x.close);
  const ixDates = ix.map((x) => x.date), ixCloses = ix.map((x) => x.close);
  const ihsgOn = (d) => (ix.length ? closeOn(ixDates, ixCloses, d) : null);
  f['sig.date'] = bars[i].date;

  // ---- the scorecard
  const card = [];
  const add = (key, area, name, value, score, reading) => {
    f[`sig.${key}`] = value;
    card.push({ key: `sig.${key}`, area, name, value, score, reading });
  };
  const vs200 = change(c, s200[i]);
  add('vs_sma200_pct', 'Trend', 'Price against its 200-day average', vs200, vs200 >= 0 ? 1 : -1,
    vs200 >= 0 ? 'above it: the long trend is up' : 'below it: the long trend is down');
  const cross = s50[i] >= s200[i] ? 'above' : 'below';
  add('sma50_vs_sma200', 'Trend', '50-day average against the 200-day', cross, cross === 'above' ? 1 : -1,
    cross === 'above' ? 'above: the medium trend agrees' : 'below: the medium trend disagrees');
  const rsiNow = round(r[i], 1);
  const band = rsiBand(rsiNow);
  add('rsi14', 'Momentum', 'RSI, 14 days', rsiNow, { 'below 30': 0, '30 to 50': -1, '50 to 70': 1, 'above 70': 0 }[band],
    { 'below 30': 'below 30: oversold, falls often pause here', '30 to 50': 'between 30 and 50: weak momentum',
      '50 to 70': 'between 50 and 70: rising without being stretched', 'above 70': 'above 70: stretched, rises often pause here' }[band]);
  const hist = round(m.hist[i]);
  add('macd_hist', 'Momentum', 'MACD against its signal line', hist, hist >= 0 ? 1 : -1,
    hist >= 0 ? 'above: momentum is turning up' : 'below: momentum is turning down');
  const from3m = bars[i - 63]?.date, ix0 = from3m && ihsgOn(from3m), ix1 = ihsgOn(bars[i].date);
  const excess3m = ix0 && ix1 ? round(change(c, closes[i - 63]) - change(ix1, ix0)) : null;
  add('excess_3m_vs_ihsg_pp', 'Strength', 'Return against the IHSG, 3 months', excess3m,
    excess3m === null ? null : excess3m >= 2 ? 1 : excess3m <= -2 ? -1 : 0,
    excess3m === null ? 'no IHSG prices' : excess3m >= 2 ? 'ahead of the market' : excess3m <= -2 ? 'behind the market' : 'in line with the market');
  if (raw.foreign) {
    const net = sum(tail(byDate(raw.foreign), 20).map((x) => x.foreign_net_value));
    add('foreign_net_20d', 'Flow', 'Foreign net buying, 20 trading days', net, net > 0 ? 1 : net < 0 ? -1 : 0,
      net > 0 ? 'foreigners bought more than they sold' : net < 0 ? 'foreigners sold more than they bought' : 'no foreign net flow');
  }
  if (raw.accum === null) add('top5_accum_days_10', 'Flow', 'Days the five biggest brokers bought, of the last 10', 'needs the Analyst plan', null, 'needs the Analyst plan');
  else if (raw.accum?.length) {
    const days = tail(byDate(raw.accum), 10).filter((x) => (x.top5_net_value || 0) > 0).length;
    add('top5_accum_days_10', 'Flow', 'Days the five biggest brokers bought, of the last 10', days, days >= 6 ? 1 : days <= 4 ? -1 : 0,
      days >= 6 ? 'the big brokers have mostly been buying' : days <= 4 ? 'the big brokers have mostly been selling' : 'the big brokers are split');
  }
  // The valuation line uses the company's own method (a bank on P/B with ROE, a coal miner on EV/EBITDA, ...), never one multiple for all.
  const self = (raw.peers || []).find((p) => p.ticker === ctx.ticker);
  const method = chooseMethod({ company: ctx.company, valuation: self, segments: raw.segments });
  const read = methodRead(method, self, (raw.peers || []).filter((p) => p.ticker !== ctx.ticker));
  const value = valueScore(method, read);
  add('valuation_vs_peers_pct', 'Value', `${method.short} against the median of its peers`, read.vs, value.score, value.reading);
  f['sig.valuation_method'] = method.key;
  f['sig.valuation_multiple'] = method.name;
  const scored = card.filter((x) => x.score !== null);
  f['sig.score'] = sum(scored.map((x) => x.score));
  f['sig.score_of'] = scored.length;
  f['sig.reading'] = f['sig.score'] >= 3 ? 'mostly supportive' : f['sig.score'] <= -3 ? 'mostly against' : 'mixed';
  series.scorecard = card;

  // ---- alpha and beta against the IHSG, from a year of daily returns
  const yearBars = tail(bars, YEAR);
  const rs = [], rm = [];
  for (let k = 1; k < yearBars.length; k++) {
    const a = ihsgOn(yearBars[k - 1].date), b = ihsgOn(yearBars[k].date);
    if (a && b) { rs.push(yearBars[k].close / yearBars[k - 1].close - 1); rm.push(b / a - 1); }
  }
  if (rs.length > 120) {
    const ms = mean(rs), mm = mean(rm);
    let cov = 0, vm = 0;
    rs.forEach((x, k) => { cov += (x - ms) * (rm[k] - mm); vm += (rm[k] - mm) ** 2; });
    const beta = vm ? cov / vm : null;
    const ix0y = ihsgOn(yearBars[0].date), ix1y = ihsgOn(last(yearBars).date);
    Object.assign(f, {
      'sig.beta_1y': round(beta),
      // Jensen's alpha: the average daily return left after beta times the market's, over a year of trading days.
      'sig.alpha_1y_pct': beta === null ? null : round(100 * (ms - beta * mm) * YEAR, 1),
      'sig.correlation_1y': round(correlation(rs, rm)),
      'sig.return_1y_pct': change(last(yearBars).close, yearBars[0].close),
      'sig.ihsg_return_1y_pct': ix0y && ix1y ? change(ix1y, ix0y) : null,
    });
    if (f['sig.ihsg_return_1y_pct'] !== null) f['sig.excess_1y_pp'] = round(f['sig.return_1y_pct'] - f['sig.ihsg_return_1y_pct']);
    series.alpha = yearBars.map((b) => ({ date: b.date, stock: round((100 * b.close) / yearBars[0].close),
      ihsg: ix0y && ihsgOn(b.date) ? round((100 * ihsgOn(b.date)) / ix0y) : null }));
  }

  // ---- the setup's history: today's state on three rules, and every past day the stock entered that state
  const state = (k) => (s200[k] === null || r[k] === null || m.hist[k] === null ? null
    : `${closes[k] >= s200[k] ? 'above' : 'below'} its 200-day average, RSI ${rsiBand(r[k])}, MACD ${m.hist[k] >= 0 ? 'above' : 'below'} its signal line`);
  const now = state(i);
  let since = i;
  while (since > 0 && state(since - 1) === now) since--;
  const ahead = (k) => {
    const a = ihsgOn(bars[k].date), b = ihsgOn(bars[k + HORIZON].date);
    if (!a || !b) return null;
    const ret = 100 * (closes[k + HORIZON] / closes[k] - 1);
    return { date: bars[k].date, return_pct: round(ret), excess_pp: round(ret - 100 * (b / a - 1)) };
  };
  const cases = [], base = [];
  for (let k = 1; k + HORIZON < n; k++) {
    const sk = state(k);
    if (sk === null) continue;
    const out = ahead(k);
    if (!out) continue;
    base.push(out);
    if (sk === now && state(k - 1) !== now) cases.push(out);
  }
  const beat = (xs) => (xs.length ? round((100 * xs.filter((x) => x.excess_pp > 0).length) / xs.length, 0) : null);
  Object.assign(f, {
    'sig.setup': now,
    'sig.setup_since': bars[since].date,
    'sig.setup_horizon_days': HORIZON,
    'sig.history_from': base[0]?.date ?? null,
    'sig.setup_cases': cases.length,
    'sig.setup_beat_ihsg_pct': beat(cases),
    'sig.setup_median_excess_pp': round(median(cases.map((x) => x.excess_pp))),
    'sig.setup_median_return_pct': round(median(cases.map((x) => x.return_pct))),
    'sig.any_day_beat_ihsg_pct': beat(base),
    'sig.any_day_median_excess_pp': round(median(base.map((x) => x.excess_pp))),
  });
  if (cases.length < 5) f['sig.setup_note'] = 'fewer than 5 past cases: too few to read anything into';
  series.cases = cases;
  return { facts: f, series };
}

export const BUILDERS = {
  overview: (raw, ctx) => buildOverview(raw, ctx),
  technicals: (raw) => buildTechnicals(raw),
  sector: (raw, ctx) => buildSector(raw, ctx),
  flow: (raw) => buildFlow(raw),
  financials: (raw) => buildFinancials(raw),
  valuation: (raw, ctx) => buildValuation(raw, ctx.ticker, ctx),
  macro: (raw, ctx) => buildMacro(raw, ctx.macro),
  company: (raw) => buildCompany(raw),
  signals: (raw, ctx) => buildSignals(raw, ctx),
};

// ---------------------------------------------------------------- The view

export const SYSTEM = 'You are an equity analyst\'s desk for Indonesian stocks. Use only the facts given. Cite each number by its fact key in square '
  + 'brackets, for example [px.last_close]. If a fact you need is missing, say so. Money is in IDR. Be sceptical: choose buy only when at least '
  + 'five of the eight areas point the same way, and say high confidence only when seven or more do. A setup history with fewer than 10 past '
  + 'cases is weak evidence: say so if you use it. Judge valuation with the one multiple the facts name in val.method (not with every multiple), '
  + 'against its peers; never use enterprise value or EV/EBITDA for a bank, insurer or finance company. This is not investment advice.';

/** The valuation instruction for this company: its method, why, and which facts carry the multiple and the peer median. */
function valuationLine(facts) {
  if (!facts['val.method']) return '';
  const note = facts['val.method_note'] ? ` ${facts['val.method_note']} Say so in the view.` : '';
  const roe = facts['val.method'] === 'pb_roe' ? ' Read it with return on equity [val.roe_implied_pct] against its peers [val.roe_implied_peer_median_pct].' : '';
  return `\n\nValuation method for ${facts['val.method_name']}: ${facts['val.method_label']}. Why: ${facts['val.method_why']}${note} `
    + `For the valuation line use this multiple only: [val.method_value] against the peer median [val.method_peer_median] (difference [val.method_vs_peers_pct]).${roe} `
    + 'Other multiples are context at most.';
}

export function viewPrompt(ticker, company, facts, asOf) {
  return 'Write the view in exactly this shape, plain text, no markdown:\n'
    + 'Thesis: <one sentence>\n'
    + 'Evidence:\n- <area>: <one number> [<its fact key>] (<its date>), <what it means in a few words>\n'
    + '- <eight lines in all, one from each area: price and technicals, strength against the sector, flow and ownership, financials, valuation against peers (the company\'s own valuation method, see below), macro, the company, and the signals with their setup history>\n'
    + 'What would change my mind:\n- <a condition with a number>\n- <a condition with a number>\n'
    + 'Stance: <none | watch | buy on weakness | buy>\nConfidence: <low | medium | high>\n'
    + `Not investment advice. Data as of ${asOf}.\n\n`
    + `Company: ${ticker}, ${company.name} (${company.sub_industry || company.industry}). Data as of ${asOf}.`
    + `${valuationLine(facts)}\n\nFacts:\n${JSON.stringify(facts)}`;
}
