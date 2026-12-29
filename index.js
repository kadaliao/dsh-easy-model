/**
 * Host half: installs the engine and models, runs the studio's queue, serves
 * the panel, and offers `local_image` and `local_video` to the model once a
 * model of that kind is installed.
 *
 * @module @kadaliao/dsh-easy-model
 */

import { execFile } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname, isAbsolute, join, resolve } from 'node:path';

import { MODELS, modelOf } from './lib/catalog.mjs';
import { freeBytes } from './lib/download.mjs';
import { createEngine } from './lib/engine.mjs';
import { fitOf, picksOf } from './lib/fit.mjs';
import { inspect } from './lib/hardware.mjs';
import { createInstaller } from './lib/installer.mjs';
import { RATIOS, SECONDS, createStudio, isLive } from './lib/studio.mjs';

let defineTool = (definition) => definition;
try {
  ({ defineTool } = await import('@deepseek-ai/dsh-tools'));
} catch {
  // No Harness around: tests run on the raw definition.
}

export const inject = ['tools'];
export const BASE = '/__dsh_easy_model';
export const IMAGE_TOOL = 'local_image';
export const VIDEO_TOOL = 'local_video';
const MAX_BODY = 48 * 1024 * 1024;
const MAX_PICTURE = 32 * 1024 * 1024;
const SOURCES = ['modelscope', 'huggingface'];
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.webm': 'video/webm' };

const dshHome = () => process.env.DSH_HOME || join(homedir(), '.dsh');
const expand = (path) => (path === '~' || path.startsWith('~/') ? join(homedir(), path.slice(1)) : path);

// --- answering requests ---------------------------------------------------------------------------

function send(res, status, body) {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': data.length, 'cache-control': 'no-store' });
  res.end(data);
}

/** Read a JSON body. Only this page may send one: no form posts, no other sites. */
async function readBody(req) {
  if (req.method !== 'POST') throw Object.assign(new Error('use POST'), { status: 405 });
  if (!/^application\/json\b/i.test(String(req.headers['content-type'] ?? ''))) throw Object.assign(new Error('send JSON'), { status: 415 });
  if (!['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site'])) throw Object.assign(new Error('not from here'), { status: 403 });
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error('too large'), { status: 413 });
    chunks.push(chunk);
  }
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  return body && typeof body === 'object' ? body : {};
}

/** Send a file, or the part a video player asks for. */
export function sendFile(req, res, path, { download = '' } = {}) {
  let size;
  try {
    size = statSync(path).size;
  } catch {
    res.writeHead(404).end();
    return;
  }
  const headers = {
    'content-type': TYPES[extname(path)] ?? 'application/octet-stream',
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff',
    ...(download ? { 'content-disposition': `attachment; filename="${download}"` } : {}),
  };
  const asked = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  let start = 0;
  let end = size - 1;
  if (asked && (asked[1] || asked[2])) {
    if (asked[1]) {
      start = Number(asked[1]);
      if (asked[2]) end = Math.min(end, Number(asked[2]));
    } else start = Math.max(0, size - Number(asked[2]));
    if (start > end) {
      res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
      return;
    }
    headers['content-range'] = `bytes ${start}-${end}/${size}`;
  }
  res.writeHead(headers['content-range'] ? 206 : 200, { ...headers, 'content-length': end - start + 1 });
  if (req.method === 'HEAD') return void res.end();
  createReadStream(path, { start, end }).on('error', () => res.destroy()).pipe(res);
}

// --- the tools ------------------------------------------------------------------------------------

/** The bytes of a picture a tool call names: something made here, an attachment, or a file. */
export function pictureOf(ctx, studio, ref, cwd) {
  const name = String(ref).trim();
  const made = studio.get(name.replace(/\.[a-z0-9]+$/i, ''));
  let path;
  if (made) {
    if (made.kind !== 'image' || !made.file) throw new Error(`"${name}" is not a finished picture`);
    path = join(studio.filesDir, made.file);
  } else {
    const sha = /^(?:sha256:)?([a-f0-9]{64})$/i.exec(name)?.[1]?.toLowerCase();
    if (sha) path = ctx.get?.('attachments')?.imageHostPath?.({ attachmentId: `sha256:${sha}` });
    else path = isAbsolute(expand(name)) ? expand(name) : resolve(cwd, name);
  }
  let size = 0;
  try {
    size = statSync(path).size;
  } catch {
    throw new Error(`there is no picture "${name}"`);
  }
  if (size > MAX_PICTURE) throw new Error(`"${name}" is larger than 32 MB`);
  return readFileSync(path);
}

