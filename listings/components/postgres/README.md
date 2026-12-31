# PostgreSQL

PostgreSQL as a part to build with: one server, one database and one role. For vectors,
use [`pgvector`](../pgvector/README.md).

## What runs

<!-- list: written by `task sync` -->

| Image | Port | Storage, at least |
| --- | --- | --- |
| `postgres:17.12-alpine` | 5432 | 10 GiB at `/var/lib/postgresql/data` |

<!-- /list -->

## How it fits together

Another part of a deployment connects to the private address that this one publishes, as
one value or as a host name and a port. It uses the user, the database and the password
that this one was given. In a blueprint, give both ends the same generated password. Hex
is the safe choice, because it can go into a connection address as it is.

## Why it is set up this way

- **The user, database and password count once,** when the first start creates the
  database on an empty volume. Later changes on the deployment do nothing. Use
  `ALTER ROLE` or `CREATE DATABASE`.
- **The data is in a folder on the volume,** not at its top. PostgreSQL refuses a folder
  that is not its own, and a new disk may have `lost+found` in it.
- **It counts as ready when it answers over the network.** While it sets up an empty
  volume, a temporary server answers only inside the container.

## Upgrading

- Edit the component here and run `task components:sync`. It writes the change into every
  app that runs a copy.
- A new minor version starts on the same data. A new major version does not: PostgreSQL
  then needs a [dump and restore, or `pg_upgrade`](https://www.postgresql.org/docs/17/upgrading.html).
- [`grafana`](../../apps/grafana/README.md) has a version of its own. Move it by hand.
