# Models

One folder for each AI model Musher knows. `models/<slug>/model.yaml` says what the model
is, in the [model format](https://specifications.musher.dev/reference/model/v2/spec/): what it
can do, its limits and its terms. For an open model it also names the files, and each engine
that has served it with the settings it was served at.

It is a record of facts, and an offer of nothing. What Musher sells, and at what price, is
decided in Backstage. So a model is not a [listing](../docs/item-format.md): there is no page
to write and nothing to deploy, and some models here are in no marketplace.

**Merging changes nothing on Musher.** Staff enter the facts in Backstage by hand, until it can
read these files
([platform-api#3635](https://github.com/musher-dev/platform-api/issues/3635)).

## Add a model

1. Copy a folder that is like it, such as [`gpt-oss-20b`](gpt-oss-20b/model.yaml) for an
   open model, and name it after the model.
2. Fill in the facts from the maker's own pages.
3. Name an engine only once it has served the model on a Musher GPU. Serve at least 64,000
   tokens of context, so that an agent can use the model.
4. Run `task sync`, which updates the list in [`engines/`](../engines/README.md), and then
   `npm test`.

[`tests/models.test.ts`](../tests/models.test.ts) checks each document, and that its engines
take the settings it names.
