# OpenHands Agent Canvas

OpenHands' web control center for coding agents, already connected to the organization's
model.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `web` | `ghcr.io/openhands/agent-canvas:1.60.0` | 8000 (public) | 5 GiB at `/home/openhands/.openhands`, 20 GiB at `/projects` | general.standard.small | - |
| `seed-llm` (a job, runs at each rollout) | `curlimages/curl:8.24.0` | - | - | general.economy.nano | `web` |

<!-- /list -->

## How it fits together

- **`llm` runs nothing.** It stands for the organization's model connection.
- **`web` runs everything a person uses:** the interface, the agent server, the
  automation backend and a VS Code editor, all behind one port. Each conversation is a
  process in this container.
- **`seed-llm` connects the two.** It waits until `web` is ready, writes the connection
  into it as the profile `default` through the agent server's API, makes that profile
  the active one, and exits.
- **One volume holds settings, keys and history, and the other holds the code.**
  Anything an agent writes elsewhere is gone after a restart.

## Why it is set up this way

- **A job writes the model because nothing else can.** Agent Canvas reads no model from
  its environment, and its start script ignores arguments. The example in upstream's
  Helm guide that sets one has no effect.
- **The job runs on every install, update and redeploy.** A restart alone changes
  nothing. A failed run is not tried again until the next one, so the model stays
  missing until then.
- **Musher's sign-in is the only gate.** The interface carries the session key in its
  page, so whoever can load the page holds it. Upstream turns that off on a public
  address. It is on here because only signed-in people reach the page.
- **There are no user accounts,** and upstream has no way to accept an identity from a
  proxy, so everyone who gets in has the same control.
- **The agent has no root.** `sudo` fails, because Musher runs every container without a
  way to gain root.
- **Telemetry takes five switches,** one for each path it could leave by.
- **A second health check restarts the container** if the agent server dies. The start
  script would keep running without it.

## Model access

Set at the first rollout, by the job and not from the environment. It sends the address,
the key and the model name. Requests use Chat Completions, so a model that needs the
Responses API for tool calls does not work. Claude Code, Codex and other agents do not
use this connection, and a person adds their credentials.

The model needs streaming and tool calls. The agent acts only through tools, such as its
terminal and file editor.

## Upgrading

- Read upstream's start script, its static server and the API the job calls again. All
  three are internal to Agent Canvas and can change in any release.
- Back up both volumes, and keep a copy of the **settings encryption key**. Stored
  credentials cannot be read without it.
