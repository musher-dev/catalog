# LiteLLM

The LiteLLM proxy on its own, with no database, in front of the organization's model.
[`litellm-stack`](../litellm-stack/README.md) is the one to use for real work.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `web` | `ghcr.io/berriai/litellm:v1.116.0` | 4000 | - | general.economy.nano | - |

<!-- /list -->

## How it fits together

- **One container answers everything.** A program calls the OpenAI-compatible API with
  the master key as its bearer token, and LiteLLM compares that with the key it was
  started with.
- **Nothing is kept.** There is no volume and no database, so there is nothing to lose
  in a restart.

## Why it is set up this way

- **No Musher sign-in in front.** The callers are programs that hold the master key.
  None of them has a Musher session.
- **The dashboard cannot be used.** Its sign-in writes the admin user and a session to
  the database, and fails without one.
- **No virtual keys, teams or budgets,** for the same reason.
- **The health check only asks whether the proxy is alive.** LiteLLM's other check tests
  the database as well, and `litellm-stack` uses that one.
- **The smallest machine is enough.** Loading the proxy takes about 560 MiB, and here
  there are no migrations to run on top of it.

## Model access

The component ships a configuration file, `/etc/litellm/config.yaml`, with one model in it.
The file takes the address, the key and the model's name from the environment, so it holds
no secret. LiteLLM reads it at every start, and a changed connection arrives with a
restart.

- **The model keeps its name.** A client asks LiteLLM for the name the connection has, and
  LiteLLM passes it on as it is.
- **More models need a database.** Only `litellm-stack` can add them.

## Upgrading

- There is nothing to back up.
- Move the image together with `litellm-stack`. The listings say that both run the same
  proxy.
- A stable release has a plain `vX.Y.Z` tag. A tag with `-rc` or `-dev` in it is a
  pre-release.
