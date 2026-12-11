// The desk page. It asks the Worker for one tab at a time and draws it; it never computes a fact and never sees the key.
// To add a tab: write its renderer below and add one line to TABS (see "How to add a tab" in AGENTS.md).
import { attachHover, barChart, esc, groupedBars, lineChart, v } from './charts.js';

const STARTERS = ['BBRI', 'ICBP', 'PTBA']; // shown under the search until you have your own recent tickers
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
const NA_REASON = { not_for_financials: 'not used for banks', negative: 'negative', capped: 'capped', not_applicable: 'not applicable' };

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

// ---------------------------------------------------------------- hero (from the overview)
function renderHero(d) {
  const f = d?.facts || {};
  const c = company;
  const themeChips = (c.themes || []).map((s) => `<span class="chip theme">${esc(bySlug.get(s)?.name || s)}</span>`).join('');
  const hasPx = isNum(f['px.last_close']);
  $('hero').innerHTML = `<div><div class="hero-code">${esc(c.ticker)} · IDX ${esc(c.board || '')} board</div>
      <h1 class="hero-name">${esc(c.name)}</h1>
      <div class="hero-tags"><span class="chip">${esc(c.sub_industry || c.industry || '')}</span><span class="chip quiet">${esc(c.sector || '')}</span>${c.status === 'suspended' ? '<span class="chip down">Suspended</span>' : ''}${themeChips}</div></div>
    <div class="hero-price">${hasPx ? `<div class="px">Rp${num(f['px.last_close'])}</div>
      <div class="chg ${tone(f['px.change_1d_pct'])}">${pct(f['px.change_1d_pct'], 2)} today</div>
      <div class="asof">Close on ${shortDate(f['px.last_date'])}</div>` : '<div class="skeleton" style="width:220px;height:34px"></div>'}</div>`;
}

// ---------------------------------------------------------------- Overview: the one worked example
// A renderer gets the tab's answer { facts, series, errors, calls } and paints #panel with cards in the 12-column .grid.
function renderOverview(d) {
  const f = d.facts, rows = d.series.prices;
  const chart = rows.length ? lineChart({
    id: 'price', dates: rows.map((r) => r.date), fmt: (x) => num(x),
    lines: [{ values: rows.map((r) => r.close), color: v('--data'), width: 2, fill: true }],
  }) : '<div class="state">No prices for this company.</div>';
  $('panel').innerHTML = `<div class="grid">
    ${card('Price, one year', `close to ${shortDate(f['px.last_date'])}`, legend([['Close', v('--data')]]) + chart + failed(d, 'prices'), 's8')}
    ${card('Last close', `as of ${shortDate(f['px.last_date'])}`, facts([
      ['Close', isNum(f['px.last_close']) ? 'Rp' + num(f['px.last_close']) : 'n/a'],
      ['Change on the day', pct(f['px.change_1d_pct'], 2), tone(f['px.change_1d_pct'])],
    ]) + '<p class="note">This is your canvas. Each prompt adds a tab.</p>', 's4')}
  </div>`;
  attachHover($('panel'), { price: (i) => `<b>${shortDate(rows[i].date)}</b><br>Close ${num(rows[i].close)}` });
}

