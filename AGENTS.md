# Musher catalog content: agent-facing notes

@README.md

@docs/item-contracts.md

The README says how to work here, and
[docs/item-contracts.md](docs/item-contracts.md) is the contract for an item.
[docs/item-format.md](docs/item-format.md) shows each file, and each folder's README
holds that folder's rules. This file holds only what an agent gets wrong without
being told.

- **Never edit a released document without raising its `metadata.revision`**, a
  comment included. Then run `npm run revisions:lock`. The platform refuses
  different text at a revision it already holds.
- **A listing under `harnesses/templates/` is live configuration.**
  Importing one changes what new hosted agents run. Change it only when asked
  to.
- **Merging here changes nothing on Musher,** and neither does a release. An operator imports items through
  Backstage's Catalog Sync. Never say a change is live because it merged.
- **Generated, never hand-edited:** `harnesses/chat-bridge/dist/`, the scripts
  inlined into components (`task bridge:inline`, `task cdp-relay:inline`),
  and all that `task sync` writes: every `media/og.png` and `media/cover.png` (edit the
  item's `cover.yaml`), the lists in the READMEs of
  `listings/apps/`, `listings/components/` and `engines/`, an app's copy of a component under
  `listings/components/`, and `tests/data/revisions.json`.
- **Start an app with `task listing:new`,** not from a copy of another one.
- **Vendored, never hand-edited:** `contracts/vendor/specifications/` and the styles that
  `.config/prose/styles.lock` records.
- **`feat` or `fix` for any change to an item.** No other type opens a release.
  Removing an item is breaking: mark the title with `!`.
- **Written by release-please, never hand-edited:** `CHANGELOG.md` and the version
  in `.github/release-please/manifest.json`. `package.json` has none.
- **One item per pull request**, with the exceptions
  [docs/revisions-and-releases.md](docs/revisions-and-releases.md#one-item-per-pull-request)
  names.
- `task check` runs every check CI runs. The commit types and scopes are in
  [`.config/commits/committed.toml`](.config/commits/committed.toml).
