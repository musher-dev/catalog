# OpenBot

CopilotKit's OpenBot in upstream's all-in-one container: the app, the engine, one shared
Chromium computer and a database together, for a single team.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `web` | `ghcr.io/copilotkit/openbot:v1.2.18` | 3001 (public) | 10 GiB at `/var/lib/postgresql`, 10 GiB at `/workspace`, 5 GiB at `/profiles` | general.standard.small | - |

<!-- /list -->

## How it fits together

- **`llm` runs nothing.** It stands for the organization's model connection and hands
  its address, key and model name to `web`.
- **`web` starts four services in one container:** PostgreSQL, the computer that Bots
  browse and run commands on, the engine, and the server with the app. Only the server
  takes traffic from outside.
- **The model key stays in the server.** The engine asks the server for the model, so
  the process that runs Bots never holds the key.
- **People sign in once.** OpenBot is a sign-in client of Musher, and makes an account
  for each person on their first visit. Whoever deployed it is the administrator,
  checked at every sign-in.
- **CopilotKit Intelligence is outside this deployment.** It stores the conversations.
  OpenBot will not start without a project key that Intelligence accepts.

## Why it is set up this way

- **No path skips Musher's sign-in.** Every Bot shares one browser and one shell, so
  whoever gets in can reach everyone's files and sessions.
- **The container starts as root and changes user for each service.** The start command
  first gives the workspace and profile volumes to the user the computer runs as,
  because new volumes arrive owned by root and nothing in the image corrects that.
- **Bots cannot install system packages.** The image has a `sudo` rule for it, and
  Musher runs every container without a way to gain root.
- **Chat Completions for every model.** OpenBot would choose the Responses API for some
  model names, and the connection promises Chat Completions only.
- **The bug report form and the self-hosting bar are off.** The first sends what people
  write to CopilotKit, and the second links to its sales page.
- **A refused setting stops the container** and leaves its reason on the last line of
  the log. That is the first place to look when it does not start.

## Model access

Set before the first start. The address, the key and the default model all come from the
connection, and OpenBot reads them at each start. People can choose another model that
the same address lists.

The model needs streaming and tool calls. A Bot drives its browser, files and apps
through tools.

## Upgrading

- The image is not built from the public repository, so its behaviour was read from the
  image itself. On a new version, read its service scripts again, with upstream's
  deployment and configuration pages.
- Pin the digest that the release records, not a moving tag.
- Back up all three volumes. The database one holds accounts, the audit trail and
  encrypted credentials.
- Never change the encryption key. Stored credentials cannot be read without it.
