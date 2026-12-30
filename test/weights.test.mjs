import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { identify, shapesOf, shapesOfFile } from '../lib/weights.mjs';

const is = (shapes) => {
  const { role, family, name } = identify(new Map(Object.entries(shapes)));
  return [role, family, name].join('|');
};
/** The two halves of one LoRA layer. */
const layer = (name, wide, out = wide) => ({ [`${name}.lora_A.weight`]: [16, wide], [`${name}.lora_B.weight`]: [out, 16] });
const kohya = (name, wide, out = wide) => ({ [`${name}.lora_down.weight`]: [16, wide], [`${name}.lora_up.weight`]: [out, 16], [`${name}.alpha`]: [] });

const string = (s) => {
  const size = Buffer.alloc(8);
  size.writeBigUInt64LE(BigInt(Buffer.byteLength(s)));
  return Buffer.concat([size, Buffer.from(s)]);
};
const u32 = (n) => Buffer.from(Uint32Array.of(n).buffer);
const u64 = (n) => Buffer.from(BigUint64Array.of(BigInt(n)).buffer);
/** A GGUF header with one text entry, one list of texts, and the given tensors. */
function gguf(shapes, words = 1, type = 0) {
  const tensors = Object.entries(shapes).map(([name, shape]) => Buffer.concat([string(name), u32(shape.length), ...[...shape].reverse().map(u64), u32(typeof type === 'function' ? type(shape) : type), u64(0)]));
  return Buffer.concat([
    Buffer.from('GGUF'), u32(3), u64(tensors.length), u64(2),
    string('general.name'), u32(8), string('x'),
    string('tokens'), u32(9), u32(8), u64(words), ...Array.from({ length: words }, () => string('some word')),
    ...tensors,
  ]);
}
const reader = (data, reads = []) => async (start, end) => (reads.push([start, end]), data.subarray(start, end));

test('LoRAs are told apart by the shape of their layers', () => {
  assert.equal(is(layer('diffusion_model.layers.0.attention.to_q', 3840)), 'lora|z-image|');
  assert.equal(is(kohya('lora_unet_layers_0_attention_to_q', 3840)), 'lora|z-image|');
  assert.equal(is({ ...layer('transformer.transformer_blocks.0.attn.to_q', 3072), ...layer('transformer.single_transformer_blocks.0.attn.to_qkv_mlp_proj', 3072, 27648) }), 'lora|klein-4b|');
  assert.equal(is({ ...layer('diffusion_model.double_blocks.0.img_attn.qkv', 4096, 12288), ...layer('diffusion_model.single_blocks.0.linear1', 4096, 36864) }), 'lora||FLUX.2 Klein 9B');
  assert.equal(is({ ...layer('diffusion_model.double_blocks.0.img_attn.qkv', 3072, 9216), ...layer('diffusion_model.double_blocks.0.img_mlp.0', 3072, 12288) }), 'lora||FLUX.1');
  assert.equal(is(layer('diffusion_model.blocks.0.self_attn.q', 3072)), 'lora|wan22-5b|');
  assert.equal(is(layer('diffusion_model.blocks.0.self_attn.q', 5120)), 'lora||Wan 14B');
  assert.equal(is(kohya('lora_unet_input_blocks_4_1_transformer_blocks_0_attn2_to_k', 2048, 640)), 'lora|sdxl|');
  assert.equal(is(kohya('lora_unet_down_blocks_0_attentions_0_transformer_blocks_0_attn2_to_k', 768, 320)), 'lora|sd1|');
  assert.equal(is(layer('transformer_blocks.59.attn.add_k_proj', 3072)), 'lora||Qwen-Image');
  assert.equal(is(layer('something.else', 512)), 'lora||');
});

