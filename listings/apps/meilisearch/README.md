# Meilisearch

One Meilisearch server with a public API. An application indexes its documents here and
sends searches from its backend or from a browser.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `web` | `getmeili/meilisearch:v1.56.2` | 7700 | 8 GiB at `/meili_data` | general.economy.nano | - |

<!-- /list -->

## How it fits together

- **The API is the only way in.** Production mode serves no web page, so Musher's
  sign-in would have nobody to sign in. The master key is the gate.
- **The master key is for servers.** A server uses it to index documents and to make
  tenant tokens, and browsers search with those.
- **Every index is on the volume,** together with the task queue.

## Why it is set up this way

- **Production mode,** because Meilisearch then refuses to start without a master key.
- **Indexing may use 512 MiB.** By default Meilisearch gives it two thirds of the
  memory, which leaves too little for searches while a large import runs. Raise it
  together with the machine.
- **In-place upgrades are always on.** A Meilisearch database opens only under the exact
  version that wrote it. Without this setting, every new version would leave existing
  deployments unable to start. It does nothing until the version changes.
- **No snapshots or dumps.** Nothing here can import one, so a backup could not be
  restored. The listing asks people to keep their documents elsewhere.
- **Telemetry is off.** Upstream has it on.

## Model access

Full-text search needs no model. Semantic search needs an embedder, and Meilisearch
keeps that as a setting of each index. The address, key and model go in through its API
once the index exists, so nothing can be set before the first start. The exception is a
key for OpenAI's own embeddings, which it can read from the environment.

Its chat feature is experimental and off. It is turned on and pointed at a model through
the API as well.

Meilisearch refuses to call a private address unless the network is allowed in its
settings. An embedder on the private network, such as
[`text-embeddings-inference`](../../components/text-embeddings-inference/README.md), would
need that first.

## Upgrading

- The upgrade is one way. An older version refuses the database afterwards.
- Upstream says it is not atomic: a failure part of the way can damage the database. Be
  ready to index the documents again.
- The server listens before the upgrade is done. The rest runs as an `upgradeDatabase`
  task, so a green deployment does not mean that it finished. Check the task.
