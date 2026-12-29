/**
 * What this Mac is, and whether it can run the engine at all. Whether a model suits it is lib/fit.mjs.
 *
 * @module @kadaliao/dsh-easy-model/lib/hardware
 */

import { execFile } from 'node:child_process';
import { totalmem } from 'node:os';
import { promisify } from 'node:util';
import { ENGINE } from './catalog.mjs';

const run = promisify(execFile);
const read = async (cmd, args) => {
  try {
    return (await run(cmd, args, { timeout: 5000 })).stdout.trim();
  } catch {
    return '';
  }
};

/** `reason` is why this machine cannot run it: 'platform', 'chip', 'macos', or '' when it can. */
export function verdictOf({ platform, appleSilicon, macOS }) {
  if (platform !== 'darwin') return 'platform';
  if (!appleSilicon) return 'chip';
  if (!(Number.parseInt(macOS, 10) >= ENGINE.minMacOS)) return 'macos';
  return '';
}

/** GPU cores in what `ioreg` prints about the GPU; 0 when it does not say. */
export const coresIn = (text) => Number(/"gpu-core-count" = (\d+)/.exec(text)?.[1] ?? 0);

export async function inspect() {
  const platform = process.platform;
  const memory = totalmem();
  if (platform !== 'darwin') return { platform, chip: '', gpuCores: 0, appleSilicon: false, macOS: '', memory, reason: 'platform' };
  // `hw.optional.arm64` tells the truth under Rosetta, where process.arch does not.
  const [chip, arm64, macOS, gpu] = await Promise.all([
    read('/usr/sbin/sysctl', ['-n', 'machdep.cpu.brand_string']),
    read('/usr/sbin/sysctl', ['-n', 'hw.optional.arm64']),
    read('/usr/bin/sw_vers', ['-productVersion']),
    read('/usr/sbin/ioreg', ['-rc', 'AGXAccelerator', '-d1']),
  ]);
  const found = { platform, chip, gpuCores: coresIn(gpu), appleSilicon: arm64 === '1', macOS, memory };
  return { ...found, reason: verdictOf(found) };
}
