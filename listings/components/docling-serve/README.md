# Docling Serve

The CPU build of Docling's API server, which turns documents into Markdown or JSON.

## What runs

<!-- list: written by `task sync` -->

| Image | Port | Storage, at least |
| --- | --- | --- |
| `quay.io/docling-project/docling-serve-cpu:v1.38.2` | 5001 | - |

<!-- /list -->

## How it fits together

- **Another part takes two outputs:** the private address and the API key, which it
  sends in the `X-Api-Key` header.
- **The caller sends a document or a link to one.** Long documents go to the
  asynchronous routes, and the caller asks for the result later.
- **Nothing is stored.** Tasks and results are in memory, so the caller keeps the
  output, usually in a vector database.

## Why it is set up this way

- **The key is required and has no default.** With an empty key the server lets every
  request through.
- **The metrics route is off,** because upstream serves it without the key.
- **Calls to remote models are off.** They would let a request send page images to
  another service.
- **Two workers, with two threads each.** Each worker loads its own copy of the models,
  and upstream's default of four threads would crowd the machine this is sized for.
- **The models are in the image.** That makes it large, and means there is no download
  at the start and no volume.
- **The start may take ten minutes.** The server does not listen until the models are
  loaded.

## Upgrading

- There is no data to back up.
- Keep to the CPU tags. The others need a GPU.
- On a new version, check which routes still answer without the key.
