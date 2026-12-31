/** The release bundle and what counts as a break (`scripts/contracts.ts`). */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';

import { unzipSync } from 'fflate';

import {
  EXTRA_FILES,
  KINDS,
  breaks,
  buildIndex,
  bundleFiles,
  marksBreak,
  pack,
  type Files,
} from '../scripts/contracts.ts';
import { ITEM_DIRS, rel } from './lib/paths.ts';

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
const release = { version: '1.2.3', commit: 'a'.repeat(40) };

describe('release index', () => {
  it('describes an item', () => {
    const [item] = buildIndex(files()).items;
    assert.equal(item?.slug, 'demo');
    assert.equal(item?.kind, 'listing');
    assert.equal(item?.path, demo);
    assert.deepEqual(item?.revisions, { 'blueprint.yaml': 3 });
  });

  it('gives an item a new digest when only an image or its listing changes', () => {
    const digest = (changes = {}) => buildIndex(files(changes)).items[0]?.digest;
    assert.equal(digest(), digest());
    assert.notEqual(digest(), digest({ [`${demo}/media/icon.png`]: text('new') }));
    assert.notEqual(digest(), digest({ [`${demo}/listing.yaml`]: text('new') }));
  });

  it('refuses one slug in two folders', () => {
    const clash = files({ 'engines/templates/demo/.musher/listing.yaml': text('x') });
    assert.throws(() => buildIndex(clash), /one slug/);
  });
});

describe('breaks', () => {
  const released = buildIndex(files());
  const after = (changes: Record<string, Uint8Array | null>) => breaks(released, buildIndex(files(changes)));
  const gone = Object.fromEntries([...files().keys()].filter((f) => f.startsWith(demo)).map((f) => [f, null]));

  it('reports an item that is gone, one that changed kind and a lowered revision', () => {
    assert.deepEqual(after(gone), ['demo: gone']);
    const moved = { ...gone, 'harnesses/templates/demo/.musher/listing.yaml': text('x') };
    assert.deepEqual(after(moved), ['demo: was a listing, now a hosted-agent-template']);
    assert.equal(after({ [`${demo}/blueprint.yaml`]: document(2) }).length, 1);
  });

  it('follows an item out of the folder it was released from, which ships nothing', () => {
    const former = 'hosted-agents/templates/agent/.musher/blueprint.yaml';
    const had = buildIndex(files({ [former]: document(2) }));
    const now = (revision: number) => buildIndex(files({ 'harnesses/templates/agent/.musher/blueprint.yaml': document(revision) }));
    assert.deepEqual(breaks(had, now(2)), []);
    assert.equal(breaks(had, now(1)).length, 1);
    assert.deepEqual(breaks(had, buildIndex(files())), ['agent: gone']);
    assert.ok(!bundleFiles(files({ [former]: document(2) }), release).has(former));
  });

  it('accepts a raised revision, a new item and a dropped component', () => {
    const added = 'listings/apps/other/.musher/blueprint.yaml';
    assert.deepEqual(after({ [`${demo}/blueprint.yaml`]: document(4), [added]: document(1) }), []);
    const had = buildIndex(files({ [`${demo}/components/web.yaml`]: document(1) }));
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
    assert.deepEqual(buildIndex(bundled).items.map((item) => item.slug), ['demo']);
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
