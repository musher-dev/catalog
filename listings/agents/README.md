# Starter agents

Ready-made agents for one job each, which a team copies, renames and makes its
own. **These are drafts: nothing offers them to customers yet.**

| Agent | Its first job |
| --- | --- |
| [`content-writer`](content-writer/README.md) | Drafts a post about the change in a release that matters most |
| [`docs-checker`](docs-checker/README.md) | Reports broken links, contradicting steps and old versions on a docs site |
| [`growth-analyst`](growth-analyst/README.md) | Reports where new users stop, and suggests one experiment |
| [`platform-engineer`](platform-engineer/README.md) | Finds slow and flaky checks, and fixes one |
| [`product-engineer`](product-engineer/README.md) | Turns a bug report into a tested pull request |
| [`site-reliability-engineer`](site-reliability-engineer/README.md) | Turns an alert into an issue with its evidence |

## What one holds

```text
listings/agents/<slug>/
├── README.md        # what it needs, what to change first, how to tell it worked
└── .musher/
    ├── config.yaml  # marks the project and states its slug
    └── agent.yaml   # who the agent is, its charter, and the access it asks for
```

`agent.yaml` follows the
[agent specification](https://specifications.musher.dev/reference/). It asks for
access and grants none: what an agent can do is decided by the credentials a team
gives it.

## Rules of this folder

- **One named job.** The charter starts with it, and it has a result someone can
  check. The role around it says what else belongs to the agent.
- **The same five parts in every charter:** first job, what it owns, what it does
  not own, what it never does, and when it stops and asks.
- **Nothing of Musher's own.** No account, channel, repository or person.
- **No `listing.yaml` until it is offered.** The import finds an item by that file,
  so a draft cannot reach the marketplace by accident.
- **No harness or model yet.** Neither is chosen until the agent has done its job
  once on staging, which is also what it needs before it is offered.

[`tests/starter-agents.test.ts`](../../tests/starter-agents.test.ts) holds the
rules that a test can.
