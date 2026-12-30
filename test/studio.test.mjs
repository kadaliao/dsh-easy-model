import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { FILES, MODELS, filesOf, modelOf, placeOf } from '../lib/catalog.mjs';
import { createShelf } from '../lib/shelf.mjs';
import { createStudio, fractionOf, framesFor, planOf, requestOf, sizeFor } from '../lib/studio.mjs';

const dirs = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);

/** Every model installed, as sparse files of the right size, and an engine that is a script of answers. */
function setup({ hold = false, fail = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'studio-'));
  dirs.push(dir);
  const modelDir = join(dir, 'models');
  for (const id of Object.keys(FILES)) {
    const path = join(modelDir, placeOf(id));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '');
    truncateSync(path, FILES[id].bytes);
  }
  const jobs = new Map();
  const sent = [];
  let stops = 0;
  const engine = {
    stops: () => stops,
    stop: async () => void stops++,
    installed: () => true,
    ensure: async () => {},
    async call(method, path, body) {
      if (/refresh$/.test(path)) return void sent.push('refresh');
      if (method === 'POST' && /_gen$/.test(path)) {
        const id = `j${jobs.size}`;
        jobs.set(id, { polls: 0, video: /vid_gen$/.test(path) });
        sent.push(body);
        return { id };
      }
      const [, id, cancel] = /jobs\/(\w+)(\/cancel)?$/.exec(path);
      const job = jobs.get(id);
      if (cancel) return void (job.cancelled = true);
      if (job.cancelled) return { status: 'cancelled' };
      if (fail) return { status: 'failed', error: { code: 'oom', message: 'out of memory' } };
      if (hold || job.polls++ < 1) return { status: 'generating', progress: { stage: 'sampling', completed: 1, total: 4 }, preview: { b64_json: PNG.toString('base64') } };
      const data = Buffer.from('bytes').toString('base64');
      return { status: 'completed', result: job.video ? { b64_json: data, frame_count: 49, fps: 24 } : { images: [{ b64_json: data }] } };
    },
  };
  const shelf = createShelf({ dir });
  const open = () => createStudio({ dir, modelDir, engine, shelf, pollMs: 2 });
  /** Something the user added, there already. */
  const add = (found) => {
    const { id } = shelf.add({ role: 'lora', extension: '.safetensors', bytes: 9, from: found.name, ...found });
    const path = join(modelDir, shelf.placeOf(id));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, 'x'.repeat(9));
    return id;
  };
  return { dir, modelDir, engine, sent, open, shelf, add, studio: open() };
}

test('makes pictures one after another, each with its own seed, and keeps them', async () => {
  const { studio, sent, open } = setup();
  const made = studio.submit({ model: 'flux2-klein-4b', prompt: ' a cat ', count: 3, seed: 5 });
  assert.deepEqual(made.map((m) => m.seed), [5, 6, 7]);
  const done = await Promise.all(made.map((m) => studio.wait(m.id)));
  assert.ok(done.every((d) => d.status === 'done' && existsSync(join(studio.filesDir, d.file))));
  assert.deepEqual(sent.map((b) => b.seed), [5, 6, 7]);
  assert.equal(sent[0].prompt, 'a cat');
  assert.deepEqual(open().list().map((i) => i.id), made.map((m) => m.id).reverse());
});

test('a clip from a picture sends it as the first frame', async () => {
  const { studio, sent } = setup();
  const ref = studio.addRef(PNG);
  const [item] = studio.submit({ model: 'wan22-5b', prompt: 'it moves', refs: [ref], seconds: 2 });
  const done = await studio.wait(item.id);
  assert.equal(done.frames, 49);
  assert.match(done.file, /\.webm$/);
  assert.equal(sent[0].init_image, PNG.toString('base64'));
  assert.equal(sent[0].video_frames, 49);
});

test('unloads one model before loading another', async () => {
  const { studio, engine } = setup();
  for (const model of ['flux2-klein-4b', 'flux2-klein-4b', 'wan22-5b']) await studio.wait(studio.submit({ model, prompt: 'x' })[0].id);
  assert.equal(engine.stops(), 1);
});

