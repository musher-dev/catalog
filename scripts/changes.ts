/** What changed between two releases, what of it breaks, and the notes that say so. */
import { compareText, type Item, type Kind } from './items.ts';

type Items = ReadonlyMap<string, Item>;
/** What a release holds: its items, and each model document's digest by slug. */
export type Content = { items: Items; models: ReadonlyMap<string, string> };
type Change = 'ADDED' | 'CHANGED' | 'REMOVED';
type Move<T> = { from: T | null; to: T | null };

export type ItemChange = {
  slug: string;
  name: string;
  kind: Kind;
  change: Change;
  /** What an operator does in Backstage: import the item, or withdraw its listing. */
  action: 'IMPORT' | 'WITHDRAW';
  /** Why a consumer of the last release cannot take this unread, one line each. */
  breaks: string[];
  /** The files that differ, by their path in the item. */
  files: string[];
  revisions: ({ document: string } & Move<number>)[];
  images: ({ component: string } & Move<string>)[];
  parameters: { added: string[]; removed: string[] };
  /** Where the item's README is at this release, or null when it has none. */
  readme: string | null;
};
export type Changes = {
  schema_version: 1;
  version: string;
  /** The release this one is compared with, or null for the first. */
  previous: string | null;
  items: ItemChange[];
  /** How many items are the same in both. */
  unchanged: number;
  /** The model documents that differ. Nobody imports one: the platform reads them from the release. */
  models: { slug: string; change: Change }[];
};

const names = (record: Record<string, unknown>): string[] => Object.keys(record).sort(compareText);

/** Each key whose value differs, with both values. */
function moves<T>(was: Record<string, T>, is: Record<string, T>): ({ key: string } & Move<T>)[] {
  return [...new Set([...names(was), ...names(is)])]
    .sort(compareText)
    .filter((key) => was[key] !== is[key])
    .map((key) => ({ key, from: was[key] ?? null, to: is[key] ?? null }));
}

/** What of *is* breaks someone who runs or reads *was*. */
function breaksOf(was: Item, is: Item): string[] {
  const found: string[] = [];
  if (is.kind !== was.kind) found.push(`was a ${was.kind}, now a ${is.kind}`);
  if (is.type !== was.type) found.push(`itemType was ${was.type}, now ${is.type}`);
  for (const [document, revision] of Object.entries(was.revisions)) {
    const held = is.revisions[document];
    if (held !== undefined && held < revision) found.push(`${document}: revision ${held} is below the released ${revision}`);
  }
  for (const name of names(was.parameters)) {
    if (is.parameters[name] === undefined) found.push(`parameter ${name} is gone, and with it the value a deployment has for it`);
  }
  for (const [name, { required }] of Object.entries(is.parameters)) {
    if (required && was.parameters[name]?.required !== true) found.push(`parameter ${name} now needs a value`);
  }
  for (const volume of was.volumes) {
    if (!is.volumes.includes(volume)) found.push(`volume ${volume} is gone, and with it what a deployment stored there`);
  }
  return found;
}

/** What in *current* breaks a consumer of *released*, one line each. */
export const breaks = (released: Items, current: Items): string[] =>
  [...released.values()].flatMap((was) => {
    const is = current.get(was.slug);
    return is === undefined ? [`${was.slug}: gone`] : breaksOf(was, is).map((line) => `${was.slug}: ${line}`);
  });

const changeOf = (was: unknown, is: unknown): Change => (was === undefined ? 'ADDED' : is === undefined ? 'REMOVED' : 'CHANGED');

export type Compared = { version: string; previous: string | null; readme: (item: Item) => string | null };

