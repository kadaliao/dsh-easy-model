import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { ENGINE, FILES, urlsOf } from '../lib/catalog.mjs';
import { createEngine, socketPathFor } from '../lib/engine.mjs';
import { verdictOf } from '../lib/hardware.mjs';

const dirs = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
/** A stand-in engine: a script that serves the status route on the socket it is given. */
function home(script) {
  const dir = mkdtempSync('/tmp/em-');
  dirs.push(dir);
  const bin = join(dir, 'engine', ENGINE.version);
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'sd-server'), `#!${process.execPath}\n${script}`);
  chmodSync(join(bin, 'sd-server'), 0o755);
  return createEngine({ dir, modelDir: join(dir, 'models') });
}
const SERVE = `
const http = require('http');
const sock = process.argv[process.argv.indexOf('--listen-ip') + 1];
http.createServer((q, s) => {
  if (q.headers.host !== 'localhost') return s.writeHead(403).end('{"error":"origin"}');
  if (q.url === '/no') return s.writeHead(400).end('{"error":"bad model","code":"invalid_model_config"}');
  s.end(JSON.stringify({ pid: process.pid }));
}).listen(sock);`;

test('starts once for calls made together, answers, and stops', async () => {
  const engine = home(SERVE);
  assert.equal(await engine.running(), false);
  await Promise.all([engine.ensure(), engine.ensure(), engine.ensure()]);
  const { pid } = await engine.call('GET', '/x');
  await engine.ensure();
  assert.equal((await engine.call('GET', '/x')).pid, pid);
  await assert.rejects(engine.call('POST', '/no', {}), { code: 'invalid_model_config', message: 'bad model', status: 400 });
  await engine.stop();
  assert.equal(await engine.running(), false);
  assert.equal(existsSync(engine.socketPath), false);
});

test('an engine that dies at start says what it printed', async () => {
  const engine = home(`console.error('no Metal device'); process.exit(3);`);
  await assert.rejects(engine.ensure(), (e) => e.code === 'start' && /no Metal device/.test(e.message));
});

test('the socket path always fits', () => {
  assert.equal(socketPathFor('/tmp/a'), `/tmp/a/sd-${ENGINE.version}.sock`);
  assert.ok(Buffer.byteLength(socketPathFor(`/tmp/${'x'.repeat(200)}`)) <= 103);
});

test('only Apple silicon on a new enough macOS can run it', () => {
  assert.equal(verdictOf({ platform: 'linux' }), 'platform');
  assert.equal(verdictOf({ platform: 'darwin', appleSilicon: false, macOS: '26.1' }), 'chip');
  assert.equal(verdictOf({ platform: 'darwin', appleSilicon: true, macOS: '15.7' }), 'macos');
  assert.equal(verdictOf({ platform: 'darwin', appleSilicon: true, macOS: '26.0' }), '');
});

test('every file is pinned, and both sources are tried in the chosen order', () => {
  for (const [id, f] of Object.entries(FILES)) {
    assert.match(f.sha256, /^[0-9a-f]{64}$/, id);
    assert.ok(f.bytes > 1e7, id);
  }
  assert.deepEqual(urlsOf(FILES.umt5).map((u) => new URL(u).host), ['modelscope.cn', 'huggingface.co']);
  assert.deepEqual(urlsOf(FILES.umt5, 'huggingface').map((u) => new URL(u).host), ['huggingface.co', 'modelscope.cn']);
});