// ---------------------------------------------------------------- Price: is it going somewhere?
function renderPrice(d) {
  const f = d.facts, rows = d.series.prices, asOf = `as of ${shortDate(f['px.last_date'])}`;
  const chart = rows.length ? lineChart({
    id: 'pricetab', dates: rows.map((r) => r.date), fmt: (x) => num(x),
    lines: [
      { values: rows.map((r) => r.close), color: v('--data'), width: 2, fill: true },
      { values: rows.map((r) => r.sma20), color: v('--ember'), width: 1.5 },
      { values: rows.map((r) => r.sma60), color: v('--teal'), width: 1.5 },
    ],
  }) : '<div class="state">No prices for this company.</div>';
  const vs = (k, len) => [`Against ${len}-day average`, pct(f[k], 1), tone(f[k])];
  $('panel').innerHTML = `<div class="grid">
    ${card('Price, one year', `close to ${shortDate(f['px.last_date'])}`, legend([['Close', v('--data')], ['20-day average', v('--ember')], ['60-day average', v('--teal')]]) + chart + failed(d, 'prices'), 's8')}
    ${card('Is it going somewhere?', asOf, facts([
      ['Last close', isNum(f['px.last_close']) ? 'Rp' + num(f['px.last_close']) : 'n/a'],
      ['Return, 1 month', pct(f['px.return_1m_pct'], 1), tone(f['px.return_1m_pct'])],
      ['Return, 6 months', pct(f['px.return_6m_pct'], 1), tone(f['px.return_6m_pct'])],
      ['Return, 1 year', pct(f['px.return_1y_pct'], 1), tone(f['px.return_1y_pct'])],
      vs('px.vs_sma20_pct', 20), vs('px.vs_sma60_pct', 60), vs('px.vs_sma200_pct', 200),
      ['Below 52-week high', pct(f['px.below_high_52w_pct'], 1), tone(f['px.below_high_52w_pct'])],
      ['Above 52-week low', pct(f['px.above_low_52w_pct'], 1), tone(f['px.above_low_52w_pct'])],
      ['RSI, 14 days', isNum(f['px.rsi14']) ? f['px.rsi14'].toFixed(1) : 'n/a'],
    ]), 's4')}
  </div>`;
  attachHover($('panel'), { pricetab: (i) => `<b>${shortDate(rows[i].date)}</b><br>Close ${num(rows[i].close)}<br>20-day ${num(rows[i].sma20)}<br>60-day ${num(rows[i].sma60)}` });
}

// ---------------------------------------------------------------- Flow & owners: who is buying, who owns it?
function renderFlow(d) {
  const f = d.facts, s = d.series;
  const fdate = `as of ${shortDate(f['flow.last_date'])}`;
  const bars = barChart((s.foreign || []).map((r, i, a) => ({ label: i % 5 === 0 || i === a.length - 1 ? shortDate(r.date).replace(/ 20\d\d$/, '') : '', value: r.net })),
    { signed: true, values: false, h: 220, w: 760, fmt: (x) => idr(x, true) });
  const brokerTable = (title, rows) => `<div class="micro">${esc(title)}</div><table><thead><tr><th>Broker</th><th class="n">Net value</th></tr></thead><tbody>${
    rows.map((r) => `<tr><td>${esc(r.code)} · ${esc(titleName(r.name))}</td><td class="n ${tone(r.net)}">${idr(r.net, true)}</td></tr>`).join('') || '<tr><td colspan="2">No rows.</td></tr>'}</tbody></table>`;
  const holderTable = `<table><thead><tr><th>Shareholder</th><th>Local or foreign</th><th class="n">Stake</th></tr></thead><tbody>${
    (s.holders || []).map((h) => `<tr><td>${esc(titleName(h.name))}</td><td>${h.residency === 'foreign' ? 'Foreign' : 'Local'}</td><td class="n">${pct(h.stake_pct, 2, false)}</td></tr>`).join('') || '<tr><td colspan="3">No holders of 1% or more.</td></tr>'}</tbody></table>`;
  $('panel').innerHTML = `<div class="grid">
    ${card('Foreign net buying, each day', fdate, bars + '<p class="note">Green: foreigners bought more than they sold that day. Red: they sold more.</p>' + failed(d, 'foreign'), 's8')}
    ${card('Foreign flow, 20 sessions', fdate, facts([
      ['Foreign net, 20 sessions', idr(f['flow.foreign_net_20d_idr'], true), tone(f['flow.foreign_net_20d_idr'])],
      ['Days foreigners bought more', isNum(f['flow.foreign_buy_days_20d']) ? `${f['flow.foreign_buy_days_20d']} of ${f['flow.sessions_20d']}` : 'n/a'],
    ]), 's4')}
    ${card('Brokers, 30 days', `to ${shortDate(f['brk.last_date'])}`, brokerTable('Bought the most', s.buyers || []) + brokerTable('Sold the most', s.sellers || []) + failed(d, 'brokers'), 's6')}
    ${card('Who owns it', `holders of 1% or more, ${shortDate(f['own.last_date'])}`, holderTable + failed(d, 'holders'), 's6')}
    ${card('Foreign share of the company', `as of ${shortDate(f['fshare.last_date'])}`, facts([
      ['Foreign share now', pct(f['fshare.now_pct'], 2, false)],
      [`Foreign share, ${shortDate(f['fshare.before_date'])}`, pct(f['fshare.before_pct'], 2, false)],
      ['Change', pp(f['fshare.change_pp']), tone(f['fshare.change_pp'])],
    ]) + failed(d, 'composition'), 's6')}
  </div>`;
}

