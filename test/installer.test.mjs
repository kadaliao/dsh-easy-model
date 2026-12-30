import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { ENGINE, FILES, filesOf, modelOf, placeOf } from '../lib/catalog.mjs';
import { createInstaller } from '../lib/installer.mjs';
import { createShelf } from '../lib/shelf.mjs';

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
  const shelf = createShelf({ dir: modelDir });
  const installer = createInstaller({ modelDir, engine, shelf, onChange, downloadImpl: downloadImpl ? (job) => downloadImpl(job, take) : take });
  const at = (id) => join(modelDir, shelf.placeOf(id));
  return { installer, got, at, shelf, modelDir };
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

const weights = (shapes) => {
  const json = Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(shapes).map(([k, shape]) => [k, { dtype: 'F16', shape, data_offsets: [0, 0] }]))));
  const size = Buffer.alloc(8);
  size.writeBigUInt64LE(BigInt(json.length));
  return Buffer.concat([size, json, Buffer.alloc(64)]);
};
const LORA = weights({ 'layers.0.attention.to_q.lora_A.weight': [16, 3840], 'layers.0.attention.to_q.lora_B.weight': [3840, 16] });
const MODEL = weights({ 'layers.0.attention.qkv.weight': [11520, 3840], cap_pad_token: [1, 3840] });

test('a LoRA is downloaded without the engine, and taken off the shelf when removed', async () => {
  const { installer, shelf, got, at } = setup();
  const { id } = shelf.add({ role: 'lora', family: 'z-image', name: 'ink', extension: '.safetensors', bytes: 50, sha256: 'a'.repeat(64), urls: ['https://x/y'] });
  assert.deepEqual(installer.measure(shelf.loraOf(id)), { total: 50, here: 0 });
  installer.start(id);
  await until(() => installer.ready(shelf.loraOf(id)) && installer.stateOf(id) === null);
  assert.equal(got.length, 1);
  const file = at(id);
  installer.remove(id);
  assert.equal(existsSync(file), false);
  assert.equal(shelf.itemOf(id), undefined);
});

test('a file on this Mac is copied in, and a model then fetches the rest', async () => {
  const { installer, shelf, got, at, modelDir } = setup();
  const [lora, model] = [join(modelDir, '我的 style.safetensors'), join(modelDir, 'mine.safetensors')];
  writeFileSync(lora, LORA);
  writeFileSync(model, MODEL);
  const style = await installer.adopt(lora);
  assert.deepEqual([style.role, style.family, style.name], ['lora', 'z-image', '我的 style']);
  assert.deepEqual(readFileSync(at(style.id)), LORA);
  assert.equal((await installer.adopt(lora)).id, style.id);
  assert.deepEqual(got, []);
  const mine = shelf.modelOf((await installer.adopt(model)).id);
  await until(() => installer.ready(mine));
  assert.deepEqual(got.sort(), [placeOf('qwen3-4b'), placeOf('flux-vae')].sort());
  installer.remove(mine.id);
  assert.ok(existsSync(model) && existsSync(lora));
  assert.equal(existsSync(at('qwen3-4b')), false);
});

test('a file no model here can use is refused, and leaves nothing behind', async () => {
  const { installer, shelf, modelDir } = setup();
  const put = (name, data) => (writeFileSync(join(modelDir, name), data), join(modelDir, name));
  await assert.rejects(installer.adopt(put('wan.safetensors', weights({ 'blocks.0.self_attn.q.lora_A.weight': [16, 5120] }))), { code: 'unfit', what: 'Wan 14B' });
  await assert.rejects(installer.adopt(put('a.safetensors', 'not weights at all')), { code: 'weights' });
  await assert.rejects(installer.adopt(put('a.ckpt', MODEL)), { code: 'format' });
  await assert.rejects(installer.adopt(join(modelDir, 'none.gguf')), { code: 'missing' });
  assert.deepEqual([shelf.loras().length, existsSync(join(modelDir, 'loras'))], [0, false]);
});

test('a copied model whose file has gone says so', async () => {
  const { installer, modelDir, at } = setup();
  writeFileSync(join(modelDir, 'm.safetensors'), MODEL);
  const { id } = await installer.adopt(join(modelDir, 'm.safetensors'));
  await until(() => installer.stateOf(id) === null);
  rmSync(at(id));
  installer.start(id);
  await until(() => installer.stateOf(id)?.status === 'failed');
  assert.equal(installer.stateOf(id).error.code, 'gone');
});
