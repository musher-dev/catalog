/**
 * The engines behind "Run a model", under `model-engines/templates/`.
 *
 * Each item is the Blueprint the platform runs, hidden, for a model an
 * organization runs for itself. The platform answers its parameters and calls it
 * through the model gateway, so what those two rely on is held here; every other
 * suite holds these items to what any item is held to.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import YAML from 'yaml';

import { discoverItems, isRecord } from './lib/catalog.ts';
import { MUSHER_AGENTS_DIR, MUSHER_ENGINES_DIR, REPO_ROOT, STOREFRONT_DIRS } from './lib/paths.ts';

const PREFIX = 'musher-engine-';
const SLUG = /^musher-engine-[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** What the platform answers on every engine. */
const PARAMETERS = ['model', 'contextLength', 'hfToken', 'apiKey'] as const;
/** What only some engines take; a model may set one only for an engine that has it. */
const OPTIONAL_SETTINGS = ['modelRevision', 'toolCallParser', 'reasoningParser'] as const;

/**
 * An engine that leaves something under /v1 without a key opens only the paths
 * the gateway calls. SGLang checks no key on a websocket, and /v1/realtime is one.
 */
const EXEMPT_PATHS: Record<string, string[]> = {
  'musher-engine-sglang': ['/v1/chat/completions', '/v1/embeddings', '/v1/models'],
};

/**
 * The path that answers 200 only once an engine has loaded its model. A person
 * pays for a model they deployed from its first healthy moment, so an engine that
 * is up but still loading must not read as healthy (platform-api#3175). A new
 * engine is added here only after its server's code was read:
 *
 * - vLLM listens only once the model is loaded and compiled;
 * - SGLang and llama-server answer 503 until it is.
 */
const LOADED_PATH: Record<string, string> = {
  'musher-engine-llama-cpp': '/health',
  'musher-engine-sglang': '/health',
  'musher-engine-vllm': '/health',
};

const get = (value: unknown, ...keys: string[]): unknown =>
  keys.reduce<unknown>((acc, key) => (isRecord(acc) ? acc[key] : undefined), value);
const read = (file: string | null): unknown =>
  file === null ? undefined : YAML.parse(fs.readFileSync(file, 'utf8'));

const engines = discoverItems(MUSHER_ENGINES_DIR);
const others = [...discoverItems(STOREFRONT_DIRS), ...discoverItems(MUSHER_AGENTS_DIR)];
const engineSlugs = new Set(engines.map((item) => item.slug));

describe('listings kept for running a model', () => {
  it(`leaves the ${PREFIX} prefix to model-engines/templates/`, () => {
    const taken = others.filter((item) => item.slug.startsWith(PREFIX)).map((item) => item.label);
    assert.deepEqual(taken, []);
  });

  it('is never named as an alternative', () => {
    const links = [...others, ...engines].flatMap((item) => {
      const alternatives = get(read(item.listingPath), 'spec', 'alternatives');
      return (Array.isArray(alternatives) ? alternatives : [])
        .map((alternative) => get(alternative, 'listingRef'))
        .filter((ref) => typeof ref === 'string' && engineSlugs.has(ref))
        .map((ref) => `${item.label} -> ${String(ref)}`);
    });
    assert.deepEqual(links, []);
  });
});

