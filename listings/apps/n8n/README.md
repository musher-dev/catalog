# n8n

n8n as one instance: the editor, the API, webhooks and every execution in a single
container. [`n8n-queue`](../n8n-queue/README.md) hands executions to workers instead.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `web` | `n8nio/n8n:3.8.5` | 5678 (public) | 4 GiB at `/home/node/.n8n` | general.economy.nano | - |

<!-- /list -->

## How it fits together

- **One container does everything.** It serves the editor, takes webhooks in and runs
  the workflows itself.
- **All of its state is on one volume:** the SQLite database, with workflows,
  credentials and execution history, and n8n's settings file, with the encryption key
  n8n makes for itself on its first start.
- **n8n learns its own address from its endpoint.** The host, the webhook URL and the
  editor URL all come from the public address, so webhook links are right the first
  time.
- **The owner comes from the environment.** n8n gets the email of the person who
  deployed it and a bcrypt hash of the generated password. The password itself never
  reaches the container.
- **Webhooks, forms, MCP triggers, the public API and the instance MCP server skip
  Musher's sign-in,** because the services that call them hold no session.

## Why it is set up this way

- **The exemption is a list of paths, not "any bearer token".** The editor's own routes
  check a session cookie and never a bearer token, so a rule for tokens would let
  requests reach them without Musher's sign-in.
- **The owner is applied again on every start.** That removes the setup screen, which
  would give the instance to whoever opened it first. The cost is that n8n refuses to
  change the owner's email or password while this is on.
- **`N8N_WEBHOOK_URL`, not `WEBHOOK_URL`.** n8n lists the old name as deprecated, and it
  covered production webhooks only.
- **Readiness waits for the database.** n8n's plain health route answers as soon as the
  process is up, before its migrations finish.

## Model access

`web` has the connection's address and key as n8n's credential overwrite for one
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
- n8n changes its database when it starts. Back up the volume first.
- Back up the whole volume, not only the database. The encryption key is on it too, and
  saved credentials cannot be read without that key.
- When you move the version, check the exempt paths against upstream's endpoint
  settings.
