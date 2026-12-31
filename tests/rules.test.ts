/**
 * The rules, exercised against deliberately broken items.
 *
 * A suite that passes on a clean corpus proves nothing on its own — it passes
 * just as readily when a rule is silently unreachable. Each case here breaks one
 * thing in a synthetic item and asserts the normative diagnostic fires, so the
 * checks that guard `listings/` are themselves guarded.
 *
 * These are not conformance fixtures. `musher-dev/specifications` publishes
 * those, and its corpora are the authority on what an implementation must
 * report; these cases pin the subset this repository enforces.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import YAML from 'yaml';

import { loadItemDocuments, readItem } from './lib/catalog.ts';
import { KIND_OF, formatAjvErrors, validatorFor, type Family } from './lib/spec-schemas.ts';
import { contextForItem, runSemanticChecks, scanReferences, type Diagnostic } from './lib/semantic.ts';
import { imageDimensions, isCommandWrapper, isURLSafePattern, runPolicyChecks } from './lib/policy.ts';

const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'musher-catalog-rules-'));
after(() => fs.rmSync(workspace, { recursive: true, force: true }));

/* ----------------------------------------------------------------- builder */

type Doc = Record<string, unknown>;

const listing = (over: Doc = {}): Doc => ({
  specVersion: 'v2',
  kind: 'LISTING',
  metadata: { slug: 'acme-wiki' },
  spec: {
    itemType: 'BLUEPRINT',
    displayName: 'Acme Wiki',
    summary: 'A wiki',
    overview: 'Long-form copy.',
    category: 'DEVELOPER_TOOLS',
    lifecycleStage: 'STABLE',
    ...(over['spec'] as Doc),
  },
  ...Object.fromEntries(Object.entries(over).filter(([key]) => key !== 'spec')),
});

/**
 * One node, deploying `components/web.yaml`. The default carries `exposure`
 * because the default component carries a readiness probe: the two belong
 * together, and separating them would make the happy path of COMP-EP-003
 * unreachable.
 */
const node = (over: Doc = {}): Doc => ({
  componentRef: './components/web.yaml',
  compute: { profile: 'general.standard.small' },
  exposure: { primary: 'PUBLIC' },
  bindings: {},
  ...over,
});

const blueprint = (over: Doc = {}): Doc => ({
  specVersion: 'v2',
  kind: 'BLUEPRINT',
  metadata: { slug: 'acme-wiki', revision: 1, description: 'Synthetic rules fixture blueprint.' },
  spec: {
    nodes: { web: node() },
    parameters: {},
    ...(over['spec'] as Doc),
  },
  ...Object.fromEntries(Object.entries(over).filter(([key]) => key !== 'spec')),
});

const component = (over: Doc = {}): Doc => ({
  specVersion: 'v2',
  kind: 'COMPONENT',
  metadata: { revision: 1, description: 'Synthetic rules fixture component.' },
  spec: {
    type: 'SERVICE',
    workload: {
      source: { image: 'ghcr.io/acme/web:1.2.3' },
      endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } },
      health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
    },
    contract: { inputs: {}, outputs: {} },
    ...(over['spec'] as Doc),
  },
  ...Object.fromEntries(Object.entries(over).filter(([key]) => key !== 'spec')),
});

/** The default component, with a different image — the image-pinning fixtures. */
const withImage = (image: string): Doc =>
  component({ spec: { type: 'SERVICE', workload: { source: { image }, endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } }, health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } } }, contract: { inputs: {}, outputs: {} } } });

/** One input of a workload component, with the two fields every input needs. */
const input = (over: Doc = {}): Doc => ({
  description: 'Synthetic rules fixture input.',
  schema: { type: 'string' },
  target: { envVar: 'VALUE' },
  ...over,
});

/**
 * A node this platform does not run — component spec §5.6, after the spec's
 * external-endpoint example. No `workload`, no `target` on any input, and a
 * non-empty `outputs`: an EXTERNAL component exists to publish values.
 */
const externalDatabase = (over: Doc = {}): Doc => ({
  specVersion: 'v2',
  kind: 'COMPONENT',
  metadata: { revision: 1, description: 'Synthetic rules fixture external component.' },
  spec: {
    type: 'EXTERNAL',
    contract: {
      inputs: {
        host: { description: 'Hostname of the managed database server.', schema: { type: 'string' }, presentationHint: 'HOSTNAME' },
      },
      outputs: {
        host: { description: 'Hostname a client connects to.', schema: { type: 'string' }, from: { input: 'host' } },
      },
      ...(over['contract'] as Doc),
    },
  },
});

/**
 * The EXTERNAL node a language model enters through — component spec §6.4,
 * after ADR 0033. One connection input, and three outputs handing its members
 * to whatever wires to them. `apiKey` is sensitive because the member is.
 */
const llmProvider = (over: Doc = {}): Doc => ({
  specVersion: 'v2',
  kind: 'COMPONENT',
  metadata: { revision: 1, description: 'Synthetic rules fixture connection provider.' },
  spec: {
    type: 'EXTERNAL',
    contract: {
      inputs: {
        llm: {
          description: 'Language-model connection this node stands for.',
          connection: { protocol: 'OPENAI_CHAT_COMPLETIONS', capabilities: ['STREAMING'] },
        },
      },
      outputs: {
        baseURL: { description: 'Base URL of the API.', schema: { type: 'string' }, from: { input: 'llm', member: 'baseURL' } },
        apiKey: { description: 'Credential for the API.', schema: { type: 'string' }, sensitive: true, from: { input: 'llm', member: 'apiKey' } },
        model: { description: 'Model the API answers with.', schema: { type: 'string' }, from: { input: 'llm', member: 'model' } },
      },
      ...(over['contract'] as Doc),
    },
  },
});

/**
 * The workload that calls the model. After ADR 0033 it holds three ordinary
 * value inputs and cannot demand a protocol: the external node declares that,
 * and the blueprint wires the two together.
 */
const llmConsumer = (inputs: Doc = {}): Doc => ({
  specVersion: 'v2',
  kind: 'COMPONENT',
  metadata: { revision: 1, description: 'Synthetic rules fixture connection consumer.' },
  spec: {
    type: 'WORKER',
    workload: { source: { image: 'ghcr.io/acme/worker:1.2.3' } },
    contract: {
      inputs: {
        llmBaseURL: input({ description: 'Base URL of the chat-completions API.', target: { envVar: 'OPENAI_API_BASE_URL' } }),
        llmAPIKey: input({ description: 'Bearer credential for the API above.', sensitive: true, target: { envVar: 'OPENAI_API_KEY' } }),
        llmModel: input({ description: 'Model the service selects.', target: { envVar: 'OPENAI_MODEL' } }),
        ...inputs,
      },
      outputs: {},
    },
  },
});

let caseCounter = 0;

type Fixture = {
  slug?: string;
  listing?: Doc | null;
  blueprint?: Doc | null;
  components?: Record<string, Doc>;
  /** Media files to create, by item-relative path. */
  media?: string[];
  /** Media files to create at a given size in bytes, by item-relative path. */
  sizedMedia?: Record<string, number>;
  /** Files to write verbatim, by item-relative path. */
  raw?: Record<string, string>;
  /** Binary files to write, by item-relative path. */
  bytes?: Record<string, Buffer>;
};

