# Notices for this image

This image is Nous Research's image of Hermes Agent, `docker.io/nousresearch/hermes-agent`, at the version
and digest in the image's labels, with two changes. Google Chrome and Google's Widevine module, which that image
has in `/opt/hermes/tools/chromium-*`, are left out, and Debian's Chromium takes their place. Musher's chat bridge
is added. Nothing else in Nous Research's part is changed.
Musher makes this image. Nous Research does not make, support or endorse it, and "Hermes Agent" names the
software that is inside.

## What Musher added

| Part | Licence |
| --- | --- |
| `/usr/local/bin/musher`, the musher CLI | MIT: `musher-cli/LICENSE` beside this file |
| `/usr/local/lib/musher/*.sh`, the launcher | Copyright Musher Dev |
| `/usr/local/lib/musher/sealed-sh`, a copy of this image's own `/usr/bin/dash` | Debian's dash: `/usr/share/doc/dash/copyright` |
| Chromium and the libraries it needs, from Debian | `/usr/share/doc/<package>/copyright`; Chromium's is BSD with many parts of others |

## What the image holds of others

| Part | Licence and where its text is |
| --- | --- |
| Hermes Agent | MIT: `/opt/hermes/LICENSE`, with its notice about third-party credentials and forks |
| ffmpeg, a build with GPL parts | GNU GPL version 3 or later. The source: `FFMPEG-SOURCE.md` beside this file |
| Debian packages, some under the GPL and LGPL | `/usr/share/doc/<package>/copyright`. The source of each version: <https://snapshot.debian.org> |
| s6-overlay and s6 | ISC: `S6-LICENSES.txt` beside this file |
| Node.js, Python, uv, ripgrep and the packages installed with them | The licence files beside each |

Hermes Agent's notice asks forks and redistributions to use a Google Cloud OAuth client of their own, not Nous
Research's. This image adds no client and turns on no sign-in with Google.
