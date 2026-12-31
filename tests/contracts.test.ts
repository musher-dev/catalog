/** The release bundle and what counts as a break (`scripts/contracts.ts`). */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { unzipSync } from 'fflate';

import { breaks, releaseNotes } from '../scripts/changes.ts';
import { EXTRA_FILES, buildIndex, bundleFiles, changesOf, contentOf, marksBreak, pack } from '../scripts/contracts.ts';
import { KINDS, readItems, type Files } from '../scripts/items.ts';
import { ITEM_DIRS, REPO_ROOT, rel } from './lib/paths.ts';
import { formatAjvErrors, validatorOf } from './lib/spec-schemas.ts';

const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const document = (revision: number): Uint8Array => text(`metadata:\n  revision: ${revision}\n`);
const demo = 'listings/apps/demo/.musher';
const files = (changes: Record<string, Uint8Array | null> = {}): Files => {
  const all: Record<string, Uint8Array | null> = {
    ...Object.fromEntries(EXTRA_FILES.map((file) => [file, text(file)])),
    'README.md': text('not shipped'),
    'listings/README.md': text('not shipped'),
    'listings/apps/demo/README.md': text('not shipped'),
    'listings/apps/demo/docker/web/Dockerfile': text('not shipped'),
    [`${demo}/listing.yaml`]: text('kind: LISTING\n'),
    [`${demo}/config.yaml`]: text('kind: PROJECT\n'),
    [`${demo}/blueprint.yaml`]: document(3),
    [`${demo}/media/icon.png`]: text('icon'),
    ...changes,
  };
  return new Map(Object.entries(all).filter((entry): entry is [string, Uint8Array] => entry[1] !== null));
};
const release = { version: '1.2.3', commit: 'a'.repeat(40), previous: null, changedIn: () => '1.2.3' };

describe('release index', () => {
  it('describes an item', () => {
    const [item] = [...readItems(files()).values()];
    assert.equal(item?.slug, 'demo');
    assert.equal(item?.kind, 'listing');
    assert.equal(item?.path, demo);
    assert.deepEqual(item?.revisions, { 'blueprint.yaml': 3 });
  });

  it('gives an item a new digest when only an image or its listing changes', () => {
    const digest = (changes = {}) => readItems(files(changes)).get('demo')?.digest;
    assert.equal(digest(), digest());
    assert.notEqual(digest(), digest({ [`${demo}/media/icon.png`]: text('new') }));
    assert.notEqual(digest(), digest({ [`${demo}/listing.yaml`]: text('new') }));
  });

  it('refuses one slug in two folders', () => {
    const clash = files({ 'engines/templates/demo/.musher/listing.yaml': text('x') });
    assert.throws(() => readItems(clash), /one slug/);
  });
});

describe('breaks', () => {
  const released = readItems(files());
  const after = (changes: Record<string, Uint8Array | null>) => breaks(released, readItems(files(changes)));
  const gone = Object.fromEntries([...files().keys()].filter((f) => f.startsWith(demo)).map((f) => [f, null]));

  it('reports an item that is gone, one that changed kind and a lowered revision', () => {
    assert.deepEqual(after(gone), ['demo: gone']);
    const moved = { ...gone, 'harnesses/templates/demo/.musher/listing.yaml': text('x') };
    assert.deepEqual(after(moved), ['demo: was a listing, now a hosted-agent-template']);
    assert.equal(after({ [`${demo}/blueprint.yaml`]: document(2) }).length, 1);
  });

  it('follows an item out of the folder it was released from, which ships nothing', () => {
    const former = 'hosted-agents/templates/agent/.musher/blueprint.yaml';
    const had = readItems(files({ [former]: document(2) }));
    const now = (revision: number) => readItems(files({ 'harnesses/templates/agent/.musher/blueprint.yaml': document(revision) }));
    assert.deepEqual(breaks(had, now(2)), []);
    assert.equal(breaks(had, now(1)).length, 1);
    assert.deepEqual(breaks(had, readItems(files())), ['agent: gone']);
    assert.ok(!bundleFiles(files({ [former]: document(2) }), release).has(former));
  });

  it('accepts a raised revision, a new item and a dropped component', () => {
    const added = 'listings/apps/other/.musher/blueprint.yaml';
    assert.deepEqual(after({ [`${demo}/blueprint.yaml`]: document(4), [added]: document(1) }), []);
    const had = readItems(files({ [`${demo}/components/web.yaml`]: document(1) }));
    assert.deepEqual(breaks(had, released), []);
  });

  it('reads the mark as release-please does', () => {
    for (const marked of ['feat(listings)!: remove x', 'fix!: y', 'feat: x\n\nBREAKING CHANGE: y']) {
      assert.ok(marksBreak(marked), marked);
    }
    for (const plain of ['feat(listings): add x!', 'feat: not a BREAKING CHANGE: here', '']) {
      assert.ok(!marksBreak(plain), plain);
    }
  });
});

