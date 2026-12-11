// The view: the facts of every tab go to Workers AI, which writes words around them and cites each number by its fact key in
// square brackets. This file builds the prompt and checks the answer; the model never computes a number.

export const MODEL = '@cf/openai/gpt-oss-120b';

export const INSTRUCTION = 'Use only the facts given. Cite each number by its fact key in square brackets. If a fact you need is missing, say so. Not investment advice.';

export const SHAPE = `Write exactly this shape, in plain text:
Thesis: one sentence.
Evidence: five lines, one each for price, flow, ownership, value on the company's own yardstick, and macro, each with its number, its fact key in square brackets (for example [px.last_close]) and its date. Put every fact key in square brackets, never in round brackets.
What would change my mind: two conditions, each with a number.
Stance: none, watch, buy on weakness or buy.
Confidence: low, medium or high.
Write nothing before Thesis and nothing after Confidence.`;

const PREFIX_DATES = ['px', 'flow', 'brk', 'own', 'fshare', 'val', 'qtr'];

/** The date a fact is as of: its prefix's last_date, or for a figure with its own period, that period. */
export function dateOf(facts, key) {
  if (key.endsWith('last_date')) return null;
  if (facts[`${key}_period`]) return facts[`${key}_period`];
  if (key.startsWith('macro.')) {
    const p = key.slice(0, key.lastIndexOf('.'));
    return facts[`${p}.last_date`] ?? null;
  }
  const prefix = key.split('.')[0];
  return PREFIX_DATES.includes(prefix) ? facts[`${prefix}.last_date`] ?? null : null;
}

/** A fact's value the way it reads in the view: money in Rp with B or T, percentages with a sign. */
export function showValue(key, value) {
  if (value === null || value === undefined) return 'missing';
  if (typeof value !== 'number') return String(value);
  if (key.endsWith('_idr')) {
    const a = Math.abs(value), sign = value < 0 ? '-' : '';
    return a >= 1e12 ? `${sign}Rp${(a / 1e12).toFixed(2)}T` : a >= 1e9 ? `${sign}Rp${(a / 1e9).toFixed(1)}B` : `${sign}Rp${Math.round(a).toLocaleString('en-US')}`;
  }
  const signed = /return|change|vs_|gap|growth|below|above/.test(key); // moves carry a sign; a stake or a yield does not
  if (key.endsWith('_pct')) return `${signed && value > 0 ? '+' : ''}${value}%`;
  if (key.endsWith('_pp')) return `${value > 0 ? '+' : ''}${value} pp`;
  return String(value);
}

/** One line per fact: [key] = value (as of date). Facts with no value are left out, so the model cannot cite a blank. */
export function factLines(facts) {
  return Object.entries(facts)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `[${k}] = ${showValue(k, v)}${dateOf(facts, k) ? ` (as of ${dateOf(facts, k)})` : ''}`)
    .join('\n');
}

/** Every fact key cited in square brackets (several may share one pair of brackets, separated by commas). */
export function citedKeys(text) {
  const keys = new Set();
  for (const m of String(text).matchAll(/\[([^\]\n]+)\]/g)) for (const k of m[1].split(/[,;\s]+/)) if (k) keys.add(k);
  return [...keys];
}

/** Each cited key with its value and date, and whether it exists in the facts. A key the model made up is marked ok: false. */
export function checkCitations(text, facts) {
  const cited = {};
  for (const key of citedKeys(text)) {
    const ok = Object.hasOwn(facts, key) && facts[key] !== null && facts[key] !== undefined;
    cited[key] = { ok, value: ok ? showValue(key, facts[key]) : null, date: ok ? dateOf(facts, key) : null };
  }
  return cited;
}

/** The text of a Workers AI answer, whichever shape the model returns (Responses API, chat completion or plain). */
export function textOf(res) {
  if (!res) return '';
  if (typeof res === 'string') return res;
  if (typeof res.output_text === 'string' && res.output_text) return res.output_text;
  if (Array.isArray(res.output)) {
    const parts = res.output.filter((o) => o.type === 'message').flatMap((o) => (Array.isArray(o.content) ? o.content : []));
    const t = parts.map((p) => p.text ?? '').join('').trim();
    if (t) return t;
  }
  const msg = res.choices?.[0]?.message;
  if (msg?.content) return String(msg.content);
  if (typeof res.response === 'string') return res.response;
  return '';
}

/** The stance and confidence lines of the answer, for the badges at the top of the view. */
export function readStance(text) {
  const pick = (label) => new RegExp(`^\\W*${label}\\W*:\\s*\\**\\s*(.+?)\\**\\s*$`, 'im').exec(text)?.[1]?.replace(/\*+/g, '').trim() ?? null;
  return { stance: pick('Stance'), confidence: pick('Confidence') };
}
