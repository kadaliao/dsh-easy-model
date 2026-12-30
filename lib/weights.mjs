/**
 * Telling what a weight file is from its header alone: a LoRA or a whole
 * model, and which family it belongs to. Names of files and the notes inside
 * them are often wrong; the names and shapes of the tensors are not.
 *
 * @module @kadaliao/dsh-easy-model/lib/weights
 */

import { open } from 'node:fs/promises';

const FIRST = 256 * 1024;
const MOST = 64 * 1024 * 1024;

export class WeightsError extends Error {
  constructor(message) {
    super(message);
    this.code = 'weights';
  }
}

/** GGUF's weight types of five bits and fewer: Q4_0, Q4_1, Q5_0, Q5_1, Q2_K, Q3_K, Q4_K, Q5_K. */
const FEW_BITS = new Set([2, 3, 6, 7, 10, 11, 12, 13]);
/** Sizes of GGUF's fixed-width metadata types; 8 is a string, 9 an array. */
const GGUF_BYTES = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };

function ggufTensors(data) {
  let at = 4;
  const need = (n) => {
    if (at + n > data.length) throw new RangeError('more');
    at += n;
    return at - n;
  };
  const u32 = () => data.readUInt32LE(need(4));
  const u64 = () => Number(data.readBigUInt64LE(need(8)));
  const text = () => {
    const n = u64();
    return data.toString('utf8', need(n), at);
  };
  const skip = (type) => {
    if (type === 8) need(u64());
    else if (type === 9) {
      const of = u32();
      const n = u64();
      if (GGUF_BYTES[of]) need(GGUF_BYTES[of] * n);
      else for (let i = 0; i < n; i++) skip(of);
    } else if (GGUF_BYTES[type]) need(GGUF_BYTES[type]);
    else throw new WeightsError('the GGUF header is damaged');
  };
  if (u32() < 2) throw new WeightsError('this GGUF version is too old');
  const tensors = u64();
  const entries = u64();
  for (let i = 0; i < entries; i++) {
    text();
    skip(u32());
  }
  const shapes = new Map();
  const small = { rough: 0, fine: 0 };
  for (let i = 0; i < tensors; i++) {
    const name = text();
    const dims = Array.from({ length: u32() }, u64);
    // stable-diffusion.cpp's own converter pads every shape to four dimensions with ones.
    while (dims.length > 1 && dims.at(-1) === 1) dims.pop();
    const type = u32();
    need(8);
    if (dims.length === 1) small[FEW_BITS.has(type) ? 'rough' : 'fine'] += 1;
    // GGUF lists dimensions innermost first, safetensors outermost first.
    shapes.set(name, dims.reverse());
  }
  shapes.rough = small.rough > small.fine;
  return shapes;
}

/**
 * The tensors of a file, name to shape; `rough` is set on the map when most of the biases and
 * norms, which converters normally leave alone, are kept in five bits or fewer.
 * @param {(start: number, end: number) => Promise<Buffer>} read bytes `start` up to `end`, fewer at the end of the file
 */
export async function shapesOf(read) {
  let data = await read(0, FIRST);
  /** Have `n` bytes; with `any`, more than now is enough. */
  const upTo = async (n, any = false) => {
    if (n > MOST) throw new WeightsError('its header is too large');
    const before = data.length;
    if (data.length < n) data = Buffer.concat([data, await read(data.length, n)]);
    if (any ? data.length === before : data.length < n) throw new WeightsError('the file is cut short');
  };
  if (data.toString('latin1', 0, 4) === 'GGUF') {
    for (;;) {
      try {
        return ggufTensors(data);
      } catch (error) {
        // Its header does not say how long it is.
        if (!(error instanceof RangeError)) throw error;
        await upTo(data.length >= MOST ? MOST + 1 : Math.min(data.length * 4, MOST), true);
      }
    }
  }
  if (data.length < 10 || data[8] !== 0x7b) throw new WeightsError('not a safetensors or GGUF file');
  const length = Number(data.readBigUInt64LE(0));
  await upTo(8 + length);
  let json;
  try {
    json = JSON.parse(data.toString('utf8', 8, 8 + length));
  } catch {
    throw new WeightsError('the safetensors header is damaged');
  }
  return new Map(Object.entries(json).filter(([name, it]) => name !== '__metadata__' && Array.isArray(it?.shape)).map(([name, it]) => [name, it.shape]));
}

export async function shapesOfFile(path) {
  const file = await open(path, 'r');
  try {
    return await shapesOf(async (start, end) => {
      const data = Buffer.alloc(end - start);
      const { bytesRead } = await file.read(data, 0, data.length, start);
      return data.subarray(0, bytesRead);
    });
  } finally {
    await file.close();
  }
}

const LORA = /[._](?:lora[._](?:a|b|up|down)\b|lora_(?:a|b|up|down)[._]|lora[12][._]|lokr_|hada_)/i;
const DOWN = /[._](?:lora[._](?:a|down)(?:[._]default)?[._]weight|hada_w1_b)$/i;
const UP = /[._]lora[._](?:b|up)(?:[._]default)?[._]weight$/i;
const PREFIX = /^(?:base_model\.model\.|model\.diffusion_model\.|diffusion_model\.|transformer\.|unet\.|lora_unet_|lora_transformer_)+/;

