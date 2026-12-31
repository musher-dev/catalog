# SGLang engine

SGLang on one GPU, for **Run a model**. It keeps the start of earlier prompts in memory, so
requests that open with the same long text skip that part of the work.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `engine` | `lmsysorg/sglang:v0.5.23` | 30000 (public) | - | gpu.economy.small | - |

<!-- /list -->

## How it fits together

- **The platform starts it, hidden,** when someone runs a model and chooses SGLang under
  Advanced. It gives every parameter its value and makes the key.
- **The start command turns each value into an option** of `sglang serve`, because SGLang
  reads no setting from the environment.
- **It answers `503` on `/health` until the model has loaded.**
- **The model gateway calls it** at its public address with the key. Apps and people call the
  gateway, and never see the key or the address.

## Why it is set up this way

- **Only three paths pass Musher's sign-in,** not all of `/v1` as with the other engines.
  SGLang checks its key on no websocket, and `/v1/realtime` is one. With a speech model, all
  of `/v1` would open the GPU to the internet.
- **The key is an option on the command line,** where a process inside the container can read
  it. SGLang offers no other way.
- **Always give it a context length.** Without one it takes the model's full limit, whether or
  not that fits the card.
- **No model is offered by name on it yet.** It has served Qwen3 4B with a tool call, at
  32,768 tokens. An agent needs more: Hermes Agent refuses a model that reads less than
  64,000. gpt-oss 20B has not been tried.
- **Its parser names are its own.** Qwen3 4B takes `hermes`, as in vLLM. gpt-oss 20B should
  take `gpt-oss`, for tool calls and for reasoning, where vLLM has two other names.

## Upgrading

- The image is a CUDA 13 build that needs NVIDIA driver 580 or later.
- Read again in the new version which paths check the key. A new path under `/v1` stays closed
  until it is listed in the component.
- Serve a model on a GPU before you release it, with a tool call. Nothing here can test that.
