/**
 * Everything that can be installed: the catalog's models, and the models and
 * LoRAs the user added, which are kept in `added.json`.
 *
 * @module @kadaliao/dsh-easy-model/lib/shelf
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FILES, MODELS, modelOf as builtIn, urlsOf } from './catalog.mjs';

const GB = 1024 ** 3;

/**
 * The kinds of model an added file can be. `like` is the catalog's model whose encoder, decoder and settings it takes,
 * with `slot` the one part it replaces; a family without one is a single file that needs `spare` bytes of memory on top.
 * `raw` is how to run the version it was distilled from, `named` how that one is called.
 */
export const FAMILIES = {
  'z-image': { name: 'Z-Image', like: 'z-image-turbo', slot: 'diffusion_model', raw: { named: /z[-_ ]?image(?=$|[-_. ]?(?:base|gguf|fp\d|bf\d|q\d)|\/|\.)/i, recipe: 'z-image' } },
  'klein-4b': { name: 'FLUX.2 Klein 4B', like: 'flux2-klein-4b', slot: 'diffusion_model', raw: { named: /klein[-_ ]?base|base[-_ ]?4b/i, recipe: 'flux2-klein-base-4b' } },
  'wan22-5b': { name: 'Wan2.2 5B', like: 'wan22-5b', slot: 'diffusion_model' },
  sdxl: { name: 'SDXL', slot: 'model', spare: 2 * GB, model: { kind: 'image', recipe: 'sdxl-checkpoint', steps: 25, cfg: 5, sampler: 'dpm++2m', scheduler: 'karras', maxRefs: 0, grid: 64 } },
  sd1: {
    name: 'SD 1.5', slot: 'model', spare: 2.5 * GB,
    model: { kind: 'image', recipe: 'sd1-checkpoint', steps: 25, cfg: 7, sampler: 'dpm++2m', scheduler: 'karras', maxRefs: 0, grid: 64, areas: { small: 512 * 512, standard: 640 * 640 } },
  },
};

/** Names given to models made to need only a few steps. Their layers look like any other's. */
const QUICK = /turbo|lightning|hyper|lcm|dmd|distill|few[-_ ]?step|\d[-_ ]?steps?\b/i;

const CATEGORY = { diffusion_model: 'diffusion_models', model: 'checkpoints' };

/** A short name in plain letters for the file on disk; what the user sees is the entry's own name. */
const slug = (text) => text.normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/^[-_]+|[-_]+$/g, '').slice(0, 48).toLowerCase() || 'file';

/** An entry as something to install and draw with, shaped like the catalog's models. */
function modelFrom(entry) {
  const family = FAMILIES[entry.family];
  const base = family.like ? builtIn(family.like) : family.model;
  const replaced = family.like ? FILES[base.slots[family.slot]].bytes : 0;
  const said = `${entry.from ?? ''} ${entry.name}`;
  const quick = QUICK.test(said);
  const raw = !quick && family.raw?.named.test(said);
  const own = {};
  if (raw) Object.assign(own, { recipe: family.raw.recipe, steps: 20, cfg: 4 });
  else if (quick && !family.like) Object.assign(own, { steps: Number(/(\d+)[-_ ]?steps?\b/i.exec(said)?.[1]) || 6, cfg: 1 });
  else if (base.kind === 'image') own.cfg = base.cfg ?? 1;
  // It has learnt already what the catalog's LoRA would teach it.
  if (quick && base.lora) own.lora = undefined;
  return {
    ...base,
    ...own,
    id: entry.id,
    name: entry.name,
    family: entry.family,
    slots: { ...base.slots, [family.slot]: entry.id },
    license: entry.license ?? '',
    page: entry.page ?? '',
    memory: (family.like ? base.memory - replaced : family.spare) + entry.bytes,
    pace: base.pace ?? null,
    rough: Boolean(entry.rough),
    added: true,
  };
}

/** @param {{ dir?: string }} options without `dir` the shelf holds the catalog alone and keeps nothing */
export function createShelf({ dir = '' } = {}) {
  const index = dir && join(dir, 'added.json');
  let entries = [];
  /** Read again before every change: the desktop app and the web one may both be open on the same folder. */
  function load() {
    try {
      entries = JSON.parse(readFileSync(index, 'utf8')).entries.filter((e) => typeof e?.id === 'string' && FAMILIES[e.family] && ['lora', 'model'].includes(e.role) && e.bytes > 0);
    } catch {
      // Nothing added yet.
    }
  }
  load();
  function save() {
    if (!index) return;
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${index}.tmp`, JSON.stringify({ entries }, null, 2));
    renameSync(`${index}.tmp`, index);
  }
  const entryOf = (id) => entries.find((e) => e.id === id);
  const asLora = (e) => ({ ...e, kind: 'lora', slots: { lora: e.id } });

  const shelf = {
    entryOf,
    /** The entry a file with this checksum has, or ''. */
    idOf: (sha256) => (sha256 && entries.find((e) => e.sha256 === sha256)?.id) || '',
    models: () => [...MODELS, ...entries.filter((e) => e.role === 'model').map(modelFrom)],
    loras: () => entries.filter((e) => e.role === 'lora').map(asLora),
    modelOf: (id) => builtIn(id) ?? (entryOf(id)?.role === 'model' ? modelFrom(entryOf(id)) : undefined),
    loraOf: (id) => (entryOf(id)?.role === 'lora' ? asLora(entryOf(id)) : undefined),
    /** A model or a LoRA: whatever has files to install. */
    itemOf: (id) => shelf.modelOf(id) ?? shelf.loraOf(id),
    fileOf: (id) => FILES[id] ?? entryOf(id),
    filesOf: (item) => [...Object.values(item.slots), ...(item.lora ? [item.lora] : [])],
    /** Where a file sits under the model folder; also the id the engine knows it by. */
    placeOf(id) {
      const file = shelf.fileOf(id);
      return `${file.category}/${file.file ?? file.name}`;
    },
    /** Where a file can be fetched from; nowhere when it was copied from this Mac. */
    urlsOf: (id, source) => (FILES[id] ? urlsOf(FILES[id], source) : (entryOf(id)?.urls ?? [])),
    /**
     * Put a file on the shelf. The same file is not added twice; found in another place, it can be fetched from there too.
     * @param {{ role: string, family: string, name: string, extension: string, bytes: number, sha256?: string, urls?: string[],
     *   from?: string, trigger?: string, license?: string, page?: string }} found
     */
    add(found) {
      load();
      const same = entries.find((e) => (found.sha256 ? e.sha256 === found.sha256 : found.from && e.from === found.from && e.bytes === found.bytes));
      if (same) {
        const more = (found.urls ?? []).filter((url) => !same.urls?.includes(url));
        if (same.urls && more.length > 0) {
          same.urls = [...more, ...same.urls];
          save();
        }
        return same;
      }
      const id = `my-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5).padEnd(3, '0')}`;
      const { extension, ...rest } = found;
      const entry = { id, ...rest, category: found.role === 'lora' ? 'loras' : CATEGORY[FAMILIES[found.family].slot], file: `${slug(found.name)}-${id.slice(3)}${extension}`, addedAt: Date.now() };
      entries.push(entry);
      save();
      return entry;
    },
    remove(id) {
      load();
      const at = entries.findIndex((e) => e.id === id);
      if (at === -1) return false;
      entries.splice(at, 1);
      save();
      return true;
    },
  };
  return shelf;
}

/** The catalog alone. */
export const CATALOG = createShelf();
