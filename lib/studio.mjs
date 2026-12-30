/**
 * The studio: one queue of pictures and clips, drawn one at a time, and the
 * library of everything made.
 *
 * @module @kadaliao/dsh-easy-model/lib/studio
 */

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isWhole } from './download.mjs';
import { CATALOG } from './shelf.mjs';

const POLL_MS = 500;
const LIVE = new Set(['queued', 'running']);
export const isLive = (item) => LIVE.has(item?.status);

export const RATIOS = { '1:1': [1, 1], '3:4': [3, 4], '4:3': [4, 3], '9:16': [9, 16], '16:9': [16, 9] };
/** Pixels in one picture or frame, by size name. */
const AREAS = { image: { small: 768 * 768, standard: 1024 * 1024 }, video: { small: 640 * 384, standard: 832 * 480, large: 1280 * 704 } };
export const SECONDS = { min: 1, max: 5 };
const MAX_COUNT = 4;
const MAX_LORAS = 5;
/** With this many steps or fewer, a model that takes guidance is one made for few: Euler suits it, DPM++ spoils it. */
const FEW_STEPS = 8;

export class StudioError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** The width and height of a ratio at about `area` pixels, on the model's grid. */
export function sizeFor(kind, ratio, size, model = {}) {
  const [a, b] = RATIOS[ratio] ?? RATIOS[kind === 'video' ? '16:9' : '1:1'];
  const areas = model.areas ?? AREAS[kind];
  const area = areas[size] ?? areas.standard;
  const grid = model.grid ?? (kind === 'video' ? 32 : 16);
  const width = Math.sqrt((area * a) / b);
  return { width: Math.round(width / grid) * grid, height: Math.round((width * b) / a / grid) * grid };
}

/** Wan makes 4n + 1 frames. */
export const framesFor = (seconds, fps) => Math.ceil((Math.min(SECONDS.max, Math.max(SECONDS.min, seconds)) * fps) / 4) * 4 + 1;

const clamp = (value, min, max, otherwise) => {
  const n = Number(value);
  return value === undefined || value === null || value === '' || !Number.isFinite(n) ? otherwise : Math.min(max, Math.max(min, Math.round(n * 100) / 100));
};
const clampInt = (...args) => Math.round(clamp(...args));

/** Check what was asked for and fill in the rest. Throws a StudioError that says what is wrong. */
export function planOf(ask, { random = Math.random, shelf = CATALOG } = {}) {
  const model = shelf.modelOf(ask.model) ?? shelf.models().find((m) => m.kind === (ask.kind ?? 'image'));
  if (!model) throw new StudioError('model', 'no such model');
  const prompt = String(ask.prompt ?? '').trim();
  if (prompt === '') throw new StudioError('prompt', 'say what to make');
  const refs = (Array.isArray(ask.refs) ? ask.refs : []).filter((r) => typeof r === 'string' && r !== '');
  const most = model.kind === 'video' ? 1 : model.maxRefs;
  if (refs.length > most) throw new StudioError('refs', most === 0 ? `${model.name} draws from words only` : `${model.name} takes at most ${most} picture${most > 1 ? 's' : ''}`);
  const loras = (Array.isArray(ask.loras) ? ask.loras : []).slice(0, MAX_LORAS).map(({ id, weight }) => {
    const lora = shelf.loraOf(id);
    if (!lora) throw new StudioError('loras', 'that LoRA is no longer here');
    if (lora.family !== model.family) throw new StudioError('loras', `"${lora.name}" is not made for ${model.name}`);
    return { id, name: lora.name, weight: clamp(weight, -2, 2, 1) };
  });
  const cfg = model.cfg && clamp(ask.cfg, 1, 20, model.cfg);
  const negative = cfg > 1 ? String(ask.negative ?? '').trim().slice(0, 4000) : '';
  const plan = {
    kind: model.kind,
    model: model.id,
    prompt: prompt.slice(0, 8000),
    refs,
    ...(loras.length > 0 ? { loras } : {}),
    ...(cfg ? { cfg } : {}),
    ...(negative ? { negative } : {}),
    ...sizeFor(model.kind, ask.ratio, ask.size, model),
    steps: clampInt(ask.steps, 1, 50, model.steps),
    seed: clampInt(ask.seed, 0, 2 ** 31 - 1, Math.floor(random() * 2 ** 31)),
  };
  // The Turbo schedule is exactly its own steps.
  if (model.sigmas) plan.steps = model.steps;
  if (model.kind === 'video') return { ...plan, fps: model.fps, frames: framesFor(Number(ask.seconds) || 2, model.fps) };
  return { ...plan, count: clampInt(ask.count, 1, MAX_COUNT, 1) };
}

