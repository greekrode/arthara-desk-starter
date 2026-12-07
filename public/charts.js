// Plain SVG charts, no library. Colours are CSS variables from style.css, applied through style= so they work whenever
// the stylesheet arrives. Every chart takes a viewBox width close to the size it is drawn at, so its labels stay readable.

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const v = (name) => `var(${name})`;
let ids = 0;

const shortDate = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthYear = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });

function scale(values, pad = 0.04) {
  const xs = values.filter((x) => x !== null && x !== undefined && Number.isFinite(x));
  if (!xs.length) return [0, 1];
  let lo = Math.min(...xs), hi = Math.max(...xs);
  if (lo === hi) { lo -= 1; hi += 1; }
  const p = (hi - lo) * pad;
  return [lo - p, hi + p];
}

function path(values, x, y) {
  let d = '', open = false;
  values.forEach((val, i) => {
    if (val === null || val === undefined || !Number.isFinite(val)) { open = false; return; }
    d += `${open ? 'L' : 'M'}${x(i).toFixed(1)},${y(val).toFixed(1)}`;
    open = true;
  });
  return d;
}

/**
 * A line chart. lines: [{ values, color, width, dash, fill, label }]; band: { upper, lower } shaded; refs: [{ value, label }].
 * Returns markup with data attributes the page uses for its hover read-out.
 */
export function lineChart({ dates, lines, band, refs = [], w = 760, h = 260, fmt = (x) => x.toFixed(0), yRange, dateFmt, id }) {
  if (!dates?.length || dates.length < 2) return '<div class="state">Not enough data to draw.</div>';
  const L = 8, R = 56, T = 12, B = 24;
  const all = lines.flatMap((l) => l.values).concat(band ? [...band.upper, ...band.lower] : []).concat(refs.map((r) => r.value));
  const [lo, hi] = yRange || scale(all);
  const x = (i) => L + ((w - L - R) * i) / (dates.length - 1);
  const y = (val) => T + (h - T - B) * (1 - (val - lo) / (hi - lo));
  let svg = '';
  // Three quiet value ticks on the right, where the eye ends.
  for (const t of [lo + (hi - lo) * 0.1, (lo + hi) / 2, hi - (hi - lo) * 0.1]) {
    svg += `<line x1="${L}" x2="${w - R}" y1="${y(t)}" y2="${y(t)}" style="stroke:${v('--rule')}"/><text x="${w - R + 6}" y="${y(t) + 4}">${esc(fmt(t))}</text>`;
  }
  for (const r of refs) {
    svg += `<line x1="${L}" x2="${w - R}" y1="${y(r.value)}" y2="${y(r.value)}" style="stroke:${v('--edge-strong')}" stroke-dasharray="4 4"/>`
      + (r.label ? `<text x="${L + 4}" y="${y(r.value) - 4}">${esc(r.label)}</text>` : '');
  }
  if (band) {
    const up = band.upper.map((u, i) => [i, u]).filter(([, u]) => u !== null);
    const dn = band.lower.map((u, i) => [i, u]).filter(([, u]) => u !== null).reverse();
    if (up.length) svg += `<path d="M${up.map(([i, u]) => `${x(i).toFixed(1)},${y(u).toFixed(1)}`).join('L')}L${dn.map(([i, u]) => `${x(i).toFixed(1)},${y(u).toFixed(1)}`).join('L')}Z" style="fill:${v('--data')};fill-opacity:.08"/>`;
  }
  for (const l of lines) {
    const d = path(l.values, x, y);
    if (!d) continue;
    if (l.fill) {
      const gid = `g${++ids}`;
      const first = l.values.findIndex((q) => q !== null), lastI = l.values.length - 1;
      svg += `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:${l.color};stop-opacity:.16"/><stop offset="1" style="stop-color:${l.color};stop-opacity:0"/></linearGradient></defs>`
        + `<path d="${d}L${x(lastI)},${h - B}L${x(first)},${h - B}Z" fill="url(#${gid})"/>`;
    }
    svg += `<path d="${d}" fill="none" style="stroke:${l.color}" stroke-width="${l.width || 1.5}" ${l.dash ? `stroke-dasharray="${l.dash}"` : ''} stroke-linejoin="round" stroke-linecap="round"/>`;
  }
  const df = dateFmt || (dates.length > 300 ? monthYear : shortDate);
  for (const i of [0, Math.round((dates.length - 1) / 2), dates.length - 1]) {
    svg += `<text x="${x(i)}" y="${h - 6}" text-anchor="${i === 0 ? 'start' : i === dates.length - 1 ? 'end' : 'middle'}">${esc(df(dates[i]))}</text>`;
  }
  svg += `<line x1="${L}" x2="${w - R}" y1="${h - B}" y2="${h - B}" style="stroke:${v('--edge-strong')}"/>`;
  svg += `<line class="cursor" x1="0" x2="0" y1="${T}" y2="${h - B}" style="stroke:${v('--ink-faint')}" visibility="hidden"/>`;
  return `<div class="chart-wrap" data-chart="${id || ''}" data-l="${L}" data-r="${R}" data-w="${w}" data-n="${dates.length}">`
    + `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Chart from ${esc(dates[0])} to ${esc(dates[dates.length - 1])}">${svg}</svg><div class="tip" hidden></div></div>`;
}

