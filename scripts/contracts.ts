/**
 * The release of this repository's content: what the bundle holds, and whether
 * a change breaks what the last release promised.
 *
 *   node scripts/contracts.ts breaking   (`task contracts:breaking`)
 *   node scripts/contracts.ts changes    (`task contracts:changes`)
 *   node scripts/contracts.ts bundle     (`task contracts:bundle`)
 *
 * The bundle is a ZIP of every item and model document and the licence files, with
 * three files that exist nowhere else: `index.json`, which describes each item; `changes.json`, which
 * says how each differs from the last release and what to do about it; and `release.json`, the release
 * record of engineering-conventions EC-0031, which names the version and the SHA-256 of every other
 * file. `contracts/` holds the schemas of the first two. The paths are the repository's own, with no
 * wrapping directory.
 *
 * Every command reads committed bytes, never the working tree, so an uncommitted
 * or untracked file can neither ship nor hide a break.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { unzipSync, zipSync, type Zippable } from 'fflate';

import { breaks, changesBetween, releaseNotes, type Changes, type Content } from './changes.ts';
import { ITEM_PATH, MODEL_PATH, SHIPPED_ITEM_PATH, compareText, readItems, readModels, sha256, type Files, type Item } from './items.ts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const REPOSITORY = 'catalog-content';
/** The ids `.repo/outputs.toml` declares. */
export const OUTPUT = 'content';
export const INTERFACE = 'items';

/** What ships beside the items. */
export const EXTRA_FILES = [
  'LICENSE',
  'NOTICE',
  'contracts/changes.schema.json',
  'contracts/index.schema.json',
  'docs/media.md',
] as const;

/** An item as a release describes it. The rest of what is known of it is in `changes.json`. */
export type IndexItem = Pick<Item, 'slug' | 'kind' | 'name' | 'type' | 'stage' | 'path' | 'digest' | 'revisions' | 'images'> & {
  /** The release that last changed any file of the item. */
  changed_in: string;
};
export type Index = { schema_version: 2; items: IndexItem[] };

/** Whether a committed file belongs in the bundle. */
export const ships = (file: string): boolean =>
  SHIPPED_ITEM_PATH.test(file) ||
  MODEL_PATH.test(file) ||
  (EXTRA_FILES as readonly string[]).includes(file);

/** The index of *items*. *changedIn* gives the release that last changed an item, by its slug. */
export const buildIndex = (items: ReadonlyMap<string, Item>, changedIn: (slug: string) => string): Index => ({
  schema_version: 2,
  items: [...items.values()].map(({ slug, kind, name, type, stage, path: root, digest, revisions, images }) => ({
    slug, kind, name, type, stage, path: root, digest, revisions, images, changed_in: changedIn(slug),
  })),
});

/** Whether a commit message, or a pull request's title, marks a break as release-please reads it. */
export const marksBreak = (message: string): boolean =>
  /^[a-z]+(\([^()]*\))?!: |^BREAKING[ -]CHANGE: /m.test(message);

export const contentOf = (files: Files): Content => ({ items: readItems(files), models: readModels(files) });

/** What the release before this one held. */
export type Previous = { version: string } & Content;
export type Release = {
  version: string;
  commit: string;
  previous: Previous | null;
  changedIn: (slug: string) => string;
};

/** An item's README at the tag of *version*, or null when *committed* has none. */
const readmeAt = (committed: Files, version: string) => (item: Item): string | null => {
  const file = `${path.posix.dirname(item.path)}/README.md`;
  return committed.has(file) ? `https://github.com/musher-dev/${REPOSITORY}/blob/v${version}/${file}` : null;
};

/** What *committed* changes since the release before it. */
export const changesOf = (committed: Files, { version, previous }: Pick<Release, 'version' | 'previous'>): Changes =>
  changesBetween(previous ?? { items: new Map(), models: new Map() }, contentOf(committed), {
    version,
    previous: previous?.version ?? null,
    readme: readmeAt(committed, version),
  });