test('cancels the one running and the ones waiting', async () => {
  const { studio } = setup({ hold: true });
  const [a, b] = studio.submit({ model: 'z-image-turbo', prompt: 'x', count: 2 });
  while (studio.get(a.id).stage !== 'sampling') await new Promise((r) => setTimeout(r, 2));
  assert.deepEqual(studio.get(a.id).step, [1, 4]);
  assert.deepEqual(studio.preview(a.id), PNG);
  assert.equal(studio.remove(a.id), false);
  assert.equal(studio.get(a.id).stopping, undefined);
  assert.ok(studio.cancel(b.id) && studio.cancel(a.id));
  assert.deepEqual([studio.get(a.id).status, studio.get(a.id).stopping], ['running', true]);
  assert.equal((await studio.wait(a.id)).status, 'cancelled');
  assert.equal(studio.get(b.id).status, 'cancelled');
  assert.equal(studio.busy(), false);
});

test('a failure keeps the reason, and the queue goes on', async () => {
  const { studio } = setup({ fail: true });
  const made = studio.submit({ model: 'z-image-turbo', prompt: 'x', count: 2 });
  const done = await Promise.all(made.map((m) => studio.wait(m.id)));
  assert.deepEqual(done.map((d) => d.error), [{ code: 'oom', message: 'out of memory' }, { code: 'oom', message: 'out of memory' }]);
});

test('what was running when Harness closed is marked, not left hanging', () => {
  const { dir, open } = setup();
  writeFileSync(join(dir, 'library.json'), JSON.stringify({ items: [{ id: 'a', status: 'running', kind: 'image' }] }));
  assert.equal(open().get('a').error.code, 'interrupted');
});

test('removing an item removes its files, and a shared input only with its last user', async () => {
  const { studio } = setup();
  const ref = studio.addRef(PNG);
  const made = studio.submit({ model: 'flux2-klein-4b', prompt: 'x', refs: [ref], count: 2 });
  const [a, b] = await Promise.all(made.map((m) => studio.wait(m.id)));
  studio.remove(a.id);
  assert.equal(existsSync(join(studio.filesDir, a.file)), false);
  assert.ok(existsSync(join(studio.refsDir, ref)));
  studio.remove(b.id);
  assert.equal(existsSync(join(studio.refsDir, ref)), false);
});

test('refuses what cannot work, with a reason', () => {
  const { studio, modelDir } = setup();
  assert.throws(() => studio.submit({ model: 'z-image-turbo', prompt: ' ' }), { code: 'prompt' });
  assert.throws(() => studio.submit({ model: 'z-image-turbo', prompt: 'x', refs: ['a.png'] }), { code: 'refs' });
  assert.throws(() => studio.submit({ model: 'flux2-klein-4b', prompt: 'x', refs: ['../../etc/passwd'] }), { code: 'refs' });
  assert.throws(() => studio.addRef(Buffer.from('<svg/>')), { code: 'refs' });
  rmSync(join(modelDir, placeOf('qwen3-4b')));
  assert.throws(() => studio.submit({ model: 'z-image-turbo', prompt: 'x' }), { code: 'not-installed' });
});

test('sizes and lengths land on what the models take', () => {
  assert.deepEqual(sizeFor('image', '1:1', 'standard'), { width: 1024, height: 1024 });
  assert.deepEqual(sizeFor('video', '16:9', 'large'), { width: 1280, height: 704 });
  for (const kind of ['image', 'video']) for (const r of ['1:1', '3:4', '4:3', '9:16', '16:9']) for (const n of Object.values(sizeFor(kind, r, 'small'))) assert.equal(n % (kind === 'video' ? 32 : 16), 0);
  assert.equal(framesFor(2, 24), 49);
  assert.equal(framesFor(99, 24), 121);
});

