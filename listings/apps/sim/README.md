# Sim

Sim's workflow editor with its live collaboration server, on the organization's model.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `db` | `pgvector/pgvector:1.0.0-pg17-bookworm` | 5432, 8080 | 10 GiB at `/var/lib/postgresql/data` | general.economy.nano | - |
| `cache` | `valkey/valkey:9.2.2-alpine` | 6379 | 5 GiB at `/data` | general.economy.nano | - |
| `realtime` | `ghcr.io/simstudioai/realtime:v0.9.92` | 3002 | - | general.standard.nano | `db`, `cache` |
| `app` | `ghcr.io/simstudioai/simstudio:v0.9.92` | 3000 (public) | 10 GiB at `/app/apps/sim/uploads` | general.standard.medium | `realtime` |

<!-- /list -->

## How it fits together

- **`llm` runs nothing.** It stands for the organization's model connection and hands
  its address and key to `app`.
- **`app` is the editor, the API and the place workflows run.** Uploaded files are on
  its volume.
- **`realtime` keeps the editor live** while several people work on one workflow. It
  also applies the database migrations each time it starts, before it serves anyone.
- **`db` holds everything else,** knowledge-base vectors included. `cache` carries
  messages between `app` and `realtime`.
- **The browser talks to two addresses.** A part has one public address and no routing
  by path, so `realtime` needs its own. It has no Musher sign-in, because a session for
  the editor's address does not carry over. It accepts a socket only from the editor's
  origin, with a one-time token that `app` gives a signed-in person.
- **Webhooks, the API and published MCP servers skip Musher's sign-in** on `app`. Each
  checks a key of Sim's own.

## Why it is set up this way

- **`realtime` runs the migrations** in place of upstream's one-time container. It
  carries the same scripts and will not start on an old schema.
- **There is no scheduler.** Upstream's scheduler image serves no port, and the platform
  stopped it each time. So schedules, polling triggers and clean-up jobs do not run.
- **A script in `app` creates the first account.** Sim reads no owner from its
  environment, so the script waits for the server, then signs the deployer up through
  Sim's own API. It does nothing once an account exists.
- **The server is told to listen on every address.** The container runtime sets the name
  Sim would listen on, and the script could then not reach it from inside.
- **A shell builds the database and Redis URLs,** and removes a trailing `/v1` from the
  model address, because Sim adds that itself.

## Model access

Set before the first start, through Sim's **LiteLLM** provider. The address and the key
come from the connection, and Sim lists the models that address reports. Sim has no
setting for a default model, so a person picks one in each Agent block. Knowledge bases
call OpenAI's embeddings with a key this item does not set, and Copilot needs a key from
sim.ai.

The model needs streaming and tool calls. An Agent block streams its answer to the
editor and calls the tools that a workflow gives it.

## Upgrading

- `app`, `realtime` and the schema move together, always on one release.
- Back up PostgreSQL and the uploads volume, and keep a copy of the **Encryption key**.
  It cannot be changed later, and saved credentials cannot be read without it.
- When you move the version, check that the first-account script still works. It depends
  on Sim's admin and sign-up routes.