function build(fixture: Fixture): string {
  const slug = fixture.slug ?? 'acme-wiki';
  const root = path.join(workspace, `case-${caseCounter++}`, slug);
  fs.mkdirSync(root, { recursive: true });

  const write = (relative: string, document: Doc) => {
    const target = path.join(root, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, YAML.stringify(document));
  };

  if (fixture.listing !== null) write('listing.yaml', fixture.listing ?? listing());
  if (fixture.blueprint !== null) write('blueprint.yaml', fixture.blueprint ?? blueprint());
  for (const [name, document] of Object.entries(fixture.components ?? { 'components/web.yaml': component() })) {
    write(name, document);
  }
  for (const relative of fixture.media ?? []) {
    const target = path.join(root, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, '');
  }
  for (const [relative, bytes] of Object.entries(fixture.sizedMedia ?? {})) {
    const target = path.join(root, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, Buffer.alloc(bytes));
  }
  for (const [relative, text] of Object.entries(fixture.raw ?? {})) {
    const target = path.join(root, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
  for (const [relative, data] of Object.entries(fixture.bytes ?? {})) {
    const target = path.join(root, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  }

  return root;
}

async function diagnose(root: string): Promise<Diagnostic[]> {
  return runSemanticChecks(await contextForItem(readItem(root)));
}

async function assertReports(fixture: Fixture, code: string): Promise<void> {
  const diagnostics = await diagnose(build(fixture));
  assert.ok(
    diagnostics.some((diagnostic) => diagnostic.code === code),
    `expected ${code}, got ${diagnostics.map((d) => `${d.code} (${d.where})`).join('; ') || 'no diagnostics'}`,
  );
}

/**
 * Every code the item reports, and no other. `assertReports` tolerates extras,
 * which is right for a case proving one rule fires — but a rule whose content
 * is "this code, and nothing else" needs the stronger assertion.
 */
async function assertReportsExactly(fixture: Fixture, codes: string[]): Promise<void> {
  const diagnostics = await diagnose(build(fixture));
  assert.deepEqual(
    [...new Set(diagnostics.map((d) => d.code))].sort(),
    [...codes].sort(),
    diagnostics.map((d) => `${d.code} (${d.where})`).join('; ') || 'no diagnostics',
  );
}

async function assertClean(fixture: Fixture): Promise<void> {
  const diagnostics = await diagnose(build(fixture));
  assert.deepEqual(
    diagnostics.map((d) => `${d.code} at ${d.where}: ${d.message}`),
    [],
  );
}

/**
 * Every document in a built item against its family's vendored schema. A clean
 * semantic case built on a document the structural phase would reject proves
 * nothing, because a real implementation never reaches `semantic` with it.
 */
async function assertStructurallyValid(root: string): Promise<void> {
  const documents = await loadItemDocuments(readItem(root));
  const all: [Family, (typeof documents)['listing']][] = [
    ['listing', documents.listing],
    ['blueprint', documents.blueprint],
    ...[...documents.components.values()].map((doc) => ['component', doc] as [Family, typeof doc]),
  ];

  for (const [family, document] of all) {
    if (!document) continue;
    assert.ok(document.value);
    assert.equal(document.value['kind'], KIND_OF[family]);
    const validate = await validatorFor(family);
    assert.ok(validate(document.value), `${document.label}:\n${formatAjvErrors(validate.errors)}`);
  }
}

/* ------------------------------------------------------------------- cases */

describe('a well-formed item', () => {
  it('reports nothing', async () => {
    await assertClean({});
  });

  it('validates structurally against all three vendored schemas', async () => {
    // The baseline the broken cases are mutations of must itself be a real item,
    // or a case could "pass" by tripping a rule the mutation never touched.
    await assertStructurallyValid(build({ media: ['media/icon.png'], listing: listing({ spec: { icon: 'media/icon.png' } }) }));
  });
});

describe('identity — blueprint §3, listing §3', () => {
  it('ERR_SLUG_MISMATCH when metadata.slug disagrees with the directory name', async () => {
    await assertReports({ blueprint: blueprint({ metadata: { slug: 'other', revision: 1 } }) }, 'ERR_SLUG_MISMATCH');
  });
});

describe('item type — listing §3, LIST-ITEM-001', () => {
  const componentItem = { blueprint: null, listing: listing({ spec: { itemType: 'COMPONENT' } }) };

  it('ERR_ITEM_TYPE_MISMATCH when a BLUEPRINT listing sits in an item holding no blueprint', async () => {
    // spec listing conformance semantic/015: a composition nobody can install.
    await assertReports({ blueprint: null }, 'ERR_ITEM_TYPE_MISMATCH');
  });

  it('ERR_ITEM_TYPE_MISMATCH when a COMPONENT listing sits beside a blueprint', async () => {
    // spec listing conformance semantic/016.
    await assertReports({ listing: listing({ spec: { itemType: 'COMPONENT' } }) }, 'ERR_ITEM_TYPE_MISMATCH');
  });

  it('accepts a COMPONENT item holding no blueprint', async () => {
    await assertClean(componentItem);
  });

  it('the accepted COMPONENT item is a real item', async () => {
    await assertStructurallyValid(build(componentItem));
  });

  it('ERR_COMPONENT_COUNT when a COMPONENT item holds two component documents — LIST-ITEM-002', async () => {
    await assertReports(
      { ...componentItem, components: { 'components/web.yaml': component(), 'components/worker.yaml': component() } },
      'ERR_COMPONENT_COUNT',
    );
  });

  it('ERR_COMPONENT_COUNT when a COMPONENT item holds none — LIST-ITEM-002', async () => {
    await assertReports({ ...componentItem, components: {} }, 'ERR_COMPONENT_COUNT');
  });

  it('counts only component documents, not every YAML file — LIST-ITEM-002', async () => {
    await assertReportsExactly(
      { ...componentItem, components: { 'components/web.yaml': component(), 'components/notes.yaml': { kind: 'NOTES' } } },
      [],
    );
  });
});

describe('item files — core §4.1, CORE-ITEM-002', () => {
  it('ERR_INVALID_YAML when a YAML file of the item does not parse', async () => {
    await assertReports({ raw: { 'components/broken.yaml': 'key: [unclosed\n' } }, 'ERR_INVALID_YAML');
  });

  it('reads no YAML file under media/', async () => {
    await assertClean({ raw: { 'media/broken.yaml': 'key: [unclosed\n' } });
  });
});

describe('component references — blueprint §4.1', () => {
  it('ERR_COMPONENT_NOT_FOUND when a reference names no document', async () => {
    await assertReports(
      { blueprint: blueprint({ spec: { nodes: { web: node({ componentRef: './components/missing.yaml' }) } } }) },
      'ERR_COMPONENT_NOT_FOUND',
    );
  });

  it('ERR_REFERENCE_ESCAPE when a reference resolves outside the item root', async () => {
    await assertReports(
      { blueprint: blueprint({ spec: { nodes: { web: node({ componentRef: '../shared/web.yaml' }) } } }) },
      'ERR_REFERENCE_ESCAPE',
    );
  });

  it('ERR_UNREFERENCED_COMPONENT when a document sits beside the one in use', async () => {
    await assertReports(
      { components: { 'components/web.yaml': component(), 'components/web-legacy.yaml': component() } },
      'ERR_UNREFERENCED_COMPONENT',
    );
  });

  it('ERR_INVALID_DEPENDENCY when the referenced document is not a valid component — blueprint §10', async () => {
    // Broken with an unknown field rather than a missing one. This case cares
    // only that a referenced document failing its own schema is reported here,
    // so it wants a violation that stays structural: component v1.3.0 turned
    // eight missing-field rules into publication obligations, and this fixture
    // used to delete a SERVICE's `workload`, which that release made valid.
    // Envelope closure cannot move the same way — an unknown field is one the
    // schema has no meaning for, whoever validates it.
    const broken = component({ notAField: true });
    await assertReports({ components: { 'components/web.yaml': broken } }, 'ERR_INVALID_DEPENDENCY');
  });

  // BP-REF-003, blueprint v1.5.0. A component may be stored unfinished and still
  // validate, but a node deploys it as it will run, so the publication
  // obligations component v1.3.0 made `capability` come back as this code.
  it('ERR_INVALID_DEPENDENCY when a node deploys a component with no workload — BP-REF-003', async () => {
    const unfinished = component();
    delete (unfinished['spec'] as Doc)['workload'];
    await assertReports(
      {
        blueprint: blueprint({ spec: { nodes: { web: node({ exposure: {} }) } } }),
        components: { 'components/web.yaml': unfinished },
      },
      'ERR_INVALID_DEPENDENCY',
    );
  });

  it('ERR_INVALID_DEPENDENCY when a node deploys a component with an undescribed input — BP-REF-003', async () => {
    const undescribed = component({
      spec: {
        type: 'SERVICE',
        workload: (component()['spec'] as Doc)['workload'],
        contract: { inputs: { title: { schema: { type: 'string' }, default: 'Wiki', target: { envVar: 'TITLE' } } }, outputs: {} },
      },
    });
    await assertReports({ components: { 'components/web.yaml': undescribed } }, 'ERR_INVALID_DEPENDENCY');
  });

  it('finds a component document outside components/, which the spec permits', async () => {
    // The local form imposes no directory layout: ./component-web.yaml and
    // ./components/web.yaml are equally valid.
    await assertClean({
      blueprint: blueprint({ spec: { nodes: { web: node({ componentRef: './component-web.yaml' }) } } }),
      components: { 'component-web.yaml': component() },
    });
  });
});

describe('media — listing §5', () => {
  it('ERR_MEDIA_NOT_FOUND when a declared path names no file', async () => {
    await assertReports({ listing: listing({ spec: { icon: 'media/icon.png' } }) }, 'ERR_MEDIA_NOT_FOUND');
  });

  it('ERR_DUPLICATE_MEDIA_PATH when one screenshot is declared twice', async () => {
    await assertReports(
      {
        media: ['media/overview.png'],
        listing: listing({
          spec: { screenshots: [{ file: 'media/overview.png' }, { file: 'media/overview.png' }] },
        }),
      },
      'ERR_DUPLICATE_MEDIA_PATH',
    );
  });

  it('accepts two screenshots sharing a basename under different directories', async () => {
    // LIST-MEDIA-003 keys on the whole item-relative path, so these are two
    // gallery entries rather than one collision.
    await assertClean({
      media: ['media/desktop/overview.png', 'media/mobile/overview.png'],
      listing: listing({
        spec: { screenshots: [{ file: 'media/desktop/overview.png' }, { file: 'media/mobile/overview.png' }] },
      }),
    });
  });

  it('accepts an icon that exists', async () => {
    await assertClean({ media: ['media/icon.png'], listing: listing({ spec: { icon: 'media/icon.png' } }) });
  });

  it('ERR_MEDIA_TOO_LARGE when the icon is over 1 MiB, and not at it — LIST-MEDIA-004', async () => {
    const icon = (bytes: number): Fixture => ({ sizedMedia: { 'media/icon.png': bytes }, listing: listing({ spec: { icon: 'media/icon.png' } }) });
    await assertReports(icon(1024 * 1024 + 1), 'ERR_MEDIA_TOO_LARGE');
    await assertClean(icon(1024 * 1024));
  });

  it('ERR_MEDIA_TOO_LARGE when a screenshot is over 5 MiB, and not an icon-sized one — LIST-MEDIA-004', async () => {
    const shot = (bytes: number): Fixture => ({
      sizedMedia: { 'media/shot.png': bytes },
      listing: listing({ spec: { screenshots: [{ file: 'media/shot.png' }] } }),
    });
    await assertReports(shot(5 * 1024 * 1024 + 1), 'ERR_MEDIA_TOO_LARGE');
    await assertClean(shot(2 * 1024 * 1024));
  });

  it('ERR_MEDIA_TOO_LARGE for an overview image over 5 MiB — LIST-MEDIA-004', async () => {
    await assertReports(
      { sizedMedia: { 'media/shot.png': 5 * 1024 * 1024 + 1 }, listing: listing({ spec: { overview: '![shot](media/shot.png)' } }) },
      'ERR_MEDIA_TOO_LARGE',
    );
  });

  it('ERR_PATH_ESCAPE when the icon is a dangling symlink pointing outside the item — LIST-MEDIA-002', async () => {
    // The target need not exist: containment is a property of where the link
    // points, not of whether anything is there (conformance listing 004).
    const root = build({ listing: listing({ spec: { icon: 'media/icon.png' } }) });
    fs.mkdirSync(path.join(root, 'media'), { recursive: true });
    fs.symlinkSync('../../../secrets.png', path.join(root, 'media', 'icon.png'));
    const diagnostics = await diagnose(root);
    assert.ok(
      diagnostics.some((diagnostic) => diagnostic.code === 'ERR_PATH_ESCAPE'),
      `expected ERR_PATH_ESCAPE, got ${diagnostics.map((d) => d.code).join(', ') || 'no diagnostics'}`,
    );
  });
});

describe('workload contract — component §5.3, §5.5, §5.7', () => {
  const withWorkload = (workload: Doc, inputs: Doc = {}): Doc =>
    component({
      spec: {
        type: 'SERVICE',
        workload: {
          source: { image: 'ghcr.io/acme/web:1.2.3' },
          endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } },
          health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
          ...workload,
        },
        contract: { inputs, outputs: {} },
      },
    });

  const job = (cron: string): Doc =>
    component({
      spec: {
        type: 'JOB',
        workload: { source: { image: 'ghcr.io/acme/backup:1.2.3' }, command: ['/bin/backup'], schedule: { cron } },
        contract: { inputs: {}, outputs: {} },
      },
    });

  it('ERR_CONFLICTING_ENV_VAR when two inputs target one name — COMP-ENVVAR-002', async () => {
    await assertReports(
      {
        components: {
          'components/web.yaml': withWorkload({}, {
            first: input({ required: false, target: { envVar: 'VALUE' } }),
            second: input({ required: false, target: { envVar: 'VALUE' } }),
          }),
        },
      },
      'ERR_CONFLICTING_ENV_VAR',
    );
  });

  it('ERR_INVALID_MOUNT when one volume mounts inside another — §5.5', async () => {
    await assertReports(
      {
        blueprint: blueprint({ spec: { nodes: { web: node({ volumes: { data: { sizeGiB: 1 }, nested: { sizeGiB: 1 } } }) } } }),
        components: {
          'components/web.yaml': withWorkload({
            volumes: { data: { mountPath: '/data', minSizeGiB: 1 }, nested: { mountPath: '/data/cache', minSizeGiB: 1 } },
          }),
        },
      },
      'ERR_INVALID_MOUNT',
    );
  });

  it('ERR_INVALID_MOUNT when a mount path is not canonical — §5.5', async () => {
    await assertReports(
      {
        blueprint: blueprint({ spec: { nodes: { web: node({ volumes: { data: { sizeGiB: 1 } } }) } } }),
        components: { 'components/web.yaml': withWorkload({ volumes: { data: { mountPath: '/var/lib/../data/', minSizeGiB: 1 } } }) },
      },
      'ERR_INVALID_MOUNT',
    );
  });

  it('accepts sibling mounts sharing a name prefix — §5.5', async () => {
    await assertClean({
      blueprint: blueprint({ spec: { nodes: { web: node({ volumes: { data: { sizeGiB: 1 }, other: { sizeGiB: 1 } } }) } } }),
      components: {
        'components/web.yaml': withWorkload({
          volumes: { data: { mountPath: '/data', minSizeGiB: 1 }, other: { mountPath: '/database', minSizeGiB: 1 } },
        }),
      },
    });
  });

  for (const cron of ['99 * * * *', '* * * JAN *', '* * * * 7', '* * 5-1 * *', '*/0 * * * *']) {
    it(`ERR_INVALID_SCHEDULE for ${JSON.stringify(cron)} — COMP-JOB-002`, async () => {
      await assertReports(
        { blueprint: blueprint({ spec: { nodes: { web: node({ exposure: {} }) } } }), components: { 'components/web.yaml': job(cron) } },
        'ERR_INVALID_SCHEDULE',
      );
    });
  }

  it('accepts lists, ranges and steps — COMP-JOB-002', async () => {
    await assertClean({
      blueprint: blueprint({ spec: { nodes: { web: node({ exposure: {} }) } } }),
      components: { 'components/web.yaml': job('*/15 9-17  1,15 1-12/3\t1-5') },
    });
  });
});

describe('build recipe and inputs nothing reads — component §5.1, §6.1', () => {
  /** A SERVICE built from git, whose build reads `secrets`, with `inputs` declared. */
  const built = (build: Doc, inputs: Doc): Doc =>
    component({
      spec: {
        type: 'SERVICE',
        workload: {
          source: { git: { repositoryURL: 'https://github.com/acme/web', ref: { branch: 'main' } } },
          build: { context: 'services/web', dockerfile: 'Dockerfile', ...build },
          endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } },
          health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
        },
        contract: { inputs, outputs: {} },
      },
    });
  const npmToken = (over: Doc = {}): Doc => {
    const { target: _target, ...untargeted } = input({ description: 'Registry token the build presents.', sensitive: true, required: true, ...over });
    return untargeted;
  };

  it('accepts a build secret reading a required sensitive input with no target — and it is a real item', async () => {
    const fixture = { components: { 'components/web.yaml': built({ secrets: { NPM_TOKEN: { input: 'npmToken' } } }, { npmToken: npmToken() }) }, blueprint: blueprint({ spec: { parameters: { npmToken: { generator: {} } }, nodes: { web: node({ bindings: { npmToken: { parameter: 'npmToken' } } }) } } }) };
    await assertClean(fixture);
    await assertStructurallyValid(build(fixture));
  });

  it('ERR_UNKNOWN_INPUT when a build secret names no input — COMP-BUILD-004', async () => {
    await assertReports({ components: { 'components/web.yaml': built({ secrets: { NPM_TOKEN: { input: 'missing' } } }, {}) } }, 'ERR_UNKNOWN_INPUT');
  });

  it('ERR_INPUT_NOT_GUARANTEED when a build secret reads an optional input with no default — COMP-BUILD-004', async () => {
    await assertReports(
      { components: { 'components/web.yaml': built({ secrets: { NPM_TOKEN: { input: 'npmToken' } } }, { npmToken: npmToken({ required: false }) }) } },
      'ERR_INPUT_NOT_GUARANTEED',
    );
  });

  it('ERR_CONFLICTING_ENV_VAR when a build secret ID is also a build argument — COMP-BUILD-004', async () => {
    await assertReports(
      {
        components: {
          'components/web.yaml': built({ arguments: { NPM_TOKEN: 'x' }, secrets: { NPM_TOKEN: { input: 'npmToken' } } }, { npmToken: npmToken() }),
        },
      },
      'ERR_CONFLICTING_ENV_VAR',
    );
  });

  it('ERR_UNUSED_INPUT when an input has no target and nothing reads it — COMP-INPUT-001', async () => {
    await assertReports({ components: { 'components/web.yaml': built({}, { npmToken: npmToken({ sensitive: false, required: false }) }) } }, 'ERR_UNUSED_INPUT');
  });
});

describe('the overview Markdown profile — listing §4.1', () => {
  it('ERR_RAW_HTML for an inline element', async () => {
    await assertReports({ listing: listing({ spec: { overview: 'Press <b>go</b>.' } }) }, 'ERR_RAW_HTML');
  });

  it('ERR_RAW_HTML for an HTML block', async () => {
    await assertReports({ listing: listing({ spec: { overview: '<div>hello</div>\n' } }) }, 'ERR_RAW_HTML');
  });

  it('permits angle brackets inside a code fence', async () => {
    // A lexical rule would reject the authors writing honest documentation,
    // which is most of them.
    await assertClean({ listing: listing({ spec: { overview: 'Set it up:\n\n```html\n<script src="x"></script>\n```\n' } }) });
  });

  it('ERR_DISALLOWED_SCHEME for a javascript: link', async () => {
    await assertReports({ listing: listing({ spec: { overview: '[go](javascript:alert(1))' } }) }, 'ERR_DISALLOWED_SCHEME');
  });

  it('permits https, mailto and a fragment', async () => {
    await assertClean({
      listing: listing({ spec: { overview: '[a](https://x.test) [b](mailto:h@x.test) [c](#usage)\n\n## Usage\n' } }),
    });
  });

  it('ERR_IMAGE_NOT_LOCAL for a remote image', async () => {
    // A remote image discloses every storefront viewer's IP address to a host
    // the listing author chose, on every page view, with no interaction.
    await assertReports(
      { listing: listing({ spec: { overview: '![shot](https://cdn.test/shot.png)' } }) },
      'ERR_IMAGE_NOT_LOCAL',
    );
  });

  it('ERR_MEDIA_NOT_FOUND for a local overview image the item does not ship', async () => {
    await assertReports({ listing: listing({ spec: { overview: '![shot](media/shot.png)' } }) }, 'ERR_MEDIA_NOT_FOUND');
  });

  it('holds gettingStarted to the same profile', async () => {
    await assertReports({ listing: listing({ spec: { gettingStarted: 'Press <b>go</b>.' } }) }, 'ERR_RAW_HTML');
    await assertReports({ listing: listing({ spec: { gettingStarted: '[go](javascript:alert(1))' } }) }, 'ERR_DISALLOWED_SCHEME');
    await assertReports({ listing: listing({ spec: { gettingStarted: '![shot](media/shot.png)' } }) }, 'ERR_MEDIA_NOT_FOUND');
  });

  it('accepts a gettingStarted section — and the accepted listing is a real item', async () => {
    const fixture = { listing: listing({ spec: { gettingStarted: 'Open the deployment URL and sign in.\n' } }) };
    await assertClean(fixture);
    await assertStructurallyValid(build(fixture));
  });
});