// ---------------------------------------------------------------- Financials & value: is it earning its price?
function renderValue(d) {
  const f = d.facts, s = d.series;
  const y = f['val.yardstick'] || 'n/a';
  const cell = (x, reason) => (isNum(x) ? times(x, 2) : esc(NA_REASON[reason] || (reason ? reason : 'n/a')));
  const per = (k) => { const p = f[`fin.${k}_period`]; return p ? ` <span class="muted">${esc(p)}</span>` : ''; };
  const fin = (label, k, fmt, signedTone) => [label, `${fmt(f[`fin.${k}`])}${per(k)}`, signedTone ? tone(f[`fin.${k}`]) : ''];
  const valued = card('How this company is valued', f['val.period'] ? `${esc(f['val.period'])} financials, to ${shortDate(f['val.last_date'])}` : '', `
    <div class="cols2"><div>
      <p class="prose"><b>${esc(y)}</b> is the yardstick. ${esc(f['val.yardstick_why'] || '')}</p>
      ${f['val.template'] === 'property' || /net asset/.test(f['val.yardstick_why'] || '') ? '<p class="note">Net asset value is not available here, so price to book is the stand-in.</p>' : ''}
    </div><div>${facts([
      [`${y} now`, times(f['val.value'], 2)],
      [`Peer median ${y} (${f['val.peer_count'] ?? 0} peers)`, times(f['val.peer_median'], 2)],
      ['Gap to the peer median', pct(f['val.gap_pct'], 0)],
    ])}</div></div>` + failed(d, 'valuation'), 's12');
  const cols = [['pe', 'P/E', 'pe'], ['pb', 'P/B', 'pb'], ['ev_ebitda', 'EV/EBITDA', 'ev_ebitda_reason']].filter(([k]) => k !== { 'P/E': 'pe', 'P/B': 'pb', 'EV/EBITDA': 'ev_ebitda' }[y]);
  const peerRows = (s.peers || []).map((r) => `<tr class="${r.self ? 'self' : ''}"><td>${esc(r.ticker)}</td><td class="n">${cell(r.yardstick, r.reason)}</td>${cols.map(([k, , rk]) => `<td class="n">${cell(r[k], k === 'ev_ebitda' ? r.ev_ebitda_reason : null)}</td>`).join('')}</tr>`).join('');
  const peers = card('Against its peers', `${esc(f['val.period'] || '')} financials`, `<div class="table-scroll"><table><thead><tr><th>Company</th><th class="n">${esc(y)}</th>${cols.map(([, h]) => `<th class="n">${h}</th>`).join('')}</tr></thead><tbody>${peerRows || '<tr><td colspan="4">No peers.</td></tr>'}</tbody></table></div>`, 's6');
  const q = s.quarters || [];
  const bars = q.length ? legend([['Revenue', v('--data')], ['Net profit', v('--ember')]]) + (f['qtr.currency'] && f['qtr.currency'] !== 'IDR' ? `<p class="note">Reported in ${esc(f['qtr.currency'])}, not rupiah: bars show ${esc(f['qtr.currency'])} amounts.</p>` : '') + groupedBars(q.map((x) => x.period.replace(/^20/, '')), [
    { name: 'Revenue', values: q.map((x) => x.revenue ?? null), color: v('--data') }, { name: 'Net profit', values: q.map((x) => x.profit), color: v('--ember') }], { fmt: (x) => (f['qtr.currency'] && f['qtr.currency'] !== 'IDR' ? `${f['qtr.currency']} ${idr(x).slice(2)}` : idr(x)) }) : '<div class="state">No quarterly figures.</div>';
  const other = card('Quarters and key figures', `last quarter ${esc(f['qtr.last_period'] || 'n/a')}, to ${shortDate(f['qtr.last_date'])}`, bars + failed(d, 'income') + facts([
    fin('Return on equity', 'roe_pct', (x) => pct(x, 1, false)), fin('Net margin', 'net_margin_pct', (x) => pct(x, 1, false)),
    fin('Revenue growth', 'revenue_growth_pct', (x) => pct(x, 1), true), fin('Profit growth', 'profit_growth_pct', (x) => pct(x, 1), true),
    fin('Dividend yield', 'dividend_yield_pct', (x) => pct(x, 1, false)), fin('Net debt to equity', 'net_debt_to_equity', (x) => times(x, 2)),
  ]) + failed(d, 'snapshot'), 's6');
  $('panel').innerHTML = `<div class="grid">${valued}${peers}${other}</div>`;
}

