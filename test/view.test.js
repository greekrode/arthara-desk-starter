import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCitations, citedKeys, dateOf, factLines, readStance, showValue, textOf } from '../src/view.js';

const facts = {
  'px.last_close': 2900, 'px.last_date': '2026-12-11', 'px.return_1m_pct': -4.29,
  'flow.foreign_net_20d_idr': -672450609000, 'flow.last_date': '2026-12-11',
  'own.top_holder_stake_pct': 53.08, 'own.last_date': '2026-11-30',
  'fin.roe_pct': 18.97, 'fin.roe_pct_period': '2026Q3 (ttm)',
  'macro.id.policy_rate.last': 6, 'macro.id.policy_rate.last_date': '2026-11-01', 'val.value': null,
};

test('citations: a key the model made up is marked, real ones carry their value and date, several keys may share brackets', () => {
  const text = 'Price fell [px.return_1m_pct], foreigners sold [flow.foreign_net_20d_idr, px.last_close] and the stock is cheap [val.fake_key] [val.value].';
  const c = checkCitations(text, facts);
  assert.deepEqual(Object.keys(c).sort(), ['flow.foreign_net_20d_idr', 'px.last_close', 'px.return_1m_pct', 'val.fake_key', 'val.value']);
  assert.equal(c['val.fake_key'].ok, false);
  assert.equal(c['val.value'].ok, false); // the key exists but has no value to cite
  assert.deepEqual(c['px.return_1m_pct'], { ok: true, value: '-4.29%', date: '2026-12-11' });
  assert.deepEqual(c['flow.foreign_net_20d_idr'], { ok: true, value: '-Rp672.5B', date: '2026-12-11' });
});

test('citations: round brackets and plain prose cite nothing', () => {
  assert.deepEqual(citedKeys('Price 2900 (px.last_close) on 2026-12-11.'), []);
});

test('dates: a figure with its own period uses it, macro uses its series date, the date keys themselves have none', () => {
  assert.equal(dateOf(facts, 'fin.roe_pct'), '2026Q3 (ttm)');
  assert.equal(dateOf(facts, 'macro.id.policy_rate.last'), '2026-11-01');
  assert.equal(dateOf(facts, 'own.top_holder_stake_pct'), '2026-11-30');
  assert.equal(dateOf(facts, 'px.last_date'), null);
});

test('facts handed to the model leave out blanks and show dates; a stake has no plus sign', () => {
  const lines = factLines(facts);
  assert.ok(!lines.includes('val.value'));
  assert.ok(lines.includes('[px.last_close] = 2900 (as of 2026-12-11)'));
  assert.equal(showValue('own.top_holder_stake_pct', 53.08), '53.08%');
});

test('answers: text is read from the Responses shape, the chat shape and a plain string; the stance is read from its line', () => {
  assert.equal(textOf({ output_text: 'a' }), 'a');
  assert.equal(textOf({ output: [{ type: 'reasoning', content: [{ text: 'thinking' }] }, { type: 'message', content: [{ type: 'output_text', text: 'Thesis: x' }] }] }), 'Thesis: x');
  assert.equal(textOf({ choices: [{ message: { content: 'b' } }] }), 'b');
  assert.equal(textOf(null), '');
  assert.deepEqual(readStance('Thesis: x\n**Stance:** buy on weakness\nConfidence: **medium**'), { stance: 'buy on weakness', confidence: 'medium' });
});
