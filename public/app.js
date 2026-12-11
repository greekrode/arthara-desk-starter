// The desk page. It asks the Worker for one tab at a time and draws it; it never computes a fact and never sees the key.
import { PLOT_INSET, attachHover, barChart, esc, groupedBars, hbars, lineChart, rangeBar, rotationMap, scatter, v } from './charts.js';

const STARTERS = ['BBRI', 'ICBP', 'PTBA']; // shown under the search until you have your own recent tickers
const TABS = ['overview', 'technicals', 'sector', 'flow', 'financials', 'valuation', 'macro', 'company', 'signals', 'view'];
const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- numbers
const MINUS = '\u2212';
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const signed = (x, s) => (x > 0 ? '+' : x < 0 ? MINUS : '') + s;
function idr(x, sign = false) {
  if (!isNum(x)) return 'n/a';
  const a = Math.abs(x);
  const [d, u] = a >= 1e12 ? [1e12, 'T'] : a >= 1e9 ? [1e9, 'B'] : a >= 1e6 ? [1e6, 'M'] : [1, ''];
  const q = a / d;
  const body = 'Rp' + (u ? q.toFixed(q < 10 ? 2 : q < 100 ? 1 : 0) + u : Math.round(a).toLocaleString('en-US'));
  return sign ? signed(x, body) : (x < 0 ? MINUS : '') + body;
}
const pct = (x, d = 1, sign = true) => (!isNum(x) ? (typeof x === 'string' ? x : 'n/a') : sign ? signed(x, Math.abs(x).toFixed(d) + '%') : x.toFixed(d) + '%');
const pp = (x, d = 2) => (!isNum(x) ? 'n/a' : signed(x, Math.abs(x).toFixed(d) + ' pp'));
const times = (x, d = 1) => (!isNum(x) ? 'n/a' : (x < 0 ? MINUS : '') + Math.abs(x).toFixed(d) + '\u00d7');
const num = (x, d = 0) => (!isNum(x) ? 'n/a' : (x < 0 ? MINUS : '') + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
const tone = (x) => (!isNum(x) || !x ? '' : x > 0 ? 'up' : 'down');
const shortDate = (d) => (d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'n/a');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const titleName = (s) => String(s || '').split(' ').map((w) => (['PT', 'TBK', 'DJS', 'BPJS', 'BUMN'].includes(w.replace(/[.,]/g, '')) ? w : w.charAt(0) + w.slice(1).toLowerCase())).join(' ');
const NA_REASON = { not_for_financials: 'not used for banks, insurers and lenders', negative: 'negative', capped: 'capped', not_applicable: 'not applicable' };

// ---------------------------------------------------------------- state
let companies = [], themes = [], themesAvailable = false;
const bySlug = new Map();
let current = '', company = null, tab = 'overview';
const loaded = new Map(); // `${ticker}:${section}` -> answer

const card = (title, sub, body, cls = '') => `<section class="card ${cls}"><div class="card-head"><h2 class="card-title">${esc(title)}</h2><span class="card-sub">${sub || ''}</span></div><div class="card-body">${body}</div></section>`;
const facts = (rows) => `<ul class="facts">${rows.filter(Boolean).map(([k, val, t]) => `<li><span class="k">${esc(k)}</span><span class="v ${t || ''}">${val}</span></li>`).join('')}</ul>`;
const failed = (d, ...names) => names.map((n) => d.errors?.[n]).filter(Boolean).map((e) => `<div class="state error">${esc(e.code)}: ${esc(e.message)}</div>`).join('');
const legend = (items) => `<div class="legend">${items.map(([name, color]) => `<span><i style="background:${color}"></i>${esc(name)}</span>`).join('')}</div>`;
const skeleton = () => `<div class="grid">${[8, 4, 6, 6].map((s) => `<section class="card s${s}"><div class="card-body">${'<div class="skeleton" style="margin:10px 0"></div>'.repeat(6)}</div></section>`).join('')}</div>`;

/** The query every tab sends: the company's theme (for macro drivers) and its theme peers (for valuation). */
function context() {
  const p = new URLSearchParams();
  if (company?.theme) {
    p.set('theme', company.theme);
    p.set('tname', bySlug.get(company.theme)?.name || company.theme);
    const peers = companies.filter((c) => c.ticker !== company.ticker && c.themes?.includes(company.theme) && c.status === 'active')
      .sort((a, b) => (b.sub_industry_code === company.sub_industry_code) - (a.sub_industry_code === company.sub_industry_code)
        || (b.sector_code === company.sector_code) - (a.sector_code === company.sector_code) || (b.board === 'main') - (a.board === 'main') || a.ticker.localeCompare(b.ticker));
    if (peers.length) p.set('peers', peers.slice(0, 10).map((c) => c.ticker).join(','));
  }
  return p.toString();
}

async function section(name) {
  const key = `${current}:${name}`;
  if (loaded.has(key)) return loaded.get(key);
  const res = await fetch(`/api/desk/${current}/${name}?${context()}`);
  const d = await res.json();
  if (!res.ok) throw new Error(d.message || d.error);
  loaded.set(key, d);
  renderCalls();
  return d;
}

function renderCalls() {
  const calls = [...loaded].filter(([k]) => k.startsWith(current + ':')).flatMap(([k, d]) => d.calls.map((c) => ({ ...c, tab: k.split(':')[1] })));
  $('calls').querySelector('ul').innerHTML = calls.map((c) => `<li>${esc(c.tab)} · ${esc(c.path)} · as of ${esc(c.as_of ?? 'n/a')} · ${c.cached ? 'reused' : `cost ${esc(c.cost ?? 'n/a')}`}</li>`).join('');
  $('calls').querySelector('summary').textContent = `Calls (${calls.filter((c) => !c.cached).length})`;
}

// ---------------------------------------------------------------- hero and key figures (from the overview)
function renderHero(d) {
  const f = d?.facts || {};
  const c = company;
  const themeChips = (c.themes || []).map((s) => `<span class="chip theme">${esc(bySlug.get(s)?.name || s)}</span>`).join('');
  const idx = (f['co.indexes'] || []).filter((x) => /^(IDX|LQ|KOMPAS|BISNIS|JII|ISSI|SRI|ESG|SMinfra|MNC|PEFINDO|IDXBUMN)/i.test(x)).slice(0, 5)
    .map((x) => `<span class="chip quiet">${esc(x)}</span>`).join('');
  const hasPx = isNum(f['px.last_close']);
  $('hero').innerHTML = `<div><div class="hero-code">${esc(c.ticker)} · IDX ${esc(c.board || '')} board</div>
      <h1 class="hero-name">${esc(c.name)}</h1>
      <div class="hero-tags"><span class="chip">${esc(c.sub_industry || c.industry || '')}</span><span class="chip quiet">${esc(c.sector || '')}</span>${c.status === 'suspended' ? '<span class="chip down">Suspended</span>' : ''}${themeChips}${idx}</div></div>
    <div class="hero-price">${hasPx ? `<div class="px">Rp${num(f['px.last_close'])}</div>
      <div class="chg ${tone(f['px.change_1d_pct'])}">${pct(f['px.change_1d_pct'], 2)} today</div>
      <div class="asof">Close on ${shortDate(f['px.last_date'])}</div>
      ${rangeBar(f['px.low_52w'], f['px.high_52w'], f['px.last_close'], { loLabel: `52w low ${num(f['px.low_52w'])}`, hiLabel: `high ${num(f['px.high_52w'])}` })}` : '<div class="skeleton" style="width:220px;height:34px"></div>'}</div>`;
  const na = f['val.not_applicable'] || {};
  const why = (k) => (na[k] ? NA_REASON[na[k]] || na[k] : '');
  // The company's own multiple comes first and says which method it is; the others follow. A bank has no enterprise value at all.
  const MULT = { ev_ebitda: ['EV / EBITDA', times], ev_sales: ['EV / sales', (x) => times(x, 2)], pe: ['P / E', times], pb: ['P / B', (x) => times(x, 2)] };
  const main = f['val.method_multiple'];
  const financial = f['val.method'] === 'pb_roe';
  const tile = (key, note) => [MULT[key][0], MULT[key][1](f['val.' + key]), note ?? why(key)];
  const k = [
    ['Market cap', idr(f['val.market_cap'])],
    ...(main ? [[`${MULT[main][0]} · main`, MULT[main][1](f['val.' + main]), f['val.method_short']]] : []),
    ...(financial ? [] : [['Enterprise value', isNum(f['val.enterprise_value']) ? idr(f['val.enterprise_value']) : 'n/a', why('enterprise_value')]]),
    ...['ev_ebitda', 'pe', 'pb'].filter((x) => x !== main && !(financial && x === 'ev_ebitda')).slice(0, 2).map((x) => tile(x)),
    ['ROE', pct(f['fin.profitability.roe_pct'], 1, false)],
    ['Dividend yield', pct(f['fin.dividend.yield_ttm_pct'], 1, false)],
    ['Beta', isNum(f['fin.risk.beta']) ? f['fin.risk.beta'].toFixed(2) : 'n/a', 'against the IHSG'],
  ];
  $('kpis').style.setProperty('--n', k.length);
  $('kpis').innerHTML = k.map(([l, val, note]) => `<div class="kpi"><div class="kpi-label">${l}</div><div class="kpi-value">${d ? val : '<div class="skeleton"></div>'}</div>${note && d ? `<div class="kpi-note">${esc(note)}</div>` : ''}</div>`).join('');
}

// ---------------------------------------------------------------- Overview
const RANGES = { '3M': 63, '6M': 126, '1Y': 244, '5Y': 9999 };
let overviewRange = '1Y';

function renderOverview(d) {
  const f = d.facts, s = d.series;
  const bank = isNum(f['fin.bank.nim_pct']);
  const rows = s.prices.slice(-RANGES[overviewRange]);
  const chart = lineChart({
    id: 'price', dates: rows.map((r) => r.date), fmt: (x) => num(x),
    lines: [{ values: rows.map((r) => r.close), color: v('--data'), width: 2, fill: true }, { values: rows.map((r) => r.sma50), color: v('--gold'), dash: '5 4' }, { values: rows.map((r) => r.sma200), color: v('--ember'), dash: '2 3' }],
  });
  const volume = barChart(rows.map((r) => ({ value: r.volume })), { w: 760, h: 60, values: false, color: v('--data-light'), inset: PLOT_INSET });
  const seg = `<div class="seg" id="range">${Object.keys(RANGES).map((r) => `<button type="button" aria-pressed="${r === overviewRange}">${r}</button>`).join('')}</div>`;
  const key = bank ? [
    ['Net interest margin', pct(f['fin.bank.nim_pct'], 2, false)], ['Loan growth', pct(f['fin.bank.loan_growth_pct']), tone(f['fin.bank.loan_growth_pct'])],
    ['CASA ratio', pct(f['fin.bank.casa_ratio_pct'], 1, false)], ['Loan to deposit', pct(f['fin.bank.ldr_pct'], 1, false)],
    ['NPL, gross', pct(f['fin.industry.npl_gross_pct'], 2, false)], ['Capital adequacy', pct(f['fin.industry.car_pct'], 1, false)],
    ['Cost of credit', pct(f['fin.bank.cost_of_credit_pct'], 2, false)], ['Net profit, 12 months', idr(f['fin.income_statement.profit_to_parent_ttm'])],
    ['Net profit growth', pct(f['fin.growth.net_income_yoy_pct']), tone(f['fin.growth.net_income_yoy_pct'])], ['Return on equity', pct(f['fin.profitability.roe_pct'], 1, false)],
  ] : [
    ['Revenue, 12 months', idr(f['fin.income_statement.revenue_ttm'])], ['Revenue growth', pct(f['fin.growth.revenue_yoy_pct']), tone(f['fin.growth.revenue_yoy_pct'])],
    ['EBITDA, 12 months', idr(f['fin.income_statement.ebitda_ttm'])], ['EBITDA margin', pct(f['fin.profitability.ebitda_margin_pct'], 1, false)],
    ['Net profit, 12 months', idr(f['fin.income_statement.profit_to_parent_ttm'])], ['Net profit growth', pct(f['fin.growth.net_income_yoy_pct']), tone(f['fin.growth.net_income_yoy_pct'])],
    ['Free cash flow, 12 months', idr(f['fin.cash_flow.free_cash_flow_ttm'])], ['Net debt', idr(f['fin.balance_sheet.net_debt'])],
    ['Net debt / EBITDA', times(f['leverage.net_debt_to_ebitda'] ?? f['fin.leverage.net_debt_to_ebitda'], 2)], ['Return on invested capital', pct(f['fin.profitability.roic_pct'], 1, false)],
  ];
  const desc = f['co.description'] || '';
  $('panel').innerHTML = `<div class="grid">
    ${card('Price', `${seg}`, legend([['Close', v('--data')], ['50-day average', v('--gold')], ['200-day average', v('--ember')]]) + chart + volume + failed(d, 'prices'), 's8')}
    ${card('Returns', `to ${shortDate(f['px.last_date'])}`, hbars([['1 week', 'px.return_1w_pct'], ['1 month', 'px.return_1m_pct'], ['3 months', 'px.return_3m_pct'], ['6 months', 'px.return_6m_pct'], ['Year to date', 'px.return_ytd_pct'], ['1 year', 'px.return_1y_pct']].map(([label, k]) => ({ label, value: f[k] })), { fmt: (x) => pct(x) })
      + '<div style="height:12px"></div>' + facts([['From the 52-week high', pct(f['px.from_52w_high_pct']), tone(f['px.from_52w_high_pct'])], ['Where in the 52-week range', pct(f['px.range_52w_position_pct'], 0, false)], ['Value traded, 20-day average', idr(f['px.value_traded_20d_avg'])]]), 's4')}
    ${card(bank ? 'The bank in numbers' : 'The business in numbers', `latest report ${esc(f['fin.period'] || '')}`, failed(d, 'snapshot') + `<div class="cols2">${facts(key.slice(0, 5))}${facts(key.slice(5))}</div>`, 's6')}
    ${card('What the company does', 'from its filing, in Indonesian', failed(d, 'profile') + `<p class="prose" id="desc">${esc(desc.length > 520 ? desc.slice(0, 520) + '…' : desc) || 'No description filed.'}</p>`
      + (desc.length > 520 ? '<button class="btn small" id="more" type="button">Read all</button>' : '') + `<div class="note">Listed ${shortDate(f['co.listing_date'])}. Member of ${plural((f['co.indexes'] || []).length, 'index list')}.</div>`, 's6')}
  </div>`;
  $('range').onclick = (e) => { if (e.target.tagName === 'BUTTON') { overviewRange = e.target.textContent; renderOverview(d); } };
  if ($('more')) $('more').onclick = () => { $('desc').textContent = desc; $('more').remove(); };
  attachHover($('panel'), { price: (i) => `<b>${shortDate(rows[i].date)}</b><br>Close ${num(rows[i].close)}${isNum(rows[i].sma50) ? `<br><b>50d</b> ${num(rows[i].sma50)}` : ''}${isNum(rows[i].sma200) ? `<br><b>200d</b> ${num(rows[i].sma200)}` : ''}` });
}

// ---------------------------------------------------------------- Technicals
let techRange = '1Y';
function renderTechnicals(d) {
  const f = d.facts, s = d.series;
  if (!s.bars?.length) { $('panel').innerHTML = card('Technicals', '', '<div class="state">Not enough trading history.</div>' + failed(d, 'prices')); return; }
  const n = techRange === '6M' ? 126 : s.bars.length;
  const cut = (xs) => xs.slice(-n);
  const bars = cut(s.bars), dates = bars.map((b) => b.date);
  const price = lineChart({ id: 'tech', dates, fmt: (x) => num(x), h: 280,
    band: { upper: cut(s.bb_upper), lower: cut(s.bb_lower) },
    lines: [{ values: bars.map((b) => b.close), color: v('--data'), width: 2 }, { values: cut(s.sma20), color: v('--teal') }, { values: cut(s.sma50), color: v('--gold'), dash: '5 4' }, { values: cut(s.sma200), color: v('--ember'), dash: '2 3' }] });
  const vol = barChart(bars.map((b, i) => ({ value: b.volume, color: i && b.close < bars[i - 1].close ? v('--data-light') : v('--data') })), { w: 760, h: 56, values: false, inset: PLOT_INSET });
  const rsiChart = lineChart({ id: 'rsi', dates, h: 120, yRange: [0, 100], fmt: (x) => x.toFixed(0), refs: [{ value: 70, label: '70' }, { value: 30, label: '30' }], lines: [{ values: cut(s.rsi), color: v('--accent'), width: 1.6 }] });
  const macdChart = lineChart({ id: 'macd', dates, h: 120, fmt: (x) => x.toFixed(0), refs: [{ value: 0 }], lines: [{ values: cut(s.macd), color: v('--data'), width: 1.6 }, { values: cut(s.macd_signal), color: v('--ember') }] });
  const hist = barChart(cut(s.macd_hist).map((x) => ({ value: x || 0 })), { w: 760, h: 44, signed: true, values: false, inset: PLOT_INSET });
  const seg = `<div class="seg" id="trange">${['6M', '1Y'].map((r) => `<button type="button" aria-pressed="${r === techRange}">${r}</button>`).join('')}</div>`;
  const cross = f['tech.sma50_vs_sma200'];
  $('panel').innerHTML = `<div class="grid">
    ${card('Price, averages and Bollinger bands', seg, legend([['Close', v('--data')], ['20-day', v('--teal')], ['50-day', v('--gold')], ['200-day', v('--ember')], ['Bands, 20-day ±2σ', v('--data-light')]]) + price + vol
      + '<div class="micro">RSI, 14 days</div>' + rsiChart + '<div class="micro">MACD 12/26/9</div>' + legend([['MACD', v('--data')], ['Signal', v('--ember')]]) + macdChart + hist, 's8')}
    <div class="s4" style="display:grid;gap:var(--gap);align-content:start">
      ${card('Readings', `as of ${shortDate(f['px.last_date'])}`, facts([
        ['RSI, 14 days', isNum(f['tech.rsi14']) ? f['tech.rsi14'].toFixed(1) : 'n/a'],
        ['MACD against its signal', f['tech.macd_vs_signal'] ? `${f['tech.macd_vs_signal']} (${num(f['tech.macd_hist'], 1)})` : 'n/a'],
        ['Against the 20-day average', pct(f['tech.vs_sma20_pct']), tone(f['tech.vs_sma20_pct'])],
        ['Against the 50-day average', pct(f['tech.vs_sma50_pct']), tone(f['tech.vs_sma50_pct'])],
        ['Against the 200-day average', pct(f['tech.vs_sma200_pct']), tone(f['tech.vs_sma200_pct'])],
        ['50-day against 200-day', cross ? `${cross}` : 'n/a'],
        ['Where in the Bollinger band', pct(f['tech.bollinger_position_pct'], 0, false)],
        ['Band width', pct(f['tech.bollinger_width_pct'], 1, false)],
        ['Volume, 5 days against 60', times(f['tech.volume_5d_vs_60d'], 2)],
      ]))}
      ${card('Risk', '', facts([
        ['Beta, 1 year', isNum(f['tech.beta_1y']) ? `${f['tech.beta_1y'].toFixed(2)} (R² ${f['tech.beta_1y_r2']?.toFixed(2)})` : 'n/a'],
        ['Beta, 2 years', isNum(f['tech.beta_2y']) ? f['tech.beta_2y'].toFixed(2) : 'n/a'],
        ['Volatility, 60 days, a year', pct(f['tech.volatility_60d_pct'], 1, false)],
        ['Average daily range (ATR 14)', isNum(f['tech.atr14']) ? `${num(f['tech.atr14'])} (${pct(f['tech.atr14_pct'], 2, false)})` : 'n/a'],
        ['Deepest fall, 1 year', pct(f['tech.max_drawdown_1y_pct']), tone(f['tech.max_drawdown_1y_pct'])],
        ['Wyckoff phase', f['tech.wyckoff_phase'] ? `${esc(f['tech.wyckoff_phase'])}${f['tech.wyckoff_since'] ? ` since ${shortDate(f['tech.wyckoff_since'])}` : ''}` : 'n/a'],
      ]) + failed(d, 'beta', 'wyckoff'))}
    </div>
  </div>`;
  $('trange').onclick = (e) => { if (e.target.tagName === 'BUTTON') { techRange = e.target.textContent; renderTechnicals(d); } };
  const r = cut(s.rsi), m = cut(s.macd), sg = cut(s.macd_signal);
  attachHover($('panel'), {
    tech: (i) => `<b>${shortDate(dates[i])}</b><br>Close ${num(bars[i].close)}<br><b>Vol</b> ${num(bars[i].volume)}`,
    rsi: (i) => `<b>${shortDate(dates[i])}</b><br>RSI ${isNum(r[i]) ? r[i].toFixed(1) : 'n/a'}`,
    macd: (i) => `<b>${shortDate(dates[i])}</b><br>MACD ${num(m[i], 1)}<br><b>Signal</b> ${num(sg[i], 1)}`,
  });
}

// ---------------------------------------------------------------- Sector strength
const quadrantWords = { leading: 'stronger than its benchmark and still gaining', weakening: 'stronger than its benchmark but losing pace',
  lagging: 'weaker than its benchmark and still losing', improving: 'weaker than its benchmark but gaining pace' };

function renderSector(d) {
  const f = d.facts, s = d.series;
  const lines = s.lines || [];
  const sectorName = f['sec.name'] || company.sector || 'Sector';
  const rs = lineChart({ id: 'rs', dates: lines.map((r) => r.date), h: 280, fmt: (x) => x.toFixed(0), refs: [{ value: 100 }],
    lines: [{ values: lines.map((r) => r.stock_vs_ihsg), color: v('--data-light'), dash: '4 3' }, { values: lines.map((r) => r.sector_vs_ihsg), color: v('--gold'), width: 1.8 },
      { values: lines.map((r) => r.stock_vs_sector), color: v('--accent'), width: 2.2 }] });
  const win = [['1 month', '1m'], ['3 months', '3m'], ['6 months', '6m'], ['1 year', '1y']];
  const stand = facts([
    ['Sector rotation', f['sec.sector_quadrant'] ? `${esc(f['sec.sector_quadrant'])} since ${shortDate(f['sec.sector_quadrant_since'])}` : esc(f['sec.rotation'] || 'n/a')],
    ['Sector rank, 3-month return', esc(f['sec.sector_rank_3m'] || 'n/a')],
    [`${company.ticker} inside the sector`, f['sec.stock_quadrant'] ? `${esc(f['sec.stock_quadrant'])} since ${shortDate(f['sec.stock_quadrant_since'])}` : esc(f['sec.stock_rotation'] || 'n/a')],
    ['Rank by strength in the sector', esc(f['sec.stock_rank_in_sector'] || 'n/a')],
    ['Sector members beating the IHSG', isNum(f['sec.sector_members']) ? `${f['sec.sector_members_strength_above_100']} of ${f['sec.sector_members']}` : 'n/a'],
  ]);
  const table = (key, label) => `<table><thead><tr><th>${label}</th>${win.map(([w]) => `<th class="n">${w}</th>`).join('')}</tr></thead><tbody>`
    + `<tr><td>${esc(company.ticker)} against ${esc(sectorName)}</td>${win.map(([, k]) => `<td class="n ${tone(f[`sec.stock_vs_sector_${k}_pp`])}">${pp(f[`sec.stock_vs_sector_${k}_pp`], 1)}</td>`).join('')}</tr>`
    + `<tr><td>${esc(sectorName)} against the IHSG</td>${win.map(([, k]) => `<td class="n ${tone(f[`sec.sector_vs_ihsg_${k}_pp`])}">${pp(f[`sec.sector_vs_ihsg_${k}_pp`], 1)}</td>`).join('')}</tr></tbody></table>`;
  const rot = s.rotation || [];
  const map = rotationMap(rot.map((r) => ({ label: r.name, x: r.ratio, y: r.momentum, highlight: r.code === company.sector_code, tail: (r.tail || []).map((t) => ({ x: t.ratio, y: t.momentum })) })), { w: 640, h: 440 });
  const sectorRows = [...rot].sort((a, b) => (b.rr3m ?? -999) - (a.rr3m ?? -999)).map((r) => `<tr class="${r.code === company.sector_code ? 'self' : ''}"><td>${esc(r.name)}</td><td>${esc(r.quadrant || '')}</td><td class="n ${tone(r.rr1m)}">${pp(r.rr1m, 1)}</td><td class="n ${tone(r.rr3m)}">${pp(r.rr3m, 1)}</td></tr>`).join('');
  const stocks = s.stocks || [];
  const byRatio = [...stocks].filter((r) => isNum(r.ratio)).sort((a, b) => b.ratio - a.ratio);
  const named = new Set([...byRatio.slice(0, 4), ...byRatio.slice(-3)].map((r) => r.ticker));
  const inside = rotationMap(stocks.map((r) => ({ label: r.ticker, x: r.ratio, y: r.momentum, highlight: r.ticker === company.ticker })), { w: 640, h: 440, labels: named });
  const leaders = (rows) => rows.map((r) => `<tr class="${r.ticker === company.ticker ? 'self' : ''}"><td><b style="font-family:var(--mono)">${esc(r.ticker)}</b> <span class="muted">${esc(r.name).slice(0, 28)}</span></td><td>${esc(r.quadrant || '')}</td><td class="n ${tone(r.rr3m)}">${pp(r.rr3m, 1)}</td></tr>`).join('');
  const by3m = [...stocks].filter((r) => isNum(r.rr3m)).sort((a, b) => b.rr3m - a.rr3m);
  const me = by3m.find((r) => r.ticker === company.ticker);
  const top = by3m.slice(0, 5), bottom = by3m.slice(-5);
  const meRow = me && !top.includes(me) && !bottom.includes(me) ? `<tr><td colspan="3" class="muted">…</td></tr>${leaders([me])}<tr><td colspan="3" class="muted">…</td></tr>` : '';
  const rel = s.strength || [];
  const windows = ['1W', '1M', '3M', 'YTD'];
  const pick = (type, key) => windows.map((w) => rel.find((r) => r.type === type && r.window === w)?.[key] ?? null);
  const idxName = rel.find((r) => r.type !== 'market')?.benchmark || sectorName;
  const myQuadrant = f['sec.sector_quadrant'];
  $('panel').innerHTML = `<div class="grid">
    ${card('Relative strength, one year', `rebased to 100 · to ${shortDate(f['sec.rs_line_date'])}`, failed(d, 'sector_index', 'ihsg', 'prices')
      + legend([[`${company.ticker} against ${sectorName}`, v('--accent')], [`${sectorName} against the IHSG`, v('--gold')], [`${company.ticker} against the IHSG`, v('--data-light')]]) + rs
      + '<div class="note">A line above 100 has beaten its benchmark since a year ago; a rising line is beating it now.</div><div style="height:12px"></div>' + table('', 'Ahead or behind, percentage points'), 's8')}
    ${card('Where it stands', f['sec.rotation_date'] ? `weekly rotation, ${shortDate(f['sec.rotation_date'])}` : '', failed(d, 'rotation', 'stocks') + stand
      + (myQuadrant ? `<p class="note">${esc(sectorName)} is ${esc(quadrantWords[myQuadrant] || myQuadrant)} against the IHSG.${f['sec.stock_quadrant'] ? ` Inside it, ${esc(company.ticker)} is ${esc(quadrantWords[f['sec.stock_quadrant']] || f['sec.stock_quadrant'])} against the sector index.` : ''}</p>` : ''), 's4')}
    ${card('Sector rotation', 'the 11 sectors against the IHSG, last 4 weeks', map + '<div class="note">Strength ratio: the sector against the IHSG, centred on 100. Momentum: whether that ratio is rising. Sectors tend to move round the map clockwise; that is a description, not a forecast.</div>', 's7')}
    ${card('Sectors against the IHSG', 'relative return, percentage points', `<table><thead><tr><th>Sector</th><th>Quadrant</th><th class="n">1 month</th><th class="n">3 months</th></tr></thead><tbody>${sectorRows || '<tr><td class="muted">No rotation data</td></tr>'}</tbody></table>`, 's5')}
    ${card(`Inside ${sectorName}`, `${stocks.length} stocks against the ${esc(idxName)} index`, inside, 's7')}
    ${card('Strongest and weakest in the sector', '3-month return against the sector index', `<table><thead><tr><th>Company</th><th>Quadrant</th><th class="n">3 months</th></tr></thead><tbody>${leaders(top)}${meRow}${leaders(bottom)}</tbody></table>`, 's5')}
    ${card('Returns against the market and the sector', 'each window to the last session', legend([[company.ticker, v('--data')], ['IHSG', v('--data-light')], [idxName, v('--gold')]])
      + groupedBars(windows, [{ name: company.ticker, values: pick('market', 'stock'), color: v('--data') }, { name: 'IHSG', values: pick('market', 'bench'), color: v('--data-light') }, { name: idxName, values: pick('sector', 'bench'), color: v('--gold') }], { w: 520, h: 190, fmt: (x) => pct(x) }) + failed(d, 'strength'), 's6')}
    ${card('Ahead or behind', 'percentage points against each benchmark', hbars(windows.flatMap((w) => [
      { label: `${w} against IHSG`, value: rel.find((r) => r.type === 'market' && r.window === w)?.excess ?? null },
      { label: `${w} against sector`, value: rel.find((r) => r.type !== 'market' && r.window === w)?.excess ?? null }]), { fmt: (x) => pp(x, 1), w: 520 }), 's6')}
  </div>`;
  attachHover($('panel'), { rs: (i) => `<b>${shortDate(lines[i].date)}</b><br>${esc(company.ticker)} vs sector ${lines[i].stock_vs_sector?.toFixed(1)}<br><b>Sector vs IHSG</b> ${lines[i].sector_vs_ihsg?.toFixed(1)}<br><b>${esc(company.ticker)} vs IHSG</b> ${lines[i].stock_vs_ihsg?.toFixed(1)}` });
}

// ---------------------------------------------------------------- Flow and ownership
function renderFlow(d) {
  const f = d.facts, s = d.series;
  const brokers = [...(f['flow.top_buyers'] || []), ...(f['flow.top_sellers'] || []).slice().reverse()].map((r) => ({ label: r.broker, value: r.net_value }));
  const foreign = s.foreign || [];
  const holders = (f['own.holders_1pct'] || []).map((h) => `<tr><td>${esc(titleName(h.name))}</td><td class="n">${pct(h.stake_pct, 2, false)}</td></tr>`).join('');
  const insiders = (s.insiders || []).map((r) => `<tr><td>${shortDate(r.date)}</td><td>${esc(titleName(r.name))}<span class="muted"> · ${esc(r.role)}</span></td><td class="${r.side === 'buy' ? 'up' : 'down'}">${esc(r.side)}</td><td class="n">${idr(r.value)}</td></tr>`).join('');
  $('panel').innerHTML = `<div class="grid">
    ${card('Brokers, last 30 days', `net value · ${esc(f['flow.basis'] || '')}`, failed(d, 'brokers') + barChart(brokers, { signed: true, w: 620, h: 210, fmt: (x) => idr(x, true).replace('Rp', '') }), 's6')}
    ${card('Foreign investors', 'net value each session, last 60', failed(d, 'foreign') + barChart(foreign.map((r) => ({ value: r.value })), { signed: true, values: false, w: 620, h: 110, inset: PLOT_INSET })
      + '<div class="micro">Cumulative</div>' + lineChart({ id: 'cum', dates: foreign.map((r) => r.date), w: 620, h: 120, fmt: (x) => idr(x).replace('Rp', ''), lines: [{ values: foreign.map((r) => r.cumulative), color: v('--data'), width: 1.8, fill: true }] })
      + facts([['Net, 20 sessions', idr(f['flow.foreign_net_20d'], true), tone(f['flow.foreign_net_20d'])], ['Net, 60 sessions', idr(f['flow.foreign_net_60d'], true), tone(f['flow.foreign_net_60d'])],
        ['Buying sessions, last 20', isNum(f['flow.foreign_buy_days_20d']) ? `${f['flow.foreign_buy_days_20d']} of 20` : 'n/a'], ['Top-5 broker accumulation', pct(f['flow.top5_accum_pct_last']), tone(f['flow.top5_accum_pct_last'])]]), 's6')}
    ${card('Who owns it', `KSEI · holders of 1% or more`, failed(d, 'holders') + `<table><thead><tr><th>Holder</th><th class="n">Stake</th></tr></thead><tbody>${holders || '<tr><td class="muted">None reported</td><td></td></tr>'}</tbody></table>`, 's5')}
    ${card('Foreign share of issued shares', f['own.foreign_pct_date'] ? `monthly, to ${shortDate(f['own.foreign_pct_date'])}` : '', failed(d, 'composition')
      + lineChart({ id: 'fshare', dates: (s.foreignShare || []).map((r) => r.date), h: 170, fmt: (x) => x.toFixed(1) + '%', lines: [{ values: (s.foreignShare || []).map((r) => r.value), color: v('--data'), width: 2, fill: true }] })
      + facts([['Now', pct(f['own.foreign_pct'], 2, false)], ['Change, 3 months', pp(f['own.foreign_change_3m_pp']), tone(f['own.foreign_change_3m_pp'])], ['Change, 12 months', pp(f['own.foreign_change_12m_pp']), tone(f['own.foreign_change_12m_pp'])]]), 's7')}
    ${card('Insider trades', 'last 12 months', failed(d, 'insiders') + facts([['Buys and sells', `${plural(f['own.insider_buys_12m'] ?? 0, 'buy')}, ${plural(f['own.insider_sells_12m'] ?? 0, 'sell')}`], ['Net value', idr(f['own.insider_net_value_12m'], true), tone(f['own.insider_net_value_12m'])]])
      + (insiders ? `<div class="table-scroll"><table><thead><tr><th>Date</th><th>Who</th><th>Side</th><th class="n">Value</th></tr></thead><tbody>${insiders}</tbody></table></div>` : ''), 's12')}
  </div>`;
  attachHover($('panel'), {
    cum: (i) => `<b>${shortDate(foreign[i].date)}</b><br>Day ${idr(foreign[i].value, true)}<br><b>Total</b> ${idr(foreign[i].cumulative, true)}`,
    fshare: (i) => `<b>${shortDate(s.foreignShare[i].date)}</b><br>${pct(s.foreignShare[i].value, 2, false)}`,
  });
}

// ---------------------------------------------------------------- Financials
function renderFinancials(d) {
  const f = d.facts, s = d.series;
  const bank = isNum(f['fin.bank.nim_pct']);
  const q = s.quarters || [];
  const qLabels = q.map((r) => r.period.replace('20', "'"));
  const h = s.history || {};
  const periods = (h['profitability.net_margin_pct'] || h['profitability.roe_pct'] || []).map((r) => r.period);
  const line = (k, color, extra = {}) => ({ values: periods.map((p) => (h[k] || []).find((r) => r.period === p)?.value ?? null), color, ...extra });
  const margins = periods.length > 1 ? lineChart({ id: 'margins', dates: periods, dateFmt: (p) => p, h: 200, fmt: (x) => x.toFixed(0) + '%',
    lines: bank ? [line('profitability.roe_pct', v('--data'), { width: 2 }), line('profitability.net_margin_pct', v('--ember'))]
      : [line('profitability.gross_margin_pct', v('--data-light')), line('profitability.ebitda_margin_pct', v('--data'), { width: 2 }), line('profitability.net_margin_pct', v('--ember')), line('profitability.roe_pct', v('--gold'), { dash: '4 3' })] }) : '<div class="state">No history.</div>';
  const income = facts([
    ['Revenue, 12 months', idr(f['fin.income_statement.revenue_ttm'])],
    ['Revenue growth, year on year', pct(f['fin.growth.revenue_yoy_pct']), tone(f['fin.growth.revenue_yoy_pct'])],
    ['Revenue growth, 3-year a year', pct(f['fin.growth.revenue_growth_3y_cagr_pct']), tone(f['fin.growth.revenue_growth_3y_cagr_pct'])],
    !bank && ['EBITDA, 12 months', idr(f['fin.income_statement.ebitda_ttm'])],
    ['Net profit, 12 months', idr(f['fin.income_statement.profit_to_parent_ttm'])],
    ['Net profit growth', pct(f['fin.growth.net_income_yoy_pct']), tone(f['fin.growth.net_income_yoy_pct'])],
    ['Return on assets', pct(f['fin.profitability.roa_pct'], 1, false)],
  ]);
  const cash = bank ? facts([
    ['Net interest margin', pct(f['fin.bank.nim_pct'], 2, false)], ['Loan growth', pct(f['fin.bank.loan_growth_pct']), tone(f['fin.bank.loan_growth_pct'])],
    ['CASA ratio', pct(f['fin.bank.casa_ratio_pct'], 1, false)], ['Loan to deposit', pct(f['fin.bank.ldr_pct'], 1, false)],
    ['NPL, gross', pct(f['fin.industry.npl_gross_pct'], 2, false)], ['Capital adequacy', pct(f['fin.industry.car_pct'], 1, false)], ['Cost of credit', pct(f['fin.bank.cost_of_credit_pct'], 2, false)],
  ]) : facts([
    ['Operating cash flow, 12 months', idr(f['fin.cash_flow.operating_cash_flow_ttm'])], ['Capital spending, 12 months', idr(f['fin.cash_flow.capex_ttm'])],
    ['Free cash flow, 12 months', idr(f['fin.cash_flow.free_cash_flow_ttm'])], ['Net debt', idr(f['fin.balance_sheet.net_debt'])],
    ['Net debt / EBITDA', times(f['fin.leverage.net_debt_to_ebitda'], 2)], ['Net debt / equity', times(f['fin.leverage.net_debt_to_equity'], 2)],
    ['Interest cover', times(f['fin.leverage.interest_coverage'], 1)], ['Current ratio', times(f['fin.liquidity.current_ratio'], 2)],
  ]);
  const divs = s.dividends || [];
  const metrics = (s.metrics || []).slice(0, 14).map((m) => `<tr><td>${esc(m.label)}</td><td class="n">${m.unit === 'pct' ? pct(m.value, 2, false) : m.unit === 'currency' ? idr(m.value) : num(m.value, Math.abs(m.value) < 100 ? 2 : 0)}</td></tr>`).join('');
  $('panel').innerHTML = `<div class="grid">
    ${card('Revenue and net profit, by quarter', 'IDR', failed(d, 'statements') + legend([[bank ? 'Interest income' : 'Revenue', v('--data')], ['Net profit to the parent', v('--ember')]])
      + groupedBars(qLabels, [{ name: 'Revenue', values: q.map((r) => r.revenue ?? null), color: v('--data') }, { name: 'Net profit', values: q.map((r) => r.net_income ?? null), color: v('--ember') }], { w: 760, h: 230, fmt: (x) => idr(x) }), 's7')}
    ${card(bank ? 'Return on equity and net margin' : 'Margins and return on equity', 'by reported period', failed(d, 'history')
      + legend(bank ? [['Return on equity', v('--data')], ['Net margin', v('--ember')]] : [['Gross', v('--data-light')], ['EBITDA', v('--data')], ['Net', v('--ember')], ['ROE', v('--gold')]]) + margins, 's5')}
    ${card('Profit and growth', `latest report ${esc(f['fin.period'] || '')}`, failed(d, 'snapshot') + income, 's4')}
    ${card(bank ? 'Bank health' : 'Cash and balance sheet', '', cash, 's4')}
    ${card('Dividends', 'per share, by ex-date', failed(d, 'dividends') + (divs.length ? barChart(divs.map((r) => ({ label: r.ex_date.slice(0, 7), value: r.dps })), { w: 420, h: 170, fmt: (x) => num(x, x < 10 ? 2 : 0) }) : '<div class="state">No dividends on record.</div>')
      + facts([['Yield, 12 months', pct(f['fin.dividend.yield_ttm_pct'], 1, false)], ['Payout, 12 months', pct(f['fin.dividend.payout_ttm_pct'], 0, false)], ['Years paid', num(f['fin.dividend.years_paid'])]]), 's4')}
    ${metrics ? card('Industry figures', esc((f['fin.industry_profile'] || '').replace(/_/g, ' ')), `<table><tbody>${metrics}</tbody></table>`, 's12') : ''}
  </div>`;
  attachHover($('panel'), { margins: (i) => `<b>${esc(periods[i])}</b>` + Object.entries(h).filter(([k]) => k.startsWith('profitability.')).map(([k, rows]) => `<br><b>${k.split('.')[1].replace('_pct', '').replace(/_/g, ' ')}</b> ${pct(rows.find((r) => r.period === periods[i])?.value, 1, false)}`).join('') });
}

// ---------------------------------------------------------------- Valuation
let peerSort = { key: 'market_cap', dir: -1 };
function renderValuation(d) {
  const f = d.facts, s = d.series;
  const na = f['val.not_applicable'] || {};
  const main = f['val.method_multiple'];
  const financial = f['val.method'] === 'pb_roe';
  const mainFmt = (x) => (main === 'pb' || main === 'ev_sales' ? times(x, 2) : times(x));
  const med = s.medians || {}, rank = f['val.peer_rank_pct'] || {};
  const name = (t) => companies.find((c) => c.ticker === t)?.name || t;
  const multiples = [
    ['EV / EBITDA', 'ev_ebitda', times], ['EV / EBIT', 'ev_ebit', times], ['EV / sales', 'ev_sales', (x) => times(x, 2)],
    ['P / E', 'pe', times], ['P / B', 'pb', (x) => times(x, 2)], ['P / sales', 'ps', (x) => times(x, 2)],
    ['P / free cash flow', 'pfcf', times], ['Earnings yield', 'earnings_yield_pct', (x) => pct(x, 1, false)], ['Free cash flow yield', 'fcf_yield_pct', (x) => pct(x, 1, false)],
    ['PEG', 'peg', (x) => times(x, 2)], ['Price / Graham number', 'price_to_graham', (x) => times(x, 2)],
  ];
  const ordered = [...multiples.filter((m) => m[1] === main), ...multiples.filter((m) => m[1] !== main)]; // this company's multiple first
  const multRows = ordered.map(([label, k, fm]) => {
    const val = f['val.' + k];
    const m = med[k];
    const vs = isNum(val) && isNum(m) && m ? (val / m - 1) * 100 : null;
    return `<tr class="${k === main ? 'self' : ''}"><td>${label}${k === main ? ' · main' : ''}</td><td class="n">${isNum(val) ? fm(val) : `<span class="muted">${esc(NA_REASON[na[k]] || na[k] || 'n/a')}</span>`}</td><td class="n">${isNum(m) ? fm(m) : '<span class="muted">n/a</span>'}</td><td class="n">${isNum(vs) ? pct(vs, 0) : ''}</td><td style="width:120px">${isNum(rank[k]) ? rangeBar(0, 100, rank[k], { loLabel: 'low', hiLabel: 'high' }) : ''}</td></tr>`;
  }).join('');
  const roeRows = financial ? [['ROE implied by P/B and P/E', pct(f['val.roe_implied_pct'], 1, false)], ['Peer median ROE', pct(f['val.roe_implied_peer_median_pct'], 1, false)]] : [];
  const methodCard = f['val.method']
    ? card('How this company is valued', esc(f['val.method_basis'] || ''),
      `<p class="prose"><b>${esc(f['val.method_label'])}.</b> ${esc(f['val.method_why'])}</p>`
      + (f['val.method_note'] ? `<div class="note">${esc(f['val.method_note'])}</div>` : '')
      + facts([[`${f['val.method_name']} now`, mainFmt(f['val.method_value'])], [`Peer median, ${plural(f['val.method_peer_count'] ?? 0, 'peer')}`, mainFmt(f['val.method_peer_median'])],
        ['Against the median', pct(f['val.method_vs_peers_pct'], 0)], ...roeRows]), 's12') : '';
  const mc = f['val.market_cap'], ev = f['val.enterprise_value'], gap = f['val.ev_minus_market_cap'];
  const maxBar = Math.max(mc || 0, ev || 0, (mc || 0) + Math.max(gap || 0, 0)) || 1;
  const bar = (label, x, color) => `<div style="display:grid;grid-template-columns:150px 1fr 90px;gap:10px;align-items:center;margin:8px 0"><span class="k" style="color:var(--ink-subtle)">${label}</span><div style="height:14px;border-radius:4px;background:${color};width:${Math.max(1, (Math.abs(x || 0) / maxBar) * 100)}%"></div><span class="v" style="font:600 13px var(--mono);text-align:right">${idr(x)}</span></div>`;
  const bridge = isNum(ev) ? bar('Market cap', mc, v('--data')) + bar(gap >= 0 ? 'Plus net debt and other' : 'Less net cash and other', Math.abs(gap), gap >= 0 ? v('--ember') : v('--teal')) + bar('Enterprise value', ev, v('--accent'))
    + `<div class="note">Enterprise value is what buying the whole business would cost: the shares plus the debt, less the cash.${main === 'ev_ebitda'
      ? ' EV / EBITDA compares that with cash earnings, so companies with different debt compare fairly.'
      : ` For this company the main multiple is ${esc(f['val.method_name'] || 'another one')}, not EV / EBITDA.`}</div>`
    : `<div class="state">Enterprise value is ${esc(NA_REASON[na.enterprise_value] || 'not available')}${financial ? `: loans, deposits and premiums are the business, not financing, so ${esc(f['val.method_label'])} is used instead.` : '.'}</div>${isNum(mc) ? bar('Market cap', mc, v('--data')) : ''}`;
  // Columns no peer has a figure for (EV for banks) are left out.
  const cols = [['ticker', 'Company'], ['market_cap', 'Market cap'], ['enterprise_value', 'EV'], ['ev_ebitda', 'EV/EBITDA'], ['ev_sales', 'EV/Sales'], ['pe', 'P/E'], ['pb', 'P/B'], ['roe_pct', 'ROE'], ['dividend_yield_pct', 'Yield'], ['revenue_yoy_pct', 'Revenue YoY']]
    .filter(([k], i) => !i || (k === 'ev_sales' ? main === 'ev_sales' : (s.peers || []).some((r) => isNum(r[k])))); // EV/Sales only when it is the main multiple
  const fmtCol = { market_cap: idr, enterprise_value: idr, ev_ebitda: times, ev_sales: (x) => times(x, 2), pe: times, pb: (x) => times(x, 2), roe_pct: (x) => pct(x, 1, false), dividend_yield_pct: (x) => pct(x, 1, false), revenue_yoy_pct: (x) => pct(x) };
  const peers = [...(s.peers || [])].sort((a, b) => {
    const x = a[peerSort.key], y = b[peerSort.key];
    if (peerSort.key === 'ticker') return peerSort.dir * x.localeCompare(y);
    return (x === null) - (y === null) || peerSort.dir * ((x ?? 0) - (y ?? 0));
  });
  const peerRows = peers.map((r) => `<tr class="${r.ticker === current ? 'self' : ''}"><td><b style="font-family:var(--mono)">${esc(r.ticker)}</b> <span class="muted">${esc(name(r.ticker)).slice(0, 34)}</span></td>${cols.slice(1).map(([k]) => `<td class="n ${k === 'revenue_yoy_pct' ? tone(r[k]) : ''}">${isNum(r[k]) ? fmtCol[k](r[k]) : '<span class="muted">n/a</span>'}</td>`).join('')}</tr>`).join('');
  const medRow = `<tr class="median"><td>Peer median</td>${cols.slice(1).map(([k]) => `<td class="n">${isNum(med[k]) ? fmtCol[k](med[k]) : ''}</td>`).join('')}</tr>`;
  const XNAME = { pb: 'P/B', ev_ebitda: 'EV/EBITDA', pe: 'P/E', ev_sales: 'EV/Sales' };
  const xKey = main && peers.some((p) => isNum(p[main])) ? main : 'pb'; // the company's own multiple against return on equity
  const pts = peers.filter((p) => isNum(p[xKey]) && isNum(p.roe_pct) && p[xKey] > 0 && p[xKey] < 60 && Math.abs(p.roe_pct) < 80).map((p) => ({ x: p[xKey], y: p.roe_pct, label: p.ticker, highlight: p.ticker === current }));
  const basis = d.peer_basis === 'theme' ? `theme: ${esc(bySlug.get(company.theme)?.name || company.theme)}` : `sub-industry: ${esc(company.sub_industry || '')}`;
  $('panel').innerHTML = `<div class="grid">
    ${methodCard}
    ${card('From market cap to enterprise value', `priced ${shortDate(f['val.as_of'] || d.fetched_at.slice(0, 10))} · report ${esc(f['val.period'] || '')}`, failed(d, 'valuation') + bridge, 's5')}
    ${card('Multiples against peers', `${f['val.peer_count'] ?? 0} peers by ${basis}`, `<div class="table-scroll"><table><thead><tr><th>Multiple</th><th class="n">${esc(current)}</th><th class="n">Peer median</th><th class="n">vs median</th><th>Rank among peers</th></tr></thead><tbody>${multRows}</tbody></table></div>`, 's7')}
    ${card('Peers', `${basis} · click a column to sort`, failed(d, 'peers', 'peer_snapshot', 'segments') + `<div class="table-scroll"><table id="peertable"><thead><tr>${cols.map(([k, l], i) => `<th class="sortable ${i ? 'n' : ''}" data-k="${k}">${l}${k === main ? ' · main' : ''}${peerSort.key === k ? (peerSort.dir < 0 ? ' ↓' : ' ↑') : ''}</th>`).join('')}</tr></thead><tbody>${peerRows}${medRow}</tbody></table></div>`, 's8')}
    ${card(`${XNAME[xKey]} against return on equity`, 'cheaper to the left, more profitable higher', scatter(pts, { w: 420, h: 320, xLabel: XNAME[xKey], yLabel: 'ROE %', fmtX: (x) => x.toFixed(1) + '×', fmtY: (x) => x.toFixed(0) + '%' }), 's4')}
  </div>`;
  $('peertable').querySelector('thead').onclick = (e) => {
    const k = e.target.closest('th')?.dataset.k;
    if (!k) return;
    peerSort = { key: k, dir: peerSort.key === k ? -peerSort.dir : k === 'ticker' ? 1 : -1 };
    renderValuation(d);
  };
}

// ---------------------------------------------------------------- Macro
function renderMacro(d) {
  const f = d.facts, s = d.series;
  const basisNote = f['macro.basis'] === 'theme' ? `Drivers chosen for the Arthara theme <b>${esc(f['macro.theme'])}</b>.`
    : themesAvailable ? `${esc(company.ticker)} is not in an Arthara theme, so the drivers follow its industry, <b>${esc(f['macro.theme'])}</b>.`
      : `Drivers follow the industry, <b>${esc(f['macro.theme'])}</b>. Theme data needs the Analyst plan.`;
  const cards = (s.drivers || []).map((dr, n) => {
    const key = `macro.${dr.id}`;
    const level = dr.unit === 'pct' || dr.unit === 'bps';
    const chg = (x) => (level ? (dr.unit === 'bps' ? signed(x, Math.abs(x).toFixed(0) + ' bps') : pp(x)) : pct(x));
    // The stock drawn faintly behind, scaled to the driver's range: compare shapes, not levels.
    const vals = dr.rows.map((r) => r.value);
    const lo = Math.min(...vals), hi = Math.max(...vals);
    let j = 0;
    const stockAt = dr.rows.map((r) => { while (j + 1 < dr.stock.length && dr.stock[j + 1].date <= r.date) j++; return dr.stock[j]?.date <= r.date ? dr.stock[j].value : null; });
    const sv = stockAt.filter(isNum), slo = Math.min(...sv), shi = Math.max(...sv);
    const scaled = stockAt.map((x) => (isNum(x) && shi > slo ? lo + ((x - slo) / (shi - slo)) * (hi - lo) : null));
    const corr = dr.corr;
    const word = !isNum(corr) ? 'not enough overlap to measure' : Math.abs(corr) < 0.15 ? 'barely moved together' : corr > 0 ? (corr > 0.4 ? 'moved strongly together' : 'tended to move together') : (corr < -0.4 ? 'moved strongly against each other' : 'tended to move against each other');
    return card(dr.name, `${num(f[key + '.last'], Math.abs(f[key + '.last']) < 100 ? 2 : 0)} on ${shortDate(f[key + '.date'])}`,
      legend([[dr.name, v('--ember')], [`${company.ticker}, scaled`, v('--data-light')]])
      + lineChart({ id: `m${n}`, dates: dr.rows.map((r) => r.date), h: 170, w: 420, fmt: (x) => num(x, Math.abs(x) < 100 ? 2 : 0),
        lines: [{ values: scaled, color: v('--data-light'), width: 1.4 }, { values: vals, color: v('--ember'), width: 2, fill: true }] })
      + facts([['Change, 6 months', chg(f[key + '.change_6m'])], ['Change, 1 year', chg(f[key + '.change_1y'])]])
      + `<div class="corr"><b>${isNum(corr) ? (corr > 0 ? '+' : corr < 0 ? MINUS : '') + Math.abs(corr).toFixed(2) : 'n/a'}</b>${rangeBar(-1, 1, isNum(corr) ? corr : 0, { loLabel: '−1 opposite', hiLabel: 'together +1', color: v('--ember') })}</div>`
      + `<div class="note">Co-movement over ${esc(dr.corr_basis)}: ${word}. A measure of the past, not a cause.</div>`, 's4');
  }).join('');
  $('panel').innerHTML = `<div class="grid">
    ${card('What moves it from outside', esc(f['macro.basis'] === 'theme' ? 'by theme' : 'by industry'), `<p class="why">${esc(f['macro.why'] || '')}</p><div class="basis">${basisNote} Edit the tables in src/themes.js to change them.</div>`, 's12')}
    ${cards || card('Drivers', '', failed(d, ...Object.keys(d.errors || {})) || '<div class="state">No macro series found.</div>', 's12')}
    ${failed(d, ...Object.keys(d.errors || {}).filter((k) => k.startsWith('macro:')))}
  </div>`;
  const hov = {};
  (s.drivers || []).forEach((dr, n) => { hov[`m${n}`] = (i) => `<b>${shortDate(dr.rows[i].date)}</b><br>${num(dr.rows[i].value, Math.abs(dr.rows[i].value) < 100 ? 2 : 0)}`; });
  attachHover($('panel'), hov);
}

// ---------------------------------------------------------------- Company
function renderCompany(d) {
  const f = d.facts, s = d.series;
  const people = (list) => list.map((p) => `<tr><td>${esc(titleName(p.name))}</td><td>${esc(p.role)}${p.independent && !/independent/i.test(p.role) ? ' · independent' : ''}</td></tr>`).join('');
  const subs = (s.subsidiaries || []).map((x) => `<tr><td>${esc(titleName(x.name))}</td><td class="muted">${esc(x.business || '')}</td><td class="n">${pct(x.ownership_pct, 1, false)}</td></tr>`).join('');
  const events = [...(s.events || []).map((e) => [e.date, e.type.replace(/_/g, ' '), e.amount ? `${e.currency || ''} ${num(e.amount, e.amount < 10 ? 2 : 0)}` : e.ratio || '']),
    ...(s.actions || []).map((a) => [a.ex_date, a.type.replace(/_/g, ' ') + (a.status ? ` (${a.status})` : ''), a.ratio || ''])]
    .sort((a, b) => (b[0] || '').localeCompare(a[0] || '')).map(([dt, t, x]) => `<tr><td>${shortDate(dt)}</td><td>${esc(t)}</td><td class="n">${esc(x)}</td></tr>`).join('');
  $('panel').innerHTML = `<div class="grid">
    ${card('Business', 'from its filing, in Indonesian', `<p class="prose">${esc(s.description) || 'No description filed.'}</p>` + failed(d, 'profile'), 's8')}
    ${card('Listing', '', facts([['Listed', shortDate(f['co.listing_date'])], ['Board', esc(f['co.board'] || 'n/a')], ['IPO price', isNum(f['co.ipo_price']) ? `Rp${num(f['co.ipo_price'])}` : 'n/a'],
      ['IPO proceeds', idr(f['co.ipo_proceeds'])], ['IPO shares', num(f['co.ipo_shares'])], ['Underwriters', esc((s.underwriters || []).join(', ') || 'n/a')], ['Share registrar', esc(f['co.registrar'] || 'n/a')], ['Subsidiaries', num(f['co.subsidiary_count'])]])
      + `<div class="micro">Ultimate owners</div><p class="prose">${esc((f['co.beneficial_owners'] || []).map(titleName).join(', ') || 'Not reported')}</p>`
      + `<div class="micro">Index lists</div><div class="hero-tags">${(f['co.indexes'] || []).map((x) => `<span class="chip quiet">${esc(x)}</span>`).join('') || '<span class="muted">None</span>'}</div>`, 's4')}
    ${card('Board of directors', `${(s.directors || []).length} people`, `<table><tbody>${people(s.directors || []) || '<tr><td class="muted">Not reported</td></tr>'}</tbody></table>`, 's6')}
    ${card('Board of commissioners', `${(s.commissioners || []).length} people`, `<table><tbody>${people(s.commissioners || []) || '<tr><td class="muted">Not reported</td></tr>'}</tbody></table>`, 's6')}
    ${card('Main subsidiaries', `largest stakes, ${f['co.subsidiary_count'] ?? 0} in all`, `<div class="table-scroll"><table><thead><tr><th>Company</th><th>Business</th><th class="n">Owned</th></tr></thead><tbody>${subs || '<tr><td class="muted">None reported</td></tr>'}</tbody></table></div>`, 's7')}
    ${card('Calendar and corporate actions', 'recent and upcoming', failed(d, 'events', 'actions') + `<table><thead><tr><th>Date</th><th>Event</th><th class="n">Detail</th></tr></thead><tbody>${events || '<tr><td class="muted" colspan="3">Nothing in the window</td></tr>'}</tbody></table>`, 's5')}
  </div>`;
}

// ---------------------------------------------------------------- The view
function parseView(txt) {
  const out = { thesis: '', evidence: [], change: [], stance: '', confidence: '' };
  let part = null;
  for (const raw of txt.split('\n')) {
    const s = raw.trim().replace(/\*\*/g, '');
    const low = s.toLowerCase();
    if (low.startsWith('thesis:')) out.thesis = s.slice(7).trim();
    else if (low.startsWith('evidence')) part = 'evidence';
    else if (low.startsWith('what would change')) part = 'change';
    else if (low.startsWith('stance:')) out.stance = s.slice(7).trim();
    else if (low.startsWith('confidence:')) out.confidence = s.slice(11).trim();
    else if (/^[-•]/.test(s) && part) out[part].push(s.replace(/^[-•]\s*/, ''));
  }
  return out;
}
// A fact key the model cited, in [brackets] or (parentheses), shown in the accent so a reader can find it on the tabs
const cite = (s) => esc(s).replace(/[\[(]?\b((?:px|tech|sec|flow|own|fin|val|macro|co|sig)\.[A-Za-z0-9_.]*[A-Za-z0-9_])[\])]?/g, '<span class="key">$1</span>');
const views = new Map();

function renderView(state = views.get(current) || {}) {
  let body = `<div class="view-actions"><button class="btn primary" id="write" type="button">Write the view</button><button class="btn" id="copy" type="button">Copy the prompt for your own AI</button></div>
    <div class="note">The view reads every tab's facts (about 40 Arthara calls the first time, none for 10 minutes after) and an AI model writes from those facts only, in about 5 to 10 seconds.</div>`;
  if (state.loading) body += `<div class="loading">${state.slow ? 'Writing the view from the facts…' : 'Reading the eight tabs…'}</div>`;
  if (state.error) body += `<div class="state error">${esc(state.error)}</div>`;
  if (state.view) {
    const p = parseView(state.view);
    body += `<p class="thesis">${cite(p.thesis)}</p><div class="view-cols">
      <div><div class="micro">Evidence</div><ol class="view-list">${p.evidence.map((e) => `<li>${cite(e)}</li>`).join('')}</ol></div>
      <div><div class="micro">What would change my mind</div><ul class="view-list">${p.change.map((e) => `<li>${cite(e)}</li>`).join('')}</ul>
      <div style="height:12px"></div><span class="pill">${esc(p.stance || 'n/a')}</span><span class="pill plain">Confidence: ${esc(p.confidence || 'n/a')}</span></div></div>`;
    if (!p.thesis) body += `<pre class="prompt">${esc(state.view)}</pre>`;
  }
  if (state.prompt) body += `<div class="micro">Paste this into any AI agent</div><pre class="prompt">${esc(state.prompt)}</pre>`;
  if (state.timing) body += `<div class="note">Read the tabs in ${(state.timing.read_ms / 1000).toFixed(1)} s, wrote in ${(state.timing.write_ms / 1000).toFixed(1)} s${state.timing.tokens ? ` (${num(state.timing.tokens.prompt_tokens)} tokens in, ${num(state.timing.tokens.completion_tokens)} out)` : ''}.</div>`;
  $('panel').innerHTML = card('The view', `written from the facts only · ${state.as_of ? `as of ${shortDate(state.as_of)} · ` : ''}not investment advice`, body, 's12');
  $('write').onclick = writeView;
  $('copy').onclick = async () => {
    const r = await fetchView();
    const text = r.prompt ? `${r.system}\n\n${r.prompt}` : '';
    try { await navigator.clipboard.writeText(text); $('copy').textContent = 'Copied'; } catch { renderView({ ...state, prompt: text }); }
  };
}
const fetchView = async () => { const res = await fetch(`/api/view/${current}?${context()}`); return res.json(); };
async function writeView() {
  const t = current;
  views.set(t, { loading: true });
  renderView();
  const step = setTimeout(() => { if (views.get(t)?.loading) { views.set(t, { loading: true, slow: true }); if (current === t && tab === 'view') renderView(); } }, 2500);
  const body = await fetchView();
  clearTimeout(step);
  views.set(t, body.view ? { view: body.view, as_of: body.as_of, timing: body.timing } : { error: body.message || 'The view could not be written.', prompt: body.prompt ? `${body.system}\n\n${body.prompt}` : '' });
  if (current === t && tab === 'view') renderView();
}

// ---------------------------------------------------------------- Signals
const SCORE = { 1: ['+1', 'up', 'supports'], 0: ['0', '', 'neutral'], [-1]: [MINUS + '1', 'down', 'against'] };
const signalValue = (k, x) => (!isNum(x) ? esc(x ?? 'n/a') : k.endsWith('_pp') ? pp(x, 1) : k.endsWith('_pct') ? pct(x) : k.endsWith('foreign_net_20d') ? idr(x, true)
  : k.endsWith('rsi14') ? x.toFixed(1) : k.endsWith('days_10') ? `${x} of 10` : num(x, 1));

function renderSignals(d) {
  const f = d.facts, s = d.series;
  if (!s.scorecard) { $('panel').innerHTML = card('Signals', '', `<div class="state">${esc(f['sig.note'] || 'Not enough trading history.')}</div>` + failed(d, 'prices', 'ihsg')); return; }
  const score = f['sig.score'];
  const rows = s.scorecard.map((x) => {
    const [label, cls, word] = x.score === null ? ['n/a', 'muted', 'no data'] : SCORE[x.score];
    return `<tr><td class="muted">${esc(x.area)}</td><td>${esc(x.name)}</td><td class="n ${['pct', '_pp', 'net_20d', 'hist'].some((e) => x.key.endsWith(e)) ? tone(x.value) : ''}">${signalValue(x.key, x.value)}</td>`
      + `<td>${esc(x.reading)}</td><td class="n ${cls}" title="${word}"><b>${label}</b></td></tr>`;
  }).join('');
  const scorecard = card('Scorecard', `as of ${shortDate(f['sig.date'])} · fixed rules, computed by the server`,
    `<p class="lead"><span class="pill ${score > 0 ? '' : 'plain'}">Score ${score > 0 ? '+' : score < 0 ? MINUS : ''}${Math.abs(score)} of ${f['sig.score_of']}</span> ${esc(f['sig.reading'])}</p>`
    + `<div class="table-scroll"><table><thead><tr><th>Area</th><th>Signal</th><th class="n">Value</th><th>Reading</th><th class="n">Score</th></tr></thead><tbody>${rows}</tbody></table></div>`
    + `<div class="note">+1 supports owning the stock, ${MINUS}1 argues against it, 0 is neutral. The rules are in src/facts.js (buildSignals): change them by asking your coding agent.</div>`
    + failed(d, 'foreign', 'accum', 'peers'), 's8');

  const a = s.alpha || [];
  const alphaChart = a.length ? lineChart({ id: 'alpha', dates: a.map((x) => x.date), fmt: (x) => x.toFixed(0), refs: [{ value: 100 }], h: 200,
    lines: [{ values: a.map((x) => x.stock), color: v('--data'), width: 2 }, { values: a.map((x) => x.ihsg), color: v('--ember'), dash: '5 4' }] }) : '';
  const alpha = card('Against the market, 1 year', 'daily returns against the IHSG', legend([[current, v('--data')], ['IHSG', v('--ember')]]) + alphaChart + facts([
    ['Return, 1 year', pct(f['sig.return_1y_pct']), tone(f['sig.return_1y_pct'])],
    ['IHSG, same year', pct(f['sig.ihsg_return_1y_pct']), tone(f['sig.ihsg_return_1y_pct'])],
    ['Ahead of the IHSG by', pp(f['sig.excess_1y_pp'], 1), tone(f['sig.excess_1y_pp'])],
    ['Beta (how much it moves with the IHSG)', isNum(f['sig.beta_1y']) ? f['sig.beta_1y'].toFixed(2) : 'n/a'],
    ['Alpha (the return beta does not explain), a year', pct(f['sig.alpha_1y_pct']), tone(f['sig.alpha_1y_pct'])],
    ['Correlation with the IHSG', isNum(f['sig.correlation_1y']) ? f['sig.correlation_1y'].toFixed(2) : 'n/a'],
  ]), 's4');

  const cases = s.cases || [];
  const few = f['sig.setup_cases'] < 5;
  const strip = cases.length ? barChart(cases.map((x) => ({ value: x.excess_pp, label: '' })), { w: 1100, h: 150, signed: true, values: false })
    + `<div class="note">Each bar is one past time ${current} entered this setup: how far it was ahead of (green) or behind (red) the IHSG ${f['sig.setup_horizon_days']} trading days later, oldest first.</div>` : '';
  const history = card('Did this setup pay before?', `${f['sig.setup_horizon_days']} trading days ahead · history from ${shortDate(f['sig.history_from'])}`,
    `<p class="lead">Today ${current} is <b>${esc(f['sig.setup'] || 'n/a')}</b>, since ${shortDate(f['sig.setup_since'])}.</p>`
    + facts([
      ['Past times it entered this setup', String(f['sig.setup_cases'] ?? 'n/a')],
      ['Times it beat the IHSG in the next 20 trading days', isNum(f['sig.setup_beat_ihsg_pct']) ? `${f['sig.setup_beat_ihsg_pct']}%` : 'n/a'],
      ['Median lead over the IHSG', pp(f['sig.setup_median_excess_pp'], 1), tone(f['sig.setup_median_excess_pp'])],
      ['Median return', pct(f['sig.setup_median_return_pct']), tone(f['sig.setup_median_return_pct'])],
      ['On any day: beat the IHSG', isNum(f['sig.any_day_beat_ihsg_pct']) ? `${f['sig.any_day_beat_ihsg_pct']}%` : 'n/a'],
      ['On any day: median lead over the IHSG', pp(f['sig.any_day_median_excess_pp'], 1), tone(f['sig.any_day_median_excess_pp'])],
    ]) + strip
    + `<div class="note">${few ? '<b>Fewer than 5 past cases: too few to read anything into.</b> ' : ''}Compare the setup with "any day": an edge is the gap between them. Past results are a hint, not a promise, and a handful of cases can mislead.</div>`, 's12');

  $('panel').innerHTML = `<div class="grid">${scorecard}${alpha}${history}</div>`;
  attachHover($('panel'), { alpha: (k) => `<b>${shortDate(a[k].date)}</b><br>${current} ${num(a[k].stock, 1)}<br>IHSG ${num(a[k].ihsg, 1)}` });
}

// ---------------------------------------------------------------- tabs and loading
const RENDER = { overview: renderOverview, technicals: renderTechnicals, sector: renderSector, flow: renderFlow, financials: renderFinancials, valuation: renderValuation, macro: renderMacro, company: renderCompany, signals: renderSignals };

async function showTab(name, { push = true } = {}) {
  tab = TABS.includes(name) ? name : 'overview';
  document.querySelectorAll('#tabs [role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  if (push) history.replaceState(null, '', `?t=${current}#${tab}`);
  if (tab === 'view') return renderView();
  const t = current;
  if (!loaded.has(`${t}:${tab}`)) $('panel').innerHTML = skeleton();
  try {
    const d = await section(tab);
    if (current === t && tab === name) RENDER[tab](d);
  } catch (e) {
    if (current === t) $('panel').innerHTML = card('Could not load', '', `<div class="state error">${esc(e.message)}</div>`);
  }
}

async function load(ticker) {
  ticker = ticker.trim().toUpperCase();
  if (!ticker) return;
  const found = companies.find((c) => c.ticker === ticker);
  if (!found && companies.length) {
    $('hero').innerHTML = `<div class="state error">${esc(ticker)} is not a listed company. Search by name or code.</div>`;
    return;
  }
  current = ticker;
  company = found || { ticker, name: ticker, themes: [] };
  $('ticker').value = '';
  renderHero(null);
  renderRecent();
  // The overview fills the hero and the key figures, whichever tab is open.
  section('overview').then((d) => { if (current === ticker) { renderHero(d); remember(ticker); } }).catch((e) => {
    if (current === ticker) $('hero').innerHTML = `<div class="state error">Could not load ${esc(ticker)}: ${esc(e.message)}</div>`;
  });
  showTab(location.hash.slice(1) || tab);
}

// ---------------------------------------------------------------- recent tickers
const recentList = () => JSON.parse(localStorage.getItem('recent') || 'null') || STARTERS;
function remember(ticker) {
  localStorage.setItem('recent', JSON.stringify([ticker, ...recentList().filter((t) => t !== ticker)].slice(0, 8)));
  renderRecent();
}
function renderRecent() {
  $('recent').innerHTML = 'Recent' + recentList().map((t) => `<button class="chip" type="button" aria-pressed="${t === current}">${esc(t)}</button>`).join('');
}
$('recent').onclick = (e) => { if (e.target.classList.contains('chip')) { history.replaceState(null, '', `?t=${e.target.textContent}#${tab}`); load(e.target.textContent); } };

// ---------------------------------------------------------------- search: every listed company, by code, name or theme
let shown = [], active = -1;
const input = $('ticker'), box = $('results');

function matches(q) {
  q = q.trim().toUpperCase();
  if (!q) return companies;
  const rank = (c) => {
    const name = c.name.toUpperCase();
    if (c.ticker === q) return 0;
    if (c.ticker.startsWith(q)) return 1;
    if (name.startsWith(q) || name.includes(' ' + q)) return 2;
    const themeNames = (c.themes || []).map((s) => (bySlug.get(s)?.name || '').toUpperCase()).join(' ');
    if (c.ticker.includes(q) || name.includes(q) || (c.industry || '').toUpperCase().includes(q) || themeNames.includes(q)) return 3;
    return 9;
  };
  return companies.map((c) => [rank(c), c]).filter(([r]) => r < 9)
    .sort((a, b) => a[0] - b[0] || (b[1].board === 'main') - (a[1].board === 'main') || a[1].ticker.localeCompare(b[1].ticker)).slice(0, 80).map(([, c]) => c);
}
function openList(list, grouped) {
  shown = list;
  active = list.length && !grouped ? 0 : -1;
  if (!companies.length) box.innerHTML = '<li class="empty">Loading the list of companies…</li>';
  else if (!list.length) box.innerHTML = '<li class="empty">No company matches. Try a code such as BBRI, part of a name, or a theme such as coal.</li>';
  else {
    let html = '', group = '';
    list.forEach((c, i) => {
      if (grouped && c.sector !== group) { group = c.sector; html += `<li class="group" role="presentation">${esc(group || 'Other')}</li>`; }
      const th = c.theme ? ` · ${bySlug.get(c.theme)?.name || ''}` : '';
      html += `<li class="opt" role="option" id="opt-${i}" data-i="${i}" aria-selected="${i === active}"><b>${esc(c.ticker)}</b><span>${esc(c.name)}</span><small>${esc(c.sub_industry || c.industry || '')}${esc(th)}${c.status === 'suspended' ? ' · suspended' : ''}</small></li>`;
    });
    box.innerHTML = html;
  }
  box.hidden = false;
  input.setAttribute('aria-expanded', 'true');
}
function closeList() { box.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); }
function move(step) {
  if (!shown.length) return;
  active = (active + step + shown.length) % shown.length;
  box.querySelectorAll('.opt').forEach((o) => o.setAttribute('aria-selected', String(Number(o.dataset.i) === active)));
  const el = $(`opt-${active}`);
  el.scrollIntoView({ block: 'nearest' });
  input.setAttribute('aria-activedescendant', el.id);
}
function choose(c) { closeList(); input.blur(); history.replaceState(null, '', `?t=${c.ticker}#${tab}`); load(c.ticker); }
const browseAll = () => openList([...companies].sort((a, b) => (a.sector || '').localeCompare(b.sector || '') || a.ticker.localeCompare(b.ticker)), true);

input.addEventListener('input', () => (input.value.trim() ? openList(matches(input.value), false) : browseAll()));
input.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); box.hidden ? openList(matches(input.value), false) : move(1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
  else if (e.key === 'Escape') closeList();
  else if (e.key === 'Enter' && !box.hidden && active >= 0) { e.preventDefault(); choose(shown[active]); }
});
box.addEventListener('mousedown', (e) => { const opt = e.target.closest('.opt'); if (opt) { e.preventDefault(); choose(shown[Number(opt.dataset.i)]); } });
document.addEventListener('click', (e) => { if (!e.target.closest('.search') && e.target.id !== 'browse') closeList(); });
$('browse').onclick = () => { if (!box.hidden) return closeList(); input.focus(); browseAll(); };
$('pick').onsubmit = (e) => { e.preventDefault(); const best = matches(input.value)[0]; if (best && input.value.trim()) choose(best); };

$('tabs').addEventListener('click', (e) => { const b = e.target.closest('[role=tab]'); if (b) showTab(b.dataset.tab); });
$('tabs').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  const i = TABS.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : -1);
  const next = TABS[(i + TABS.length) % TABS.length];
  showTab(next);
  document.querySelector(`#tabs [data-tab="${next}"]`).focus();
});

window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h !== tab) showTab(h, { push: false }); });

// ---------------------------------------------------------------- start
const startTicker = (new URLSearchParams(location.search).get('t') || recentList()[0]).toUpperCase();
renderRecent();
fetch('/api/tickers').then((r) => r.json()).then((body) => {
  companies = body.tickers || [];
  themes = body.themes || [];
  themesAvailable = !!body.themes_available;
  themes.forEach((t) => bySlug.set(t.slug, t));
  $('browse').textContent = `All tickers (${companies.length})`;
  if (!box.hidden) input.value.trim() ? openList(matches(input.value), false) : browseAll();
}).catch(() => {}).finally(() => load(startTicker));
