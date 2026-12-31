# Hindsight

A memory service for agents: an API and its background worker, with a database built in.

## What runs

<!-- list: written by `task sync` -->

| Image | Port | Storage, at least |
| --- | --- | --- |
| `ghcr.io/vectorize-io/hindsight-api:1.4.1` | 8888 | 10 GiB at `/home/hindsight/.pg0` |

<!-- /list -->

## How it fits together

- **Another part takes the API address** and sends the API key as a bearer token. MCP
  clients use the same address and key.
- **The blueprint gives it a model.** Hindsight takes a provider, an address, a key and
  a model name as inputs, and calls that model each time a memory is stored.
- **The model has to return output that follows a JSON schema.** Asking Hindsight to
  reflect fails without it.
- **Embeddings and reranking run on the CPU here,** and use none of that model's quota.
- **Memories are in a PostgreSQL inside the container,** on the volume. A blueprint can
  pass a connection URL to use its own server, which needs pgvector.

## Why it is set up this way

- **The key check is switched on by an extension.** Without it, every route is open.
- **The worker has a fixed name.** By default it takes the container's name, which
  changes at each restart, and work claimed under the old name is never finished.
- **The full image, not the slim one,** because the slim one has no local models.
- **No web interface.** That is in another of upstream's images.
- **The start may take ten minutes.** It migrates the database and loads both models
  before it answers.

## Upgrading

- Hindsight migrates its database when it starts. Back up the volume first, or your own
  server if you use one.
- The volume has to be writable by user 1000. The start stops with a clear message when
  it is not.
