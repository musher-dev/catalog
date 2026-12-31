# Models

One folder for each AI model. `models/<slug>/model.yaml` describes it, in the
[model format](https://specifications.musher.dev/reference/model/v2/spec/):
what it is, what it can do, its limits, its terms and, for an open model, its files
and the engines that have served them. It holds no price and no provider. Take each
fact from the maker's own pages, and list an engine only once it has served the
model on a Musher GPU. [`tests/models.test.ts`](../tests/models.test.ts) checks each document, and that none
disagrees with [`model-engines/models.yaml`](../model-engines/models.yaml).

## Add a model

1. Copy a folder that is like it, such as [`gpt-oss-20b`](gpt-oss-20b/model.yaml)
   for an open model, and name it after the model.
2. Fill in the facts from the maker's own pages.
3. Run `npm test`.