describe('image references — COMP-SRC-002', () => {
  // ADR 0033 §3 retired the floating-tag blocklist: an image reference follows
  // Docker, so a bare name means `latest` and every tag is accepted. This is the
  // inverse of the rule this suite used to hold, and it is here so the rule
  // cannot quietly come back — a tag was never a pin, and only a digest
  // identifies content.
  for (const ref of ['ghcr.io/acme/web:latest', 'ghcr.io/acme/web:main', 'nginx', 'localhost:5000/nginx']) {
    it(`accepts ${ref}`, async () => {
      await assertClean({ components: { 'components/web.yaml': withImage(ref) } });
    });
  }
});

describe('endpoints — component §5.2, §5.4; blueprint §4.3', () => {
  const workloadWith = (endpoints: Doc, health: Doc = {}, contract?: Doc, type = 'SERVICE'): Doc =>
    component({
      spec: {
        type,
        workload: { source: { image: 'ghcr.io/acme/web:1.2.3' }, endpoints, health },
        contract: contract ?? { inputs: {}, outputs: {} },
      },
    });

  const httpEndpoint = { primary: { targetPort: 8080, protocol: 'HTTP' } };
  const tcpEndpoint = { primary: { targetPort: 5432, protocol: 'TCP' } };
  const readiness = { readiness: { http: { endpoint: 'primary', path: '/healthz' } } };

  it('ERR_UNKNOWN_ENDPOINT when a probe names an endpoint the workload does not declare', async () => {
    await assertReports(
      {
        components: {
          'components/web.yaml': workloadWith(httpEndpoint, { readiness: { http: { endpoint: 'console', path: '/healthz' } } }),
        },
      },
      'ERR_UNKNOWN_ENDPOINT',
    );
  });

  it('ERR_ENDPOINT_NOT_HTTP when a probe names a TCP endpoint', async () => {
    await assertReports(
      {
        blueprint: blueprint({ spec: { nodes: { web: node({ exposure: {} }) } } }),
        components: {
          'components/web.yaml': workloadWith(tcpEndpoint, { readiness: { http: { endpoint: 'primary', path: '/healthz' } } }),
        },
      },
      'ERR_ENDPOINT_NOT_HTTP',
    );
  });

  it('ERR_ENDPOINT_NOT_HTTP when a probe names a WS endpoint', async () => {
    // WS and GRPC publish a URL, so they are HTTP-family for addressing — but
    // neither answers a plain GET, so neither is a probe target.
    await assertReports(
      {
        components: {
          'components/web.yaml': workloadWith(
            { primary: { targetPort: 8080, protocol: 'WS' } },
            { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
          ),
        },
      },
      'ERR_ENDPOINT_NOT_HTTP',
    );
  });

  it('ERR_UNKNOWN_ENDPOINT when an endpoint output names no endpoint', async () => {
    await assertReports(
      {
        components: {
          'components/web.yaml': workloadWith(httpEndpoint, readiness, {
            inputs: {},
            outputs: { address: { description: 'An address.', schema: { type: 'string' }, from: { endpoint: 'console', property: 'privateAddress' } } },
          }),
        },
      },
      'ERR_UNKNOWN_ENDPOINT',
    );
  });

  it('ERR_UNKNOWN_ENDPOINT_PROPERTY when an endpoint output names no property', async () => {
    await assertReports(
      {
        components: {
          'components/web.yaml': workloadWith(httpEndpoint, readiness, {
            inputs: {},
            outputs: { address: { description: 'An address.', schema: { type: 'string' }, from: { endpoint: 'primary', property: 'publicIp' } } },
          }),
        },
      },
      'ERR_UNKNOWN_ENDPOINT_PROPERTY',
    );
  });

  it('ERR_ENDPOINT_NOT_URL_ADDRESSED when publicURL reads a TCP endpoint', async () => {
    await assertReports(
      {
        blueprint: blueprint({ spec: { nodes: { web: node({ exposure: { primary: 'PUBLIC' } }) } } }),
        components: {
          'components/web.yaml': workloadWith(tcpEndpoint, {}, {
            inputs: {},
            outputs: { url: { description: 'A URL.', schema: { type: 'string' }, from: { endpoint: 'primary', property: 'publicURL' } } },
          }),
        },
      },
      'ERR_ENDPOINT_NOT_URL_ADDRESSED',
    );
  });

  it('ERR_ENDPOINT_NOT_PORT_ADDRESSED when publicAddress reads an HTTP endpoint', async () => {
    await assertReports(
      {
        components: {
          'components/web.yaml': workloadWith(httpEndpoint, readiness, {
            inputs: {},
            outputs: { address: { description: 'An address.', schema: { type: 'string' }, from: { endpoint: 'primary', property: 'publicAddress' } } },
          }),
        },
      },
      'ERR_ENDPOINT_NOT_PORT_ADDRESSED',
    );
  });

  it('ERR_ENDPOINT_NOT_PUBLIC when an output reads a public property of an endpoint the node keeps private', async () => {
    await assertReports(
      {
        blueprint: blueprint({ spec: { nodes: { web: node({ exposure: {} }) } } }),
        components: {
          'components/web.yaml': workloadWith(httpEndpoint, readiness, {
            inputs: {},
            outputs: { url: { description: 'A URL.', schema: { type: 'string' }, from: { endpoint: 'primary', property: 'publicURL' } } },
          }),
        },
      },
      'ERR_ENDPOINT_NOT_PUBLIC',
    );
  });

  it('ERR_ENDPOINT_NOT_EXPOSABLE when a WORKER output reads a public property', async () => {
    // COMP-TYPE-003. No node exposes a worker, so no public property of one ever
    // has a value — the component can decide this without a blueprint.
    await assertReports(
      {
        blueprint: blueprint({ spec: { nodes: { web: node({ exposure: {} }) } } }),
        components: {
          'components/web.yaml': workloadWith(httpEndpoint, {}, {
            inputs: {},
            outputs: { url: { description: 'A URL.', schema: { type: 'string' }, from: { endpoint: 'primary', property: 'publicURL' } } },
          }, 'WORKER'),
        },
      },
      'ERR_ENDPOINT_NOT_EXPOSABLE',
    );
  });

  it('accepts an output reading a private property of a private endpoint', async () => {
    await assertClean({
      blueprint: blueprint({ spec: { nodes: { web: node({ exposure: {} }) } } }),
      components: {
        'components/web.yaml': workloadWith(tcpEndpoint, {}, {
          inputs: {},
          outputs: { address: { description: 'An address.', schema: { type: 'string' }, from: { endpoint: 'primary', property: 'privateAddress' } } },
        }),
      },
    });
  });
});

describe('output templates — component §6.2, COMP-PLACEHOLDER-001', () => {
  const withTemplate = (template: string, endpoints: Doc = { primary: { targetPort: 8080, protocol: 'HTTP' } }): Doc =>
    component({
      spec: {
        type: 'SERVICE',
        workload: { source: { image: 'ghcr.io/acme/web:1.2.3' }, endpoints, health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } } },
        contract: {
          inputs: {},
          outputs: { callback: { description: 'A callback URL.', schema: { type: 'string' }, from: { template } } },
        },
      },
    });

  it('reads a placeholder segment with a hyphen, as core v2 permits, and no segment ending in one', () => {
    // Core v2 §5.2: a DNS-label name, such as a node name, is addressable.
    assert.deepEqual(scanReferences('${{ nodes.bootstrap-owner.address }}').references.map((r) => r.path), [['bootstrap-owner', 'address']]);
    assert.deepEqual(scanReferences('${{ nodes.owner-.address }}').malformed, ['${{ nodes.owner-.address }}']);
  });

  it('accepts a template reading one of its own endpoints', async () => {
    await assertClean({ components: { 'components/web.yaml': withTemplate('https://${{ self.endpoints.primary.publicHostname }}/oauth/cb') } });
  });

  it('ERR_UNKNOWN_ENDPOINT for the withdrawn property-first order', async () => {
    // `${{ self.publicHostname.primary }}` is the property-first order v1 does
    // not have. It lands here as an endpoint named `publicHostname`.
    await assertReports(
      { components: { 'components/web.yaml': withTemplate('https://${{ self.publicHostname.primary }}/cb') } },
      'ERR_UNKNOWN_ENDPOINT',
    );
  });

  it('ERR_UNKNOWN_ENDPOINT when a template names an endpoint the component does not declare', async () => {
    await assertReports(
      { components: { 'components/web.yaml': withTemplate('https://${{ self.endpoints.console.publicHostname }}/cb') } },
      'ERR_UNKNOWN_ENDPOINT',
    );
  });

  it('ERR_NAMESPACE_NOT_PERMITTED when a template reads a namespace other than self', async () => {
    await assertReports(
      { components: { 'components/web.yaml': withTemplate('https://${{ variables.cloud.region }}/cb') } },
      'ERR_NAMESPACE_NOT_PERMITTED',
    );
  });

  it('ERR_UNKNOWN_PLACEHOLDER_NAMESPACE for the withdrawn config namespace', async () => {
    await assertReports(
      { components: { 'components/web.yaml': withTemplate('https://${{ config.llm.baseURL }}/cb') } },
      'ERR_UNKNOWN_PLACEHOLDER_NAMESPACE',
    );
  });

  it('ERR_MALFORMED_PLACEHOLDER when an unescaped ${{ begins no reference — CORE-PLACEHOLDER-001', async () => {
    await assertReports({ components: { 'components/web.yaml': withTemplate('https://${{ nope /cb') } }, 'ERR_MALFORMED_PLACEHOLDER');
  });

  it('reads $${{ as a single escape rather than a reference', async () => {
    await assertClean({ components: { 'components/web.yaml': withTemplate('literal $${{ self.endpoints.primary.publicHostname }}') } });
  });
});

describe('node compute — blueprint §4.3, BP-NODE-001/002', () => {
  it('ERR_COMPUTE_REQUIRED when a node that runs a workload names no compute', async () => {
    await assertReports(
      { blueprint: blueprint({ spec: { nodes: { web: { componentRef: './components/web.yaml', exposure: { primary: 'PUBLIC' }, bindings: {} } } } }) },
      'ERR_COMPUTE_REQUIRED',
    );
  });

  it('ERR_COMPUTE_FORBIDDEN when a node names compute for a component that runs nothing', async () => {
    await assertReports(
      {
        blueprint: blueprint({
          spec: {
            parameters: { host: { ui: { label: 'Host' } } },
            nodes: {
              db: { componentRef: './components/db.yaml', compute: { profile: 'general.standard.small' }, bindings: { host: { parameter: 'host' } } },
              web: node(),
            },
          },
        }),
        components: { 'components/web.yaml': component(), 'components/db.yaml': externalDatabase() },
      },
      'ERR_COMPUTE_FORBIDDEN',
    );
  });

  it('accepts an EXTERNAL node with no compute feeding a workload', async () => {
    await assertClean({
      blueprint: blueprint({
        spec: {
          parameters: { host: { ui: { label: 'Host' } } },
          nodes: {
            db: { componentRef: './components/db.yaml', bindings: { host: { parameter: 'host' } } },
            web: node({ bindings: { dbHost: { node: 'db', output: 'host' } } }),
          },
        },
      }),
      components: {
        'components/web.yaml': component({
          spec: {
            type: 'SERVICE',
            workload: { source: { image: 'ghcr.io/acme/web:1.2.3' }, endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } }, health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } } },
            contract: { inputs: { dbHost: input({ target: { envVar: 'DB_HOST' } }) }, outputs: {} },
          },
        }),
        'components/db.yaml': externalDatabase(),
      },
    });
  });

  it('the accepted composition is a real item', async () => {
    await assertStructurallyValid(
      build({
        blueprint: blueprint({
          spec: {
            parameters: { host: { ui: { label: 'Host' } } },
            nodes: {
              db: { componentRef: './components/db.yaml', bindings: { host: { parameter: 'host' } } },
              web: node(),
            },
          },
        }),
        components: { 'components/web.yaml': component(), 'components/db.yaml': externalDatabase() },
      }),
    );
  });

  it('ERR_UNKNOWN_INPUT when an input output names no input — COMP-OUT-002', async () => {
    await assertReports(
      {
        blueprint: blueprint({ spec: { parameters: { host: { ui: { label: 'Host' } } }, nodes: { db: { componentRef: './components/db.yaml', bindings: { host: { parameter: 'host' } } }, web: node() } } }),
        components: {
          'components/web.yaml': component(),
          'components/db.yaml': externalDatabase({ contract: { inputs: { host: { description: 'A host.', schema: { type: 'string' } } }, outputs: { host: { description: 'A host.', schema: { type: 'string' }, from: { input: 'hostname' } } } } }),
        },
      },
      'ERR_UNKNOWN_INPUT',
    );
  });
});

describe('storage — blueprint §4.3', () => {
  const withVolume = (minSizeGiB = 10): Doc =>
    component({
      spec: {
        type: 'SERVICE',
        workload: {
          source: { image: 'ghcr.io/acme/web:1.2.3' },
          endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } },
          health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
          volumes: { data: { mountPath: '/var/lib/data', minSizeGiB } },
        },
        contract: { inputs: {}, outputs: {} },
      },
    });

  it('ERR_INVALID_VOLUME_ALLOCATION when a declared volume is allocated nothing', async () => {
    await assertReports({ components: { 'components/web.yaml': withVolume() } }, 'ERR_INVALID_VOLUME_ALLOCATION');
  });

  it('ERR_INVALID_VOLUME_ALLOCATION when an allocation names no declared volume', async () => {
    await assertReports(
      {
        blueprint: blueprint({ spec: { nodes: { web: node({ volumes: { data: { sizeGiB: 10 }, cache: { sizeGiB: 1 } } }) } } }),
        components: { 'components/web.yaml': withVolume() },
      },
      'ERR_INVALID_VOLUME_ALLOCATION',
    );
  });

  it('ERR_INVALID_VOLUME_ALLOCATION when an allocation sits below the component minimum', async () => {
    await assertReports(
      {
        blueprint: blueprint({ spec: { nodes: { web: node({ volumes: { data: { sizeGiB: 4 } } }) } } }),
        components: { 'components/web.yaml': withVolume(10) },
      },
      'ERR_INVALID_VOLUME_ALLOCATION',
    );
  });

  it('accepts an allocation at the component minimum', async () => {
    await assertClean({
      blueprint: blueprint({ spec: { nodes: { web: node({ volumes: { data: { sizeGiB: 10 } } }) } } }),
      components: { 'components/web.yaml': withVolume(10) },
    });
  });
});

