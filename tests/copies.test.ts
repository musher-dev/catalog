/**
 * Shared components (`scripts/shared-components.ts`): an app's component with the
 * name of an item under `listings/components/` is a copy of that item's, byte for
 * byte, unless the app is listed with a reason for a version of its own. A few
 * copies have their source in another app, and `FROM_APPS` lists them.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

import YAML from 'yaml';

import { FROM_APPS, OWN_VERSIONS, copies, itemOf, raised, stale, sync } from '../scripts/shared-components.ts';
import { type Item, discoverItems } from './lib/catalog.ts';
import { REPO_ROOT, STOREFRONT_DIRS, rel } from './lib/paths.ts';
import { sha256, undeployed } from './lib/revisions.ts';

/** The files under *items* that say the same as another one, comments and revisions aside, and are no copy that `sync` writes. */
function byHand(items: Item[], known: ReturnType<typeof copies>): string[][] {
  const written = new Set(known.map(({ file }) => file));
  const files = items.flatMap((item) => item.componentPaths).filter((file) => !written.has(file));
  const same: Record<string, string[]> = {};
  for (const file of files) (same[JSON.stringify((YAML.parse(fs.readFileSync(file, 'utf8')) as { spec: unknown }).spec)] ??= []).push(file);
  return Object.values(same).filter((group) => group.length > 1);
}

describe('shared components', () => {
  const all = copies();

  it('finds copies', () => {
    assert.ok(all.length > 0);
  });

  it('every copy equals its source, byte for byte', () => {
    const drifted = stale(all).map(({ name }) => name);
    assert.deepEqual(drifted, [], 'change the source, under listings/components/ or in the app that FROM_APPS names, then run `task components:sync`');
  });

  it('every copy that FROM_APPS lists is one, and the app it names holds the source', () => {
    const from = new Map(all.flatMap((copy) => (copy.from === undefined ? [] : [[copy.name, copy.from.slug]])));
    assert.deepEqual(Object.fromEntries(from), FROM_APPS);
  });

  it('nobody keeps a copy by hand', () => {
    const found = byHand(discoverItems(STOREFRONT_DIRS), all).map((group) => group.map(rel).join(' and '));
    assert.deepEqual(found, [], 'these say the same: name one the source, in FROM_APPS or as an item under listings/components/');
  });

  it('`task sync` writes the copies before the lists that it reads from them', () => {
    const { tasks } = YAML.parse(fs.readFileSync(path.join(REPO_ROOT, 'Taskfile.yml'), 'utf8')) as { tasks: Record<string, { cmds: string[] }> };
    const at = (script: string): number => (tasks['sync']?.cmds ?? []).findIndex((command) => command.endsWith(script));
    assert.ok(at('components:sync') >= 0 && at('components:sync') < at('lists:build'));
  });

  it('takes a language model from the LLM Endpoint item, whatever the app calls it', () => {
    const models = all.filter(({ file }) => path.basename(file) === 'llm.yaml');
    assert.ok(models.length > 0);
    assert.deepEqual([...new Set(models.map(({ source }) => itemOf(source)))], ['llm-endpoint']);
  });

  it('every version of its own is still one, and says why', () => {
    const possible = new Map(copies(undefined, undefined, {}).map((copy) => [copy.name, copy]));
    for (const [name, why] of Object.entries(OWN_VERSIONS)) {
      const copy = possible.get(name);
      assert.ok(copy !== undefined, `${name} is no copy of anything: remove it from OWN_VERSIONS`);
      assert.equal(stale([copy]).length, 1, `${name} equals its source: remove it from OWN_VERSIONS`);
      assert.ok(why.trim().length >= 20, `${name} gives no reason`);
    }
  });
});

