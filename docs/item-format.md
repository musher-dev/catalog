# What an item holds

The files of an item, with one worked example of each. The rules they have to
meet are in [item-contracts.md](item-contracts.md), and every field is in the
[field reference](https://specifications.musher.dev/reference/).

To start an item, run `task listing:new` ([README](../README.md#add-an-app)). It
writes these files.

## Layout

```text
listings/<apps or components>/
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
            ├── cover.png       # generated from cover.yaml beside the README (task covers:build)
            ├── og.png          # generated social preview card (task og:build)
            └── screenshots/*.png
```

A listing's `itemType` decides its folder: `BLUEPRINT` in `listings/apps/`,
`COMPONENT` in `listings/components/`.

Beside `.musher/`, an item's directory holds a `README.md` for engineers
([what goes in it](authoring.md#the-readme)), and a `docker/` folder when we build an
image for it. Neither is imported or released.

`harnesses/templates/` and `engines/` have the same layout. The directory name **is** the slug,
so slug uniqueness is structural, and `config.yaml` is the same five lines in
every item, with that slug.

A comment in a document may still name another item by its old path,
`items/<slug>/`, `musher-agents/<slug>/` or `musher-engines/<slug>/`, or the model list that
is now [`models/`](../models/README.md) as `engine-models.yaml`. Changing a comment needs a new
revision, so each goes when its document next changes.

## The documents

An item has a component file per building block. The
[authoring guide](authoring.md) says how to meet the contracts, and what to check
before changing an item that is already released.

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
  icon: media/icon.png          # optional; see docs/media.md
  cover: media/cover.png        # generated by `task covers:build`; see docs/covers.md
  ogImage: media/og.png         # generated by `task og:build`; see docs/media.md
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
a person can choose the item as (listing v2 §4.3). A sandbox an agent acts on
carries `COMPUTER`, an agent memory store `MEMORY`, and an MCP server or tool
service `TOOLS`. An app that runs or assembles agents stays in `AGENTS` and
carries none. `HARNESS` is for the harnesses Musher hosts, which are not
listings. The rules, and the FAQ and alternative rules beside them, are in
[`docs/listing-copy.md`](listing-copy.md#listing-22-fields).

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
