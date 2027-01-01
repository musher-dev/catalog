# Authoring guide

How to meet the catalog's contracts, and the lessons its reviews kept
repeating. This page does not restate what the others hold:

- [item-contracts.md](item-contracts.md): the contracts themselves
- [revisions-and-releases.md](revisions-and-releases.md): the revision and copy rules
- [listing-copy.md](listing-copy.md): listing copy, category and tags included

A rule with a `CATALOG_*` code is enforced by the policy suite
([`tests/lib/policy.ts`](../tests/lib/policy.ts)). A deliberate exception goes
in [`tests/policy-exceptions.ts`](../tests/policy-exceptions.ts) with its reason
and the issue that would remove it.

## The README

Each item in `listings/` and `engines/` has a `README.md` for the next engineer who changes it, about
a page long. The listing is for a customer and stays free of this. The headings are
always these, in this order:

| Heading | What it says |
| --- | --- |
| What runs | A table that `task sync` writes from the documents. Never edit it by hand |
| How it fits together | What each part does for the others, and how a request or a job moves through them |
| Why it is set up this way | What differs from upstream's defaults, what was tried, and known limits |
| Model access | How the app gets a language model, and what upstream cannot take from us. Only for an app that uses one |
| Upgrading | What has to move together, what to back up, and what broke before |

- Say what the documents do not. A reader has them open, comments included.
- Leave out versions, ports and sizes: the table has them, and stays right.
- State only what a document, a test or upstream's own pages support.
- No internal links, run ids or names of people. This repository is public.

[`n8n-queue`](../listings/apps/n8n-queue/README.md) is one to follow.

## Inputs

- `required` defaults to `true` (component spec §6.1). An input meant to be
  optional says `required: false` or carries a `default`.
