# Listing prose lint

[`vale.ini`](vale.ini) runs Vale over the prose of every item's `.musher/listing.yaml`
(`task lint:prose`). The standard it enforces is
[`docs/listing-copy.md`](../../docs/listing-copy.md). Spelling is not Vale's:
`typos` owns it, with its allowlist in
[`../spelling/typos.toml`](../spelling/typos.toml).

## What is here and where it came from

| Path | What | Source |
| --- | --- | --- |
| `styles/config/views/Listing.yml` | The Vale view that reads a listing's prose out of its YAML | This repository |
| `styles/Catalog/` | The catalog's own rules: `HeadingCase`, which replaces `MusherVoice.HeadingCase` | This repository |
| `styles/MusherVoice/` | Musher's voice: banned words, generic adjectives, unproven claims, filler, machine-written tells, retired vocabulary | Copied verbatim from `musher-dev/platform-marketing` `.config/prose/styles/MusherVoice/`, at the commit [`copied.lock`](copied.lock) records |
| `styles/MusherCopy/`, `styles/MusherConventions/`, `styles/proselint/`, `styles/write-good/`, `styles/Microsoft/`, `styles/Google/`, `styles/.vale-config/`, `styles/.licenses/` | The MusherProse package of `musher-dev/engineering-conventions` v0.9.5 and the packages it pins | Copied verbatim from the same platform-marketing commit, which vendors them with `task prose:vendor`; [`vendor.lock`](vendor.lock) is that repository's lock, unchanged |

Every copied file's sha256 is in one of the two locks, and `task lint:prose`
checks them before it lints, so a hand-edited copy fails. The copies are
excluded from yamllint and markdownlint, which would otherwise ask for
upstream's files to be reformatted.

## Refreshing the copies

MusherVoice is product policy owned by platform-marketing; the catalog follows
it rather than forking it. To take a newer version, from a platform-marketing
checkout at the commit you want:

```sh
src=/workspaces/repos/platform-marketing/.config/prose
rm -rf .config/prose/styles/{MusherVoice,MusherCopy,MusherConventions,proselint,write-good,Microsoft,Google,.vale-config,.licenses}
cp -r "$src"/styles/{MusherVoice,MusherCopy,MusherConventions,proselint,write-good,Microsoft,Google,.vale-config,.licenses} .config/prose/styles/
cp "$src/vendor.lock" .config/prose/vendor.lock
```

Then update `copied.lock`: the source commit, and the sha256 of each
`MusherVoice` file (`sha256sum .config/prose/styles/MusherVoice/*`). If the
`Packages` line in platform-marketing's `vale.ini` moved, move the one in
ours to match. Run `task lint:prose`: a rule that now fires on a listing is
fixed in the listing or added to the baseline at the end of `vale.ini`, with
its reason.

A rule to change for listings alone goes in `styles/Catalog/`, never into a
copied file.
