# Musher catalog content

The curated content [Musher](https://musher.dev) publishes: catalog listings,
hosted-agent templates and inference engine templates.

Dependencies: [![engineering-conventions](https://github.com/musher-dev/catalog-content/raw/badges/engineering-conventions.svg)](https://github.com/musher-dev/catalog-content/tree/badges)

| Folder | What it holds |
| --- | --- |
| `catalog/apps/` | What a person deploys from the storefront: an app with all that it needs |
| `catalog/components/` | Single building blocks, such as a database, that the storefront offers too |
| `hosting/harnesses/` | The harnesses Musher hosts agents on, one item each: its name, icon, version and Blueprint |
| [`hosting/images/`](hosting/images/README.md) | The public images those harnesses are to run in, built from each one's own |
| `model-engines/templates/` | The engines behind **Run a model**, with `model-engines/models.yaml` |
| `models/` | One `model.yaml` per AI model: what it is, what it can do, its terms and how to run it |
| `agents/` | The source of the scripts some components carry |

Each item is a **self-contained Musher project**, a directory whose `.musher/`
holds the three authoring surfaces a catalog entry spans: its **components**
(the building blocks), its **blueprint** (the composition graph), and its
**listing** (the storefront wrapper). All three use the Musher spec-document envelope, defined
normatively in
[`musher-dev/specifications`](https://github.com/musher-dev/specifications).

> **Third-party marks.** The icons under each item's `.musher/media/` are the
> official marks of the upstream projects they identify. They remain the property of their
> respective owners, are included for nominative identification only, and are
> **not** covered by this repository's `LICENSE`. See [`NOTICE`](./NOTICE) and
> [`ICONS.md`](./ICONS.md).

## Layout

```text
catalog/<apps or components>/
└── <slug>/                     # ONE self-contained item per directory
    └── .musher/
        ├── config.yaml         # marks the project and states its slug
        ├── listing.yaml        # catalog listing
        ├── blueprint.yaml      # node graph; absent for a COMPONENT item
        ├── components/
        │   └── <name>.yaml     # ≥1; every file referenced by blueprint.yaml,
        │                       # exactly 1 in a COMPONENT item
        └── media/              # optional assets
            ├── icon.png
            ├── og.png          # generated social preview card (task og:build)
            └── screenshots/*.png
```

A listing's `itemType` decides its folder: `BLUEPRINT` in `catalog/apps/`,
`COMPONENT` in `catalog/components/`. Agents that come configured will get
`catalog/agents/`, with the first one.

`hosting/harnesses/` and `model-engines/templates/` have the same layout. The directory name **is** the slug,
so slug uniqueness is structural, and `config.yaml` is the same five lines in
every item, with that slug.

A comment in a document may still name another item by its old path,
`items/<slug>/`, `musher-agents/<slug>/` or `musher-engines/<slug>/`. Changing a
comment needs a new revision, so each goes when its document next changes.

### Listings kept for agent templates

`hosting/harnesses/` holds the Blueprints behind Musher's hosted agents
([pelorus ADR 0215](https://github.com/musher-dev/pelorus/pull/913),
[#155](https://github.com/musher-dev/catalog-content/issues/155)). An item there has the
same layout and meets every contract below, and `npm test`, Vale and typos read
it as they read `catalog/`. On top of that,
`tests/musher-agents.test.ts` holds what is particular to it:

- its slug is `musher-agent-<harness>`, a prefix no item under
  `catalog/` takes, and no slug appears in two folders;
- its listing is a `BLUEPRINT` whose `agentParts` are exactly `HARNESS`, and
  its summary says it is a hosted agent's;
- its Blueprint declares `mcpServers` and `mcpCredential1`, the parameters an
  agent template names for the Musher MCP server, and binds each on a node;
- no listing names it as an alternative.

An agent template follows such a listing by slug, so releasing it moves what
new hosted agents run. The platform marks it *kept for agent templates*, by its
slug's prefix: it is published but offered nowhere a customer browses or deploys
a tool from.

### Listings kept for running a model

`model-engines/templates/` holds the engines behind **Run a model** on the
Console's Models page: vLLM, the default, SGLang and llama.cpp. They are kept as
the agents' listings are: same layout, same contracts, and never offered in the
catalog. `tests/musher-engines.test.ts` holds what is particular to them:

- the slug is `musher-engine-<engine>`, a prefix nothing outside the folder takes;
- the listing is a `BLUEPRINT` with no `agentParts`, and no listing names it as an
  alternative;
- the Blueprint has one node, `engine`, on one NVIDIA GPU, and declares `model`,
  `contextLength`, `hfToken` and a generated `apiKey`, each bound to the input of
  the same name;
- only `/v1` passes the platform's sign-in, or for SGLang the three paths under it
  the gateway calls, and the key is required and at least 16 characters.

`model-engines/models.yaml` lists the models offered by name, with what each
engine needs to serve them and which engines have served them on a Musher GPU.

### Model documents

`models/<slug>/model.yaml` describes one AI model, in the
[model format](https://specifications.musher.dev/reference/model/v2/spec/):
what it is, what it can do, its limits, its terms and, for an open model, its files
and the engines that have served them. It holds no price and no provider. Take each
fact from the maker's own pages, and list an engine only once it has served the
model on a Musher GPU. `tests/models.test.ts` checks each document, and that none
disagrees with `model-engines/models.yaml`.

platform-api hides a kept listing by its slug's prefix, `musher-engine-` as well
as `musher-agent-`, so the storefront never shows these.

### Scripts inlined into components

`agents/` holds the source of two scripts that components carry inside their
boot command: the [chat bridge](agents/chat-bridge/README.md), which lets a
member chat with a hosted agent, and the CDP relay, through which a harness
drives its computer's browser. `npm test` fails when a component's copy differs
from its source.

## Item contracts

These are hard requirements. A violation is rejected when the platform syncs
this repo — though not all of them are caught before that: the ones marked
**(sync only)** are `admission`-phase obligations that `npm test` cannot see,
because an offline validator is forbidden to report them.

- the directory name equals both `listing.yaml`'s and `blueprint.yaml`'s
  `metadata.slug`;
- the listing's `spec.itemType` is `BLUEPRINT` exactly when the item holds a
  `blueprint.yaml`, and `COMPONENT` otherwise, and a `COMPONENT` item holds
  exactly one component document;
- every YAML file of the item outside `media/` parses;
- every blueprint node's `componentRef` resolves to a `components/<name>.yaml`
  file **in the same item directory**, and every such file is referenced — no
  unreferenced components;
- media paths are item-relative, live under `media/`, contain no `..`, use a
  supported extension, and exist on disk; an icon is at most 1 MiB and a
  screenshot or overview image at most 5 MiB. An icon is also square and at
  least 256 px a side, and a screenshot at most 4096 px a side **(sync only)**;
- every `license` identifier is on the SPDX License List release the platform
  pins, or a `LicenseRef-…` **(sync only)**;
- every node whose component runs carries `compute.profile`, naming a Compute
  Profile the platform offers — and a node deploying an `EXTERNAL` component,
  which runs nothing, carries no `compute` at all;
- every volume a component declares is allocated a `sizeGiB` on the node, at or
  above the component's own `minSizeGiB`;
- no two inputs claim one `envVar`: a workload's environment is exactly its
  inputs' targets, and nothing else writes it. An input with no `target` is
  read by something else — a probe credential, a trust bundle, a build secret
  or an output;
- no authored literal supplies a sensitive contract, from anywhere: a
  `sensitive` input carries no `default`, no node binds a literal `value` to
  one, and no parameter bound to one carries a `default` either. Such a value is
  supplied at deployment, or generated;
- volume mount paths are canonical, and no two are the same or nested;
- a `JOB`'s `schedule.cron` is five numeric fields, each within its range;
- no value depends on itself through `{node, output}` bindings;
- an output forwarding a connection member names one its protocol defines, and
  one that is sensitive is declared `sensitive: true`;
- component shape follows `spec.type`: a `WORKER` may declare private endpoints
  but is never exposed, and a `JOB` declares none. A `PUBLIC` HTTP endpoint
  needs a readiness probe;
- an exposure is bare `PUBLIC` / `PRIVATE` or the object form
  `{ visibility, access, viewerIdentity, viewerClaims, accessExemptions }`.
  `access: RESTRICTED` needs an `HTTP`, `HTTPS` or `WS` endpoint, and a
  component reading a viewer identity property needs its node to select the
  mode that publishes it — `HEADER` for `viewerIdentityHeader` and
  `trustedProxyCIDRs` (plus the `EMAIL` / `NAME` claim for `viewerEmailHeader`
  / `viewerNameHeader`), `ASSERTION` for the four `viewerAssertion*`, and
  `OIDC` for the three `oidc*`. `OIDC`, and any `oidc*` read, needs the
  endpoint to declare `oidc.redirectPaths`, and a node grants only the
  `accessExemptions` (`PATHS`, `BEARER`) its component's endpoint offers in
  `exemptibleRequests` (`paths`, `bearerToken: true`);
- a parameter's `from` names a `variables`, `connections` or
  `deployment.creator.{identity,email,name}` fact, and a `hash` names a
  generated parameter — one that bcrypt can read whole, for `BCRYPT`. A hashed
  parameter with `ui` is disclosed to the deployer and needs no binding. A
  parameter with no `ui` and no origin or default never binds a required input:
  the deploy form would never ask for it;
- an `HTTPS` endpoint whose certificate nothing can verify says so with
  `tls: { verify: NONE }`, and a trust bundle, probe credential or build secret
  reads an input that is always supplied. A probe password or token is never a
  literal;
- a runnable component carries a `workload`, a workload carries a `source`, a
  `SERVICE` declares at least one endpoint, a `JOB` carries a `command`, an
  `EXTERNAL` component publishes at least one output, and every input and output
  is described. A blueprint node deploying a component checks these offline;
  for a `COMPONENT` item, which no node deploys, they are **(sync only)**.

Per the spec, a `BLUEPRINT` item deploys exactly one blueprint, and compute is a
per-node concern on the blueprint node rather than on the component. The
blueprint's `metadata.revision` is the item's revision; a listing carries none.
Component and blueprint documents each carry a required `metadata.description`:
plain text, at most 280 characters, describing the thing itself. The listing's
`summary` remains the storefront copy.

Listing copy (`displayName`, `summary`, `overview`, `gettingStarted`, tags and
captions) is held to the written standard in
[`docs/listing-copy.md`](docs/listing-copy.md): `npm test` checks the fields,
and `task lint:prose` (Vale) and `task lint:spelling` (typos) check the prose.

## Adding an item

Create `catalog/apps/<slug>/.musher/` with a component file per building block. The
[authoring guide](docs/authoring.md) says how to meet the contracts above, and
what to check before changing an item that is already released.

**`components/my-app.yaml`**

```yaml
specVersion: v2
kind: COMPONENT
metadata:
  revision: 1                   # the revision this document is released at
  description: What this component is, in a sentence.   # REQUIRED
spec:
  type: SERVICE                 # SERVICE | WORKER | JOB | EXTERNAL
  workload:                     # required unless EXTERNAL; forbidden on it
    source:
      image: ghcr.io/example/my-app:1.2.3   # a bare name means :latest, as in Docker
    endpoints:
      primary:
        targetPort: 8080        # the port the process listens on
        protocol: HTTP
    health:
      readiness:
        http: { endpoint: primary, path: /healthz }   # the endpoint is named
        initialDelaySeconds: 30
    volumes:
      data:
        mountPath: /var/lib/my-app
        minSizeGiB: 5           # the floor; the blueprint allocates the size
  contract:                     # what the component needs, never where it comes from
    inputs:
      adminPassword:
        description: Password for the bootstrap admin account.   # REQUIRED
        schema: { type: string }        # lowercase JSON Schema types
        sensitive: true                 # beside the schema, not inside it
        required: true
        target: { envVar: ADMIN_PASSWORD }
      dataDir:                          # a constant is an input with a default
        description: Directory my-app keeps its data files in.
        schema: { type: string }
        default: /var/lib/my-app
        target: { envVar: DATA_DIR }
    outputs: {}
```

The key that is present says where a value comes from. A workload `source` is
`{image}` or `{git: …}`; an output's `from` is `{value}`, `{input}`,
`{endpoint, property}` or `{template}`; a node binding is `{parameter}`,
`{node, output}` or `{value}`. A `type` appears only where the variant is a
*category* — `spec.type`, `schema.type` — and a field naming another key in the
same document is a bare noun: `input`, `endpoint`, `parameter`, `node`,
`output`. Only `componentRef`, which points at another document, takes a suffix.

**`blueprint.yaml`** — references the component file by item-local path, binds
compute, storage and exposure per node, wires every input explicitly, and
authors the deploy form:

```yaml
specVersion: v2
kind: BLUEPRINT
metadata:
  slug: my-app                  # equals the directory name
  revision: 1                   # the item's revision
  description: What this deployment is, in a sentence.   # REQUIRED
spec:
  nodes:
    web:                        # graph-local node name
      componentRef: ./components/my-app.yaml   # must begin ./ and end .yaml
      compute:
        profile: general.standard.small
      volumes:
        data: { sizeGiB: 5 }    # at or above the component's minSizeGiB
      exposure:
        primary: PUBLIC         # an endpoint left out is PRIVATE
      bindings:                 # one entry per input this node takes a value for
        adminPassword: { parameter: adminPassword }
  parameters:                   # everything the installation takes from outside
    adminPassword:
      generator: { byteLength: 32, encoding: HEX }   # HEX | BASE64 | BASE64URL
      ui: { label: Admin password }
```

**Nothing binds by name.** A parameter reaches an input because some node's
`bindings` says so, which is what makes adding an unrelated node safe. A
parameter carries `ui` plus at most one of `default`, `generator` and `from`,
and states no `schema`, no `required` and no `description`: the input it is
bound to declares all three, and the form field reads them from there. An
absent or empty `parameters` is a form with no fields, which is right only when
every required input is bound to something else or already carries a `default`.

A parameter `default` is a literal — it interpolates nothing, and being one it
can never supply a `sensitive` input; that field is filled at deployment or by
a `generator`. A value from
outside the documents arrives through `from`, which is exactly one whole
reference in one of two namespaces: `${{ variables.cloud.region }}` names one
organization variable, and `${{ connections.llm.default }}` names an atomic
connection. A node's own allocated address is not a parameter source; the
component publishes it as an output and the node binds it back:

```yaml
# components/my-app.yaml
    outputs:
      publicURL:
        description: Public URL this deployment answers at.
        schema: { type: string }
        from: { endpoint: primary, property: publicURL }

# blueprint.yaml
      bindings:
        siteURL: { node: web, output: publicURL }
```

A node reading its own endpoint output is a discovery dependency and not a value
cycle: the address is allocated before anything runs.

The `./` prefix is load-bearing, not decorative: a bare name is not
distinguishable from the UUID a catalog reference uses, so without it no
validator could tell which resolver the reference wanted.

**`listing.yaml`**

```yaml
specVersion: v2
kind: LISTING
metadata: { slug: my-app }     # slug only — a listing carries no revision
spec:
  itemType: BLUEPRINT           # BLUEPRINT iff the item holds blueprint.yaml
  displayName: My App
  summary: One-line storefront tagline (≤ 280 chars)
  overview: |                   # overview Markdown profile
    Markdown long-form overview.
  gettingStarted: |             # optional, ≤ 5 000 chars, same profile
    What to do once the deployment is running.
  category: DEVELOPER_TOOLS     # the closed set in listing v2 §4.2
  lifecycleStage: STABLE        # STABLE | BETA | EXPERIMENTAL | SUNSET
  tags: [example]
  homepageURL: https://example.com
  sourceRepositoryURL: https://github.com/example/my-app
  license: MIT                  # SPDX expression; LicenseRef-… when SPDX has none
  icon: media/icon.png          # optional; see ICONS.md
  ogImage: media/og.png         # generated by `task og:build`; see ICONS.md
  screenshots:                  # optional; {file, caption?} in display order
    - file: media/screenshots/01-home.png
      caption: The home screen
```

`spec.category` names what you deploy. An item is `AGENTS` when what you deploy
is an agent, or something that runs, routes or assembles agents: a gateway, an
orchestrator or a builder — listing v2's "agents, agent gateways and
orchestrators, and builders that assemble agents". A tool that agents use (a
crawler, a browser, a sandbox, a memory store, an MCP server) and a chat UI over
models are not agents, so they take the category of what they are:
`DEVELOPER_TOOLS`, `DATABASES` or `MODELS`.

`spec.agentParts` is separate from `category`: it names the parts of an agent
a person can choose the item as (listing v2 §4.3). A harness carries
`HARNESS`, a sandbox an agent acts on `COMPUTER`, an agent memory store
`MEMORY`, and an MCP server or tool service `TOOLS`. A builder that assembles
agents stays in `AGENTS` and carries none. The rules, and the FAQ and
alternative rules beside them, are in
[`docs/listing-copy.md`](docs/listing-copy.md#listing-22-fields).

A multi-service item adds more entries under `spec.nodes` — unique node
names, one `components/<name>.yaml` per reference — and binds a consumer's input
to a producer's output with `{node, output}`. The two ends agree on
`schema.type`, with one widening: an integer output satisfies a number input.
Input, output, parameter and connection names are `lowerCamelCase`, and an
acronym keeps its conventional case (`baseURL`, `publicURL`, `homepageURL`) —
the environment variable is what `target.envVar` carries, not the input's
name.

A node the platform does not run — a service addressed elsewhere, such as a
managed database — is a component declaring `spec.type: EXTERNAL`. It has no
`workload`, its inputs carry no `target`, its `outputs` are non-empty, and its
blueprint node carries no `compute`.

A language model is **one connection**, never three values — and the connection
enters through a node, not a field. A component declaring `spec.type: EXTERNAL`
takes the connection whole on a **connection input**, and publishes its three
members as outputs; the workload that calls the model declares three ordinary
string inputs, and the blueprint wires them together:

```yaml
# components/llm.yaml — the node that supplies the model
spec:
  type: EXTERNAL
  contract:
    inputs:
      llm:
        description: Language-model connection this node stands for.
        connection:
          protocol: OPENAI_CHAT_COMPLETIONS   # or ANTHROPIC_MESSAGES; POSTGRES, REDIS, S3,
                                              # TELEGRAM_BOT, SLACK_APP and DISCORD_BOT too
          capabilities: [STREAMING]
    outputs:
      baseURL:
        description: Base URL of the API.
        schema: { type: string }
        from: { input: llm, member: baseURL }
      apiKey:
        description: Credential for the API above.
        schema: { type: string }
        sensitive: true                       # the member is secret, so this is
        from: { input: llm, member: apiKey }
      model:
        description: Model the API answers with.
        schema: { type: string }
        from: { input: llm, member: model }

# blueprint.yaml
  parameters:
    llm:
      from: "${{ connections.llm.default }}"
      ui: { label: Language model }
  nodes:
    llm:
      componentRef: ./components/llm.yaml     # EXTERNAL, so no compute
      bindings:
        llm: { parameter: llm }
    web:
      componentRef: ./components/my-app.yaml
      compute: { profile: general.standard.small }
      bindings:
        llmBaseURL: { node: llm, output: baseURL }
        llmAPIKey:  { node: llm, output: apiKey }
        llmModel:   { node: llm, output: model }
```

A connection input declares only `description` and `connection`, is always
required, and is the one kind of input **only** an `EXTERNAL` component may
declare. A connection parameter binds to a connection input and to nothing else,
and a connection input takes no other kind of binding. So one connection
parameter fills one external node, and its endpoint, credential and model always
come from one selection — wiring `apiKey` from one node and `baseURL` from
another is possible, but it has to be written down.

A workload never asks for a protocol. It sees three strings, and the node that
supplies them declares what it requires, which is the same shape a node already
uses to read a managed database's host and port.

An item holding **no** `blueprint.yaml` is an `itemType: COMPONENT` item: a
single building block rather than a composition — `postgres` and `redis`, which
wrap a workload, and `llm-endpoint`, the `EXTERNAL` component a language model
enters through. Listing spec §3 binds the two together, so a `COMPONENT` item
cannot carry a blueprint and a
`BLUEPRINT` item cannot omit one. Such an item has no item revision; its
component documents carry their own. A blueprint that needs one of these
building blocks carries its own copy under `components/`, because an item-local
reference cannot leave its item directory.

## Development

You need git and [mise](https://mise.jdx.dev). At the repository root, in a
shell where
[mise is activated](https://mise.jdx.dev/getting-started.html#activate-mise):

```sh
mise trust
mise install   # every tool, at the version .config/mise/config.toml pins
task setup     # npm dependencies and git hooks
task check     # the checks CI runs
```

This repository has no dev container of its own. Musher's own developers work
in the organization's shared one, which reads the same pins, so nothing in it is
needed to contribute here.

VS Code reads [`.vscode/settings.json`](.vscode/settings.json), which points the
[YAML extension](https://marketplace.visualstudio.com/items?itemName=redhat.vscode-yaml)
at the schemas `npm test` uses. Open this repository as its own folder for it
to apply.

## Validation

```sh
npm install
npm test
```

Every item and model document is validated against one **exact release** of
[`musher-dev/specifications`](https://github.com/musher-dev/specifications),
`v2.20.0`, which holds core and every family together. Every document here
declares `specVersion: v2`, its family's major. The release archive is vendored
under [`vendor/specifications/`](vendor/specifications/README.md) and checked
against the digest its release records before it is read, so the corpus is judged
against exactly the contract it names, with no network and no credential.
Adopting a newer release is a deliberate change of that archive and its digest.

The suite covers the three phases a client can decide offline: the YAML
profile, the JSON Schema bundles, and the semantic rules that bind an item's
documents to each other and to its directory. It also runs the specification's
own conformance cases through those phases, so a rule here that disagrees with
the specification fails by case id. See [`tests/README.md`](tests/README.md). For
what each field means, read the generated
[field reference](https://specifications.musher.dev/reference/) rather than a
copy of it.

The Musher platform remains the **sole authority**. These tests are the same
contracts applied early, not a second one: they run the phases that need no
network, and they cannot see the `admission` phase at all — whether a Compute
Profile is actually offered, whether a catalog component exists, whether a
revision increases, whether a licence is on the SPDX list, the image
dimensions, and, for a `COMPONENT` item, the runtime minimums listed as
**(sync only)** above. An item that passes here can still be rejected at
sync.

One part of "whether a revision increases" is checked here. `revisions.json`
records each component and blueprint document's revision with the SHA-256 of
its text, as `main` published it. The platform keeps the text it imported
under each revision and refuses different text at that revision
(`ERR_REVISION_NOT_INCREASING`), even if only a comment changed.
`tests/revisions.test.ts` fails such a change. After you raise a revision, or
add or remove a document, run `npm run revisions:lock`. It refuses to record
changed text at a revision that is already recorded.

It refuses as well when a component changed and its blueprint kept its revision.
A listing deploys the components that its blueprint's revision was published
with, so such a change would be imported and never deployed.

### Shared components

An app that runs PostgreSQL holds the component file itself, because a repo-local
`componentRef` cannot leave its item directory. Its text is written once, in the
item under `catalog/components/`, and an app's component of the same name is a
copy of it, byte for byte.

- **To change one**, such as its image tag, edit it under `catalog/components/`
  and run `task components:sync`. That writes the copies and raises the revision
  of the component and of each app that runs it.
- **To use one in an app**, name it in the blueprint, as
  `componentRef: ./components/postgres.yaml`, and run the same command.
- **What is particular to an app**, such as why it needs this database, goes in a
  comment on the blueprint's node.
- **An app that needs a version of its own** is listed in `OWN_VERSIONS` in
  [`scripts/shared-components.ts`](scripts/shared-components.ts), with the reason.

Keep changes to one item per pull request, so a rejection that only the platform
can raise is easy to attribute. There are three standing exceptions. Adopting a
new specification release is one: a release that narrows what validates makes
every unmigrated item fail at once, so the pins and the documents move
together. A shared component is another: its source and every copy change in the
same pull request, at the same revision. The third is listing-only copy and
media edits, which may be batched across items, because a listing carries no
revision and is upserted on every import.

## Releases

Each [release](https://github.com/musher-dev/catalog-content/releases) carries
all of the content as one ZIP, `catalog-content-<version>.zip`. Use a release
rather than a commit: its bytes never change, and each file's digest is on
record.

| In the ZIP | What it is |
| --- | --- |
| `catalog/`, `hosting/harnesses/`, `model-engines/`, `models/` | Every item, `models.yaml` and every model document, at the paths they have here |
| `index.json` | Each item's slug, kind, path, document revisions, and a digest that changes when any of its files does, images included |
| `release.json` | The version, the commit and the SHA-256 of every other file |
| `LICENSE`, `NOTICE`, `ICONS.md` | The terms the content is under |

Download the latest and check it:

```sh
gh release download --repo musher-dev/catalog-content
sha256sum --check SHA256SUMS
gh attestation verify catalog-content-*.zip --repo musher-dev/catalog-content
```

One version covers the whole repository, while each item keeps its own
revisions. Before 1.0, a minor release may break something you rely on, and a
patch never does. A break is an item that is gone, that changed kind, or whose
document went back a revision. `task contracts:breaking` compares the content
with the last release and fails unless a commit, or the pull request's title, is
marked breaking, as `feat(listings)!: remove x` is.

To release, merge the open `chore(release)` pull request, which
[release-please](https://github.com/googleapis/release-please) keeps up to date.
Only `feat`, `fix` and breaking commits open one, so give any change to an item
one of those types. If a release fails partway, `release.yml` says how to finish
it. Releasing doesn't change what Musher offers: an operator still imports the
items.

## Contributing

This repository holds the **platform-curated** catalog — the items Musher
maintains directly. It is public so the corpus is a browsable worked example
for anyone authoring against
[`musher-dev/specifications`](https://github.com/musher-dev/specifications).

Community-authored catalog items are **not** submitted here. They are created
and managed directly on the Musher platform. Pull requests adding new
third-party listings to this repository will be closed with a pointer to that
flow.

Corrections to existing items — a stale image tag, a broken link, an upstream
rebrand, a clearer summary — are welcome as pull requests.

## License

The YAML and prose in this repository are covered by [`LICENSE`](./LICENSE).
The third-party marks under `catalog/*/*/.musher/media/` are **not** — see
[`NOTICE`](./NOTICE).
