# LiteLLM

The LiteLLM proxy on its own, with no database and no configuration, for a first look.
It serves no models. [`litellm-stack`](../litellm-stack/README.md) is the one to use for
real work.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `web` | `ghcr.io/berriai/litellm:v1.108.3` | 4000 | - | general.economy.nano | - |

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

Not set up. LiteLLM takes its models from a configuration file or from its database, and
this item has neither.

LiteLLM can read them before its first start. A setting names a YAML file, which lists
each model with its address and key, and the file can take those values from the
environment. A component can declare such a file, so this item could serve the
organization's model connection without a database. Nobody has tried it here yet.

## Upgrading

- There is nothing to back up.
- Move the image together with `litellm-stack`. The listings say that both run the same
  proxy.
- A stable release has a plain `vX.Y.Z` tag. A tag with `-rc` or `-dev` in it is a
  pre-release.