test('each request names files the engine can find', () => {
  for (const model of MODELS) {
    const body = requestOf({ ...planOf({ model: model.id, prompt: 'x' }), id: 'x' });
    assert.equal(body.model.recipe, model.recipe);
    for (const place of Object.values(body.model.models)) assert.match(place, /^(diffusion_models|text_encoders|vae|vae_approx)\/[\w.-]+$/);
    assert.ok(filesOf(model).every((id) => FILES[id]));
  }
  assert.equal(planOf({ model: 'wan22-5b', prompt: 'x', steps: 30 }).steps, modelOf('wan22-5b').steps);
});

test('progress only moves forward, tiles and reloads included', () => {
  let at = 0;
  const seen = [['loading', 1, 9], ['sampling', 0, 4], ['sampling', 3, 4], ['loading', 1, 9], ['sampling', 4, 4], ['tiling', 1, 10], ['tiling', 9, 10], ['encoding', 0, 1]].map(([stage, completed, total]) => (at = fractionOf({ stage, completed, total }, at)));
  assert.deepEqual(seen, [...seen].sort((a, b) => a - b));
  assert.ok(seen[0] > 0 && seen[5] > seen[4] && seen.at(-1) < 1);
});

test('LoRAs go to the engine with their strength, after it has looked for new files', async () => {
  const { studio, sent, add, shelf } = setup();
  const ink = add({ family: 'z-image', name: 'ink' });
  studio.changed();
  const ask = { model: 'z-image-turbo', prompt: 'x', loras: [{ id: ink, weight: 0.654 }] };
  const [first] = studio.submit(ask);
  await studio.wait(first.id);
  await studio.wait(studio.submit({ ...ask, loras: [{ id: ink }] })[0].id);
  assert.deepEqual(sent.map((b) => b.lora ?? b), ['refresh', [{ path: shelf.placeOf(ink).slice(6), multiplier: 0.65 }], [{ path: shelf.placeOf(ink).slice(6), multiplier: 1 }]]);
  assert.deepEqual(studio.get(first.id).loras, [{ id: ink, name: 'ink', weight: 0.65 }]);
  assert.throws(() => studio.submit({ ...ask, model: 'flux2-klein-4b' }), { code: 'loras' });
  assert.throws(() => studio.submit({ ...ask, loras: [{ id: 'gone' }] }), { code: 'loras' });
});

test('a clip keeps the catalog\'s own LoRA beside the user\'s', async () => {
  const { studio, sent, add } = setup();
  const pan = add({ family: 'wan22-5b', name: 'pan' });
  await studio.wait(studio.submit({ model: 'wan22-5b', prompt: 'x', loras: [{ id: pan }] })[0].id);
  assert.equal(sent[0].lora.length, 2);
  assert.match(sent[0].lora[0].path, /Turbo/);
});

test('guidance and a negative prompt count only for models that take them', () => {
  const { shelf, add } = setup();
  const xl = add({ role: 'model', family: 'sdxl', name: 'XL' });
  const quick = add({ role: 'model', family: 'sdxl', name: 'XL Lightning 4-step' });
  const of = (ask) => requestOf({ ...planOf({ prompt: 'x', negative: 'blurry', ...ask }, { shelf }), id: 'x' }, [], shelf);
  const full = of({ model: xl, ratio: '3:4' });
  assert.deepEqual([full.negative_prompt, full.sample_params], ['blurry', { sample_steps: 25, sample_method: 'dpm++2m', scheduler: 'karras', guidance: { txt_cfg: 5 } }]);
  assert.ok(full.width % 64 === 0 && full.height % 64 === 0);
  assert.match(full.model.models.model, /^checkpoints\//);
  const few = of({ model: quick });
  assert.deepEqual([few.negative_prompt, few.sample_params], [undefined, { sample_steps: 4, sample_method: 'euler', scheduler: 'sgm_uniform', guidance: { txt_cfg: 1 } }]);
  const lcm = add({ family: 'sdxl', name: 'LCM-LoRA XL' });
  assert.equal(of({ model: xl, steps: 6, cfg: 1.5, loras: [{ id: lcm }] }).sample_params.sample_method, 'lcm');
  assert.equal(of({ model: 'z-image-turbo', cfg: 7 }).sample_params.guidance.txt_cfg, 1);
});
