/**
 * The spec bundles themselves.
 *
 * These tests fail first and loudest when the vendored contract is missing or
 * is something other than what it claims — before any item is judged against
 * it. A corpus validated against the wrong bundle passes everything.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import ts from 'typescript';

import { REPO_ROOT } from './lib/paths.ts';
import { ARCHIVE, FAMILIES, KIND_OF, RELEASE, VENDOR_DIR, externalRefs, loadAllSchemas, loadSchema, packRoot } from './lib/spec-schemas.ts';

describe('musher-dev/specifications', () => {
  it('vendors exactly the pinned pack, and nothing else', () => {
    assert.deepEqual(fs.readdirSync(VENDOR_DIR).sort(), ['README.md', path.basename(ARCHIVE)]);
  });

  it(`unpacks the archive, whose release record names v${RELEASE.version}`, () => {
    const record = JSON.parse(fs.readFileSync(path.join(packRoot(), 'release.json'), 'utf8')) as Record<string, unknown>;
    assert.equal(record['repository'], 'specifications');
    assert.equal(record['output'], 'pack');
    assert.equal(record['version'], RELEASE.version);
  });

  for (const family of FAMILIES) {
    describe(family, () => {
      it('is a JSON Schema 2020-12 document', async () => {
        const { schema } = await loadSchema(family);
        assert.equal(schema['$schema'], 'https://json-schema.org/draft/2020-12/schema');
      });

      it(`discriminates documents on kind: ${KIND_OF[family]}`, async () => {
        const { schema } = await loadSchema(family);
        const properties = schema['properties'] as Record<string, { const?: unknown }>;
        assert.equal(properties['kind']?.const, KIND_OF[family]);
      });

      it('is self-contained — every $ref resolves inside the bundle', async () => {
        // spec README: no validator ever needs to make a network request to
        // evaluate a document, which is what makes offline validation possible.
        const { schema } = await loadSchema(family);
        assert.deepEqual(externalRefs(schema), []);
      });

      it('closes the document envelope', async () => {
        // CORE-ENV-005: unknown properties are rejected at every level, so a
        // misspelled field is an error rather than a silently ignored one.
        const { schema } = await loadSchema(family);
        assert.equal(schema['additionalProperties'], false);
        assert.deepEqual(schema['required'], ['specVersion', 'kind', 'metadata', 'spec']);
      });
    });
  }
});

/**
 * The editor's schemas are the suite's. `.vscode/settings.json` points the YAML
 * extension at a schema for each family, and it has to be the one in the pinned
 * pack: an alias or an older release lets the editor accept, or flag, a document
 * that `npm test` judges the other way. A bundle's `$id` is the exact URL it is
 * served at, so the URL is read from the pack.
 */
describe('editor settings', () => {
  const GLOBS: Record<string, string> = {
    listing: 'listings/*/*/.musher/listing.yaml',
    blueprint: 'listings/*/*/.musher/blueprint.yaml',
    component: 'listings/*/*/.musher/components/*.yaml',
    model: 'models/*/model.yaml',
    agent: 'listings/agents/*/.musher/agent.yaml',
  };

  it('points the editor at every family of the pinned pack', async () => {
    // JSON with comments, which JSON.parse refuses. TypeScript's tsconfig
    // reader is the JSONC parser already in this repository's toolchain.
    const file = path.join(REPO_ROOT, '.vscode', 'settings.json');
    const { config, error } = ts.parseConfigFileTextToJson(file, fs.readFileSync(file, 'utf8'));
    assert.equal(error, undefined, '.vscode/settings.json does not parse');

    const bundles = await loadAllSchemas();
    const schemas = config?.['yaml.schemas'];
    assert.deepEqual(schemas, Object.fromEntries(bundles.map(({ family, schema }) => [schema['$id'], GLOBS[family]])));
  });
});
