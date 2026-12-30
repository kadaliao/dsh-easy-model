import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { CATALOG } from '../lib/shelf.mjs';
import { BASE, apply, buildTools, pastedPath, renderResult, sendFile } from '../index.js';

let home, server, base;
const disposers = [];
const registered = [];
before(async () => {
  home = mkdtempSync(join(tmpdir(), 'em-host-'));
  process.env.DSH_HOME = home;
  let handler;
  const ctx = {
    tools: { register: (tool) => (registered.push(tool), () => {}) },
    get: () => undefined,
    effect: (fn) => disposers.push(fn()),
    inject: (_names, fn) => fn({ effect: (f) => f(), webServer: { register: (route) => (handler = route.handler) } }),
  };
  apply(ctx, {});
  server = createServer((req, res) => (req.url.startsWith('/raw') ? sendFile(req, res, join(home, 'clip.webm')) : handler(req, res)));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  for (const dispose of disposers) dispose?.();
  server.close();
  rmSync(home, { recursive: true, force: true });
});
const post = (path, body, headers = { 'content-type': 'application/json' }) => fetch(`${base}${BASE}/${path}`, { method: 'POST', headers, body: JSON.stringify(body) });

test('the state names the machine and every model, and nothing is offered before it is installed', async () => {
  const state = await (await fetch(`${base}${BASE}/state`)).json();
  assert.ok(state.machine.memory > 0);
  assert.deepEqual(state.models.map((m) => [m.kind, m.ready, m.here]), [['image', false, 0], ['image', false, 0], ['video', false, 0]]);
  assert.ok(state.models.every((m) => ['good', 'slow', 'no'].includes(m.fit.verdict) && typeof m.pick === 'boolean'));
  assert.deepEqual(state.items, []);
  assert.equal(registered.length, 0);
});

test('what is typed to add something is told apart, and refused with a reason', async () => {
  const open = async (text) => (await post('open', { text })).json();
  assert.deepEqual((await open('https://modelscope.cn/models/a/b')).at, { hub: 'modelscope', repo: 'a/b', file: '' });
  assert.equal((await open('some words')).code, 'link');
  if (process.platform === 'darwin' && process.arch === 'arm64') {
    assert.equal((await open(`'${join(home, 'none.gguf')}'`)).code, 'missing');
    writeFileSync(join(home, 'x.ckpt'), 'x');
    assert.equal((await open(`file://${join(home, 'x.ckpt')}`)).code, 'format');
  }
  for (const repo of ['../../etc', 'a/b/c', 'a']) assert.equal((await (await post('look', { hub: 'modelscope', repo })).json()).code, 'missing');
  assert.equal((await fetch(`${base}${BASE}/cover/elsewhere/a/b`)).status, 404);
});

test('a path works however it was pasted', () => {
  for (const text of ['/a/my model.gguf', "'/a/my model.gguf'", '/a/my\\ model.gguf', 'file:///a/my%20model.gguf']) assert.equal(pastedPath(text), '/a/my model.gguf', text);
  assert.ok(pastedPath('~/x.gguf').endsWith('/x.gguf') && !pastedPath('~/x.gguf').startsWith('~'));
});

