/** `task listing:new` (`scripts/new-listing.ts`): what it writes is a valid app, but for its words. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

import YAML from 'yaml';

import { type Options, PARTS, files, refuse } from '../scripts/new-listing.ts';
import { loadItemDocuments, readItem } from './lib/catalog.ts';
import { COMPONENTS_DIR } from './lib/paths.ts';
import {
  checkBindings,
  checkComponentReferences,
  checkConnectionBindings,
  checkEnvVars,
  checkExposure,
  checkHealthProbes,
  checkIdentity,
  checkNodeCompute,
  checkParameters,
  checkStartOrder,
  checkUnusedInputs,
  checkValueCycles,
  checkVolumeAllocations,
  contextForItem,
} from './lib/semantic.ts';
import { formatAjvErrors, validatorFor } from './lib/spec-schemas.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'new-listing-'));
after(() => fs.rmSync(root, { recursive: true }));

const options = (slug: string, parts: string[], more: Partial<Options> = {}): Options => ({
  slug,
  name: 'My App',
  image: 'ghcr.io/example/my-app:1.2.3',
  port: 3000,
  parts,
  ...more,
});

function write(chosen: Options) {
  const item = path.join(root, chosen.slug, '.musher');
  for (const [file, text] of files(chosen)) {
    fs.mkdirSync(path.dirname(path.join(item, file)), { recursive: true });
    fs.writeFileSync(path.join(item, file), text);
  }
  return readItem(item);
}

const CHECKS = [
  checkBindings,
  checkComponentReferences,
  checkConnectionBindings,
  checkEnvVars,
  checkExposure,
  checkHealthProbes,
  checkIdentity,
  checkNodeCompute,
  checkParameters,
  checkStartOrder,
  checkUnusedInputs,
  checkValueCycles,
  checkVolumeAllocations,
];

describe('listing:new', () => {
  const each = Object.keys(PARTS).map((part) => [part]);
  for (const parts of [[], ...each, ['postgres', 'redis', 'seaweedfs', 'text-embeddings-inference', 'llm']]) {
    it(`connects ${parts.join(', ') || 'an app on its own'}`, async () => {
      const item = write(options(`app-${parts.join('-') || 'alone'}`.slice(0, 40), parts));
      const documents = await loadItemDocuments(item);
      for (const [family, document] of [
        ['blueprint', documents.blueprint] as const,
        ...[...documents.components.values()].map((component) => ['component', component] as const),
      ]) {
        assert.ok(document?.value, `${family} is no YAML document`);
        const validate = await validatorFor(family);
        assert.ok(validate(document.value), `${document.label}\n${formatAjvErrors(validate.errors)}`);
      }
      const context = await contextForItem(item);
      for (const check of CHECKS) {
        assert.deepEqual((await check(context)).map((found) => `${found.code} at ${found.where}: ${found.message}`), [], check.name);
      }
    });
  }

  it('gives every part what it requires', () => {
    for (const [name, partOf] of Object.entries(PARTS)) {
      if (name === 'llm') continue;
      const file = path.join(COMPONENTS_DIR, name, '.musher', 'components', `${name}.yaml`);
      const { spec } = YAML.parse(fs.readFileSync(file, 'utf8')) as {
        spec: { contract: { inputs: Record<string, { required?: boolean }> } };
      };
      const required = Object.entries(spec.contract.inputs).filter(([, input]) => input.required);
      assert.deepEqual(required.map(([input]) => input).filter((input) => !(input in partOf('my-app').bindings)), [], name);
    }
  });

  it('marks what is left in every file that needs words', () => {
    const written = files(options('my-app', ['postgres']));
    for (const file of ['listing.yaml', 'blueprint.yaml', 'components/my-app.yaml']) assert.match(written.get(file) ?? '', /\bTODO: /);
    assert.doesNotMatch(written.get('components/postgres.yaml') ?? '', /\bTODO\b/);
  });

  it('refuses what cannot be right', () => {
    const refused = (chosen: Options): string => refuse(chosen) ?? '';
    assert.equal(refuse(options('my-app', ['postgres', 'redis'])), undefined);
    assert.equal(refuse(options('my-app', [], { image: 'localhost:5000/my-app:1.2.3' })), undefined);
    assert.match(refused(options('My App', [])), /is no slug/);
    assert.match(refused(options('metabase', [])), /is there already/);
    assert.match(refused(options('my-app', [], { image: 'my-app' })), /one exact version/);
    assert.match(refused(options('my-app', [], { image: 'my-app:latest' })), /one exact version/);
    assert.match(refused(options('my-app', [], { port: 80 })), /1024/);
    assert.match(refused(options('my-app', ['mysql'])), /does not know "mysql"/);
    assert.match(refused(options('my-app', ['redis', 'valkey'])), /one of redis and valkey/);
    assert.match(refused(options('my-app', ['redis', 'redis'])), /twice/);
  });
});
