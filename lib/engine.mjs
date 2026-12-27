/**
 * The engine: installing stable-diffusion.cpp's build, running its server on a
 * private Unix socket, and talking to it.
 *
 * @module @kadaliao/dsh-easy-model/lib/engine
 */

import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { ENGINE } from './catalog.mjs';
import { download, sizeOf } from './download.mjs';

const run = promisify(execFile);
const START_MS = 30_000;
/** Seconds without work before the engine gives the model's memory back. */
const IDLE_SECONDS = 120;
/** sockaddr_un holds 104 bytes on macOS, the closing zero included. */
const SOCKET_MAX = 103;

export class EngineError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** The socket under `dir`, or one in the temporary folder when that path is too long for a socket. */
export function socketPathFor(dir, version = ENGINE.version) {
  const near = join(dir, `sd-${version}.sock`);
  if (Buffer.byteLength(near) <= SOCKET_MAX) return near;
  return join(tmpdir(), `dsh-em-${createHash('sha256').update(near).digest('hex').slice(0, 16)}.sock`);
}

/** One JSON request over the socket. */
export function call(socketPath, method, path, body, { signal, timeout = 30_000 } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    const req = httpRequest(
      { socketPath, method, path, signal, headers: { host: 'localhost', ...(data ? { 'content-type': 'application/json', 'content-length': data.length } : {}) } },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('error', reject);
        res.on('end', () => {
          let json;
          try {
            json = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          } catch {
            json = {};
          }
          if (res.statusCode >= 200 && res.statusCode < 300) return resolve(json);
          const said = typeof json.error === 'string' ? json.error : json.error?.message;
          const error = new EngineError(json.code ?? 'http', said || json.message || `the engine answered HTTP ${res.statusCode}`);
          error.status = res.statusCode;
          reject(error);
        });
      },
    );
    req.setTimeout(timeout, () => req.destroy(new EngineError('timeout', 'the engine did not answer in time')));
    req.on('error', reject);
    req.end(data);
  });
}

/**
 * @param {{ dir: string, modelDir: string, log?: (line: string) => void }} options
 */
export function createEngine({ dir, modelDir, spawnImpl = spawn }) {
  const home = join(dir, 'engine', ENGINE.version);
  const binary = join(home, 'sd-server');
  const runDir = join(dir, 'run');
  const socketPath = socketPathFor(runDir);
  const pidFile = join(runDir, `sd-${ENGINE.version}.pid`);
  const logFile = join(runDir, 'engine.log');
  let child = null;
  let starting = null;

  const installed = () => existsSync(binary);
  const zip = join(dir, 'engine', ENGINE.file);
  /** Bytes of the engine here, a partial download included. */
  const arrived = () => (installed() ? ENGINE.bytes : Math.max(sizeOf(zip), sizeOf(`${zip}.part`)));
  const answers = () => call(socketPath, 'GET', '/sdcpp/v1/models/status', undefined, { timeout: 2000 }).then(() => true, () => false);

  async function install({ signal, onProgress } = {}) {
    if (installed()) return;
    await download({ urls: ENGINE.urls, dest: zip, bytes: ENGINE.bytes, sha256: ENGINE.sha256, signal, onProgress });
    // Unpacked aside and moved into place, so a half-unpacked engine is never taken for an installed one.
    const aside = `${home}.unpacking`;
    rmSync(aside, { recursive: true, force: true });
    mkdirSync(aside, { recursive: true });
    await run('/usr/bin/ditto', ['-xk', zip, aside]);
    chmodSync(join(aside, 'sd-server'), 0o755);
    rmSync(home, { recursive: true, force: true });
    renameSync(aside, home);
    rmSync(zip, { force: true });
  }

  function tail() {
    try {
      return readFileSync(logFile, 'utf8').trim().split('\n').slice(-6).join('\n');
    } catch {
      return '';
    }
  }

  async function launch() {
    if (!installed()) throw new EngineError('not-installed', 'the engine is not installed');
    mkdirSync(runDir, { recursive: true, mode: 0o700 });
    mkdirSync(modelDir, { recursive: true });
    // Another Harness process with the same home may be running it already.
    if (await answers()) return;
    rmSync(socketPath, { force: true });
    const out = openSync(logFile, 'w');
    const proc = spawnImpl(
      binary,
      ['--listen-ip', socketPath, '--model-dir', modelDir, '--weight-residency-ttl', String(IDLE_SECONDS), '--output-dir', join(runDir, 'output'), '--no-media-view'],
      { cwd: runDir, stdio: ['ignore', out, out] },
    );
    closeSync(out);
    child = proc;
    let failed = null;
    proc.once('error', (error) => (failed = error));
    proc.once('exit', (code, sig) => {
      failed ??= new Error(`the engine stopped (${sig ?? code})`);
      if (child === proc) child = null;
    });
    if (proc.pid) writeFileSync(pidFile, String(proc.pid));
    const until = Date.now() + START_MS;
    while (Date.now() < until) {
      if (failed) throw new EngineError('start', `${failed.message}\n${tail()}`.trim());
      if (await answers()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    proc.kill('SIGKILL');
    throw new EngineError('start', `the engine did not start in ${START_MS / 1000} seconds\n${tail()}`.trim());
  }

  return {
    socketPath,
    logFile,
    installed,
    arrived,
    install,
    tail,
    running: answers,
    /** Start it when it is not running; calls made meanwhile share one start. */
    ensure() {
      starting ??= launch().finally(() => (starting = null));
      return starting;
    },
    call: (method, path, body, options) => call(socketPath, method, path, body, options),
    /** Stop the engine this process started; one another process runs is left to it. */
    async stop() {
      const proc = child;
      if (!proc) return;
      child = null;
      const gone = new Promise((r) => proc.once('exit', r));
      proc.kill('SIGTERM');
      const force = setTimeout(() => proc.kill('SIGKILL'), 3000);
      await gone;
      clearTimeout(force);
      rmSync(socketPath, { force: true });
      rmSync(pidFile, { force: true });
    },
  };
}