/** Bars. items: [{ label, value, color }]; signed bars are green up and red down. */
export function barChart(items, { w = 520, h = 180, signed = false, color = v('--data'), fmt = (x) => x.toFixed(0), values = true, labelEvery = 1, inset = [0, 0] } = {}) {
  if (!items.length) return '<div class="state">No rows.</div>';
  const vals = items.map((i) => i.value || 0);
  const top = Math.max(0, ...vals), bot = Math.max(0, ...vals.map((x) => -x)), span = top + bot || 1;
  const T = values ? 18 : 6, B = (items.some((i) => i.label) ? 22 : 6) + (values && bot ? 16 : 0), plot = h - T - B;
  const zero = T + (plot * top) / span;
  const [IL, IR] = inset; // line up with a lineChart above: its plot starts at 8 and ends 56 from the right
  const slot = (w - IL - IR) / items.length, bw = Math.max(Math.min(slot * 0.64, 44), 1);
  let svg = '';
  items.forEach((it, i) => {
    const val = it.value || 0, bh = Math.max((plot * Math.abs(val)) / span, val ? 1.5 : 0), bx = IL + i * slot + (slot - bw) / 2;
    const fill = it.color || (signed ? (val >= 0 ? v('--up') : v('--down')) : color);
    const by = val >= 0 ? zero - bh : zero;
    svg += `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" style="fill:${fill}"><title>${esc(it.label || '')} ${esc(fmt(val))}</title></rect>`;
    if (values) svg += `<text x="${bx + bw / 2}" y="${val >= 0 ? by - 4 : by + bh + 12}" text-anchor="middle">${esc(fmt(val))}</text>`;
    if (it.label && i % labelEvery === 0) svg += `<text x="${bx + bw / 2}" y="${h - 4}" text-anchor="middle">${esc(it.label)}</text>`;
  });
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Bar chart">${svg}<line x1="${IL}" x2="${w - IR}" y1="${zero}" y2="${zero}" style="stroke:${v('--edge-strong')}"/></svg>`;
}

export const PLOT_INSET = [8, 56];

