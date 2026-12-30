/**
 * Finding LoRAs and models that people share on ModelScope and Hugging Face,
 * and reading what a file there is before any of it is downloaded.
 *
 * @module @kadaliao/dsh-easy-model/lib/hub
 */

import { extname } from 'node:path';
import { pictureType } from './studio.mjs';
import { identify, shapesOf } from './weights.mjs';

export const HUBS = ['modelscope', 'huggingface'];
const TIMEOUT = 8_000;
const TRIES = 3;
/** Connections open at once: for answers and files' headers, and for sample pictures, which should not hold those up. */
const LANES = { data: 4, pictures: 3 };
const MOST_FOUND = 48;
const MOST_FILES = 24;
const MOST_BODY = 70 * 1024 * 1024;
const MOST_PICTURE = 15 * 1024 * 1024;
const WEIGHTS = /\.(safetensors|gguf)$/i;
/**
 * What each family is searched by: the words ModelScope is asked for, and the models Hugging Face says others are made
 * from. `whole` is about the smallest a repository with a whole model gets, in bytes.
 */
const TERMS = {
  'z-image': { whole: 3.5e9, words: ['Z-Image'], bases: ['Tongyi-MAI/Z-Image-Turbo', 'Tongyi-MAI/Z-Image'] },
  'klein-4b': { whole: 2.4e9, words: ['FLUX.2-klein-4B'], bases: ['black-forest-labs/FLUX.2-klein-4B', 'black-forest-labs/FLUX.2-klein-base-4B'] },
  'wan22-5b': { whole: 2.4e9, words: ['Wan2.2-TI2V-5B'], bases: ['Wan-AI/Wan2.2-TI2V-5B', 'Wan-AI/Wan2.2-TI2V-5B-Diffusers'] },
  sdxl: { whole: 2.5e9, words: ['SDXL', 'SD_XL'], bases: ['stabilityai/stable-diffusion-xl-base-1.0'] },
  sd1: { whole: 1.5e9, words: ['SD1.5', 'SD_1_5'], bases: ['stable-diffusion-v1-5/stable-diffusion-v1-5', 'runwayml/stable-diffusion-v1-5'] },
};
/** Sexual content is left out of what the search shows. */
const ADULT = /nsfw|porn|hentai|nude|nudity|naked|erotic|sexy|uncensored|undress|lewd|18\+|not-for-all-audiences|色情|裸|情色|成人|无码|无审查|涩|美胸|巨乳|爆乳|丰胸|内衣/i;
/** Versions for other engines, which this one cannot read. */
const FOREIGN = /mlx|mflux|nunchaku|openvino|onnx|coreml|bnb|nf4|svdq|tensorrt|controlnet|ip-adapter/i;

const fine = (m) => ![m.repo, m.title, ...m.tags].some((said) => ADULT.test(said)) && !FOREIGN.test(m.repo);

export class HubError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const path = (parts) => parts.split('/').map(encodeURIComponent).join('/');
export const pageOf = (hub, repo) => (hub === 'huggingface' ? `https://huggingface.co/${repo}` : `https://modelscope.cn/models/${repo}`);
export const fileUrlOf = (hub, repo, file) => `${pageOf(hub, repo)}/resolve/${hub === 'huggingface' ? 'main' : 'master'}/${path(file)}`;

