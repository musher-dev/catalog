# ContextForge MCP Gateway

IBM's gateway for MCP servers, with its database and cache. Agents reach many MCP
servers through one address and one token.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `db` | `postgres:17.12-alpine` | 5432 | 10 GiB at `/var/lib/postgresql/data` | general.economy.nano | - |
| `cache` | `valkey/valkey:9.2.2-alpine` | 6379 | 5 GiB at `/data` | general.economy.nano | - |
| `gateway` | `ghcr.io/ibm/mcp-context-forge:v1.1.4` | 4444 (public) | - | general.standard.small | `db`, `cache` |

<!-- /list -->

## How it fits together

- **An agent calls `gateway`** with a ContextForge token. The gateway checks it, finds
  the tool in its registry, and calls the MCP server or REST API behind it.
- **`db` holds everything that lasts:** the registry, users, teams, tokens and metrics.
- **`cache` holds lookups and sessions.** The gateway runs two processes, and they need
  one place to share these.
- **People sign in to Musher and then to ContextForge.** A request with a bearer token
  skips the first and goes straight to ContextForge's own check, because MCP clients
  hold no session.

## Why it is set up this way

- **A small script starts the gateway.** ContextForge reads the database and the cache
  from one address each, with the password inside. A document cannot put that together,
  so the script does, and then starts the image's own program.
- **Valkey, not Redis,** for its licence. ContextForge only speaks the Redis protocol to
  it.
- **15 database connections for each process.** The default is 200, and PostgreSQL
  allows 100 in all.
- **Readiness asks for the database and the cache.** ContextForge's plain health route
  says yes even when the database is down.
- **Private addresses are refused** when somebody registers a server, which is
  ContextForge's default. The deploy form has a switch, for MCP servers on the
  organization's own network.
- **The admin pages are on,** although upstream has deprecated them. Its separate web
  interface is not part of this item.

## Model access

ContextForge has a chat page and a model proxy, and both need a model provider. A person
adds one in the admin pages, or a script does it through the API. This version reads no
address, key or model name from its settings, so none can be set before the first start.
It has a type for any OpenAI-compatible address.

## Upgrading

- Back up PostgreSQL together with the credential encryption key. Without that key,
  saved credentials cannot be read, so never rotate it.
- A new JWT signing key ends every token that agents hold.
- The gateway changes the database before it answers. The startup check allows about ten
  minutes.
- The admin's email and password count on the first start only.