// ---------------------------------------------------------------- Macro: what outside the company moves it?
function renderMacro(d) {
  const f = d.facts;
  const basis = { theme: 'its theme', industry: 'its industry', default: 'a general rule' }[f['macro.basis']] || 'its business';
  const intro = card('What moves it', `drivers chosen from ${basis}${f['macro.label'] ? `: ${esc(f['macro.label'])}` : ''}`,
    `<p class="prose">${esc(f['macro.why'] || 'No reason given.')}</p><p class="note">Correlation measures how closely the stock followed each series over the past year. It describes the past; it does not forecast.</p>`, 's12');
  const cards = (d.series.drivers || []).map((dr) => {
    const p = `macro.${dr.id}`;
    const money = dr.unit === 'pct' ? (x) => pct(x, 2, false) : (x) => num(x, Math.abs(x) < 100 ? 2 : 0);
    const change = f[`${p}.change_6m`];
    const unitLabel = f[`${p}.change_6m_unit`] === 'points' ? (isNum(change) ? pp(change).replace(' pp', ' points') : 'n/a') : pct(change, 1);
    const chart = lineChart({ id: `macro-${dr.id}`, dates: dr.dates, fmt: money, w: 440, h: 220, dateFmt: shortDate,
      lines: [{ values: dr.stock, color: v('--data-light'), width: 1.5 }, { values: dr.values, color: v('--data'), width: 2 }] });
    return card(dr.name, `to ${shortDate(f[`${p}.last_date`])}`, legend([[dr.name, v('--data')], [`${current} price, scaled`, v('--data-light')]]) + chart + facts([
      ['Latest', `${money(f[`${p}.last`])}`],
      ['Change over 6 months', unitLabel, tone(change)],
      [`Correlation, 1 year (${f[`${p}.correlation_basis`] || 'n/a'})`, isNum(f[`${p}.correlation_1y`]) ? signed(f[`${p}.correlation_1y`], Math.abs(f[`${p}.correlation_1y`]).toFixed(2)) : 'n/a'],
    ]) + failed(d, dr.id), 's4');
  });
  const fails = Object.keys(d.errors || {}).filter((k) => k !== 'prices' && !(d.series.drivers || []).some((x) => x.id === k)).map((k) => `<div class="state error">${esc(k)}: ${esc(d.errors[k].code)}: ${esc(d.errors[k].message)}</div>`).join('');
  $('panel').innerHTML = `<div class="grid">${intro}${cards.join('')}${fails ? card('Not loaded', '', fails, 's12') : ''}</div>`;
  attachHover($('panel'), Object.fromEntries((d.series.drivers || []).map((dr) => [`macro-${dr.id}`, (i) => `<b>${shortDate(dr.dates[i])}</b><br>${esc(dr.name)} ${num(dr.values[i], 2)}`])));
}

