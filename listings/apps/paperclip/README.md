# Paperclip

Paperclip with its own PostgreSQL, and with Claude Code agents running on the
organization's model.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `db` | `postgres:17.12-alpine` | 5432 | 10 GiB at `/var/lib/postgresql/data` | general.economy.nano | - |
| `web` | `ghcr.io/paperclipai/paperclip:2026.1023.0` | 3100 (public) | 20 GiB at `/paperclip` | general.standard.small | - |

<!-- /list -->

## How it fits together

- **`llm` runs nothing.** It stands for the organization's model connection and hands
  its address, key and model name to `web`.
- **`web` is the board, the API and the place agents run.** Each agent run starts a
  coding CLI, git and build tools inside this container.
- **`db` holds the company:** agents, tickets, budgets and the audit trail. The key that
  opens its encrypted secrets is a file on `web`'s volume, beside workspaces and
  uploads.
- **Two kinds of request skip Musher's sign-in.** The CLI, board API keys and remote
  agents send a bearer token, and Paperclip refuses a bad one itself. Webhooks that
  trigger a routine are signed, and Paperclip checks the signature.

## Why it is set up this way

- **Held at an older release on purpose.** The next one starts Claude agents on a new
  runner that ignores the server's model settings, so agents would stop using the
  connection. It also starts from a different file.
- **A shell starts the server.** It builds the database URL from its parts, and removes
  a trailing `/v1` from the model address, because Claude Code adds that itself.
- **The first person to claim the instance owns it.** Upstream's stricter mode needs an
  invite made on the command line.
- **The server may restart on a first start.** It exits when PostgreSQL is not up yet,
  and the platform starts it again.
- **Memory holds one or two agent runs.** Upstream sizes the server alone at what this
  machine has.

## Model access

Set before the first start, for agents on the **Claude Code** adapter. The address, key
and model name come from the connection, which has to speak the Anthropic Messages API,
and Paperclip reads them at each start. Every other adapter needs a credential that a
person adds.

## Upgrading

- Before moving past this release, find out how the new runner gets its model, and
  change the start command to match.
- The image installs the newest coding CLIs on the day it is built, so a new image moves
  those too.
- Paperclip migrates its database when it starts. Back up the database and the volume
  together: secrets cannot be read without the key on the volume.