/** Bars side by side per label. series: [{ name, values, color }]. */
export function groupedBars(labels, series, { w = 620, h = 200, fmt = (x) => x.toFixed(0) } = {}) {
  const vals = series.flatMap((s) => s.values.map((x) => x || 0));
  const top = Math.max(0, ...vals), bot = Math.max(0, ...vals.map((x) => -x)), span = top + bot || 1;
  const T = 16, B = 22 + (bot ? 14 : 0), plot = h - T - B, zero = T + (plot * top) / span;
  const slot = w / labels.length, inner = slot * 0.74, bw = inner / series.length;
  let svg = '';
  labels.forEach((lab, i) => {
    series.forEach((s, j) => {
      const val = s.values[i];
      if (val === null || val === undefined) return;
      const bh = Math.max((plot * Math.abs(val)) / span, 1.5), bx = i * slot + (slot - inner) / 2 + j * bw;
      const by = val >= 0 ? zero - bh : zero;
      svg += `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${bh.toFixed(1)}" rx="2" style="fill:${s.color}"><title>${esc(s.name)} ${esc(lab)}: ${esc(fmt(val))}</title></rect>`;
    });
    svg += `<text x="${i * slot + slot / 2}" y="${h - 4}" text-anchor="middle">${esc(lab)}</text>`;
  });
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Grouped bars">${svg}<line x1="0" x2="${w}" y1="${zero}" y2="${zero}" style="stroke:${v('--edge-strong')}"/></svg>`;
}

/** Horizontal signed bars with their labels on the left, for returns and excess returns. */
export function hbars(items, { w = 420, row = 28, fmt = (x) => x.toFixed(1) } = {}) {
  const max = Math.max(...items.map((i) => Math.abs(i.value || 0)), 0.0001);
  const L = 120, R = 64, mid = L + (w - L - R) / 2, half = (w - L - R) / 2;
  let svg = '';
  items.forEach((it, i) => {
    const val = it.value, yy = i * row;
    svg += `<text x="0" y="${yy + row / 2 + 4}" class="lbl">${esc(it.label)}</text>`;
    if (val === null || val === undefined) { svg += `<text x="${mid}" y="${yy + row / 2 + 4}" text-anchor="middle">n/a</text>`; return; }
    const bw = (half * Math.abs(val)) / max;
    svg += `<rect x="${val >= 0 ? mid : mid - bw}" y="${yy + 7}" width="${Math.max(bw, 1.5)}" height="${row - 14}" rx="2" style="fill:${val >= 0 ? v('--up') : v('--down')}"/>`
      + `<text x="${w}" y="${yy + row / 2 + 4}" text-anchor="end" class="num ${val > 0 ? 'up' : val < 0 ? 'down' : ''}">${esc(fmt(val))}</text>`;
  });
  svg += `<line x1="${mid}" x2="${mid}" y1="0" y2="${items.length * row}" style="stroke:${v('--edge-strong')}"/>`;
  return `<svg class="chart" viewBox="0 0 ${w} ${items.length * row}" role="img" aria-label="Signed bars">${svg}</svg>`;
}

/** Where a value sits between a low and a high: the 52-week range, a correlation from -1 to 1. */
export function rangeBar(lo, hi, value, { loLabel, hiLabel, color = v('--accent') } = {}) {
  const pct = hi === lo ? 50 : Math.max(0, Math.min(100, ((value - lo) / (hi - lo)) * 100));
  return `<div class="range"><div class="range-track"><div class="range-dot" style="left:${pct}%;background:${color}"></div></div>`
    + `<div class="range-ends"><span>${esc(loLabel ?? lo)}</span><span>${esc(hiLabel ?? hi)}</span></div></div>`;
}