test('whole models are told from encoders, decoders and parts', () => {
  const sdxl = { 'model.diffusion_model.input_blocks.0.0.weight': [320, 4, 3, 3], 'model.diffusion_model.input_blocks.4.1.transformer_blocks.0.attn2.to_k.weight': [640, 2048] };
  const rest = { 'conditioner.embedders.0.x.weight': [1], 'first_stage_model.x.weight': [1] };
  assert.equal(is({ 'layers.0.attention.qkv.weight': [11520, 3840], cap_pad_token: [1, 3840] }), 'model|z-image|');
  assert.equal(is({ ...sdxl, ...rest }), 'model|sdxl|');
  assert.equal(is(sdxl), '|sdxl|');
  assert.equal(is({ ...sdxl, ...rest, 'model.diffusion_model.input_blocks.0.0.weight': [320, 9, 3, 3] }), '|sdxl|');
  assert.equal(is({ 'blk.0.attn_q.weight': [2560, 2560], 'token_embd.weight': [151936, 2560] }), '||');
  assert.equal(is({ 'decoder.conv_in.weight': [512, 32, 3, 3] }), '||');
});

test('reads a GGUF header, however long its word list is', async () => {
  const shapes = { 'layers.0.attention.qkv.weight': [11520, 3840] };
  assert.deepEqual(Object.fromEntries(await shapesOf(reader(gguf(shapes)))), shapes);
  const reads = [];
  assert.deepEqual(Object.fromEntries(await shapesOf(reader(gguf(shapes, 100_000), reads))), shapes);
  assert.ok(reads.length > 1);
});

test('a Stable Diffusion model with its biases squeezed is marked, one with only its weights squeezed is not', async () => {
  const sd = { 'model.diffusion_model.input_blocks.1.1.transformer_blocks.0.attn2.to_k.weight': [320, 768], 'cond_stage_model.x.weight': [1], 'first_stage_model.x.weight': [1] };
  const rough = async (shapes, type) => identify(await shapesOf(reader(gguf(shapes, 1, type)))).rough;
  assert.deepEqual([await rough(sd, 2), await rough(sd, 6), await rough(sd, 1), await rough(sd, 8)], [true, true, undefined, undefined]);
  assert.equal(await rough(sd, (shape) => (shape.length === 1 ? 1 : 2)), undefined);
  const xl = { 'model.diffusion_model.input_blocks.4.1.transformer_blocks.0.attn2.to_k.weight': [640, 2048], 'conditioner.x.bias': [768], 'first_stage_model.x.bias': [128] };
  assert.equal(identify(await shapesOf(reader(gguf(xl, 1, 2)))).family, 'sdxl');
  assert.equal(await rough(xl, 2), undefined);
  assert.equal(await rough({ 'layers.0.attention.qkv.weight': [11520, 3840], 'layers.0.x.bias': [3840] }, 12), undefined);
});

test('shapes padded with ones, as the engine\'s own converter writes them, read the same', async () => {
  const padded = Object.fromEntries(Object.entries({ 'model.diffusion_model.input_blocks.0.0.weight': [320, 4, 3, 3], 'model.diffusion_model.input_blocks.1.1.transformer_blocks.0.attn2.to_k.weight': [320, 768], 'cond_stage_model.x.bias': [768], 'first_stage_model.x.bias': [128] }).map(([name, shape]) => [name, [1, 1, 1, ...shape].slice(-4)]));
  const shapes = await shapesOf(reader(gguf(padded, 1, 1)));
  assert.deepEqual([...shapes.values()], [[320, 4, 3, 3], [320, 768], [768], [128]]);
  assert.deepEqual(identify(shapes), { role: 'model', family: 'sd1', name: '' });
});

test('reads a safetensors file on disk, and refuses what is damaged or something else', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'weights-'));
  t.after(() => rm(dir, { recursive: true }));
  const json = Buffer.from(JSON.stringify({ __metadata__: { a: 'b' }, 'x.weight': { dtype: 'F16', shape: [2, 3], data_offsets: [0, 12] } }));
  const whole = Buffer.concat([u64(json.length), json, Buffer.alloc(12)]);
  await writeFile(join(dir, 'a.safetensors'), whole);
  assert.deepEqual([...(await shapesOfFile(join(dir, 'a.safetensors')))], [['x.weight', [2, 3]]]);
  await assert.rejects(shapesOf(reader(whole.subarray(0, 30))), /cut short/);
  await assert.rejects(shapesOf(reader(gguf({ x: [1] }).subarray(0, 60))), /cut short/);
  await assert.rejects(shapesOf(reader(Buffer.from('PK\x03\x04 a zip file, really'))), /not a safetensors/);
  await assert.rejects(shapesOf(reader(Buffer.concat([u64(2 ** 40), json]))), /too large/);
});
