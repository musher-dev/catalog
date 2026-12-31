# Langfuse

Langfuse with everything it needs to run on its own: the web app, the worker, and the
four stores they share.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `db` | `postgres:17.12-alpine` | 5432 | 10 GiB at `/var/lib/postgresql/data` | general.economy.nano | - |
| `clickhouse` | `clickhouse/clickhouse-server:26.8.82.12` | 8123, 9000 | 20 GiB at `/var/lib/clickhouse` | general.standard.small | - |
| `cache` | `valkey/valkey:9.2.2-alpine` | 6379 | 5 GiB at `/data` | general.standard.nano | - |
| `blob` | `chrislusf/seaweedfs:4.60` | 8333 | 10 GiB at `/data` | general.standard.nano | - |
| `web` | `langfuse/langfuse:4.108.0` | 3000 (public) | - | general.standard.small | `db`, `clickhouse`, `cache`, `blob` |
| `worker` | `langfuse/langfuse-worker:4.108.0` | 3030 | - | general.standard.small | `web` |

<!-- /list -->

## How it fits together

A trace takes this way in:

1. `web` receives it from an SDK, checks the project's key and writes it to `blob`.
2. `web` puts a job in `cache`.
3. `worker` takes the job, reads the trace back from `blob` and writes it to `clickhouse`.
4. `web` reads `clickhouse` to show it.

- **`db` holds the rest:** people, projects, keys, prompts and settings. No traces.
- **Only `web` is public.** The API that SDKs call skips Musher's sign-in, and Langfuse
  checks the project's key there.
- **`llm` runs nothing.** It hands the organization's model connection to `web` and
  `worker`.

## Why it is set up this way

- **The first start makes an organization, a project, an owner and a key,** so an app can
  send traces at once. After that, Langfuse keeps what people change on screen.
- **The owner has a password and can also sign in through Musher.** Langfuse joins the two
  by email, which Musher has verified. Everyone else gets the role named on the form.
- **ClickHouse keeps fewer logs.** Six of its own log tables grow without limit and
  Langfuse never reads them, so they are off. Its log files would fill the container's
  disk, so warnings go to the console.
- **SeaweedFS, not MinIO.** Upstream's Helm chart uses it too, and maintained MinIO images
  are no longer published.
- **`blob` is private,** so uploads of images and audio from a browser are off.
- **`cache` must never drop a key,** or queued jobs are lost. That is Valkey's default, so
  do not set a memory policy on it.
- **`web` starts after its four stores, and `worker` after `web`,** because `web` applies
  the migrations of both databases.

## Model access

Langfuse's own assistant uses the organization's model connection. It is set before the
first start and read at every start.

It needs streaming and tool calls: the assistant streams its answers, and reads traces,
prompts and datasets through tools.

The playground and the evaluators that ask a model to judge do not use it. They need a
connection in each project, and no setting makes one. A person adds it on screen, or a
script can through Langfuse's public API once `web` answers.

## Upgrading

- Deployments older than Langfuse 4.108 have a first key without the `pk-lf-` and `sk-lf-`
  that Langfuse now asks for. That key is in `db` and keeps working. The first start after
  the upgrade adds a second one, the same with the prefixes.
- Move `web` and `worker` together, always to the same release. They share the jobs in
  `cache`. Only `web` migrates `db` and `clickhouse`, before it answers.
- Back up `db`, `clickhouse` and `blob` together. Keep the salt and the encryption key: a
  new salt ends every API key, and without the encryption key saved provider keys cannot
  be read.
- `db`, `cache` and `blob` are copies of the
  [`postgres`](../../components/postgres/README.md),
  [`valkey`](../../components/valkey/README.md) and
  [`seaweedfs`](../../components/seaweedfs/README.md) components. Change them there.