const seconds = (item) => Math.round((item.doneAt - item.startedAt) / 1000);

export function renderResult(_args, value) {
  const video = value.kind === 'video';
  const lines = value.items.map((it) => `id ${it.id}, ${it.width}×${it.height}${video ? `, ${(it.frames / it.fps).toFixed(1)} s` : ''}, seed ${it.seed}, saved at ${it.path}`);
  const text = [
    `Made ${value.items.length} ${video ? 'clip' : 'picture'}${value.items.length > 1 ? 's' : ''} on this Mac with ${value.model} in ${value.seconds} s. The user already sees ${value.items.length > 1 ? 'them' : 'it'} in the conversation; do not repeat the path unless asked.${video ? ' The clip has no sound.' : ` To change it pass its id in \`images\`; to set it moving, pass its id as \`image\` to ${VIDEO_TOOL}.`}`,
    ...lines,
  ].join('\n');
  return [{ type: 'text', text }, ...value.items.filter((it) => it.image).map((it) => ({ type: 'image', attachment: it.image }))];
}

const OUTPUT = {
  schema: {
    type: 'object',
    additionalProperties: true,
    properties: {
      kind: { type: 'string', required: true },
      model: { type: 'string', required: true },
      seconds: { type: 'integer', required: true },
      items: { type: 'array', required: true, items: { type: 'object', additionalProperties: true, properties: { id: { type: 'string', required: true }, path: { type: 'string', required: true } } } },
    },
  },
  render: renderResult,
  presentationMeta: (_args, value) => ({ kind: value?.kind, model: value?.model, seconds: value?.seconds, items: (value?.items ?? []).map(({ id, width, height }) => ({ id, width, height })) }),
};

const RATIO = { type: 'string', description: `Shape: ${Object.keys(RATIOS).join(', ')}.` };

export function buildTools(ctx, studio) {
  async function run(ask, refs, exec) {
    const session = exec?.agent?.session;
    const cwd = String(session?.cwd ?? session?.meta?.cwd ?? process.cwd());
    const names = refs.map((ref) => studio.addRef(pictureOf(ctx, studio, ref, cwd)));
    const made = studio.submit({ ...ask, refs: names, sessionId: session?.id });
    const stop = () => made.forEach((it) => studio.cancel(it.id));
    exec?.signal?.addEventListener('abort', stop, { once: true });
    if (exec?.signal?.aborted) stop();
    const done = await Promise.all(made.map((it) => studio.wait(it.id)));
    exec?.signal?.removeEventListener('abort', stop);
    exec?.signal?.throwIfAborted();
    const good = done.filter((it) => it.status === 'done');
    if (good.length === 0) throw new Error(done.find((it) => it.error)?.error.message ?? 'it was cancelled in the panel');
    const items = [];
    for (const it of good) {
      const path = join(studio.filesDir, it.file);
      let image;
      if (it.kind === 'image') {
        try {
          image = await ctx.get?.('attachments')?.saveImage?.({ data: new Uint8Array(readFileSync(path)), mediaType: 'image/png', name: it.file });
        } catch {
          // The conversation still shows it from the library.
        }
      }
      items.push({ id: it.id, path, width: it.width, height: it.height, seed: it.seed, ...(it.frames ? { frames: it.frames, fps: it.fps } : {}), ...(image ? { image } : {}) });
    }
    return { kind: good[0].kind, model: modelOf(good[0].model).name, seconds: good.reduce((sum, it) => sum + seconds(it), 0), items };
  }
  const ready = (kind, refs = 0) => MODELS.find((m) => m.kind === kind && studio.ready(m) && (m.kind === 'video' || m.maxRefs >= refs));

  return {
    image: defineTool({
      name: IMAGE_TOOL,
      description:
        'Draw or edit a picture on this Mac with a locally installed model: free, private, works offline, a minute to a few minutes each depending on the Mac. Use it when the user asks for a picture and wants it local, free or offline, or when no other image tool is available. ' +
        'Describe subject, style, composition and light in full; Chinese and English both work, and short text to appear in the picture goes in quotes. To edit or combine pictures, list them in `images` and say in English what to change and what to keep: edits follow English much more closely than Chinese.',
      parameters: {
        prompt: { type: 'string', required: true, description: 'What to draw, or how to change the pictures in `images`.' },
        ratio: RATIO,
        count: { type: 'integer', description: 'How many, 1 to 4, one after another. Leave out for one.' },
        images: { type: 'array', items: { type: 'string' }, description: 'Up to 4 pictures to edit or draw from: an id this tool returned, an attachment id (`sha256:…`), or a file path.' },
        seed: { type: 'integer', description: 'Repeat an earlier picture\'s seed to keep its composition while changing the prompt.' },
      },
      output: OUTPUT,
      execute: (args, exec) => {
        const refs = Array.isArray(args.images) ? args.images : [];
        const model = ready('image', refs.length);
        if (!model) throw new Error('No installed model can edit pictures. The user can install FLUX.2 Klein in the Local Studio panel.');
        return run({ model: model.id, prompt: args.prompt, ratio: args.ratio, count: args.count, seed: args.seed }, refs, exec);
      },
    }),
    video: defineTool({
      name: VIDEO_TOOL,
      description:
        `Make a short silent video clip on this Mac with a locally installed model, from words or from a first-frame picture: free, private, works offline. It takes one to several minutes. ${SECONDS.min} to ${SECONDS.max} seconds long. ` +
        'Describe one continuous shot: the subject, how it moves, the camera, the light. English prompts work best. For a shot that must look a certain way, draw its first frame first and pass that picture in `image`.',
      parameters: {
        prompt: { type: 'string', required: true, description: 'The shot: subject, movement, camera, light.' },
        image: { type: 'string', description: 'The first frame: a picture id from this plugin, an attachment id (`sha256:…`), or a file path.' },
        seconds: { type: 'number', description: `Length, ${SECONDS.min} to ${SECONDS.max}. Default 2; time grows faster than length.` },
        ratio: RATIO,
        seed: { type: 'integer', description: 'Repeat an earlier clip\'s seed.' },
      },
      output: OUTPUT,
      execute: (args, exec) => {
        const model = ready('video');
        if (!model) throw new Error('No video model is installed. The user can install one in the Local Studio panel.');
        return run({ model: model.id, prompt: args.prompt, ratio: args.ratio, seconds: args.seconds, seed: args.seed }, args.image ? [args.image] : [], exec);
      },
    }),
  };
}

// --- the plugin -----------------------------------------------------------------------------------

export function apply(ctx, config = {}) {
  const dir = join(dshHome(), 'easy-model');
  const modelDir = config.modelDir ? resolve(expand(String(config.modelDir))) : join(dir, 'models');
  const settingsFile = join(dir, 'settings.json');
  let source = SOURCES.includes(config.source) ? config.source : SOURCES[0];
  try {
    const saved = JSON.parse(readFileSync(settingsFile, 'utf8'));
    if (SOURCES.includes(saved.source)) source = saved.source;
  } catch {
    // Nothing chosen in the panel yet.
  }

  let machine = null;
  const machineReady = inspect().then((found) => (machine = found));
  const engine = createEngine({ dir, modelDir });
  const studio = createStudio({ dir, modelDir, engine });
  const installer = createInstaller({ modelDir, engine, source: () => source, onChange: mountTools });

  // A tool is offered only while a model can answer it.
  const tools = buildTools(ctx, studio);
  const mounted = new Map();
  function mountTools() {
    for (const kind of ['image', 'video']) {
      const on = MODELS.some((m) => m.kind === kind && studio.ready(m));
      if (on && !mounted.has(kind)) mounted.set(kind, ctx.tools.register(tools[kind]));
      else if (!on && mounted.has(kind)) {
        mounted.get(kind)?.();
        mounted.delete(kind);
      }
    }
  }
  ctx.effect(() => {
    mountTools();
    return () => {
      installer.close();
      studio.close();
      for (const dispose of mounted.values()) dispose?.();
      mounted.clear();
      void engine.stop();
    };
  });

  function state() {
    let free = 0;
    try {
      free = freeBytes(existsSync(modelDir) ? modelDir : homedir());
    } catch {
      // Shown as unknown.
    }
    const items = studio.list();
    const sizes = Object.fromEntries(MODELS.map((m) => [m.id, installer.measure(m)]));
    const fits = Object.fromEntries(MODELS.map((m) => [m.id, fitOf(m, machine, { left: sizes[m.id].total - sizes[m.id].here, free, items })]));
    const picks = picksOf(fits);
    return {
      machine,
      free,
      source,
      dir: modelDir,
      models: MODELS.map((m) => ({
        id: m.id,
        kind: m.kind,
        name: m.name,
        license: m.license,
        page: m.page,
        steps: m.steps,
        fixedSteps: Boolean(m.sigmas),
        maxRefs: m.kind === 'video' ? 1 : m.maxRefs,
        fit: fits[m.id],
        pick: picks.includes(m.id),
        ready: studio.ready(m),
        ...sizes[m.id],
        install: installer.stateOf(m.id),
      })),
      items,
    };
  }

  const actions = {
    install: ({ model }) => {
      if (machine?.reason) throw new Error('this Mac cannot run the engine');
      return { ok: installer.start(model) };
    },
    'install/cancel': ({ model }) => ({ ok: installer.cancel(model) }),
    uninstall: ({ model }) => {
      if (studio.list().some((it) => isLive(it) && it.model === model)) throw Object.assign(new Error('it is working right now'), { code: 'busy' });
      return { ok: installer.remove(model) };
    },
    source: ({ source: next }) => {
      if (!SOURCES.includes(next)) throw new Error('no such source');
      source = next;
      mkdirSync(dir, { recursive: true });
      writeFileSync(settingsFile, JSON.stringify({ source }));
      return { ok: true };
    },
    ref: ({ data, from }) => {
      if (from) return { ok: true, name: studio.addRef(pictureOf(ctx, studio, from, homedir())) };
      const bytes = Buffer.from(String(data ?? '').replace(/^data:[^,]*,/, ''), 'base64');
      if (bytes.length > MAX_PICTURE) throw Object.assign(new Error('the picture is larger than 32 MB'), { code: 'refs' });
      return { ok: true, name: studio.addRef(bytes) };
    },
    make: (ask) => ({ ok: true, items: studio.submit(ask) }),
    cancel: ({ id }) => ({ ok: studio.cancel(id) }),
    remove: ({ id }) => ({ ok: studio.remove(id) }),
    reveal: ({ id }) => {
      const item = studio.get(id);
      if (!item?.file) return { ok: false };
      execFile('/usr/bin/open', ['-R', join(studio.filesDir, item.file)], () => {});
      return { ok: true };
    },
  };

  async function handle(req, res) {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const path = decodeURIComponent(url.pathname.slice(BASE.length + 1));
      if (path === 'state') {
        await machineReady;
        return send(res, 200, state());
      }
      if (Object.hasOwn(actions, path)) return send(res, 200, await actions[path](await readBody(req)));
      const [, kind, name] = /^(file|preview|ref)\/([\w-]+(?:\.\w+)?)$/.exec(path) ?? [];
      if (kind === 'ref') return sendFile(req, res, join(studio.refsDir, name));
      const item = kind && studio.get(name);
      if (kind === 'file' && item?.file) return sendFile(req, res, join(studio.filesDir, item.file), url.searchParams.has('download') ? { download: item.file } : {});
      const frame = kind === 'preview' && studio.preview(name);
      if (frame) return void res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }).end(frame);
      res.writeHead(404).end();
    } catch (error) {
      send(res, error?.status ?? 400, { ok: false, code: error?.code ?? 'error', message: String(error?.message ?? error) });
    }
  }
  ctx.inject?.(['webServer'], (scope) => {
    scope.effect(() => scope.webServer.register({ kind: 'prefix', path: BASE, handler: (req, res) => void handle(req, res) }));
  });
}
