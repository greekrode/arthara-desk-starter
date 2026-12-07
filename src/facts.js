// Turns raw Arthara rows into named facts. Pure: no calls, no clock.
// Every number the page shows and every number the model may cite is computed here, never by the model.
import { MACRO_NAMES } from './arthara.js';

const round = (v, d = 2) => (v === null || v === undefined || Number.isNaN(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const change = (a, b) => (a === null || b === null || !b ? null : round(100 * (a / b - 1)));
const sum = (xs) => xs.reduce((a, b) => a + (b || 0), 0);

const REVENUE_LINES = ['SalesAndRevenue', 'InterestIncome']; // a bank files interest income instead of sales
const NET_INCOME_LINE = 'ProfitLossAttributableToParentEntity';
const RATE_LIKE = /rate|yield|cpi/; // changes in percentage points; prices and FX change in percent

export function buildFacts(raw) {
  const f = {};
  const series = {};

  // Trend
  const closes = raw.prices.map((r) => r.close);
  const last = closes.at(-1);
  f['trend.last_close'] = last;
  f['trend.last_date'] = raw.prices.at(-1).date;
  f['trend.vs_ma20_pct'] = change(last, mean(closes.slice(-20)));
  f['trend.vs_ma60_pct'] = change(last, mean(closes.slice(-60)));
  f['trend.from_6m_high_pct'] = change(last, Math.max(...closes));
  f['trend.return_1m_pct'] = change(last, closes.length > 21 ? closes.at(-22) : closes[0]);
  f['trend.return_6m_pct'] = change(last, closes[0]);
  series.closes = raw.prices.map((r) => ({ date: r.date, value: r.close }));

  // Flow
  if (raw.brokers) {
    const ranked = [...raw.brokers.rows].sort((a, b) => b.net_value - a.net_value);
    f['flow.basis'] = raw.brokers.basis;
    f['flow.top_buyers'] = ranked.filter((r) => r.net_value > 0).slice(0, 5);
    f['flow.top_sellers'] = ranked.reverse().filter((r) => r.net_value < 0).slice(0, 5);
  }
  if (raw.foreign) {
    const rows = [...raw.foreign].sort((a, b) => a.date.localeCompare(b.date)).slice(-20);
    f['flow.foreign_net_20d'] = sum(rows.map((r) => r.foreign_net_value));
    f['flow.foreign_buy_days_20d'] = rows.filter((r) => (r.foreign_net_value || 0) > 0).length;
    series.foreign = rows.map((r) => ({ date: r.date, value: r.foreign_net_value || 0 }));
  }
  if (raw.accum === null) {
    f['flow.top5_accum_pct_last'] = 'needs the Analyst plan';
  } else if (raw.accum?.length) {
    const rows = [...raw.accum].sort((a, b) => a.date.localeCompare(b.date));
    f['flow.top5_accum_pct_last'] = round(rows.at(-1).top5_pct);
    f['flow.top5_accum_days_10'] = rows.slice(-10).filter((r) => (r.top5_net_value || 0) > 0).length;
  }

  // Ownership
  if (raw.holders) {
    f['own.holders_1pct'] = [...raw.holders].sort((a, b) => b.stake_pct - a.stake_pct)
      .map((h) => ({ name: h.name, stake_pct: h.stake_pct, residency: h.residency || null }));
  }
  if (raw.composition) {
    const rows = raw.composition.filter((r) => r.foreign_issued_pct !== null).sort((a, b) => a.date.localeCompare(b.date));
    if (rows.length) {
      f['own.foreign_pct'] = rows.at(-1).foreign_issued_pct;
      f['own.foreign_pct_date'] = rows.at(-1).date;
      if (rows.length > 3) {
        f['own.foreign_pct_3m_ago'] = rows.at(-4).foreign_issued_pct;
        f['own.foreign_change_3m_pp'] = round(rows.at(-1).foreign_issued_pct - rows.at(-4).foreign_issued_pct);
      }
      series.foreignShare = rows.slice(-12).map((r) => ({ date: r.date, value: r.foreign_issued_pct }));
    }
  }
  if (raw.insiders) {
    const cutoff = new Date(new Date(raw.as_of + 'T00:00:00Z').getTime() - 365 * 86400000).toISOString().slice(0, 10);
    const rows = raw.insiders.filter((r) => (r.transaction_date_from || r.filing_date || '') >= cutoff);
    f['own.insider_buys_12m'] = rows.filter((r) => r.side === 'buy').length;
    f['own.insider_sells_12m'] = rows.filter((r) => r.side === 'sell').length;
    f['own.insider_net_value_12m'] = sum(rows.filter((r) => r.side === 'buy' || r.side === 'sell').map((r) => (r.value || 0) * (r.side === 'buy' ? 1 : -1)));
  }

  // Financials
  if (raw.snapshot) {
    for (const r of raw.snapshot) {
      f['fin.' + r.field] = r.value;
      if (r.field === 'profitability.roe_pct' && r.period) f['fin.period'] = r.period;
    }
  }
  if (raw.statements) {
    const q = new Map();
    for (const r of raw.statements) {
      if (r.period_type !== 'quarter' || r.value === null) continue;
      const isRev = REVENUE_LINES.includes(r.line_id);
      if (!isRev && r.line_id !== NET_INCOME_LINE) continue;
      const row = q.get(r.period_end) || { period: r.period.replace('FY', 'Q4'), period_end: r.period_end };
      row[isRev ? 'revenue' : 'net_income'] = r.value;
      q.set(r.period_end, row);
    }
    f['fin.quarters'] = [...q.values()].sort((a, b) => a.period_end.localeCompare(b.period_end)).slice(-8);
  }
  if (raw.dividends) {
    f['fin.dividends'] = [...raw.dividends].filter((r) => r.ex_date).sort((a, b) => a.ex_date.localeCompare(b.ex_date)).slice(-4)
      .map((r) => ({ ex_date: r.ex_date, dps: r.dps }));
  }

  // Macro
  series.macro = {};
  for (const sid of raw.drivers) {
    const rows = (raw['macro:' + sid] || []).filter((r) => r.value !== null).sort((a, b) => a.date.localeCompare(b.date));
    if (!rows.length) continue;
    const lv = rows.at(-1).value;
    const fv = rows[0].value;
    f[`macro.${sid}.last`] = lv;
    f[`macro.${sid}.date`] = rows.at(-1).date;
    if (RATE_LIKE.test(sid)) f[`macro.${sid}.change_6m_pp`] = round(lv - fv);
    else f[`macro.${sid}.change_6m_pct`] = change(lv, fv);
    series.macro[sid] = { name: MACRO_NAMES[sid] || sid, rows: rows.map((r) => ({ date: r.date, value: r.value })) };
  }

  return { ticker: raw.ticker, as_of: raw.as_of, drivers: raw.drivers, facts: f, series };
}

// The instruction and shape the model gets for the view. The model sees the facts only, never raw rows.
export const SYSTEM = 'You are an analyst\'s desk for Indonesian stocks. Use only the facts given. Cite each number by its fact key in square brackets, '
  + 'for example [fin.valuation.pe]. If a fact you need is missing, say so. Money is in IDR. Be sceptical: choose buy only when at least four '
  + 'panels point the same way, and say high confidence only when all five do. This is not investment advice.';

export function viewPrompt(desk) {
  return 'Write the view in exactly this shape, plain text, no markdown:\n'
    + 'Thesis: <one sentence>\n'
    + 'Evidence:\n- <one number, its fact key in square brackets, and its date>\n- <five lines in all, at least one from each of trend, flow, ownership, financials and macro>\n'
    + 'What would change my mind:\n- <a condition with a number>\n- <a condition with a number>\n'
    + 'Stance: <none | watch | buy on weakness | buy>\nConfidence: <low | medium | high>\n'
    + `Not investment advice. Data as of ${desk.as_of}.\n\n`
    + `Ticker: ${desk.ticker}. Data as of ${desk.as_of}. Macro drivers: ${desk.drivers.join(', ')}.\n\nFacts:\n${JSON.stringify(desk.facts)}`;
}
