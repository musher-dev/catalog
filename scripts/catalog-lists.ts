/**
 * The lists in the READMEs of `listings/apps/` and `listings/components/`, from the
 * items themselves.
 *
 *   npm run lists:build    (part of `task sync`)
 *
 * They say what is there and which apps run which shared component, the first thing
 * to know before changing one. `tests/lists.test.ts` fails while one is out of date.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import YAML from 'yaml';

import { discoverItems, type Item } from '../tests/lib/catalog.ts';
import { APPS_DIR, COMPONENTS_DIR, rel } from '../tests/lib/paths.ts';
import { copies } from './shared-components.ts';

const START = '<!-- list: written by `task sync` -->';
const END = '<!-- /list -->';

type Listing = { displayName: string; category: string };
const listingOf = (item: Item): Listing =>
  (YAML.parse(fs.readFileSync(item.listingPath as string, 'utf8')) as { spec: Listing }).spec;

const table = (head: string[], rows: string[][]): string =>
  [head, head.map(() => '---'), ...rows].map((cells) => `| ${cells.map((cell) => cell.replaceAll('|', '\\|')).join(' | ')} |`).join('\n');

const shelf = (category: string): string => {
  const words = category.toLowerCase().replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const link = (item: Item): string => `[${listingOf(item).displayName}](${item.slug}/.musher)`;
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
            list(
              shared.filter(({ app }) => app.slug === item.slug).map(({ source }) => path.basename(source, '.yaml')),
              (name) => `[${name}](../components/${name}/.musher)`,
            ),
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
              shared.filter(({ source }) => path.basename(source, '.yaml') === item.slug).map(({ app }) => app.slug),
              (name) => `[${name}](../apps/${name}/.musher)`,
            ),
          ]),
      ),
    ],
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
