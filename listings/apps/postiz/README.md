# Postiz

Postiz with the Temporal server it uses to publish posts on time. The server and its
two setup jobs are the ones in [`temporal`](../temporal/README.md).

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `db` | `postgres:17.12-alpine` | 5432 | 10 GiB at `/var/lib/postgresql/data` | general.economy.nano | - |
| `redis` | `redis:8.12.2-alpine` | 6379 | 5 GiB at `/data` | general.economy.nano | - |
| `temporal` | `temporalio/server:1.33.0` | 7233, 7243 | - | general.standard.nano | `schema-setup` |
| `schema-setup` (a job, runs at each rollout) | `temporalio/admin-tools:1.33.0` | - | - | general.economy.nano | `db` |
| `namespace-setup` (a job, runs at each rollout) | `temporalio/admin-tools:1.33.0` | - | - | general.economy.nano | `temporal` |
| `web` | `ghcr.io/gitroomhq/postiz-app:v2.31.0` | 5000 (public) | 10 GiB at `/uploads` | general.standard.small | `redis`, `temporal`, `namespace-setup` |

<!-- /list -->

## How it fits together

- **`web` is all of Postiz in one container:** the interface, the API and the workers
  that publish, behind one web server. Uploaded media is on its volume.
- **`temporal` keeps the schedule.** Each post is a workflow, so one that falls due
  while `web` restarts still goes out.
- **Two jobs prepare Temporal,** on each install and update. `schema-setup` sets up its
  databases before `temporal` starts, and `namespace-setup` adds the `default` namespace
  that Postiz runs in. `web` waits for both.
- **`db` holds Postiz's data and Temporal's two databases.** `redis` is its cache.
- **Two paths skip Musher's sign-in.** Social networks fetch a post's media from the
  uploads path. The public API checks a key of its own.

## Why it is set up this way

- **One PostgreSQL, not two.** Upstream runs a second one for Temporal.
- **No Elasticsearch.** Temporal's search uses PostgreSQL, and Postiz registers the
  fields it needs there when it starts.
- **No Temporal interface and no debugger.** They are upstream's tools for developers.
- **A shell starts `web`.** Postiz takes its database and Redis only as whole URLs, so
  the shell builds them, and it makes every public link from one address.
- **X and Reddit have no fields.** Postiz signs in to X in a way that X
  [no longer gives new apps](https://github.com/gitroomhq/postiz-app/issues/2525), and
  Reddit takes no new requests for its API.
- **The first start can take minutes,** because Postiz writes its database schema before
  anything answers. It has 15 minutes.

## Model access

Only in part, and not wired. Postiz reads an OpenAI key from its environment, which this
item does not set, so the writing assistant is off. It has no setting for a base URL,
though the OpenAI libraries inside it read one from the environment too. Nobody has
tried that here. The model names are fixed in its code and are all OpenAI's, so any
other address would have to answer to those names.

## Upgrading

- Never change the files of `temporal`, `schema-setup` and `namespace-setup` here. They are
  copies of those in [`temporal`](../temporal/README.md#upgrading), which `task sync`
  writes.
- Postiz changes its own schema at each start. Back up PostgreSQL and the uploads volume
  first.
