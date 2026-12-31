# Matomo

Matomo web analytics with a MariaDB of its own. For something smaller, see
[`umami`](../umami/README.md).

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `db` | `mariadb:11.8.10` | 3306 | 10 GiB at `/var/lib/mysql` | general.economy.nano | - |
| `web` | `matomo:6.0.1-apache` | 8080 (public) | 5 GiB at `/var/www/html` | general.standard.nano | `db` |

<!-- /list -->

## How it fits together

- **`web` is Matomo on Apache.** It serves the reports to people, and the tracking script
  to the visitors of your sites.
- **`db` holds the visits, the reports and the settings.** The installer in `web` opens
  with its address and password filled in.
- **Matomo's program is on the volume of `web`,** not only in the image. The first start
  copies it there. The installer adds its settings and plugins go beside it.
- **Only three paths are open to the internet:** the tracking script, the address that
  records a visit, and Tag Manager's containers.

## Why it is set up this way

- **The installer runs behind Musher's sign-in,** so nobody outside the organization can
  claim a new deployment before you do.
- **Matomo is told how it is reached.** It sits behind a proxy, so it has to be told to
  write `https` links, and which header holds a visitor's address. With the usual header,
  many visitors would share one address.
- **Those settings are in a file of their own,** which Matomo reads before the one the
  installer writes. Neither overwrites the other.
- **Apache listens on a high port.** The container may not open a low one.
- **The health check asks for a plain file.** The database and the installer come later, so
  it does not wait for them.
- **`db` is from MariaDB's long-term series,** with the packet size that Matomo's own
  check asks for.

## Upgrading

- **A newer image does not upgrade a deployment.** The image copies Matomo to the volume
  only when it finds none there. Matomo's own updater does the upgrade, from its
  administration pages.
- So the tag here decides what a new deployment starts with. For one that runs, it changes
  only PHP and Apache.
- Back up `db` and the volume of `web` first, and keep the two together.
- The passwords of `db` are read once, on an empty volume. A later change on the
  deployment does not reach the database.
