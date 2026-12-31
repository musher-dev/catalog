# Metabase

The open-source edition of Metabase with its own database. People build charts over the
databases that they connect to it.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `db` | `postgres:17.12-alpine` | 5432 | 10 GiB at `/var/lib/postgresql/data` | general.economy.nano | - |
| `web` | `metabase/metabase:v0.66.4.3` | 3000 (public) | - | general.standard.small | - |
| `bootstrap-admin` (a job, runs at each rollout) | `curlimages/curl:8.24.0` | - | - | general.economy.nano | - |

<!-- /list -->

## How it fits together

- **`web` is Metabase.** It keeps nothing on disk. People, questions, dashboards and
  saved connections are all in `db`.
- **`bootstrap-admin` makes the first account.** It runs at each rollout, waits for
  Metabase on the private network, and creates the admin if nobody has an account yet.
- **People sign in twice.** Musher comes first, and then Metabase's own email and
  password. The open-source edition has no OpenID Connect.
- **`/api`, `/oauth` and `/.well-known` skip Musher's sign-in.** Scripts and MCP clients
  use them, and Metabase checks their keys and tokens itself.

## Why it is set up this way

- **The admin is made by a job,** because Metabase shows its one-time setup token to
  anyone until the first account exists. `/api` is open, and an exemption covers a whole
  prefix. Whoever found the address first could otherwise become admin.
- **PostgreSQL, not the built-in H2 file,** which upstream says is not for production.
- **The encryption and session keys are set from the first start,** so that no saved
  password is ever stored in the clear.
- **Public links are off.** Their pages stay behind Musher's sign-in, so a link would
  not open for anyone outside. Embeds have the same limit.
- **The liveness check does not ask the database.** A slow database takes Metabase out
  of use for a while, and does not restart it.
- **`web` does not wait for `db`.** In one test it failed once while PostgreSQL was
  starting, and the restart fixed it.
- **Java may use 75% of the memory.** Its own default is a quarter, which leaves most of
  the machine unused.

## Model access

Metabot, the built-in assistant, uses the connection from the first start. Metabase takes
its address, key and model as the provider **OpenAI-compatible API**, which speaks chat
completions with tool calls.

- **The settings win over the admin pages.** An admin cannot choose another model there,
  so a change of model is a change of the deployment's connection.
- **Not the OpenAI provider.** That one calls OpenAI's Responses API, which Musher's
  gateway does not have.
- **Metabase refuses private addresses** unless `MB_LLM_ALLOWED_NETWORKS` is
  `allow-private`. A model in the organization's private network needs that setting.

## Upgrading

- Back up PostgreSQL together with the encryption key. Saved connections cannot be read
  without the key.
- Metabase changes its database before it answers. The startup check allows about ten
  minutes, because the first start takes several.
- A new Admin password in the settings does not reach the account. Change it in
  Metabase.
