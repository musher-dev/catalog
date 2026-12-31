/**
 * The model documents under `models/`: each is valid as the pinned release
 * says, and names an engine only with settings that engine's template takes.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import YAML from 'yaml';

import { discoverItems } from './lib/catalog.ts';
import { modelDocumentCodes } from './lib/model-document.ts';
import { MODELS_DIR, MUSHER_ENGINES_DIR } from './lib/paths.ts';
import { formatAjvErrors, validatorFor } from './lib/spec-schemas.ts';
import { parseDocument } from './lib/yaml-profile.ts';

const slugs = fs.readdirSync(MODELS_DIR).filter((name) => name !== 'README.md').sort();

type Engine = { contextTokens: number; minAcceleratorMemoryGiB: number; toolCallParser?: string; reasoningParser?: string };
type Spec = {
  modelID: string;
  license?: string;
  weights?: { huggingFace: { repository: string; commit: string }; downloadGB: number; engines?: Record<string, Engine> }[];
};

const specs = new Map<string, Spec>();

describe('model documents', () => {
  for (const slug of slugs) {
    it(slug, async () => {
      assert.deepEqual(fs.readdirSync(path.join(MODELS_DIR, slug)), ['model.yaml'], 'an item holds its document alone');
      const parsed = await parseDocument(path.join(MODELS_DIR, slug, 'model.yaml'));
      assert.deepEqual(parsed.diagnostics, []);
      const document = parsed.value as Record<string, unknown>;
      const validate = await validatorFor('model');
      assert.ok(validate(document), `\n${formatAjvErrors(validate.errors)}`);
      assert.deepEqual(modelDocumentCodes(document, slug), []);
      specs.set(slug, document['spec'] as Spec);
    });
  }

  it('names each model once', () => {
    const ids = [...specs.values()].map((spec) => spec.modelID);
    assert.equal(ids.length, slugs.length);
    assert.equal(new Set(ids).size, ids.length);
  });

  // Staff publish these settings for "Run a model", so a wrong one fails on a GPU that someone pays for.
  it('names an engine only with what its template takes', () => {
    const templates = new Map(discoverItems(MUSHER_ENGINES_DIR).map((item) => [item.slug, item.blueprintPath as string]));
    for (const [slug, spec] of specs) {
      for (const { downloadGB, engines } of spec.weights ?? []) {
        for (const [name, { minAcceleratorMemoryGiB, contextTokens: _, ...settings }] of Object.entries(engines ?? {})) {
          const file = templates.get(`musher-engine-${name}`);
          assert.ok(file, `${slug}: no engines/musher-engine-${name}/`);
          const { parameters } = (YAML.parse(fs.readFileSync(file, 'utf8')) as { spec: { parameters: object } }).spec;
          for (const setting of Object.keys(settings)) assert.ok(setting in parameters, `${slug}: ${name} takes no ${setting}`);
          assert.ok(downloadGB < minAcceleratorMemoryGiB, `${slug}: the weights do not fit the card`);
        }
      }
    }
  });
});
