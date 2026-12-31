# PostgreSQL with pgvector

PostgreSQL with the `vector` extension turned on, for a deployment that keeps embeddings
beside its tables. [`postgres`](../postgres/README.md) is the same without the extension.

## What runs

<!-- list: written by `task sync` -->

| Image | Port | Storage, at least |
| --- | --- | --- |
| `pgvector/pgvector:1.0.0-pg17-bookworm` | 5432, 8080 | 10 GiB at `/var/lib/postgresql/data` |

<!-- /list -->

## How it fits together

An app takes the address from this component's outputs, as one value or as host and
port. It passes in the user, the password and the database name, and gives the same
three to the part that connects. The address is private.

## Why it is set up this way

- **The extension is made on the first start,** in the app's own database. Databases
  that are added later need `CREATE EXTENSION vector`.
- **A small Perl program is the first process.** It starts PostgreSQL as the image does,
  and answers an HTTP check that says when PostgreSQL accepts connections. Musher only
  had HTTP checks when this was written. `postgres` now runs a command instead, and that
  would do here too.
- **No liveness check.** Recovery after a hard stop can take minutes, and a restart
  would begin it again.

## Upgrading

- A newer image brings a newer `vector` library, but each database keeps the extension's
  old SQL until someone runs `ALTER EXTENSION vector UPDATE` in it. The old SQL works
  with the newer library. From 0.8 to 1.0 it lacks one new function.
- **Keep the tag on Debian bookworm.** The plain `pg17` tag moved to trixie, which sorts
  text by other rules. An existing database's text indexes would then miss rows until
  someone runs `REINDEX DATABASE` in each.
- The user, the password and the database name only count while the volume is empty.
  After that, change them in PostgreSQL.
- Back up first. A new major version of PostgreSQL is a `pg_upgrade`, not a new tag:
  version 18 also keeps its data in another folder.
- Apps hold copies of this file. Edit the one here, then run `task components:sync`.
