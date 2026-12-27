import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { ENGINE, FILES, filesOf, modelOf, placeOf } from '../lib/catalog.mjs';
import { createInstaller } from '../lib/installer.mjs';

const dirs = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const put = (path, bytes) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, '');
  truncateSync(path, bytes);
};
function setup(downloadImpl, onChange) {
  const modelDir = mkdtempSync(join(tmpdir(), 'inst-'));
  dirs.push(modelDir);
  const got = [];
  let engineHere = false;
  const engine = { installed: () => engineHere, arrived: () => (engineHere ? ENGINE.bytes : 0), install: async () => void (engineHere = true) };
  const take = async (job) => {
    got.push(job.dest.slice(modelDir.length + 1));
    put(job.dest, job.bytes);
  };
  const installer = createInstaller({ modelDir, engine, onChange, downloadImpl: downloadImpl ? (job) => downloadImpl(job, take) : take });
  const at = (id) => join(modelDir, placeOf(id));
  return { installer, got, at };
}
const until = async (check) => {
  for (let i = 0; i < 500 && !check(); i++) await new Promise((r) => setTimeout(r, 2));
  assert.ok(check());
};
const [zimage, klein] = ['z-image-turbo', 'flux2-klein-4b'].map(modelOf);

test('installs the engine and both models, the shared encoder once', async () => {
  const { installer, got } = setup();
  installer.start(zimage.id);
  installer.start(klein.id);
  await until(() => installer.ready(zimage) && installer.ready(klein));
  assert.equal(got.filter((p) => p === placeOf('qwen3-4b')).length, 1);
  assert.equal(got.length, new Set([...filesOf(zimage), ...filesOf(klein)]).size);
  assert.equal(installer.stateOf(zimage.id), null);
  const { total, here } = installer.measure(klein);
  assert.equal(total, here);
});

test('removing one model keeps what the other uses', async () => {
  const { installer, at } = setup();
  installer.start(zimage.id);
  installer.start(klein.id);
  await until(() => installer.ready(klein));
  installer.remove(zimage.id);
  assert.equal(existsSync(at('z-image-turbo')), false);
  assert.ok(existsSync(at('qwen3-4b')) && installer.ready(klein));
  installer.remove(klein.id);
  assert.equal(existsSync(at('qwen3-4b')), false);
});

test('a failure is kept to show, and starting again carries on', async () => {
  let broken = true;
  const { installer } = setup(async (job, take) => {
    if (broken) throw Object.assign(new Error('no space'), { code: 'disk' });
    await take(job);
  });
  installer.start(klein.id);
  await until(() => installer.stateOf(klein.id)?.status === 'failed');
  assert.deepEqual(installer.stateOf(klein.id).error, { code: 'disk', message: 'no space' });
  broken = false;
  installer.start(klein.id);
  await until(() => installer.ready(klein));
});

test('cancel stops the one running, and partial files count as progress', async () => {
  const { installer, at } = setup(async (job) => {
    put(`${job.dest}.part`, 1000);
    await new Promise((_, reject) => job.signal.addEventListener('abort', () => reject(job.signal.reason)));
  });
  installer.start(klein.id);
  await until(() => existsSync(`${at('flux2-klein-4b')}.part`));
  assert.equal(installer.remove(klein.id), false);
  const { here, total } = installer.measure(klein);
  assert.ok(here > 1000 && here < total);
  installer.cancel(klein.id);
  await until(() => installer.stateOf(klein.id) === null);
  assert.ok(existsSync(`${at('flux2-klein-4b')}.part`));
});

test('a model asked for the moment another finishes is still installed', async () => {
  let kit;
  kit = setup(undefined, () => queueMicrotask(() => queueMicrotask(() => kit.installer.start(klein.id))));
  kit.installer.start(zimage.id);
  await until(() => kit.installer.ready(klein));
});
