# Open WebUI

Open WebUI in one container, on the organization's model connection.
[`open-webui-stack`](../open-webui-stack/README.md) is the same app with a database and a
cache of its own.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `web` | `ghcr.io/open-webui/open-webui:v0.14.3` | 8080 (public) | 8 GiB at `/app/backend/data` | general.standard.nano | - |

<!-- /list -->

## How it fits together

- **`llm` runs nothing.** It stands for the organization's model connection, which can be
  Musher's model gateway, and hands its address, key and model name to `web`.
- **`web` is all of Open WebUI,** with an embedding model that runs inside it. Documents
  are searched in the container. Only the question and the passages found go to the
  language model.
- **Everything is on the one volume:** accounts and chats in SQLite, vectors in Chroma,
  the uploads and the embedding model.
- **The APIs that programs call skip Musher's sign-in,** as do incoming webhooks. Open
  WebUI checks each request itself, by its own API key or the token in a webhook's address.

## Why it is set up this way

- **People sign in once.** Open WebUI takes the account from Musher's sign-in, and its own
  passwords are off. The first person to sign in is the admin.
- **Accounts are matched by email,** which Musher has verified. Someone who once had a
  password here keeps their chats.
- **A bearer token does not skip the sign-in.** Open WebUI's sign-up page checks no
  credential, so in an older deployment any token would let a stranger register.
- **The first start is slow.** It fetches the embedding model and loads it on one vCPU
  before anything answers. The copy in the image is hidden behind the volume.
- **One thread for the embedding model.** It would otherwise start one for each core of
  the host.
- **The Ollama connection is off.** An Ollama server works through the model connection
  instead, at its `/v1` address.

## Model access

Set before the first start, and a changed connection arrives with a restart. Open WebUI
copies the address, key and model into its database at the first start and prefers that
copy. So the component runs `/etc/musher/connection.py` before each start, which replaces
the copy. There is a setting that reads them again at each start, but it would also undo
every other choice an admin has made.

- **Only what Musher gave is replaced.** A connection that an admin added stays, and so
  does another default model they chose.
- **An app from before revision 16 of the component** gets a new key from then on. Its
  default model follows from the change after that one.

The model needs streaming and tool calls. Open WebUI sends its built-in tools with every
chat unless an admin turns that off for a model.

The API must list its models at `/models`, or a chat fails because its model is not found.

## Upgrading

- Back up the volume first. Open WebUI changes its database when it starts.
- Check that the new version still keeps its settings in the `config` table, one row for
  each. The start-up step above writes three of them.
- Move the image together with `open-webui-stack`. Its component is this one with a few
  additions, so carry a change to sign-in over too.
- There is no way from here to the stack. Nothing moves the data.
