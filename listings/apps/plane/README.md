# Plane

The community edition of Plane with everything it needs: databases, a queue and a file
store. It has not run on Musher yet. What follows comes from upstream's compose file and
source.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `db` | `postgres:17.12-alpine` | 5432 | 20 GiB at `/var/lib/postgresql/data` | general.standard.nano | - |
| `cache` | `valkey/valkey:9.2.2-alpine` | 6379 | 5 GiB at `/data` | general.economy.nano | - |
| `queue` | `rabbitmq:4.4.2-alpine` | 5672, 15692 | 2 GiB at `/var/lib/rabbitmq` | general.economy.nano | - |
| `blob` | `chrislusf/seaweedfs:4.60` | 8333 | 10 GiB at `/data` | general.standard.nano | - |
| `migrator` (a job, runs at each rollout) | `makeplane/plane-backend:v1.5.3` | - | - | general.standard.nano | `db`, `cache` |
| `api` | `makeplane/plane-backend:v1.5.3` | 8000 | - | general.standard.nano | `db`, `cache`, `queue`, `blob`, `migrator` |
| `worker` | `makeplane/plane-backend:v1.5.3` | - | - | general.standard.nano | `db`, `cache`, `queue`, `blob`, `migrator` |
| `beat` | `makeplane/plane-backend:v1.5.3` | - | - | general.economy.nano | `db`, `queue`, `cache`, `blob`, `migrator` |
| `web` | `makeplane/plane-frontend:v1.5.3` | 3000 | - | general.economy.nano | - |
| `admin` | `makeplane/plane-admin:v1.5.3` | 3000 | - | general.economy.nano | - |
| `space` | `makeplane/plane-space:v1.5.3` | 3000 | - | general.economy.nano | - |
| `live` | `makeplane/plane-live:v1.5.3` | 3000 | - | general.standard.nano | `cache` |
| `gateway` | `caddy:2.11.9-alpine` | 8080 (public) | - | general.economy.nano | `api`, `web`, `admin`, `space`, `live`, `blob` |

<!-- /list -->

## How it fits together

- **`gateway` is the one public address.** It sends `/god-mode` to `admin`, `/spaces` to
  `space`, `/live` to `live`, the API and sign-in to `api`, `/uploads` to `blob`, and
  the rest to `web`. These are upstream's own routes.
- **`web` and `admin` are only files.** The browser calls the API on the address that
  the page came from, so all of it has to share one.
- **`migrator` runs at each rollout** and changes the database. `api`, `worker` and
  `beat` start once it has succeeded, so none of them holds the machine it needs.
- **`api` puts slow work on `queue`,** and `worker` does it: emails, webhooks, exports.
  `beat` adds the tasks that run on a schedule.
- **`live` lets people edit a page together.** It shares its state through `cache`.
- **Files go straight to the store.** The API signs each address, and the browser
  uploads and downloads through `/uploads`.

## Why it is set up this way

- **`/api/v1` and `/uploads` skip Musher's sign-in.** Plane checks an API key on the
  first, and the store checks a signature on the second. Everything else stays behind
  it.
- **The sign-in also guards `/god-mode`,** where the first person to sign up becomes the
  admin.
- **`migrator` tries again until it works.** Upstream's own wait never opens a
  connection, and a failed job does not run again before the next rollout.
- **SeaweedFS takes MinIO's place.** Plane is told that it is MinIO, so that it signs
  addresses for the public host.
- **RabbitMQ stays, with a volume and a fixed name.** Plane accepts no other kind of
  queue, and tasks wait in it. RabbitMQ names its folder after its host, so without a
  fixed name a new container would start empty.
- **The upload limit is set in two places,** `gateway` and `api`. Change both.

## Model access

Plane's AI help is not connected, and Musher's connection does not fit it. Plane reads a
provider, a key and a model name from the environment, and stores them on the first
start. But it accepts only a short fixed list of models, and it has no setting for the
address.

## Upgrading

- All the Plane images take one version and move together. `migrator` and `api` have to
  be the same image, because one makes the tables that the other expects.
- Back up `db` and `blob` together. Work items are in one, and their attachments in the
  other.
- Compare the gateway's routes with upstream's proxy file for the new version.
