import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHub, parseLink } from '../lib/hub.mjs';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
const SHA = 'a'.repeat(64);
/** A safetensors file with the given tensors. */
const safetensors = (shapes) => {
  const json = Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(shapes).map(([k, shape]) => [k, { dtype: 'F16', shape, data_offsets: [0, 0] }]))));
  const size = Buffer.alloc(8);
  size.writeBigUInt64LE(BigInt(json.length));
  return Buffer.concat([size, json]);
};
const ZLORA = safetensors({ 'diffusion_model.layers.0.attention.to_q.lora_A.weight': [16, 3840], 'diffusion_model.layers.0.attention.to_q.lora_B.weight': [3840, 16] });

/** A hub that answers from a table of address pieces, and remembers what it was asked. */
function setup(answers) {
  const asked = [];
  const fetchImpl = async (url, { headers }) => {
    asked.push(url);
    const [, answer] = Object.entries(answers).find(([piece]) => decodeURIComponent(url).includes(piece)) ?? [];
    const body = typeof answer === 'function' ? answer(url) : answer;
    if (body instanceof Error) throw body;
    if (typeof body === 'number' || body === undefined) return new Response('', { status: body ?? 404 });
    if (!Buffer.isBuffer(body)) return Response.json(body);
    const [, from, to] = /bytes=(\d+)-(\d+)/.exec(headers.range ?? '') ?? [];
    return new Response(from ? body.subarray(Number(from), Number(to) + 1) : body, { status: from ? 206 : 200, headers: { 'content-type': 'image/png' } });
  };
  return { hub: createHub({ fetchImpl }), asked };
}
const ms = (id, more = {}) => ({ id, display_name: id.split('/')[1], downloads: 1, likes: 0, license: 'apache-2.0', tags: ['library:lora'], file_size: 2e8, ...more });

test('reads repositories and files out of links', () => {
  const at = (hub, repo, file = '') => ({ hub, repo, file });
  assert.deepEqual(parseLink('https://huggingface.co/a/b'), at('huggingface', 'a/b'));
  assert.deepEqual(parseLink('https://huggingface.co/a/b/blob/main/x%20y/c.safetensors?download=true'), at('huggingface', 'a/b', 'x y/c.safetensors'));
  assert.deepEqual(parseLink(' modelscope.cn/models/a/b.1/files '), at('modelscope', 'a/b.1'));
  assert.deepEqual(parseLink('a/b', 'huggingface'), at('huggingface', 'a/b'));
  for (const text of ['', 'cat', '/Users/me/a.gguf', 'https://example.com/a/b', 'x/a.gguf']) assert.equal(parseLink(text), null, text);
});

test('the ModelScope search asks once, sorts whole models from LoRAs, and leaves out what cannot or should not be shown', async () => {
  const models = [ms('a/ink-lora', { downloads: 5 }), ms('a/style', { downloads: 9 }), ms('b/Z-Image-GGUF', { file_size: 3e10 }), ms('c/nsfw-lora'), ms('d/美胸-lora'), ms('e/lora-mlx'), ms('f/lora', { gated: true })];
  const { hub, asked } = setup({ 'openapi/v1/models?': { data: { models } } });
  const loras = await hub.search({ hub: 'modelscope', family: 'z-image', role: 'lora', query: ' 水墨 ' });
  assert.deepEqual(loras.map((m) => m.repo), ['a/style', 'a/ink-lora']);
  assert.equal(loras[0].license, 'Apache-2.0');
  assert.equal(asked.length, 1);
  assert.equal(new URL(asked[0]).searchParams.get('search'), 'Z-Image 水墨');
  assert.deepEqual((await hub.search({ hub: 'modelscope', family: 'z-image', role: 'model' })).map((m) => m.repo), ['b/Z-Image-GGUF']);
  await assert.rejects(hub.search({ hub: 'modelscope', family: 'nope', role: 'lora' }), { code: 'ask' });
});

