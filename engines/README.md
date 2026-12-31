# Engines

An engine is the program that loads an AI model onto a GPU and answers calls to it.
These are the three behind **Run a model** in the Musher Console.

| Engine | Choose it for |
| --- | --- |
| [vLLM](musher-engine-vllm/README.md), the default | The widest range of models |
| [SGLang](musher-engine-sglang/README.md) | Many requests that open with the same long text |
| [llama.cpp](musher-engine-llama-cpp/README.md) | Compressed models (GGUF), which fit a smaller card |

## Models they have served

Each row is a model that an engine has served on a Musher GPU, with the settings it was
served at. The facts are in the model's own document, in [`models/`](../models/README.md).

<!-- list: written by `task sync` -->

| Model | Licence | Download | Served by | Context, in tokens | Smallest card |
| --- | --- | --- | --- | --- | --- |
| [gpt-oss 20B](../models/gpt-oss-20b/model.yaml) | Apache-2.0 | 13.8 GB | vLLM | 65,536 | 24 GiB |
| [Qwen3 4B](../models/qwen3-4b/model.yaml) | Apache-2.0 | 8.04 GB | vLLM | 65,536 | 24 GiB |

<!-- /list -->

A model that is not here can still be run: a person names it on Hugging Face, and the
engine works out its settings.

## Rules of this folder

Nobody deploys an engine by hand, and no page offers one. Each is an item like any in
`listings/`, with the same layout and contracts. On top of that,
[`tests/engine-templates.test.ts`](../tests/engine-templates.test.ts) holds that:

- **The folder is the slug,** `musher-engine-<engine>`. The platform keeps every listing with
  that prefix out of the marketplace, and nothing outside this folder takes it.
- **One node, `engine`, on one NVIDIA GPU.** It takes `model`, `contextLength`, `hfToken` and
  a generated `apiKey`, each bound to the input of the same name.
- **Only what the gateway calls passes the sign-in:** `/v1`, or for SGLang three paths under
  it. A key of at least 16 characters is required there.
- **It is healthy only once its model has loaded,** because that is when a person starts to pay.
- **No listing names an engine as an alternative.**

## After a change here

Importing an engine changes no model that runs. In Backstage, staff then publish which
revision new models start on, and which models are offered by name on it.
