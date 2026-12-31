# Grafana

Grafana with a PostgreSQL of its own, which also holds an empty database for the numbers
you want to chart.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `db` | `postgres:17.12-alpine` | 5432 | 10 GiB at `/var/lib/postgresql/data` | general.economy.nano | - |
| `web` | `grafana/grafana:13.4.1` | 3000 (public) | - | general.economy.nano | `db` |

<!-- /list -->

## How it fits together

- **`db` holds two databases that cannot see each other.** `grafana` is Grafana's own:
  people, dashboards, alerts and saved passwords. `data` is empty, and yours to fill.
- **Three roles use them.** `grafana` owns the first. `data_writer` owns the second, for
  the program that fills it. `data_reader` can only read it, and Grafana connects as that
  one.
- **Another deployment can fill `data`.** The blueprint exports it, and the organization
  grants access to the export.
- **`web` starts after `db`** and finds `data` already set up as a data source. The source
  always has the same id, so a dashboard made by a script can name it.

## Why it is set up this way

- **Grafana reads `data` as a role that cannot write.** It passes on whatever SQL a person
  types into a panel.
- **There is no volume for Grafana.** Everything it must keep is in `db`. A plugin
  installed on screen is gone after a restart, so the form asks for plugins by name and
  each start installs them.
- **People sign in once,** with the role that the form names. Grafana does not reset roles
  at sign-in, or everyone an admin had promoted would be back where they began.
- **The `admin` account is there for the first day.** Whoever deploys signs in with it
  once, to make their own account an admin.
- **A bearer token skips Musher's sign-in,** for scripts. Grafana checks the token. Its
  metrics page needs none, so that page is off.
- **Two encryption keys are set from one value.** Grafana has a public default for each.
- **A database that is down does not restart Grafana.** It stops receiving requests until
  the database is back.

## Upgrading

- Back up `db`, and keep the encryption key with the backup. Saved passwords cannot be read
  without it. Never change it.
- Grafana changes its database when it starts, before it answers.
- The databases, roles and passwords in `db` are made once, on an empty volume. A later
  change on the form does not reach them. Change the role in PostgreSQL as well.
- `db` is not a plain copy of the [`postgres`](../../components/postgres/README.md)
  component, so `task components:sync` leaves it alone. Move its version by hand.
