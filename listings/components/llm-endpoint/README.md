# LLM Endpoint

A language model that runs somewhere else, as a part of a blueprint. An app that calls a
model holds a copy of this, usually as `components/llm.yaml`.

## What runs

<!-- list: written by `task sync` -->

| Image | Port | Storage, at least |
| --- | --- | --- |
| - | - | - |

<!-- /list -->

## How it fits together

The deploy form asks for one model connection, and the blueprint gives it to this part.
The part that calls the model takes three plain values from the outputs: the address,
the key and the model name. `task listing:new` writes all of this for a new app with
`--with llm`.

## Why it is set up this way

- **One connection, three values.** They come from one choice, so an address never sits
  beside another provider's key.
- **The needs of the model are stated here,** because an app only sees three values and
  cannot ask for more. This copy asks for chat completions with streaming and tool
  calls.
- **An app that needs less drops the rest** in its own copy.
  [`cognee`](../../apps/cognee/README.md) and
  [`graphiti`](../../apps/graphiti/README.md) ask for neither.
- **Nothing checks the address.** A platform that fetched any address a person typed
  could be pointed at private ones. A wrong key shows up first in the app that uses it.

## Upgrading

- There is nothing to back up. It holds no version of anything.
- `task components:sync` does not touch the copies, because their needs differ. When the
  outputs change here, change each `llm.yaml` too.