/** Every file of the bundle, `index.json`, `changes.json` and `release.json` included. */
export function bundleFiles(committed: Files, { version, commit, previous, changedIn }: Release): Files {
  const missing = EXTRA_FILES.filter((file) => !committed.has(file));
  if (missing.length > 0) throw new Error(`not committed: ${missing.join(', ')}`);
  const items = readItems(committed);
  if (items.size === 0) throw new Error('no item to release');

  const json = (value: unknown): Uint8Array => new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`);
  const files: Files = new Map([...committed].filter(([file]) => ships(file)));
  files.set('index.json', json(buildIndex(items, changedIn)));
  files.set('changes.json', json(changesOf(committed, { version, previous })));
  const record = {
    schema_version: 1,
    repository: REPOSITORY,
    output: OUTPUT,
    version,
    tag: `v${version}`,
    commit,
    interfaces: [
      {
        id: INTERFACE,
        format: 'data',
        compatibility: 'gated',
        files: [...files]
          .map(([file, bytes]) => ({ path: file, sha256: sha256(bytes) }))
          .sort((a, b) => compareText(a.path, b.path)),
      },
    ],
  };
  files.set('release.json', json(record));
  return files;
}

/** The ZIP of *files*. The same files give the same bytes, wherever and whenever it runs. */
export function pack(files: Files): Uint8Array {
  // The earliest date a ZIP holds. fflate writes local time, so it is made in local time.
  const mtime = new Date(1980, 0, 1);
  const entries: Zippable = {};
  for (const file of [...files.keys()].sort(compareText)) entries[file] = files.get(file) as Uint8Array;
  return zipSync(entries, { level: 9, mtime });
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

const git = (...args: string[]): Buffer =>
  execFileSync('git', args, { cwd: REPO_ROOT, maxBuffer: 512 * 1024 * 1024 });
const gitText = (...args: string[]): string => git(...args).toString('utf8').trim();

/** Every file committed at *ref*. */
export function committedFiles(ref: string): Files {
  // Mode 120000 is a symlink: `git archive` would ship its target's name as the content.
  const links = gitText('ls-tree', '-r', ref)
    .split('\n')
    .filter((line) => line.startsWith('120000 '))
    .map((line) => line.split('\t')[1] ?? '')
    .filter(ships);
  if (links.length > 0) throw new Error(`a release holds no symlink: ${links.join(', ')}`);
  const unpacked = unzipSync(git('archive', '--format=zip', ref));
  return new Map(Object.entries(unpacked).filter(([file]) => !file.endsWith('/')));
}

const TAG = /^v(\d+)\.(\d+)\.(\d+)$/;
/** The first release with a bundle and items this reads. v0.1.0 predates both. */
const FIRST = 'v0.2.0';

/** The releases behind HEAD, newest first, without *version*'s own tag. */
function releasesBefore(version: string): string[] {
  const parts = (tag: string): number[] => (TAG.exec(tag) ?? []).slice(1).map(Number);
  const order = (a: string, b: string): number => {
    const [x, y] = [parts(a), parts(b)];
    return (y[0]! - x[0]!) || (y[1]! - x[1]!) || (y[2]! - x[2]!);
  };
  return gitText('tag', '--list', 'v*', '--merged', 'HEAD')
    .split('\n')
    .filter((tag) => TAG.test(tag) && tag !== `v${version}` && order(tag, FIRST) <= 0)
    .sort(order);
}

/** Each item's files at *ref*, as one comparable line. Git already has their digests, so nothing is unpacked. */
function fingerprints(ref: string): Map<string, string> {
  const held = new Map<string, string>();
  for (const line of gitText('ls-tree', '-r', ref).split('\n')) {
    const [meta = '', file = ''] = line.split('\t');
    const [, , slug, inItem] = ITEM_PATH.exec(file) ?? [];
    if (slug !== undefined) held.set(slug, `${held.get(slug) ?? ''}${meta.split(' ')[2]} ${inItem}\n`);
  }
  return held;
}

/** The release that last changed each item, for the release of *version* at HEAD. */
function changedInReleases(version: string): (slug: string) => string {
  const now = fingerprints('HEAD');
  const changed = new Map([...now.keys()].map((slug) => [slug, version]));
  const same = new Set(now.keys());
  for (const tag of releasesBefore(version)) {
    const then = fingerprints(tag);
    for (const slug of same) {
      if (then.get(slug) === now.get(slug)) changed.set(slug, tag.slice(1));
      else same.delete(slug);
    }
    if (same.size === 0) break;
  }
  return (slug) => changed.get(slug) as string;
}

/** release-please's manifest holds the last release's version, and nothing else does. */
const MANIFEST = '.github/release-please/manifest.json';
const versionAtHead = (): string =>
  (JSON.parse(fs.readFileSync(path.join(REPO_ROOT, MANIFEST), 'utf8')) as { '.': string })['.'];

function previousRelease(version: string): Previous | null {
  const [tag] = releasesBefore(version);
  if (tag !== undefined) return { version: tag.slice(1), ...contentOf(committedFiles(tag)) };
  // A clone without tags would otherwise pass by comparing nothing.
  throw new Error('no earlier release tag: fetch the tags, with `git fetch --tags`');
}

function breaking(): void {
  // On main and in a pull request, the manifest still names the last release.
  const last = previousRelease('') as Previous;
  const found = breaks(last.items, readItems(committedFiles('HEAD')));
  if (found.length === 0) {
    console.log(`Nothing v${last.version} released is broken.`);
    return;
  }
  const report = `Broken since v${last.version}:\n  ${found.join('\n  ')}`;
  // The title becomes the commit on main, so it marks the break before a merge does.
  const marks = [gitText('log', '--format=%B', `v${last.version}..HEAD`), process.env.PULL_REQUEST_TITLE ?? ''];
  if (marks.some(marksBreak)) {
    console.log(`${report}\nA commit since then is marked breaking.`);
    return;
  }
  console.error(`${report}\nMark the pull request's title breaking, such as "feat(listings)!: remove x".`);
  process.exitCode = 1;
}

