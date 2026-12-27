/**
 * Installing and removing models: one at a time, the engine first, files shared
 * between models fetched once.
 *
 * @module @kadaliao/dsh-easy-model/lib/installer
 */

import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE, FILES, MODELS, filesOf, modelOf, placeOf, urlsOf } from './catalog.mjs';
import { download, isWhole, sizeOf } from './download.mjs';

/**
 * @param {{ modelDir: string, engine: any, source?: () => string, onChange?: () => void, downloadImpl?: typeof download }} options
 */
export function createInstaller({ modelDir, engine, source = () => 'modelscope', onChange = () => {}, downloadImpl = download }) {
  /** Models asked for and not finished, in order. A failed one stays, with its error, until asked for again. */
  const jobs = new Map();
  let working = false;

  const pathOf = (id) => join(modelDir, placeOf(id));
  const has = (id) => isWhole(pathOf(id), FILES[id].bytes);
  const ready = (model) => engine.installed() && filesOf(model).every(has);

  /** Bytes to have and bytes here already, partly downloaded files included. */
  function measure(model) {
    const ids = filesOf(model);
    return {
      total: ids.reduce((sum, id) => sum + FILES[id].bytes, ENGINE.bytes),
      here: ids.reduce((sum, id) => sum + (has(id) ? FILES[id].bytes : Math.min(FILES[id].bytes, sizeOf(`${pathOf(id)}.part`))), engine.arrived()),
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
    if (!engine.installed()) {
      job.file = ENGINE.file;
      await engine.install({ signal, onProgress: track });
    }
    for (const id of filesOf(job.model)) {
      if (has(id)) continue;
      const file = FILES[id];
      Object.assign(job, { file: file.name, marks: [] });
      await downloadImpl({ urls: urlsOf(file, source()), dest: pathOf(id), bytes: file.bytes, sha256: file.sha256, signal, onProgress: track });
    }
  }

  async function work() {
    for (;;) {
      const job = [...jobs.values()].find((j) => j.status === 'waiting');
      if (!job) {
        // In the same breath as finding nothing, or a model asked for just now would wait for ever.
        working = false;
        return;
      }
      job.status = 'running';
      try {
        await fetchAll(job);
        jobs.delete(job.model.id);
      } catch (error) {
        if (job.stop.signal.aborted) jobs.delete(job.model.id);
        else Object.assign(job, { status: 'failed', error: { code: error?.code ?? 'download', message: String(error?.message ?? error) } });
      }
      onChange();
    }
  }

  return {
    ready,
    measure,
    start(id) {
      const model = modelOf(id);
      if (!model || ready(model)) return false;
      if (['waiting', 'running'].includes(jobs.get(id)?.status)) return true;
      jobs.delete(id);
      jobs.set(id, { model, status: 'waiting', stop: new AbortController(), phase: 'download', file: '', rate: 0, marks: [] });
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
    /** Delete a model's files, except those another installed or arriving model uses. */
    remove(id) {
      const model = modelOf(id);
      if (!model || jobs.get(id)?.status === 'running') return false;
      jobs.delete(id);
      const kept = new Set(MODELS.filter((m) => m.id !== id && (ready(m) || jobs.has(m.id))).flatMap(filesOf));
      for (const file of filesOf(model)) {
        if (kept.has(file)) continue;
        rmSync(pathOf(file), { force: true });
        rmSync(`${pathOf(file)}.part`, { force: true });
      }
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
