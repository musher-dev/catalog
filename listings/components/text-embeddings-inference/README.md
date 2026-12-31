# Text Embeddings Inference

Hugging Face's embeddings server on a CPU, for a stack whose language model offers no
embeddings.

## What runs

<!-- list: written by `task sync` -->

| Image | Port | Storage, at least |
| --- | --- | --- |
| `ghcr.io/huggingface/text-embeddings-inference:cpu-1.10.1` | 8080 | 5 GiB at `/data` |

<!-- /list -->

## How it fits together

- **Another part takes three outputs:** an OpenAI-compatible base URL, the API key and
  the model name. Wire all three from here, so they always agree.
- **It serves one model.** It downloads the model on the first start and keeps it on the
  volume, so later starts are quick.
- **The caller has to send small batches.** A request with more than 32 inputs is
  refused, not split.
- **Other items hold a copy of this component.** Change it here, then run
  `mise x -- task components:sync`.

## Why it is set up this way

- **The default model is small,** so it fits a small machine, and its licence is MIT.
- **It does not use upstream's port,** because the platform does not allow one that low.
- **The start may take ten minutes.** The server downloads, loads and warms up the model
  before it listens.
- **A token for Hugging Face is optional.** Only a gated or private model needs one.

## Upgrading

- Keep to the CPU tags. They run on x86-64 only.
- A different model gives vectors of a different size. Everything already stored has to
  be embedded again.
- There is nothing to back up. The volume is a cache of the model.
