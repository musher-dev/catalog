# The vendored specifications release

`specifications-pack-v2.20.0.tar.gz` is release
[`v2.20.0`](https://github.com/musher-dev/specifications/releases/tag/v2.20.0) of
[`musher-dev/specifications`](https://github.com/musher-dev/specifications), byte
for byte as published. `npm test` validates the catalog against it.

The pack carries core and every family, each with its schema bundle,
specification, examples and conformance corpus, and the specification's own
`release.json`, `LICENSE` and `NOTICE`. It is kept whole, because the corpus the
suite runs is in the archive alone.

The suite never trusts the file for being here. `RELEASE` in
[`tests/lib/spec-schemas.ts`](../../tests/lib/spec-schemas.ts) is the only pin: the
version, and the digest GitHub records for the archive. The suite refuses any
bytes that differ.

## Adopting a new release

1. Replace the archive with the new release's, and verify it
   ([Verifying a release](https://github.com/musher-dev/specifications/blob/main/.github/SECURITY.md#verifying-a-release)):

   ```sh
   cd vendor/specifications
   rm specifications-pack-*.tar.gz
   gh release download v<X.Y.Z> -R musher-dev/specifications -p 'specifications-pack-*.tar.gz'
   gh release verify-asset v<X.Y.Z> specifications-pack-v<X.Y.Z>.tar.gz -R musher-dev/specifications
   gh attestation verify specifications-pack-v<X.Y.Z>.tar.gz -R musher-dev/specifications
   ```

2. Edit `RELEASE` in `tests/lib/spec-schemas.ts`: the version, and the archive's
   digest as GitHub records it
   (`gh release view v<X.Y.Z> -R musher-dev/specifications --json assets`).
3. Point the editor at the same release: `yaml.schemas` in
   [`.vscode/settings.json`](../../.vscode/settings.json).
4. Run `npm test`, and migrate every item it rejects in the same pull request.

`changedIn`, for each family in the pack's `specification.json`, is the release that
last changed it. The pack's version does not say a family's major: `major` in the
same file does.
