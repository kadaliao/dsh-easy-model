/**
 * What can be installed: the engine build and the model files, each pinned by
 * size and SHA-256, and the models they add up to.
 *
 * @module @kadaliao/dsh-easy-model/lib/catalog
 */

/** stable-diffusion.cpp's own macOS build (MIT). It needs macOS 26 on Apple silicon. */
export const ENGINE = {
  version: 'master-1348-d0c29f3',
  file: 'sd-master-d0c29f3-bin-Darwin-macOS-26.7.3-arm64.zip',
  urls: ['https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1348-d0c29f3/sd-master-d0c29f3-bin-Darwin-macOS-26.7.3-arm64.zip'],
  bytes: 49971529,
  sha256: 'dc3620861c620006121640db43f8dcea44558cee86daa4a5db0c447a87d69bde',
  minMacOS: 26,
};

/** `category` is the folder the engine looks for that kind of file in. */
export const FILES = {
  'z-image-turbo': {
    category: 'diffusion_models',
    name: 'z_image_turbo-Q4_K.gguf',
    repo: 'leejet/Z-Image-Turbo-GGUF',
    path: 'z_image_turbo-Q4_K.gguf',
    bytes: 3864250304,
    sha256: '14b375ab4f226bc5378f68f37e899ef3c2242b8541e61e2bc1aff40976086fbd',
  },
  'flux2-klein-4b': {
    category: 'diffusion_models',
    name: 'flux-2-klein-4b-Q4_K_M.gguf',
    repo: 'unsloth/FLUX.2-klein-4B-GGUF',
    path: 'flux-2-klein-4b-Q4_K_M.gguf',
    bytes: 2604311104,
    sha256: '0b25d143c8469b342bc5af3bce92b783bf6b0636d285f7b2f75e38af63af9a15',
  },
  'wan22-5b': {
    category: 'diffusion_models',
    name: 'Wan2.2-TI2V-5B-Q4_K_M.gguf',
    repo: 'QuantStack/Wan2.2-TI2V-5B-GGUF',
    path: 'Wan2.2-TI2V-5B-Q4_K_M.gguf',
    bytes: 3433116000,
    sha256: '95b19697b7f98e65b0a543640e9ca7b4dfec32e2a6e3731e8e10708be52655e2',
  },
  'qwen3-4b': {
    category: 'text_encoders',
    name: 'Qwen3-4B-Q4_K_M.gguf',
    repo: 'unsloth/Qwen3-4B-GGUF',
    path: 'Qwen3-4B-Q4_K_M.gguf',
    bytes: 2497281312,
    sha256: 'f6f851777709861056efcdad3af01da38b31223a3ba26e61a4f8bf3a2195813a',
  },
  umt5: {
    category: 'text_encoders',
    name: 'umt5-xxl-encoder-Q4_K_M.gguf',
    repo: 'city96/umt5-xxl-encoder-gguf',
    path: 'umt5-xxl-encoder-Q4_K_M.gguf',
    bytes: 3655145312,
    sha256: '17cf97a5bbbc60a646d6105b832b6f657ce904a8a1ad970e4b59df0c67584a40',
  },
  'flux-vae': {
    category: 'vae',
    name: 'ae.safetensors',
    repo: 'Comfy-Org/z_image_turbo',
    path: 'split_files/vae/ae.safetensors',
    bytes: 335304388,
    sha256: 'afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38',
  },
  'flux2-vae': {
    category: 'vae',
    name: 'flux2-vae.safetensors',
    repo: 'Comfy-Org/flux2-klein-4B',
    path: 'split_files/vae/flux2-vae.safetensors',
    bytes: 336211292,
    sha256: '868fe7b343cc8f3a19dbcfcafbc3d5f888802be3f89bd81b65b3621a066ce8f3',
  },
  // Wan's tiny autoencoder (TAEHV, MIT). On Metal the full VAE had not decoded a tenth of a clip after a minute; this does it all in seconds.
  'wan22-tae': {
    category: 'vae_approx',
    name: 'taew2_2.safetensors',
    repo: 'Kijai/WanVideo_comfy',
    path: 'taew2_2.safetensors',
    bytes: 22848080,
    sha256: '885f67667e7d8838340d0c9ce03dd3f2da73bc2b44e3eda6e41ec1d0f725f97e',
  },
  'wan22-turbo-lora': {
    category: 'loras',
    name: 'Wan22_TI2V_5B_Turbo_lora_rank_64_fp16.safetensors',
    repo: 'Kijai/WanVideo_comfy',
    path: 'LoRAs/Wan22-Turbo/Wan22_TI2V_5B_Turbo_lora_rank_64_fp16.safetensors',
    bytes: 332348584,
    sha256: '0ace5244e3d1256f884662c261b017249796cf5b95f05d5ed93cc02a478967b8',
  },
};

