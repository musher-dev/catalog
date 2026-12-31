# Playwright MCP

Microsoft's MCP server for a browser: one headless Chromium that several agents can
share. For a shell and files as well, use [`aio-sandbox`](../aio-sandbox/README.md).

## What runs

<!-- list: written by `task sync` -->

| Image | Port | Storage, at least |
| --- | --- | --- |
| `mcr.microsoft.com/playwright/mcp:v0.0.88` | 8931 | - |

<!-- /list -->

## How it fits together

- **An agent connects through one of two outputs:** the MCP address, or the older SSE
  one for a client that needs it.
- **There is no key.** Whatever can reach the address can drive the browser, so a
  blueprint must keep it private.
- **Each session has a browser context of its own,** in memory. Cookies and logins do
  not cross between agents, and a restart ends every session.
- **Extra tool groups are an input,** and so are lists of origins to allow or block.
  Those lists are a filter and not a security boundary.

## Why it is set up this way

- **The check on the host name is off.** It protects a server on a developer's own
  machine. Here callers use a private name that is not known when the document is
  written.
- **Health expects an error.** The server has no health route. A plain request to the
  MCP path gets a 400 from the server itself, which proves it is up. The SSE path would
  open a session that never ends.
- **Chromium runs without its own sandbox,** as in upstream's image.

## Upgrading

- There is no data to back up.
- On a new version, check that a plain request to the MCP path still answers 400. If it
  does not, the part never becomes ready.
- Not every version has an image. Check that the tag exists first.
