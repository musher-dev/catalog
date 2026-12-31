# Dify

Dify as one workspace, in the shape of upstream's own Docker Compose setup.
[`flowise`](../flowise/README.md) and [`langflow`](../langflow/README.md) are lighter,
with one container each.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `db` | `pgvector/pgvector:1.0.0-pg17-bookworm` | 5432, 8080 | 20 GiB at `/var/lib/postgresql/data` | general.standard.nano | - |
| `redis` | `redis:8.12.2-alpine` | 6379 | 5 GiB at `/data` | general.economy.nano | - |
| `blob` | `chrislusf/seaweedfs:4.60` | 8333 | 10 GiB at `/data` | general.standard.nano | - |
| `ssrf-proxy` | `ubuntu/squid:latest` | 3128 | - | general.economy.nano | - |
| `sandbox` | `langgenius/dify-sandbox:0.2.15` | 8194 | - | general.standard.nano | - |
| `plugin-daemon` | `langgenius/dify-plugin-daemon:0.6.20-local` | 5002 | 10 GiB at `/app/storage` | general.standard.small | `db`, `redis` |
| `api` | `langgenius/dify-api:1.21.1` | 5001 | - | general.standard.nano | `db`, `redis`, `blob` |
| `worker` | `langgenius/dify-api:1.21.1` | - | - | general.standard.small | `api` |
| `beat` | `langgenius/dify-api:1.21.1` | - | - | general.economy.nano | `api` |
| `web` | `langgenius/dify-web:1.21.1` | 3000 | - | general.standard.nano | - |
| `gateway` | `caddy:2.11.9-alpine` | 8080 (public) | - | general.economy.nano | `api`, `web`, `plugin-daemon` |

<!-- /list -->

## How it fits together

- **`gateway` is the only way in.** It keeps the routes of upstream's nginx, so the
  console, the published web apps and every API share one address: API paths go to
  `api`, plugin endpoints to `plugin-daemon`, and the rest to `web`.
- **`api` puts slow work on a queue in Redis, and `worker` takes it off:** indexing and
  embedding documents, async runs and triggers. `beat` only queues the periodic tasks.
- **PostgreSQL holds three things:** Dify's data, the plugin daemon's own database and
  the vectors of the knowledge bases.
- **`plugin-daemon` runs every model provider and tool.** Each is a plugin that it
  downloads, builds a Python environment for and starts as a process of its own.
- **`sandbox` runs Code nodes.** Its requests, and those of HTTP nodes and tools, leave
  through `ssrf-proxy`, which refuses private addresses. A workflow cannot reach the
  database that way.
- **The paths that published apps, API clients, webhooks and plugins use skip Musher's
  sign-in.** Dify checks each of those requests. The console stays behind the sign-in.

## Why it is set up this way

- **Not deployed yet.** The routes, the start order and the exempt paths follow
  upstream's compose file and source. That is why the listing is experimental.
- **Files are in an S3 store, not a shared directory.** `api` and `worker` both read
  uploads and each workspace's private key, and a volume mounts into one part only.
- **pgvector, not Weaviate,** which saves a second database.
- **Caddy, not nginx.** It needs no mounted file: a shell writes its configuration.
- **Only `api` migrates the database.** `worker` and `beat` wait for it, so two parts
  never migrate at once.
- **`sandbox` starts as root** to set up a chroot and a system-call filter, then changes
  user for each run. It needs no more than a container's default rights.
- **`ssrf-proxy` is pinned by digest,** because its publisher gives that image no
  versioned tag. It has a smaller memory cache than upstream's, to fit its machine.
- **Left out:** Agent V2 and its sandbox, live co-editing and every other vector store.
  The switches for the first two are off to match.
- **One workspace only.** The licence does not allow more without permission, and it
  requires the logo and copyright notices to stay.

## Model access

Not possible before the first start. Model providers are plugins, installed from the
Marketplace inside Dify, and Dify keeps their address, key and models in its database.
It has settings for hosted OpenAI access, but reads them only in its own cloud edition.

## Upgrading

- `api`, `worker`, `beat` and `web` take one release and move together. `sandbox` and
  `plugin-daemon` take the versions that release's compose file names.
- Compare upstream's nginx routes and its Squid files with the copies here.
- Back up PostgreSQL, the file store and the plugin volume together. Saved provider keys
  are in the database, but the key that opens them is in the file store.