describe('exposure — blueprint §4.3, COMP-EP-003', () => {
  it('ERR_UNKNOWN_ENDPOINT when exposure names an endpoint the component does not declare', async () => {
    await assertReports({ blueprint: blueprint({ spec: { nodes: { web: node({ exposure: { console: 'PUBLIC' } }) } } }) }, 'ERR_UNKNOWN_ENDPOINT');
  });

  it('ERR_READINESS_REQUIRED when a PUBLIC HTTP endpoint has no readiness probe', async () => {
    await assertReports(
      {
        components: {
          'components/web.yaml': component({
            spec: {
              type: 'SERVICE',
              workload: { source: { image: 'ghcr.io/acme/web:1.2.3' }, endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } } },
              contract: { inputs: {}, outputs: {} },
            },
          }),
        },
      },
      'ERR_READINESS_REQUIRED',
    );
  });

  it('ERR_ENDPOINT_NOT_EXPOSABLE when a WORKER endpoint is exposed PUBLIC', async () => {
    // Rejected even with a readiness probe: a worker is not request-driven, so
    // there is nothing for public traffic to reach.
    await assertReports(
      {
        components: {
          'components/web.yaml': component({
            spec: {
              type: 'WORKER',
              workload: {
                source: { image: 'ghcr.io/acme/web:1.2.3' },
                endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } },
                health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
              },
              contract: { inputs: {}, outputs: {} },
            },
          }),
        },
      },
      'ERR_ENDPOINT_NOT_EXPOSABLE',
    );
  });

  it('accepts a WORKER keeping its endpoint private', async () => {
    await assertClean({
      blueprint: blueprint({ spec: { nodes: { web: node({ exposure: {} }) } } }),
      components: {
        'components/web.yaml': component({
          spec: {
            type: 'WORKER',
            workload: {
              source: { image: 'ghcr.io/acme/web:1.2.3' },
              endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } },
              health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
            },
            contract: { inputs: {}, outputs: {} },
          },
        }),
      },
    });
  });
});

describe('access and viewer identity — blueprint §4.5, BP-NODE-007, COMP-EP-012', () => {
  const signedIn = { visibility: 'PUBLIC', access: 'RESTRICTED', viewerIdentity: 'HEADER' };

  /** The default component, reading one endpoint property of `primary` into an output. */
  const reading = (property: string, protocol = 'HTTP'): Doc =>
    component({
      spec: {
        type: 'SERVICE',
        workload: {
          source: { image: 'ghcr.io/acme/web:1.2.3' },
          endpoints: { primary: { targetPort: 8080, protocol } },
          health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
        },
        contract: {
          inputs: {},
          outputs: {
            read: {
              description: 'The property.',
              schema: property === 'trustedProxyCIDRs' ? { type: 'array', items: { type: 'string' } } : { type: 'string' },
              from: { endpoint: 'primary', property },
            },
          },
        },
      },
    });

  /**
   * Every blueprint diagnostic with `code`, as the location it anchors at,
   * relative to the item root. A gRPC fixture's readiness probe also reports
   * ERR_ENDPOINT_NOT_HTTP in the component, which is COMP-EP-002's and not the
   * rule under test.
   */
  const anchorsOf = async (fixture: Fixture, code: string): Promise<string[]> =>
    (await diagnose(build(fixture)))
      .filter((d) => d.code === code)
      .map((d) => d.where.slice(d.where.lastIndexOf('/acme-wiki/') + '/acme-wiki/'.length))
      .filter((where) => where.startsWith('blueprint.yaml '));

  it('accepts a signed-in endpoint whose component reads both viewer identity properties', async () => {
    await assertClean({
      blueprint: blueprint({ spec: { nodes: { web: node({ exposure: { primary: signedIn } }) } } }),
      components: { 'components/web.yaml': reading('viewerIdentityHeader') },
    });
    await assertClean({
      blueprint: blueprint({ spec: { nodes: { web: node({ exposure: { primary: signedIn } }) } } }),
      components: { 'components/web.yaml': reading('trustedProxyCIDRs') },
    });
  });

  it('ERR_VIEWER_IDENTITY_NOT_FORWARDED at the exposure when a bare PUBLIC endpoint forwards no identity', async () => {
    const anchors = await anchorsOf({ components: { 'components/web.yaml': reading('viewerIdentityHeader') } }, 'ERR_VIEWER_IDENTITY_NOT_FORWARDED');
    assert.deepEqual(anchors, ['blueprint.yaml /spec/nodes/web/exposure/primary']);
  });

  it('ERR_VIEWER_IDENTITY_NOT_FORWARDED when the endpoint is signed in but forwards no identity', async () => {
    await assertReportsExactly(
      {
        blueprint: blueprint({ spec: { nodes: { web: node({ exposure: { primary: { visibility: 'PUBLIC', access: 'RESTRICTED' } } }) } } }),
        components: { 'components/web.yaml': reading('trustedProxyCIDRs') },
      },
      ['ERR_VIEWER_IDENTITY_NOT_FORWARDED'],
    );
  });

  it('ERR_VIEWER_IDENTITY_NOT_FORWARDED at the componentRef for an endpoint left out of exposure', async () => {
    const anchors = await anchorsOf(
      {
        blueprint: blueprint({ spec: { nodes: { web: node({ exposure: {} }) } } }),
        components: { 'components/web.yaml': reading('viewerIdentityHeader') },
      },
      'ERR_VIEWER_IDENTITY_NOT_FORWARDED',
    );
    assert.deepEqual(anchors, ['blueprint.yaml /spec/nodes/web/componentRef']);
  });

  it('ERR_ENDPOINT_NOT_PUBLIC at the exposure when the object form keeps the endpoint PRIVATE', async () => {
    const anchors = await anchorsOf(
      {
        blueprint: blueprint({ spec: { nodes: { web: node({ exposure: { primary: { visibility: 'PRIVATE' } } }) } } }),
        components: { 'components/web.yaml': reading('publicURL') },
      },
      'ERR_ENDPOINT_NOT_PUBLIC',
    );
    assert.deepEqual(anchors, ['blueprint.yaml /spec/nodes/web/exposure/primary']);
  });

  it('ERR_ENDPOINT_NOT_HTTP at access when a gRPC endpoint is signed in', async () => {
    const anchors = await anchorsOf(
      {
        blueprint: blueprint({ spec: { nodes: { web: node({ exposure: { primary: { visibility: 'PUBLIC', access: 'RESTRICTED' } } }) } } }),
        components: { 'components/web.yaml': reading('publicURL', 'GRPC') },
      },
      'ERR_ENDPOINT_NOT_HTTP',
    );
    assert.deepEqual(anchors, ['blueprint.yaml /spec/nodes/web/exposure/primary/access']);
  });

  it('ERR_ENDPOINT_NOT_HTTP when a component reads a viewer identity property of a gRPC endpoint', async () => {
    await assertReports(
      {
        blueprint: blueprint({ spec: { nodes: { web: node({ exposure: {} }) } } }),
        components: { 'components/web.yaml': reading('viewerIdentityHeader', 'GRPC') },
      },
      'ERR_ENDPOINT_NOT_HTTP',
    );
  });

  it('judges the object form like the bare one: a PUBLIC WORKER endpoint is ERR_ENDPOINT_NOT_EXPOSABLE', async () => {
    await assertReports(
      {
        blueprint: blueprint({ spec: { nodes: { web: node({ exposure: { primary: { visibility: 'PUBLIC' } } }) } } }),
        components: {
          'components/web.yaml': component({
            spec: {
              type: 'WORKER',
              workload: {
                source: { image: 'ghcr.io/acme/web:1.2.3' },
                endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } },
                health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
              },
              contract: { inputs: {}, outputs: {} },
            },
          }),
        },
      },
      'ERR_ENDPOINT_NOT_EXPOSABLE',
    );
  });

  /** `reading`, with members added to the `primary` endpoint — `oidc`, `exemptibleRequests`. */
  const readingOn = (property: string | null, endpoint: Doc): Doc =>
    component({
      spec: {
        type: 'SERVICE',
        workload: {
          source: { image: 'ghcr.io/acme/web:1.2.3' },
          endpoints: { primary: { targetPort: 8080, protocol: 'HTTP', ...endpoint } },
          health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
        },
        contract: {
          inputs: {},
          outputs:
            property === null
              ? {}
              : {
                  read: {
                    description: 'The property.',
                    schema: { type: 'string' },
                    ...(property === 'oidcClientSecret' ? { sensitive: true } : {}),
                    from: { endpoint: 'primary', property },
                  },
                },
        },
      },
    });
  const exposed = (exposure: Doc): Doc => blueprint({ spec: { nodes: { web: node({ exposure: { primary: exposure } }) } } });
  const client = { oidc: { redirectPaths: ['/oauth/oidc/callback'] } };

  it('accepts an OIDC endpoint whose component declares oidc and reads the client — BP-NODE-008, COMP-EP-014', async () => {
    const fixture: Fixture = {
      blueprint: exposed({ visibility: 'PUBLIC', access: 'RESTRICTED', viewerIdentity: 'OIDC', viewerClaims: ['EMAIL', 'NAME'] }),
      components: { 'components/web.yaml': readingOn('oidcClientSecret', client) },
    };
    await assertClean(fixture);
    await assertStructurallyValid(build(fixture));
  });

  it('ERR_ENDPOINT_NOT_OIDC_CLIENT when a component reads the client of an endpoint declaring no oidc — COMP-EP-014', async () => {
    await assertReports(
      {
        blueprint: exposed({ visibility: 'PUBLIC', access: 'RESTRICTED', viewerIdentity: 'OIDC' }),
        components: { 'components/web.yaml': readingOn('oidcClientID', {}) },
      },
      'ERR_ENDPOINT_NOT_OIDC_CLIENT',
    );
  });

  it('ERR_ENDPOINT_NOT_OIDC_CLIENT at viewerIdentity when a node selects OIDC for an endpoint that is no client — BP-NODE-008', async () => {
    const anchors = await anchorsOf(
      {
        blueprint: exposed({ visibility: 'PUBLIC', access: 'RESTRICTED', viewerIdentity: 'OIDC' }),
        components: { 'components/web.yaml': readingOn(null, {}) },
      },
      'ERR_ENDPOINT_NOT_OIDC_CLIENT',
    );
    assert.deepEqual(anchors, ['blueprint.yaml /spec/nodes/web/exposure/primary/viewerIdentity']);
  });

  it('accepts an assertion property read under ASSERTION, and refuses it under HEADER — BP-NODE-007', async () => {
    await assertClean({
      blueprint: exposed({ visibility: 'PUBLIC', access: 'RESTRICTED', viewerIdentity: 'ASSERTION' }),
      components: { 'components/web.yaml': readingOn('viewerAssertionKeysURL', {}) },
    });
    await assertReportsExactly(
      {
        blueprint: exposed(signedIn),
        components: { 'components/web.yaml': readingOn('viewerAssertionHeader', {}) },
      },
      ['ERR_VIEWER_IDENTITY_NOT_FORWARDED'],
    );
  });

  it('ERR_VIEWER_IDENTITY_NOT_FORWARDED when a claim header is read and the node releases no such claim — BP-NODE-007', async () => {
    await assertReportsExactly(
      {
        blueprint: exposed({ ...signedIn, viewerClaims: ['NAME'] }),
        components: { 'components/web.yaml': readingOn('viewerEmailHeader', {}) },
      },
      ['ERR_VIEWER_IDENTITY_NOT_FORWARDED'],
    );
    await assertClean({
      blueprint: exposed({ ...signedIn, viewerClaims: ['EMAIL'] }),
      components: { 'components/web.yaml': readingOn('viewerEmailHeader', {}) },
    });
  });

  it('accepts the exemptions a component declares — BP-NODE-008', async () => {
    const fixture: Fixture = {
      blueprint: exposed({ visibility: 'PUBLIC', access: 'RESTRICTED', accessExemptions: ['PATHS', 'BEARER'] }),
      components: { 'components/web.yaml': readingOn(null, { exemptibleRequests: { paths: ['/webhook'], bearerToken: true } }) },
    };
    await assertClean(fixture);
    await assertStructurallyValid(build(fixture));
  });

  it('ERR_EXEMPTION_NOT_DECLARED at the exemption the component never offered — BP-NODE-008', async () => {
    const anchors = await anchorsOf(
      {
        blueprint: exposed({ visibility: 'PUBLIC', access: 'RESTRICTED', accessExemptions: ['PATHS', 'BEARER'] }),
        components: { 'components/web.yaml': readingOn(null, { exemptibleRequests: { paths: ['/webhook'] } }) },
      },
      'ERR_EXEMPTION_NOT_DECLARED',
    );
    assert.deepEqual(anchors, ['blueprint.yaml /spec/nodes/web/exposure/primary/accessExemptions/1']);
  });
});

