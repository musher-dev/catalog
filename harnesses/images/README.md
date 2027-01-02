# Images hosted agents run in

The images of the agents that Musher hosts. Each is the harness's own image, by digest, with two things added: the
slim [musher CLI](https://github.com/musher-dev/musher-cli), which has the chat bridge, and a small launcher that
starts it and writes the agent's spec to a file. Nothing in OpenClaw's part is changed. Hermes's is changed in one
place: Debian's Chromium takes the place of Google Chrome ("Hermes without Chrome"). Why it is done this way:
Pelorus decisions
[0256](https://github.com/musher-dev/pelorus/blob/main/docs/decisions/0256-the-chat-bridge-is-a-command-of-the-musher-cli-in-images-musher-builds.md)
and
[0262](https://github.com/musher-dev/pelorus/blob/main/docs/decisions/0262-the-images-agents-run-in-are-public-and-built-beside-their-catalog-templates.md).

| Image | Harness | Upstream |
| --- | --- | --- |
| `ghcr.io/musher-dev/musher-agent-hermes` | Hermes Agent | `docker.io/nousresearch/hermes-agent` |
| `ghcr.io/musher-dev/musher-agent-openclaw` | OpenClaw | `ghcr.io/openclaw/openclaw` |

> [!WARNING]
> **Hermes is not published yet.** Two packages of its iMessage connector name no licence, and have to be left out
> first (see "Licences"). Pull requests build and test it, and `PUBLISHED` in `publish-agent-images.yml` leaves it out.

The OpenClaw item in [`harnesses/templates/`](../templates) runs its image. New hosted agents do so once an operator has
imported that item. The Hermes item still names the upstream's, until
[#225](https://github.com/musher-dev/catalog-content/issues/225).

**Justin Merrell answers for these images' security updates.** The weekly report and a red publishing run are his.

```bash
task images:build HARNESS=hermes    # or openclaw; into the local Docker store
task images:test HARNESS=hermes     # the scenario and the search for the key (5 GB of memory, 5 minutes)
task images:scan HARNESS=hermes     # trivy
task images:tag HARNESS=hermes      # the name and tag that the pins give
```

## Layout

```text
harnesses/images/
  versions.env          every pin
  docker/Dockerfile     one target for each harness
  docker/install-chromium.sh   its one RUN: Debian's Chromium for Hermes
  build.sh              leaves Chrome out of Hermes, and builds
  stage-cli.sh          downloads the CLI and verifies it against its pin
  builder/              the image of a builder, which works on a computer with Docker. A trial, not published
  launcher/             launch.sh, the entrypoint; chat-bridge.sh, the restart loop
  licenses/             what each image has to carry for others (see "Licences")
  trivyignore.yaml      findings in our own part that may wait, each with a reason and an end
  smoke/                smoke.py, key_probe.py and the stubs
  scripts/              pins.py, policy.py, template.py, scan_report.py, without_chrome.py and their tests
  Taskfile.yml          the images:* tasks
.github/workflows/publish-agent-images.yml, monitor-agent-images.yml
```

`task images:check` lints and tests the scripts, and checks that every pin is exact. It needs no Docker.

## Adding a harness

1. Give it an item in [`harnesses/templates/`](../templates), with its name, icon and Blueprint.
2. Pin its upstream image in `versions.env`, by tag and digest, and add its target to the Dockerfile.
3. Add it to `HARNESSES` in `scripts/pins.py`, to `REQUIRED` in `scripts/policy.py` and to `COMPONENTS` in
   `scripts/template.py`, and teach `smoke/smoke.py` how it starts.
4. Write its `licenses/<harness>/NOTICE.md`. Add it to `PUBLISHED` only once everything in it may be passed on.

The chat bridge has to support it first: that is a change to the musher CLI.

## Tags

`<upstream tag>-musher.<revision>`, for example `v1.1.0-musher.1` and `2026.12.19-musher.1`.

platform-api shows a harness's version as the text after the image's last `:`, without the digest. It takes any
text of up to 128 characters and compares nothing, so people see our whole tag as the version. The revision
counts our own images of one upstream version: a new CLI, a changed launcher, an upstream tag that was rebuilt.

A published tag is never replaced. A change to what an image holds needs the next revision, and the workflow
refuses a pull request without one. A template pins `<tag>@sha256:<digest>`; the workflow's summary prints it.

The images are for linux/amd64, which every host is. The build and the pins take arm64 too, so the test runs on
an arm64 laptop. To publish arm64 is little work, but nothing would run it.

## Hermes without Chrome

Upstream's image has Google's "Chrome for Testing", with Widevine in it, in `/opt/hermes/tools/chromium-*`, for
Hermes's browser tool. To delete it in our image would leave it in the upstream's layer, so:

1. `without_chrome.py strip` downloads the pinned image and writes the one layer that holds the browser again,
   without it. It copies the other entries' own bytes, so their owners, modes, times and links cannot change.
   Every other layer, and every setting of the image, is the upstream's.
2. `without_chrome.py check` reads every file of every layer, before the build and again in the built image. It
   fails on the names of Chrome and Widevine, on their texts inside programs, and on any file, under any name, whose
   sha256 is that of one that was left out. ICU's data, `icudtl.dat`, is the one exception: every Chromium has it.
3. `install-chromium.sh` installs Debian's Chromium, which has no Widevine, and writes its path to
   `/etc/hermes/chromium-executable-path`, where Hermes looks when its own package manager has no browser.

`task images:test` then has Hermes's browser tool open a page.

**When upstream changes it.** The build stops, and a person looks, when there is no browser at the known place, when
one shows up in another place, or when the browser tool no longer opens a page. A setting that upstream changes comes
through by itself, because none is repeated here.

**What is lost against the upstream's image:** films and music protected by Widevine do not play. Debian's Chromium
is a few weeks behind Chrome's version. A skill that starts Playwright's own browser by name, instead of Hermes's browser
tool, does not find one; Playwright can be given `/usr/bin/chromium`. `hermes pm install chromium` would download
Google's build, onto the user's own volume.

The first build downloads 1.4 GB, which `dist/images/blobs/` keeps. Hermes is built on a machine of its own
architecture, or with emulation, because of the installation.

## The launcher

`launch.sh` is the entrypoint. It takes the relay's address from `MUSHER_CHAT_RELAY_URL` and the key from
`MUSHER_CHAT_KEY` or `HERMES_CUSTOM_MUSHER_CHAT_API_KEY`, the name that the Hermes template uses, and removes all
three from the environment.

- **Without both, there is no chat.** The launcher becomes the upstream's entrypoint and is gone.
- **A template that still has the inlined bridge** starts no second one, because that script sees neither variable.
- **OpenClaw:** the launcher stays PID 1. It starts the bridge's loop and the upstream's entrypoint, passes signals
  on, reaps what is left over and ends with the harness's exit code.
- **Hermes:** s6 has to be PID 1. The launcher starts the loop as the user `hermes` and then becomes the upstream's
  entrypoint. s6 reaps the loop and stops it with everything else. The image's `HERMES_UID` and `PUID` settings,
  which change that user's id, are not supported together with chat.

The bridge and the harness run as one user with one `HOME`, where the CLI keeps its state: `/home/node` for OpenClaw,
`/opt/data` for Hermes. A command of the CLI in the container can so leave a file that the bridge finds.

`chat-bridge.sh` starts the bridge again 5 s after it breaks, and stops for good on exit code 0 (told to stop, or
chat is off), 4 (a setting is wrong) or 64 (the command line is wrong).

## The agent's spec

Musher hands a hosted agent its spec in `MUSHER_AGENT_SPEC`
([platform-api#3573](https://github.com/musher-dev/platform-api/issues/3573)). Before anything else starts, the
launcher writes it to `/etc/musher/spec.yaml`, removes the variable and prints none of it. The item's command
starts the harness from that file, with `musher agent run /etc/musher/spec.yaml --allow-no-spec`. OpenClaw's item does.
Hermes's does not yet ([#225](https://github.com/musher-dev/catalog-content/issues/225)): the command cannot start it.

- **It is not named `agent.yaml`.** `musher agent run` takes a file of that name for part of an item: the agent's
  slug must then be the folder's name, and its picture must lie beside it. Any other name is checked by itself.
- **Without a spec there is no file**, and the harness starts as it does today.
- **When the file cannot be written whole, nothing starts.** The launcher ends with 4. An empty file would mean "no
  spec", and the agent would run without its charter. So the launcher writes under another name, reads it back and
  then renames it. It refuses more than 65,536 bytes, as platform-api does.
- **Every start writes it again.** What the agent did to its file lasts until the next start at most.

| Image | The file | The agent |
| --- | --- | --- |
| Hermes | `root:hermes`, mode `0440` | reads it and cannot change it |
| OpenClaw | `node:node`, mode `0400` | reads it, and can change it until the next start: everything there runs as `node` |

**Who else can read the text.** It is no secret from the agent, but it is not for everybody:

- `/proc/1/environ` does not show it. Hermes's PID 1 starts without the variable, and so does OpenClaw's without
  chat. With chat, OpenClaw's PID 1 is the launcher, whose environment only root can read.
- The container's settings keep it for as long as the container exists. Root on the host reads them there, and so
  does whatever the platform starts in the container later, a terminal included: that gets the variable again.
- `HERMES_GID` and `PGID`, which change the group `hermes` after the file is written, are not supported with a spec.

## The relay's key

The agent runs commands as the same user as the harness and the bridge. Whoever holds the key can speak for the
agent to the relay, so the agent must not read it.

**How it is kept.** Linux lets a process read the environment and memory of another process of its user, unless
that process runs a program whose file the user may not read. So `/usr/local/bin/musher` and `sealed-sh`, a copy
of the image's own `dash`, are root's with mode `0711`: anybody may run them, and only root may read them. Only
these two ever hold the key. It is no file, it is on no command line, and it is gone from the environment before
the harness starts. When the kernel does not seal the process, for example because the container runs as root,
the launcher says so and chat stays off.

**Why the bridge has no user of its own.** OpenClaw's image starts as `node`, and the platform forbids a process
to gain rights, so nothing in it can change to another user. The bridge also has to read files that only the
harness's user can read (Hermes's `.env`, OpenClaw's state). Another user would need a root start or a second
copy of those secrets.

**How it is proven.** `task images:test` runs each image with the platform's capabilities and
`no-new-privileges`. `key_probe.py` then runs as the harness's user. It looks for the key in every process's
environment, command line, memory and open files, tries `ptrace` and `process_vm_readv`, reads every file that
changed since the start, and kills the bridge several times to look while it starts again. It must first find
the same key in decoys of its own; a probe that misses one fails the test.

**What it does not cover:** what the platform itself starts in the container, root in the container or on the host,
a host with `fs.suid_dumpable=1` (chat stays off there), and a bug in the kernel. The test uses Docker; Podman on a
real host has not been tried. The images have no health check, because one would run with the container's environment.

## The test

`smoke/smoke.py` runs one harness at a time, because each container may take 4 GB. It runs the command of the
harness's own item, read from `harnesses/templates/`, against a stub model, so nothing is spent, and a stub relay with
TLS. It creates a thread and sends a turn, a turn with a tool, for Hermes one that opens a page in the browser, and one
that needs approval. Then it reads the history, looks for the key, kills the bridge, restarts the container, tells the
bridge to stop, and checks every message against the bridge's contract. It also checks that the harness starts alone
without chat, that exit codes come through and that the log never holds the key.

OpenClaw gets a spec in this run, and the test checks that the model is told its charter.
A second, new agent gets none: it has to start, chat and stop with exit code 0, with no charter file.

Before that it hands over a spec of exactly 65,536 bytes, with and without chat, and compares the file byte for byte. It
looks for the variable in every environment that the agent can read, and tries a spec that is too large, a disk that is
full and a second start after the agent has locked and replaced the file.

One thing it notes and does not fail on: a message that reaches OpenClaw 2026.12.19 just after a start is answered,
but now and then the bridge's `turn.completed` has no text. The answer is in the history. That is the CLI's to mend,
or OpenClaw's.

The stubs come from the chat bridge's own smoke test (`harnesses/chat-bridge/smoke/`), with a page for the browser and a
turn that hangs. The contract is `harnesses/chat-bridge/contract/`.

## The scan

The workflow scans each image with trivy before it gives it a tag, and handles the two parts differently:

- **What Musher adds**, the CLI: a high or critical finding that has a fix stops the image. Release a fixed CLI, or
  write the finding into `trivyignore.yaml` with a reason and an end date.
- **What the upstream made**: nothing stops the image. A new upstream version is the only fix, and a gate would hold
  back exactly that version. The findings are counted in the run's summary, kept whole as its artifact, and
  repeated every Monday for the published images in the issue "Agent images: weekly report".

## Moving the pins

`task images:pins:move` takes the newest stable release of each upstream and of the CLI, resolves the digests, counts
the revisions and writes the licence files that follow a version. It never goes back, and leaves a new major version of
Hermes or of the CLI to a person. When a source does not answer, that pin alone stays.

Debian's Chromium moves in the same way, with the snapshot of Debian's archive that it is taken from. Its updates
are security fixes, about one a week, and each makes a new revision of Hermes's image.

`maintain-agent-images.yml` runs it every day and opens one pull request, which merges itself once the required checks
pass. To hold it, make it a draft.

Merging the move builds, tests, scans and publishes. An image that fails is not published, and the last good one
stays. So a merged pin is not yet a published image: look at the run.

To move one by hand, edit `versions.env`. The CLI's digests are in its release's `checksums.txt`, and an upstream
digest is `docker buildx imagetools inspect <image>:<tag>`, the index's and not one architecture's.

**The item's pin.** A harness's item names an image too. The weekly report says when it runs another upstream version
than the one pinned here, or names our image without a digest.

## Licences

Whoever publishes an image passes on everything in it. `licenses/<harness>/` is copied to
`/usr/share/licenses/musher-agent/` in the image, and its `NOTICE.md` lists the parts.

| Part | What it asks for | State |
| --- | --- | --- |
| Hermes Agent, OpenClaw, the musher CLI (MIT) | the licence's text | in the images; OpenClaw's own image leaves its out, so ours adds it |
| ffmpeg in Hermes Agent (GPL 3 or later: it is built with x264 and x265) | the licence's text and the exact source | the text is upstream's; `FFMPEG-SOURCE.md` names the source and the build scripts, and the test fails when it is not that of the ffmpeg inside |
| Debian packages, some GPL and LGPL | the same | the texts are in `/usr/share/doc`; the source is Debian's snapshot archive |
| s6-overlay and s6 (ISC) | the licence's text | in the image, `S6-LICENSES.txt` |
| Google Chrome and Widevine in Hermes Agent | **Google's permission.** Widevine's licence forbids passing it on without an agreement | in no layer of ours; the build proves it |
| Picovoice's Porcupine in Hermes Agent | Its package says Apache 2.0, for a compiled engine | in the image |
| `@photon-ai/slack` and `@photon-ai/whatsapp-business` in Hermes Agent | They name no licence | **open**: leave them out |

**Before the Hermes image is published:** leave out the iMessage connector's `node_modules`, by rewriting the layer as
`without_chrome.py` does, and keep a copy of our own of the ffmpeg build's source. Nobody with legal training has
reviewed any of this.

**Hermes's notice about Google.** Its licence file asks redistributions to use a Google Cloud OAuth client of their
own and not Nous Research's. We found no client of theirs in the 1.1.0 image: the Google sign-in is a plugin that is
fetched when somebody installs it. It matters as soon as Musher offers Hermes with Google sign-in; then Musher needs
its own client.

## The first publication

GHCR makes a new package private, and an owner of the organization makes it public in the browser. That cannot be
undone. A package first published from another repository also has to let this one's workflow write to it, in the
package's settings.
