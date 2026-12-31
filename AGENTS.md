# Musher catalog content: agent-facing notes

@README.md

The README is the contract for an item and for this repository. This file holds
only what an agent gets wrong without being told.

- **Never edit a released document without raising its `metadata.revision`**, a
  comment included. Then run `npm run revisions:lock`. The platform refuses
  different text at a revision it already holds.
- **A listing under `hosting/harnesses/` is live configuration.**
  Importing one changes what new hosted agents run. Change it only when asked
  to.
- **Merging here changes nothing on Musher,** and neither does a release. An operator imports items through
  Backstage's Catalog Sync. Never say a change is live because it merged.
- **Generated, never hand-edited:** `agents/chat-bridge/dist/`, the scripts
  inlined into components (`task bridge:inline`, `task cdp-relay:inline`),
  every `media/og.png` (`task og:build`), `revisions.json`, and an app's copy of
  a component under `catalog/components/` (`task components:sync`).
- **Vendored, never hand-edited:** `vendor/specifications/` and the styles
  `.config/prose/vendor.lock` and `copied.lock` record.
- **`feat` or `fix` for any change to an item.** No other type opens a release.
  Removing an item is breaking: mark the title with `!`.
- **Written by release-please, never hand-edited:** `CHANGELOG.md`, the version in
  `package.json` and `.github/release-please/manifest.json`.
- **One item per pull request**, with the exceptions the README names.
- `task check` runs every check CI runs. The commit types and scopes are in
  [`.config/commits/committed.toml`](.config/commits/committed.toml).
