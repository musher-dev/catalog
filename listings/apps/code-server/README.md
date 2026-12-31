# code-server

VS Code in the browser, with a terminal and a home folder that is kept.
[`coder`](../coder/README.md) is for a team that wants many workspaces from templates.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `web` | `codercom/code-server:4.145.2` | 8080 (public) | 8 GiB at `/home/coder` | general.standard.nano | - |

<!-- /list -->

## How it fits together

- **Musher signs people in,** and only then passes them to the editor. code-server's own
  password page is off.
- **The editor, its extensions and the terminal run in this one part.** The browser only
  shows them.
- **The home folder is the volume.** Projects, extensions, settings and anything
  installed there survive a restart. The rest of the container does not.

## Why it is set up this way

- **The password is turned off with a start argument.** code-server writes `password`
  into its own file on the volume at the first start, and an argument wins over that
  file.
- **No other way in.** code-server is only for browsers, so nothing skips the sign-in.
- **No root.** Musher runs every container without a way to gain privileges, so `sudo`
  and `apt install` fail. No setting here gives them back.
- **An error from `fixuid` at each start is harmless.** It wants root to change the user
  ID, and the ID is already right. Do not replace the image's entrypoint to hide it:
  that would also skip its start-up scripts.
- **The volume has to be writable by user 1000.** The image cannot fix the owner itself,
  and code-server cannot save settings without it.

## Upgrading

- Back up the home volume. It is the only state.
- Test that the editor connects after a new version. code-server compares the address a
  WebSocket comes from with the one the proxy reports. Version 4.144 changed that check
  to include the port.