// ---------------------------------------------------------------- The view: AI writes, from the facts only
const views = new Map(); // ticker -> answer
function viewHtml(d) {
  // The text, with every [fact key] followed by its number and date; a key that is not in the facts is marked.
  const body = esc(d.text).replace(/\*\*/g, '').replace(/\[([^\]\n]+)\]/g, (all, inner) => inner.split(/[,;\s]+/).filter(Boolean).map((k) => {
    const c = d.cited[k];
    return c?.ok ? `<span class="pill plain" title="${esc(k)}${c.date ? `, as of ${esc(c.date)}` : ''}"><code>${esc(k)}</code>&nbsp;${esc(c.value)}</span>`
      : `<span class="pill down" title="This key is not in the facts"><code>${esc(k)}</code>&nbsp;not in the facts</span>`;
  }).join(' '));
  return body.replace(/\n/g, '<br>');
}
async function openView() {
  const ticker = current;
  const key = ticker;
  if (!views.has(key)) $('panel').innerHTML = card('The view', 'written from the desk\'s facts', '<p class="note">Reading the facts of every tab and writing the view. This takes about 20 seconds.</p><div class="skeleton" style="margin:10px 0"></div>'+ '<div class="skeleton" style="margin:10px 0"></div><div class="skeleton" style="margin:10px 0"></div>', 's12');
  try {
    if (!views.has(key)) {
      const res = await fetch(`/api/view/${ticker}?${context()}`);
      const d = await res.json();
      if (!res.ok) throw new Error(d.message || d.error);
      views.set(key, d);
    }
    if (current !== ticker || tab !== 'view') return;
    const d = views.get(key);
    const bad = d.invalid_keys || [];
    $('panel').innerHTML = `<div class="grid">${card('The view', `written ${shortDate(d.written_at.slice(0, 10))} from ${d.facts_used} facts`,
      `<p>${d.stance ? `<span class="pill">Stance: ${esc(d.stance)}</span>` : ''}${d.confidence ? `<span class="pill plain">Confidence: ${esc(d.confidence)}</span>` : ''}${d.cited_count === 0 ? '<span class="pill down">No fact keys cited</span>' : ''}${bad.length ? `<span class="pill down">${bad.length} cited key${bad.length === 1 ? '' : 's'} not in the facts</span>` : ''}</p>
       <div class="prose">${viewHtml(d)}</div>
       <p class="note">Every number is a fact computed by the desk, cited by its key and date. The model only writes the words. Not investment advice.</p>`, 's12')}</div>`;
  } catch (e) {
    if (current === ticker && tab === 'view') $('panel').innerHTML = card('The view', '', `<div class="state error">${esc(e.message)}</div>`, 's12');
  }
}

// ---------------------------------------------------------------- tabs and loading
// The tab bar is built from this list. `render(d)` draws the tab from /api/desk/:ticker/:id. A tab with its own route
// (such as an AI view) gives `open()` instead and paints #panel itself.
const TABS = [
  { id: 'overview', label: 'Overview', render: renderOverview },
  { id: 'price', label: 'Price', render: renderPrice },
  { id: 'flow', label: 'Flow & owners', render: renderFlow },
  { id: 'value', label: 'Financials & value', render: renderValue },
  { id: 'macro', label: 'Macro', render: renderMacro },
  { id: 'view', label: 'The view', open: openView },
];
const tabById = (id) => TABS.find((t) => t.id === id) || TABS[0];
$('tabs').innerHTML = TABS.map((t) => `<button role="tab" data-tab="${esc(t.id)}">${esc(t.label)}</button>`).join('');

async function showTab(name, { push = true } = {}) {
  const t = tabById(name);
  tab = t.id;
  document.querySelectorAll('#tabs [role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  if (push) history.replaceState(null, '', `?t=${current}#${tab}`);
  if (t.open) return t.open();
  const ticker = current;
  if (!loaded.has(`${ticker}:${tab}`)) $('panel').innerHTML = skeleton();
  try {
    const d = await section(tab);
    if (current === ticker && tab === t.id) t.render(d);
  } catch (e) {
    if (current === ticker) $('panel').innerHTML = card('Could not load', '', `<div class="state error">${esc(e.message)}</div>`);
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
  // The overview fills the hero, whichever tab is open.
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
  const i = TABS.findIndex((t) => t.id === tab) + (e.key === 'ArrowRight' ? 1 : -1);
  const next = TABS[(i + TABS.length) % TABS.length].id;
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
