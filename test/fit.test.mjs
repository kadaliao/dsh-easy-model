import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MODELS, modelOf } from '../lib/catalog.mjs';
import { SAMPLES, fitOf, paceOf, picksOf, speedOf, workOf } from '../lib/fit.mjs';
import { coresIn } from '../lib/hardware.mjs';

const GB = 1024 ** 3;
const mac = (chip, gpuCores, memory) => ({ chip: chip && `Apple ${chip}`, gpuCores, memory: memory * GB, reason: '' });
const here = mac('M1 Max', 32, 32);
const klein = modelOf('flux2-klein-4b');
const wan = modelOf('wan22-5b');
const run = (model, seconds, more = {}) => ({ model: model.id, status: 'done', ...SAMPLES[model.kind], steps: model.steps, startedAt: 1000, doneAt: 1000 + seconds * 1000, ...more });

test('reads the GPU cores ioreg prints', () => {
  assert.equal(coresIn('  "model" = "Apple M1 Max"\n  "gpu-core-count" = 32\n'), 32);
  assert.equal(coresIn(''), 0);
});

test('a chip is compared by its generation and its cores', () => {
  assert.deepEqual(speedOf(here), { times: 1, atLeast: false });
  assert.equal(speedOf(mac('M1', 8, 16)).times, 0.25);
  assert.ok(speedOf(mac('M4 Max', 40, 64)).times > 1.5);
  assert.deepEqual(speedOf(mac('M9', 32, 64)), { ...speedOf(mac('M4', 32, 64)), atLeast: true });
  assert.equal(speedOf(mac('', 10, 16)), null);
  assert.equal(speedOf(mac('M2', 0, 16)), null);
});

test('memory decides whether a model runs, then whether it leaves room for anything else', () => {
  const verdict = (model, memory) => fitOf(model, mac('M4 Max', 40, memory)).verdict;
  assert.deepEqual([8, 16, 32].map((n) => verdict(klein, n)), ['no', 'good', 'good']);
  assert.deepEqual([8, 16, 24].map((n) => verdict(wan, n)), ['no', 'slow', 'good']);
  assert.deepEqual(fitOf(wan, mac('M4', 10, 16)).why, ['tight']);
  assert.equal(fitOf(klein, { ...here, reason: 'macos' }).verdict, 'no');
});

test('a slow chip makes a model slow, unless the time is only an upper bound', () => {
  const heavy = { ...klein, pace: { load: 0, unit: 50 } };
  assert.deepEqual(fitOf(heavy, here).why, ['speed']);
  assert.deepEqual(fitOf(heavy, mac('M9', 32, 32)).why, []);
  assert.equal(fitOf(heavy, mac('', 0, 32)).seconds, null);
});

test('what was made here replaces the estimate, whatever size it was', () => {
  const guess = fitOf(klein, here).seconds;
  const twice = fitOf(klein, here, { items: [run(klein, guess * 2), { ...run(klein, 9), status: 'failed' }, run(wan, 9)] });
  assert.ok(Math.abs(twice.seconds - guess * 2) <= 1);
  assert.equal(twice.pace.measured, true);
  const small = { width: 768, height: 768, refs: ['a.png'] };
  const { load, unit, perRef } = klein.pace;
  const pace = paceOf(klein, mac('M9', 8, 16), [run(klein, load + unit * workOf({ ...small, steps: 4 }, perRef), small)]);
  assert.ok(Math.abs(pace.unit - unit) < 0.01 && !pace.atMost);
});

test('one run on a busy Mac does not make a model slow', () => {
  const usual = fitOf(klein, here).seconds;
  const items = [run(klein, usual * 5), run(klein, usual), run(klein, usual)];
  assert.ok(Math.abs(fitOf(klein, here, { items }).seconds - usual) <= 1);
  assert.equal(fitOf(klein, here, { items }).verdict, 'good');
});

test('the disk space still missing counts what the download leaves free', () => {
  assert.equal(fitOf(klein, here, { left: 5e9, free: 5e9 }).short, 2 * GB);
  assert.equal(fitOf(klein, here, { left: 5e9, free: 5e10 }).short, 0);
  assert.equal(fitOf(klein, here, { left: 0, free: 0 }).short, 0);
});

test('picks one of each kind, the best that runs', () => {
  const fits = (verdicts) => Object.fromEntries(MODELS.map((m) => [m.id, { verdict: verdicts[m.id] ?? 'no' }]));
  assert.deepEqual(picksOf(fits({ 'flux2-klein-4b': 'slow', 'z-image-turbo': 'good', 'wan22-5b': 'slow' })), ['z-image-turbo', 'wan22-5b']);
  assert.deepEqual(picksOf(fits({})), []);
});

test('an added model of a kind never measured has a time only once it has run', () => {
  const xl = { id: 'xl', kind: 'image', steps: 25, cfg: 5, memory: 8 * GB, pace: null };
  assert.deepEqual([fitOf(xl, here).seconds, fitOf(xl, here).pace, fitOf(xl, here).verdict], [null, null, 'good']);
  const again = fitOf(xl, here, { items: [run(xl, 50, { cfg: 5 })] });
  assert.deepEqual([again.seconds, again.pace.measured], [50, true]);
  assert.equal(workOf({ ...SAMPLES.image, steps: 10, cfg: 4 }), 2 * workOf({ ...SAMPLES.image, steps: 10, cfg: 1 }));
});
