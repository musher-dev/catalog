/**
 * The lists in the READMEs under `listings/` and `engines/`, from the documents themselves.
 *
 *   npm run lists:build    (part of `task sync`)
 *
 * Those of `listings/apps/` and `listings/components/` say what is there and which apps run
 * which shared component, the first thing to know before changing one. That of `engines/` says
 * which models each engine has served, from `models/`. An item's own says what it runs, so a new
 * version cannot make its README wrong. `tests/lists.test.ts` fails while one is out of date.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import YAML from 'yaml';

import { discoverItems, type Item } from '../tests/lib/catalog.ts';
import { APPS_DIR, COMPONENTS_DIR, MODELS_DIR, MUSHER_ENGINES_DIR, rel } from '../tests/lib/paths.ts';
import { type Copy, copies, itemOf } from './shared-components.ts';

export const START = '<!-- list: written by `task sync` -->';
export const END = '<!-- /list -->';

type Listing = { displayName: string; category: string };
const listingOf = (item: Item): Listing =>
  (YAML.parse(fs.readFileSync(item.listingPath as string, 'utf8')) as { spec: Listing }).spec;

const table = (head: string[], rows: string[][]): string =>
  [head, head.map(() => '---'), ...rows].map((cells) => `| ${cells.map((cell) => cell.replaceAll('|', '\\|')).join(' | ')} |`).join('\n');

const shelf = (category: string): string => {
  const words = category.toLowerCase().replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const link = (item: Item): string => `[${listingOf(item).displayName}](${readmeOf(item) === null ? `${item.slug}/.musher` : `${item.slug}/README.md`})`;

/** An item's README for engineers, or null when it has none. */
export function readmeOf(item: Item): string | null {
  const file = path.join(path.dirname(item.root), 'README.md');
  return fs.existsSync(file) ? file : null;
}

type Component = {
  type: string;
  workload?: {
    source?: { image?: string };
    endpoints?: Record<string, { targetPort: number }>;
    volumes?: Record<string, { minSizeGiB?: number; mountPath?: string }>;
  };
};
type Node = {
  componentRef: string;
  compute?: { profile?: string };
  volumes?: Record<string, { sizeGiB?: number }>;
  exposure?: Record<string, { visibility?: string }>;
  startAfter?: { node: string }[];
};
const specOf = <T>(file: string): T => (YAML.parse(fs.readFileSync(file, 'utf8')) as { spec: T }).spec;
const code = (text: string): string => `\`${text}\``;
const cell = (parts: string[]): string => parts.join(', ') || '-';

/** The image, ports and storage of *component*, as the node that runs it sizes them. */
function runs({ workload }: Component, node?: Node): [image: string, ports: string, storage: string] {
  const image = workload?.source?.image?.replace(/@sha256:[0-9a-f]+$/, '');
  const ports = Object.entries(workload?.endpoints ?? {}).map(
    ([name, { targetPort }]) => `${targetPort}${node?.exposure?.[name]?.visibility === 'PUBLIC' ? ' (public)' : ''}`,
  );
  const storage = Object.entries(workload?.volumes ?? {}).map(
    ([name, { minSizeGiB, mountPath }]) => `${node?.volumes?.[name]?.sizeGiB ?? minSizeGiB} GiB at ${code(mountPath ?? name)}`,
  );
  return [image === undefined ? '-' : code(image), cell(ports), cell(storage)];
}

/** What an item deploys: a row for each part of an app, in the order its blueprint gives them, or the one part of a component. */
export function parts(item: Item): string {
  if (item.blueprintPath === null) {
    const component = specOf<Component>(item.componentPaths[0] as string);
    return table(['Image', 'Port', 'Storage, at least'], [runs(component)]);
  }
  const { nodes } = specOf<{ nodes: Record<string, Node> }>(item.blueprintPath);
  return table(
    ['Part', 'Image', 'Port', 'Storage', 'Machine', 'Waits for'],
    Object.entries(nodes).map(([name, node]) => {
      const component = specOf<Component>(path.resolve(item.root, node.componentRef));
      const kind = component.type === 'JOB' ? ' (a job, runs at each rollout)' : component.type === 'EXTERNAL' ? ' (a connection, runs nothing)' : '';
      return [code(name) + kind, ...runs(component, node), node.compute?.profile ?? '-', cell((node.startAfter ?? []).map((after) => code(after.node)))];
    }),
  );
}

