# vLLM engine

vLLM on one GPU: the default engine behind **Run a model**. It supports the widest range of
models of the [three](../README.md).

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `engine` | `vllm/vllm-openai:v0.31.0` | 8000 (public) | - | gpu.economy.small | - |

<!-- /list -->

## How it fits together

- **The platform starts it, hidden,** when someone runs a model. It gives every parameter its
  value and makes the key, so no form shows them.
- **The start command turns each value into an option** of `vllm serve`, and leaves out the
  ones that were not given.
- **vLLM opens its port last.** It downloads the model, loads it and compiles it for the card
  first. So `/health` answers only when the model can.
- **The model gateway calls it** at its public address, under `/v1`, with the key. Apps and
  people call the gateway, and never see the key or the address.

## Why it is set up this way

- **The address is public** because the gateway calls a provider at a public address only.
  Everything outside `/v1` stays behind Musher's sign-in: `/invocations` serves the same model
  and asks for no key.
- **A short key is refused.** vLLM reads an empty one as no key at all, and would then answer
  anyone.
- **It takes 90% of the card's memory,** a little under vLLM's own default. The rest is for
  memory that vLLM does not count.
- **A start may take about 45 minutes,** for a large model on a slow link. One that takes
  longer is started again, and goes on with its download.
- **The model is not kept on a volume.** A move to another host downloads it again.
- **Code that a model's repository ships is never run.**
- **vLLM's request log stays off.** Members can read the engine's log, and it would show them
  what others asked.

## Upgrading

- The image is a CUDA 13 build. A later one may need a newer NVIDIA driver than the hosts have.
- Read again in the new version: which paths check the key, when `/health` starts to answer, and
  the names of the options and parsers.
- Serve a model on a GPU before you release it, with a tool call. Nothing here can test that.
- A parser's name is recorded with each model, in [`models/`](../../models/README.md). Change
  both together.
