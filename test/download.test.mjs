import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { download } from '../lib/download.mjs';

const body = randomBytes(300_000);
const sha256 = createHash('sha256').update(body).digest('hex');
let server, base, dir;
const ranges = [];
let cuts = 0;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'easy-model-'));
  server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    const from = Number(/^bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0);
    ranges.push(from);
    if (path === '/missing') return void res.writeHead(404).end();
    if (path === '/wrong') return void res.writeHead(200).end(randomBytes(body.length));
    if (path === '/hang') return void res.writeHead(200).write(body.subarray(0, 1000));
    if (path === '/norange') return void res.writeHead(200).end(body);
    if (path === '/cut' && cuts-- > 0) {
      res.writeHead(from ? 206 : 200, { 'content-length': body.length - from });
      return void res.write(body.subarray(from, from + 50_000), () => setTimeout(() => res.destroy(), 20));
    }
    res.writeHead(from ? 206 : 200).end(body.subarray(from));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
  rmSync(dir, { recursive: true, force: true });
});
const job = (name, paths, extra = {}) => ({ urls: paths.map((p) => base + p), dest: join(dir, name), bytes: body.length, sha256, retryMs: 1, ...extra });

test('resumes a cut connection instead of starting over', async () => {
  cuts = 3;
  ranges.length = 0;
  await download(job('cut', ['/cut']));
  assert.deepEqual(readFileSync(join(dir, 'cut')), body);
  assert.equal(existsSync(join(dir, 'cut.part')), false);
  assert.equal(ranges[0], 0);
  assert.ok(ranges.slice(1).every((n) => n > 0));
});

test('continues a .part left by an earlier run', async () => {
  writeFileSync(join(dir, 'left.part'), body.subarray(0, 123_456));
  ranges.length = 0;
  await download(job('left', ['/ok']));
  assert.deepEqual(ranges, [123_456]);
  assert.deepEqual(readFileSync(join(dir, 'left')), body);
});

test('starts over when the server ignores the range', async () => {
  writeFileSync(join(dir, 'nr.part'), randomBytes(5000));
  await download(job('nr', ['/norange']));
  assert.deepEqual(readFileSync(join(dir, 'nr')), body);
});

test('falls back to the next source', async () => {
  await download(job('fb', ['/missing', '/ok']));
  assert.deepEqual(readFileSync(join(dir, 'fb')), body);
});

test('never keeps a file that fails its checksum', async () => {
  await assert.rejects(download(job('bad', ['/wrong'])), { code: 'checksum' });
  assert.equal(existsSync(join(dir, 'bad')), false);
  assert.equal(existsSync(join(dir, 'bad.part')), false);
});

test('a stalled connection is dropped and the other source finishes it', async () => {
  await download(job('stall', ['/hang', '/ok'], { stallMs: 80 }));
  assert.deepEqual(readFileSync(join(dir, 'stall')), body);
});

test('cancel stops it and keeps what has arrived', async () => {
  const stop = new AbortController();
  const p = download(job('cancel', ['/hang'], { signal: stop.signal, onProgress: ({ received }) => received >= 1000 && stop.abort() }));
  await assert.rejects(p, { name: 'AbortError' });
  assert.equal(readFileSync(join(dir, 'cancel.part')).length, 1000);
});