describe('bindings — blueprint §4.2', () => {
  const producer = component({
    spec: {
      type: 'SERVICE',
      workload: {
        source: { image: 'ghcr.io/acme/db:1.2.3' },
        endpoints: { primary: { targetPort: 5432, protocol: 'TCP' } },
      },
      contract: {
        inputs: {},
        outputs: { address: { description: 'The address.', schema: { type: 'string' }, from: { endpoint: 'primary', property: 'privateAddress' } } },
      },
    },
  });

  const consumer = (schema: Doc = { type: 'string' }): Doc =>
    component({
      spec: {
        type: 'SERVICE',
        workload: {
          source: { image: 'ghcr.io/acme/web:1.2.3' },
          endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } },
          health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
        },
        contract: { inputs: { dbAddress: input({ schema, target: { envVar: 'DB_ADDRESS' } }) }, outputs: {} },
      },
    });

  const wired = (binding: Doc = { node: 'db', output: 'address' }, schema?: Doc): Fixture => ({
    blueprint: blueprint({
      spec: {
        nodes: {
          db: { componentRef: './components/db.yaml', compute: { profile: 'general.standard.small' }, exposure: {}, bindings: {} },
          web: node({ bindings: { dbAddress: binding } }),
        },
      },
    }),
    components: { 'components/web.yaml': consumer(schema), 'components/db.yaml': producer },
  });

  it('accepts a binding whose two ends fit', async () => {
    await assertClean(wired());
  });

  it('the accepted binding is a real item', async () => {
    await assertStructurallyValid(build(wired()));
  });

  it('ERR_UNKNOWN_NODE when a binding names no node — BP-BIND-006', async () => {
    await assertReports(wired({ node: 'cache', output: 'address' }), 'ERR_UNKNOWN_NODE');
  });

  it('ERR_UNKNOWN_OUTPUT when a binding names no output of the producer — BP-BIND-006', async () => {
    await assertReports(wired({ node: 'db', output: 'connectionString' }), 'ERR_UNKNOWN_OUTPUT');
  });

  it('ERR_UNKNOWN_INPUT when the map key names no input of the consumer — BP-BIND-007', async () => {
    await assertReports(
      {
        ...wired(),
        blueprint: blueprint({
          spec: {
            nodes: {
              db: { componentRef: './components/db.yaml', compute: { profile: 'general.standard.small' }, exposure: {}, bindings: {} },
              web: node({ bindings: { databaseAddress: { node: 'db', output: 'address' } } }),
            },
          },
        }),
      },
      'ERR_UNKNOWN_INPUT',
    );
  });

  it('ERR_UNKNOWN_PARAMETER when a binding names no declared parameter — BP-BIND-007', async () => {
    await assertReports(wired({ parameter: 'databaseAddress' }), 'ERR_UNKNOWN_PARAMETER');
  });

  it('ERR_INCOMPATIBLE_TYPE when the two ends declare different types — BP-PARAM-008', async () => {
    await assertReports(wired({ node: 'db', output: 'address' }, { type: 'boolean' }), 'ERR_INCOMPATIBLE_TYPE');
  });

  it('accepts an integer output supplying a number input — BP-PARAM-008', async () => {
    // The one widening the rule grants. The reverse is not granted.
    await assertClean({
      blueprint: blueprint({
        spec: {
          nodes: {
            db: { componentRef: './components/db.yaml', compute: { profile: 'general.standard.small' }, exposure: {}, bindings: {} },
            web: node({ bindings: { dbAddress: { node: 'db', output: 'port' } } }),
          },
        },
      }),
      components: {
        'components/web.yaml': consumer({ type: 'number' }),
        'components/db.yaml': component({
          spec: {
            type: 'SERVICE',
            workload: { source: { image: 'ghcr.io/acme/db:1.2.3' }, endpoints: { primary: { targetPort: 5432, protocol: 'TCP' } } },
            contract: { inputs: {}, outputs: { port: { description: 'The port.', schema: { type: 'integer' }, from: { endpoint: 'primary', property: 'privatePort' } } } },
          },
        }),
      },
    });
  });

  it('accepts a node binding its own endpoint output', async () => {
    // A discovery dependency, not a value cycle: an endpoint address is
    // allocated before anything runs, so the chain ends at the endpoint.
    await assertClean({
      blueprint: blueprint({ spec: { nodes: { web: node({ bindings: { ownURL: { node: 'web', output: 'publicURL' } } }) } } }),
      components: {
        'components/web.yaml': component({
          spec: {
            type: 'SERVICE',
            workload: {
              source: { image: 'ghcr.io/acme/web:1.2.3' },
              endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } },
              health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
            },
            contract: {
              inputs: { ownURL: input({ target: { envVar: 'PUBLIC_URL' } }) },
              outputs: { publicURL: { description: 'Its own URL.', schema: { type: 'string' }, from: { endpoint: 'primary', property: 'publicURL' } } },
            },
          },
        }),
      },
    });
  });
});

describe('value cycles — blueprint §4.2, BP-BIND-002', () => {
  const relay = component({
    spec: {
      type: 'WORKER',
      workload: { source: { image: 'ghcr.io/acme/relay:1.2.3' } },
      contract: {
        inputs: { upstream: input({ target: { envVar: 'UPSTREAM' } }) },
        outputs: { forwarded: { description: 'The received value.', schema: { type: 'string' }, from: { input: 'upstream' } } },
      },
    },
  });
  const relayNode = (from: string): Doc => node({ componentRef: './components/relay.yaml', exposure: {}, bindings: { upstream: { node: from, output: 'forwarded' } } });

  it('ERR_VALUE_CYCLE when three nodes feed each other in a ring', async () => {
    await assertReports(
      {
        blueprint: blueprint({ spec: { nodes: { a: relayNode('c'), b: relayNode('a'), c: relayNode('b') } } }),
        components: { 'components/relay.yaml': relay },
      },
      'ERR_VALUE_CYCLE',
    );
  });

  it('accepts two nodes reading each other\'s addresses — a discovery loop, not a value cycle', async () => {
    const peer = component({
      spec: {
        type: 'SERVICE',
        workload: {
          source: { image: 'ghcr.io/acme/peer:1.2.3' },
          endpoints: { primary: { targetPort: 8080, protocol: 'TCP' } },
        },
        contract: {
          inputs: { peerAddress: input({ target: { envVar: 'PEER' } }) },
          outputs: { address: { description: 'The address.', schema: { type: 'string' }, from: { endpoint: 'primary', property: 'privateAddress' } } },
        },
      },
    });
    const peerNode = (other: string): Doc =>
      node({ componentRef: './components/peer.yaml', exposure: {}, bindings: { peerAddress: { node: other, output: 'address' } } });
    await assertClean({
      blueprint: blueprint({ spec: { nodes: { a: peerNode('b'), b: peerNode('a') } } }),
      components: { 'components/peer.yaml': peer },
    });
  });
});

describe('authored secrets — component §11, COMP-VAL-005', () => {
  // This rule shipped in component v1.0.0 and this suite did not implement it
  // until #39, when a downstream consumer found `mlflow` violating it. These
  // cases exist so that cannot happen silently twice.
  const sensitiveInput = (over: Doc = {}): Doc =>
    input({ description: 'A credential.', sensitive: true, target: { envVar: 'SECRET' }, ...over });

  const withInputs = (inputs: Doc): Doc =>
    component({
      spec: {
        type: 'WORKER',
        workload: { source: { image: 'ghcr.io/acme/worker:1.2.3' } },
        contract: { inputs, outputs: {} },
      },
    });

  /** A node for that worker: it declares no endpoint, so it exposes none. */
  const worker = (bindings: Doc = {}): Doc => ({
    componentRef: './components/web.yaml',
    compute: { profile: 'general.standard.small' },
    bindings,
  });

  it('ERR_SENSITIVE_LITERAL when a sensitive input carries a default', async () => {
    await assertReports(
      {
        blueprint: blueprint({
          spec: {
            parameters: { secret: { generator: { byteLength: 32, encoding: 'HEX' } } },
            nodes: { web: worker({ secret: { parameter: 'secret' } }) },
          },
        }),
        components: { 'components/web.yaml': withInputs({ secret: sensitiveInput({ default: 'hunter2' }) }) },
      },
      'ERR_SENSITIVE_LITERAL',
    );
  });

  it('accepts a sensitive input supplied by a generator', async () => {
    await assertClean({
      blueprint: blueprint({
        spec: {
          parameters: { secret: { generator: { byteLength: 32, encoding: 'HEX' } } },
          nodes: { web: worker({ secret: { parameter: 'secret' } }) },
        },
      }),
      components: { 'components/web.yaml': withInputs({ secret: sensitiveInput() }) },
    });
  });

  it('accepts a default on an input that is not sensitive', async () => {
    await assertClean({
      blueprint: blueprint({ spec: { nodes: { web: worker() }, parameters: {} } }),
      components: {
        'components/web.yaml': withInputs({
          ordinary: input({ description: 'Not a secret.', default: 'plain', target: { envVar: 'PLAIN' } }),
        }),
      },
    });
  });

  it('ERR_SENSITIVE_LITERAL when a node binds a literal value to a sensitive input', async () => {
    await assertReports(
      {
        blueprint: blueprint({
          spec: {
            parameters: {},
            nodes: { web: worker({ secret: { value: 'hunter2' } }) },
          },
        }),
        components: { 'components/web.yaml': withInputs({ secret: sensitiveInput() }) },
      },
      'ERR_SENSITIVE_LITERAL',
    );
  });

  it('ERR_SENSITIVE_LITERAL when a parameter default supplies a sensitive input', async () => {
    // The position this check exempted when it was written (#43). The
    // specification's reference validator reports it at the parameter's own
    // `default`, and so does this.
    await assertReports(
      {
        blueprint: blueprint({
          spec: {
            parameters: { secret: { default: 'hunter2', ui: { label: 'Secret' } } },
            nodes: { web: worker({ secret: { parameter: 'secret' } }) },
          },
        }),
        components: { 'components/web.yaml': withInputs({ secret: sensitiveInput() }) },
      },
      'ERR_SENSITIVE_LITERAL',
    );
  });

  it('accepts a parameter with no default supplying a sensitive input', async () => {
    await assertClean({
      blueprint: blueprint({
        spec: {
          parameters: { secret: { ui: { label: 'Secret' } } },
          nodes: { web: worker({ secret: { parameter: 'secret' } }) },
        },
      }),
      components: { 'components/web.yaml': withInputs({ secret: sensitiveInput() }) },
    });
  });

  it('accepts a parameter default supplying an input that is not sensitive', async () => {
    await assertClean({
      blueprint: blueprint({
        spec: {
          parameters: { plain: { default: 'fine', ui: { label: 'Plain' } } },
          nodes: { web: worker({ plain: { parameter: 'plain' } }) },
        },
      }),
      components: {
        'components/web.yaml': withInputs({
          plain: input({ description: 'Not a secret.', target: { envVar: 'PLAIN' } }),
        }),
      },
    });
  });

  it('ERR_SENSITIVE_LITERAL when a sensitive output publishes a literal', async () => {
    await assertReports(
      {
        components: {
          'components/web.yaml': externalDatabase({
            contract: {
              inputs: { host: { description: 'Hostname.', schema: { type: 'string' } } },
              outputs: {
                token: { description: 'A credential.', schema: { type: 'string' }, sensitive: true, from: { value: 'hunter2' } },
              },
            },
          }),
        },
      },
      'ERR_SENSITIVE_LITERAL',
    );
  });

  it('ERR_SENSITIVE_LITERAL when a probe password is a literal — COMP-EP-010', async () => {
    const probed = component();
    const readiness = ((probed['spec'] as Doc)['workload'] as Doc)['health'] as Doc;
    readiness['readiness'] = {
      http: { endpoint: 'primary', path: '/', auth: { basic: { username: { value: 'admin' }, password: { value: 'hunter2' } } } },
    };
    await assertReports({ components: { 'components/web.yaml': probed } }, 'ERR_SENSITIVE_LITERAL');
  });
});

describe('endpoint trust and probe credentials — COMP-EP-006, COMP-EP-010', () => {
  /** A PUBLIC HTTPS endpoint whose probe logs in, after the spec's Kasm example. */
  const loginGated = (inputs: Doc, tls: Doc = { verify: 'NONE' }, password: Doc = { input: 'vncPassword' }): Doc =>
    component({
      spec: {
        type: 'SERVICE',
        workload: {
          source: { image: 'ghcr.io/acme/desktop:1.2.3' },
          endpoints: { primary: { targetPort: 6901, protocol: 'HTTPS', tls } },
          health: {
            readiness: {
              http: { endpoint: 'primary', path: '/', auth: { basic: { username: { value: 'kasm_user' }, password } } },
            },
          },
        },
        contract: { inputs, outputs: {} },
      },
    });

  const vncPassword = (over: Doc = {}): Doc =>
    input({ description: 'Session password.', sensitive: true, target: { envVar: 'VNC_PW' }, ...over });

  const bound = blueprint({
    spec: {
      parameters: { vncPassword: { generator: { byteLength: 16, encoding: 'HEX' } } },
      nodes: { web: node({ bindings: { vncPassword: { parameter: 'vncPassword' } } }) },
    },
  });

  it('accepts an unverified HTTPS endpoint probed with a credential from a required sensitive input', async () => {
    const fixture = { blueprint: bound, components: { 'components/web.yaml': loginGated({ vncPassword: vncPassword() }) } };
    await assertStructurallyValid(build(fixture));
    await assertClean(fixture);
  });

  it('ERR_UNKNOWN_INPUT when a probe credential names no input', async () => {
    await assertReports({ components: { 'components/web.yaml': loginGated({}) } }, 'ERR_UNKNOWN_INPUT');
  });

  it('ERR_INPUT_NOT_GUARANTEED when a probe credential reads an optional input with no default', async () => {
    await assertReports(
      { blueprint: bound, components: { 'components/web.yaml': loginGated({ vncPassword: vncPassword({ required: false }) }) } },
      'ERR_INPUT_NOT_GUARANTEED',
    );
  });

  it('ERR_UNKNOWN_INPUT when a trust bundle names no input', async () => {
    const tls = { verify: 'BUNDLE', serverName: 'desktop.example.internal', trustBundle: { input: 'caBundle' } };
    await assertReports(
      { blueprint: bound, components: { 'components/web.yaml': loginGated({ vncPassword: vncPassword() }, tls) } },
      'ERR_UNKNOWN_INPUT',
    );
  });

  it('ERR_INPUT_NOT_GUARANTEED when a trust bundle reads an optional input with no default', async () => {
    const tls = { verify: 'BUNDLE', serverName: 'desktop.example.internal', trustBundle: { input: 'caBundle' } };
    const caBundle = input({ description: 'CA roots.', required: false, target: { envVar: 'CA_BUNDLE' } });
    await assertReports(
      { blueprint: bound, components: { 'components/web.yaml': loginGated({ vncPassword: vncPassword(), caBundle }, tls) } },
      'ERR_INPUT_NOT_GUARANTEED',
    );
  });
});

