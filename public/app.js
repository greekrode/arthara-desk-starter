// The desk page: asks the Worker for one ticker's facts and draws the five panels and the view.
// It never computes a fact itself and never sees the Arthara key; it only formats and draws what /api/desk returns.

const STARTERS = ['BBRI', 'ICBP', 'PTBA']; // shown under the search until you have your own recent tickers
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// ---------------------------------------------------------------- numbers
const MINUS = '\u2212';
const signed = (v, s) => (v > 0 ? '+' : v < 0 ? MINUS : '') + s;
function idr(v, sign = true) {
  if (v === null || v === undefined) return 'n/a';
  const a = Math.abs(v);
  const [d, u] = a >= 1e12 ? [1e12, 'T'] : a >= 1e9 ? [1e9, 'B'] : a >= 1e6 ? [1e6, 'M'] : [1, ''];
  const q = a / d;
  const body = 'Rp' + (u ? q.toFixed(q < 10 ? 2 : q < 100 ? 1 : 0) + u : Math.round(a).toLocaleString('en-US'));
  return sign ? signed(v, body) : (v < 0 ? MINUS : '') + body;
}
const pct = (v, d = 1, sign = true) => (v === null || v === undefined || typeof v !== 'number' ? (v ?? 'n/a') : sign ? signed(v, Math.abs(v).toFixed(d) + '%') : v.toFixed(d) + '%');
const times = (v, d = 1) => (v === null || v === undefined ? 'n/a' : v.toFixed(d) + '\u00d7');
const num = (v, d = 0) => (v === null || v === undefined ? 'n/a' : (v < 0 ? MINUS : '') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
const tone = (v) => (typeof v !== 'number' || !v ? '' : v > 0 ? 'up' : 'down');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
// Holder names arrive in capitals; keep short company forms as they are
const titleName = (s) => s.split(' ').map((w) => (['PT', 'TBK', 'DJS', 'BPJS'].includes(w) ? w : w.charAt(0) + w.slice(1).toLowerCase())).join(' ');
const shortDate = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

// ---------------------------------------------------------------- charts (plain SVG, styled by style.css)
// Colours are CSS variables from style.css, applied with style= so they work whenever the stylesheet arrives
const css = (name) => `var(${name})`;

let gradients = 0;
function lineChart(rows, { w = 640, h = 200, color = css('--data'), label = (v) => num(v) } = {}) {
  if (rows.length < 2) return '<div class="state">Not enough data to draw.</div>';
  const vals = rows.map((r) => r.value);
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
  const L = 56, R = 8, T = 10, B = 22;
  const x = (i) => L + ((w - L - R) * i) / (rows.length - 1);
  const y = (v) => T + (h - T - B) * (1 - (v - lo) / span);
  const d = rows.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r.value).toFixed(1)}`).join('');
  const area = `${d}L${x(rows.length - 1)},${h - B}L${L},${h - B}Z`;
  const gid = `fade${++gradients}`;
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Line chart from ${rows[0].date} to ${rows.at(-1).date}">
    <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:${color};stop-opacity:.18"/><stop offset="1" style="stop-color:${color};stop-opacity:0"/></linearGradient></defs>
    <line x1="${L}" x2="${w - R}" y1="${h - B}" y2="${h - B}" style="stroke:${css('--edge-strong')}"/>
    <path d="${area}" fill="url(#${gid})"/><path d="${d}" fill="none" style="stroke:${color}" stroke-width="2" stroke-linejoin="round"/>
    <text x="${L - 6}" y="${y(hi) + 4}" text-anchor="end">${label(hi)}</text><text x="${L - 6}" y="${y(lo) + 4}" text-anchor="end">${label(lo)}</text>
    <text x="${L}" y="${h - 4}">${shortDate(rows[0].date)}</text><text x="${w - R}" y="${h - 4}" text-anchor="end">${shortDate(rows.at(-1).date)}</text>
  </svg>`;
}