test('the Hugging Face search joins what is made from each base, the most downloaded first', async () => {
  const card = { license: 'mit', widget: [{ output: { url: 'https://huggingface.co/a/x/resolve/main/1.png' } }] };
  const { hub, asked } = setup({
    'adapter:Tongyi-MAI/Z-Image-Turbo': [{ id: 'a/x', downloads: 1, tags: [], cardData: card }, { id: 'a/adult', downloads: 99, tags: ['not-for-all-audiences'] }],
    'adapter:Tongyi-MAI/Z-Image&': [{ id: 'a/y', downloads: 7, tags: [], siblings: [{ rfilename: 'README.md' }, { rfilename: 'my pics/2.jpg' }] }, { id: 'a/x', downloads: 1, tags: [], cardData: card }],
    '1.png': PNG,
    'a/y/resolve/main/my pics/2.jpg': PNG,
  });
  assert.deepEqual((await hub.search({ hub: 'huggingface', family: 'z-image', role: 'lora' })).map((m) => m.repo), ['a/y', 'a/x']);
  const before = asked.length;
  assert.deepEqual(await hub.cover('huggingface', 'a/x'), { type: 'image/png', data: PNG });
  assert.equal(asked.length, before + 1);
  assert.ok(await hub.cover('huggingface', 'a/y'));
});

test('opening a repository says what each file is, and only a fitting one can be added', async () => {
  let drops = 1;
  const { hub } = setup({
    'openapi/v1/models/a/b': { data: { display_name: '水墨', license: 'mit', versions: [{ trigger_words: ['inkwash'] }] } },
    'a/b/repo/files': { Data: { Files: [['l.safetensors', 900], ['big.safetensors', 1000], ['other.gguf', 50], ['z.safetensors', 2000], ['m-00001-of-00002.safetensors', 70], ['README.md', 3]].map(([Path, Size]) => ({ Type: 'blob', Path, Size, Sha256: SHA })) } },
    // The first connection is dropped, as some networks do.
    'l.safetensors': () => (drops-- > 0 ? new TypeError('fetch failed') : ZLORA),
    'big.safetensors': ZLORA,
    'other.gguf': Buffer.from('nonsense'),
    'z.safetensors': safetensors({ 'decoder.x.weight': [1, 2] }),
  });
  const found = await hub.look('modelscope', 'a/b');
  assert.deepEqual(found.files.map((f) => [f.path, f.role, f.family]), [['other.gguf', '', ''], ['l.safetensors', 'lora', 'z-image'], ['big.safetensors', 'lora', 'z-image'], ['z.safetensors', '', '']]);
  const entry = await hub.entryFor('modelscope', 'a/b', 'l.safetensors');
  assert.deepEqual([entry.name, entry.trigger, entry.bytes, entry.sha256, entry.extension], ['水墨 · l', 'inkwash', 900, SHA, '.safetensors']);
  assert.deepEqual(entry.urls, ['https://modelscope.cn/models/a/b/resolve/master/l.safetensors']);
  await assert.rejects(hub.entryFor('modelscope', 'a/b', 'other.gguf'), { code: 'weights' });
  await assert.rejects(hub.entryFor('modelscope', 'a/b', 'z.safetensors'), { code: 'unfit' });
  await assert.rejects(hub.entryFor('modelscope', 'a/b', '../x'), { code: 'missing' });
});

test('a site that asks to slow down is not asked again at once', async () => {
  const { hub, asked } = setup({ 'openapi/v1/models?': 429 });
  await assert.rejects(hub.search({ hub: 'modelscope', family: 'z-image', role: 'lora' }), { code: 'slowdown' });
  assert.equal(asked.length, 1);
});

test('a sample picture is fetched only from the two sites', async () => {
  const { hub, asked } = setup({ 'openapi/v1/models/a/b': { data: { versions: [{ sample_images: [{ url: 'https://evil.example/huggingface.co/x.png' }] }] } } });
  assert.equal(await hub.cover('modelscope', 'a/b'), null);
  assert.equal(asked.length, 1);
});

test('a file that could not be reached is called that, and only it is read again', async () => {
  let down = true;
  const { hub, asked } = setup({
    'openapi/v1/models/a/b': { data: {} },
    'a/b/repo/files': { Data: { Files: ['x', 'y'].map((n, i) => ({ Type: 'blob', Path: `${n}.safetensors`, Size: 100 + i, Sha256: SHA })) } },
    'x.safetensors': ZLORA,
    'y.safetensors': () => (down ? new TypeError('fetch failed') : ZLORA),
  });
  await assert.rejects(hub.entryFor('modelscope', 'a/b', 'y.safetensors'), { code: 'network' });
  down = false;
  assert.equal((await hub.entryFor('modelscope', 'a/b', 'y.safetensors')).family, 'z-image');
  assert.equal(asked.filter((url) => url.endsWith('/x.safetensors')).length, 1);
});
