/**
 * What an item's files say about it: the facts a release records, and that two releases are compared by.
 * It reads bytes and paths alone, so the content of an old release reads as today's does.
 */
import { createHash } from 'node:crypto';

import YAML from 'yaml';

/** Each folder of items, and the kind of item it holds. */
export const KINDS = {
  'listings/apps': 'listing',
  'listings/components': 'listing',
  'harnesses/templates': 'hosted-agent-template',
  engines: 'model-engine-template',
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
  'engines/templates': 'model-engine-template',
};
const KIND_OF: Readonly<Record<string, Kind>> = { ...FORMER_FOLDERS, ...KINDS };

const itemPath = (folders: Readonly<Record<string, Kind>>): RegExp =>
  new RegExp(`^(${Object.keys(folders).join('|')})/([^/]+)/\\.musher/(.+)$`);
/** A file of an item: its folder, its slug and its path in the item. */
export const ITEM_PATH: RegExp = itemPath(KIND_OF);
/** A file of an item, in a folder a release ships. */
export const SHIPPED_ITEM_PATH: RegExp = itemPath(KINDS);

/** Files by their path in the repository. */
export type Files = Map<string, Uint8Array>;

export type Item = {
  slug: string;
  kind: Kind;
  /** The item's root in the repository. */
  path: string;
  /** Changes when any file of the item does, its listing and images included. */
  digest: string;
  /** Each file's SHA-256, by its path in the item. */
  files: Record<string, string>;
  /** Each component and blueprint document's revision, by its path in the item. */
  revisions: Record<string, number>;
  /** The listing's `displayName`, `itemType` and `lifecycleStage`. */
  name: string;
  type: string;
  stage: string;
  /** The image each component runs, as it is pinned. */
  images: Record<string, string>;
  /** Each deploy parameter, and whether a deployment must supply it. */
  parameters: Record<string, { required: boolean }>;
  /** Each node's volumes, as `<node>/<volume>`. What a deployment stored is found by this name. */
  volumes: string[];
};

/** One AI model's document. It is no item: nobody imports it. */
export const MODEL_PATH = /^models\/([^/]+)\/model\.yaml$/;

/** The digest of each model document among *files*, by the model's slug. */
export const readModels = (files: Files): Map<string, string> =>
  new Map([...files].flatMap(([file, bytes]): [string, string][] => {
    const slug = MODEL_PATH.exec(file)?.[1];
    return slug === undefined ? [] : [[slug, sha256(bytes)]];
  }));

export const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
export const sha256 = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');

type Node = Record<string, unknown>;
const at = (value: unknown, ...keys: string[]): unknown =>
  keys.reduce<unknown>((held, key) => (held !== null && typeof held === 'object' ? (held as Node)[key] : undefined), value);
const entries = (value: unknown): [string, unknown][] =>
  value !== null && typeof value === 'object' ? Object.entries(value) : [];
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

const LISTING = 'listing.yaml';
const BLUEPRINT = 'blueprint.yaml';

/** A component or blueprint document: the ones that carry a revision. */
const isRevisioned = (inItem: string): boolean =>
  /\.ya?ml$/.test(inItem) && !inItem.startsWith('media/') && ![LISTING, 'config.yaml'].includes(inItem);