describe('release bundle', () => {
  it('holds the content and nothing else, with every file in the release record', () => {
    const bundled = bundleFiles(files(), release);
    const kept = [...bundled.keys()].filter((file) => /README\.md$|Dockerfile$/.test(file));
    assert.deepEqual(kept, [], 'notes for engineers and image sources are not released');
    const record = JSON.parse(new TextDecoder().decode(bundled.get('release.json')));
    assert.deepEqual([record.version, record.tag, record.commit], ['1.2.3', 'v1.2.3', release.commit]);
    const recorded = Object.fromEntries(
      record.interfaces[0].files.map((file: { path: string; sha256: string }) => [file.path, file.sha256]),
    );
    const held = [...bundled].filter(([file]) => file !== 'release.json');
    assert.deepEqual(
      recorded,
      Object.fromEntries(held.map(([file, bytes]) => [file, sha256(bytes)])),
    );
  });

  it('ships a model document, which is no item', () => {
    const model = 'models/acme-one/model.yaml';
    const bundled = bundleFiles(files({ [model]: text('kind: MODEL\n'), 'models/README.md': text('x') }), release);
    assert.ok(bundled.has(model) && !bundled.has('models/README.md'));
    assert.deepEqual([...readItems(bundled).keys()], ['demo']);
  });

  it('refuses to leave a licence file out', () => {
    assert.throws(() => bundleFiles(files({ NOTICE: null }), release), /NOTICE/);
  });

  it('packs the same files to the same bytes, and unpacks to them', () => {
    const bundled = bundleFiles(files(), release);
    const archive = pack(bundled);
    assert.deepEqual(pack(new Map([...bundled].reverse())), archive);
    const unpacked = Object.entries(unzipSync(archive)).map(([file, bytes]) => [file, sha256(bytes)]);
    assert.deepEqual(unpacked.sort(), [...bundled].map(([file, bytes]) => [file, sha256(bytes)]).sort());
  });

  it('ships every folder that holds items', () => {
    assert.deepEqual(Object.keys(KINDS).sort(), ITEM_DIRS.map(rel).sort());
  });
});

