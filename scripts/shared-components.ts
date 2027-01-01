/**
 * Components that several apps run: one source, and a copy in each app.
 *
 *   npm run components:sync    (`task components:sync`)
 *
 * A repo-local `componentRef` cannot leave its item's directory (blueprint spec
 * §4.1), so an app that runs PostgreSQL holds the file itself. Written by hand,
 * the copies drift apart. So the item under `listings/components/` is the source,
 * and an app's component of the same name is a copy of it, byte for byte, unless
 * `OWN_VERSIONS` says why that app has its own. The language model is the one that
 * apps call by a shorter name: their `llm.yaml` is the `llm-endpoint` item's.
 *
 * A part that is no item of its own, such as the Temporal server that Postiz runs,
 * has its source in the app it belongs to, and `FROM_APPS` names the copies.
 *
 * The command writes the copies, and a file that a blueprint names and the app
 * does not hold yet. It also raises the revisions that the change needs: the
 * source's when its text changed, and each app's own. An app whose blueprint keeps
 * its revision goes on deploying the components that revision had, and the import
 * says nothing of it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { COMPONENTS_DIR as COMPONENTS, discoverItems, type Item } from '../tests/lib/catalog.ts';
import { APPS_DIR, COMPONENTS_DIR, PROJECT_DIR, rel } from '../tests/lib/paths.ts';
import { type Ledger, documentKey, lock, readLedger, sha256 } from '../tests/lib/revisions.ts';

/** A component that apps hold under another name than its item's: the item, and its file there. */
const NAMED_APART: Readonly<Record<string, readonly [item: string, file: string]>> = {
  llm: ['llm-endpoint', 'endpoint'],
};

/** Copies of a component that another app holds, by `<app>/<component>`, and the app that holds the source. */
export const FROM_APPS: Readonly<Record<string, string>> = {
  'postiz/namespace-setup': 'temporal',
  'postiz/schema-setup': 'temporal',
  'postiz/temporal-server': 'temporal',
};

/** Apps with a version of their own, by `<app>/<component>`, and why. */
export const OWN_VERSIONS: Readonly<Record<string, string>> = {
  'cognee/llm': 'It asks a model for neither streaming nor tool calls, so more models can serve it.',
  'graphiti/llm': 'It asks a model for neither streaming nor tool calls, so more models can serve it.',
  'grafana/postgres': 'It creates a database for measurements and a role for each program that uses it.',
  'lobehub/seaweedfs': 'Browsers upload to it directly, so it has a public address.',
  'paperclip/llm': 'Its agents run Claude Code, which speaks the Anthropic Messages API.',
  'vane/llm': 'Vane reads no model name from its settings, so this one passes none on.',
};

export type Copy = {
  /** `<app>/<component>`. */
  name: string;
  app: Item;
  source: string;
  /** The app that holds the source, when it is not an item under `listings/components/`. */
  from?: Item;
  file: string;
};

/** The file under *sources* that an app's *component* is a copy of, if there is one. */
export function sourceOf(component: string, sources = COMPONENTS_DIR): string {
  const [item, file] = NAMED_APART[component] ?? [component, component];
  return path.join(sources, item, PROJECT_DIR, COMPONENTS, `${file}.yaml`);
}

/** The slug of the item that holds *source*. */
export const itemOf = (source: string): string => path.basename(path.resolve(source, '../../..'));

/** The components that a blueprint names, by its text: the file may not be there yet. */
const named = (blueprint: string): string[] =>
  [...blueprint.matchAll(/^\s*componentRef:\s*["']?\.\/components\/([a-z0-9-]+)\.yaml/gm)].map((match) => match[1] as string);

/** Each app's copy of a component under `listings/components/`, or of one that *fromApps* finds in another app, those in *own* left out. */
export function copies(apps = discoverItems(APPS_DIR), sources = COMPONENTS_DIR, own = OWN_VERSIONS, fromApps = FROM_APPS): Copy[] {
  const found: Copy[] = [];
  for (const app of apps) {
    const held = app.componentPaths.map((file) => path.basename(file, '.yaml'));
    const wanted = app.blueprintPath === null ? [] : named(fs.readFileSync(app.blueprintPath, 'utf8'));
    for (const component of [...new Set([...held, ...wanted])].sort()) {
      const name = `${app.slug}/${component}`;
      const from = apps.find(({ slug }) => slug === fromApps[name]);
      const source = from === undefined ? sourceOf(component, sources) : path.join(from.root, COMPONENTS, `${component}.yaml`);
      if (own[name] === undefined && fs.existsSync(source)) {
        found.push({ name, app, source, ...(from && { from }), file: path.join(app.root, COMPONENTS, `${component}.yaml`) });
      }
    }
  }
  return found;
}

const read = (file: string): string | undefined => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined);

/** The copies that differ from their source. */
export const stale = (all: readonly Copy[]): Copy[] => all.filter(({ source, file }) => read(source) !== read(file));

const REVISION = /^( {2}revision: *)(\d+)/m;

/** *text* one revision above *recorded*, or as it is when it is above that already. */
export function raised(text: string, recorded: number): string {
  const revision = Number(REVISION.exec(text)?.[2]);
  if (Number.isNaN(revision)) throw new Error('no metadata.revision');
  return revision > recorded ? text : text.replace(REVISION, `$1${recorded + 1}`);
}

/** Write *file* with a revision above each of *recorded*, and say so. */
function raise(file: string, recorded: readonly number[]): string[] {
  if (recorded.length === 0) return [];
  const highest = Math.max(...recorded);
  const text = fs.readFileSync(file, 'utf8');
  const next = raised(text, highest);
  if (next === text) return [];
  fs.writeFileSync(file, next);
  return [`${rel(file)}: revision ${highest + 1}`];
}

/** Write every copy and raise the revisions. It answers with what it did, a line each. */
export function sync(all: readonly Copy[], ledger: Ledger): string[] {
  const done: string[] = [];
  for (const source of new Set(all.map((copy) => copy.source))) {
    const digest = sha256(fs.readFileSync(source, 'utf8'));
    // Above its own last text, and above any other that a copy of it held until now.
    const keys = [
      path.posix.join(itemOf(source), COMPONENTS, path.basename(source)),
      ...all.filter((copy) => copy.source === source).map(({ app, file }) => documentKey(app, file)),
    ];
    const others = keys.flatMap((key) => ledger[key] ?? []).filter((record) => record.sha256 !== digest);
    done.push(...raise(source, others.map((record) => record.revision)));
  }
  for (const { source, file } of stale(all)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.copyFileSync(source, file);
    done.push(`${rel(file)}: written`);
  }
  // An app that holds a source runs it too, so its blueprint goes up with those of the copies.
  const held = all.flatMap(({ app, file, from, source }) => [{ app, file }, ...(from === undefined ? [] : [{ app: from, file: source }])]);
  const changed = held.filter(({ app, file }) => sha256(fs.readFileSync(file, 'utf8')) !== ledger[documentKey(app, file)]?.sha256);
  for (const app of new Set(changed.map((copy) => copy.app))) {
    if (app.blueprintPath === null) continue;
    const recorded = ledger[documentKey(app, app.blueprintPath)];
    done.push(...raise(app.blueprintPath, recorded === undefined ? [] : [recorded.revision]));
  }
  return done;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const done = sync(copies(), readLedger());
  console.log(done.length === 0 ? 'Every copy is current.' : done.join('\n'));
  lock();
}