/** How *current* differs from *released*, in slug order. */
export function changesBetween(before: Content, after: Content, { version, previous, readme }: Compared): Changes {
  const [released, current] = [before.items, after.items];
  const items: ItemChange[] = [];
  let unchanged = 0;
  for (const slug of [...new Set([...released.keys(), ...current.keys()])].sort(compareText)) {
    const was = released.get(slug);
    const is = current.get(slug);
    const item = (is ?? was) as Item;
    if (was !== undefined && is !== undefined && was.digest === is.digest) {
      unchanged += 1;
      continue;
    }
    items.push({
      slug,
      name: item.name,
      kind: item.kind,
      change: changeOf(was, is),
      action: is === undefined ? 'WITHDRAW' : 'IMPORT',
      breaks: was === undefined ? [] : is === undefined ? ['the item is gone'] : breaksOf(was, is),
      files: moves(was?.files ?? {}, is?.files ?? {}).map(({ key }) => key),
      revisions: moves(was?.revisions ?? {}, is?.revisions ?? {}).map(({ key, ...move }) => ({ document: key, ...move })),
      images: moves(was?.images ?? {}, is?.images ?? {}).map(({ key, ...move }) => ({ component: key, ...move })),
      parameters: {
        added: names(is?.parameters ?? {}).filter((name) => was?.parameters[name] === undefined),
        removed: names(was?.parameters ?? {}).filter((name) => is?.parameters[name] === undefined),
      },
      readme: is === undefined ? null : readme(is),
    });
  }
  const models = moves(Object.fromEntries(before.models), Object.fromEntries(after.models)).map(({ key, from, to }) => ({
    slug: key,
    change: changeOf(from ?? undefined, to ?? undefined),
  }));
  return { schema_version: 1, version, previous, items, unchanged, models };
}

/** An image as a person names it: its tag, or its digest when it has no tag. */
const shortImage = (image: string | null): string => {
  if (image === null) return 'none';
  const name = image.slice(image.lastIndexOf('/') + 1);
  const [tagged = name, digest = ''] = name.split('@');
  return tagged.includes(':') || digest === '' ? tagged : `${tagged}@${digest.slice(0, 19)}`;
};

const cell = (value: string): string => value.replaceAll('|', '\\|');

function whatChanged(item: ItemChange): string {
  if (item.change === 'ADDED') return 'New';
  if (item.change === 'REMOVED') return 'Removed';
  const images = new Set(item.images.map(({ from, to }) => (to === null ? `${shortImage(from)} removed` : from === null ? `${shortImage(to)} added` : `${shortImage(from)} to ${shortImage(to)}`)));
  if (images.size > 0) return [...images].join('<br>');
  return item.revisions.length > 0 ? 'Configuration' : 'Listing text or images';
}

/** A hosted harness and an engine can share an app's name. */
const KIND_NOTE: Record<Kind, string> = { listing: '', 'hosted-agent-template': ' (hosted agents)', 'model-engine-template': ' (model engine)' };
const ACTIONS = { IMPORT: 'Import', WITHDRAW: 'Withdraw' } as const;

/** The release notes' account of *changes*, for the person who imports them. */
export function releaseNotes({ previous, items, unchanged, models }: Changes): string {
  const since = previous === null ? '' : ` since ${previous}`;
  const lines = ['## What to do in Backstage', ''];
  const modelLines = models.length === 0 ? [] : [`Models that changed, with nothing to import: ${models.map(({ slug }) => slug).join(', ')}.`, ''];
  if (items.length === 0) return [...lines, `No item changed${since}, so there is nothing to import.`, '', ...modelLines].join('\n');
  lines.push('| Item | What changed | Do this |', '| --- | --- | --- |');
  for (const item of items) {
    const name = `${item.readme === null ? item.name : `[${item.name}](${item.readme})`}${KIND_NOTE[item.kind]}`;
    lines.push(`| ${cell(name)} | ${cell(whatChanged(item))} | ${ACTIONS[item.action]} |`);
  }
  const broken = items.filter((item) => item.breaks.length > 0);
  if (broken.length > 0) {
    lines.push('', '### Read before importing', '');
    for (const item of broken) lines.push(`- **${item.name}${KIND_NOTE[item.kind]}:** ${item.breaks.join('; ')}.`);
  }
  lines.push('', `The other ${unchanged} items are the same${since}. \`changes.json\` has every detail.`, '', ...modelLines);
  return lines.join('\n');
}