/** Names of what cannot be used here, so the panel can say what a file is instead of only refusing it. */
const OTHERS = { flux1: 'FLUX.1', 'klein-9b': 'FLUX.2 Klein 9B', 'flux2-dev': 'FLUX.2 dev', 'wan-14b': 'Wan 14B', 'wan-1.3b': 'Wan 1.3B', 'qwen-image': 'Qwen-Image', sd2: 'Stable Diffusion 2' };

/** The architecture a set of layers belongs to; a layer is a name with its dots made underscores, and its width in and out. */
function architectureOf(layers) {
  const names = [...layers.keys()];
  const find = (re) => {
    for (const [name, size] of layers) if (re.test(name)) return size;
    return undefined;
  };
  const last = (re) => names.reduce((most, name) => Math.max(most, Number(re.exec(name)?.[1] ?? -1)), -1);

  if (names.some((n) => /^(input_blocks|output_blocks|middle_block|down_blocks|up_blocks|mid_block)_/.test(n))) {
    // What sets the U-Nets apart is the width of the text they attend to.
    const text = find(/attn2_to_[kv]$/)?.in;
    return { 768: 'sd1', 1024: 'sd2', 2048: 'sdxl' }[text] ?? (names.some((n) => /transformer_blocks_[2-9]_/.test(n)) ? 'sdxl' : '');
  }
  if (find(/^(layers|context_refiner|noise_refiner)_\d+_attention_/)) {
    const width = find(/^(layers|context_refiner|noise_refiner)_\d+_attention_(to_q|qkv)$/)?.in;
    return width === undefined || width === 3840 ? 'z-image' : '';
  }
  if (find(/^blocks_\d+_(self_attn|cross_attn)_/)) {
    return { 1536: 'wan-1.3b', 3072: 'wan22-5b', 5120: 'wan-14b' }[find(/^blocks_\d+_(self_attn_[qkv]|cross_attn_q)$/)?.in] ?? '';
  }
  const singles = last(/^single_(?:transformer_)?blocks_(\d+)_/);
  const doubles = last(/^(?:double_blocks|transformer_blocks)_(\d+)_/);
  if (singles >= 0 || names.some((n) => /^(double_blocks|double_stream_modulation|single_stream_modulation)_/.test(n))) {
    const width = find(/^(double_blocks_\d+_img_attn_(qkv|proj)|transformer_blocks_\d+_attn_to_q|single_blocks_\d+_linear1|single_transformer_blocks_\d+_attn_to_(q|qkv_mlp_proj)|(double|single)_stream_modulation(_img|_txt)?_lin(ear)?)$/)?.in;
    const mlp = find(/^double_blocks_\d+_img_mlp_0$/)?.out / width;
    const linear = find(/^single_blocks_\d+_linear1$/)?.out / width;
    const second = names.some((n) => /stream_modulation|to_qkv_mlp_proj/.test(n)) || mlp === 6 || linear === 9;
    const first = mlp === 4 || linear === 7 || doubles > 7 || names.some((n) => /img_mod_lin|_proj_mlp$/.test(n));
    if (second || (!first && doubles === 4 && singles === 19)) return { 3072: 'klein-4b', 4096: 'klein-9b', 6144: 'flux2-dev' }[width] ?? '';
    return first && width === 3072 ? 'flux1' : '';
  }
  return doubles >= 40 && find(/^transformer_blocks_\d+_attn_add_k_proj$/) ? 'qwen-image' : '';
}

/**
 * What a file is. `role` is 'lora', 'model' or '' for anything else (an encoder, a decoder, a part of a model);
 * `family` the kind of model it is or goes with, '' when none this plugin runs; `name` what to call one it does not.
 * `rough` marks an SD 1.5 model whose biases and norms were squeezed along with the rest: with only those in four or
 * five bits it turns snow red, in eight it does not, and with everything but those in four bits its colours are right.
 * SDXL only goes a little flat.
 */
export function identify(shapes) {
  const names = [...shapes.keys()];
  const lora = names.some((n) => LORA.test(n));
  const layers = new Map();
  for (const [name, shape] of shapes) {
    const end = lora ? (DOWN.exec(name) ?? UP.exec(name)) : /\.weight$/.exec(name);
    const layer = (end ? name.slice(0, end.index) : name).replace(PREFIX, '').replaceAll('.', '_');
    const size = layers.get(layer) ?? {};
    if (end && shape.length >= 2) {
      if (!lora || DOWN.test(name)) size.in = shape[1];
      if (!lora || UP.test(name)) size.out = shape[0];
    }
    layers.set(layer, size);
  }
  const kind = architectureOf(layers);
  const known = ['z-image', 'klein-4b', 'wan22-5b', 'sdxl', 'sd1'].includes(kind);
  const result = { role: lora ? 'lora' : 'model', family: known ? kind : '', name: OTHERS[kind] ?? '' };
  if (lora || !kind) return lora ? result : { ...result, role: '' };
  if (kind === 'sdxl' || kind === 'sd1') {
    // One file has to hold everything: the encoder and the decoder as well as the U-Net.
    const whole = names.some((n) => /^(conditioner|cond_stage_model)\./.test(n)) && names.some((n) => n.startsWith('first_stage_model.'));
    // Nine channels in is an inpainting model, which needs a mask.
    const plain = (shapes.get('model.diffusion_model.input_blocks.0.0.weight') ?? [0, 4])[1] === 4;
    if (!whole || !plain) return { ...result, role: '' };
    if (shapes.rough && kind === 'sd1') return { ...result, rough: true };
  }
  return result;
}
