# Crawl4AI

A crawler with an API that turns web pages into Markdown for agents and RAG pipelines.

## What runs

<!-- list: written by `task sync` -->

| Image | Port | Storage, at least |
| --- | --- | --- |
| `unclecode/crawl4ai:0.9.5` | 11235 | - |

<!-- /list -->

## How it fits together

- **Another part connects through one of two outputs:** the API address, or the MCP
  address for an agent. Both need the API token as a bearer token.
- **The API, the MCP server and a small test page share one port.** Chromium and a Redis
  for job results run in the same container.
- **Nothing is kept.** Results last an hour, and a restart loses them, so the caller has
  to store what it needs.
- **A model is optional.** The provider, address and key are inputs, read when the
  server starts. A request cannot send the key to another address.

## Why it is set up this way

- **The token is required for two reasons.** It guards the routes, and without one the
  server listens inside its own container only.
- **Private addresses are refused.** A crawl cannot reach your other parts unless
  `allowInternalURLs` is on.
- **Deep crawls are off,** as upstream ships them. `allowDeepCrawl` turns them on.
- **Chromium runs without its own sandbox,** as in upstream's image, so the container is
  the only boundary around the pages it loads.

## Upgrading

- There is no data to back up.
- On a new version, check which routes upstream leaves open without the token.
