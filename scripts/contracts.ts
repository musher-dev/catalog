/**
 * The release of this repository's content: what the bundle holds, and whether
 * a change breaks what the last release promised.
 *
 *   node scripts/contracts.ts breaking   (`task contracts:breaking`)
 *   node scripts/contracts.ts bundle     (`task contracts:bundle`)
 *
 * The bundle is a ZIP of every item and model document, the model list and the licence files, with
 * two files that exist nowhere else: `release.json`, the release record of
 * engineering-conventions EC-0031, which names the version and the SHA-256 of
 * every other file, and `index.json`, which describes each item so a consumer can
 * see what changed without reading a document. The paths are the repository's own,
 * with no wrapping directory.
 *
 * Both commands read committed bytes, never the working tree, so an uncommitted
 * or untracked file can neither ship nor hide a break.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { unzipSync, zipSync, type Zippable } from 'fflate';
import YAML from 'yaml';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const REPOSITORY = 'catalog-content';
/** The ids `.repo/outputs.toml` declares. */
export const OUTPUT = 'content';
export const INTERFACE = 'items';

/** Each folder of items, and the kind of item it holds. */
export const KINDS = {
  'listings/apps': 'listing',
  'listings/components': 'listing',
  'harnesses/templates': 'hosted-agent-template',
  'engines/templates': 'model-engine-template',
} as const;
export type Kind = (typeof KINDS)[keyof typeof KINDS];

/**
 * Where items were before they moved. An earlier release still holds them there, and `breaking`
 * reads it, so an item that is gone since then is found. Nothing ships from these.
 */
const FORMER_FOLDERS: Readonly<Record<string, Kind>> = {
  'catalog/listings': 'listing',
  'catalog/apps': 'listing',
  'catalog/components': 'listing',
  'hosted-agents/templates': 'hosted-agent-template',
  'hosting/harnesses': 'hosted-agent-template',
  'model-engines/templates': 'model-engine-template',
};
const KIND_OF: Readonly<Record<string, Kind>> = { ...FORMER_FOLDERS, ...KINDS };

/** What ships beside the items. */
export const EXTRA_FILES = ['ICONS.md', 'LICENSE', 'NOTICE', 'engines/models.yaml'] as const;

/** Committed files by their path in the repository. */
export type Files = Map<string, Uint8Array>;

export type IndexItem = {
  slug: string;
  kind: Kind;
  /** The item's root in the bundle. */
  path: string;
  /** Changes when any file of the item does, its listing and images included. */
  digest: string;
  /** Each component and blueprint document's revision, by its path in the item. */
  revisions: Record<string, number>;
};
export type Index = { schema_version: 1; items: IndexItem[] };

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sha256 = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');

const itemPath = (folders: Readonly<Record<string, Kind>>): RegExp =>
  new RegExp(`^(${Object.keys(folders).join('|')})/([^/]+)/\\.musher/(.+)$`);
const ITEM_PATH = itemPath(KIND_OF);
const SHIPPED_ITEM_PATH = itemPath(KINDS);

/** One AI model's document. It is no item, so `release.json` names it and `index.json` does not. */
const MODEL_PATH = /^models\/[^/]+\/model\.yaml$/;

/** Whether a committed file belongs in the bundle. */
export const ships = (file: string): boolean =>
  SHIPPED_ITEM_PATH.test(file) ||
  MODEL_PATH.test(file) ||
  (EXTRA_FILES as readonly string[]).includes(file);

/** A component or blueprint document: the ones that carry a revision. */
const isRevisioned = (inItem: string): boolean =>
  /\.ya?ml$/.test(inItem) && !inItem.startsWith('media/') && !['listing.yaml', 'config.yaml'].includes(inItem);

/** The index of the items among *files*, in slug order. */
export function buildIndex(files: Files): Index {
  const items = new Map<string, { item: IndexItem; lines: string[] }>();
  for (const file of [...files.keys()].sort(compareText)) {
    const [, folder, slug, inItem] = ITEM_PATH.exec(file) ?? [];
    if (folder === undefined || slug === undefined || inItem === undefined) continue;
    const root = `${folder}/${slug}/.musher`;
    let held = items.get(slug);
    if (held === undefined) {
      const kind = KIND_OF[folder] as Kind;
      held = { item: { slug, kind, path: root, digest: '', revisions: {} }, lines: [] };
      items.set(slug, held);
    } else if (held.item.path !== root) {
      throw new Error(`${held.item.path} and ${root} hold one slug`);
    }
    const bytes = files.get(file) as Uint8Array;
    held.lines.push(`${sha256(bytes)}  ${inItem}\n`);
    if (isRevisioned(inItem)) {
      const revision = (YAML.parse(new TextDecoder().decode(bytes)) as { metadata?: { revision?: unknown } } | null)
        ?.metadata?.revision;
      if (typeof revision !== 'number') throw new Error(`${file}: no metadata.revision`);
      held.item.revisions[inItem] = revision;
    }
  }
  return {
    schema_version: 1,
    items: [...items.values()]
      .map(({ item, lines }) => ({ ...item, digest: `sha256:${sha256(lines.join(''))}` }))
      .sort((a, b) => compareText(a.slug, b.slug)),
  };
}

