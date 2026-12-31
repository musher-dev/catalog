# Graphiti

Graphiti's MCP server, with its own graph database and embedding model. Agents add
memories to a knowledge graph that records when each fact was true.
[`cognee`](../cognee/README.md) does a similar job in one server with a REST API.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `graph-db` | `neo4j:2026.11.0-community` | 7474, 7687 | 10 GiB at `/data` | general.standard.small | - |
| `embeddings` | `ghcr.io/huggingface/text-embeddings-inference:cpu-1.10.1` | 8080 | 5 GiB at `/data` | general.standard.nano | - |
| `mcp` | `zepai/knowledge-graph-mcp:2.0.0-graphiti-1.0.1-standalone` | 8000 | - | general.standard.nano | `graph-db`, `embeddings` |
| `gateway` | `caddy:2.11.9-alpine` | 8080 | - | general.economy.nano | `mcp` |

<!-- /list -->

## How it fits together

- **An agent calls `gateway`** with the MCP API key. The gateway compares the whole
  `Authorization` value and passes the request to `mcp`. Anything else gets a 401.
- **`mcp` queues each episode** and answers at once. It works through a few at a time,
  and one at a time within a graph group.
- **For each episode,** it asks the model for entities and facts, asks `embeddings` for
  their vectors, and writes the result to `graph-db`.
- **`llm` runs nothing.** It stands for the organization's model connection.

## Why it is set up this way

- **A gateway with a key,** because the MCP server checks no credential, and anyone who
  reaches it can clear the graph. Musher's sign-in does not suit MCP clients, which hold
  no session.
- **Neo4j, not FalkorDB,** which is the server's default. Neo4j Community is under
  GPL-3.0, and FalkorDB is under the Server Side Public License. Upstream ships a
  compose file for Neo4j too.
- **`embeddings` takes up to 256 texts in one request.** Graphiti sends all of an
  episode's entities together, and this server refuses a request above its limit. Its
  default of 32 is too few for a long episode.
- **`mcp` waits for Neo4j** for up to ten minutes before it starts, because it exits if
  the database refuses it.

## Model access

The address, key and model name are all settings, so the connection on the deploy form
is enough. An address other than OpenAI's own makes Graphiti use its plain
chat-completions client.

The connection needs chat completions and nothing else. Other apps also ask for
streaming and tool calls, and Graphiti does neither. It does need a model API that
honours a JSON schema in `response_format`. The looser JSON mode was tried: the edges
came back empty and the episode was dropped.

Graphiti also has an Anthropic client. It fails in this image, because it passes a
`temperature` argument that the bundled Anthropic SDK no longer takes.

## Upgrading

- **From version 1 to 2:** the server no longer has a default graph group. Memories
  saved without one are in `main`, so tell the agent to use `main` to find them again.
- Back up the Neo4j volume. It holds the whole graph.
- Keep the embedding model and the vector length as they are. Old and new vectors cannot
  be compared, so a change means clearing the graph first.
- Neo4j takes its password on the first start only. A new value in the settings does not
  reach the database.
- `embeddings` is a shared component. Edit the copy in
  [`text-embeddings-inference`](../../components/text-embeddings-inference/README.md),
  then run `task components:sync`.
