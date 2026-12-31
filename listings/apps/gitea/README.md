# Gitea

A Git forge with its own database, behind Musher's sign-in. People use it in a browser,
and Git clients and scripts use it with a token.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `db` | `postgres:17.12-alpine` | 5432 | 10 GiB at `/var/lib/postgresql/data` | general.economy.nano | - |
| `web` | `docker.gitea.com/gitea:29.0.0-rootless` | 3000 (public) | 20 GiB at `/var/lib/gitea` | general.standard.nano | `db` |
| `bootstrap` (a job, runs at each rollout) | `docker.gitea.com/gitea:29.0.0-rootless` | - | - | general.economy.nano | `web` |

<!-- /list -->

## How it fits together

- **`web` is Gitea:** the pages, the API, Git over HTTPS and the package registries.
- **`db` holds the records:** accounts, issues, pull requests and tokens. The
  repositories themselves, attachments and packages are on `web`'s volume.
- **`bootstrap` runs Gitea's own command line** at each rollout. It makes the `admin`
  account if there is none, and registers Musher as a way to sign in. Gitea keeps both
  in its database and takes neither from settings.
- **`/api`, `/v2` and any request with a bearer token skip Musher's sign-in.** Gitea
  checks those itself. `/v2` is for container images, which must sit at the root. Git
  needs the bearer rule, because its addresses share no prefix.

## Why it is set up this way

- **Linking an account asks for its password.** Gitea can link by itself, but it then
  matches on the name before the @ too. Somebody whose email starts with `admin@` would
  get the `admin` account.
- **Accounts come from Musher only.** The sign-up form is closed, and nothing can be
  read without signing in.
- **No SSH.** Musher routes only HTTP to a page that people open.
- **No Git LFS.** Its clients send a kind of token that Musher's sign-in does not let
  through on repository addresses.
- **Gitea's settings file is on the volume,** because Gitea writes secrets into it at
  the first start.
- **The volume has to be writable by user 1000.** The image runs without root and cannot
  change the owner.

## Upgrading

- **From version 28 to 29:** tokens in a URL (`?token=`) are refused, so scripts have to
  send them in the `Authorization` header. SSH keys of type DSA stop working.
- Back up the database and the volume at the same moment. Gitea changes its database
  when it starts, and there is no way back to an older version.
- `web` and `bootstrap` take the same image, and move together. The job's command line
  has to know the tables that `web` made.
- Never change the secret key. It encrypts two-factor and mirror credentials, and what
  it encrypted cannot be read with another one.
- A new client secret for Musher's sign-in reaches Gitea through the job, but `web` uses
  the old one until it restarts.
- A new Admin password in the settings does not reach the account. Change it in Gitea.
- Keep the name `Musher` for the sign-in source. It is part of the address that Musher
  sends people back to.
