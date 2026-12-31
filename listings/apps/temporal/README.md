# Temporal

A Temporal server with its web interface, for workers that run in the same deployment.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `db` | `postgres:17.12-alpine` | 5432 | 10 GiB at `/var/lib/postgresql/data` | general.economy.nano | - |
| `schema-setup` (a job, runs at each rollout) | `temporalio/admin-tools:1.33.0` | - | - | general.economy.nano | `db` |
| `server` | `temporalio/server:1.33.0` | 7233, 7243 | - | general.standard.nano | `schema-setup` |
| `namespace-setup` (a job, runs at each rollout) | `temporalio/admin-tools:1.33.0` | - | - | general.economy.nano | `server` |
| `ui` | `temporalio/ui:2.61.0` | 8080 (public) | - | general.economy.nano | `server` |

<!-- /list -->

## How it fits together

- **`server` is all of Temporal in one process.** Workers and clients connect to it over
  its private address.
- **`db` holds every workflow history** and the index that search and lists use.
  `server` keeps nothing of its own.
- **`schema-setup` prepares the database** before `server` starts. It creates both
  databases and applies the migrations.
- **`namespace-setup` adds the `default` namespace** once `server` is ready.
- **`ui` is the only public part.** It passes the browser's calls on to `server`.
- **Your own workers are parts you add** to the deployment's blueprint. Nothing outside
  the deployment can reach `server`.

## Why it is set up this way

- **`server` has no public address** because nothing checks who calls it. Upstream's own
  setup runs without that check too.
- **Two jobs, as upstream has two containers.** `server` stops when its database has no
  schema, and a namespace needs a server that runs. One job cannot stand on both sides.
- **Every step of a job is safe to repeat,** so both run on each install, update and
  redeploy. Neither waits or tries again by itself. When one fails, so does the rollout,
  and the log says which step it was.
- **`server` starts once.** A restart during an install is a fault, not something to wait
  out.
- **The number of history shards is fixed** when the database is first made. `server`
  will not start with another number.
- **Connection pools are smaller than upstream's.** The defaults would allow more
  connections than PostgreSQL accepts.
- **The settings file for live changes is empty.** Upstream mounts one, the image has
  none, and `server` stops without it.
- **Anyone who can open `ui` can act on every workflow.** It has no accounts, and its
  news feed is off so that browsers do not call Temporal.

## Upgrading

- `server` and the two jobs take one release and move together. `schema-setup` brings that
  release's migrations, and has applied them before the new `server` starts.
- `ui` has versions of its own.
- Move
  [one minor version at a time](https://docs.temporal.io/self-hosted-guide/upgrade-server),
  as Temporal asks, and back up PostgreSQL first.
- [`postiz`](../postiz/README.md) runs copies of the server and both jobs. Change them
  here, and `task sync` writes the copies.