type Served = { contextTokens: number; minAcceleratorMemoryGiB: number };
type Model = { name: string; license?: string; weights?: { downloadGB: number; engines?: Record<string, Served> }[] };

/** The open models, and the engines that have served each one: a row for each pair. */
function servedModels(): string {
  const names: Record<string, string> = { vllm: 'vLLM', sglang: 'SGLang' };
  const slugs = fs.readdirSync(MODELS_DIR).filter((name) => fs.existsSync(path.join(MODELS_DIR, name, 'model.yaml'))).sort();
  return table(
    ['Model', 'Licence', 'Download', 'Served by', 'Context, in tokens', 'Smallest card'],
    slugs.flatMap((slug) => {
      const { name, license, weights } = specOf<Model>(path.join(MODELS_DIR, slug, 'model.yaml'));
      return (weights ?? []).flatMap(({ downloadGB, engines }) =>
        Object.entries(engines ?? {}).map(([engine, { contextTokens, minAcceleratorMemoryGiB }]) => [
          `[${name}](../models/${slug}/model.yaml)`, license ?? '-', `${downloadGB} GB`, names[engine] ?? engine, contextTokens.toLocaleString('en'), `${minAcceleratorMemoryGiB} GiB`,
        ]),
      );
    }),
  );
}

/** A link from `listings/apps/` to the item that holds the source of a copy: a component, or another app. */
const sourceLink = ({ source, from }: Copy): string => `[${itemOf(source)}](${from === undefined ? '../components/' : ''}${itemOf(source)}/.musher)`;

const byName = (a: Item, b: Item): number => listingOf(a).displayName.localeCompare(listingOf(b).displayName, 'en');

/** Each README that holds a list, and the list it has to hold now. */
export function lists(): Map<string, string> {
  const shared = copies();
  const list = (names: string[], text: (name: string) => string): string => [...names].sort().map(text).join(', ') || 'None';
  return new Map([
    [
      path.join(APPS_DIR, 'README.md'),
      table(
        ['App', 'Category', 'Shared components'],
        discoverItems(APPS_DIR)
          .sort(byName)
          .map((item) => [
            link(item),
            shelf(listingOf(item).category),
            // An app may copy several files from one other app.
            list([...new Set(shared.filter(({ app }) => app.slug === item.slug).map(sourceLink))], (link) => link),
          ]),
      ),
    ],
    [
      path.join(COMPONENTS_DIR, 'README.md'),
      table(
        ['Component', 'Category', 'Apps that run it'],
        discoverItems(COMPONENTS_DIR)
          .sort(byName)
          .map((item) => [
            link(item),
            shelf(listingOf(item).category),
            list(
              shared.filter(({ source }) => itemOf(source) === item.slug).map(({ app }) => app.slug),
              (name) => `[${name}](../apps/${name}/.musher)`,
            ),
          ]),
      ),
    ],
    [path.join(MUSHER_ENGINES_DIR, 'README.md'), servedModels()],
    ...discoverItems([APPS_DIR, COMPONENTS_DIR, MUSHER_ENGINES_DIR]).flatMap((item): [string, string][] => {
      const file = readmeOf(item);
      return file === null ? [] : [[file, parts(item)]];
    }),
  ]);
}

/** *text* with *list* between its two marks. */
export function placed(text: string, list: string): string {
  const [start, end] = [text.indexOf(START), text.indexOf(END)];
  if (start < 0 || end < start) throw new Error(`no "${START}" and "${END}" to write the list between`);
  return `${text.slice(0, start + START.length)}\n\n${list}\n\n${text.slice(end)}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [file, list] of lists()) {
    const text = fs.readFileSync(file, 'utf8');
    const next = placed(text, list);
    if (next === text) continue;
    fs.writeFileSync(file, next);
    console.log(`${rel(file)}: written`);
  }
}
