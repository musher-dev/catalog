# llama.cpp engine

llama.cpp on one GPU, for **Run a model**. It serves GGUF files: models compressed to a half
or a quarter of their size.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `engine` | `ghcr.io/ggml-org/llama.cpp:server-cuda-b12110` | 8080 (public) | - | gpu.economy.small | - |

<!-- /list -->

## How it fits together

- **The platform starts it, hidden,** when someone runs a model and chooses llama.cpp under
  Advanced. It gives every parameter its value and makes the key.
- **There is no start command.** Every setting used here has an environment variable of its
  own, and the image starts the server.
- **It downloads the model before it opens its port,** and then answers `503` on `/health`
  until the model has loaded.
- **The model gateway calls it** at its public address, under `/v1`, with the key. Apps and
  people call the gateway, and never see the key or the address.

## Why it is set up this way

- **A model is named with its compression,** such as `ggml-org/Qwen3-1.7B-GGUF:Q4_K_M`. So this
  engine's `model` takes a colon, and the other two refuse one.
- **It has no commit and no parsers to set.** It reads how a model calls tools from the model's
  own chat template.
- **It answers to any model name.** It serves one model, whatever a request asks for.
- **The context is shared by the requests that run at once,** so each gets a part of it.
- **Its web page stays behind Musher's sign-in,** because it loads without the key.
- **No model is offered by name on it yet.** It has served Qwen3 1.7B.

## Upgrading

- Take one of upstream's `server-cuda` builds. A plain `server` build runs on the processor.
- Read again in the new version which paths check the key, and that `/health` still answers
  `503` while a model loads.
- Serve a model on a GPU before you release it. Nothing here can test that.