/** The engine's request for one item. `pictures` are the item's input images as base64. */
export function requestOf(item, pictures = [], shelf = CATALOG) {
  const model = shelf.modelOf(item.model);
  const models = Object.fromEntries(Object.entries(model.slots).map(([slot, id]) => [slot, shelf.placeOf(id)]));
  // The engine wants a LoRA's place within its own folder.
  const lora = (id, multiplier) => ({ path: shelf.placeOf(id).slice('loras/'.length), multiplier });
  const few = model.cfg && item.steps <= FEW_STEPS;
  // Those distilled as latent consistency models have a sampler of their own; any other burns their pictures.
  const quick = [model, ...(item.loras ?? [])].some(({ name }) => /lcm/i.test(name)) ? 'lcm' : 'euler';
  const body = {
    prompt: item.prompt,
    ...(item.negative ? { negative_prompt: item.negative } : {}),
    width: item.width,
    height: item.height,
    seed: item.seed,
    model: { recipe: model.recipe, models },
    lora: [...(model.lora ? [lora(model.lora, 1)] : []), ...(item.loras ?? []).map((l) => lora(l.id, l.weight))],
    sample_params: {
      sample_steps: item.steps,
      sample_method: few ? quick : (model.sampler ?? 'euler'),
      ...(model.scheduler ? { scheduler: few ? 'sgm_uniform' : model.scheduler } : {}),
      guidance: { txt_cfg: item.cfg ?? 1 },
      ...(model.sigmas ? { custom_sigmas: model.sigmas } : {}),
    },
    preview: 'proj',
  };
  if (model.kind === 'video') {
    return {
      ...body,
      video_frames: item.frames,
      fps: item.fps,
      ...(pictures[0] ? { init_image: pictures[0] } : {}),
      output_format: 'webm',
    };
  }
  return { ...body, batch_count: 1, ...(pictures.length ? { ref_images: pictures } : {}), output_format: 'png' };
}

/**
 * How far along an item is, 0 to 1: preparing, then sampling (most of the time), then
 * decoding, which the engine counts only when it works in tiles. Never less than `before`,
 * since stages repeat (weights load again between them).
 */
export function fractionOf(progress, before = 0) {
  if (!progress) return before;
  const part = progress.total > 0 ? Math.min(1, progress.completed / progress.total) : 0;
  const at = { sampling: 0.15 + 0.7 * part, tiling: 0.85 + 0.12 * part, vae_decode: 0.85, upscaling: 0.85, encoding: 0.97 }[progress.stage];
  return Math.max(before, at ?? 0.05);
}

let lastId = 0;
export function newId(now = Date.now()) {
  lastId = Math.max(now, lastId + 1);
  return `${lastId.toString(36)}-${Math.random().toString(36).slice(2, 7).padEnd(5, '0')}`;
}

