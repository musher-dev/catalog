# Activepieces

The community edition of Activepieces, in the shape of upstream's own Docker Compose
setup.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `db` | `pgvector/pgvector:1.0.0-pg17-bookworm` | 5432, 8080 | 10 GiB at `/var/lib/postgresql/data` | general.economy.nano | - |
| `queue` | `valkey/valkey:9.2.2-alpine` | 6379 | 5 GiB at `/data` | general.economy.nano | - |
| `app` | `ghcr.io/activepieces/activepieces:0.95.0` | 8080 (public) | - | general.standard.nano | `db`, `queue` |
| `worker` | `ghcr.io/activepieces/activepieces:0.95.0` | 8080 | 5 GiB at `/usr/src/app/cache` | general.standard.nano | `app` |

<!-- /list -->

## How it fits together

- **`app` is the builder, the API, webhooks and the MCP server.** It runs no flows.
- **`worker` runs them.** It asks `app` for jobs over the private network and reports
  back the same way. It holds no database or queue password, only a token made from a
  secret the two share.
- **`db` holds everything,** including the files that steps produce.
- **`queue` holds jobs that wait,** and locks.
- **Webhooks, app events, run callbacks and the MCP routes skip Musher's sign-in,**
  because the services that call them hold no session. Hosted forms and chat pages are
  part of the web interface, so they do not.

## Why it is set up this way

- **PostgreSQL has pgvector,** as upstream's has. Without it Activepieces skips the
  table for knowledge bases when it starts.
- **A script in `app` creates the owner.** Activepieces reads no owner from its
  environment, and the first account owns the instance. The script signs the deployer up
  through the API and does nothing once an account exists. If it fails, the sign-up page
  is the way in.
- **Flows run without a sandbox.** That is upstream's default. The sandboxed modes need
  rights a container here does not have.
- **The worker takes two jobs at once.** Upstream plans about 1 GB for each. The
  builder's menus and step tests are jobs too, so one slot would hold them up behind a
  flow.
- **The public address is set twice.** Without the second setting, MCP clients were told
  to use plain `http` addresses.
- **The first start is slow.** It runs hundreds of migrations, so `app` gets about ten
  minutes and `worker` a little longer.

## Model access

Not possible from the environment. AI providers are records in the database, and an
administrator adds them on Activepieces' own screens or through its API. A custom
provider takes a base URL, a key and a list of models, so a script could add one after
the first start, as the owner script does. Nothing here does that yet. One OpenAI key
can come from the environment, but it only pays for searching MCP tools.

## Upgrading

- `app` and `worker` take one release. A worker does no work while its release does not
  match.
- Back up PostgreSQL first, and keep a copy of the **Encryption key** with it. Saved
  connections cannot be read without it.
- When you move the version, check the owner script and the exempt paths against
  upstream's routes.