describe('changes since the last release', () => {
  const app = (over: { revision?: number; image?: string; volume?: string; parameters?: string; required?: boolean } = {}): Record<string, Uint8Array> => ({
    [`${demo}/listing.yaml`]: text('spec: { displayName: Demo, itemType: BLUEPRINT, lifecycleStage: BETA }\n'),
    [`${demo}/components/web.yaml`]: text(`
metadata: { revision: ${over.revision ?? 1} }
spec:
  contract: { inputs: { secret: { required: ${over.required ?? true} }, size: { default: 1 } } }
  workload: { source: { image: '${over.image ?? 'ghcr.io/example/web:1.0'}' }, volumes: { ${over.volume ?? 'data'}: {} } }
`),
    [`${demo}/blueprint.yaml`]: text(`
metadata: { revision: ${over.revision ?? 1} }
spec:
  parameters: ${over.parameters ?? '{ secret: { generator: {} }, size: {} }'}
  nodes: { web: { componentRef: ./components/web.yaml, bindings: { secret: { parameter: secret }, size: { parameter: size } } } }
`),
  });
  const before = { version: '1.2.2', ...contentOf(files(app())) };
  const since = (now: Files) => changesOf(now, { version: '1.2.3', previous: before });
  const broken = (over: Parameters<typeof app>[0]) => since(files(app({ revision: 2, ...over }))).items[0]?.breaks;

  it('lists what differs and what to do, and counts the rest', () => {
    const other = 'listings/apps/other/.musher/blueprint.yaml';
    const { items, unchanged } = since(files({ ...app({ revision: 2, image: 'ghcr.io/example/web:1.1' }), [other]: document(1) }));
    assert.deepEqual(items.map(({ slug, change, action }) => [slug, change, action]), [['demo', 'CHANGED', 'IMPORT'], ['other', 'ADDED', 'IMPORT']]);
    assert.deepEqual(items[0]?.images, [{ component: 'components/web.yaml', from: 'ghcr.io/example/web:1.0', to: 'ghcr.io/example/web:1.1' }]);
    assert.deepEqual(items[0]?.revisions.map(({ from, to }) => [from, to]), [[1, 2], [1, 2]]);
    assert.deepEqual([items[0]?.breaks, unchanged], [[], 0]);
    assert.deepEqual([since(files(app())).items, since(files(app())).unchanged], [[], 1]);
  });

  it('asks for an item that is gone to be withdrawn', () => {
    const empty = files(Object.fromEntries([...files(app()).keys()].filter((file) => file.startsWith(demo)).map((file) => [file, null])));
    const [item] = since(empty).items;
    assert.deepEqual([item?.change, item?.action, item?.breaks], ['REMOVED', 'WITHDRAW', ['the item is gone']]);
  });

  it('calls a lost parameter, a lost volume and a new question breaking', () => {
    assert.match(String(broken({ parameters: '{ size: {} }', required: false })), /parameter secret is gone/);
    assert.match(String(broken({ volume: 'files' })), /volume web\/data is gone/);
    assert.match(String(broken({ parameters: '{ secret: {}, size: {} }' })), /parameter secret now needs a value/);
    assert.deepEqual(broken({ parameters: '{ secret: {}, size: {} }', required: false }), []);
    assert.deepEqual(broken({ parameters: '{ secret: { generator: {} }, size: {}, extra: {} }' }), []);
  });

  it('lists a model apart, because nobody imports one', () => {
    const { items, models } = since(files({ ...app(), 'models/acme-one/model.yaml': text('kind: MODEL\n') }));
    assert.deepEqual([items, models], [[], [{ slug: 'acme-one', change: 'ADDED' }]]);
  });

  it("links an item's README at the release's own tag", () => {
    const now = files(app({ revision: 2 }));
    assert.match(String(since(now).items[0]?.readme), /blob\/v1\.2\.3\/listings\/apps\/demo\/README\.md$/);
    now.delete('listings/apps/demo/README.md');
    assert.equal(since(now).items[0]?.readme, null);
  });

  it('writes notes that name each item, its image and the reason to stop', () => {
    const notes = releaseNotes(since(files(app({ revision: 2, image: 'ghcr.io/example/web:2.0', volume: 'files' }))));
    assert.match(notes, /\| \[Demo\]\(\S+\) \| web:1\.0 to web:2\.0 \| Import \|/);
    assert.match(notes, /### Read before importing\n\n- \*\*Demo:\*\* volume web\/data is gone/);
    assert.match(releaseNotes(since(files(app()))), /nothing to import/);
  });

  it('keeps both records to their published schemas', () => {
    const now = files({ ...app({ revision: 2 }), 'models/acme-one/model.yaml': text('kind: MODEL\n') });
    const bundled = bundleFiles(now, { ...release, previous: before });
    for (const record of ['index', 'changes']) {
      const schema = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'contracts', `${record}.schema.json`), 'utf8')) as Record<string, unknown>;
      const validate = validatorOf(schema);
      const value: unknown = JSON.parse(new TextDecoder().decode(bundled.get(`${record}.json`)));
      assert.ok(validate(value), `${record}.json:\n${formatAjvErrors(validate.errors)}`);
    }
  });
});
