/**
 * Fetch one large file: resumable, checked against its SHA-256, and only put
 * under its real name once it is whole.
 *
 * @module @kadaliao/dsh-easy-model/lib/download
 */

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, mkdirSync, renameSync, rmSync, statSync, statfsSync } from 'node:fs';
import { dirname } from 'node:path';
import { once } from 'node:events';

/** No bytes for this long: drop the connection and carry on from where it stopped. */
const STALL_MS = 30_000;
const ATTEMPTS = 6;
/** Left free on the disk after a download. */
/** Disk space a download leaves free. */
export const RESERVE = 2 * 1024 ** 3;

export const sizeOf = (path) => {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
};

export const isWhole = (path, bytes) => sizeOf(path) === bytes;

export function freeBytes(dir) {
  const s = statfsSync(dir);
  return Number(s.bavail) * Number(s.bsize);
}

export async function sha256Of(path, signal) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path, { highWaterMark: 1 << 20, signal })) hash.update(chunk);
  return hash.digest('hex');
}

export class DownloadError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const wait = (ms, signal) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(done, ms);
    function done() {
      signal?.removeEventListener('abort', stop);
      resolve();
    }
    function stop() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    if (signal?.aborted) stop();
    else signal?.addEventListener('abort', stop, { once: true });
  });

/** One connection's worth: append to `part` until the body ends. */
async function pull(url, part, bytes, { signal, onBytes, fetchImpl, stallMs }) {
  const have = sizeOf(part);
  const stall = new AbortController();
  let timer;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stall.abort(new DownloadError('stalled', 'the connection stalled')), stallMs);
  };
  alive();
  let out;
  try {
    const res = await fetchImpl(url, {
      headers: have > 0 ? { range: `bytes=${have}-` } : {},
      signal: signal ? AbortSignal.any([signal, stall.signal]) : stall.signal,
    });
    if (!res.ok || !res.body) {
      await res.body?.cancel?.().catch(() => {});
      throw new DownloadError('http', `HTTP ${res.status} from ${new URL(url).host}`);
    }
    // A server that ignores the range sends the file from its start.
    const start = res.status === 206 ? have : 0;
    out = createWriteStream(part, { flags: start > 0 ? 'a' : 'w' });
    let got = start;
    onBytes(got);
    for await (const chunk of res.body) {
      alive();
      got += chunk.length;
      if (got > bytes) throw new DownloadError('size', 'the file is larger than expected');
      if (!out.write(chunk)) await once(out, 'drain');
      onBytes(got);
    }
  } finally {
    clearTimeout(timer);
    if (out) await new Promise((resolve) => out.end(resolve));
  }
}

/**
 * @param {{ urls: string[], dest: string, bytes: number, sha256: string, signal?: AbortSignal,
 *   onProgress?: (p: { phase: 'download' | 'verify', received: number }) => void,
 *   fetchImpl?: typeof fetch, stallMs?: number, retryMs?: number }} job
 */
export async function download({ urls, dest, bytes, sha256, signal, onProgress = () => {}, fetchImpl = fetch, stallMs = STALL_MS, retryMs = 1000 }) {
  if (isWhole(dest, bytes)) return dest;
  mkdirSync(dirname(dest), { recursive: true });
  const part = `${dest}.part`;
  if (sizeOf(part) > bytes) rmSync(part, { force: true });
  const missing = bytes - sizeOf(part);
  if (freeBytes(dirname(dest)) < missing + RESERVE) {
    throw new DownloadError('disk', `not enough disk space: ${(missing / 1e9).toFixed(1)} GB to download, plus 2 GB kept free`);
  }
  let last;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    signal?.throwIfAborted();
    const before = sizeOf(part);
    try {
      if (before < bytes) await pull(urls[attempt % urls.length], part, bytes, { signal, fetchImpl, stallMs, onBytes: (received) => onProgress({ phase: 'download', received }) });
      if (sizeOf(part) < bytes) throw new DownloadError('short', 'the connection closed early');
      onProgress({ phase: 'verify', received: bytes });
      if ((await sha256Of(part, signal)) !== sha256) {
        rmSync(part, { force: true });
        throw new DownloadError('checksum', 'the file does not match its checksum');
      }
      renameSync(part, dest);
      return dest;
    } catch (error) {
      signal?.throwIfAborted();
      if (error?.code === 'ENOSPC') throw new DownloadError('disk', 'the disk is full');
      if (error?.code === 'size') rmSync(part, { force: true });
      last = error;
      // A connection that moved the file forward does not use up an attempt.
      if (sizeOf(part) > before) attempt = -1;
      await wait(retryMs * Math.min(8, 2 ** Math.max(0, attempt)), signal);
    }
  }
  throw last;
}
