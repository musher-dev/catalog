# Langflow

Langflow as one container with a SQLite database, signing people in from Musher's own
sign-in.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `web` | `langflowai/langflow:1.14.1` | 7860 (public) | 5 GiB at `/app/langflow` | general.standard.nano | - |

<!-- /list -->

## How it fits together

- **One process serves the canvas and the API,** and runs the flows.
- **Musher signs people in, and Langflow trusts it.** Each request carries a token the
  platform signed. Langflow checks the signature, the issuer and an audience that
  belongs to this deployment alone, then creates an ordinary account the first time it
  sees someone.
- **Those accounts are never admins.** The admin is a separate account, with a generated
  password.
- **The API that runs flows skips Musher's sign-in,** for API clients. Langflow still
  asks for one of its own API keys there.
- **One volume holds the settings, the database and local knowledge bases.**

## Why it is set up this way

- **The database and the knowledge bases are moved onto the volume.** By default
  Langflow puts the database in its install directory and the knowledge bases in its
  home directory. Both would be lost each time the container is replaced.
- **MCP clients have to sign in.** Their route is shared with Langflow's own MCP
  settings page, and an exempt request carries no signed token, so exempting it would
  sign people out of that page.
- **The admin name and password are read once,** when the account is created. A changed
  password does nothing. A changed name makes a second admin, and a name that an
  ordinary user already has stops the start.
- **The start may take ten minutes.** An existing deployment runs its database
  migrations before it answers.
- **Any blueprint that uses this component has to forward the signed token.** The
  component reads its issuer and keys, so the platform refuses a blueprint that does
  not.

## Model access

Langflow gets the connection's address and key as environment variables, and makes them
global variables of every account. Its **OpenAI Compatible** provider reads its address and
key from there, and lists the models that address serves. A person picks the model in each
flow, because Langflow has no setting for a default one.

- **An account keeps what it has.** Langflow copies the variables when it starts and when
  an account is made. A person who has changed one keeps their own value.
- **Langflow refuses private addresses** unless `LANGFLOW_SSRF_ALLOWED_HOSTS` names them. A
  model that runs in the organization's private network needs that setting.

## Upgrading

- Back up the volume before you move the version. Langflow migrates its database when it
  starts, and going back needs the old copy.
- Keep the **Encryption key**. It encrypts the provider keys people save.
- **Up to release 0.3.0 nobody could save a provider key,** because the generated key had
  the wrong form. An update makes a new one, and people sign in once more. Somebody who
  had set a working **Secret key** by hand sets the same value as the **Encryption key**.
- **1.13 moved local knowledge bases from Chroma to SQLite.** Earlier revisions of this
  item kept them off the volume, so a base from before does not survive the move.
- **1.13 stops at startup** if two usernames differ only by letter case.
- Upstream releases often carry breaking changes, which is why the listing is in beta.
