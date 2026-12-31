# VoiceStudio

VoiceStudio in one container: speech, transcription, voice cloning and dubbing, on models
it runs itself. It works on the CPU, because Musher has no GPU machine to offer it yet.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `web` | `ghcr.io/debpalash/voicestudio:0.5.7` | 3900 (public) | 30 GiB at `/app/omnivoice_data` | general.standard.medium | - |

<!-- /list -->

## How it fits together

- **One server does everything:** the web page, an API in OpenAI's format and an MCP
  server.
- **One key opens all of it.** A person passes Musher's sign-in and enters the key once.
  A program sends it as a bearer token, and VoiceStudio checks it.
- **Models come from the internet** when someone first uses or installs one, and stay on
  the volume with the voices, projects and results. The first is about 2.4 GB.

## Why it is set up this way

- **A bearer token skips Musher's sign-in.** That is safe here because VoiceStudio asks
  for the key everywhere except on the empty page itself and the health check.
- **The key is the only one there is,** and it also opens the admin settings. Anyone who
  holds it can do everything.
- **The largest machine on offer.** Its 8 GiB is the least that VoiceStudio asks for.
- **The image is the one for NVIDIA cards.** It runs on the CPU when it finds none, so a
  move to a GPU machine will not need another image.
- **The health check is patient.** A long recording keeps every core busy, and that must
  not look like a crash.
- **VoiceStudio is told its public host name.** Its MCP server and its browser check
  accept only names they know.

## Model access

Speech needs no language model. Some text steps can use one: translating a dub, and
tidying dictation.

Nothing is wired for them yet. VoiceStudio can take the address, key and model name of an
OpenAI-compatible API before its first start, so this item could use the organization's
model connection. Settings made that way win over the screens.

## Upgrading

- Back up the volume first. It holds the voices and projects. Models can be fetched again.
- Pin a release number. `latest` and `main` are rebuilt with every change upstream.
- After a new version, check again that everything beyond the page and the health check
  asks for the key.
