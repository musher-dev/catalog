# Firecrawl

Self-hosted Firecrawl behind a key check. An agent or a script sends a web address and
gets the page back as markdown.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `db` | `ghcr.io/firecrawl/nuq-postgres:sha-ec940138f15c` | 5432 | 10 GiB at `/var/lib/postgresql/data` | general.economy.nano | - |
| `queue` | `rabbitmq:4.4.2-alpine` | 5672, 15692 | - | general.economy.nano | - |
| `cache` | `redis:8.12.2-alpine` | 6379 | 5 GiB at `/data` | general.economy.nano | - |
| `browser` | `ghcr.io/firecrawl/playwright-service:sha-2728749372ee` | 3000 | - | general.standard.nano | - |
| `api` | `ghcr.io/firecrawl/firecrawl:2.11.1000` | 3002 | - | general.standard.small | `db`, `queue`, `cache`, `browser` |
| `gateway` | `caddy:2.11.9-alpine` | 8080 | - | general.economy.nano | `api` |

<!-- /list -->

## How it fits together

- **`gateway` checks the API key** and passes the request to `api`. Anything else gets a
  401, except the browser's own check before a cross-site call.
- **`api` is several programs in one part:** the API and the workers that scrape, crawl
  and extract. Upstream's own supervisor starts them, and stops them all when one ends.
- **A page goes to `browser` first,** which renders it in Chromium. A plain fetch is the
  fallback.
- **`db` holds the job queue and the results.** `queue` carries messages between the
  workers, and `cache` holds crawl state and rate limits.

## Why it is set up this way

- **A gateway with a key,** because self-hosted Firecrawl serves every request as one
  team without limits. Its own key check needs a database that upstream does not
  publish. Musher's sign-in does not fit an API either: its exemption lets any bearer
  token through.
- **`api` waits for the three stores** before it starts. Its supervisor ends when one of
  them refuses a connection. In a test without the wait, the container failed once and
  stayed down.
- **Redis, not Valkey.** Upstream calls Valkey untested.
- **No FoundationDB.** Upstream's compose file has it, and only an experimental queue
  uses it.
- **Two scrape workers, not five, and four pages at once.** Upstream's figures are for
  machines twice the size.
- **PostgreSQL's log is kept near 1 GiB.** Upstream's script allows 16 GB, which could
  fill the volume.
- **The database is called `postgres`.** The queue's clean-up jobs run in that one only.
- **`queue` has no volume.** It holds only messages in flight.

## Model access

No model is connected, so `/extract`, JSON formats and summaries fail. Firecrawl can
read an address, a key and a model name from its settings before the first start. But it
calls OpenAI's Responses API at that address, and Musher's model connections offer chat
completions. It also has a setting for an Ollama server, which is another API again.

## Upgrading

- `api` and `browser` move together. They share the shape of a request.
- Upstream builds an image from every merge, and `latest` moves with it. Take a numbered
  image.
- The queue's tables are made on the first start only. When upstream changes them, an
  existing database does not get the change, so compare that script first.
- Back up `db` if the results matter.