for (const item of engines) {
  describe(item.label, () => {
    const listing = read(item.listingPath);
    const blueprint = read(item.blueprintPath);
    const node = get(blueprint, 'spec', 'nodes', 'engine');
    const component = read(path.join(item.root, String(get(node, 'componentRef'))));

    it(`is named ${PREFIX}<engine>`, () => {
      assert.match(item.slug, SLUG);
    });

    it('is a BLUEPRINT listing that is part of no agent', () => {
      assert.equal(get(listing, 'spec', 'itemType'), 'BLUEPRINT');
      assert.equal(get(listing, 'spec', 'agentParts'), undefined);
    });

    it('is one node on one NVIDIA GPU', () => {
      assert.deepEqual(Object.keys(get(blueprint, 'spec', 'nodes') as object), ['engine']);
      assert.match(String(get(node, 'compute', 'profile')), /^gpu\./);
      assert.deepEqual(get(node, 'compute', 'placement', 'acceleratorRuntimes'), ['cuda']);
    });

    for (const name of PARAMETERS) {
      it(`takes ${name} and passes it to the engine's ${name}`, () => {
        assert.ok(isRecord(get(blueprint, 'spec', 'parameters', name)));
        assert.equal(get(node, 'bindings', name, 'parameter'), name);
      });
    }

    it('reads as healthy only once its model has loaded', () => {
      const health =
        get(component, 'spec', 'workload', 'health') ?? get(component, 'spec', 'health');
      for (const probe of ['startup', 'readiness']) {
        assert.equal(get(health, probe, 'http', 'path'), LOADED_PATH[item.slug], probe);
        // Left out, only a 2xx or 3xx counts: a 503 while it loads never does.
        assert.equal(get(health, probe, 'http', 'expectedStatuses'), undefined, probe);
      }
    });

    it('lets only what the gateway calls past the sign-in, behind a key it generates', () => {
      assert.equal(get(node, 'exposure', 'primary', 'access'), 'RESTRICTED');
      assert.deepEqual(get(node, 'exposure', 'primary', 'accessExemptions'), ['PATHS']);
      assert.deepEqual(
        get(component, 'spec', 'workload', 'endpoints', 'primary', 'exemptibleRequests', 'paths') ??
          get(component, 'spec', 'endpoints', 'primary', 'exemptibleRequests', 'paths'),
        EXEMPT_PATHS[item.slug] ?? ['/v1'],
      );
      assert.ok(isRecord(get(blueprint, 'spec', 'parameters', 'apiKey', 'generator')));
      const key = get(component, 'spec', 'contract', 'inputs', 'apiKey');
      assert.equal(get(key, 'required'), true);
      assert.equal(get(key, 'sensitive'), true);
      assert.ok(Number(get(key, 'schema', 'minLength')) >= 16);
    });
  });
}

describe('model-engines/models.yaml', () => {
  const models = get(read(path.join(REPO_ROOT, 'model-engines/models.yaml')), 'models') as unknown[];
  const inputsOf = (engine: string): unknown => {
    const item = engines.find((candidate) => candidate.slug === `${PREFIX}${engine}`);
    return item && get(read(item.blueprintPath), 'spec', 'parameters');
  };

  it('names each model once', () => {
    const ids = models.map((model) => get(model, 'id'));
    assert.equal(new Set(ids).size, ids.length);
  });

  for (const model of models) {
    it(`${String(get(model, 'id'))} says what a person and each engine need`, () => {
      for (const field of ['name', 'author', 'licence', 'goodFor']) {
        assert.equal(typeof get(model, field), 'string', field);
      }
      const download = Number(get(model, 'downloadGB'));
      assert.ok(download > 0 && download < Number(get(model, 'minGpuMemoryGiB')), 'the weights fit the card');
      assert.ok(Number(get(model, 'contextLength')) >= 1024);

      const settings = get(model, 'engines');
      assert.ok(isRecord(settings) && 'vllm' in settings, 'vLLM, the default, can serve it');
      for (const [engine, values] of Object.entries(settings)) {
        const inputs = inputsOf(engine);
        assert.ok(isRecord(inputs), `${engine} is no engine here`);
        for (const key of Object.keys(values as object)) {
          assert.ok(['model', ...OPTIONAL_SETTINGS].includes(key as never) && key in inputs, `${engine} takes no ${key}`);
        }
        const revision = get(values, 'modelRevision');
        if (revision !== undefined) assert.match(String(revision), /^[0-9a-f]{40}$/, 'a commit, so nothing moves by itself');
      }
      for (const engine of get(model, 'testedOn') as string[]) assert.ok(engine in settings);
    });
  }
});
