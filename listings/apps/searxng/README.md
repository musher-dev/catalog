# SearXNG

A private search page for a team. SearXNG asks many search engines at once and merges
what they return.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `web` | `searxng/searxng:2026.11.12-de722ab1b` | 8080 (public) | - | general.economy.nano | - |

<!-- /list -->

## How it fits together

- **Musher signs people in,** and SearXNG has no accounts of its own. Being in the
  organization is enough.
- **SearXNG asks the engines itself.** They see this deployment's address and not the
  person's.
- **Pictures come through SearXNG too,** so the sites that host them never see the
  person's browser.
- **Nothing is kept.** Preferences are a cookie in each browser, and the caches fill
  again after a restart.

## Why it is set up this way

- **The limiter is off,** so there is no Valkey. It keeps bots away from a search page
  that is open to all, and the sign-in already does that.
- **Results are web pages only.** JSON is turned on in SearXNG's settings file, and no
  variable does it. The image's start script ignores arguments, so a command cannot
  write that file first. Tools that ask for JSON get a 403.
- **SearXNG listens on IPv4.** The image's default is IPv6, and it fails where IPv6 is
  off.
- **The secret key only signs picture links.** SearXNG refuses to start with the one it
  ships.

## Upgrading

- SearXNG has no releases. Every merge upstream makes an image named after its date and
  commit, so pick a recent one.
- Read the entrypoint and the settings template at that commit. The points above rest on
  both.
- There is nothing to back up.
