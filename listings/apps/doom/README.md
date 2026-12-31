# Doom

The Doom shareware episode, played from a browser tab. It is also a small example of a
streamed Linux desktop.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `doom` | `kasmweb/doom:1.19.0` | 6901 (public) | - | general.standard.small | - |

<!-- /list -->

## How it fits together

- **The game runs on a Linux desktop in the container,** and KasmVNC sends the picture
  to the browser. The browser sends back the keyboard and the mouse.
- **Musher signs people in.** KasmVNC's own login is off, so a person signs in once.
- **The container speaks HTTPS,** and Musher connects to it without checking the
  certificate.
- **Nothing is kept.** There is no volume, so a restart loses the saved games.

## Why it is set up this way

- **Every streaming flag is listed.** Our setting replaces the image's own list and does
  not add to it, so a flag that is left out is gone.
- **Flags are written `-Name value`, never `-Name=value`.** KasmVNC looks for the plain
  name. When it does not find it, it adds its own default at the end, and the last value
  wins. The image's own flags use the second form, and never took effect.
- **The server decides the quality.** Otherwise the web page sends its own preset when
  it connects, with a limit of 24 frames a second. The cost is that the quality controls
  in the page do nothing.
- **60 frames a second.** Doom draws 35, and at 24 a third of them were dropped.
- **Motion goes out at a lower resolution,** which is still well above Doom's own. That
  keeps the delay low.
- **A VNC password is generated,** although nobody types it. The image still sets one,
  and its default is public. It is not shown on the deploy form, and
  [`tests/doom.test.ts`](../../../tests/doom.test.ts) checks that.

## Upgrading

- Check the flags against the new image before anything else. Run its `vncserver` with
  `-dry-run`, and read the command that it builds. That is how these were checked.
- There is nothing to back up.
