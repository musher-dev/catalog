# Vane

Vane, once named Perplexica, with its own search engine in the same container and the
organization's model behind it.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `web` | `itzcrazykns1337/vane:v1.12.2` | 3000 (public) | 5 GiB at `/home/vane/data` | general.standard.small | - |

<!-- /list -->

## How it fits together

- **`llm` runs nothing.** It stands for the organization's model connection and hands
  its address and key to `web`.
- **`web` runs Vane and a private SearXNG side by side.** Vane sends every search to it,
  and nothing outside the container can reach it.
- **A headless Chromium starts when a page has to be read,** and stops when idle.
- **Embeddings are made on the CPU in the same container,** with a small model that Vane
  downloads the first time it needs it.
- **One volume holds the settings, the chat library and uploaded files.**

## Why it is set up this way

- **The full image, not the slim one.** Vane needs search results as JSON, and the
  catalog's own `searxng` item serves web pages only.
- **No path skips Musher's sign-in.** Vane has no accounts. Its settings route returns
  the model key to anyone who can call it, and its search API asks for no credential.
- **The address it listens on is set by hand.** The container runtime would otherwise
  set it to the container's own name.
- **Health is checked on the home page.** Vane has no health route, and that page proves
  the server is up and can read its volume.

## Model access

The address and the key are set before the first start. The model name cannot be: Vane
reads none from its environment, so a person adds the model once in the setup screen.
When the connection's address or key changes, Vane adds a second provider beside the old
one, and the model has to be added to it again.

## Upgrading

- Back up the volume first. The chat library is a SQLite file on it.
- A new image also brings a new SearXNG, whichever was current when upstream built it.
- Run one replica only, because of that SQLite file.
