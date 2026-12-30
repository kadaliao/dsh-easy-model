[简体中文](README.md) | English

# Local Studio

Draw, edit and animate on your own Mac. One click installs the engine and an open model; after that it works offline, and your words and pictures stay on the machine.

![The studio panel: describe it on the left, what you made on the right](https://raw.githubusercontent.com/kadaliao/dsh-easy-model/main/docs/panel.jpg)

- **A studio panel**: describe it and pick a shape and size on the left; progress, previews and everything you made are on the right. Edit a finished picture further, or set it moving.
- **Or just ask in the conversation**: "draw a rainy street at night, locally", "make this picture move, slow push-in". The result shows up right there.
- **Bring your own models and LoRAs**: search what people share on ModelScope and Hugging Face from the panel, or add files you have. It works out whether a file can be used before downloading it.

## What it needs

- A Mac with Apple silicon on **macOS 26 or later** (the engine's official build goes no lower).
- 16 GB of memory or more for pictures, 24 GB or more for video; 8 GB is not enough. The **Models** page looks at your chip, memory and disk and marks each model *Recommended*, *Runs well*, *Runs, slowly* or *Too much for this Mac*.
- 5 to 8 GB of disk per model, about 17 GB for all three.

## Install

Paste the package name into the DeepSeek Harness plugin manager:

```
@kadaliao/dsh-easy-model
```

Or from a terminal (`--profile desktop` for the desktop app; restart Harness afterwards):

```
dsh plugin --profile web add @kadaliao/dsh-easy-model
```

Then open **Local Studio** in the left sidebar, pick a model and click **Install**. The first one brings the engine along, about 50 MB.

## Models

| Model | For | Download | License |
| --- | --- | --- | --- |
| FLUX.2 Klein 4B | Drawing, and editing with up to 4 pictures, 4 steps | 5.4 GB | Apache-2.0 |
| Z-Image Turbo | Drawing; more photographic, better text in the picture, 8 steps | 6.7 GB | Apache-2.0 |
| Wan2.2 5B Turbo | 1 to 5 second silent clips from words or a first frame, 4 steps | 7.4 GB | Apache-2.0 |

These three are the picks; you can [add more](#more-models-and-loras). The two picture models share a text encoder, so the second one is 2.5 GB smaller. Downloads come from ModelScope and fall back to Hugging Face (the panel can swap them), carry on after an interruption, and are checked against their SHA-256.

### Measured

On an M1 Max (32 GPU cores) with 32 GB, otherwise idle, loading the model included unless noted. Other heavy work at the same time slows it down a lot; we have seen it take twice as long:

| Task | Time | Engine memory |
| --- | --- | --- |
| FLUX.2 Klein, 1024×1024 | 43 s | 5.4 GB |
| FLUX.2 Klein, 768×768 | 21 s | 5.8 GB |
| FLUX.2 Klein edit of one picture, 1024×1024 | 77 s (model already loaded) | 5.2 GB |
| Z-Image Turbo, 1024×1024 | 107 s | 6.7 GB |
| Wan2.2 from a first frame, 832×480, 2 s | 69 s | 9 GB |
| Wan2.2 from a first frame, 832×480, 5 s | 178 s | 9 GB |
| Wan2.2 from a first frame, 1088×832, 2 s | 186 s | 8.7 GB |

For a model you have not used yet, the panel estimates the time from the chip and its GPU cores, scaled by [llama.cpp's table of Apple silicon](https://github.com/ggml-org/llama.cpp/discussions/4167); for M5 and later it gives an upper bound only. After the first run it goes by your Mac's own speed.

## More models and LoRAs

On the **Models** page:

- **Community** searches ModelScope and Hugging Face for LoRAs and models by style or subject. You can paste a link as well.
- **Added by me** takes the path of a `.safetensors` or `.gguf` file you have, or lets you choose one. On the same disk it is cloned, which takes no extra space, and your file is left alone.

These kinds work:

| Kind | LoRA | Model | Notes |
| --- | --- | --- | --- |
| Z-Image | ✓ | ✓ | Shares its text encoder and decoder with Z-Image Turbo above |
| FLUX.2 Klein 4B | ✓ | ✓ | Not the 9B |
| Wan2.2 5B | ✓ | ✓ | Not the 14B |
| SDXL | ✓ | ✓ | A complete model in one file; draws from words only |
| SD 1.5 | ✓ | ✓ | The same |

- A file is judged by the names and shapes of its layers, not by what it is called. One made for another model says so before you download it.
- Installed LoRAs appear in the studio form: turn on several, set how strong each is, and add its trigger word with a click. The chat model knows which ones you have too, so "draw it with the ink wash LoRA" works.
- Picture models you add take a CFG scale and a negative prompt. Those with Turbo, Lightning and the like in their name start with few steps and a low CFG; change that under **More settings** if it looks wrong.
- Some compressed copies of SD 1.5 (`.gguf`) also squeeze the small parameters that should be left alone, and their colours come out wrong: snow turns red. The panel marks such files; pick another version. Compression itself is fine: a proper 4-bit copy gets its colours right.
- Results marked as adult, and those that need an account, are left out of the search. Models and LoRAs come with their own licenses: look at the page before you use one.

## How it works

- The engine is the official macOS build of [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp) (MIT), pinned and checksummed. It starts when needed and listens on a private Unix socket, never a network port.
- One job at a time. One model is unloaded before another loads, and memory is given back after two idle minutes.
- Clips are decoded with the tiny autoencoder [TAEHV](https://github.com/madebyollin/taehv) (MIT): a few seconds, where the full decoder on Metal had not finished a tenth of a 1.4 second 832×480 clip after more than a minute. Slightly less detail.
- The conversation tools are `local_image` and `local_video`; each is offered only while a model for it is installed.
- The network is used only to download the engine and models, to check for a new version of this plugin, and to search when you open **Community**: what you search for goes to the site you chose, ModelScope or Hugging Face.

Everything is in `~/.dsh/easy-model`: `models`, `files` (what you made), `refs` (pictures you put in) and `engine`. To keep the models on another disk, set `modelDir` in the plugin's configuration.

## Limits

- Clips are silent and at most 5 seconds. This is a small 5B model: movement does not always follow the words, and clips made from words alone can grow odd extras. Drawing a picture you like first and then setting it moving works much better.
- Describe edits in English: asked to turn a cat into a Border Collie, the model only changed the fur when told in Chinese and drew the dog when told in English. In a conversation, the chat model is told to write edits in English.
- Cancelling takes effect when the engine finishes the step in hand, about 40 seconds for a 5 second clip.
- Clips are WebM, which QuickTime does not open; a browser or IINA does.
- Quitting Harness stops the job in hand.

## Development

```bash
npm test
```

No build step, no dependencies.
