# Mealie Meal Planner

Mealie for recipes and meal plans, with Basil, an agent that works in it. Basil is Nous
Research's Hermes Agent with a persona and rules of its own.
[`hermes-agent`](../hermes-agent/.musher) is that agent without Mealie.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `llm` (a connection, runs nothing) | - | - | - | - | - |
| `mealie` | `ghcr.io/mealie-recipes/mealie:v3.31.0` | 9000 (public) | 5 GiB at `/app/data` | general.standard.small | - |
| `mealie-mcp` | `ghcr.io/musher-dev/mealie-mcp-server:86ebf37` | 8765 | - | general.economy.nano | - |
| `hermes` | `nousresearch/hermes-agent:v0.23.3` | 9119 (public) | 10 GiB at `/opt/data` | general.standard.small | - |

<!-- /list -->

## How it fits together

- **`mealie` and `hermes` each have an address,** and Musher signs people in to both.
  Mealie gets the person's email in a header and opens the account with that email.
  Hermes signs them in as an OpenID Connect client.
- **`mealie-mcp` turns the agent's tool calls into Mealie's API.** It is private, checks
  nobody, and acts as Mealie's admin.
- **`mealie-mcp` also sets up the admin.** On the first start it signs in as the account
  that Mealie ships, gives it a generated password and then the deployer's email. On
  every start it makes a new API token and deletes the older ones.
- **`hermes` writes its own settings at each start:** the model connection, the MCP
  server and the persona.
- **`llm` runs nothing.** It stands for the organization's model connection.

## Why it is set up this way

- **A header signs people in to Mealie,** and Mealie trusts it from anything on the
  private network. `mealie-mcp` relies on that. It also means that the agent's shell can
  act as any Mealie user.
- **Mealie does not make accounts by itself.** The admin adds each member with their
  Musher email.
- **Musher builds the MCP server's image,** from upstream's code without changes,
  because upstream publishes none. It is pinned by digest.
- **Every model of the connection is offered,** so a household can change model in the
  dashboard. When the endpoint lists none, the last list is used, and then the
  connection's own model.
- **The persona and the rules are only written if nobody has edited them.** The start-up
  program keeps a checksum of what it wrote.

## Model access

Basil takes the address, the key and the model from the connection on the deploy form,
before the first start. It needs streaming and tool calls. The key stays in the
environment, and Hermes's settings file only names the variable.

Mealie has AI features of its own, such as reading a recipe from a photo. They are not
connected. This version keeps their provider in the group's settings, where a person
adds it, and reads none from the environment.

## Upgrading

- Back up both volumes. One has the recipes, and the other has Basil's memory and saved
  keys.
- Before a new Hermes version, read the upstream files that the comments in
  `meal-planner.yaml` name. The start-up program uses Hermes's own functions, and it
  breaks when they change.
- Before a new Mealie version, check the sign-in header and the default admin account.
  `mealie-mcp` needs both for its first start.
- `mealie-mcp` follows no releases. A new version means building the image again from a
  later commit.
