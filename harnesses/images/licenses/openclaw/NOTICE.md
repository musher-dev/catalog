# Notices for this image

This image is OpenClaw's own image, `ghcr.io/openclaw/openclaw`, at the version and digest in the image's
labels, with Musher's chat bridge added. Nothing in OpenClaw's part is changed. Musher makes this image. The
OpenClaw project does not make, support or endorse it, and "OpenClaw" names the software that is inside.

## What Musher added

| Part | Licence |
| --- | --- |
| `/usr/local/bin/musher`, the musher CLI | MIT: `musher-cli/LICENSE` beside this file |
| `/usr/local/lib/musher/*.sh`, the launcher | Copyright Musher Dev |
| `/usr/local/lib/musher/sealed-sh`, a copy of this image's own `/usr/bin/dash` | Debian's dash: `/usr/share/doc/dash/copyright` |

## What the image holds of others

| Part | Licence and where its text is |
| --- | --- |
| OpenClaw | MIT: `LICENSE` beside this file. Its own image leaves the text out |
| What OpenClaw took from others | `THIRD_PARTY_NOTICES.md` beside this file |
| Debian packages, some under the GPL and LGPL | `/usr/share/doc/<package>/copyright`. The source of each version: <https://snapshot.debian.org> |
| Node.js and the npm packages | The licence files beside each |