/** The parameters the blueprint takes. One is required when nothing else can give a value that an input needs. */
function parametersOf(blueprint: unknown, documents: Map<string, unknown>): Item['parameters'] {
  const needed = new Set<string>();
  for (const [, node] of entries(at(blueprint, 'spec', 'nodes'))) {
    const component = documents.get(text(at(node, 'componentRef')).replace(/^\.\//, ''));
    for (const [input, binding] of entries(at(node, 'bindings'))) {
      const declared = at(component, 'spec', 'contract', 'inputs', input);
      if (at(declared, 'default') !== undefined || at(declared, 'required') === false) continue;
      const parameter = at(binding, 'parameter');
      if (typeof parameter === 'string') needed.add(parameter);
      for (const [, name] of text(at(binding, 'template')).matchAll(/\$\{\{\s*parameters\.([\w-]+)/g)) needed.add(name as string);
    }
  }
  return Object.fromEntries(
    entries(at(blueprint, 'spec', 'parameters')).map(([name, parameter]) => {
      const supplied = ['default', 'generator', 'hash', 'from'].some((source) => at(parameter, source) !== undefined);
      return [name, { required: !supplied && needed.has(name) }];
    }),
  );
}

function volumesOf(blueprint: unknown, documents: Map<string, unknown>): string[] {
  if (blueprint === undefined) {
    return [...documents.values()].flatMap((component) =>
      entries(at(component, 'spec', 'workload', 'volumes')).map(([volume]) => volume));
  }
  return entries(at(blueprint, 'spec', 'nodes')).flatMap(([name, node]) => {
    const component = documents.get(text(at(node, 'componentRef')).replace(/^\.\//, ''));
    return entries(at(component, 'spec', 'workload', 'volumes')).map(([volume]) => `${name}/${volume}`);
  });
}

function readItem(slug: string, kind: Kind, path: string, files: [string, Uint8Array][]): Item {
  const documents = new Map<string, unknown>(
    files
      .filter(([inItem]) => /\.ya?ml$/.test(inItem) && !inItem.startsWith('media/'))
      .map(([inItem, bytes]) => [inItem, YAML.parse(new TextDecoder().decode(bytes))]),
  );
  const listing = documents.get(LISTING);
  const blueprint = documents.get(BLUEPRINT);
  const components = new Map([...documents].filter(([inItem]) => inItem.startsWith('components/')));

  const revisions: Item['revisions'] = {};
  for (const [inItem, document] of documents) {
    if (!isRevisioned(inItem)) continue;
    const revision = at(document, 'metadata', 'revision');
    if (typeof revision !== 'number') throw new Error(`${path}/${inItem}: no metadata.revision`);
    revisions[inItem] = revision;
  }

  const digests = files.map(([inItem, bytes]) => [inItem, sha256(bytes)] as const);
  return {
    slug,
    kind,
    path,
    digest: `sha256:${sha256(digests.map(([inItem, digest]) => `${digest}  ${inItem}\n`).join(''))}`,
    files: Object.fromEntries(digests),
    revisions,
    name: text(at(listing, 'spec', 'displayName')) || slug,
    type: text(at(listing, 'spec', 'itemType')),
    stage: text(at(listing, 'spec', 'lifecycleStage')),
    images: Object.fromEntries(
      [...components].flatMap(([inItem, component]) => {
        const image = at(component, 'spec', 'workload', 'source', 'image');
        return typeof image === 'string' ? [[inItem, image]] : [];
      }),
    ),
    parameters: parametersOf(blueprint, components),
    volumes: volumesOf(blueprint, components).sort(compareText),
  };
}

/** The items among *files*, by slug and in slug order. */
export function readItems(files: Files): Map<string, Item> {
  const held = new Map<string, { kind: Kind; root: string; files: [string, Uint8Array][] }>();
  for (const file of [...files.keys()].sort(compareText)) {
    const [, folder, slug, inItem] = ITEM_PATH.exec(file) ?? [];
    if (folder === undefined || slug === undefined || inItem === undefined) continue;
    const root = `${folder}/${slug}/.musher`;
    const item = held.get(slug) ?? { kind: KIND_OF[folder] as Kind, root, files: [] };
    if (item.root !== root) throw new Error(`${item.root} and ${root} hold one slug`);
    item.files.push([inItem, files.get(file) as Uint8Array]);
    held.set(slug, item);
  }
  return new Map(
    [...held].sort(([a], [b]) => compareText(a, b)).map(([slug, { kind, root, files: own }]) => [slug, readItem(slug, kind, root, own)]),
  );
}