/** A scatter of peers: x and y values, the company highlighted. */
export function scatter(points, { w = 520, h = 300, xLabel, yLabel, fmtX = (x) => x.toFixed(1), fmtY = (x) => x.toFixed(1) } = {}) {
  const pts = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (pts.length < 2) return '<div class="state">Not enough peers with both figures.</div>';
  const L = 44, R = 12, T = 12, B = 34;
  const [x0, x1] = scale(pts.map((p) => p.x), 0.08), [y0, y1] = scale(pts.map((p) => p.y), 0.08);
  const x = (val) => L + ((w - L - R) * (val - x0)) / (x1 - x0), y = (val) => T + (h - T - B) * (1 - (val - y0) / (y1 - y0));
  let svg = `<line x1="${L}" x2="${w - R}" y1="${h - B}" y2="${h - B}" style="stroke:${v('--edge-strong')}"/><line x1="${L}" x2="${L}" y1="${T}" y2="${h - B}" style="stroke:${v('--edge-strong')}"/>`;
  svg += `<text x="${w - R}" y="${h - 6}" text-anchor="end">${esc(xLabel)}</text><text x="${L}" y="${h - B + 14}">${esc(fmtX(x0))}</text><text x="${w - R}" y="${h - B + 14}" text-anchor="end" dy="0">${esc(fmtX(x1))}</text>`;
  svg += `<text x="${L - 6}" y="${T + 10}" text-anchor="end">${esc(fmtY(y1))}</text><text x="${L - 6}" y="${h - B}" text-anchor="end">${esc(fmtY(y0))}</text><text x="${L + 6}" y="${T + 10}">${esc(yLabel)}</text>`;
  for (const p of [...pts].sort((a, b) => a.highlight - b.highlight)) {
    svg += `<circle cx="${x(p.x).toFixed(1)}" cy="${y(p.y).toFixed(1)}" r="${p.highlight ? 7 : 4.5}" style="fill:${p.highlight ? v('--accent') : v('--data-light')}"><title>${esc(p.label)}: ${esc(fmtX(p.x))}, ${esc(fmtY(p.y))}</title></circle>`;
    svg += `<text x="${x(p.x) + 8}" y="${y(p.y) + 4}" class="${p.highlight ? 'hl' : ''}">${esc(p.label)}</text>`;
  }
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Peer scatter">${svg}</svg>`;
}

/** Shows the date and the values under the pointer on a lineChart. */
export function attachHover(root, data) {
  for (const wrap of root.querySelectorAll('.chart-wrap[data-chart]')) {
    const d = data[wrap.dataset.chart];
    if (!d) continue;
    const svg = wrap.querySelector('svg'), tip = wrap.querySelector('.tip'), cursor = wrap.querySelector('.cursor');
    const L = +wrap.dataset.l, R = +wrap.dataset.r, W = +wrap.dataset.w, n = +wrap.dataset.n;
    const move = (e) => {
      const box = svg.getBoundingClientRect();
      const vx = ((e.clientX - box.left) / box.width) * W;
      const i = Math.max(0, Math.min(n - 1, Math.round(((vx - L) / (W - L - R)) * (n - 1))));
      const cx = L + ((W - L - R) * i) / (n - 1);
      cursor.setAttribute('x1', cx); cursor.setAttribute('x2', cx); cursor.setAttribute('visibility', 'visible');
      tip.innerHTML = d(i);
      tip.hidden = false;
      const px = (cx / W) * box.width;
      tip.style.left = `${Math.min(Math.max(px + 12, 0), box.width - tip.offsetWidth)}px`;
    };
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerleave', () => { tip.hidden = true; cursor.setAttribute('visibility', 'hidden'); });
  }
}

/**
 * A relative rotation map: strength ratio across, momentum up, the benchmark at 100 / 100, one quadrant per corner.
 * points: [{ label, x, y, tail: [{ x, y }] oldest first, highlight }]; labels: 'all' or a Set of labels to name.
 */