const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/');

/** Where a file comes from, best first. ModelScope is far faster than Hugging Face from mainland China. */
export function urlsOf(file, source = 'modelscope') {
  const modelscope = `https://modelscope.cn/models/${file.repo}/resolve/master/${encodePath(file.path)}`;
  const huggingface = `https://huggingface.co/${file.repo}/resolve/main/${encodePath(file.path)}`;
  return source === 'huggingface' ? [huggingface, modelscope] : [modelscope, huggingface];
}

const GB = 1024 ** 3;

/**
 * The models on offer, the one to start with first of its kind. `slots` maps the engine recipe's component slots to
 * FILES; `memory` is the most the engine was seen to use, in bytes, and `pace` a line through the times of cold starts on
 * an otherwise idle M1 Max with 32 GPU cores: `load` seconds, `unit` more per megapixel, frame and step, and `perRef` of
 * that again for each picture to work from. Small sizes come in under the line.
 */
export const MODELS = [
  {
    id: 'flux2-klein-4b',
    kind: 'image',
    family: 'klein-4b',
    name: 'FLUX.2 Klein 4B',
    recipe: 'flux2-klein-4b',
    slots: { diffusion_model: 'flux2-klein-4b', llm: 'qwen3-4b', vae: 'flux2-vae' },
    steps: 4,
    maxRefs: 4,
    license: 'Apache-2.0',
    page: 'https://huggingface.co/black-forest-labs/FLUX.2-klein-4B',
    memory: 6 * GB,
    pace: { load: 3, unit: 9.6, perRef: 0.8 },
  },
  {
    id: 'z-image-turbo',
    kind: 'image',
    family: 'z-image',
    name: 'Z-Image Turbo',
    recipe: 'z-image-turbo',
    slots: { diffusion_model: 'z-image-turbo', llm: 'qwen3-4b', vae: 'flux-vae' },
    steps: 8,
    maxRefs: 0,
    license: 'Apache-2.0',
    page: 'https://modelscope.cn/models/Tongyi-MAI/Z-Image-Turbo',
    memory: 6.9 * GB,
    pace: { load: 5, unit: 12.2 },
  },
  {
    id: 'wan22-5b',
    kind: 'video',
    family: 'wan22-5b',
    name: 'Wan2.2 5B Turbo',
    recipe: 'wan22-ti2v-5b',
    slots: { diffusion_model: 'wan22-5b', t5xxl: 'umt5', tae: 'wan22-tae' },
    lora: 'wan22-turbo-lora',
    // The Turbo LoRA's own four steps (1000, 750, 500, 250) after its shift of 5.
    steps: 4,
    sigmas: [1, 0.9375, 0.8333, 0.625, 0],
    sampler: 'lcm',
    fps: 24,
    license: 'Apache-2.0',
    page: 'https://modelscope.cn/models/Wan-AI/Wan2.2-TI2V-5B',
    memory: 9 * GB,
    pace: { load: 5, unit: 0.89 },
  },
];

export const modelOf = (id) => MODELS.find((m) => m.id === id);

/** Every file a model needs, shared ones included. */
export const filesOf = (model) => [...Object.values(model.slots), ...(model.lora ? [model.lora] : [])];

/** Where a file sits under the model folder; also the id the engine knows it by. */
export const placeOf = (id) => `${FILES[id].category}/${FILES[id].name}`;