describe('connections — component §6.4, blueprint §5.3', () => {
  /**
   * The shape ADR 0033 settles on: an EXTERNAL node holding the connection,
   * and the workload wired to its three outputs. The external node carries no
   * `compute` — it runs nothing — and both component files are referenced, so
   * neither is unreferenced.
   */
  const composed = (over: { consumerInputs?: Doc; blueprintSpec?: Doc; provider?: Doc } = {}): Fixture => ({
    blueprint: blueprint({
      spec: over.blueprintSpec ?? {
        parameters: { llm: { from: '${{ connections.llm.default }}', ui: { label: 'Language model' } } },
        nodes: {
          llm: { componentRef: './components/llm.yaml', bindings: { llm: { parameter: 'llm' } } },
          worker: {
            componentRef: './components/web.yaml',
            compute: { profile: 'general.standard.small' },
            bindings: {
              llmBaseURL: { node: 'llm', output: 'baseURL' },
              llmAPIKey: { node: 'llm', output: 'apiKey' },
              llmModel: { node: 'llm', output: 'model' },
            },
          },
        },
      },
    }),
    components: {
      'components/web.yaml': llmConsumer(over.consumerInputs),
      'components/llm.yaml': llmProvider(over.provider),
    },
  });

  it('accepts a language model reached through an external node', async () => {
    await assertClean(composed());
  });

  it('the accepted composition is a real item', async () => {
    await assertStructurallyValid(build(composed()));
  });

  /* --- COMP-OUT-004: a connection publishes members, a value input does not - */

  it('ERR_UNKNOWN_INPUT when an output forwards a connection and names no member', async () => {
    await assertReports(
      composed({
        provider: {
          contract: {
            inputs: { llm: { description: 'Connection.', connection: { protocol: 'OPENAI_CHAT_COMPLETIONS' } } },
            outputs: { baseURL: { description: 'Base URL.', schema: { type: 'string' }, from: { input: 'llm' } } },
          },
        },
      }),
      'ERR_UNKNOWN_INPUT',
    );
  });

  it('ERR_UNKNOWN_INPUT when an output names a member of a value input', async () => {
    await assertReports(
      {
        components: {
          'components/web.yaml': externalDatabase({
            contract: {
              inputs: { host: { description: 'Hostname.', schema: { type: 'string' } } },
              outputs: { host: { description: 'Hostname.', schema: { type: 'string' }, from: { input: 'host', member: 'baseURL' } } },
            },
          }),
        },
      },
      'ERR_UNKNOWN_INPUT',
    );
  });

  /* --- COMP-OUT-003: every declared output must be producible -------------- */

  it('ERR_INPUT_NOT_GUARANTEED when an output forwards an optional input with no default', async () => {
    await assertReports(
      {
        components: {
          'components/web.yaml': externalDatabase({
            contract: {
              inputs: { host: { description: 'Hostname.', schema: { type: 'string' }, required: false } },
              outputs: { host: { description: 'Hostname.', schema: { type: 'string' }, from: { input: 'host' } } },
            },
          }),
        },
      },
      'ERR_INPUT_NOT_GUARANTEED',
    );
  });

  it('accepts an optional input carrying a default as an output origin', async () => {
    await assertClean({
      blueprint: blueprint({
        spec: { nodes: { web: { componentRef: './components/web.yaml', bindings: {} } }, parameters: {} },
      }),
      components: {
        'components/web.yaml': externalDatabase({
          contract: {
            inputs: { host: { description: 'Hostname.', schema: { type: 'string' }, required: false, default: 'db.internal' } },
            outputs: { host: { description: 'Hostname.', schema: { type: 'string' }, from: { input: 'host' } } },
          },
        }),
      },
    });
  });

  /* --- COMP-OUT-003/004: members are the protocol's, sensitivity is declared - */

  /** One EXTERNAL node standing for a connection of `protocol`, forwarding `outputs`. */
  const standsFor = (protocol: string, outputs: Doc): Fixture => ({
    blueprint: blueprint({
      spec: {
        parameters: { store: { from: '${{ connections.store.default }}', ui: { label: 'Store' } } },
        nodes: { store: { componentRef: './components/store.yaml', bindings: { store: { parameter: 'store' } } } },
      },
    }),
    components: {
      'components/store.yaml': {
        specVersion: 'v2',
        kind: 'COMPONENT',
        metadata: { revision: 1, description: 'Synthetic rules fixture connection provider.' },
        spec: {
          type: 'EXTERNAL',
          contract: { inputs: { store: { description: 'Connection this node stands for.', connection: { protocol } } }, outputs },
        },
      },
    },
  });
  const forwards = (member: string, over: Doc = {}): Doc => ({
    description: `Forwarded ${member}.`,
    schema: { type: 'string' },
    from: { input: 'store', member },
    ...over,
  });

  it('accepts a POSTGRES connection forwarding every member, the sensitive ones as sensitive', async () => {
    const fixture = standsFor('POSTGRES', {
      host: forwards('host'),
      port: forwards('port', { schema: { type: 'integer' } }),
      database: forwards('database'),
      username: forwards('username'),
      password: forwards('password', { sensitive: true }),
      sslMode: forwards('sslMode'),
      url: forwards('url', { sensitive: true }),
    });
    await assertClean(fixture);
    await assertStructurallyValid(build(fixture));
  });

  it('ERR_UNKNOWN_CONNECTION_MEMBER when an output names a member another protocol defines', async () => {
    await assertReports(standsFor('POSTGRES', { baseURL: forwards('baseURL') }), 'ERR_UNKNOWN_CONNECTION_MEMBER');
  });

  it('ERR_VALUE_CONSTRAINT when a sensitive member is forwarded by an output not declared sensitive', async () => {
    await assertReports(standsFor('S3', { secretAccessKey: forwards('secretAccessKey') }), 'ERR_VALUE_CONSTRAINT');
    await assertReports(standsFor('TELEGRAM_BOT', { botToken: forwards('botToken') }), 'ERR_VALUE_CONSTRAINT');
    await assertClean(standsFor('SLACK_APP', { signingSecret: forwards('signingSecret', { sensitive: true }) }));
  });

  it('ERR_INPUT_NOT_GUARANTEED when an output forwards an optional member with no default, and not one with a default', async () => {
    await assertReports(standsFor('REDIS', { username: forwards('username') }), 'ERR_INPUT_NOT_GUARANTEED');
    await assertClean(standsFor('REDIS', { database: forwards('database', { schema: { type: 'integer' } }) }));
  });

  /* --- BP-CONNECTION-001, read from both sides ----------------------------- */

  const boundBy = (binding: Doc, parameters?: Doc): Fixture =>
    composed({
      blueprintSpec: {
        parameters: parameters ?? { llm: { from: '${{ connections.llm.default }}', ui: { label: 'Language model' } } },
        nodes: {
          llm: { componentRef: './components/llm.yaml', bindings: { llm: binding } },
          worker: {
            componentRef: './components/web.yaml',
            compute: { profile: 'general.standard.small' },
            bindings: {
              llmBaseURL: { node: 'llm', output: 'baseURL' },
              llmAPIKey: { node: 'llm', output: 'apiKey' },
              llmModel: { node: 'llm', output: 'model' },
            },
          },
        },
      },
    });

  it('ERR_INVALID_CONNECTION_BINDING for a literal value bound to a connection input', async () => {
    await assertReports(boundBy({ value: 'https://api.example.com/v1' }), 'ERR_INVALID_CONNECTION_BINDING');
  });

  it('ERR_INVALID_CONNECTION_BINDING for a node output bound to a connection input', async () => {
    await assertReports(boundBy({ node: 'worker', output: 'anything' }), 'ERR_INVALID_CONNECTION_BINDING');
  });

  it('ERR_INVALID_CONNECTION_BINDING when a connection input names a variables parameter', async () => {
    await assertReports(
      boundBy({ parameter: 'llm' }, { llm: { from: '${{ variables.llm.default }}', ui: { label: 'Language model' } } }),
      'ERR_INVALID_CONNECTION_BINDING',
    );
  });

  it('ERR_INVALID_CONNECTION_BINDING when a connection parameter is bound to a value input', async () => {
    await assertReports(
      composed({
        blueprintSpec: {
          parameters: { llm: { from: '${{ connections.llm.default }}', ui: { label: 'Language model' } } },
          nodes: {
            llm: { componentRef: './components/llm.yaml', bindings: { llm: { parameter: 'llm' } } },
            worker: {
              componentRef: './components/web.yaml',
              compute: { profile: 'general.standard.small' },
              bindings: {
                llmBaseURL: { parameter: 'llm' },
                llmAPIKey: { node: 'llm', output: 'apiKey' },
                llmModel: { node: 'llm', output: 'model' },
              },
            },
          },
        },
      }),
      'ERR_INVALID_CONNECTION_BINDING',
    );
  });

  it('ERR_UNSATISFIED_REQUIRED_INPUT when a connection input is bound to nothing', async () => {
    await assertReports(
      composed({
        blueprintSpec: {
          parameters: {},
          nodes: {
            llm: { componentRef: './components/llm.yaml', bindings: {} },
            worker: {
              componentRef: './components/web.yaml',
              compute: { profile: 'general.standard.small' },
              bindings: {
                llmBaseURL: { node: 'llm', output: 'baseURL' },
                llmAPIKey: { node: 'llm', output: 'apiKey' },
                llmModel: { node: 'llm', output: 'model' },
              },
            },
          },
        },
      }),
      'ERR_UNSATISFIED_REQUIRED_INPUT',
    );
  });

  it('ERR_UNBOUND_PARAMETER when nothing binds a connection parameter', async () => {
    await assertReports(
      composed({
        blueprintSpec: {
          parameters: {
            llm: { from: '${{ connections.llm.default }}', ui: { label: 'Language model' } },
            spare: { from: '${{ connections.llm.spare }}', ui: { label: 'Spare model' } },
          },
          nodes: {
            llm: { componentRef: './components/llm.yaml', bindings: { llm: { parameter: 'llm' } } },
            worker: {
              componentRef: './components/web.yaml',
              compute: { profile: 'general.standard.small' },
              bindings: {
                llmBaseURL: { node: 'llm', output: 'baseURL' },
                llmAPIKey: { node: 'llm', output: 'apiKey' },
                llmModel: { node: 'llm', output: 'model' },
              },
            },
          },
        },
      }),
      'ERR_UNBOUND_PARAMETER',
    );
  });

  it('ERR_UNKNOWN_PARAMETER, and nothing else, when a binding to a connection input names no parameter', async () => {
    // BP-CONNECTION-001 defers here rather than adding a second code: a
    // binding naming no parameter is one mistake, reported once.
    await assertReportsExactly(boundBy({ parameter: 'missing' }, {}), ['ERR_UNKNOWN_PARAMETER']);
  });
});

describe('parameters — blueprint §5', () => {
  const withInput = (over: Doc = {}): Doc =>
    component({
      spec: {
        type: 'SERVICE',
        workload: {
          source: { image: 'ghcr.io/acme/web:1.2.3' },
          endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } },
          health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
        },
        contract: { inputs: { adminPassword: input({ sensitive: true, target: { envVar: 'ADMIN_PASSWORD' }, ...over }) }, outputs: {} },
      },
    });

  const form = (parameters: Doc, bindings: Doc = { adminPassword: { parameter: 'adminPassword' } }): Fixture => ({
    blueprint: blueprint({ spec: { parameters, nodes: { web: node({ bindings }) } } }),
    components: { 'components/web.yaml': withInput() },
  });

  it('accepts a form supplying the one input the graph needs', async () => {
    await assertClean(form({ adminPassword: { generator: { byteLength: 32, encoding: 'HEX' }, ui: { label: 'Admin password' } } }));
  });

  it('the accepted form is a real item', async () => {
    await assertStructurallyValid(build(form({ adminPassword: { generator: { byteLength: 32, encoding: 'HEX' }, ui: { label: 'Admin password' } } })));
  });

  it('ERR_UNBOUND_PARAMETER when no node binds the parameter — BP-PARAM-001', async () => {
    await assertReports(
      form({ adminPassword: { generator: { byteLength: 32, encoding: 'HEX' }, ui: { label: 'Admin password' } }, siteTitle: { ui: { label: 'Site title' } } }),
      'ERR_UNBOUND_PARAMETER',
    );
  });

  it('ERR_UNSATISFIED_REQUIRED_INPUT when a required input is bound to nothing — BP-PARAM-003', async () => {
    await assertReports(form({}, {}), 'ERR_UNSATISFIED_REQUIRED_INPUT');
  });

  it('accepts a required input that declares its own default', async () => {
    // Not sensitive. This case is about BP-PARAM-003 — a required input with a
    // default needs no binding — and the fixture used to carry `sensitive: true`
    // from `withInput` alongside the default, which is the pairing
    // COMP-VAL-005 forbids. The rule was unimplemented here until #39, so the
    // invalid fixture went unnoticed; sensitivity was never what it tested.
    await assertClean({
      blueprint: blueprint({ spec: { parameters: {}, nodes: { web: node() } } }),
      components: { 'components/web.yaml': withInput({ sensitive: false, default: 'hunter2' }) },
    });
  });

  it('accepts a generated parameter bound to an input not marked sensitive — BP-PARAM-004', async () => {
    // The generated value is sensitive regardless (BP-PARAM-002's union). The
    // v1.0.0 corpus pins this as a pass: blueprint semantic-033.
    await assertClean(
      {
        blueprint: blueprint({
          spec: {
            parameters: { adminPassword: { generator: { byteLength: 32, encoding: 'HEX' }, ui: { label: 'Admin password' } } },
            nodes: { web: node({ bindings: { adminPassword: { parameter: 'adminPassword' } } }) },
          },
        }),
        components: {
          'components/web.yaml': component({
            spec: {
              type: 'SERVICE',
              workload: {
                source: { image: 'ghcr.io/acme/web:1.2.3' },
                endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } },
                health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
              },
              contract: { inputs: { adminPassword: input({ target: { envVar: 'ADMIN_PASSWORD' } }) }, outputs: {} },
            },
          }),
        },
      },
    );
  });

  it('ERR_CONFLICTING_INPUT_SCHEMA when two nodes bind one parameter to different schemas — BP-PARAM-002', async () => {
    await assertReports(
      {
        blueprint: blueprint({
          spec: {
            parameters: { shared: { ui: { label: 'Shared' } } },
            nodes: {
              web: node({ bindings: { adminPassword: { parameter: 'shared' } } }),
              api: node({ componentRef: './components/api.yaml', bindings: { adminPassword: { parameter: 'shared' } } }),
            },
          },
        }),
        components: {
          'components/web.yaml': withInput(),
          'components/api.yaml': component({
            spec: {
              type: 'SERVICE',
              workload: {
                source: { image: 'ghcr.io/acme/api:1.2.3' },
                endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } },
                health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
              },
              contract: { inputs: { adminPassword: input({ sensitive: true, schema: { type: 'integer' }, target: { envVar: 'ADMIN_PASSWORD' } }) }, outputs: {} },
            },
          }),
        },
      },
      'ERR_CONFLICTING_INPUT_SCHEMA',
    );
  });

  it('ERR_PARAMETER_NOT_OFFERED when a parameter with no ui and no default binds a required input — BP-UI-005', async () => {
    const titled = (parameter: Doc, required = true): Fixture => ({
      blueprint: blueprint({ spec: { parameters: { siteTitle: parameter }, nodes: { web: node({ bindings: { siteTitle: { parameter: 'siteTitle' } } }) } } }),
      components: {
        'components/web.yaml': component({
          spec: {
            type: 'SERVICE',
            workload: {
              source: { image: 'ghcr.io/acme/web:1.2.3' },
              endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } },
              health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
            },
            contract: { inputs: { siteTitle: input({ required, target: { envVar: 'SITE_TITLE' } }) }, outputs: {} },
          },
        }),
      },
    });
    await assertReports(titled({}), 'ERR_PARAMETER_NOT_OFFERED');
    await assertClean(titled({}, false));
    await assertClean(titled({ ui: { label: 'Site title' } }));
    await assertClean(titled({ default: 'Wiki' }));
  });

  it('ERR_UNKNOWN_ENUM_MEMBER when an enumLabels key names no member — BP-UI-003', async () => {
    await assertReports(
      {
        blueprint: blueprint({
          spec: {
            parameters: { backend: { ui: { label: 'Backend', enumLabels: { GCS: 'Google Cloud Storage' } } } },
            nodes: { web: node({ bindings: { backend: { parameter: 'backend' } } }) },
          },
        }),
        components: {
          'components/web.yaml': component({
            spec: {
              type: 'SERVICE',
              workload: {
                source: { image: 'ghcr.io/acme/web:1.2.3' },
                endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } },
                health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
              },
              contract: { inputs: { backend: input({ schema: { type: 'string', enum: ['S3', 'LOCAL'] }, target: { envVar: 'BACKEND' } }) }, outputs: {} },
            },
          }),
        },
      },
      'ERR_UNKNOWN_ENUM_MEMBER',
    );
  });
});