function barChart(items, { w = 560, h = 180, signedBars = false, color = css('--data'), fmt = (v) => num(v), values = true } = {}) {
  if (!items.length) return '<div class="state">No rows.</div>';
  const vals = items.map((i) => i.value || 0);
  const top = Math.max(0, ...vals), bot = Math.max(0, ...vals.map((v) => -v)), span = top + bot || 1;
  const T = values ? 18 : 6, B = (items.some((i) => i.label) ? 22 : 6) + (values && bot ? 16 : 0), plot = h - T - B;
  const zero = T + (plot * top) / span;
  const slot = w / items.length, bw = Math.min(slot * 0.62, 48);
  const bars = items.map((it, i) => {
    const v = it.value || 0, bh = Math.max((plot * Math.abs(v)) / span, 1.5), bx = i * slot + (slot - bw) / 2;
    const fill = signedBars ? (v >= 0 ? css('--up') : css('--down')) : it.color || color;
    const by = v >= 0 ? zero - bh : zero;
    const vt = values ? `<text x="${bx + bw / 2}" y="${v >= 0 ? by - 4 : by + bh + 12}" text-anchor="middle">${fmt(v)}</text>` : '';
    const lt = it.label ? `<text x="${bx + bw / 2}" y="${h - 4}" text-anchor="middle">${esc(it.label)}</text>` : '';
    return `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" style="fill:${fill}"><title>${esc(it.label || it.date || '')} ${fmt(v)}</title></rect>${vt}${lt}`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Bar chart">${bars}<line x1="0" x2="${w}" y1="${zero}" y2="${zero}" style="stroke:${css('--edge-strong')}"/></svg>`;
}

// ---------------------------------------------------------------- panels
const card = (title, sub, body) => `<div class="card-head"><h2 class="card-title">${esc(title)}</h2><span class="card-sub">${sub || ''}</span></div><div class="card-body">${body}</div>`;
const facts = (rows) => `<ul class="facts">${rows.map(([k, v, t]) => `<li><span class="k">${esc(k)}</span><span class="v ${t || ''}">${v}</span></li>`).join('')}</ul>`;
const failed = (d, ...names) => names.map((n) => d.errors?.[n]).filter(Boolean).map((e) => `<div class="state error">${esc(e.code)}: ${esc(e.message)}</div>`).join('');

function renderKpis(d, stance) {
  const f = d.facts;
  const k = [
    ['Last close', 'Rp' + num(f['trend.last_close'])],
    ['Return, 1 month', pct(f['trend.return_1m_pct']), tone(f['trend.return_1m_pct'])],
    ['Foreign net, 20 sessions', idr(f['flow.foreign_net_20d']), tone(f['flow.foreign_net_20d'])],
    ['Price to earnings', times(f['fin.valuation.pe'])],
    ['Return on equity', pct(f['fin.profitability.roe_pct'], 1, false)],
    ['Stance', stance || 'write the view', '', true],
  ];
  $('kpis').innerHTML = k.map(([l, v, t, word]) => `<div class="kpi"><div class="kpi-label">${l}</div><div class="kpi-value ${word ? 'word' : ''} ${t || ''}">${v}</div></div>`).join('');
}

function renderTrend(d) {
  const f = d.facts;
  $('trend').innerHTML = card('Trend', `Is the price going somewhere? · as of ${shortDate(f['trend.last_date'])}`,
    lineChart(d.series.closes, { label: (v) => num(v) }) + '<div style="height:12px"></div>' + facts([
      ['Against the 20-session average', pct(f['trend.vs_ma20_pct']), tone(f['trend.vs_ma20_pct'])],
      ['Against the 60-session average', pct(f['trend.vs_ma60_pct']), tone(f['trend.vs_ma60_pct'])],
      ['From the 6-month high', pct(f['trend.from_6m_high_pct']), tone(f['trend.from_6m_high_pct'])],
      ['Return, 6 months', pct(f['trend.return_6m_pct']), tone(f['trend.return_6m_pct'])],
    ]));
}

function renderFlow(d) {
  const f = d.facts;
  const brokers = [...(f['flow.top_buyers'] || []), ...(f['flow.top_sellers'] || []).slice().reverse()].map((r) => ({ label: r.broker, value: r.net_value }));
  const foreign = (d.series.foreign || []).map((r) => ({ date: r.date, value: r.value }));
  $('flow').innerHTML = card('Flow', `Who is buying and selling? · 30 days, ${esc(f['flow.basis'] || '')}`,
    failed(d, 'brokers', 'foreign') +
    '<div class="micro">Net value by broker</div>' + barChart(brokers, { signedBars: true, fmt: (v) => idr(v).replace('Rp', ''), w: 520, h: 190 }) +
    '<div class="micro">Foreign net, each session</div>' + barChart(foreign, { signedBars: true, values: false, w: 520, h: 70 }) +
    facts([
      ['Foreign net, 20 sessions', idr(f['flow.foreign_net_20d']), tone(f['flow.foreign_net_20d'])],
      ['Top-5 accumulation, last session', pct(f['flow.top5_accum_pct_last']), tone(f['flow.top5_accum_pct_last'])],
    ]));
}

function renderOwnership(d) {
  const f = d.facts;
  const rows = (f['own.holders_1pct'] || []).map((h) => `<tr><td>${esc(titleName(h.name))}</td><td class="n">${pct(h.stake_pct, 2, false)}</td></tr>`).join('');
  $('ownership').innerHTML = card('Ownership', `Who owns it? · KSEI, ${f['own.foreign_pct_date'] ? shortDate(f['own.foreign_pct_date']) : ''}`,
    failed(d, 'holders', 'composition') +
    `<table><thead><tr><th>Holders of 1% or more</th><th class="n">Stake</th></tr></thead><tbody>${rows || '<tr><td class="muted">None reported</td><td></td></tr>'}</tbody></table>` +
    '<div class="micro">Foreign share of issued shares</div>' + lineChart(d.series.foreignShare || [], { w: 400, h: 120, label: (v) => v.toFixed(1) + '%' }) +
    facts([
      ['Change, 3 months', f['own.foreign_change_3m_pp'] === undefined ? 'n/a' : signed(f['own.foreign_change_3m_pp'], Math.abs(f['own.foreign_change_3m_pp']).toFixed(2) + ' pp'), tone(f['own.foreign_change_3m_pp'])],
      ['Insider trades, 12 months', `${plural(f['own.insider_buys_12m'] ?? 0, 'buy')}, ${plural(f['own.insider_sells_12m'] ?? 0, 'sell')}`],
    ]));
}

function renderFinancials(d) {
  const f = d.facts;
  const bank = f['fin.bank.nim_pct'] !== null && f['fin.bank.nim_pct'] !== undefined;
  const rows = [
    ['Price to earnings', times(f['fin.valuation.pe'])],
    ['Price to book', times(f['fin.valuation.pb'], 2)],
    ['Return on equity', pct(f['fin.profitability.roe_pct'], 1, false)],
    ['Net income, year on year', pct(f['fin.growth.net_income_yoy_pct']), tone(f['fin.growth.net_income_yoy_pct'])],
    ['Dividend yield, 12 months', pct(f['fin.dividend.yield_ttm_pct'], 1, false)],
    ...(bank
      ? [['Net interest margin', pct(f['fin.bank.nim_pct'], 2, false)], ['Loan growth', pct(f['fin.bank.loan_growth_pct']), tone(f['fin.bank.loan_growth_pct'])]]
      : [['Revenue, year on year', pct(f['fin.growth.revenue_yoy_pct']), tone(f['fin.growth.revenue_yoy_pct'])], ['Net debt to equity', times(f['fin.leverage.net_debt_to_equity'], 2)]]),
  ];
  const q = f['fin.quarters'] || [];
  $('financials').innerHTML = card('Financials', `Is it earning its price? · to ${esc(f['fin.period'] || '')}`,
    failed(d, 'snapshot', 'statements') + facts(rows) +
    '<div class="micro">Net income to the parent, by quarter</div>' +
    barChart(q.map((r) => ({ label: r.period.replace('20', "'"), value: r.net_income })), { signedBars: true, fmt: (v) => idr(v, false).replace('Rp', ''), w: 520, h: 160 }));
}

function renderMacro(d) {
  const f = d.facts;
  const parts = (d.drivers || []).map((sid) => {
    const s = d.series.macro?.[sid];
    if (!s) return failed(d, 'macro:' + sid);
    const ch = f[`macro.${sid}.change_6m_pp`] ?? f[`macro.${sid}.change_6m_pct`];
    const chTxt = f[`macro.${sid}.change_6m_pp`] !== undefined ? signed(ch, Math.abs(ch).toFixed(2) + ' pp') : pct(ch);
    return `<div class="micro">${esc(s.name)}</div>${lineChart(s.rows, { w: 300, h: 110, color: css('--ember'), label: (v) => num(v, v < 100 ? 2 : 0) })}
      ${facts([[`${num(f[`macro.${sid}.last`], f[`macro.${sid}.last`] < 100 ? 2 : 0)} on ${shortDate(f[`macro.${sid}.date`])}`, chTxt + ' in 6 months']])}`;
  }).join('');
  $('macro').innerHTML = card('Macro', 'What moves it from outside?', parts || '<div class="state">No drivers set.</div>');
}

// ---------------------------------------------------------------- the view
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
// A fact key the model cited, in [brackets] or (parentheses), shown in the accent so a reader can find it above
const cite = (s) => esc(s).replace(/[\[(]((?:trend|flow|own|fin|macro)\.[A-Za-z0-9_.,\s]+?)[\])]/g, '<span class="key">$1</span>');

function renderViewCard(d, state = {}) {
  let body = `<div class="view-actions"><button class="btn primary" id="write">Write the view</button><button class="btn" id="copy">Copy the prompt for your own AI</button></div>`;
  if (state.loading) body += '<div class="loading">Writing from the facts above…</div>';
  if (state.error) body += `<div class="state error">${esc(state.error)}</div>`;
  if (state.view) {
    const v = parseView(state.view);
    body += `<div style="height:16px"></div><p class="thesis">${cite(v.thesis)}</p><div class="view-cols">
      <div><div class="micro">Evidence</div><ol class="view-list">${v.evidence.map((e) => `<li>${cite(e)}</li>`).join('')}</ol></div>
      <div><div class="micro">What would change my mind</div><ul class="view-list">${v.change.map((e) => `<li>${cite(e)}</li>`).join('')}</ul>
      <div style="height:12px"></div><span class="pill">${esc(v.stance || 'n/a')}</span><span class="pill plain">Confidence: ${esc(v.confidence || 'n/a')}</span></div></div>`;
    if (!v.thesis) body += `<pre class="prompt">${esc(state.view)}</pre>`;
  }
  if (state.prompt) body += `<div class="micro">Paste this into any AI agent</div><pre class="prompt">${esc(state.prompt)}</pre>`;
  $('view').innerHTML = card('The view', `Written from the facts only · as of ${shortDate(d.as_of)} · not investment advice`, body);
  $('write').onclick = () => writeView(d);
  $('copy').onclick = async () => {
    const text = `${d.system}\n\n${d.prompt}`;
    try { await navigator.clipboard.writeText(text); $('copy').textContent = 'Copied'; } catch { renderViewCard(d, { ...state, prompt: text }); }
  };
}

async function writeView(d) {
  renderViewCard(d, { loading: true });
  const res = await fetch(`/api/view/${d.ticker}`);
  const body = await res.json();
  if (body.view) {
    renderViewCard(d, { view: body.view });
    renderKpis(d, parseView(body.view).stance);
  } else {
    renderViewCard(d, { error: body.message || 'The view could not be written.', prompt: body.prompt ? `${body.system}\n\n${body.prompt}` : '' });
  }
}

// ---------------------------------------------------------------- load
const PANELS = ['trend', 'flow', 'ownership', 'financials', 'macro', 'view'];
let current = '';

async function load(ticker) {
  ticker = ticker.trim().toUpperCase();
  if (!ticker) return;
  current = ticker;
  $('ticker').value = ''; // the search box stays a search box; the status line names the company
  history.replaceState(null, '', `?t=${ticker}`);
  $('refresh').disabled = true;
  $('status').textContent = `Loading ${ticker}…`;
  for (const id of PANELS) $(id).innerHTML = '<div class="loading">Loading…</div>';
  try {
    const res = await fetch(`/api/desk/${encodeURIComponent(ticker)}`);
    const d = await res.json();
    if (!res.ok) throw new Error(d.message || d.error);
    if (ticker !== current) return; // a newer choice is already loading
    remember(ticker);
    const c = d.company || {};
    const flag = c.status === 'suspended' ? ' · <span class="down">suspended</span>' : '';
    $('status').innerHTML = `<b>${esc(d.ticker)}</b> ${esc(c.name || '')} · ${esc(c.sub_industry || c.industry || '')}${flag} · data as of <b>${shortDate(d.as_of)}</b> · fetched ${new Date(d.fetched_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    renderKpis(d);
    renderTrend(d); renderFlow(d); renderOwnership(d); renderFinancials(d); renderMacro(d); renderViewCard(d);
    $('calls').querySelector('ul').innerHTML = d.calls.map((x) => `<li>${esc(x.path)} · as of ${esc(x.as_of ?? 'n/a')} · cost ${esc(x.cost ?? 'n/a')}</li>`).join('');
    $('calls').querySelector('summary').textContent = `Calls (${d.calls.length})`;
  } catch (e) {
    if (ticker !== current) return;
    $('status').textContent = `Could not load ${ticker}.`;
    $('kpis').innerHTML = '';
    $('trend').innerHTML = card(ticker, '', `<div class="state error">${esc(e.message)}</div>`);
    for (const id of PANELS.slice(1)) $(id).innerHTML = '';
  } finally {
    $('refresh').disabled = false;
  }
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
$('recent').onclick = (e) => { if (e.target.classList.contains('chip')) load(e.target.textContent); };

// ---------------------------------------------------------------- search: every listed company, by code or name
let companies = [];
let shown = [];
let active = -1;
const input = $('ticker');
const box = $('results');

function matches(q) {
  q = q.trim().toUpperCase();
  if (!q) return companies;
  const rank = (c) => {
    const name = c.name.toUpperCase();
    if (c.ticker === q) return 0;
    if (c.ticker.startsWith(q)) return 1;
    if (name.startsWith(q) || name.includes(' ' + q)) return 2;
    if (c.ticker.includes(q) || name.includes(q) || (c.industry || '').toUpperCase().includes(q)) return 3;
    return 9;
  };
  return companies.map((c) => [rank(c), c]).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0] || (b[1].board === 'main') - (a[1].board === 'main') || a[1].ticker.localeCompare(b[1].ticker)).slice(0, 80).map(([, c]) => c);
}

function openList(list, grouped) {
  shown = list;
  active = list.length && !grouped ? 0 : -1;
  if (!companies.length) box.innerHTML = '<li class="empty">Loading the list of companies…</li>';
  else if (!list.length) box.innerHTML = '<li class="empty">No company matches. Try a code such as BBRI or part of a name.</li>';
  else {
    let html = '';
    let group = '';
    list.forEach((c, i) => {
      if (grouped && c.sector !== group) { group = c.sector; html += `<li class="group" role="presentation">${esc(group || 'Other')}</li>`; }
      html += `<li class="opt" role="option" id="opt-${i}" data-i="${i}" aria-selected="${i === active}"><b>${esc(c.ticker)}</b><span>${esc(c.name)}</span><small>${esc(c.sub_industry || c.industry || '')}${c.status === 'suspended' ? ' · suspended' : ''}</small></li>`;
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
function choose(c) { closeList(); load(c.ticker); input.blur(); }
function browseAll() {
  const byGroup = [...companies].sort((a, b) => (a.sector || '').localeCompare(b.sector || '') || a.ticker.localeCompare(b.ticker));
  openList(byGroup, true);
}

input.addEventListener('input', () => (input.value.trim() ? openList(matches(input.value), false) : browseAll()));
input.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); box.hidden ? openList(matches(input.value), false) : move(1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
  else if (e.key === 'Escape') closeList();
  else if (e.key === 'Enter' && !box.hidden && active >= 0) { e.preventDefault(); choose(shown[active]); }
});
box.addEventListener('mousedown', (e) => {
  const opt = e.target.closest('.opt');
  if (opt) { e.preventDefault(); choose(shown[Number(opt.dataset.i)]); }
});
document.addEventListener('click', (e) => { if (!e.target.closest('.search') && e.target.id !== 'browse') closeList(); });
$('browse').onclick = () => { if (!box.hidden) return closeList(); input.focus(); browseAll(); };
$('browse').textContent = 'All tickers';
$('pick').onsubmit = (e) => {
  e.preventDefault();
  const best = matches(input.value)[0];
  closeList();
  load(!input.value.trim() ? current : best ? best.ticker : input.value); // an empty box reloads the current desk
};

fetch('/api/tickers').then((r) => r.json()).then((body) => {
  companies = body.tickers || [];
  $('browse').textContent = `All tickers (${companies.length})`;
  if (!box.hidden) input.value.trim() ? openList(matches(input.value), false) : browseAll();
}).catch(() => {});

current = (new URLSearchParams(location.search).get('t') || recentList()[0]).toUpperCase();
renderRecent();
load(current);