test('only this page can act', async () => {
  assert.equal((await fetch(`${base}${BASE}/make`)).status, 405);
  assert.equal((await post('make', {}, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await post('make', {}, { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' })).status, 403);
  const res = await post('make', { model: 'z-image-turbo', prompt: 'x' });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).code, 'not-installed');
});

test('files outside the library cannot be reached', async () => {
  for (const path of ['file/..%2f..%2fetc%2fpasswd', 'ref/..%2fsettings.json', 'file/nope', 'constructor']) assert.equal((await fetch(`${base}${BASE}/${path}`)).status, 404, path);
});

test('a malformed address is refused, not left to crash the Host', async () => {
  assert.equal((await fetch(`${base}${BASE}/%zz`, { signal: AbortSignal.timeout(2000) })).status, 400);
});

test('a video can be read in parts', async () => {
  writeFileSync(join(home, 'clip.webm'), '0123456789');
  const get = async (range) => {
    const res = await fetch(`${base}/raw`, range ? { headers: { range } } : {});
    return [res.status, await res.text(), res.headers.get('content-range')];
  };
  assert.deepEqual(await get(), [200, '0123456789', null]);
  assert.deepEqual(await get('bytes=2-4'), [206, '234', 'bytes 2-4/10']);
  assert.deepEqual(await get('bytes=-3'), [206, '789', 'bytes 7-9/10']);
  assert.equal((await get('bytes=20-'))[0], 416);
});

test('the video tool waits for the clip, and stopping the turn cancels it', async () => {
  const calls = [];
  let finish;
  const item = { id: 'v1', kind: 'video', model: 'wan22-5b', status: 'done', file: 'v1.webm', width: 832, height: 480, frames: 49, fps: 24, seed: 3, startedAt: 0, doneAt: 68_000 };
  const studio = {
    filesDir: '/lib',
    ready: () => true,
    get: () => undefined,
    submit: (ask) => (calls.push(ask), [{ id: 'v1' }]),
    wait: () => new Promise((r) => (finish = r)),
    cancel: (id) => (calls.push(`cancel ${id}`), finish({ ...item, status: 'cancelled' }), true),
  };
  const { video } = buildTools({ get: () => undefined }, studio);
  const going = video.execute({ prompt: 'a dog runs', seconds: 2 }, { agent: { session: { id: 's' } } });
  await new Promise((r) => setTimeout(r));
  finish(item);
  const value = await going;
  assert.equal(value.seconds, 68);
  assert.match(renderResult({}, value)[0].text, /1 clip on this Mac with Wan2\.2 5B Turbo in 68 s[\s\S]*2\.0 s[\s\S]*\/lib\/v1\.webm/);
  const stop = new AbortController();
  const stopped = video.execute({ prompt: 'x' }, { signal: stop.signal });
  await new Promise((r) => setTimeout(r));
  stop.abort();
  await assert.rejects(stopped, { name: 'AbortError' });
  assert.equal(calls.at(-1), 'cancel v1');
});

test('the picture tool offers the installed LoRAs, and draws with the model they are made for', async () => {
  const asked = [];
  const studio = {
    filesDir: '/lib',
    ready: (item) => item.id !== 'wan22-5b',
    submit: (ask) => (asked.push(ask), [{ id: 'a' }]),
    wait: async () => ({ id: 'a', kind: 'image', model: 'z-image-turbo', status: 'done', file: 'a.png', startedAt: 0, doneAt: 1000 }),
  };
  const loras = [{ id: 'l1', kind: 'lora', family: 'z-image', name: 'Ink: soft', trigger: 'ink\nwash' }, { id: 'l2', kind: 'lora', family: 'klein-4b', name: 'Pixel', trigger: '' }, { id: 'l3', kind: 'lora', family: 'wan22-5b', name: 'Pan' }];
  const { image, video } = buildTools({ get: () => undefined }, studio, { ...CATALOG, loras: () => loras });
  assert.match(image.parameters.styles.description, /"Ink: soft" \(for Z-Image; put "ink wash" in the prompt\), "Pixel" \(for FLUX\.2 Klein 4B\)\.$/);
  assert.match(image.parameters.model.description, /"Z-Image Turbo"/);
  assert.equal(video.parameters.styles, undefined);
  const chosen = async (args) => (await image.execute({ prompt: 'x', ...args }), [asked.at(-1).model, asked.at(-1).loras.map(({ id, weight }) => [id, weight])]);
  assert.deepEqual(await chosen({}), ['flux2-klein-4b', []]);
  assert.deepEqual(await chosen({ styles: ['ink: SOFT'] }), ['z-image-turbo', [['l1', undefined]]]);
  assert.deepEqual(await chosen({ styles: ['Ink: soft:0.6'] }), ['z-image-turbo', [['l1', 0.6]]]);
  assert.deepEqual(await chosen({ model: 'z-image turbo' }), ['z-image-turbo', []]);
  const no = (args, why) => assert.throws(() => image.execute({ prompt: 'x', ...args }), why);
  no({ styles: ['Oil'] }, /no style "Oil".*"Pixel"/);
  no({ styles: ['Pixel', 'Ink: soft'] }, /different models/);
  no({ model: 'Z-Image Turbo', styles: ['Pixel'] }, /cannot use those styles/);
  no({ model: 'Z-Image Turbo', images: ['a'] }, /words only/);
});
