# Temporal

A Temporal server with its web interface, for workers that run in the same deployment.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `db` | `postgres:17.12-alpine` | 5432 | 10 GiB at `/var/lib/postgresql/data` | general.economy.nano | - |
| `schema-setup` (a job, runs at each rollout) | `temporalio/admin-tools:1.33.0` | - | - | general.economy.nano | `db` |
| `server` | `temporalio/server:1.33.0` | 7233, 7243 | - | general.standard.nano | `db` |
| `ui` | `temporalio/ui:2.61.0` | 8080 (public) | - | general.economy.nano | `server` |

<!-- /list -->

## How it fits together

- **`server` is all of Temporal in one process.** Workers and clients connect to it over
  its private address.
- **`db` holds every workflow history** and the index that search and lists use.
  `server` keeps nothing of its own.
- **`schema-setup` prepares the database.** It creates both databases, applies the
  migrations, waits for `server`, and then adds the `default` namespace.
- **`ui` is the only public part.** It passes the browser's calls on to `server`.
- **Your own workers are parts you add** to the deployment's blueprint. Nothing outside
  the deployment can reach `server`.

## Why it is set up this way

- **`server` has no public address** because nothing checks who calls it. Upstream's own
  setup runs without that check too.
- **One job replaces two of upstream's containers.** Every step is safe to repeat, so it
  runs on each install, update and redeploy. A failed run is not tried again until the
  next one, and the log says which step failed.
- **`server` restarts on a first install** until the job has made the schema. That is
  expected, and its start has about ten minutes.
- **The number of history shards is fixed** when the database is first made. `server`
  will not start with another number.
- **Connection pools are smaller than upstream's.** The defaults would allow more
  connections than PostgreSQL accepts.
- **The settings file for live changes is empty.** Upstream mounts one, the image has
  none, and `server` stops without it.
- **Anyone who can open `ui` can act on every workflow.** It has no accounts, and its
  news feed is off so that browsers do not call Temporal.

## Upgrading

- `server` and `schema-setup` take one release and move together. The job brings that
  release's migrations.
- `ui` has versions of its own.
- Move
  [one minor version at a time](https://docs.temporal.io/self-hosted-guide/upgrade-server),
  as Temporal asks, and back up PostgreSQL first.
- The `postiz` item has copies of the server and job files. Change them there too.
