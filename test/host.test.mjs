import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { BASE, apply, buildTools, renderResult, sendFile } from '../index.js';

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
