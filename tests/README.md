# Catalog validation

These tests hold every item under `listings/`, `harnesses/templates/` and `engines/` to the
contracts published in
[`musher-dev/specifications`](https://github.com/musher-dev/specifications).

The suite is held to **one exact release**: `RELEASE` in
[`lib/spec-schemas.ts`](lib/spec-schemas.ts), today `v2.21.0`. Core and every family
are released together, as one pack, so there is one version to pin. It is the
pack's own: a document's `specVersion` states its family's major.

The release is **vendored**, and verified as the specifications'
[Verifying a release](https://github.com/musher-dev/specifications/blob/main/.github/SECURITY.md#verifying-a-release)
says: its archive sits under
[`contracts/vendor/specifications/`](../contracts/vendor/specifications/README.md) exactly as
published. It carries every schema bundle, specification, example and
conformance corpus, so the suite needs no network and no credential.

A vendored file is never trusted for being present. Before anything is read
from the archive, its SHA-256 must equal the digest GitHub records for that
immutable release asset. The digest is copied into `RELEASE`, never computed: a
digest taken from the bytes it is meant to check would check nothing.

**Nothing about the source is configurable**: not the version, not a mirror, not
a local checkout. Each of those would be a second answer to "what is the
contract", which is the thing this suite exists to not have. If the archive is
missing or its digest disagrees, the suite fails loudly and names the file.

## Adopting a new release

It is one pull request, and
[`contracts/vendor/specifications/README.md`](../contracts/vendor/specifications/README.md) lists
the steps. Any item or rule the new release disagrees with fails by name. A
release that narrows what validates migrates the items in the same pull
request, because the pin and the documents cannot disagree even briefly.

```sh
npm install
npm test          # validate the corpus
npm run typecheck # tsc --noEmit
```

Tests are TypeScript run directly by Node's type stripping and its built-in test
runner. There is no build step and no test framework to install.

## Time limits

A test that waits for a process uses `run` or `output`, and one that waits for an
event uses `within`, all from [`lib/hang.ts`](lib/hang.ts). They share one long
limit, which exists only to end a hang: a tight limit fails when the machine is busy
and not when the code is wrong. `hang.test.ts` fails when a test writes its own.
A short time that is what a test checks, such as how long the CDP relay waits
for the browser, stays in that test.

## What runs

The files map to the validation phases core spec §6 defines (`parser`,
`structural`, `semantic`, `admission`, `resolution`), which are applied in
order — a later-phase diagnostic is never reported before the earlier phases
pass. This suite runs the first three.

| File | Phase | What it checks |
| --- | --- | --- |
| `spec.test.ts` | — | Exactly the pinned pack is vendored, its release record names that release, and each bundle names its own family and is self-contained. Fails first, so a corpus is never judged against the wrong contract. |
| `parser.test.ts` | `parser` | Every document satisfies the Musher YAML profile (core §6.1): UTF-8, one document per file, string keys, no anchors, aliases, merge keys or explicit tags, finite numbers and safe integers, and the size, depth and scalar bounds. |
| `structural.test.ts` | `structural` | Every document validates against its family's vendored JSON Schema. |
| `semantic.test.ts` | `semantic` | The cross-document rules: each slug against the item name, which `config.yaml` states (CORE-ITEM-001), every YAML file of the item parsing (CORE-ITEM-002), the listing's `itemType` against the item root (LIST-ITEM-001), one component document per component item (LIST-ITEM-002), reference resolution and dependency validity (§10), path containment, media and its size bounds (LIST-MEDIA-001..004), the overview Markdown profile over `overview`, `gettingStarted` and each FAQ answer, the social preview image's size bound, environment variables — no two inputs claim one `envVar` (COMP-ENVVAR-002), mounts, files and directories (COMP-VOL-001, COMP-FILE-003, COMP-DIR-002), schedules and the time limit against their period (COMP-JOB-002/006), probe endpoints of every mechanism (COMP-EP-002, COMP-PROBE-001/002), probe headers and file contents reading guaranteed inputs (COMP-PROBE-005, COMP-FILE-002), recommended compute (COMP-COMPUTE-002), provided connections (COMP-CONNECTION-005), trust bundles, probe credentials and build secrets reading guaranteed inputs (COMP-EP-006/010, COMP-BUILD-004), output origins, connection members and templates (COMP-OUT-002/003/004, COMP-PLACEHOLDER-001, COMP-EP-004), inputs nothing reads (COMP-INPUT-001), authored sensitive values (COMP-VAL-005, §11), node compute (BP-NODE-001/002), volume allocation, exposure and its readiness rule (COMP-EP-003), access and viewer identity — the mode or claim each viewer property needs, OIDC clients and the exemptions a component offers (BP-NODE-007/008, COMP-EP-012/014), binding resolution and type agreement (BP-BIND-006/007, BP-PARAM-008), templates (BP-BIND-009/010/012), value cycles (BP-BIND-002), start order (BP-ORDER-002/003), public host mounts (BP-HOST-003), platform-checked API keys (BP-ACCESS-016), exports and imports (BP-EXPORT-002..004), connection bindings — a connection input takes a connection parameter or a provided connection, and a connection parameter takes one (BP-CONNECTION-001/004), and the parameters — reachability, the intersection of the schemas they bind, origins, creator facts, hashes, enum labels and the deploy form offering what a required input needs (BP-PARAM-001..003, BP-PARAM-011/012, BP-PLACEHOLDER-001, BP-UI-003, BP-UI-005, CORE-PLACEHOLDER-001..003). |
| `repository.test.ts` | — | The repository around the items: the root holds only what is on its list, every path that the Markdown names in a code span is there, and no workflow waits on a path that matches nothing. |
| `layout.test.ts` | — | The item folder structure, and the catalog's own additions to it. No document holds a `TODO` that `task listing:new` left for a person. |
| `revisions.test.ts` | — | The revision ledger, `tests/data/revisions.json`: a component or blueprint document whose text changes must raise its revision, and the ledger records every document as it stands (`npm run revisions:lock`). |
| `harness-templates.test.ts` | — | The listings kept for agent templates under `harnesses/templates/` (pelorus ADR 0215): each slug is `musher-agent-<harness>` and no item under `listings/` takes the prefix, each listing is a `BLUEPRINT` whose `agentParts` are exactly `HARNESS` and whose summary says it is a hosted agent's, each Blueprint declares and binds `mcpServers` and `mcpCredential1`, and no listing names a kept listing as an alternative. Every other suite reads `harnesses/templates/` as it reads `listings/`, and `layout.test.ts` holds a slug to one item across the two folders. |
| `engine-templates.test.ts` | — | The engines behind a model someone runs, under `engines/`: the slug prefix, one GPU node, the parameters the platform answers, and a key on everything that passes the sign-in. |
| `copies.test.ts` | — | Shared components ([`scripts/shared-components.ts`](../scripts/shared-components.ts)): an app's component with the name of an item under `listings/components/` is byte for byte that item's, unless `OWN_VERSIONS` gives a reason. `FROM_APPS` names the copies whose source is in another app, and a copy that no list names fails. `task components:sync` writes the copies and raises the revisions. |
| `lists.test.ts` | — | The lists in the READMEs of `listings/apps/`, `listings/components/` and `engines/`, and of each item in them ([`scripts/catalog-lists.ts`](../scripts/catalog-lists.ts)) name what is there. `task sync` writes them. |
| `new-listing.test.ts` | — | `task listing:new` ([`scripts/new-listing.ts`](../scripts/new-listing.ts)): with each part it can connect, what it writes passes the component and blueprint schemas and the semantic rules. |
| `storefront.test.ts` | — | The catalog's own editorial bar ([`docs/listing-copy.md`](../docs/listing-copy.md)). For a BLUEPRINT listing, which becomes a landing page on musher.dev: a summary of 120 to 160 characters, an overview with `What it is` and `When to use` and at least 150 words, `gettingStarted`, upstream and support links and an icon, and no two overviews reading as copies. For every listing: never "one-click", "open source" only when every `license` identifier is on the test's OSI list, a caption on every screenshot, tags only from [`data/tags.txt`](data/tags.txt), and every item with files under `media/` named in `docs/media.md` and `NOTICE`. For the listing 2.2 fields: 3 to 8 FAQs, at least two alternatives and an `ogImage` on every BLUEPRINT listing, no FAQ question asked word for word by more than eight listings, every `listingRef` naming another listing in the catalog, and Vale reading FAQ questions as text and answers as Markdown. Not a specification rule; its allowlists only shrink, and an entry that starts passing fails the test until it is removed (#121). Vale and typos hold the rest of the prose (`task lint:prose`, `task lint:spelling`). |
| `og-cards.test.ts` | — | Social preview cards: every listing's `ogImage` is `media/og.png`, 1200 x 630, at most 300 KiB, and byte for byte what `lib/og-card.ts` draws from its icon, `displayName` and `summary` now. The fix for a failure is `task og:build`. |
| `doom.test.ts` | — | Doom offers its deployer no generated credential: it asks for no login of its own, so its VNC password carries no `ui` (platform-console#791). |
| `policy.test.ts` | — | The catalog's own policy: `CATALOG_*` rules that are not spec rules. A `COMPONENT` item's input that states neither `required` nor a `default`, a target port below 1024, a listen-port input whose default no endpoint listens on, a `SERVICE` with no readiness probe, a readiness delay that outlasts the start it waits for, a workload that waits for its build and names no image, an icon or screenshot outside the sizes sync accepts (read from the PNG, WebP or JPEG header), a carriage return in an item file, an internal run id in a public comment, and a password a command wrapper writes into a URL without a URL-safe `pattern`. A deliberate exception lives in [`policy-exceptions.ts`](policy-exceptions.ts), keyed `listings/<kind>/<slug>/.musher/<file>#<pointer>` with `{rule, reason, issue}`, and an exception that no longer matches a finding fails as stale. A shared component's exception holds for its copies. |
| `rules.test.ts` | — | The rules themselves, semantic and policy, against deliberately broken synthetic items. |
| `start-commands.test.ts` | — | What the start commands of the hosted harnesses, and of Mealie Meal Planner, write as configuration. Each command runs as its document has it, without its image ([`lib/start-command.ts`](lib/start-command.ts)): with no MCP input, with a list, with a wired server, with a URL that names a variable, and after a server is dropped. No start of any test may leave a credential in a file or a log. |
| `hang.test.ts` | — | No test sets a hang limit of its own ([Time limits](#time-limits)). |
| `models.test.ts` | all three | Each document under `models/`: valid as the pinned release says, one per model, and naming an engine only with settings that engine's template takes. |
| `starter-agents.test.ts` | all three | Each draft under `listings/agents/`: valid as the pinned release says, with the five parts of a charter, nothing of Musher's own, and no `listing.yaml`, so nothing can import it. |
| `conformance.test.ts` | all three | The pinned release's conformance corpus, run through the same three phases. Each case is a test named by its id. |

`admission` (v1's `capability`) is deliberately absent. Whether a Compute
Profile is offered, whether a catalog component exists, whether a connection can
be acquired, whether a revision increases, whether a licence is on the SPDX
License List release the platform pins (`ERR_UNKNOWN_LICENSE`) and whether an
image has the dimensions listing §5 requires (`ERR_MEDIA_DIMENSIONS`) are all
decided by the platform, and an implementation MUST NOT report a rule it has not
been given the means to check. The conformance adapter skips every `admission`
case by its phase.

Component v1.3.0 moved six more rules there, and they are worth knowing by
name because they are things this suite used to catch and no longer does: a
runnable component carrying a `workload` (`ERR_WORKLOAD_REQUIRED`), a workload
carrying a `source` (`ERR_SOURCE_REQUIRED`), a `SERVICE` declaring an endpoint
(`ERR_ENDPOINT_REQUIRED`), a `JOB` carrying a `command` (`ERR_COMMAND_REQUIRED`),
an `EXTERNAL` component publishing an output (`ERR_OUTPUT_REQUIRED`), and every
input and output being described (`ERR_DESCRIPTION_REQUIRED`). The specification
is explicit that an offline validator MUST NOT report any of them, so a document
missing one passes here and is rejected at sync.

Blueprint v1.5.0 brought them back for one reader. A component may be stored
unfinished, but a node deploys it as it will run, so a node deploying one that
misses an obligation is `ERR_INVALID_DEPENDENCY` at its `componentRef`, semantic
(`BP-REF-003`). A component with a `build` and no `source` is the exception: it
waits for its image, which the specification permits in a document and
`CATALOG_AWAITS_IMAGE` refuses here. Every item with a blueprint is checked for
all six again; only a `COMPONENT` item, which no node deploys, still waits for
sync.

Two further groups are absent by decision rather than by phase, and both would
need machinery this suite does not have. **Logical value validation** —
`COMP-VAL-003` and the value half of `COMP-VAL-005`, and with them
`ERR_INVALID_VALUE_SCHEMA` and `ERR_VALUE_CONSTRAINT` — needs a validator for
the bounded 2020-12 profile, which is a different project from reading
documents.

`ERR_SENSITIVE_LITERAL` (v1's `ERR_SECRET_LITERAL`) used to be listed here and did not belong. It is the other
half of `COMP-VAL-005`, and deciding it needs two fields read side by side, not
a value validator — a sensitive input carrying a `default`, a sensitive output
publishing a literal, a node binding one, a parameter default behind one. Grouping it with its neighbours
skipped the corpus case that would have caught an authored secret in `mlflow`,
which a downstream consumer found instead
([#39](https://github.com/musher-dev/catalog-content/issues/39)). It is implemented in
[`lib/semantic.ts`](lib/semantic.ts) and no longer skipped. The lesson is worth
more than the rule: a code in `OUT_OF_SCOPE` is a rule nothing here enforces, so
each one earns its place by what it would take to decide, not by which sentence
of the spec it sits in.
One `ERR_VALUE_CONSTRAINT` is decided here anyway, for the same reason: an
output forwarding a sensitive connection member must declare `sensitive: true`
(COMP-OUT-004), which needs two fields and no value validator. Its corpus case
is still skipped by code, so `rules.test.ts` holds it.

**The `resolution` phase** needs deployment context: submitted values,
organization variables, an acquired connection. Neither omission is a gap in
what is here; each is a thing this repository has not been given the means to
decide, and saying so is the same discipline `admission` gets. The conformance
adapter holds the first group in one list, `OUT_OF_SCOPE` in
[`lib/conformance.ts`](lib/conformance.ts), and reports a case that expects
only those codes as skipped, with the reason. It never counts one as passed. It
does not run `behavior.json`, whose cases are resolution and deploy operations.

**Warnings** (`WARN_` codes, core §7) are not reported here either. Every
diagnostic in this suite fails a test, and a warning must never change a
result, so `WARN_ENDPOINT_SERVER_NAME` (COMP-EP-020) has nowhere to go. No item
meets its condition today: the one `HTTPS` endpoint, `doom`'s, is
`tls: { verify: NONE }`. An item adding a verifying `HTTPS` endpoint should name
its `serverName` all the same.

### Why `rules.test.ts` and `conformance.test.ts` both exist

A suite that passes on a clean corpus proves nothing on its own. It passes just
as readily when a rule is silently unreachable. Each case in `rules.test.ts`
breaks one thing in a synthetic item and asserts the normative diagnostic fires,
so the checks guarding `listings/` are themselves guarded.

Those cases are written here, so they can only confirm what this repository
already believes. `conformance.test.ts` runs cases written by the specification
instead: the corpus `musher-dev/specifications` releases is the authority on what
an implementation must report. A rule here that rejects a case the corpus
passes, or accepts one it fails, is drift, and the failing test names the case.

The adapter follows the fixture format in the pack's `conformance.md`:

- A passing or incomplete case must report nothing.
- A failing case must fail in its declared phase.
- For `parser` and `semantic`, a failing case must also report at least the
  declared codes. Extra diagnostics are permitted.
- A `structural` case runs at the `structural` validation scope: no later phase
  runs on it, so a passing one makes no claim beyond its shape. A failing one is
  held to its phase only, because Ajv's errors are not the specification's
  structural codes and this suite does not translate them.
- A `case.yaml` asserts it has no item root. The adapter wraps it in one to run
  the checks, then discards every rule measured against the root.

## Where the rules come from

Nothing is restated from the spec where it can be read from it instead. The
media-path grammar and the component input defaults are pulled out of the
vendored bundles at run time rather than copied, and each connection protocol's
members out of the pack's protocol registry (`protocols/`), so the
places the semantic phase needs them cannot drift.

What is written down here is what JSON Schema cannot express, and each rule
carries the clause it implements: `CORE-ITEM-001`, `LIST-MEDIA-003`,
`COMP-ENVVAR-002` and the rest. A rule whose spelling has to live in this
repository — `COMP-JOB-002`'s cron ranges, for instance, whose five fields and
their bounds no `pattern` states usefully — says so at the definition.

The reverse also applies, and the v1 bundles took several rules back: that a
binding names exactly one supplier, that `node` and `output` go together, that
an output names exactly one origin, that a parameter carries at most one of
`default`, `generator` and `from` and no `schema` at all, and that `workload` is
required off `EXTERNAL` and forbidden on it are all structural now. Component
`v1.2.0` took back more: which fields a connection input excludes, that only an
`EXTERNAL` component declares one, that `member` requires `input`, and the image
reference grammar itself. Component `v1.3.0` went the other way with six rules,
moving them out of `structural` into `capability` (v2's `admission`) rather than into the schema —
see above. That last one retired a rule outright rather than
moving it — a bare name means `latest` and every tag is accepted, as in Docker,
so `ERR_UNPINNED_IMAGE` has no implementation here any more and
`rules.test.ts` holds the inverse case so it cannot quietly return. None of
these is restated here, because a second copy of a rule is a second thing to
keep true.

## Configuration

None. The suite reads no environment variable: with the release vendored there
is nothing left to tune about how the contract is read, and *which* contract is
read is never configurable.

## Adding a rule

Put it in the phase it belongs to. If JSON Schema can express it, it belongs in
`musher-dev/specifications` and not here — opening a PR there is the fix, and
this suite picks it up when it adopts the release that carries it. If it needs a second
document or the filesystem, it is `semantic`: add it to `tests/lib/semantic.ts`
with its diagnostic code, add it to `SEMANTIC_CHECKS` there and wire it into
`semantic.test.ts`, and add a case to `rules.test.ts` proving it fires.

[`lib/model.ts`](lib/model.ts) holds the component-model helpers both
`semantic.ts` and `policy.ts` read documents through (where a component keeps
its inputs, workload and endpoints, which kind an input is and whether it is
required), so the two cannot disagree about what a document says.

## Adding a policy rule

A rule that is the catalog's choice rather than the specification's, anything
the conformance corpus would rightly pass, is policy. It never joins
`SEMANTIC_CHECKS`, which also replays that corpus. Add it to
[`lib/policy.ts`](lib/policy.ts) under a `CATALOG_*` code and to
`POLICY_CHECKS`, wire it into `policy.test.ts`, and add a case to
`rules.test.ts` that fails on a bad fixture and passes on a good one. Where an
item cannot meet it yet, record an exception in
[`policy-exceptions.ts`](policy-exceptions.ts) naming the issue that would let
it.
