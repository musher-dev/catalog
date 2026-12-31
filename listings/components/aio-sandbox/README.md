# AIO Sandbox

One container with a browser, a shell, files and code execution, for an agent to work
in. For a browser alone, [`playwright-mcp`](../playwright-mcp/README.md) is much
smaller.

## What runs

<!-- list: written by `task sync` -->

| Image | Port | Storage, at least |
| --- | --- | --- |
| `ghcr.io/agent-infra/sandbox:1.11.0` | 8080 | 10 GiB at `/home/gem` |

<!-- /list -->

## How it fits together

- **Another part connects through one of two outputs:** the private address for the REST
  API, or the MCP address, which gives browser, shell and file tools together.
- **Every caller sends the API key,** which the blueprint binds to both ends. A web
  interface that cannot send a header may put it in the URL.
- **The blueprint decides whether the port is public.** The sandbox checks the key
  either way, so a blueprint may let a bearer token past Musher's sign-in.
- **One gateway serves everything,** the desktop view and the editors included.
- **A model is optional.** The inputs only fill in settings for coding agents inside.

## Why it is set up this way

- **The key is required.** Without one, upstream opens every route, the shell included.
- **A start-up hook narrows upstream's own key check,** which lets through any address
  that ends like a static file. If the hook cannot find the rule it changes, it removes
  it, and every request then needs the key. A blueprint that sets its own hook loses
  this one.
- **Chromium runs without its own sandbox,** because that needs a system-call filter a
  node here cannot switch off. The container is the boundary.
- **Agents have no root.** `sudo` fails, so system packages have to be in the image.
- **Health is checked on an API route,** not on upstream's ping, which answers before
  the API is up.

## Upgrading

- Upstream does not publish how it builds this image. On a new version, read its files
  again, and test that the hook still matches.
- The volume holds the agent's files and the browser profile. Everything else is rebuilt
  at each restart.
