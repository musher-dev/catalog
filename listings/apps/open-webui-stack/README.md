# Open WebUI (full stack)

Open WebUI with its data in PostgreSQL and its live state in Valkey, on the
organization's model connection. [`open-webui`](../open-webui/README.md) keeps the same in
one container.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `db` | `pgvector/pgvector:1.0.0-pg17-bookworm` | 5432, 8080 | 10 GiB at `/var/lib/postgresql/data` | general.economy.nano | - |
| `cache` | `valkey/valkey:9.2.2-alpine` | 6379 | 5 GiB at `/data` | general.economy.nano | - |
| `web` | `ghcr.io/open-webui/open-webui:v0.14.3` | 8080 (public) | 8 GiB at `/app/backend/data` | general.standard.nano | `db`, `cache` |

<!-- /list -->

## How it fits together

- **`llm` runs nothing.** It stands for the organization's model connection, which can be
  Musher's model gateway, and hands its address, key and model name to `web`.
- **`db` holds accounts, chats and settings,** and the vectors of uploaded documents,
  through pgvector.
- **`cache` holds what is live:** who is connected, running tasks, the list of models and
  the sessions that were signed out.
- **`web` is Open WebUI.** Uploaded files stay on its volume, and so does the embedding
  model, which runs inside it.
- **Each password is generated once** and given to both ends. Open WebUI reads the one for
  the cache only as part of an address, so a line of shell builds that at the start.

## Why it is set up this way

- **These are the steps upstream gives for growing:** a real database, vectors in it, and
  a shared cache.
- **Sign-in, the open APIs and the embedding model** are as in `open-webui`, and so are
  the reasons.
- **`web` counts as ready only while `db` and `cache` answer.** The startup check does not
  ask for them, because a database that is still starting is a reason to wait and not to
  restart.
- **Both passwords are plain hex.** Open WebUI puts them into addresses as they are.
- **`web` is the same size as the single container.** The embedding model fills its memory,
  and that has not moved.
- **The width of a stored vector is fixed at the start.** The local model needs a quarter
  of it, and the rest is filled with zeros. That leaves room for a larger model later.

## Model access

Set before the first start, and **kept from then on**, as in `open-webui`. A later change
to the organization's connection does not arrive, so an admin makes it under Connections.

The API must list its models at `/models`, or a chat fails because its model is not found.

## Upgrading

- Back up `db` and the volume of `web` together. Open WebUI changes its database when it
  starts.
- Move the image together with `open-webui`. The component here is that one with a few
  additions, so carry a change to sign-in over too.
- Never change the vector width of a running deployment. Open WebUI refuses to start.
- `db` and `cache` are copies of the [`pgvector`](../../components/pgvector/README.md) and
  [`valkey`](../../components/valkey/README.md) components. Change them there.