describe('shared component rules', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shared-components-'));
  after(() => fs.rmSync(root, { recursive: true }));

  const write = (file: string, text: string): string => {
    const absolute = path.join(root, file);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, text);
    return text;
  };
  const text = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8');
  const document = (revision: number, more = ''): string => `kind: X\nmetadata:\n  revision: ${revision}\n${more}`;
  const record = (revision: number, of: string) => ({ revision, sha256: sha256(of) });

  const source = 'components/db/.musher/components/db.yaml';
  const found = (own = {}) => copies(discoverItems(path.join(root, 'apps')), path.join(root, 'components'), own);

  it('writes the copies and raises each revision once', () => {
    const ref = 'spec:\n  nodes:\n    db:\n      componentRef: ./components/db.yaml\n';
    const old = document(4, 'image: a\n');
    write(source, document(4, 'image: b\n'));
    const held = write('apps/one/.musher/components/db.yaml', old);
    const one = write('apps/one/.musher/blueprint.yaml', document(2, ref));
    // It names the component, and does not hold it yet.
    const two = write('apps/two/.musher/blueprint.yaml', document(7, ref));
    write('apps/own/.musher/components/db.yaml', document(1, 'image: own\n'));

    const ledger = {
      'db/components/db.yaml': record(4, old),
      'one/components/db.yaml': record(4, held),
      'one/blueprint.yaml': record(2, one),
      'two/blueprint.yaml': record(7, two),
    };
    const own = { 'own/db': 'a reason' };
    assert.deepEqual(found(own).map(({ name }) => name), ['one/db', 'two/db']);

    sync(found(own), ledger);
    const wanted = document(5, 'image: b\n');
    assert.deepEqual([source, 'apps/one/.musher/components/db.yaml', 'apps/two/.musher/components/db.yaml'].map(text), [wanted, wanted, wanted]);
    assert.deepEqual(['one', 'two'].map((app) => text(`apps/${app}/.musher/blueprint.yaml`)), [document(3, ref), document(8, ref)]);
    assert.equal(text('apps/own/.musher/components/db.yaml'), document(1, 'image: own\n'));

    assert.deepEqual(sync(found(own), ledger), [], 'a second run changes nothing');
  });

  it('raises a source above the version that an app gives up for it', () => {
    const held = document(4, 'image: b\n');
    write(source, held);
    const older = write('apps/one/.musher/components/db.yaml', document(4, 'image: its own\n'));
    const ledger = { 'db/components/db.yaml': record(4, held), 'one/components/db.yaml': record(4, older) };
    sync(found({ 'own/db': 'a reason', 'two/db': 'a reason' }), ledger);
    assert.deepEqual([source, 'apps/one/.musher/components/db.yaml'].map(text), [document(5, 'image: b\n'), document(5, 'image: b\n')]);
  });

  it('writes a copy from another app, and raises the revisions of both', () => {
    const ref = 'spec:\n  nodes:\n    engine:\n      componentRef: ./components/engine.yaml\n';
    const old = document(2, 'spec: {image: a}\n');
    const copied = `# Held by hand until now.\n${document(3, 'spec: {image: a}\n')}`;
    write('apps/maker/.musher/components/engine.yaml', document(2, 'spec: {image: b}\n'));
    const maker = write('apps/maker/.musher/blueprint.yaml', document(5, ref));
    write('apps/user/.musher/components/engine.yaml', copied);
    const user = write('apps/user/.musher/blueprint.yaml', document(8, ref));
    const ledger = {
      'maker/components/engine.yaml': record(2, old),
      'maker/blueprint.yaml': record(5, maker),
      'user/components/engine.yaml': record(3, copied),
      'user/blueprint.yaml': record(8, user),
    };
    const apps = () => discoverItems(path.join(root, 'apps')).filter(({ slug }) => ['maker', 'user'].includes(slug));
    const fromMaker = () => copies(apps(), path.join(root, 'components'), {}, { 'user/engine': 'maker' });
    assert.deepEqual(copies(apps(), path.join(root, 'components'), {}, {}), [], 'a name that no list has is no copy');
    assert.deepEqual(stale(fromMaker()).map(({ name }) => name), ['user/engine']);

    sync(fromMaker(), ledger);
    const wanted = document(4, 'spec: {image: b}\n');
    assert.deepEqual(['maker', 'user'].map((app) => text(`apps/${app}/.musher/components/engine.yaml`)), [wanted, wanted]);
    assert.deepEqual(['maker', 'user'].map((app) => text(`apps/${app}/.musher/blueprint.yaml`)), [document(6, ref), document(9, ref)]);
    assert.deepEqual(stale(fromMaker()), []);

    assert.deepEqual(byHand(apps(), fromMaker()), []);
    assert.equal(byHand(apps(), []).length, 1, 'the same copy, when no list has it');
  });

  it('leaves a revision that was raised by hand', () => {
    assert.equal(raised(document(6), 4), document(6));
    assert.equal(raised(document(4), 4), document(5));
    assert.throws(() => raised('kind: X\n', 1));
  });

  it('refuses a component that changed under a blueprint that did not', () => {
    const held = { 'one/components/db.yaml': record(1, 'a'), 'one/blueprint.yaml': record(3, 'x') };
    const now = { ...held, 'one/components/db.yaml': record(2, 'b') };
    assert.equal(undeployed(held, now).length, 1);
    assert.deepEqual(undeployed(held, { ...now, 'one/blueprint.yaml': record(4, 'y') }), []);
    assert.deepEqual(undeployed(held, held), []);
    // An item that is one component has no blueprint, and a new item is not held.
    assert.deepEqual(undeployed({ 'db/components/db.yaml': record(1, 'a') }, { 'db/components/db.yaml': record(2, 'b') }), []);
    assert.deepEqual(undeployed({}, now), []);
  });
});
