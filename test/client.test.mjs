import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MODELS } from '../lib/catalog.mjs';
import { IMAGE_TOOL, VIDEO_TOOL } from '../index.js';

const text = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
const own = text.slice(0, text.indexOf('// >>> kadaliao-dsh-updates')) + text.slice(text.indexOf('// <<< kadaliao-dsh-updates'));

/** Load the client half with a React that only builds trees, and apply it to a context that records. */
function load() {
  let made;
  const React = { createElement: (type, props, ...children) => ({ type, props: { ...props, children } }), useState: (v) => [typeof v === 'function' ? v() : v, () => {}], useEffect: () => {}, useRef: (v) => ({ current: v }), Fragment: 'fragment' };
  const window = { __ModuleLoader__: { load: (m) => (made = { id: m.id, ...m.factory(() => React) }) } };
  const document = { createElement: () => ({ remove() {} }), head: { append() {} }, addEventListener() {}, removeEventListener() {} };
  new Function('window', 'document', text)(window, document);
  const seen = { slots: [], dictionary: null, events: [] };
  const ctx = {
    effect: (fn) => fn(),
    get: () => undefined,
    locale: { register: (_ns, d) => (seen.dictionary = d) },
    slots: { inject: (_name, fn) => fn(), register: (o, component) => seen.slots.push({ ...o, component }) },
    uiConversation: { events: { register: (d) => seen.events.push(d) } },
  };
  globalThis.window ??= window;
  globalThis.document ??= document;
  made.apply(ctx);
  return { id: made.id, ...seen };
}
const client = load();

test('puts the panel, both tool cards and the result row in place', () => {
  assert.equal(client.id, '@kadaliao/dsh-easy-model');
  const at = (name) => client.slots.filter((s) => s.name === name).map((s) => s.key ?? s.id);
  assert.deepEqual(at('tool.call.toolview'), [IMAGE_TOOL, VIDEO_TOOL]);
  assert.deepEqual(at('sidebar.panellist'), at('main'));
  assert.deepEqual(at('conversation.chat.node'), [client.events[0].kind]);
});

test('both languages have every word the panel uses', () => {
  const { en, zh } = client.dictionary;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
  for (const [, key] of own.matchAll(/\bt\('(\w+)'/g)) assert.ok(en[key], key);
  for (const key of ['good', 'slow', 'no'].flatMap((v) => [`fit_${v}`, `tally_${v}`]).concat('sample_image', 'sample_video')) assert.ok(en[key], key);
  // Every way finding and adding can fail has words of its own.
  const host = ['index.js', 'lib/hub.mjs', 'lib/installer.mjs'].map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).join('');
  for (const [, code] of host.matchAll(/(?:HubError|coded)\('(\w+)', /g)) assert.ok(['http', 'large', 'ask', 'cancelled'].includes(code) || en[`err_${code}`], code);
  for (const [, id, key] of own.matchAll(/'([\w-]+)': '(about\w+)'/g)) assert.ok(MODELS.some((m) => m.id === id) && en[key], id);
  assert.equal([...own.matchAll(/'([\w-]+)': '(about\w+)'/g)].length, MODELS.length);
  for (const key of Object.keys(en)) assert.deepEqual([...en[key].matchAll(/\{\w+\}/g)].flat().sort(), [...zh[key].matchAll(/\{\w+\}/g)].flat().sort(), key);
});

test('a result becomes a row only for this plugin\'s own finished calls', () => {
  const [d] = client.events;
  const result = (callId, extra = {}) => ({ type: 'tool/result', surfaceOp: 'append', seq: 9, data: { message: { source: { callId }, ...extra }, meta: { kind: 'video', items: [{ id: 'v' }] } } });
  assert.equal(d.match({ type: 'tool/call', data: { name: 'other', callId: 'a' } }), null);
  assert.equal(d.match(result('a')), null);
  d.match({ type: 'tool/call', data: { name: VIDEO_TOOL, callId: 'b' } });
  assert.deepEqual(d.match(result('b')), { id: 'b', role: 'start' });
  const row = (event) => d.buildViewNode({ key: 'k', id: 'b', start: { location: {} }, state: d.start(null, { event }) });
  assert.equal(row(result('b')).data.meta.items[0].id, 'v');
  assert.equal(row(result('b', { isError: true })), null);
});