- In a `COMPONENT` item every value input states one or the other
  (`CATALOG_REQUIRED_WITHOUT_DEFAULT`). Nothing deploys a `COMPONENT` item
  offline, so an input left to the default passes every test and becomes a
  mandatory deploy-form field at the first live deploy (platform#3841).

## Ports

- Every `targetPort` is 1024 or above (`CATALOG_PRIVILEGED_PORT`). The platform
  rejects a lower one at publish with `ERR_PRIVILEGED_PORT`, after `validate`
  has passed (platform-api#1437). Move an image off port 80 with its own
  setting.
- An input that sets the process's listen port, by name or by an environment
  variable ending in `PORT`, defaults to one of its component's target ports
  (`CATALOG_PORT_INPUT_MISMATCH`). Moving one and not the other leaves the
  process listening where no endpoint routes. An input bound from another
  node's output is that node's port, and is not checked.

## Probes

- Every `SERVICE` has a readiness probe (`CATALOG_SERVICE_WITHOUT_READINESS`).
  Without one a host takes a service for ready as soon as its port opens, gives
  up when that takes over 15 s, and never looks again. PostgreSQL opens its port
  long before it answers a query, when it recovers from a crash.
- A check orders nothing by itself. A node that has to wait for another says so
  with `startAfter` (blueprint spec §4.6). It waits for each database, cache, queue
  or file store that it calls, and a job waits for every service that it calls. A job
  that prepares a database runs before the server that uses it, so a step that needs
  the server is a second job (`CATALOG_START_ORDER`).
- A service that answers no HTTP, such as PostgreSQL, Redis or Valkey, uses a
  `tcp` or `exec` probe (component spec §5.4).
- A slow first boot is carried by a `startup` probe, never by the readiness
  probe's `initialDelaySeconds` (`CATALOG_READINESS_DELAY`). The delay is
  served in full however soon the app is up, so it is time a person waits for
  nothing. Beside a startup probe, readiness waits no longer than startup
  does; without one, at most 30 s.
- `pg_isready` run as root logs `FATAL: role "root" does not exist` on every
  call unless it is given `-U <user> -d <db>`.

## Before writing a command wrapper

A component that runs inline code (`sh -c`, `perl -e`, `python -c`,
`node -e`) instead of the image's own process is harder to review and to
upgrade. Most of the wrappers in this catalog predate platform support for
what they do, and each of these is now in the specification:

| Need | Use instead |
| --- | --- |
| Start after another node is ready | the node's `startAfter` (blueprint spec §4.6) |
| A readiness check on a non-HTTP service | a `tcp` or `exec` probe (component spec §5.4) |
| A connection URL carrying a generated password | a `template` binding with `format: URL`, which encodes what it interpolates (blueprint spec §4.2.1) |
| A setting the image reads only from a file | a file the component declares (component spec §5.8) |
| An image that binds `HOSTNAME` | an input targeting `HOSTNAME` (`COMP-ENVVAR-006`) |

Check the [field reference](https://specifications.musher.dev/reference/) for
the release this catalog pins before reaching for a shell.

## Secrets in URLs and JSON

- A connection URL is best composed by a `template` binding with `format: URL`,
  which encodes the password whatever it holds.
- A sensitive input a wrapper writes into a URL's userinfo
  (`scheme://user:${PASSWORD}@host`), itself or through another variable, declares
  the URL-safe pattern `^[A-Za-z0-9._~-]+$` (`CATALOG_URL_UNSAFE_SECRET`), even where
  the database's own input admits more: a parameter has to satisfy every input that it
  fills. A `/`, `@` or `:` in a password otherwise changes where the URL points,
  and only for the deployments that drew one.
- A new generated parameter uses `HEX` or `BASE64URL`, not `BASE64`, whose
  `+`, `/` and `=` are not URL-safe.
- A JSON body assembled in shell escapes every interpolated string, the
  password as well as the email, even when today's generator could not
  produce a quote.

## Changing a released item

A deployment keeps the values it was created with: submitted parameters and
generated credentials are persisted with it, and an update re-resolves them
against the new revision (blueprint spec §5.2). So, once an item is released:

- **Never rename a generated parameter.** Its name is its credential's
  identity, and a new name generates a new secret for every deployment that
  updates. Renaming an input or output breaks every blueprint that binds it,
  copies in other items included.
- **Never tighten a pattern, length or other constraint** on a value a
  deployment already holds. A stored value that fails the new schema is not
  regenerated (`BP-PARAM-004`); the update fails until someone supplies a new
  value, which breaks every client holding the old one. The `valkey` and
  `redis` items keep `^[A-Za-z0-9._~+/=-]+$` for this reason, though `/`, `+`
  and `=` need percent-encoding in a URL.
- **Loosening is safe**: making an input optional, or widening a pattern,
  leaves every stored value valid.

Settle names and constraints before the first release.

## Sign-in

An app that signs viewers in through the platform's OIDC links an existing
account only by **verified email**, never by a username derived from it.
Gitea's `ACCOUNT_LINKING=auto` matches by username, so `alice@a.example` could
sign in to `alice@b.example`'s account; the `gitea` item sets `login`, which
asks for the existing account's password once.

## Language models

- Check the upstream feature flags that gate the AI feature you wire, and
  claim in the listing only what is switched on.
- A model is one connection entering through an `EXTERNAL` node
  ([item-format.md](item-format.md)). A `COMPONENT` item cannot carry that node, so
  its model inputs are plain optional inputs (`required: false`), and the overview says
  how to wire them from a blueprint. Never present them as wired.
- An app that validates model ids against its own list cannot take an
  organization's connection, which names any model. Neither can one that speaks
  only OpenAI's Responses API: Musher's gateway has chat completions. Look for a
  second provider type first. Metabase's OpenAI one has both limits, and its
  OpenAI-compatible one has neither.
- An app can take the connection and still leave a step to a person, such as a
  credential to create or a model to pick. The listing's first steps say so.
- Prove the wiring: add the app to `MODEL_TRIALS` in
  [`scripts/test-upgrade.ts`](../scripts/test-upgrade.ts). It checks that a call
  reaches the model with the connection's key and model.

## When we build an image

Use upstream's image wherever there is one. We build one of our own when:

- upstream publishes none, or
- a component would otherwise carry a program of its own in `command`, longer than a
  few lines, or need a file or a package that the image lacks and `files` cannot add.

It goes in `docker/`, beside the item's README:

- `<image>.Dockerfile`, with every base image pinned by digest and upstream's source by its
  full commit. Its label `org.opencontainers.image.version` is the tag, and says
  `<upstream's version>-musher.<number>`. Raise the number for a change of ours.
- `<image>.Dockerfile.dockerignore`, which starts from `*` and lists what the build copies.
- `<image>/check.sh`, which runs in a small container beside the item's own parts and
  proves that the image does its work. A health check has already passed by then. The files
  that the image copies are in this folder too.

`task listing:image -- <image>` builds and tests it on your machine. A pull request
does the same and scans it, and the merge publishes `ghcr.io/musher-dev/<image>`
([`publish-listing-images.yml`](../.github/workflows/publish-listing-images.yml)). Then a
second pull request pins that tag and digest in the component, because a digest exists
only once the image is published.

Whoever adds an image answers for its security updates: the scan names what to raise, and
Dependabot raises the base images.

Each image is listed under this repository's
[Packages](https://github.com/orgs/musher-dev/packages?repo_name=catalog-content), because its
label `org.opencontainers.image.source` names it and this repository's workflow pushes it. Two
things only an organization owner can do, once for each package, in its settings:

- make a new one public;
- connect one that was first pushed from somewhere else to this repository, and give the
  repository **Write** under **Manage Actions access**.

## Lifecycle stage

`lifecycleStage` claims no more than is verified: `EXPERIMENTAL` until a live
deploy has passed its functional checks, `BETA` once one has, and `STABLE`
after it has run live over time.

## Media

Icons and screenshots follow [media.md](media.md), which covers provenance
and an item that publishes no logo of its own. Sync rejects an icon that is
not square or is under 256 px a side, and a screenshot over 4096 px a side
(`CATALOG_ICON_SIZE`, `CATALOG_SCREENSHOT_SIZE`).

## Files

Text files under `listings/` use LF only (`CATALOG_LINE_ENDINGS`), and
`.gitattributes` normalizes what git stores. This repository is public, so
comments cite issues, upstream files and releases, never an internal run id
(`CATALOG_INTERNAL_REFERENCE`). Write "in a live deploy test" and cite the
issue the run produced.
