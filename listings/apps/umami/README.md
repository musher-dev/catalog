# Umami

Umami web analytics on a PostgreSQL of its own. [`matomo`](../matomo/README.md) is the
larger one, with more kinds of report.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `db` | `postgres:17.12-alpine` | 5432 | 10 GiB at `/var/lib/postgresql/data` | general.economy.nano | - |
| `web` | `ghcr.io/umami-software/umami:3.5.1` | 3000 (public) | - | general.standard.nano | `db` |
| `set-admin-password` (a job, runs at each rollout) | `curlimages/curl:8.24.0` | - | - | general.economy.nano | `web` |

<!-- /list -->

## How it fits together

- **`db` holds everything:** sites, visits, replays and accounts. Umami keeps nothing on
  disk.
- **`web` starts after `db`.** It checks the database and migrates it before it answers,
  and ends if it cannot connect.
- **`set-admin-password` runs after `web`** and then stops. It signs in with the password
  that every new Umami has, and changes it to the generated one.
- **What visitors' browsers use is open to the internet:** the tracking script, the
  recorder, the addresses they report to, tracking pixels and short links. So is the MCP
  server, which asks for an API key.
- **Umami's sign-in is not open.** Nobody outside the organization can try a password.

## Why it is set up this way

- **The job exists because no setting does its work.** Umami's documentation publishes the
  first password. Without the job, anyone in the organization could sign in as the admin
  until someone changed it.
- **The job is safe to run again,** which it does at each rollout. Once the published
  password is gone it changes nothing, so a password that someone chose stays.
- **People have a second sign-in.** Umami cannot take an account from Musher's.
- **Umami is told which header holds a visitor's address.** With the usual one, many
  visitors would look like one person. It finds the region and city in a database that
  comes with the image.
- **One group of open paths is wider than we would like.** The recorder asks for its
  settings under `/api/websites`, and an open path cannot leave out the site's id. Umami
  asks for a session or a key on every other route there.

## Upgrading

- Back up `db` first. Umami changes it when it starts.
- After a new version, check that the routes under `/api/websites` still ask for a session
  or a key, and that a new Umami still begins with the same first password. The job
  depends on it.
- `db` is a copy of the [`postgres`](../../components/postgres/README.md) component.
  Change it there.
