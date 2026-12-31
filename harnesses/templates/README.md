# Harness templates

The harnesses Musher hosts agents on, one item each: its name, icon, version and
Blueprint. **These are live configuration.** Importing one changes what new
hosted agents run, so change one only on purpose.

| Item | Harness |
| --- | --- |
| [`musher-agent-hermes`](musher-agent-hermes/.musher) | Hermes Agent |
| [`musher-agent-openclaw`](musher-agent-openclaw/.musher) | OpenClaw |

The images they are to run in are built in [`images/`](../images/README.md).

## Rules of this folder

`harnesses/templates/` holds the Blueprints behind Musher's hosted agents
([pelorus ADR 0215](https://github.com/musher-dev/pelorus/pull/913),
[#155](https://github.com/musher-dev/catalog-content/issues/155)). An item there has the
same layout and meets [every contract](../../docs/item-contracts.md), and `npm test`, Vale and typos read
it as they read `listings/`. On top of that,
[`tests/harness-templates.test.ts`](../../tests/harness-templates.test.ts) holds what is particular to it:

- its slug is `musher-agent-<harness>`, a prefix no item under
  `listings/` takes, and no slug appears in two folders;
- its listing is a `BLUEPRINT` whose `agentParts` are exactly `HARNESS`, and
  its summary says it is a hosted agent's;
- its Blueprint declares `mcpServers` and `mcpCredential1`, the parameters an
  agent template names for the Musher MCP server, and binds each on a node;
- no listing names it as an alternative.

An agent template follows such a listing by slug, so releasing it moves what
new hosted agents run. The platform marks it *kept for agent templates*, by its
slug's prefix: it is published but offered nowhere a customer browses or deploys
a tool from.
