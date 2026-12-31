# LibreChat

LibreChat for a team on the organization's model connection, with its database and its
search index beside it. The database is FerretDB on PostgreSQL, where upstream runs
MongoDB.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `docdb` | `ghcr.io/ferretdb/postgres-documentdb:17-0.107.0-ferretdb-2.7.0` | 5432, 8080 | 10 GiB at `/var/lib/postgresql/data` | general.economy.nano | - |
| `mongo` | `ghcr.io/ferretdb/ferretdb:2.7.0` | 27017, 8088 | - | general.economy.nano | `docdb` |
| `search` | `getmeili/meilisearch:v1.60.2` | 7700 | 8 GiB at `/meili_data` | general.economy.nano | - |
| `web` | `registry.librechat.ai/librechat-ai/librechat-api:v0.9.0` | 3080 (public) | 5 GiB at `/app/uploads`, 2 GiB at `/app/client/public/images` | general.standard.nano | `mongo`, `search` |

<!-- /list -->

## How it fits together

- **`llm` runs nothing.** It hands the address, key and model name of the organization's
  model connection to `web`.
- **`docdb` stores everything:** accounts, conversations, agents and presets. It is
  PostgreSQL with the DocumentDB extension.
- **`mongo` translates.** LibreChat speaks to it as if it were MongoDB, and it turns each
  command into SQL for `docdb`. It keeps no data.
- **`search` is a copy of what is in `docdb`.** LibreChat indexes messages as it saves
  them, and compares the index with the database at every start.
- **`web` is LibreChat.** Attached files and generated images are on its own two volumes.
- **One password reaches both ends of the database.** FerretDB has no accounts of its own
  and signs LibreChat in as a PostgreSQL role. LibreChat takes one address with the
  password inside it, so a line of shell builds that at the start.

## Why it is set up this way

- **FerretDB, because MongoDB's server has the SSPL licence.** LibreChat keeps a test
  suite for FerretDB, and it tests this pair of versions. Upstream does not run it on
  every change, so try a new LibreChat version before you ship it.
- **People sign in once.** LibreChat takes the account from Musher's sign-in, and its own
  passwords are off.
- **The person who deploys is the only admin.** LibreChat compares the email at every
  sign-in. Everyone else is a plain user.
- **Only the agents API skips the sign-in,** for programs. It asks for a key that a person
  makes in LibreChat.
- **There is no search inside uploaded files.** That part of LibreChat needs embeddings,
  and the organization's default connection serves chat only.

## Model access

Set before the first start, and read again at every start, so a changed connection
arrives with a restart. LibreChat offers exactly the model that the connection names and
does not ask the API for a list. The setting can hold several names.

It needs streaming and tool calls. Every chat goes through LibreChat's agents, which
stream their replies and send their tools with the request.

## Upgrading

- Back up `docdb` and the volumes of `web`. Keep the credential key and its IV as they
  are, or the keys and tokens that people saved cannot be read.
- Move `docdb` and `mongo` together. FerretDB asks for the
  [matching DocumentDB image first](https://github.com/FerretDB/FerretDB/blob/v2.7.0/website/docs/installation/documentdb/docker.md#updating-to-a-new-version),
  then an `ALTER EXTENSION` in the database. Nothing here runs that step.
- `search` upgrades its index in place, and cannot go back. LibreChat can fill an empty
  index again from `docdb`.
- `search` is a copy of the [`meilisearch`](../meilisearch/README.md) app's component, with one
  output added. Keep the two in step.
