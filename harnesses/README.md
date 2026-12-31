# Harnesses

A harness is the software that drives an agent's model, such as OpenClaw or Hermes
Agent. This folder holds the ones Musher hosts agents on, and what it takes to run
them.

| Folder | What it holds | After a change |
| --- | --- | --- |
| [`templates/`](templates/README.md) | The harnesses offered, one item each. **Live configuration** | `task sync` |
| [`images/`](images/README.md) | How the public images for those harnesses are built and checked | `task images:check` |
| [`chat-bridge/`](chat-bridge/README.md) | The script that lets a member chat with a hosted agent | `task bridge:inline` |
| [`cdp-relay/`](cdp-relay) | The script that lets a harness drive the browser of its computer | `task cdp-relay:inline` |

The two scripts are here so that they can be read and tested. What runs is the
copy each component carries in its boot command, and `npm test` fails when a copy
differs from its source. The copies still name `agents/`, the folder the scripts
were in when they were released.

An agent a team starts from is not a harness: that is a
[starter agent](../listings/agents/README.md).
