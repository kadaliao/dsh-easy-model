/**
 * Host half: installs the engine and models, runs the studio's queue, serves
 * the panel, finds and adds what others have made, and offers `local_image` and
 * `local_video` to the model once a model of that kind is installed.
 *
 * @module @kadaliao/dsh-easy-model
 */

import { execFile } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { freeBytes } from './lib/download.mjs';
import { createEngine } from './lib/engine.mjs';
import { fitOf, picksOf } from './lib/fit.mjs';
import { inspect } from './lib/hardware.mjs';
import { HUBS, createHub, parseLink } from './lib/hub.mjs';
import { createInstaller } from './lib/installer.mjs';
import { CATALOG, FAMILIES, createShelf } from './lib/shelf.mjs';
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
const DAY = 24 * 60 * 60;
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.webm': 'video/webm' };

const dshHome = () => process.env.DSH_HOME || join(homedir(), '.dsh');
const expand = (path) => (path === '~' || path.startsWith('~/') ? join(homedir(), path.slice(1)) : path);
/** A path as it gets pasted: quoted by Finder, escaped by Terminal, or a file link. */
export const pastedPath = (text) => (/^file:\/\//i.test(text) ? fileURLToPath(text) : expand(text.replace(/^(['"])(.*)\1$/s, '$2').replace(/\\(.)/g, '$1')));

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

/** How many LoRAs, the latest, a tool's description names; the rest still work. */
const MOST_STYLES = 30;
/** What a name or trigger word that came with a download may bring into a tool's description: one short line. */
const quoted = (text) => JSON.stringify(String(text).replace(/\s+/g, ' ').trim().slice(0, 80));

export function buildTools(ctx, studio, shelf = CATALOG) {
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
    return { kind: good[0].kind, model: shelf.modelOf(good[0].model)?.name ?? good[0].model, seconds: good.reduce((sum, it) => sum + seconds(it), 0), items };
  }
  const installed = (kind) => shelf.models().filter((m) => m.kind === kind && studio.ready(m));
  /** The LoRAs a kind of model here can take. */
  const stylesFor = (kind) => shelf.loras().filter((l) => studio.ready(l) && installed(kind).some((m) => m.family === l.family));
  const same = (a, b) => a.trim().toLowerCase() === String(b).trim().toLowerCase();

  /** `name` or `name:0.8`, as a LoRA and its strength. */
  function styleOf(kind, said) {
    const styles = stylesFor(kind);
    const [, name, weight] = /^(.*):\s*(-?\d+(?:\.\d+)?)$/s.exec(said) ?? [];
    const whole = styles.find((l) => same(l.name, said));
    const lora = whole ?? (name && styles.find((l) => same(l.name, name)));
    if (!lora) throw new Error(`There is no style ${quoted(said)}. ${styles.length > 0 ? `Installed: ${styles.map((l) => quoted(l.name)).join(', ')}.` : 'None is installed.'}`);
    return { id: lora.id, family: lora.family, ...(whole ? {} : { weight: Number(weight) }) };
  }
  /** The model and LoRAs a call asks for, or a reason it cannot be done. */
  function choose(kind, args, refs = 0) {
    const loras = (Array.isArray(args.styles) ? args.styles : []).map((s) => styleOf(kind, String(s)));
    const models = installed(kind);
    const named = args.model && models.filter((m) => same(m.name, args.model));
    if (named?.length === 0) throw new Error(`There is no model ${quoted(args.model)}. Installed: ${models.map((m) => quoted(m.name)).join(', ')}.`);
    const fitting = (named || models).filter((m) => loras.every((l) => l.family === m.family));
    if (fitting.length === 0 && models.length > 0) throw new Error(named ? 'That model cannot use those styles.' : 'Those styles are made for different models; use them one at a time.');
    const model = fitting.find((m) => kind === 'video' || m.maxRefs >= refs);
    if (!model) throw new Error(kind === 'video' ? 'No video model is installed. The user can install one in the Local Studio panel.' : `${loras.length > 0 || named ? 'The model this needs' : 'No installed model'} ${loras.length > 0 || named ? 'draws from words only' : 'can edit pictures. The user can install FLUX.2 Klein in the Local Studio panel'}.`);
    return { model: model.id, loras };
  }
  /** Parameters that exist only while there is something to choose from. */
  function choices(kind) {
    const styles = stylesFor(kind);
    const models = installed(kind);
    const familyName = (l) => FAMILIES[l.family].name;
    return {
      ...(styles.length > 0
        ? { styles: { type: 'array', items: { type: 'string' }, description: `Installed LoRAs to apply, by name; add ":0.6" for a lighter touch. Leave out unless one suits what is asked. ${styles.slice(-MOST_STYLES).map((l) => `${quoted(l.name)} (for ${familyName(l)}${l.trigger ? `; put ${quoted(l.trigger)} in the prompt` : ''})`).join(', ')}.` } }
        : {}),
      ...(models.length > 1 ? { model: { type: 'string', description: `Only when the user names one: ${models.map((m) => quoted(m.name)).join(', ')}.` } } : {}),
    };
  }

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
        ...choices('image'),
      },
      output: OUTPUT,
      execute: (args, exec) => {
        const refs = Array.isArray(args.images) ? args.images : [];
        return run({ ...choose('image', args, refs.length), prompt: args.prompt, ratio: args.ratio, count: args.count, seed: args.seed }, refs, exec);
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
        ...choices('video'),
      },
      output: OUTPUT,
      execute: (args, exec) => run({ ...choose('video', args), prompt: args.prompt, ratio: args.ratio, seconds: args.seconds, seed: args.seed }, args.image ? [args.image] : [], exec),
    }),
  };
}

