# Steel Browser

One headless Chromium behind a REST API, for agents that drive a browser with code.
[`playwright-mcp`](../../components/playwright-mcp/README.md) is for an agent that browses
through MCP tools.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `browser` | `ghcr.io/steel-dev/steel-browser-api:latest` | 3000 | - | general.standard.small | - |

<!-- /list -->

## How it fits together

- **It has a private address only.** Another deployment reaches it through the `api`
  export, once the organization grants it that export.
- **An agent starts a session** over HTTP and gets back a WebSocket address. Puppeteer
  or Playwright connects there, and the API passes the traffic on to Chromium.
- **Short calls need no session.** One request returns a page as markdown, a screenshot
  or a PDF.
- **Nothing is kept.** The browser profile, files and logs live in the container.

## Why it is set up this way

- **A blueprint, although it is one part.** Steel builds every address it hands out from
  one setting. That has to be the part's own private address, and only a blueprint can
  give a part its own address. The export is a blueprint field as well.
- **Never public.** Steel has no sign-in, and whoever reaches it can open addresses
  inside the network and read the replies.
- **No web pages of Steel's own.** Its live view would need that one address to be the
  public one behind a sign-in, and an agent cannot pass a sign-in.
- **Chromium's raw debugging port is off.** The image would open it through a proxy.
  Clients go through the API, so nothing but the inspector page misses it.
- **One session at a time.** Steel holds one browser, and a new session replaces the one
  in progress. A larger machine does not change that.
- **No setting for a proxy.** Steel reads the variable and then ignores it. A proxy is
  chosen for each session.
- **Chromium runs as root, without its own sandbox.** That is how the image works, so
  the container is the boundary.

## Upgrading

- Upstream publishes only `latest`, and rebuilds it on every push. The image is pinned
  by digest, so an upgrade is a new digest. The build record on the image names the
  commit it came from.
- Read the source at that commit for the proxy setting, the debugging port and the way
  it builds addresses. The reasons above rest on them.
- There is nothing to back up. A restart ends the session in progress.
