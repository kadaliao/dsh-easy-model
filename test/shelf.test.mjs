import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { FILES, MODELS } from '../lib/catalog.mjs';
import { CATALOG, createShelf } from '../lib/shelf.mjs';

const GB = 1024 ** 3;
const lora = { role: 'lora', family: 'z-image', name: '水墨 Ink!', extension: '.safetensors', bytes: 9, sha256: 'a'.repeat(64), urls: ['https://x/1'], from: 'modelscope/a/b/c' };

test('without a folder the shelf is the catalog', () => {
  assert.deepEqual(CATALOG.models(), MODELS);
  assert.deepEqual(CATALOG.loras(), []);
  assert.equal(CATALOG.modelOf('nope'), undefined);
});

test('what was added stays, under a plain file name, and only once', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'shelf-'));
  t.after(() => rm(dir, { recursive: true }));
  const shelf = createShelf({ dir });
  const entry = shelf.add(lora);
  assert.equal(shelf.add({ ...lora, name: 'again' }).id, entry.id);
  const again = createShelf({ dir });
  assert.deepEqual(again.loras().map((l) => [l.id, l.name, l.slots]), [[entry.id, '水墨 Ink!', { lora: entry.id }]]);
  assert.match(again.placeOf(entry.id), /^loras\/ink-[a-z0-9]+\.safetensors$/);
  assert.deepEqual(again.urlsOf(entry.id, 'huggingface'), ['https://x/1']);
  again.add({ ...lora, urls: ['https://y/1'], from: 'huggingface/a/b/c' });
  assert.deepEqual(createShelf({ dir }).urlsOf(entry.id), ['https://y/1', 'https://x/1']);
  const other = again.add({ ...lora, name: 'other', sha256: 'b'.repeat(64) });
  shelf.add({ ...lora, name: 'third', sha256: 'c'.repeat(64) });
  assert.deepEqual(createShelf({ dir }).loras().map((l) => l.name), ['水墨 Ink!', 'other', 'third']);
  for (const { id } of shelf.loras().filter((l) => l.id !== entry.id)) shelf.remove(id);
  assert.equal(createShelf({ dir }).loraOf(other.id), undefined);
  assert.equal(again.remove(entry.id), true);
  assert.equal(again.remove(entry.id), false);
  assert.deepEqual(createShelf({ dir }).loras(), []);
});

test('an added model takes the rest of its files and its settings from its family', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'shelf-'));
  t.after(() => rm(dir, { recursive: true }));
  const shelf = createShelf({ dir });
  const base = MODELS.find((m) => m.id === 'z-image-turbo');
  const mine = shelf.modelOf(shelf.add({ role: 'model', family: 'z-image', name: 'Mine', extension: '.gguf', bytes: 5 * GB, from: 'file:/a' }).id);
  assert.equal(mine.recipe, base.recipe);
  assert.deepEqual({ ...mine.slots, diffusion_model: '' }, { ...base.slots, diffusion_model: '' });
  assert.equal(mine.memory, base.memory - FILES[base.slots.diffusion_model].bytes + 5 * GB);
  assert.ok(shelf.placeOf(mine.id).startsWith('diffusion_models/mine-'));
  const xl = shelf.modelOf(shelf.add({ role: 'model', family: 'sdxl', name: 'XL', extension: '.safetensors', bytes: 6 * GB, from: 'file:/b' }).id);
  assert.deepEqual([xl.recipe, Object.keys(xl.slots), xl.pace, xl.memory], ['sdxl-checkpoint', ['model'], null, 8 * GB]);
  assert.ok(shelf.placeOf(xl.id).startsWith('checkpoints/'));
});

test('a name tells a model made for few steps, or the one it was made from', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'shelf-'));
  t.after(() => rm(dir, { recursive: true }));
  const shelf = createShelf({ dir });
  const as = (family, from, name = 'x') => shelf.modelOf(shelf.add({ role: 'model', family, name, extension: '.gguf', bytes: GB, from }).id);
  const runs = (m) => [m.recipe, m.steps, m.cfg];
  assert.deepEqual(runs(as('z-image', 'modelscope/unsloth/Z-Image-GGUF/z-image-Q4_K_M.gguf')), ['z-image', 20, 4]);
  assert.deepEqual(runs(as('z-image', 'modelscope/unsloth/Z-Image-Turbo-GGUF/z-image-turbo-Q4_K_M.gguf')), ['z-image-turbo', 8, 1]);
  assert.deepEqual(runs(as('z-image', 'modelscope/a/z-image-anime/v2.gguf')), ['z-image-turbo', 8, 1]);
  assert.deepEqual(runs(as('klein-4b', 'modelscope/unsloth/FLUX.2-klein-base-4B-GGUF/a.gguf')), ['flux2-klein-base-4b', 20, 4]);
  assert.deepEqual(runs(as('klein-4b', 'modelscope/unsloth/FLUX.2-klein-4B-GGUF/a.gguf')), ['flux2-klein-4b', 4, 1]);
  assert.deepEqual(runs(as('sdxl', 'huggingface/a/SDXL-Lightning/sdxl_lightning_4step.safetensors')), ['sdxl-checkpoint', 4, 1]);
  assert.deepEqual(runs(as('sdxl', 'huggingface/a/b/c1-st3000.safetensors')), ['sdxl-checkpoint', 25, 5]);
  assert.ok(as('wan22-5b', 'huggingface/a/b/c.gguf').lora);
  assert.equal(as('wan22-5b', 'huggingface/a/Wan2.2-5B-Turbo/c.gguf').lora, undefined);
});

test('a damaged list is an empty one', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'shelf-'));
  t.after(() => rm(dir, { recursive: true }));
  await writeFile(join(dir, 'added.json'), '{"entries":[{"id":"x","family":"gone","role":"lora","bytes":1}, null');
  assert.deepEqual(createShelf({ dir }).models(), MODELS);
  createShelf({ dir }).add(lora);
  assert.equal(JSON.parse(await readFile(join(dir, 'added.json'), 'utf8')).entries.length, 1);
});
