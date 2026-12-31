# Valkey

Valkey, the open-source fork of Redis, as a part to build with. It has a password and a
volume. Programs made for Redis can use it, and [`redis`](../redis/README.md) is here as
well.

## What runs

<!-- list: written by `task sync` -->

| Image | Port | Storage, at least |
| --- | --- | --- |
| `valkey/valkey:9.2.2-alpine` | 6379 | 5 GiB at `/data` |

<!-- /list -->

## How it fits together

Another part of a deployment connects to the private address that this one publishes, as
one value or as a host name and a port. It sends the password that this one was given. In
a blueprint, give both ends the same generated password. Hex is the safe choice, because
it can go into a connection address as it is.

It publishes the same things under the same names as `redis`. To move an app from one to
the other, change the component that the node uses and the name of its password.

## Why it is set up this way

- **The password is the only check.** The image turns off Valkey's own protection against
  strangers. With an empty password, Valkey refuses to start.
- **A line of shell sets it.** Valkey reads no password from the environment. The shell
  hands it over as configuration, so it never shows in a list of processes. It then runs
  the image's own start again, which gives up root.
- **It counts as ready when it answers `PONG`.** The port opens earlier, while Valkey is
  still reading its data.

## Upgrading

- Pin a full version. The short tag of the next version exists before its release, and
  points at a release candidate.
- Edit the component here and run `task components:sync`. It writes the change into every
  app that runs a copy.
- Back up the volume first if what is in it matters.
