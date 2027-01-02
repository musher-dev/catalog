# The builder's image

A builder is an agent that changes code and runs the project's own stack to test it, so it works on a computer with
Docker. This folder adds to such a computer what makes an agent of it: the slim
[musher CLI](https://github.com/musher-dev/musher-cli) and a launcher that keeps the agent running. The harness is
Claude Code, unchanged, which the computer already has.

> [!IMPORTANT]
> **Nothing publishes this image, and no item names it.** It is for a trial. The computer it starts from is a private
> image, so this repository's checks test the launcher and not the image.

```bash
task images:builder COMPUTER=<the builder's computer>    # builds musher-agent-builder:local
task images:builder:test                                 # runs it as its machine does
```

**It runs privileged,** because Docker inside needs that, and a privileged container can take over its machine. So run
it only on a machine that runs nothing else and holds nothing but this agent's own credentials.

## What the computer has to bring

- a user `vscode` that is not root, with Claude Code, tmux and `pkill` on its path;
- an entrypoint that starts Docker and then becomes the image's command;
- `/workspaces`, where the agent works.

## Run one

```bash
docker run -d --name builder --privileged --restart unless-stopped \
  -v builder-work:/workspaces -v builder-docker:/var/lib/docker -v builder-containerd:/var/lib/containerd \
  -v "$PWD/agents:/etc/musher/agents:ro" -v "$PWD/desks:/etc/musher/desks:ro" \
  musher-agent-builder:local \
  /usr/local/lib/musher/launcher.sh /etc/musher/agents/<slug> --desk /etc/musher/desks/<desk>/desk.yaml
```

What follows the spec goes to [`musher agent run`](https://docs.musher.dev/) as it is. Without a command, the spec is
`/etc/musher/spec.yaml`.

Then a person opens the agent's terminal once, picks Claude Code's theme and signs in, with the Claude account whose
subscription the agent uses. `Ctrl-b d` leaves it running.

```bash
docker exec -it builder tmux -L musher attach
docker exec -it builder gh auth login
```

**What it signs in to is on the volume at `/workspaces`**, in `.agent/`: Claude Code, `gh`, git's settings and the
musher CLI. The image holds none of it. Whoever holds that volume holds the agent's sign-ins.

## The launcher

`musher agent run` starts a harness once and never again, on purpose. [`launcher.sh`](launcher.sh) does the rest:

- **A terminal.** Claude Code needs one, and a person has to be able to reach it. So the agent runs in tmux.
- **No prompts.** It starts with `--permission-mode bypassPermissions`. The machine and its credentials are the limit. Two
  questions would still wait for a person, whether to trust the folder and whether to accept that mode. The launcher
  answers both before each start, as the team's dev container does.
- **No connectors of the Claude account.** They belong to whoever owns the account, so they are off.
- **It starts again** when the agent ends, for whatever reason, and resumes the conversation. The wait doubles from 1 s
  to 60 s while starts fail. After three in a row it begins a new conversation once, so that one that cannot be resumed
  does not keep the agent down.
- **It gives up** when another start would not help: the CLI's exit codes 4, 10, 11, 14 and 64, which say that a
  setting, the desk, the spec, a name or the command line is wrong. The container then ends with that code.
- **It stops** on SIGTERM. The CLI is told once and gives Claude Code 7 s, which is less than the 10 s a container gets.

`docker logs` has a line for each start and end. When an agent did not get going, the end of its screen follows, unless
it was resuming a conversation, which does not belong in a log.

## What tests it

- `harnesses/images/scripts/tests/test_builder_launcher.py` runs the launcher in a real tmux with a stand-in for the
  CLI. `task images:check` runs it, in CI too.
- [`smoke.sh`](smoke.sh) runs the whole image, privileged, with a stand-in for Claude Code: it starts from a spec and is
  told its charter, comes back after a kill, stops cleanly, and finds its files and conversation in a new container.