/** Prints what the next release would tell an operator, from what is committed. */
function changes(): void {
  console.log(releaseNotes(changesOf(committedFiles('HEAD'), { version: 'next', previous: previousRelease('') })));
}

function bundle(): void {
  const version = versionAtHead();
  const committed = committedFiles('HEAD');
  const previous = previousRelease(version);
  const release = { version, commit: gitText('rev-parse', 'HEAD'), previous, changedIn: changedInReleases(version) };
  const files = bundleFiles(committed, release);
  const dist = path.join(REPO_ROOT, 'dist');
  fs.rmSync(dist, { recursive: true, force: true });
  fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });

  // The two records are assets of their own as well, so reading them needs no 16 MB download.
  const assets: Files = new Map([[`${REPOSITORY}-${version}.zip`, pack(files)]]);
  for (const record of ['changes.json', 'index.json']) assets.set(record, files.get(record) as Uint8Array);
  for (const [name, bytes] of assets) fs.writeFileSync(path.join(dist, 'assets', name), bytes);
  const sums = [...assets].map(([name, bytes]) => `${sha256(bytes)}  ${name}\n`).sort(compareText);
  fs.writeFileSync(path.join(dist, 'assets', 'SHA256SUMS'), sums.join(''));
  fs.writeFileSync(path.join(dist, 'notes.md'), releaseNotes(changesOf(committed, release)));

  for (const [name, bytes] of assets) console.log(`dist/assets/${name}: ${(bytes.byteLength / 1024).toFixed(0)} KiB`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const commands: Record<string, () => void> = { breaking, bundle, changes };
  const command = commands[process.argv[2] ?? ''];
  if (command === undefined) {
    console.error('usage: node scripts/contracts.ts breaking|changes|bundle');
    process.exit(2);
  }
  command();
}
