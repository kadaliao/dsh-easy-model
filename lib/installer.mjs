/**
 * Installing and removing models and LoRAs: one at a time, the engine first,
 * files shared between models fetched once; and taking in files already here.
 *
 * @module @kadaliao/dsh-easy-model/lib/installer
 */

import { constants, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { ENGINE } from './catalog.mjs';
import { RESERVE, download, freeBytes, isWhole, sizeOf } from './download.mjs';
import { CATALOG } from './shelf.mjs';
import { identify, shapesOfFile } from './weights.mjs';

const coded = (code, message, more) => Object.assign(new Error(message), { code, ...more });

/**
 * @param {{ modelDir: string, engine: any, shelf?: ReturnType<import('./shelf.mjs').createShelf>, source?: () => string, onChange?: () => void, downloadImpl?: typeof download }} options
 */
export function createInstaller({ modelDir, engine, shelf = CATALOG, source = () => 'modelscope', onChange = () => {}, downloadImpl = download }) {
  /** What was asked for and is not finished, in order. A failed one stays, with its error, until asked for again. */
  const jobs = new Map();
  let working = false;

  const { fileOf, filesOf, itemOf } = shelf;
  const pathOf = (id) => join(modelDir, shelf.placeOf(id));
  const has = (id) => isWhole(pathOf(id), fileOf(id).bytes);
  // A LoRA is only a file; what it goes with brings the engine.
  const ready = (item) => (item.kind === 'lora' || engine.installed()) && filesOf(item).every(has);

  /** Bytes to have and bytes here already, partly downloaded files included. */
  function measure(item) {
    const ids = filesOf(item);
    const lora = item.kind === 'lora';
    return {
      total: ids.reduce((sum, id) => sum + fileOf(id).bytes, lora ? 0 : ENGINE.bytes),
      here: ids.reduce((sum, id) => sum + (has(id) ? fileOf(id).bytes : Math.min(fileOf(id).bytes, sizeOf(`${pathOf(id)}.part`))), lora ? 0 : engine.arrived()),
    };
  }

  async function fetchAll(job) {
    const { signal } = job.stop;
    const track = ({ phase, received }) => {
      job.phase = phase;
      const now = Date.now();
      // Speed over the last few seconds, from the first reading in that window.
      job.marks = [...job.marks.filter((m) => now - m.at < 5000 && m.received <= received), { at: now, received }].slice(-200);
      const first = job.marks[0];
      job.rate = now - first.at > 500 ? ((received - first.received) * 1000) / (now - first.at) : job.rate;
    };
    if (job.item.kind !== 'lora' && !engine.installed()) {
      job.file = ENGINE.file;
      await engine.install({ signal, onProgress: track });
    }
    for (const id of filesOf(job.item)) {
      if (has(id)) continue;
      const file = fileOf(id);
      const urls = shelf.urlsOf(id, source());
      if (urls.length === 0) throw coded('gone', `${file.name} is no longer in the model folder; add it again`);
      Object.assign(job, { file: file.name, marks: [] });
      await downloadImpl({ urls, dest: pathOf(id), bytes: file.bytes, sha256: file.sha256, signal, onProgress: track });
    }
  }

  async function work() {
    for (;;) {
      const job = [...jobs.values()].find((j) => j.status === 'waiting');
      if (!job) {
        // In the same breath as finding nothing, or one asked for just now would wait for ever.
        working = false;
        return;
      }
      job.status = 'running';
      try {
        await fetchAll(job);
        jobs.delete(job.item.id);
      } catch (error) {
        if (job.stop.signal.aborted) jobs.delete(job.item.id);
        else Object.assign(job, { status: 'failed', error: { code: error?.code ?? 'download', message: String(error?.message ?? error) } });
      }
      onChange();
    }
  }

  const jobFor = (item, status, phase) => ({ item, status, phase, stop: new AbortController(), file: '', rate: 0, marks: [] });

  return {
    ready,
    measure,
    start(id) {
      const item = itemOf(id);
      if (!item || ready(item)) return false;
      if (['waiting', 'running'].includes(jobs.get(id)?.status)) return true;
      jobs.delete(id);
      jobs.set(id, jobFor(item, 'waiting', 'download'));
      if (!working) {
        working = true;
        void work();
      }
      return true;
    },
    /** Stop a download; what has arrived stays, so starting again carries on. */
    cancel(id) {
      const job = jobs.get(id);
      if (!job) return false;
      job.stop.abort();
      if (job.status !== 'running') jobs.delete(id);
      return true;
    },
    /**
     * Take in a weight file that is on this Mac already and put it on the shelf. On the same disk it is a clone, which
     * takes neither time nor space. An added model then fetches the rest of what it needs.
     */
    async adopt(path) {
      const extension = extname(path).toLowerCase();
      let found;
      try {
        found = statSync(path);
      } catch {
        throw coded('missing', 'there is no such file');
      }
      if (!found.isFile() || !['.safetensors', '.gguf'].includes(extension)) throw coded('format', 'it has to be a .safetensors or .gguf file');
      const what = identify(await shapesOfFile(path));
      if (!what.role || !what.family) throw coded('unfit', 'no model here can use that file', { what: what.name });
      // The time is part of where it came from: a LoRA trained again lands in the same place at the same size.
      const entry = shelf.add({ role: what.role, family: what.family, name: basename(path, extname(path)).slice(0, 120), extension, bytes: found.size, ...(what.rough ? { rough: true } : {}), from: `file:${path}#${Math.round(found.mtimeMs)}` });
      const dest = pathOf(entry.id);
      if (!has(entry.id) && !jobs.has(entry.id)) {
        const job = jobFor(itemOf(entry.id), 'running', 'copy');
        jobs.set(entry.id, job);
        try {
          mkdirSync(dirname(dest), { recursive: true });
          if (statSync(dirname(dest)).dev !== found.dev && freeBytes(dirname(dest)) < found.size + RESERVE) throw coded('disk', 'not enough disk space');
          await copyFile(path, `${dest}.part`, constants.COPYFILE_FICLONE);
          job.stop.signal.throwIfAborted();
          renameSync(`${dest}.part`, dest);
        } catch (error) {
          rmSync(`${dest}.part`, { force: true });
          shelf.remove(entry.id);
          throw job.stop.signal.aborted ? coded('cancelled', 'cancelled') : error;
        } finally {
          jobs.delete(entry.id);
        }
      }
      onChange();
      if (entry.role === 'model') this.start(entry.id);
      return entry;
    },
    /** Delete a model's or LoRA's files, except those another installed or arriving one uses. */
    remove(id) {
      const item = itemOf(id);
      if (!item || jobs.get(id)?.status === 'running') return false;
      jobs.delete(id);
      const kept = new Set(shelf.models().filter((m) => m.id !== id && (ready(m) || jobs.has(m.id))).flatMap(filesOf));
      for (const file of filesOf(item)) {
        if (kept.has(file)) continue;
        rmSync(pathOf(file), { force: true });
        rmSync(`${pathOf(file)}.part`, { force: true });
      }
      shelf.remove(id);
      onChange();
      return true;
    },
    stateOf(id) {
      const job = jobs.get(id);
      return job ? { status: job.status, phase: job.phase, file: job.file, rate: Math.round(job.rate), ...(job.error ? { error: job.error } : {}) } : null;
    },
    close() {
      for (const job of jobs.values()) job.stop.abort();
    },
  };
}