/** The picture formats taken as input, by their first bytes. */
export function pictureType(bytes) {
  if (bytes.length > 8 && bytes.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return '';
}

/**
 * @param {{ dir: string, modelDir: string, engine: ReturnType<import('./engine.mjs').createEngine>, shelf?: ReturnType<import('./shelf.mjs').createShelf>, pollMs?: number }} options
 */
export function createStudio({ dir, modelDir, engine, shelf = CATALOG, pollMs = POLL_MS }) {
  const filesDir = join(dir, 'files');
  const refsDir = join(dir, 'refs');
  const index = join(dir, 'library.json');
  let items = [];
  let working = false;
  let closed = false;
  let loaded = '';
  /** Files came or went since the engine last looked. */
  let stale = false;
  const live = new Map();
  const waiters = new Map();

  try {
    items = JSON.parse(readFileSync(index, 'utf8')).items.filter((it) => it && typeof it.id === 'string');
  } catch {
    // Nothing made yet.
  }
  // What was in hand when Harness closed cannot be picked up again.
  for (const it of items) if (isLive(it)) Object.assign(it, { status: 'failed', error: { code: 'interrupted', message: 'Harness closed before it finished' } });

  function save() {
    mkdirSync(dir, { recursive: true });
    const aside = `${index}.${process.pid}.tmp`;
    writeFileSync(aside, JSON.stringify({ items }));
    renameSync(aside, index);
  }

  /** Whether a model or a LoRA can be used now. */
  const ready = (item) => engine.installed() && shelf.filesOf(item).every((id) => isWhole(join(modelDir, shelf.placeOf(id)), shelf.fileOf(id).bytes));

  function settle(item, change) {
    Object.assign(item, change, { doneAt: Date.now() });
    live.delete(item.id);
    save();
    for (const done of waiters.get(item.id) ?? []) done(item);
    waiters.delete(item.id);
  }

  async function make(item) {
    const state = live.get(item.id);
    const pictures = item.refs.map((name) => readFileSync(join(refsDir, name)).toString('base64'));
    // The engine keeps the last model in memory for a while; two at once push a 32 GB Mac into swap.
    if (loaded !== '' && loaded !== item.model) await engine.stop();
    loaded = item.model;
    await engine.ensure();
    if (stale) {
      await engine.call('POST', '/sdcpp/v1/models/refresh', {}, { timeout: 60_000 });
      stale = false;
    }
    if (state.cancelled) throw new StudioError('cancelled', 'cancelled');
    const job = await engine.call('POST', `/sdcpp/v1/${item.kind === 'video' ? 'vid_gen' : 'img_gen'}`, requestOf(item, pictures, shelf), { timeout: 60_000 });
    let asked = false;
    for (;;) {
      if (state.cancelled && !asked) {
        asked = true;
        await engine.call('POST', `/sdcpp/v1/jobs/${job.id}/cancel`).catch(() => {});
      }
      const now = await engine.call('GET', `/sdcpp/v1/jobs/${job.id}`, undefined, { timeout: 60_000 });
      state.progress = now.progress ?? null;
      state.fraction = fractionOf(state.progress, state.fraction);
      if (now.preview?.b64_json) state.preview = Buffer.from(now.preview.b64_json, 'base64');
      if (now.status === 'cancelled') throw new StudioError('cancelled', 'cancelled');
      if (now.status === 'failed') throw new StudioError(now.error?.code ?? 'engine', now.error?.message ?? 'the engine could not make it');
      if (now.status === 'completed') return now.result;
      await new Promise((r) => setTimeout(r, pollMs));
    }
  }

  async function work() {
    for (;;) {
      const item = closed ? undefined : items.find((it) => it.status === 'queued');
      if (!item) {
        // In the same breath as finding nothing, or something submitted just now would wait for ever.
        working = false;
        return;
      }
      item.status = 'running';
      item.startedAt = Date.now();
      try {
        const result = await make(item);
        const data = item.kind === 'video' ? result?.b64_json : result?.images?.[0]?.b64_json;
        if (!data) throw new StudioError('engine', 'the engine returned nothing');
        const file = `${item.id}.${item.kind === 'video' ? 'webm' : 'png'}`;
        mkdirSync(filesDir, { recursive: true });
        writeFileSync(join(filesDir, file), Buffer.from(data, 'base64'));
        settle(item, { status: 'done', file, ...(result.frame_count ? { frames: result.frame_count, fps: result.fps } : {}) });
      } catch (error) {
        const cancelled = error?.code === 'cancelled' || live.get(item.id)?.cancelled;
        settle(item, cancelled ? { status: 'cancelled' } : { status: 'failed', error: { code: error?.code ?? 'engine', message: String(error?.message ?? error) } });
      }
    }
  }
  function pump() {
    if (working) return;
    working = true;
    void work();
  }

  const view = (item) => {
    const state = live.get(item.id);
    return {
      ...item,
      ...(state ? { stage: state.progress?.stage ?? (item.status === 'queued' ? 'queued' : 'starting'), step: state.progress?.stage === 'sampling' ? [state.progress.completed, state.progress.total] : null, fraction: state.fraction, previewAt: state.preview?.length ?? 0, ...(state.cancelled ? { stopping: true } : {}) } : {}),
    };
  };

  return {
    ready,
    /** Files came or went: the engine has to look again before the next item. */
    changed: () => void (stale = true),
    filesDir,
    refsDir,
    busy: () => items.some(isLive),
    /** Keep an input picture; returns the name to put in `refs`. */
    addRef(bytes) {
      const type = pictureType(bytes);
      if (type === '') throw new StudioError('refs', 'the picture must be PNG, JPEG or WebP');
      const name = `${newId()}.${type.slice(6).replace('jpeg', 'jpg')}`;
      mkdirSync(refsDir, { recursive: true });
      writeFileSync(join(refsDir, name), bytes);
      return name;
    },
    submit(ask) {
      const { count = 1, ...plan } = planOf(ask, { shelf });
      const model = shelf.modelOf(plan.model);
      if (!ready(model)) throw new StudioError('not-installed', `${model.name} is not installed yet`);
      for (const { id, name } of plan.loras ?? []) if (!ready(shelf.loraOf(id))) throw new StudioError('not-installed', `"${name}" is not downloaded yet`);
      for (const name of plan.refs) if (!/^[\w-]+\.(png|jpg|webp)$/.test(name) || !existsSync(join(refsDir, name))) throw new StudioError('refs', 'that picture is no longer here');
      const made = Array.from({ length: count }, (_, i) => ({ id: newId(), status: 'queued', ...plan, seed: (plan.seed + i) % 2 ** 31, createdAt: Date.now(), ...(ask.sessionId ? { sessionId: String(ask.sessionId) } : {}) }));
      for (const it of made) live.set(it.id, { cancelled: false, progress: null, preview: null, fraction: 0 });
      items.push(...made);
      save();
      pump();
      return made.map(view);
    },
    /** The engine stops between steps, so a running item stays live, marked `stopping`, until the step in hand is over. */
    cancel(id) {
      const item = items.find((it) => it.id === id);
      if (!isLive(item)) return false;
      const state = live.get(id);
      if (state) state.cancelled = true;
      if (item.status === 'queued') settle(item, { status: 'cancelled' });
      return true;
    },
    remove(id) {
      const at = items.findIndex((it) => it.id === id);
      if (at === -1 || isLive(items[at])) return false;
      const [gone] = items.splice(at, 1);
      if (gone.file) rmSync(join(filesDir, gone.file), { force: true });
      for (const ref of gone.refs ?? []) if (!items.some((it) => it.refs?.includes(ref))) rmSync(join(refsDir, ref), { force: true });
      save();
      return true;
    },
    get: (id) => {
      const item = items.find((it) => it.id === id);
      return item && view(item);
    },
    preview: (id) => live.get(id)?.preview ?? null,
    /** Newest first. */
    list: (limit = 200) => items.slice(-limit).reverse().map(view),
    /** Settles when the item is done, failed or cancelled. */
    wait(id) {
      const item = items.find((it) => it.id === id);
      if (!item || !isLive(item)) return Promise.resolve(item);
      return new Promise((resolve) => waiters.set(id, [...(waiters.get(id) ?? []), resolve]));
    },
    close() {
      closed = true;
      for (const it of items) if (isLive(it)) this.cancel(it.id);
    },
  };
}