/** The repository, and the file when there is one, that a link or an `owner/name` points at. */
export function parseLink(text, hub = 'modelscope') {
  const said = String(text ?? '').trim();
  const link = /^(?:https?:\/\/)?(?:www\.)?(huggingface\.co|hf-mirror\.com|modelscope\.cn\/models|modelscope\.ai\/models)\/([\w.-]+\/[\w.-]+)(?:\/([^?#]*))?/i.exec(said);
  if (link) {
    const at = /^(?:resolve|blob|tree|file\/view)\/[^/]+\/(.+\.(?:safetensors|gguf))$/i.exec(link[3] ?? '');
    let file = '';
    try {
      file = at ? decodeURIComponent(at[1]) : '';
    } catch {
      // A link cut in the middle of an escape still names its repository.
    }
    return { hub: /^modelscope/i.test(link[1]) ? 'modelscope' : 'huggingface', repo: link[2], file };
  }
  return /^[\w.-]+\/[\w.-]+$/.test(said) && !WEIGHTS.test(said) ? { hub, repo: said, file: '' } : null;
}

const tidy = (license) => (/^(unknown|other|null)?$/i.test(license ?? '') ? '' : String(license).replace(/^apache-2\.0$|^Apache License 2\.0$/i, 'Apache-2.0'));

/** @param {{ fetchImpl?: typeof fetch }} options */
export function createHub({ fetchImpl = fetch } = {}) {
  const looked = new Map();
  /** What each file read so far is. */
  const known = new Map();
  const facts = new Map();
  const lanes = Object.fromEntries(Object.entries(LANES).map(([name, most]) => [name, { most, open: 0, waiting: [] }]));

  /** Wait for a turn: some networks start dropping connections when too many are opened together. */
  async function turn(lane, work) {
    if (lane.open >= lane.most) await new Promise((go) => lane.waiting.push(go));
    else lane.open++;
    try {
      return await work();
    } finally {
      const next = lane.waiting.shift();
      if (next) next();
      else lane.open--;
    }
  }

  /** Some networks drop the first connection to a host; the next one goes through. */
  async function get(url, { headers = {}, ok = (r) => r.ok, lane = 'data', most = MOST_BODY } = {}) {
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await turn(lanes[lane], async () => {
          const r = await fetchImpl(url, { headers, signal: AbortSignal.timeout(TIMEOUT) });
          // Read here, so a body cut off half way is tried again as well.
          return { status: r.status, headers: r.headers, ok: r.ok, data: ok(r) && !(Number(r.headers.get('content-length')) > most) ? Buffer.from(await r.arrayBuffer()) : (await r.body?.cancel?.().catch(() => {}), null) };
        });
        if (res.data) return res;
        if (ok(res)) throw new HubError('large', 'the answer is larger than it should be');
        if (res.status === 401 || res.status === 403) throw new HubError('locked', 'its owner asks people to sign in or agree to terms first');
        if (res.status === 429) throw new HubError('slowdown', `${new URL(url).host} asks to slow down; try again in a minute`);
        if (res.status === 404) throw new HubError('missing', 'there is nothing at that address');
        throw new HubError('http', `HTTP ${res.status} from ${new URL(url).host}`);
      } catch (error) {
        if (['locked', 'missing', 'slowdown', 'large'].includes(error?.code)) throw error;
        if (attempt >= TRIES) throw error instanceof HubError ? error : new HubError('network', `could not reach ${new URL(url).host}`);
      }
    }
  }
  const json = async (url) => JSON.parse((await get(url)).data.toString('utf8'));

  async function searchModelScope({ family, role, query }) {
    const pages = await Promise.all(
      TERMS[family].words.map((word) => json(`https://modelscope.cn/openapi/v1/models?${new URLSearchParams({ search: `${word} ${query}`.trim(), sort: 'downloads', page_size: '50', ...(role === 'lora' ? { 'filter.library': 'lora' } : {}) })}`)),
    );
    const found = new Map(pages.flatMap((p) => p.data?.models ?? []).map((m) => [m.id, m]));
    // Its tags call many whole models LoRAs. Name and size sort them well enough to browse; opening one reads its files.
    const isLora = (m) => /lora/i.test(`${m.id} ${m.display_name}`) || (m.file_size < TERMS[family].whole && !/ckpt|gguf|fp8|fp4/i.test(m.id));
    return [...found.values()]
      .filter((m) => !m.gated && !m.private && isLora(m) === (role === 'lora'))
      .map((m) => ({ hub: 'modelscope', repo: m.id, title: m.display_name || m.id.split('/')[1], downloads: m.downloads ?? 0, likes: m.likes ?? 0, license: tidy(m.license), tags: m.tags ?? [] }))
      .filter(fine)
      .sort((a, b) => b.downloads - a.downloads);
  }

  async function searchHuggingFace({ family, role, query }) {
    const lists = await Promise.all(
      TERMS[family].bases.flatMap((base) =>
        (role === 'lora' ? ['adapter'] : ['finetune', 'quantized']).map((relation) => {
          const ask = new URLSearchParams({ filter: `base_model:${relation}:${base}`, sort: 'downloads', limit: '40', ...(query ? { search: query } : {}) });
          for (const field of ['cardData', 'downloads', 'likes', 'gated', 'tags', 'siblings']) ask.append('expand[]', field);
          return json(`https://huggingface.co/api/models?${ask}`);
        }),
      ),
    );
    const found = new Map(lists.flat().map((m) => [m.id, m]));
    return [...found.values()]
      .filter((m) => !m.gated)
      .map((m) => {
        facts.set(`huggingface/${m.id}`, Promise.resolve(factsIn(m)));
        return { hub: 'huggingface', repo: m.id, title: m.id.split('/')[1], downloads: m.downloads ?? 0, likes: m.likes ?? 0, license: tidy(m.cardData?.license), tags: m.tags ?? [] };
      })
      .filter(fine)
      .sort((a, b) => b.downloads - a.downloads);
  }
  const factsIn = (m) => ({ title: m.id.split('/')[1], license: tidy(m.cardData?.license), trigger: String(m.cardData?.instance_prompt ?? '').trim(), cover: coverIn(m) });
  /** The picture its page shows first, or else the first one among its files. */
  const coverIn = ({ id, cardData, siblings }) => {
    const picture = (u) => typeof u === 'string' && /\.(png|jpe?g|webp)$/i.test(u);
    const file = (siblings ?? []).map((f) => f?.rfilename).find(picture);
    return (Array.isArray(cardData?.widget) ? cardData.widget : []).map((w) => w?.output?.url).find(picture) ?? (file ? fileUrlOf('huggingface', id, file) : '');
  };

  async function ask(hub, repo) {
    if (hub === 'huggingface') return factsIn(await json(`https://huggingface.co/api/models/${repo}`));
    const { data = {} } = await json(`https://modelscope.cn/openapi/v1/models/${repo}`);
    const versions = Array.isArray(data.versions) ? data.versions : [];
    const trigger = [data, ...versions].flatMap((v) => v?.trigger_words ?? []).find((w) => typeof w === 'string' && w.trim() !== '') ?? '';
    return { title: data.display_name || repo.split('/')[1], license: tidy(data.license), trigger: trigger.trim(), cover: versions.flatMap((v) => v?.sample_images ?? []).find((i) => i?.url)?.url ?? '' };
  }

  /** What a repository says about itself, asked once. */
  function factsOf(hub, repo) {
    const key = `${hub}/${repo}`;
    if (!facts.has(key)) facts.set(key, ask(hub, repo).catch((error) => (facts.delete(key), Promise.reject(error))));
    return facts.get(key);
  }

  async function filesIn(hub, repo) {
    if (hub === 'huggingface') {
      const tree = await json(`https://huggingface.co/api/models/${repo}/tree/main?recursive=true`);
      return tree.filter((f) => f.type === 'file').map((f) => ({ path: f.path, bytes: f.lfs?.size ?? f.size, sha256: f.lfs?.oid ?? '' }));
    }
    const { Data } = await json(`https://modelscope.cn/api/v1/models/${repo}/repo/files?Revision=master&Recursive=true`);
    return (Data?.Files ?? []).filter((f) => f.Type === 'blob').map((f) => ({ path: f.Path, bytes: f.Size, sha256: f.Sha256 ?? '' }));
  }

  const readerOf = (url) => async (start, end) => {
    const res = await get(url, { headers: { range: `bytes=${start}-${end - 1}` }, ok: (r) => r.status === 206 });
    return res.data;
  };

  async function lookNow(hub, repo) {
    const [{ title, license, trigger }, all] = await Promise.all([factsOf(hub, repo), filesIn(hub, repo)]);
    const files = all.filter((f) => WEIGHTS.test(f.path) && f.bytes > 0 && /^[a-f0-9]{64}$/.test(f.sha256) && !/-\d{5}-of-\d{5}\./.test(f.path)).sort((a, b) => a.bytes - b.bytes);
    const seen = await Promise.all(
      files.slice(0, MOST_FILES).map(async (f) => {
        const url = fileUrlOf(hub, repo, f.path);
        try {
          if (!known.has(url)) known.set(url, identify(await shapesOf(readerOf(url))));
          return { ...f, ...known.get(url) };
        } catch (error) {
          return { ...f, role: '', family: '', name: '', unread: error?.code === 'weights' ? 'weights' : 'network' };
        }
      }),
    );
    // One that could not be read this time may be readable the next.
    if (seen.some((f) => f.unread === 'network')) looked.delete(`${hub}/${repo}`);
    return { hub, repo, page: pageOf(hub, repo), title, license, trigger, more: Math.max(0, files.length - MOST_FILES), files: seen };
  }

  return {
    async search({ hub, family, role, query = '' }) {
      if (!HUBS.includes(hub) || !TERMS[family] || !['lora', 'model'].includes(role)) throw new HubError('ask', 'no such search');
      const found = await (hub === 'huggingface' ? searchHuggingFace : searchModelScope)({ family, role, query: String(query).trim().slice(0, 80) });
      return found.slice(0, MOST_FOUND).map(({ tags, ...m }) => m);
    },
    /** A repository's weight files, each with what it is. */
    look(hub, repo) {
      const key = `${hub}/${repo}`;
      if (!looked.has(key)) looked.set(key, lookNow(hub, repo).catch((error) => (looked.delete(key), Promise.reject(error))));
      return looked.get(key);
    },
    /** The bytes and type of a repository's sample picture, or null. */
    async cover(hub, repo) {
      const { cover: url } = await factsOf(hub, repo);
      if (!url || !/^https:\/\/([\w-]+\.)*(modelscope\.cn|huggingface\.co)\//.test(url)) return null;
      const { data } = await get(url, { lane: 'pictures', most: MOST_PICTURE });
      const type = pictureType(data);
      return type ? { type, data } : null;
    },
    /** What the shelf keeps of one file in a repository. */
    async entryFor(hub, repo, file) {
      const found = await this.look(hub, repo);
      const f = found.files.find((x) => x.path === file);
      if (!f) throw new HubError('missing', 'there is no such file');
      if (f.unread) throw f.unread === 'network' ? new HubError('network', 'could not read that file') : new HubError('weights', 'that file is damaged, or is something else');
      if (!f.role || !f.family) throw new HubError('unfit', 'no model here can use that file');
      const several = found.files.filter((x) => x.role === f.role && x.family === f.family).length > 1;
      const base = f.path.split('/').at(-1).replace(WEIGHTS, '');
      return { role: f.role, family: f.family, name: (several ? `${found.title} · ${base}` : found.title).slice(0, 120), extension: extname(f.path).toLowerCase(), bytes: f.bytes, ...(f.rough ? { rough: true } : {}), sha256: f.sha256, urls: [fileUrlOf(hub, repo, f.path)], from: `${hub}/${repo}/${f.path}`, trigger: f.role === 'lora' ? found.trigger.slice(0, 200) : '', license: found.license, page: found.page };
    },
  };
}
