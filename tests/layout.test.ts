/**
 * Item layout — the folder structure every catalog item must follow.
 *
 * Two shapes are defined. Blueprint spec §3.1 anchors the item root on
 * `blueprint.yaml`; listing spec §3.1 anchors it on `listing.yaml` for an item
 * that holds no blueprint. Only three names in the tree are fixed —
 * `blueprint.yaml`, `listing.yaml`, and `media/` — so this file tests those and
 * the catalog's own additions on top of them, which docs/item-contracts.md states
 * as hard requirements for a platform sync.
 *
 * Which items hold a blueprint is not tested here. LIST-ITEM-001 binds it to
 * the listing's `itemType` in both directions, so the semantic phase decides it.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  BLUEPRINT_FILE,
  COMPONENTS_DIR,
  CONFIG_FILE,
  LISTING_FILE,
  MEDIA_DIR,
  SLUG_PATTERN,
  discoverItems,
} from './lib/catalog.ts';
import { COVER_SOURCE } from './lib/cover.ts';
import { APPS_DIR, ITEM_DIRS, PROJECT_DIR, STOREFRONT_DIRS, rel } from './lib/paths.ts';
import { readmeOf } from '../scripts/catalog-lists.ts';

/** Extensions listing spec §5 permits for a media path. */
const MEDIA_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

/** What may stand beside `.musher/`: notes for engineers, and the images we build. The import reads neither. */
const PERMITTED_SIBLINGS = new Set([PROJECT_DIR, 'README.md', COVER_SOURCE, 'docker']);

/** What a catalog item directory is allowed to hold at its top level. */
const PERMITTED_ENTRIES = new Set([CONFIG_FILE, LISTING_FILE, BLUEPRINT_FILE, COMPONENTS_DIR, MEDIA_DIR]);

/** A README's sections, in order. Only an app that uses a language model has the fourth (docs/authoring.md). */
const README_SECTIONS = ['What runs', 'How it fits together', 'Why it is set up this way', 'Model access', 'Upgrading'];

const items = discoverItems();

describe('catalog layout', () => {
  for (const dir of ITEM_DIRS) {
    it(`finds an item under ${rel(dir)}/`, () => {
      assert.ok(discoverItems(dir).length > 0, `no item directories found under ${rel(dir)}`);
    });
  }

  it('keeps apps and components in a folder each', () => {
    // LIST-ITEM-001 binds a listing's itemType to whether the item has a Blueprint.
    const misplaced = discoverItems(STOREFRONT_DIRS)
      .filter((item) => (item.blueprintPath !== null) !== item.root.startsWith(APPS_DIR + path.sep))
      .map((item) => item.label);
    assert.deepEqual(misplaced, [], 'an item with a blueprint.yaml belongs in listings/apps/, any other in listings/components/');
  });

  for (const dir of ITEM_DIRS) {
    it(`puts every item in its own directory directly under ${rel(dir)}/`, () => {
      const strays = fs.existsSync(dir)
        ? fs
            .readdirSync(dir, { withFileTypes: true })
            .filter((entry) => !entry.isDirectory() && entry.name !== 'README.md')
            .map((entry) => entry.name)
        : [];
      assert.deepEqual(strays, [], `${rel(dir)}/ holds entries that are not item directories: ${strays.join(', ')}`);
    });
  }

  it('gives no two items one slug, in any folder', () => {
    // Within one folder the directory name *is* the slug, so uniqueness is
    // structural. Across folders it is not: the platform keys a
    // listing by slug alone, so the same name in both would be one listing.
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const item of items) {
      const other = seen.get(item.slug);
      if (other) clashes.push(`${other} and ${item.label}`);
      else seen.set(item.slug, item.label);
    }
    assert.deepEqual(clashes, [], `one slug, two items: ${clashes.join('; ')}`);
  });
});