describe('parameter sources — blueprint §5.2, BP-PLACEHOLDER-001', () => {
  const sourced = (from: string): Fixture => ({
    blueprint: blueprint({
      spec: {
        parameters: { region: { from } },
        nodes: { web: node({ bindings: { region: { parameter: 'region' } } }) },
      },
    }),
    components: {
      'components/web.yaml': component({
        spec: {
          type: 'SERVICE',
          workload: {
            source: { image: 'ghcr.io/acme/web:1.2.3' },
            endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } },
            health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
          },
          contract: { inputs: { region: input({ target: { envVar: 'REGION' } }) }, outputs: {} },
        },
      }),
    },
  });

  it('accepts a parameter reading one organization variable', async () => {
    await assertClean(sourced('${{ variables.cloud.region }}'));
  });

  it('the accepted source is a real item', async () => {
    await assertStructurallyValid(build(sourced('${{ variables.cloud.region }}')));
  });

  it('ERR_INVALID_PARAMETER_ORIGIN when a source interpolates a reference into text', async () => {
    await assertReports(sourced('https://${{ variables.cloud.region }}/x'), 'ERR_INVALID_PARAMETER_ORIGIN');
  });

  it('ERR_INVALID_PARAMETER_ORIGIN when a source names two references', async () => {
    await assertReports(sourced('${{ variables.a.b }}${{ variables.c.d }}'), 'ERR_INVALID_PARAMETER_ORIGIN');
  });

  it('ERR_MALFORMED_PLACEHOLDER when a source begins no well-formed reference — CORE-PLACEHOLDER-001', async () => {
    await assertReports(sourced('${{ variables.cloud.region'), 'ERR_MALFORMED_PLACEHOLDER');
  });

  it('ERR_UNKNOWN_PLACEHOLDER_NAMESPACE for the withdrawn config namespace — CORE-PLACEHOLDER-002', async () => {
    await assertReports(sourced('${{ config.cloud.region }}'), 'ERR_UNKNOWN_PLACEHOLDER_NAMESPACE');
  });

  it('ERR_NAMESPACE_NOT_PERMITTED when a reserved namespace is not one a parameter may read', async () => {
    await assertReports(sourced('${{ self.endpoints.primary.publicURL }}'), 'ERR_NAMESPACE_NOT_PERMITTED');
  });
  it('accepts each creator fact — BP-PARAM-011', async () => {
    await assertClean(sourced('${{ deployment.creator.email }}'));
    await assertClean(sourced('${{ deployment.creator.name }}'));
    await assertClean(sourced('${{ deployment.creator.identity }}'));
  });

  it('ERR_UNKNOWN_DEPLOYMENT_FACT for any other deployment path — BP-PARAM-011', async () => {
    await assertReportsExactly(sourced('${{ deployment.id }}'), ['ERR_UNKNOWN_DEPLOYMENT_FACT']);
  });
});

describe('hashed parameters — blueprint §5.2, BP-PARAM-001, BP-PARAM-012', () => {
  /** A generated password disclosed to the deployer, of which the workload receives only a hash. */
  const hashed = (source: Doc, hash: Doc = { parameter: 'password', algorithm: 'BCRYPT' }): Fixture => ({
    blueprint: blueprint({
      spec: {
        parameters: { password: source, passwordHash: { hash } },
        nodes: { web: node({ bindings: { passwordHash: { parameter: 'passwordHash' } } }) },
      },
    }),
    components: {
      'components/web.yaml': component({
        spec: {
          type: 'SERVICE',
          workload: {
            source: { image: 'ghcr.io/acme/web:1.2.3' },
            endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } },
            health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
          },
          contract: { inputs: { passwordHash: input({ sensitive: true, target: { envVar: 'PASSWORD_HASH' } }) }, outputs: {} },
        },
      }),
    },
  });
  const disclosed = { generator: { byteLength: 24, encoding: 'BASE64URL' }, ui: { label: 'Password' } };

  it('accepts a bound hash of a disclosed, generated password that nothing else binds', async () => {
    await assertClean(hashed(disclosed));
    await assertStructurallyValid(build(hashed(disclosed)));
  });

  it('ERR_UNBOUND_PARAMETER when the hashed source carries no ui, so nobody could ever read it — BP-PARAM-001', async () => {
    await assertReportsExactly(hashed({ generator: { byteLength: 24 } }), ['ERR_UNBOUND_PARAMETER']);
  });

  it('ERR_INVALID_HASHED_PARAMETER when the source is submitted rather than generated', async () => {
    await assertReports(hashed({ ui: { label: 'Password' } }), 'ERR_INVALID_HASHED_PARAMETER');
  });

  it('ERR_UNKNOWN_PARAMETER when the hash names no declared parameter', async () => {
    await assertReports(hashed(disclosed, { parameter: 'missing', algorithm: 'ARGON2ID' }), 'ERR_UNKNOWN_PARAMETER');
  });

  it('ERR_INVALID_HASHED_PARAMETER when a bcrypt source encodes past 72 characters, and not at 72', async () => {
    await assertReportsExactly(hashed({ generator: { byteLength: 37 }, ui: { label: 'Password' } }), ['ERR_INVALID_HASHED_PARAMETER']);
    await assertClean(hashed({ generator: { byteLength: 36 }, ui: { label: 'Password' } }));
    await assertClean(hashed({ generator: { byteLength: 54, encoding: 'BASE64' }, ui: { label: 'Password' } }));
    await assertClean(hashed({ generator: { byteLength: 40 }, ui: { label: 'Password' } }, { parameter: 'password', algorithm: 'ARGON2ID' }));
  });
});

/* ------------------------------------------------------------ catalog policy */

/**
 * The catalog's own rules (lib/policy.ts), each failing on a fixture built to
 * break it and passing on one that keeps it. They run apart from the semantic
 * phase, so these cases call the policy checks alone.
 */
const policyFindings = async (fixture: Fixture): Promise<Diagnostic[]> => runPolicyChecks(await contextForItem(readItem(build(fixture))));

async function policyCodes(fixture: Fixture): Promise<string[]> {
  return (await policyFindings(fixture)).map((d) => `${d.code} ${d.where}`);
}

async function assertPolicyReports(fixture: Fixture, code: string): Promise<void> {
  const found = await policyCodes(fixture);
  assert.ok(found.some((one) => one.startsWith(`${code} `)), `expected ${code}, got ${found.join('; ') || 'no findings'}`);
}

async function assertPolicyLacks(fixture: Fixture, code: string): Promise<void> {
  const found = await policyCodes(fixture);
  assert.deepEqual(found.filter((one) => one.startsWith(`${code} `)), []);
}

/** A web workload whose endpoint, probe and `command` are given. */
const workload = (over: Doc = {}): Doc => ({
  source: { image: 'ghcr.io/acme/web:1.2.3' },
  endpoints: { primary: { targetPort: 8080, protocol: 'HTTP' } },
  health: { readiness: { http: { endpoint: 'primary', path: '/healthz' } } },
  ...over,
});

const webWith = (over: { workload?: Doc; inputs?: Doc; outputs?: Doc } = {}): Doc =>
  component({ spec: { type: 'SERVICE', workload: workload(over.workload), contract: { inputs: over.inputs ?? {}, outputs: over.outputs ?? {} } } });

describe('catalog policy — the default fixture', () => {
  it('reports nothing for a well-formed item', async () => {
    assert.deepEqual(await policyCodes({}), []);
  });
});

describe('catalog policy — images, CATALOG_AWAITS_IMAGE', () => {
  it('fails on a workload that waits for its build, and passes once it names an image', async () => {
    const build = { dockerfile: 'Dockerfile' };
    const waiting = webWith({ workload: { build } });
    delete ((waiting['spec'] as Doc)['workload'] as Doc)['source'];
    await assertPolicyReports({ components: { 'components/web.yaml': waiting } }, 'CATALOG_AWAITS_IMAGE');
    await assertPolicyLacks({ components: { 'components/web.yaml': webWith() } }, 'CATALOG_AWAITS_IMAGE');
  });
});

describe('catalog policy — required inputs, CATALOG_REQUIRED_WITHOUT_DEFAULT', () => {
  const componentItem = (inputOver: Doc): Fixture => ({
    blueprint: null,
    listing: listing({ spec: { itemType: 'COMPONENT' } }),
    components: { 'components/web.yaml': webWith({ inputs: { token: input(inputOver) } }) },
  });

  it('fails on a COMPONENT item input that states neither required nor a default', async () => {
    await assertPolicyReports(componentItem({}), 'CATALOG_REQUIRED_WITHOUT_DEFAULT');
  });

  it('passes once the input says required, either way, or carries a default', async () => {
    await assertPolicyLacks(componentItem({ required: false }), 'CATALOG_REQUIRED_WITHOUT_DEFAULT');
    await assertPolicyLacks(componentItem({ required: true }), 'CATALOG_REQUIRED_WITHOUT_DEFAULT');
    await assertPolicyLacks(componentItem({ default: 'x' }), 'CATALOG_REQUIRED_WITHOUT_DEFAULT');
  });

  it('leaves a BLUEPRINT item to BP-PARAM-003, which checks the node that deploys it', async () => {
    await assertPolicyLacks({ components: { 'components/web.yaml': webWith({ inputs: { token: input() } }) } }, 'CATALOG_REQUIRED_WITHOUT_DEFAULT');
  });
});

describe('catalog policy — ports, CATALOG_PRIVILEGED_PORT and CATALOG_PORT_INPUT_MISMATCH', () => {
  const on = (port: number, inputs: Doc = {}): Fixture => ({
    components: {
      'components/web.yaml': webWith({ workload: { endpoints: { primary: { targetPort: port, protocol: 'HTTP' } } }, inputs }),
    },
  });

  it('fails on a target port below 1024', async () => {
    await assertPolicyReports(on(80), 'CATALOG_PRIVILEGED_PORT');
  });

  it('passes at 1024 and above', async () => {
    await assertPolicyLacks(on(1024), 'CATALOG_PRIVILEGED_PORT');
  });

  it('fails when a listen-port input defaults to a port no endpoint listens on', async () => {
    await assertPolicyReports(on(8080, { port: input({ default: '3000', target: { envVar: 'PORT' } }) }), 'CATALOG_PORT_INPUT_MISMATCH');
    await assertPolicyReports(on(8080, { listen: input({ default: 3000, target: { envVar: 'APP_PORT' } }) }), 'CATALOG_PORT_INPUT_MISMATCH');
  });

  it('passes when the default is a target port', async () => {
    await assertPolicyLacks(on(8080, { port: input({ default: '8080', target: { envVar: 'PORT' } }) }), 'CATALOG_PORT_INPUT_MISMATCH');
  });

  it('passes an input bound from another node, which is that node\'s port', async () => {
    const fixture: Fixture = {
      blueprint: blueprint({
        spec: {
          nodes: {
            db: { componentRef: './components/db.yaml', bindings: { host: { value: 'db.example.com' } } },
            web: node({ bindings: { dbPort: { node: 'db', output: 'port' } } }),
          },
        },
      }),
      components: {
        'components/db.yaml': externalDatabase({
          contract: {
            inputs: { host: { description: 'Hostname of the database.', schema: { type: 'string' } } },
            outputs: {
              host: { description: 'Hostname.', schema: { type: 'string' }, from: { input: 'host' } },
              port: { description: 'Port.', schema: { type: 'integer' }, from: { value: 5432 } },
            },
          },
        }),
        'components/web.yaml': webWith({ inputs: { dbPort: input({ schema: { type: 'integer' }, default: 5432, target: { envVar: 'DB_PORT' } }) } }),
      },
    };
    await assertPolicyLacks(fixture, 'CATALOG_PORT_INPUT_MISMATCH');
  });
});

describe('catalog policy — readiness, CATALOG_SERVICE_WITHOUT_READINESS', () => {
  it('fails on a SERVICE with no readiness probe', async () => {
    const bare = webWith({ workload: { health: {} } });
    await assertPolicyReports({ blueprint: blueprint({ spec: { nodes: { web: node({ exposure: {} }) } } }), components: { 'components/web.yaml': bare } }, 'CATALOG_SERVICE_WITHOUT_READINESS');
  });

  it('passes with one', async () => {
    await assertPolicyLacks({}, 'CATALOG_SERVICE_WITHOUT_READINESS');
  });
});

