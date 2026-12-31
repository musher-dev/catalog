# Model engines

What runs a model on a GPU that a person rents: the engines, and which models
each one has served.

| | |
| --- | --- |
| [`templates/`](templates) | One item for each engine: vLLM, SGLang and llama.cpp |
| [`models.yaml`](models.yaml) | The models offered by name, and what each engine needs to serve them |

What a model *is* has its own document, in [`models/`](../models/README.md).

## Rules of this folder

`model-engines/templates/` holds the engines behind **Run a model** on the
Console's Models page: vLLM, the default, SGLang and llama.cpp. They are kept as
the agents' listings are: same layout, same contracts, and never offered in the
catalog. [`tests/musher-engines.test.ts`](../tests/musher-engines.test.ts) holds what is particular to them:

- the slug is `musher-engine-<engine>`, a prefix nothing outside the folder takes;
- the listing is a `BLUEPRINT` with no `agentParts`, and no listing names it as an
  alternative;
- the Blueprint has one node, `engine`, on one NVIDIA GPU, and declares `model`,
  `contextLength`, `hfToken` and a generated `apiKey`, each bound to the input of
  the same name;
- only `/v1` passes the platform's sign-in, or for SGLang the three paths under it
  the gateway calls, and the key is required and at least 16 characters.

`model-engines/models.yaml` lists the models offered by name, with what each
engine needs to serve them and which engines have served them on a Musher GPU.

platform-api hides a kept listing by its slug's prefix, `musher-engine-` as well
as `musher-agent-`, so the storefront never shows these.
