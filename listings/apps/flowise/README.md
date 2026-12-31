# Flowise

Flowise as one container: the canvas, the API that published chatflows answer on, and a
SQLite database.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `web` | `flowiseai/flowise:3.1.4` | 3000 (public) | 5 GiB at `/home/node/.flowise` | general.standard.nano | - |

<!-- /list -->

## How it fits together

- **One process serves everything:** the builder, the prediction API, the embedded chat
  widget, webhooks and MCP.
- **Its state is on one volume.** The database, uploaded files and logs are all settings
  that point under the same directory.
- **The key that encrypts credentials comes from outside.** The platform generates it,
  so it is not on the volume with the data it protects.
- **Some routes skip Musher's sign-in:** prediction, chat widgets, webhooks, MCP and
  vector upserts. Flowise serves these without a session and checks a chatflow's own API
  key where one is assigned. Vector upserts always need an API key.

## Why it is set up this way

- **The exemption is a list of paths, not "any bearer token".** Flowise's own list of
  open routes also holds the one that registers an account, and its first caller becomes
  the admin. A rule for tokens would open that route to the internet.
- **The admin is the first signed-in person to reach the sign-up screen.** Nothing here
  creates one, so the listing asks for it to be done at once.
- **SQLite, not PostgreSQL.** Upstream documents PostgreSQL. This item keeps to one
  container and one volume.
- **A small file is loaded before Flowise.** The 3.1.4 image was built with a release of
  its session store, `connect-sqlite3` 0.9.17, that no longer opens a SQLite file by its
  name, so Flowise ended before it listened. The file opens it. Remove it once an image
  holds 0.9.18 or later.
- **The first start is slow.** Flowise runs its migrations and loads every node package
  before it listens, so readiness allows it a few minutes. An earlier, shorter limit
  ended first starts that would have finished.
- **A flow that opens the bundled Chromium needs more memory** than the machine here is
  sized for.

## Model access

Not possible before the first start. Flowise reads no model address, key or name from
its environment. A person adds a credential for the provider, and sets the model and the
base URL on each chat model node. A Flowise variable of the runtime type can read the
environment, but a person has to create it, and it does not fill in a credential.

## Upgrading

- Flowise migrates its database when it starts. Back up the volume, and keep a copy of
  the **Secret key** with it: saved credentials cannot be read without it.
- From 3.1.4 the image runs as `node` instead of root, and upstream moved the data to
  that user's home directory. The volume has to be writable by user 1000.
- When you move the version, compare the exempt paths with upstream's own list of open
  routes.