// --- the plugin -----------------------------------------------------------------------------------

/** The Mac's own file dialog, since a page is not told where a file it is given lives. Resolves to '' when it is closed. */
const askForFile = () =>
  new Promise((done) => {
    execFile('/usr/bin/osascript', ['-e', 'tell current application to activate', '-e', 'POSIX path of (choose file of type {"safetensors", "gguf"})'], (error, out) => done(error ? '' : out.trim()));
  });

export function apply(ctx, config = {}) {
  const dir = join(dshHome(), 'easy-model');
  const modelDir = config.modelDir ? resolve(expand(String(config.modelDir))) : join(dir, 'models');
  const settingsFile = join(dir, 'settings.json');
  let source = HUBS.includes(config.source) ? config.source : HUBS[0];
  try {
    const saved = JSON.parse(readFileSync(settingsFile, 'utf8'));
    if (HUBS.includes(saved.source)) source = saved.source;
  } catch {
    // Nothing chosen in the panel yet.
  }

  let machine = null;
  const machineReady = inspect().then((found) => (machine = found));
  const engine = createEngine({ dir, modelDir });
  const shelf = createShelf({ dir });
  const hub = createHub();
  const studio = createStudio({ dir, modelDir, engine, shelf });
  const onChange = () => {
    studio.changed();
    mountTools();
  };
  const installer = createInstaller({ modelDir, engine, shelf, source: () => source, onChange });

  // A tool is offered only while a model can answer it, and says which LoRAs and models there are to choose from.
  const mounted = new Map();
  function mountTools() {
    const tools = buildTools(ctx, studio, shelf);
    for (const kind of ['image', 'video']) {
      const says = shelf.models().some((m) => m.kind === kind && studio.ready(m)) ? JSON.stringify(tools[kind].parameters) : '';
      const now = mounted.get(kind);
      if ((now?.says ?? '') === says) continue;
      now?.dispose?.();
      mounted.delete(kind);
      if (says) mounted.set(kind, { says, dispose: ctx.tools.register(tools[kind]) });
    }
  }
  ctx.effect(() => {
    mountTools();
    return () => {
      installer.close();
      studio.close();
      for (const { dispose } of mounted.values()) dispose?.();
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
    const models = shelf.models();
    const sizes = Object.fromEntries(models.map((m) => [m.id, installer.measure(m)]));
    const fits = Object.fromEntries(models.map((m) => [m.id, fitOf(m, machine, { left: sizes[m.id].total - sizes[m.id].here, free, items })]));
    const picks = picksOf(fits);
    return {
      machine,
      free,
      source,
      dir: modelDir,
      families: Object.entries(FAMILIES).map(([id, f]) => ({ id, name: f.name })),
      models: models.map((m) => ({
        id: m.id,
        kind: m.kind,
        name: m.name,
        family: m.family,
        added: Boolean(m.added),
        rough: Boolean(m.rough),
        cfg: m.cfg ?? 0,
        areas: m.areas ?? null,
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
      loras: shelf.loras().map((l) => ({ id: l.id, name: l.name, family: l.family, trigger: l.trigger ?? '', license: l.license ?? '', page: l.page ?? '', ready: installer.ready(l), ...installer.measure(l), install: installer.stateOf(l.id) })),
      items,
    };
  }

  let choosing = null;
  const adopt = async (path) => {
    if (machine?.reason) throw new Error('this Mac cannot run the engine');
    const { id, role, name } = await installer.adopt(path);
    return { ok: true, id, role, name };
  };
  /** Which of a repository's files are on the shelf already. */
  const marked = (found) => ({ ...found, files: found.files.map(({ sha256, ...f }) => ({ ...f, have: shelf.idOf(sha256) })) });

  const actions = {
    search: async ({ hub: where, family, role, query }) => ({ ok: true, found: await hub.search({ hub: where, family, role, query }) }),
    look: async ({ hub: where, repo }) => {
      if (!HUBS.includes(where) || !/^[\w.-]+\/[\w.-]+$/.test(String(repo))) throw Object.assign(new Error('no such repository'), { code: 'missing' });
      return { ok: true, ...marked(await hub.look(where, repo)) };
    },
    add: async ({ hub: where, repo, file }) => {
      if (machine?.reason) throw new Error('this Mac cannot run the engine');
      const { id } = shelf.add(await hub.entryFor(where, repo, file));
      return { ok: installer.start(id), id };
    },
    /** What was typed or pasted: a link to look into, or a file on this Mac to take in. */
    open: async ({ text }) => {
      const said = String(text ?? '').trim();
      const at = parseLink(said, source);
      if (at) return { ok: true, at };
      const path = pastedPath(said);
      if (!isAbsolute(path)) throw Object.assign(new Error('that is neither a link nor a file'), { code: 'link' });
      return adopt(path);
    },
    pick: async () => {
      choosing ??= askForFile().finally(() => (choosing = null));
      const path = await choosing;
      return path ? adopt(path) : { ok: false };
    },
    install: ({ model }) => {
      if (machine?.reason) throw new Error('this Mac cannot run the engine');
      return { ok: installer.start(model) };
    },
    'install/cancel': ({ model }) => ({ ok: installer.cancel(model) }),
    uninstall: ({ model }) => {
      if (studio.list().some((it) => isLive(it) && (it.model === model || it.loras?.some((l) => l.id === model)))) throw Object.assign(new Error('it is working right now'), { code: 'using' });
      return { ok: installer.remove(model) };
    },
    source: ({ source: next }) => {
      if (!HUBS.includes(next)) throw new Error('no such source');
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
      const [, where, repo] = /^cover\/(\w+)\/([\w.-]+\/[\w.-]+)$/.exec(path) ?? [];
      if (HUBS.includes(where)) {
        const cover = await hub.cover(where, repo).catch(() => null);
        return void res.writeHead(cover ? 200 : 404, cover ? { 'content-type': cover.type, 'cache-control': `private, max-age=${DAY}`, 'x-content-type-options': 'nosniff' } : {}).end(cover?.data);
      }
      const [, kind, name] = /^(file|preview|ref)\/([\w-]+(?:\.\w+)?)$/.exec(path) ?? [];
      if (kind === 'ref') return sendFile(req, res, join(studio.refsDir, name));
      const item = kind && studio.get(name);
      if (kind === 'file' && item?.file) return sendFile(req, res, join(studio.filesDir, item.file), url.searchParams.has('download') ? { download: item.file } : {});
      const frame = kind === 'preview' && studio.preview(name);
      if (frame) return void res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }).end(frame);
      res.writeHead(404).end();
    } catch (error) {
      send(res, error?.status ?? 400, { ok: false, code: error?.code ?? 'error', ...(error?.what ? { what: error.what } : {}), message: String(error?.message ?? error) });
    }
  }
  ctx.inject?.(['webServer'], (scope) => {
    scope.effect(() => scope.webServer.register({ kind: 'prefix', path: BASE, handler: (req, res) => void handle(req, res) }));
  });
}
