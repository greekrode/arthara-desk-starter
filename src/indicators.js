// Technical indicators from daily bars. Pure functions: arrays in, arrays out, one value per bar (null until there is
// enough history). The standard definitions: simple and exponential averages, Wilder's RSI and ATR, MACD 12/26/9,
// Bollinger bands 20/2.

export function sma(xs, n) {
  const out = new Array(xs.length).fill(null);
  let s = 0;
  for (let i = 0; i < xs.length; i++) {
    s += xs[i];
    if (i >= n) s -= xs[i - n];
    if (i >= n - 1) out[i] = s / n;
  }
  return out;
}

export function ema(xs, n) {
  const out = new Array(xs.length).fill(null);
  if (xs.length < n) return out;
  const k = 2 / (n + 1);
  let e = xs.slice(0, n).reduce((a, b) => a + b, 0) / n; // seeded with the simple average of the first n
  out[n - 1] = e;
  for (let i = n; i < xs.length; i++) out[i] = e = xs[i] * k + e * (1 - k);
  return out;
}

/** Wilder's RSI: 0 to 100. */
export function rsi(closes, n = 14) {
  const out = new Array(closes.length).fill(null);
  if (closes.length <= n) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = closes[i] - closes[i - 1];
    gain += Math.max(d, 0);
    loss += Math.max(-d, 0);
  }
  gain /= n; loss /= n;
  const value = () => (loss === 0 ? 100 : 100 - 100 / (1 + gain / loss));
  out[n] = value();
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = value();
  }
  return out;
}

export function macd(closes, fast = 12, slow = 26, signal = 9) {
  const f = ema(closes, fast), s = ema(closes, slow);
  const line = closes.map((_, i) => (f[i] === null || s[i] === null ? null : f[i] - s[i]));
  const start = line.findIndex((v) => v !== null);
  const sig = new Array(closes.length).fill(null);
  if (start >= 0) ema(line.slice(start), signal).forEach((v, i) => (sig[start + i] = v));
  const hist = line.map((v, i) => (v === null || sig[i] === null ? null : v - sig[i]));
  return { line, signal: sig, hist };
}

export function bollinger(closes, n = 20, k = 2) {
  const mid = sma(closes, n);
  const upper = [], lower = [];
  for (let i = 0; i < closes.length; i++) {
    if (mid[i] === null) { upper.push(null); lower.push(null); continue; }
    const w = closes.slice(i - n + 1, i + 1);
    const sd = Math.sqrt(w.reduce((a, x) => a + (x - mid[i]) ** 2, 0) / n);
    upper.push(mid[i] + k * sd);
    lower.push(mid[i] - k * sd);
  }
  return { mid, upper, lower };
}

/** Wilder's average true range. */
export function atr(bars, n = 14) {
  const out = new Array(bars.length).fill(null);
  const tr = bars.map((b, i) => (i === 0 ? b.high - b.low
    : Math.max(b.high - b.low, Math.abs(b.high - bars[i - 1].close), Math.abs(b.low - bars[i - 1].close))));
  if (bars.length < n) return out;
  let a = tr.slice(0, n).reduce((x, y) => x + y, 0) / n;
  out[n - 1] = a;
  for (let i = n; i < bars.length; i++) out[i] = a = (a * (n - 1) + tr[i]) / n;
  return out;
}

/** Annualised standard deviation of daily log returns over the last n sessions, in percent. */
export function volatility(closes, n = 60) {
  const r = [];
  for (let i = Math.max(1, closes.length - n); i < closes.length; i++) r.push(Math.log(closes[i] / closes[i - 1]));
  if (r.length < 2) return null;
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  return Math.sqrt(r.reduce((a, x) => a + (x - m) ** 2, 0) / (r.length - 1)) * Math.sqrt(244) * 100; // about 244 IDX sessions a year
}

/** The deepest fall from a running high, in percent (negative). */
export function maxDrawdown(closes) {
  let peak = -Infinity, worst = 0;
  for (const c of closes) {
    peak = Math.max(peak, c);
    worst = Math.min(worst, c / peak - 1);
  }
  return worst * 100;
}

/** Pearson correlation of two equal-length arrays. */
export function correlation(a, b) {
  const n = a.length;
  if (n < 3) return null;
  const ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) {
    sab += (a[i] - ma) * (b[i] - mb);
    saa += (a[i] - ma) ** 2;
    sbb += (b[i] - mb) ** 2;
  }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : null;
}

/** The last value in each ISO week ('W') or calendar month ('M'): rows of { date, value } in date order. */
export function resample(rows, period) {
  const key = (d) => {
    if (period === 'M') return d.slice(0, 7);
    const t = new Date(d + 'T00:00:00Z');
    const day = (t.getUTCDay() + 6) % 7; // Monday = 0
    t.setUTCDate(t.getUTCDate() - day + 3); // the Thursday of this week names it
    const week = Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
    return `${t.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
  };
  const out = new Map();
  for (const r of rows) out.set(key(r.date), r.value);
  return out;
}
