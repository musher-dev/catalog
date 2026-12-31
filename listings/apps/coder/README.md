# Coder

The control plane of Coder, with its database. Developers start workspaces from here,
and the workspaces run somewhere else. [`code-server`](../code-server/README.md) is one
editor in the browser, with no control plane.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `db` | `postgres:17.12-alpine` | 5432 | 10 GiB at `/var/lib/postgresql/data` | general.economy.nano | - |
| `web` | `ghcr.io/coder/coder:v2.39.9` | 7080 (public) | - | general.standard.nano | `db` |
| `bootstrap-owner` (a job, runs at each rollout) | `curlimages/curl:8.24.0` | - | - | general.economy.nano | `web` |

<!-- /list -->

## How it fits together

- **`web` is Coder:** the dashboard, the API, the relay for workspace connections, and
  one Terraform worker that builds workspaces.
- **All state is in `db`.** Coder keeps nothing on disk, so `web` has no volume.
- **`bootstrap-owner` makes the first account.** It runs at each rollout, waits for
  Coder on the private network, and creates the Owner if nobody has an account yet.
- **People sign in with one account.** Musher signs them in, and Coder then signs them
  in again as an OpenID Connect client of Musher, with no second password.
- **`/api`, `/derp` and `/bin` skip Musher's sign-in.** The CLI, the editors' extensions
  and workspace agents use them, and Coder checks those itself. They send Coder's own
  header, so an exemption for bearer tokens would let none of them in.

## Why it is set up this way

- **The Owner is made by a job,** because Coder's route for the first user asks for no
  credential. `/api` is open, and an exemption covers a whole prefix. Whoever found the
  address first could otherwise become Owner.
- **The check of `email_verified` is off.** Coder refuses a sign-in when the claim is
  missing. Musher only passes on an email that it has verified.
- **Workspace connections use WebSocket from the start.** Coder's default is another
  kind of upgrade, and it does not always notice when a proxy blocks that.
- **The database is given in parts.** Coder reads one address with the password inside,
  and a document cannot put that together. The driver fills in the parts from standard
  PostgreSQL variables.
- **One Terraform build at a time.** Upstream's default is three, and each one runs
  inside `web`. Raise it together with the machine.

## Model access

Coder Agents needs a model provider, and it cannot be set before the first start. This
version ignores provider settings in the environment. The Owner adds one in the
dashboard, or a script does it through Coder's API. The type `OpenAI Compatible` takes
any address, key and model that speak chat completions.

## Upgrading

- Back up PostgreSQL. Coder changes the database when it starts.
- Upstream supports only the newest patch of a minor version.
- Version 2.38 deletes the data of Coder Tasks, and ends tokens that were only for
  tasks. From 2.38.7, a template fails to build when an app's link uses a scheme such as
  `javascript:`.
- One error about a missing cluster address at each start is harmless. Coder then uses
  PostgreSQL for its messages, which suits one replica.
- A new Owner password in the settings does not reach the account. Change it in Coder.
