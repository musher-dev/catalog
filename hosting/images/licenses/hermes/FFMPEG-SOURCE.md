# The source of the ffmpeg in this image

<!-- Written by `task images:pins:move` from the lock file of Hermes Agent v1.1.2. -->

The image holds the ffmpeg build below, as Nous Research's image does. It is a GPL build (it has x264,
x265 and others) and is under the GNU General Public License, version 3 or later. The licence's text is
beside the program, in `/opt/hermes/tools/ffmpeg-9.0.1-linux-*/LICENSE.txt`. Musher did not
change it.

| What | Where |
| --- | --- |
| Build | `n9.0.1-11-ge47273f4d9` |
| Binary, amd64 | <https://github.com/BtbN/FFmpeg-Builds/releases/download/autobuild-2026-08-31-13-27/ffmpeg-n9.0.1-11-ge47273f4d9-linux64-gpl-9.0.tar.xz> |
| Its sha256 | `182c1b509720e939bb47bfb47dc29cc0c298640401128e3dce8627d10707eb5a` |
| Binary, arm64 | <https://github.com/BtbN/FFmpeg-Builds/releases/download/autobuild-2026-08-31-13-27/ffmpeg-n9.0.1-11-ge47273f4d9-linuxarm64-gpl-9.0.tar.xz> |
| Its sha256 | `e2dd447c8a47849c5812d87e54a47b20ae0f3603d38989440f4a5fe1af8755b1` |
| ffmpeg's source | <https://github.com/FFmpeg/FFmpeg/tree/e47273f4d9227152dcbf543cebaf9e2430ddbcc4> |
| Build scripts | <https://github.com/BtbN/FFmpeg-Builds/tree/8267213e26c1031621e6e1210fe3aa4867214f6a> |

The build scripts name the source, at one revision, of every library that is built in (`scripts.d/`), and
hold the patches and the options of the build.