/** What in *current* breaks a consumer of *released*, one line each. */
export function breaks(released: Index, current: Index): string[] {
  const now = new Map(current.items.map((item) => [item.slug, item]));
  return released.items.flatMap((was) => {
    const is = now.get(was.slug);
    if (is === undefined) return [`${was.slug}: gone`];
    const found = is.kind === was.kind ? [] : [`${was.slug}: was a ${was.kind}, now a ${is.kind}`];
    for (const [document, revision] of Object.entries(was.revisions)) {
      const held = is.revisions[document];
      if (held !== undefined && held < revision) {
        found.push(`${was.slug}/${document}: revision ${held} is below the released ${revision}`);
      }
    }
    return found;
  });
}

/** Whether a commit message, or a pull request's title, marks a break as release-please reads it. */
export const marksBreak = (message: string): boolean =>
  /^[a-z]+(\([^()]*\))?!: |^BREAKING[ -]CHANGE: /m.test(message);

export type Release = { version: string; commit: string };

/** Every file of the bundle, `index.json` and `release.json` included. */
export function bundleFiles(committed: Files, { version, commit }: Release): Files {
  const missing = EXTRA_FILES.filter((file) => !committed.has(file));
  if (missing.length > 0) throw new Error(`not committed: ${missing.join(', ')}`);
  const index = buildIndex(committed);
  if (index.items.length === 0) throw new Error('no item to release');

  const json = (value: unknown): Uint8Array => new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`);
  const files: Files = new Map([...committed].filter(([file]) => ships(file)));
  files.set('index.json', json(index));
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

function breaking(): void {
  // A clone without tags fails here rather than passing by comparing nothing.
  const last = gitText('describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*', 'HEAD');
  const released = buildIndex(committedFiles(last));
  if (released.items.length === 0) {
    // v0.1.0 alone: it predates the bundle and this layout.
    if (last !== 'v0.1.0') throw new Error(`${last} holds no item`);
    console.log(`${last} released no bundle, so there is nothing to compare.`);
    return;
  }
  const found = breaks(released, buildIndex(committedFiles('HEAD')));
  if (found.length === 0) {
    console.log(`Nothing ${last} released is broken.`);
    return;
  }
  const report = `Broken since ${last}:\n  ${found.join('\n  ')}`;
  // The title becomes the commit on main, so it marks the break before a merge does.
  const marks = [gitText('log', '--format=%B', `${last}..HEAD`), process.env.PULL_REQUEST_TITLE ?? ''];
  if (marks.some(marksBreak)) {
    console.log(`${report}\nA commit since then is marked breaking.`);
    return;
  }
  console.error(`${report}\nMark the pull request's title breaking, such as "feat(listings)!: remove x".`);
  process.exitCode = 1;
}

function bundle(): void {
  const { version } = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as Release;
  const files = bundleFiles(committedFiles('HEAD'), { version, commit: gitText('rev-parse', 'HEAD') });
  const dist = path.join(REPO_ROOT, 'dist');
  fs.rmSync(dist, { recursive: true, force: true });
  fs.mkdirSync(dist);
  const name = `${REPOSITORY}-${version}.zip`;
  const archive = pack(files);
  fs.writeFileSync(path.join(dist, name), archive);
  fs.writeFileSync(path.join(dist, 'SHA256SUMS'), `${sha256(archive)}  ${name}\n`);
  console.log(`dist/${name}: ${files.size} files, ${(archive.byteLength / 1024 / 1024).toFixed(1)} MiB`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const commands: Record<string, () => void> = { breaking, bundle };
  const command = commands[process.argv[2] ?? ''];
  if (command === undefined) {
    console.error('usage: node scripts/contracts.ts breaking|bundle');
    process.exit(2);
  }
  command();
}
