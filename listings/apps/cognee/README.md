# Cognee

One server that gives agents a shared memory. It turns text into a knowledge graph and
answers questions from it. [`graphiti`](../graphiti/README.md) does a similar job with a
separate graph database and an MCP server.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `cognee` | `cognee/cognee:1.6.21` | 8000 | 20 GiB at `/cognee-storage` | general.standard.small | - |

<!-- /list -->

## How it fits together

- **`llm` runs nothing.** It stands for the organization's model connection, and hands
  `cognee` the address, the key and the model name.
- **To store,** an agent sends text to the REST API. Cognee splits it into chunks,
  embeds each chunk, and asks the model for the entities and relationships in it.
- **To recall,** Cognee searches the graph and the vectors, and the model writes the
  answer.
- **Embeddings are made inside `cognee`,** on its own CPU. They never go to the model
  connection.
- **One volume holds everything:** SQLite for accounts and datasets, LanceDB for
  vectors, the graph database's files, the documents as they came in, and the embedding
  model.

## Why it is set up this way

- **The address stays private.** Cognee's sign-up route is open to anyone who can reach
  it, and no setting turns it off. Musher's sign-in cannot stand in front, because
  agents hold no session. A bearer exemption would let any token through to that same
  route.
- **No database part.** Upstream's own single-container recipe keeps these file
  databases on one volume. PostgreSQL and Neo4j are options, not requirements. The price
  is that `cognee` can only be one replica.
- **The embedder is named.** Left unset, Cognee sends embeddings to OpenAI with the key
  of the model connection, which fails for any other provider.
- **The embedding model is cached on the volume.** The default cache is inside the
  container, so every restart would download it again.
- **Three signing secrets are generated.** When one is missing, Cognee makes a random
  one at each start, and every session and token ends.

## Model access

The address, key and model name are all settings, so the connection on the deploy form
is enough. The blueprint adds `openai/` to the model name. Without it, a name such as
`claude-…` would go to Anthropic's own API.

The connection needs chat completions and nothing else. Other apps also ask for
streaming and tool calls. Cognee does not stream by default and calls no tools to build
memory. It asks for JSON with a schema, and falls back to asking in the prompt where an
endpoint refuses that.

## Upgrading

- Cognee changes its databases before it starts to listen, on every start. The startup
  check allows about seven minutes for that.
- Back up the one volume first. It holds the accounts and the graph as well as the
  documents.
