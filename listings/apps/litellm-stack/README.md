# LiteLLM Stack

The LiteLLM proxy with the database it needs for models, virtual keys, budgets and
spend, and a Redis for its cache. [`litellm`](../litellm/README.md) is the proxy alone,
and serves no models.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `db` | `postgres:17.12-alpine` | 5432 | 10 GiB at `/var/lib/postgresql/data` | general.economy.nano | - |
| `cache` | `redis:8.12.2-alpine` | 6379 | 5 GiB at `/data` | general.economy.nano | - |
| `web` | `ghcr.io/berriai/litellm:v1.116.0` | 4000 | - | general.standard.nano | `db`, `cache` |

<!-- /list -->

## How it fits together

- **`web` takes every request:** the OpenAI-compatible API, and the dashboard at `/ui`.
- **`db` holds all that LiteLLM remembers:** the models people add, provider keys, virtual keys, teams,
  budgets and spend. The salt key encrypts the provider keys in it.
- **`cache` holds spend counters and rate limits.** Once someone turns on response
  caching, it holds the cached answers too.
- **The master key has two uses.** It is the admin key of the API, and the password of
  `admin` in the dashboard.
- **Each password is generated once** and given to both ends of the connection, so the
  two always agree. LiteLLM builds the database address from its parts and does the
  encoding itself.

## Why it is set up this way

- **No Musher sign-in in front.** The callers are programs that hold a LiteLLM key, and
  none has a Musher session. LiteLLM's keys are the sign-in.
- **Models that people add are kept in the database,** so they are still there after a
  redeploy.
- **Response caching is off.** LiteLLM has no environment variable for it. It is turned
  on once, in the dashboard or through the API, and the database keeps the choice.
- **`web` has a bigger machine than the `litellm` app.** The first start runs every
  migration, and memory peaks near 630 MiB. That leaves too little of 1 GiB for the work
  each request brings.
- **The first start takes minutes.** The port opens only after all the migrations have
  run, so the startup check allows for that.

## Model access

LiteLLM starts with the connection's model, from the same configuration file as
[`litellm`](../litellm/README.md#model-access). People add other providers and models in the
dashboard. Those are in the database, and LiteLLM serves both.

The model from the file cannot be changed or removed in the dashboard. It follows the
deployment's connection, with a restart.

## Upgrading

- Back up `db` first, and keep the salt key with the backup. Without that key the saved
  provider keys cannot be read. Never change it.
- LiteLLM changes its database when it starts, before it answers.
- Move the image together with `litellm`.
- `db` and `cache` are copies of the [`postgres`](../../components/postgres/README.md)
  and [`redis`](../../components/redis/README.md) components. Change them there.