describe('catalog policy — readiness, CATALOG_READINESS_DELAY', () => {
  const probe = (seconds?: number): Doc => ({
    http: { endpoint: 'primary', path: '/health' },
    ...(seconds === undefined ? {} : { initialDelaySeconds: seconds }),
  });
  const probed = (health: Doc): Fixture => ({ components: { 'components/web.yaml': webWith({ workload: { health } }) } });

  it('fails when readiness waits longer than the startup probe beside it', async () => {
    await assertPolicyReports(probed({ startup: probe(30), readiness: probe(31) }), 'CATALOG_READINESS_DELAY');
    await assertPolicyReports(probed({ startup: probe(), readiness: probe(1) }), 'CATALOG_READINESS_DELAY');
  });

  it('passes when it waits no longer', async () => {
    await assertPolicyLacks(probed({ startup: probe(30), readiness: probe(30) }), 'CATALOG_READINESS_DELAY');
    await assertPolicyLacks(probed({ startup: probe(30), readiness: probe() }), 'CATALOG_READINESS_DELAY');
  });

  it('allows 30 s and no more without a startup probe', async () => {
    await assertPolicyLacks(probed({ readiness: probe(30) }), 'CATALOG_READINESS_DELAY');
    await assertPolicyReports(probed({ readiness: probe(31) }), 'CATALOG_READINESS_DELAY');
  });
});

describe('catalog policy — start order, CATALOG_START_ORDER', () => {
  const address = { address: { description: 'Where it answers.', schema: { type: 'string' }, from: { endpoint: 'primary', property: 'privateAddress' } } };
  const source = { image: 'ghcr.io/acme/part:1.2.3' };
  const calls = (...names: string[]): Doc =>
    Object.fromEntries(names.map((name) => [`${name}Address`, input({ required: true, target: { envVar: `${name.toUpperCase()}_ADDRESS` } })]));
  const job = (...names: string[]): Doc => component({ spec: { type: 'JOB', workload: { source }, contract: { inputs: calls(...names), outputs: {} } } });
  const part = (name: string, over: Doc = {}): Doc => ({ componentRef: `./components/${name}.yaml`, compute: { profile: 'general.standard.small' }, ...over });
  const bound = (...names: string[]): Doc => ({ bindings: Object.fromEntries(names.map((name) => [`${name}Address`, { node: name, output: 'address' }])) });
  const ready = (name: string): Doc => ({ node: name, condition: 'READY' });
  const succeeded = (name: string): Doc => ({ node: name, condition: 'SUCCEEDED' });

  /** A server on a database, and the jobs that set both up. */
  const app = (nodes: Doc, jobs: Doc): Fixture => ({
    blueprint: blueprint({ spec: { nodes: { db: part('db', { volumes: { data: { sizeGiB: 5 } } }), ...nodes } } }),
    components: {
      'components/db.yaml': webWith({ workload: { volumes: { data: { mountPath: '/data', minSizeGiB: 1 } } }, outputs: address }),
      'components/server.yaml': webWith({ inputs: calls('db'), outputs: address }),
      ...jobs,
    },
  });
  const reported = async (fixture: Fixture): Promise<string[]> =>
    (await policyFindings(fixture)).filter(({ code }) => code === 'CATALOG_START_ORDER').map(({ message }) => message);

  it('fails on a server that does not wait for its database', async () => {
    assert.deepEqual(await reported(app({ server: part('server', bound('db')) }, {})), ['server calls db and does not wait for it']);
    assert.deepEqual(await reported(app({ server: part('server', { ...bound('db'), startAfter: [ready('db')] }) }, {})), []);
  });

  it('fails on one job that prepares the database and then needs the server (#265)', async () => {
    const fixture = app(
      {
        server: part('server', { ...bound('db'), startAfter: [ready('db')] }),
        setup: part('setup', { ...bound('db', 'server'), startAfter: [ready('db')] }),
      },
      { 'components/setup.yaml': job('db', 'server') },
    );
    assert.deepEqual(await reported(fixture), [
      'setup calls server and does not wait for it',
      'server and the job setup both call db, and neither waits for the other',
    ]);
  });

  it('fails on a server that starts beside the job that prepares its database, and passes once it waits', async () => {
    const split = (server: Doc[]): Fixture =>
      app(
        {
          schema: part('schema', { ...bound('db'), startAfter: [ready('db')] }),
          server: part('server', { ...bound('db'), startAfter: server }),
          namespace: part('namespace', { ...bound('server'), startAfter: [ready('server')] }),
        },
        { 'components/schema.yaml': job('db'), 'components/namespace.yaml': job('server') },
      );
    assert.deepEqual(await reported(split([ready('db')])), ['server and the job schema both call db, and neither waits for the other']);
    assert.deepEqual(await reported(split([succeeded('schema')])), []);
  });
});

/** The first 24 bytes of a PNG: signature, then the IHDR chunk's length, type, width and height. */
const png = (width: number, height: number): Buffer => {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12, 'latin1');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
};

/** A RIFF WebP header whose first chunk is `fourcc`, with `payload` at the chunk's data. */
const webp = (fourcc: string, payload: Buffer): Buffer => {
  const bytes = Buffer.alloc(20 + Math.max(payload.length, 12));
  bytes.write('RIFF', 0, 'latin1');
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WEBP', 8, 'latin1');
  bytes.write(fourcc, 12, 'latin1');
  bytes.writeUInt32LE(payload.length, 16);
  payload.copy(bytes, 20);
  return bytes;
};

/** Lossy: a key frame tag, the start code 9d 01 2a, then 14-bit width and height. */
const webpLossy = (width: number, height: number): Buffer => {
  const payload = Buffer.alloc(10);
  Buffer.from([0x9d, 0x01, 0x2a]).copy(payload, 3);
  payload.writeUInt16LE(width, 6);
  payload.writeUInt16LE(height, 8);
  return webp('VP8 ', payload);
};

/** Lossless: the signature 2f, then width - 1 and height - 1 packed into 14 bits each. */
const webpLossless = (width: number, height: number): Buffer => {
  const payload = Buffer.alloc(5);
  payload[0] = 0x2f;
  payload.writeUInt32LE(((width - 1) | ((height - 1) << 14)) >>> 0, 1);
  return webp('VP8L', payload);
};

/** Extended: flags, three reserved bytes, then width - 1 and height - 1 in 24 bits each. */
const webpExtended = (width: number, height: number): Buffer => {
  const payload = Buffer.alloc(10);
  payload.writeUIntLE(width - 1, 4, 3);
  payload.writeUIntLE(height - 1, 7, 3);
  return webp('VP8X', payload);
};

/** SOI, an APP0 segment to step over, then a baseline SOF0 carrying height and width. */
const jpeg = (width: number, height: number): Buffer => {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]);
  const sof0 = Buffer.alloc(19);
  sof0.writeUInt16BE(0xffc0, 0);
  sof0.writeUInt16BE(17, 2);
  sof0[4] = 8;
  sof0.writeUInt16BE(height, 5);
  sof0.writeUInt16BE(width, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof0]);
};

describe('catalog policy — media, CATALOG_ICON_SIZE and CATALOG_SCREENSHOT_SIZE', () => {
  const withIcon = (data: Buffer): Fixture => ({ bytes: { 'media/icon.png': data }, listing: listing({ spec: { icon: 'media/icon.png' } }) });

  it('reads the dimensions from a PNG, WebP or JPEG header', () => {
    assert.deepEqual(imageDimensions(png(512, 256)), { width: 512, height: 256 });
    assert.deepEqual(imageDimensions(webpLossy(1920, 1080)), { width: 1920, height: 1080 });
    assert.deepEqual(imageDimensions(webpLossless(1280, 720)), { width: 1280, height: 720 });
    assert.deepEqual(imageDimensions(webpExtended(5000, 300)), { width: 5000, height: 300 });
    assert.deepEqual(imageDimensions(jpeg(1600, 900)), { width: 1600, height: 900 });
    assert.equal(imageDimensions(Buffer.from('not an image')), null);
  });

  it('fails on an icon under 256 px, one that is not square, and one it cannot read', async () => {
    await assertPolicyReports(withIcon(png(128, 128)), 'CATALOG_ICON_SIZE');
    await assertPolicyReports(withIcon(png(512, 256)), 'CATALOG_ICON_SIZE');
    await assertPolicyReports(withIcon(Buffer.from('GIF89a')), 'CATALOG_ICON_SIZE');
  });

  it('passes a square icon of 256 px or more', async () => {
    await assertPolicyLacks(withIcon(png(256, 256)), 'CATALOG_ICON_SIZE');
  });

  it('fails on a screenshot over 4096 px a side, and passes one within it', async () => {
    const shot = (width: number): Fixture => ({
      bytes: { 'media/screenshots/01.png': png(width, 1080) },
      listing: listing({ spec: { screenshots: [{ file: 'media/screenshots/01.png' }] } }),
    });
    await assertPolicyReports(shot(5000), 'CATALOG_SCREENSHOT_SIZE');
    await assertPolicyLacks(shot(1920), 'CATALOG_SCREENSHOT_SIZE');
  });

  it('reads a WebP or JPEG screenshot the same way', async () => {
    const shot = (file: string, data: Buffer): Fixture => ({
      bytes: { [file]: data },
      listing: listing({ spec: { screenshots: [{ file }] } }),
    });
    await assertPolicyReports(shot('media/screenshots/01.webp', webpExtended(5000, 300)), 'CATALOG_SCREENSHOT_SIZE');
    await assertPolicyLacks(shot('media/screenshots/01.webp', webpLossy(1920, 1080)), 'CATALOG_SCREENSHOT_SIZE');
    await assertPolicyReports(shot('media/screenshots/01.jpg', jpeg(4097, 100)), 'CATALOG_SCREENSHOT_SIZE');
    await assertPolicyLacks(shot('media/screenshots/01.jpg', jpeg(1600, 900)), 'CATALOG_SCREENSHOT_SIZE');
  });
});

describe('catalog policy — text hygiene, CATALOG_LINE_ENDINGS and CATALOG_INTERNAL_REFERENCE', () => {
  it('fails on a carriage return in a text file, and passes LF', async () => {
    await assertPolicyReports({ raw: { 'components/notes.txt': 'one\r\ntwo\r\n' } }, 'CATALOG_LINE_ENDINGS');
    await assertPolicyLacks({ raw: { 'components/notes.txt': 'one\ntwo\n' } }, 'CATALOG_LINE_ENDINGS');
  });

  it('fails on an internal run id in a comment, and passes an issue reference', async () => {
    const commented = (comment: string): Fixture => ({ raw: { 'components/web.yaml': `# ${comment}\n${YAML.stringify(component())}` } });
    await assertPolicyReports(commented('Seen in catalog run ab12cd34e.'), 'CATALOG_INTERNAL_REFERENCE');
    await assertPolicyReports(commented('Seen in a live deploy test (catalog run\n#   ab12cd34e).'), 'CATALOG_INTERNAL_REFERENCE');
    await assertPolicyLacks(commented('Seen in a live deploy test (platform-api#1446).'), 'CATALOG_INTERNAL_REFERENCE');
    await assertPolicyLacks(commented('Built from upstream commit de722ab1b.'), 'CATALOG_INTERNAL_REFERENCE');
  });
});

describe('catalog policy — command wrappers', () => {
  it('knows a wrapper from a command that merely takes -c', () => {
    assert.equal(isCommandWrapper(['sh', '-c', 'exec x']), true);
    assert.equal(isCommandWrapper(['/opt/venv/bin/python', '-c', 'print(1)']), true);
    assert.equal(isCommandWrapper(['perl', '-e', '1']), true);
    assert.equal(isCommandWrapper(['node', '-e', '1']), true);
    assert.equal(isCommandWrapper(['postgres', '-c', 'max_wal_size=1GB']), false);
  });
});

describe('catalog policy — secrets in URLs, CATALOG_URL_UNSAFE_SECRET', () => {
  const direct = 'export DATABASE_URL="postgresql://app:${PG_PASSWORD}@${PG_ADDRESS}/app"\nexec web';
  const composing = (schema: Doc, script = direct): Fixture => ({
    components: {
      'components/web.yaml': webWith({
        workload: { command: ['sh', '-c', script] },
        inputs: { pgPassword: input({ schema, sensitive: true, required: true, target: { envVar: 'PG_PASSWORD' } }) },
      }),
    },
  });

  it('decides which patterns admit only unreserved characters', () => {
    assert.equal(isURLSafePattern('^[A-Za-z0-9._~-]+$'), true);
    assert.equal(isURLSafePattern('^[0-9a-f]{64}$'), true);
    assert.equal(isURLSafePattern('^[A-Za-z0-9._~+/=-]+$'), false);
    assert.equal(isURLSafePattern('^.+$'), false);
    assert.equal(isURLSafePattern(undefined), false);
  });

  it('fails on a password written into a URL with no pattern, or a pattern admitting / + =', async () => {
    await assertPolicyReports(composing({ type: 'string' }), 'CATALOG_URL_UNSAFE_SECRET');
    await assertPolicyReports(composing({ type: 'string', pattern: '^[A-Za-z0-9._~+/=-]+$' }), 'CATALOG_URL_UNSAFE_SECRET');
  });

  it('follows a password through another variable of the script, and not through a command that may encode it', async () => {
    const through = (auth: string): string => `${auth}\nexport DATABASE_URL="postgresql://\${db_auth}@\${PG_ADDRESS}/app"\nexec web`;
    const held = through('login="app:${PG_PASSWORD}"\ndb_auth="$login"');
    await assertPolicyReports(composing({ type: 'string' }, held), 'CATALOG_URL_UNSAFE_SECRET');
    await assertPolicyLacks(composing({ type: 'string', pattern: '^[A-Za-z0-9._~-]+$' }, held), 'CATALOG_URL_UNSAFE_SECRET');
    await assertPolicyLacks(composing({ type: 'string' }, through('db_auth="app:$(encode "$PG_PASSWORD")"')), 'CATALOG_URL_UNSAFE_SECRET');
  });

  it('passes one confined to URL-safe characters', async () => {
    await assertPolicyLacks(composing({ type: 'string', pattern: '^[A-Za-z0-9._~-]+$' }), 'CATALOG_URL_UNSAFE_SECRET');
  });
});
