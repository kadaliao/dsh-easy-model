[简体中文](README.md) | English

# Local Studio

Draw, edit and animate on your own Mac. One click installs the engine and an open model; after that it works offline, and your words and pictures stay on the machine.

![The studio panel: describe it on the left, what you made on the right](https://raw.githubusercontent.com/kadaliao/dsh-easy-model/main/docs/panel.jpg)

- **A studio panel**: describe it and pick a shape and size on the left; progress, previews and everything you made are on the right. Edit a finished picture further, or set it moving.
- **Or just ask in the conversation**: "draw a rainy street at night, locally", "make this picture move, slow push-in". The result shows up right there.

## What it needs

- A Mac with Apple silicon on **macOS 26 or later** (the engine's official build goes no lower).
- 16 GB of memory or more for pictures, 24 GB or more for video.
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

The two picture models share a text encoder, so the second one is 2.5 GB smaller. Downloads come from ModelScope and fall back to Hugging Face (the panel can swap them), carry on after an interruption, and are checked against their SHA-256.

### Measured

On an M1 Max with 32 GB, loading the model included:

| Task | Time | Engine memory |
| --- | --- | --- |
| FLUX.2 Klein, 1024×1024 | 49 s | 5.5 GB |
| FLUX.2 Klein edit, 768×768 | 47 s | 5.6 GB |
| Z-Image Turbo, 1024×1024 | 97 s | 6.9 GB |
| Wan2.2 from words, 832×480, 1.4 s | 68 s | 8.9 GB |
| Wan2.2 from a first frame, 544×544, 1.4 s | 40 s | 9 GB |
| Wan2.2 from words, 832×480, 5 s | 196 s | 8.9 GB |
| Wan2.2 from a first frame, 1088×832, 2 s | 203 s | 8.8 GB |

Once you have made one, the button estimates the next from how long the last took on your Mac.

## How it works

- The engine is the official macOS build of [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp) (MIT), pinned and checksummed. It starts when needed and listens on a private Unix socket, never a network port.
- One job at a time. One model is unloaded before another loads, and memory is given back after two idle minutes.
- Clips are decoded with the tiny autoencoder [TAEHV](https://github.com/madebyollin/taehv) (MIT): a few seconds, where the full decoder on Metal had not finished a tenth of a 1.4 second 832×480 clip after more than a minute. Slightly less detail.
- The conversation tools are `local_image` and `local_video`; each is offered only while a model for it is installed.
- The network is used only to download the engine and models, and to check for a new version of this plugin.

Everything is in `~/.dsh/easy-model`: `models`, `files` (what you made), `refs` (pictures you put in) and `engine`. To keep the models on another disk, set `modelDir` in the plugin's configuration.

## Limits

- Clips are silent and at most 5 seconds. This is a small 5B model: movement does not always follow the words, and clips made from words alone can grow odd extras. Drawing a picture you like first and then setting it moving works much better.
- Cancelling takes effect when the engine finishes the step in hand, about 40 seconds for a 5 second clip.
- Clips are WebM, which QuickTime does not open; a browser or IINA does.
- Quitting Harness stops the job in hand.

## Development

```bash
npm test
```

No build step, no dependencies.
