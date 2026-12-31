# Redis

Redis as a part to build with, with a password and a volume.
[`valkey`](../valkey/README.md) does the same job, and an app can move from one to the
other.

## What runs

<!-- list: written by `task sync` -->

| Image | Port | Storage, at least |
| --- | --- | --- |
| `redis:8.12.2-alpine` | 6379 | 5 GiB at `/data` |

<!-- /list -->

## How it fits together

Another part of a deployment connects to the private address that this one publishes, as
one value or as a host name and a port. It sends the password that this one was given. In
a blueprint, give both ends the same generated password. Hex is the safe choice, because
it can go into a connection address as it is.

## Why it is set up this way

- **The password is the only check.** The image turns off Redis's own protection against
  strangers. With an empty password, Redis refuses to start.
- **A line of shell sets it.** Redis reads no password from the environment. The shell
  hands it over as configuration, so it never shows in a list of processes. It then runs
  the image's own start again, which gives up root.
- **Only letters, digits and a few signs are allowed in the password.** Redis splits its
  configuration at spaces and quotes.
- **It counts as ready when it answers `PONG`.** The port opens earlier, while Redis is
  still reading its data.

## Upgrading

- Edit the component here and run `task components:sync`. It writes the change into every
  app that runs a copy.
- Back up the volume first if what is in it matters.
- When you change the start command, look at `valkey` too. The two are built the same way.
