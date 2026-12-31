# n8n (queue mode)

n8n with its executions handed to workers, for more load than one instance takes.
The [`n8n`](../n8n/README.md) app is the version with one instance.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `db` | `postgres:17.12-alpine` | 5432 | 10 GiB at `/var/lib/postgresql/data` | general.economy.nano | - |
| `queue` | `redis:8.12.2-alpine` | 6379 | 5 GiB at `/data` | general.economy.nano | - |
| `main` | `n8nio/n8n:3.8.5` | 5678 (public) | 2 GiB at `/home/node/.n8n` | general.standard.nano | `db`, `queue` |
| `worker-1` | `n8nio/n8n:3.8.5` | 5678, 5679 | - | general.standard.nano | `db`, `queue` |
| `runners-1` | `n8nio/runners:3.8.5` | 5680 | - | general.economy.nano | `worker-1` |
| `worker-2` | `n8nio/n8n:3.8.5` | 5678, 5679 | - | general.standard.nano | `db`, `queue` |
| `runners-2` | `n8nio/runners:3.8.5` | 5680 | - | general.economy.nano | `worker-2` |

<!-- /list -->

## How it fits together

- **`main` takes everything in:** the editor, the API, webhooks and schedules. It
  runs no workflow itself. It puts each one on the queue in Redis.
- **A worker takes it from there,** up to ten at once. Workflows, credentials and
  results are in PostgreSQL. Redis holds only IDs and short messages.
- **Code nodes run in a runner,** apart from the worker. A runner connects to one
  worker's own address, so the two are a pair.
- **One encryption key** is shared by `main` and both workers. Without it, saved
  credentials cannot be read.
- **Webhooks, forms, MCP triggers and the API skip Musher's sign-in,** because the
  services that call them hold no session. They open once every part is ready.

## Why it is set up this way

- **Scale by adding a pair,** a worker and its runner, or by raising a worker's
  concurrency. A second replica of a worker breaks the pair: one address stands for
  both.
- **No separate webhook processors.** `main` may take them, and that keeps one public
  address.
- **No second `main`.** n8n offers that with its Enterprise licence.
- **Everything waits for PostgreSQL and Redis.** n8n gives Redis 10 seconds and then
  exits. In a test, the workers restarted four times before it was up.
- **`main` has a bigger machine than the `n8n` app,** because the answer to every
  webhook passes back through it.

## Model access

`main` and the workers have the connection's address and key as n8n's credential overwrite for one
credential type, **Custom Model Endpoint**. n8n fills the empty fields of such a
credential from it whenever a workflow runs.

- **A person still creates the credential.** The editor leaves the two filled fields out
  of the form, and the credential is saved empty. n8n then lists the models that the
  address serves, and a person picks one on each node.
- **OpenAI credentials are left alone.** An overwrite hides the fields it fills, so
  nobody could enter a key of their own any more.
- **A changed connection arrives with a restart.** The key is never saved in n8n.
- **Whoever may use credentials can use up the connection.** n8n can send a credential to
  any address a workflow names.
- **n8n's built-in assistant is not connected.** It has settings of its own.

## Upgrading

- **From version 2 to 3:** the Chat section is off. An Execute Sub-workflow node can no
  longer read a workflow from a file or a URL, and `$evaluateExpression()` is gone from
  the Code node. Version 2 lists the affected workflows under Settings, Migration report.
- `main`, the workers and the runners take one version, and move together. n8n says
  that a runner's version has to match.
- n8n changes its database when it starts. Back up PostgreSQL first, and keep a copy
  of the encryption key with the backup.
