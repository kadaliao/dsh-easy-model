/**
 * Whether a model suits this Mac, and how long it should take here: worked out
 * from the chip before the first run, from what was made here after it.
 *
 * @module @kadaliao/dsh-easy-model/lib/fit
 */

import { MODELS } from './catalog.mjs';
import { RESERVE } from './download.mjs';

const GB = 1024 ** 3;

/**
 * What one GPU core of each generation does next to one of an M1 Max, where every `pace` in the catalog was measured.
 * From the prompt-processing column (Q4_0, bound by GPU compute as these models are) of llama.cpp's table of Macs,
 * https://github.com/ggml-org/llama.cpp/discussions/4167, where a generation's figure per core barely moves between
 * its smallest and its largest chip.
 */
const PER_CORE = { 1: 1, 2: 1.07, 3: 1.13, 4: 1.35 };
const NEWEST = Math.max(...Object.keys(PER_CORE).map(Number));
const MEASURED_ON = 32;

/** This Mac's GPU next to the M1 Max's; null when unknown. Later chips do at least what the newest one known does. */
export function speedOf({ chip, gpuCores }) {
  const generation = Number(/\bM(\d+)\b/.exec(chip ?? '')?.[1]);
  if (!generation || !(gpuCores > 0)) return null;
  return { times: (PER_CORE[Math.min(generation, NEWEST)] * gpuCores) / MEASURED_ON, atLeast: generation > NEWEST };
}

/**
 * How much there is to compute: megapixels, over frames and steps. A picture to work from is computed along with it, and
 * with guidance every step is computed twice.
 */
export const workOf = ({ width, height, frames = 1, steps, cfg = 1, refs = [] }, perRef = 0) => ((width * height) / 1e6) * frames * steps * (cfg > 1 ? 2 : 1) * (1 + perRef * refs.length);

/**
 * Seconds for the next run are `load + unit × work`. `measured` when it comes from runs on this Mac, `atMost` when the
 * chip is newer than the figures; null when nothing can be said, as for an added model of a kind never measured.
 */
export function paceOf(model, machine, items = []) {
  const { load, unit, perRef = 0 } = model.pace ?? { load: 0, unit: 1 };
  const factors = items
    .filter((it) => it.model === model.id && it.status === 'done' && it.doneAt > it.startedAt)
    .slice(0, 5)
    .map((it) => (it.doneAt - it.startedAt) / 1000 / (load + unit * workOf(it, perRef)))
    .sort((a, b) => a - b);
  if (factors.length > 0) {
    // The middle one: a run while the Mac was busy with something else can take twice as long.
    const factor = factors[(factors.length - 1) >> 1];
    return { load: load * factor, unit: unit * factor, perRef, measured: true, atMost: false };
  }
  const speed = model.pace && speedOf(machine);
  return speed && { load, unit: unit / speed.times, perRef, measured: false, atMost: speed.atLeast };
}

/** What a card names a time for: one ordinary picture, or a two-second clip. */
export const SAMPLES = { image: { width: 1024, height: 1024 }, video: { width: 832, height: 480, frames: 49 } };
const sampleOf = (model) => (model.areas ? { width: Math.sqrt(model.areas.standard), height: Math.sqrt(model.areas.standard) } : SAMPLES[model.kind]);
const PATIENCE = { image: 180, video: 420 };

/**
 * `verdict`: 'good', 'slow' (it works, but takes its time or crowds other apps out of memory) or 'no'. `why` names what
 * holds it back: 'memory', 'tight', 'speed'. `short` is the disk space still to be freed for it, in bytes.
 */
export function fitOf(model, machine, { left = 0, free = 0, items = [] } = {}) {
  const pace = paceOf(model, machine, items);
  const seconds = pace && pace.load + pace.unit * workOf({ ...sampleOf(model), steps: model.steps, cfg: model.cfg });
  // macOS and the apps that are open want memory too: 4 GB at the very least, 8 GB to go on working beside it.
  const why = [];
  if (machine.memory < model.memory + 4 * GB) why.push('memory');
  else if (machine.memory < model.memory + 8 * GB) why.push('tight');
  // A time that is only an upper bound is no reason to call it slow.
  if (!pace?.atMost && seconds > PATIENCE[model.kind]) why.push('speed');
  return {
    verdict: machine.reason || why.includes('memory') ? 'no' : why.length > 0 ? 'slow' : 'good',
    why,
    seconds: seconds && Math.round(seconds),
    sample: sampleOf(model),
    memory: model.memory,
    short: left > 0 ? Math.max(0, left + RESERVE - free) : 0,
    pace,
  };
}

/** The model to install first of each kind: the best verdict, then the order of the catalog. */
export function picksOf(fits) {
  const rank = { good: 0, slow: 1, no: 2 };
  return ['image', 'video'].flatMap((kind) => MODELS.filter((m) => m.kind === kind && fits[m.id].verdict !== 'no').sort((a, b) => rank[fits[a.id].verdict] - rank[fits[b.id].verdict]).slice(0, 1).map((m) => m.id));
}
