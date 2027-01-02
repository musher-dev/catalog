# Checks, revisions and releases

What the checks cover, when a document needs a new revision, and what a release
of this repository is.

## Validation

```sh
npm install
npm test
```

Every item and model document is validated against one **exact release** of
[`musher-dev/specifications`](https://github.com/musher-dev/specifications),
`v2.22.0`, which holds core and every family together. Every document here
declares `specVersion: v2`, its family's major. The release archive is vendored
under [`contracts/vendor/specifications/`](../contracts/vendor/specifications/README.md) and checked
against the digest its release records before it is read, so the corpus is judged
against exactly the contract it names, with no network and no credential.
Adopting a newer release is a deliberate change of that archive and its digest.

The suite covers the three phases a client can decide offline: the YAML
profile, the JSON Schema bundles, and the semantic rules that bind an item's
documents to each other and to its directory. It also runs the specification's
own conformance cases through those phases, so a rule here that disagrees with
the specification fails by case id. See [`tests/README.md`](../tests/README.md). For
what each field means, read the generated
[field reference](https://specifications.musher.dev/reference/) rather than a
copy of it.

The Musher platform remains the **sole authority**. These tests are the same
contracts applied early, not a second one: they run the phases that need no
network, and they cannot see the `admission` phase at all — whether a Compute
Profile is actually offered, whether a catalog component exists, whether a
revision increases, whether a licence is on the SPDX list, the image
dimensions, and, for a `COMPONENT` item, the runtime minimums listed as
**(sync only)** in
[item-contracts.md](item-contracts.md). An item that passes here can still be rejected at
sync.

One part of "whether a revision increases" is checked here.
[`tests/data/revisions.json`](../tests/data/revisions.json)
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

## Shared components

An app that runs PostgreSQL holds the component file itself, because a repo-local
`componentRef` cannot leave its item directory. Its text is written once, in the
item under `listings/components/`, and an app's component of the same name is a
copy of it, byte for byte.

- **To change one**, such as its image tag, edit it under `listings/components/`
  and run `task components:sync`. That writes the copies and raises the revision
  of the component and of each app that runs it.
- **To use one in an app**, name it in the blueprint, as
  `componentRef: ./components/postgres.yaml`, and run the same command.
- **What is particular to an app**, such as why it needs this database, goes in a
  comment on the blueprint's node.
- **An app that needs a version of its own** is listed in `OWN_VERSIONS` in
  [`scripts/shared-components.ts`](../scripts/shared-components.ts), with the reason.
- **A part that is no item of its own** has its source in the app that it belongs to.
  Postiz runs Temporal's server, so `FROM_APPS` in the same script names Temporal as
  the source. Never keep a copy by hand: `npm test` fails when two items hold the same
  component and no list says so.

## Moving an image to a new version

1. Read what upstream says changed, and what our README says under **Upgrading**.
   A comment above the image may hold it at a version on purpose.
2. Change the tag, and the digest where there is one. Raise the revisions.
3. Open the pull request. [`Validate Listing Upgrades`](../.github/workflows/validate-listing-upgrades.yml)
   starts each item that the pull request changes as the last release had it, writes
   something, and starts the new version on the same volumes. `task test:upgrade -- <slug>`
   does the same on your machine. After a change to the test itself, run the workflow by
   hand: it then tries every item that changed since the release.
4. Read each job's log. It fails when a part does not start, or when something it
   wrote is gone. It prints the tables that have fewer rows, for you to judge.

The test has no edge, no real model and no GPU, so it says nothing of sign-in. Where a
database holds data that no table shows, or an app needs a write of its own, add it to
`TRIALS` in [`scripts/test-upgrade.ts`](../scripts/test-upgrade.ts).

A new major version of PostgreSQL or MariaDB does not open the old one's files. Leave
those on their major.

## One item per pull request

Keep changes to one item per pull request, so a rejection that only the platform
can raise is easy to attribute. There are five standing exceptions. Adopting a
new specification release is one: a release that narrows what validates makes
every unmigrated item fail at once, so the pins and the documents move
together. A shared component is another: its source and every copy change in the
same pull request, at the same revision. The third is listing-only copy and
media edits, which may be batched across items, because a listing carries no
revision and is upserted on every import. The fourth is a round of version updates,
and the fifth a new policy rule with the items it corrects. In both, every item has
passed its upgrade test.

## Releases

A [release](https://github.com/musher-dev/catalog-content/releases) is the
contract with whoever uses this content: what it holds, what changed, and what to
do about it. Use a release rather than a commit, because its bytes never change.

It carries all of the content as one ZIP, `catalog-content-<version>.zip`, and
its two records as files of their own, so reading them needs no large download.

| In the ZIP | What it is |
| --- | --- |
| `listings/`, `harnesses/templates/`, `engines/`, `models/` | Every item and model document, at the paths they have here |
| `changes.json` | How each item differs from the last release, whether that breaks anything, and what an operator does: import it or withdraw it |
| `index.json` | Each item's name, kind, stage, revisions and container images, the release that last changed it, and a digest that changes when any of its files does |
| `contracts/` | The JSON Schemas of those two records |
| `release.json` | The version, the commit and the SHA-256 of every other file |
| `LICENSE`, `NOTICE`, `docs/media.md` | The terms the content is under |

Download the latest and check it:

```sh
gh release download --repo musher-dev/catalog-content
sha256sum --check SHA256SUMS
gh attestation verify catalog-content-*.zip --repo musher-dev/catalog-content
```

One version covers the whole repository, while each item keeps its own
revisions. Before 1.0, a minor release may break something you rely on, and a
patch never does. `task contracts:breaking` compares the content with the last
release and fails unless a commit, or the pull request's title, is marked
breaking, as `feat(listings)!: remove x` is. A break is:

- an item that is gone, changed kind, or whose document went back a revision;
- a deploy parameter that is gone or renamed, because a deployment has a value
  under the old name;
- a parameter that now needs a value;
- a volume that is gone or renamed, because a deployment's data is in it.

`task contracts:changes` shows what the next release would ask of an operator. The
same table opens the notes of every release.

A release makes itself. [release-please](https://github.com/googleapis/release-please)
opens a `chore(release)` pull request, which merges once its required checks pass.
To hold one, add the `release-hold` label; it waits until the label is gone and
something else merges. Only `feat`, `fix` and breaking commits open one, so give any
change to an item one of those types. If a release fails partway, `release.yml` says
how to finish it. Releasing doesn't change what Musher offers: an operator still
imports the items.
