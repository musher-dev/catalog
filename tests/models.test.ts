/**
 * The model documents under `models/`: each is valid as the pinned release
 * says, and none disagrees with `model-engines/models.yaml`, which the platform
 * reads until it reads these.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import YAML from 'yaml';

import { modelDocumentCodes } from './lib/model-document.ts';
import { REPO_ROOT } from './lib/paths.ts';
import { formatAjvErrors, validatorFor } from './lib/spec-schemas.ts';
import { parseDocument } from './lib/yaml-profile.ts';

const MODELS_DIR = path.join(REPO_ROOT, 'models');
const slugs = fs.readdirSync(MODELS_DIR).filter((name) => name !== 'README.md').sort();

type Engine = { contextTokens: number; minAcceleratorMemoryGiB: number; toolCallParser?: string; reasoningParser?: string };
type Spec = {
  modelID: string;
  license?: string;
  weights?: { huggingFace: { repository: string; commit: string }; downloadGB: number; engines?: Record<string, Engine> }[];
};
type Preset = {
  id: string;
  licence: string;
  downloadGB: number;
  minGpuMemoryGiB: number;
  contextLength: number;
  engines: Record<string, { model: string; modelRevision?: string; toolCallParser?: string; reasoningParser?: string }>;
  testedOn: string[];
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

  it('agrees with model-engines/models.yaml', () => {
    const file = path.join(REPO_ROOT, 'model-engines', 'models.yaml');
    const { models } = YAML.parse(fs.readFileSync(file, 'utf8')) as { models: Preset[] };
    for (const preset of models) {
      const spec = specs.get(preset.id);
      assert.ok(spec, `models/${preset.id}/model.yaml is missing`);
      assert.equal(spec.license, preset.licence);
      const weights = spec.weights?.[0];
      assert.ok(weights, preset.id);
      assert.equal(weights.downloadGB, preset.downloadGB);
      for (const settings of Object.values(preset.engines)) {
        assert.equal(weights.huggingFace.repository, settings.model);
        assert.equal(weights.huggingFace.commit, settings.modelRevision);
      }
      assert.deepEqual(Object.keys(weights.engines ?? {}).sort(), [...preset.testedOn].sort(), 'the engines that served it');
      for (const [name, engine] of Object.entries(weights.engines ?? {})) {
        assert.equal(engine.contextTokens, preset.contextLength);
        assert.equal(engine.minAcceleratorMemoryGiB, preset.minGpuMemoryGiB);
        assert.equal(engine.toolCallParser, preset.engines[name]?.toolCallParser);
        assert.equal(engine.reasoningParser, preset.engines[name]?.reasoningParser);
      }
    }
  });
});
