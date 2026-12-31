# Scripts for agents

The source of two scripts that components carry inside their boot command. They
are here so that they can be read and tested; what runs is the copy in the
component.

| Folder | What it does | After a change |
| --- | --- | --- |
| [`chat-bridge/`](chat-bridge/README.md) | Lets a member chat with a hosted agent | `task bridge:inline` |
| [`cdp-relay/`](cdp-relay) | Lets a harness drive the browser of its computer | `task cdp-relay:inline` |

`npm test` fails when a component's copy differs from its source.