for (const item of items) {
  describe(item.label, () => {
    it('is named by a valid slug', () => {
      assert.match(item.slug, SLUG_PATTERN);
    });

    it(`is a project whose ${CONFIG_FILE} states its slug and nothing else`, () => {
      // The platform's import names the item by this slug (project v2 §3). An
      // item configures nothing, so the whole file is fixed, and comparing it
      // needs no copy of the project schema.
      const config = path.join(item.root, CONFIG_FILE);
      assert.ok(fs.existsSync(config), `${rel(item.root)} holds no ${CONFIG_FILE}`);
      assert.equal(
        fs.readFileSync(config, 'utf8'),
        `specVersion: v2\nkind: PROJECT\nmetadata:\n  slug: ${item.slug}\nspec: {}\n`,
      );
    });

    it(`holds ${LISTING_FILE}`, () => {
      // The storefront wrapper is what makes a directory a catalog item, and it
      // is the item root for an item holding no blueprint.
      assert.ok(item.listingPath, `${rel(item.root)} holds no ${LISTING_FILE}`);
    });

    it('holds at least one component document', () => {
      assert.ok(item.componentPaths.length > 0, `${rel(item.root)} holds no component document`);
    });

    it(`keeps its component documents under ${COMPONENTS_DIR}/`, () => {
      // `components/` is a convention the spec does not impose — a flat sibling
      // is equally valid — but this corpus keeps it so a reader can find the
      // building blocks of any item in the same place.
      const misplaced = item.componentPaths
        .filter((absolute) => path.dirname(absolute) !== path.join(item.root, COMPONENTS_DIR))
        .map(rel);
      assert.deepEqual(misplaced, []);
    });

    it('holds no unexpected top-level entries', () => {
      const unexpected = item.entries
        .map((entry) => entry.name)
        .filter((name) => !PERMITTED_ENTRIES.has(name))
        .sort();
      assert.deepEqual(
        unexpected,
        [],
        `${rel(item.root)} holds ${unexpected.join(', ')}; permitted: ${[...PERMITTED_ENTRIES].join(', ')}`,
      );
    });

    it(`holds only ${[...PERMITTED_SIBLINGS].join(', ')} beside its documents`, () => {
      const directory = path.dirname(item.root);
      const unexpected = fs.readdirSync(directory).filter((name) => !PERMITTED_SIBLINGS.has(name));
      assert.deepEqual(unexpected, [], `${rel(directory)} holds ${unexpected.join(', ')}`);
    });

    it('uses the .yaml spelling for the two fixed names', () => {
      const wrongSpelling = ['listing.yml', 'blueprint.yml'].filter((name) =>
        fs.existsSync(path.join(item.root, name)),
      );
      assert.deepEqual(wrongSpelling, [], 'the fixed names are blueprint.yaml and listing.yaml');
    });

    it(`ships assets only from ${MEDIA_DIR}/`, () => {
      // listing spec §5: one fixed directory means a reader can find every asset
      // an item ships without first reading its listing, and a publisher can copy
      // that directory without walking the document to work out what to take.
      const wrongExtension = item.mediaPaths
        .filter((absolute) => !MEDIA_EXTENSIONS.has(path.extname(absolute).toLowerCase()))
        .map(rel);
      assert.deepEqual(
        wrongExtension,
        [],
        `media/ may hold only ${[...MEDIA_EXTENSIONS].join(', ')} files`,
      );
    });

    // The templates of hosted agents and engines have one between them, in their folder.
    it('has a README with the sections an engineer looks for', { skip: !item.label.startsWith('listings/') }, () => {
      const readme = readmeOf(item);
      assert.ok(readme !== null, `${path.dirname(item.label)}/README.md is missing: docs/authoring.md#the-readme`);
      const sections = [...fs.readFileSync(readme, 'utf8').matchAll(/^## (.+)$/gm)].map((match) => match[1]);
      const wanted = README_SECTIONS.filter((section) => section !== 'Model access' || sections.includes(section));
      assert.deepEqual(sections, wanted, `${rel(readme)}: docs/authoring.md#the-readme`);
    });

    it('has nothing left to fill in', () => {
      // `task listing:new` marks what a person has to write with TODO.
      const documents = [readmeOf(item), item.listingPath, item.blueprintPath, ...item.componentPaths].filter((file) => file !== null);
      const left = documents.flatMap((file) =>
        fs
          .readFileSync(file, 'utf8')
          .split('\n')
          .flatMap((line, at) => (/\bTODO\b/.test(line) ? [`${rel(file)}:${at + 1}`] : [])),
      );
      assert.deepEqual(left, [], 'write what each TODO asks for, and take the TODO out');
    });

    it('contains no symbolic links', () => {
      // Defence in depth for the containment rules the semantic phase enforces.
      // A link committed inside an item can point anywhere the process can read,
      // and this corpus has no use for one, so the whole class is excluded here.
      assert.deepEqual(item.symlinkPaths.map(rel), []);
    });
  });
}