export function rotationMap(points, { w = 620, h = 420, labels = 'all' } = {}) {
  const pts = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (!pts.length) return '<div class="state">No rotation data.</div>';
  // Scaled to where the items are now, so one long tail does not squeeze the rest; tails are clipped to the frame.
  const dev = Math.max(0.6, ...pts.map((p) => Math.max(Math.abs(p.x - 100), Math.abs(p.y - 100)))) * 1.45;
  const L = 12, R = 12, T = 12, B = 28;
  const clampV = (val) => Math.min(100 + dev, Math.max(100 - dev, val));
  const x = (val) => L + ((w - L - R) * (clampV(val) - (100 - dev))) / (2 * dev), y = (val) => T + (h - T - B) * (1 - (clampV(val) - (100 - dev)) / (2 * dev));
  // Label placement: every dot and every label already drawn is an obstacle; a label tries the right of its dot,
  // then just above or below it, then the left, and is left out when none is free.
  const boxes = pts.map((p) => ({ x0: x(p.x) - 6, x1: x(p.x) + 6, y0: y(p.y) - 6, y1: y(p.y) + 6 }));
  const free = (b) => !boxes.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0);
  const place = (px, py, text) => {
    const wd = text.length * 6.6;
    for (const [dx, dy, end] of [[9, 4, false], [9, -8, false], [9, 16, false], [-9, 4, true], [-9, -8, true], [-9, 16, true]]) {
      const lx = end ? px + dx - wd : px + dx;
      const b = { x0: lx, x1: lx + wd, y0: py + dy - 11, y1: py + dy + 2 };
      if (b.x0 < L || b.x1 > w - R) continue;
      if (free(b)) { boxes.push(b); return { x: px + dx, y: py + dy, end }; }
    }
    return null;
  };
  const cx = x(100), cy = y(100);
  let svg = `<rect x="${cx}" y="${T}" width="${w - R - cx}" height="${cy - T}" style="fill:${v('--inset')}"/>`;
  svg += `<line x1="${L}" x2="${w - R}" y1="${cy}" y2="${cy}" style="stroke:${v('--edge-strong')}"/><line x1="${cx}" x2="${cx}" y1="${T}" y2="${h - B}" style="stroke:${v('--edge-strong')}"/>`;
  for (const [tx, ty, anchor, text] of [[w - R - 6, T + 16, 'end', 'LEADING'], [w - R - 6, h - B - 8, 'end', 'WEAKENING'], [L + 6, h - B - 8, 'start', 'LAGGING'], [L + 6, T + 16, 'start', 'IMPROVING']]) {
    svg += `<text x="${tx}" y="${ty}" text-anchor="${anchor}" style="letter-spacing:.08em">${text}</text>`;
  }
  svg += `<text x="${w - R}" y="${h - 8}" text-anchor="end">strength ratio →</text><text x="${L}" y="${h - 8}">↑ momentum</text>`;
  for (const p of [...pts].sort((a, b) => a.highlight - b.highlight)) {
    const color = p.highlight ? v('--accent') : v('--data');
    const path = [...(p.tail || []), p].filter((q) => Number.isFinite(q.x) && Number.isFinite(q.y));
    if (path.length > 1) {
      svg += `<polyline points="${path.map((q) => `${x(q.x).toFixed(1)},${y(q.y).toFixed(1)}`).join(' ')}" fill="none" style="stroke:${p.highlight ? v('--accent') : v('--data-light')}" stroke-width="${p.highlight ? 2 : 1.4}" stroke-linejoin="round"/>`;
      for (const q of path.slice(0, -1)) svg += `<circle cx="${x(q.x).toFixed(1)}" cy="${y(q.y).toFixed(1)}" r="2" style="fill:${p.highlight ? v('--accent') : v('--data-light')}"/>`;
    }
    svg += `<circle cx="${x(p.x).toFixed(1)}" cy="${y(p.y).toFixed(1)}" r="${p.highlight ? 7 : 4.5}" style="fill:${color}"><title>${esc(p.label)}: strength ${p.x.toFixed(2)}, momentum ${p.y.toFixed(2)}</title></circle>`;
  }
  // Labels last, the highlighted one first, so it always gets its place.
  for (const p of [...pts].sort((a, b) => b.highlight - a.highlight)) {
    if (!(labels === 'all' || labels.has(p.label) || p.highlight)) continue;
    const at = place(x(p.x), y(p.y), p.label) || (p.highlight ? { x: x(p.x) + 9, y: y(p.y) + 4, end: false } : null);
    if (at) svg += `<text x="${at.x}" y="${at.y}" text-anchor="${at.end ? 'end' : 'start'}" class="${p.highlight ? 'hl' : 'lbl'}">${esc(p.label)}</text>`;
  }
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Relative rotation map">${svg}</svg>`;
}
