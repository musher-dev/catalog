# Listing prose lint

[`vale.ini`](vale.ini) runs Vale over the prose of every item's `.musher/listing.yaml`
(`task lint:prose`). The standard it enforces is
[`docs/listing-copy.md`](../../docs/listing-copy.md). Spelling is not Vale's:
`typos` owns it, with its allowlist in
[`../spelling/typos.toml`](../spelling/typos.toml).

## Where each style comes from

| Path | What | Source |
| --- | --- | --- |
| `styles/config/views/Listing.yml` | The Vale view that reads a listing's prose out of its YAML | This repository |
| `styles/Catalog/` | The catalog's own rules: `HeadingCase`, which replaces `MusherVoice.HeadingCase` | This repository |
| `styles/MusherVoice/` | Musher's voice: banned words, unproven claims, filler, retired vocabulary | `musher-dev/platform-marketing`, which owns it |
| Every other folder | The rules of the MusherProse package that `vale.ini` turns on, and their licences | The `engineering-conventions` release that `vale.ini` names |

[`styles.lock`](styles.lock) records where each copy came from and its sha256, and
`task lint:prose` checks them first, so a hand-edited copy fails. A rule for
listings alone goes in `styles/Catalog/`, never into a copied file.

## Refreshing the copies

1. Point `Packages` in `vale.ini` at the release that `.config/mise/config.toml` pins.
2. Run `task lint:prose:vendor`. It takes MusherVoice from platform-marketing's `main`,
   so it needs a `gh` login that can read that repository.
3. Run `task lint:prose`. Fix what a new rule finds in the listing, or turn the rule
   off for that listing at the end of `vale.ini`, with the reason.
