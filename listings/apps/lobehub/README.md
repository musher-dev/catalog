# LobeHub

LobeHub (once LobeChat), server edition, for a team on the organization's model
connection. Its database, cache and file store run beside it.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `db` | `pgvector/pgvector:1.0.0-pg17-bookworm` | 5432, 8080 | 10 GiB at `/var/lib/postgresql/data` | general.economy.nano | - |
| `cache` | `redis:8.12.2-alpine` | 6379 | 5 GiB at `/data` | general.economy.nano | - |
| `blob` | `chrislusf/seaweedfs:4.60` | 8333 | 20 GiB at `/data` | general.standard.nano | - |
| `web` | `lobehub/lobehub:2.3.12` | 3210 (public) | - | general.standard.small | `db`, `cache`, `blob` |

<!-- /list -->

## How it fits together

- **`llm` runs nothing.** It hands the address, key and model name of the organization's
  model connection to `web`.
- **`db` holds accounts, chats, agents and the knowledge base,** with its vectors.
- **`cache` holds what is short-lived:** sessions, file links and the state of agents
  that are running.
- **`blob` holds the uploaded files, and is public.** Browsers send files to it and fetch
  them from it directly, through links that LobeHub signs. It refuses a request without a
  valid signature.
- **`web` starts last.** It migrates the database and opens the cache and the file store
  as it starts.

## Why it is set up this way

- **Search runs on plain PostgreSQL.** LobeHub's default needs ParadeDB, which has the
  AGPL licence. LobeHub offers this other way for managed databases.
- **Two parts of upstream's setup are left out.** The gateway has no licence we could
  identify, and without it agents run in the browser, which upstream supports. Web search
  needs a SearXNG that answers in JSON, and the catalog's does not.
- **People sign in once.** LobeHub takes the account from Musher's sign-in, and its own
  passwords are off.
- **LobeHub needs a set of signing keys** for the calls it makes to itself. The deploy
  form can only make random text, so the start command makes the keys each time and keeps
  them in memory.
- **`blob` knows its public address.** A signature covers the host name, so it accepts
  one made for the public address and one made for the private address.

## Model access

Set before the first start, and read again at every start, so a changed connection
arrives with a restart. The connection's model is the only one offered, and it is the
default for new agents and for the small jobs, such as naming a chat.

It needs streaming and tool calls. LobeHub streams its replies, and its agents call
plugins and MCP servers as tools.

The knowledge base also needs embeddings. LobeHub asks the same connection for
OpenAI's `text-embedding-3-small`, so a connection without that model cannot index
files. LobeHub has a setting for another one, which this item does not use yet.

## Upgrading

- Back up `db` and `blob` together, since the first points at files in the second. Keep
  the secret that encrypts saved provider keys, or they cannot be read.
- LobeHub changes its database when it starts, before it answers.
- `db` and `cache` are copies of the [`pgvector`](../../components/pgvector/README.md) and
  [`redis`](../../components/redis/README.md) components. `blob` is a version of
  [`seaweedfs`](../../components/seaweedfs/README.md) that knows its public address, so carry
  changes over by hand.
