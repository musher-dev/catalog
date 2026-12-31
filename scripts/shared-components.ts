/**
 * Components that several apps run: one source, and a copy in each app.
 *
 *   npm run components:sync    (`task components:sync`)
 *
 * A repo-local `componentRef` cannot leave its item's directory (blueprint spec
 * §4.1), so an app that runs PostgreSQL holds the file itself. Written by hand,
 * the copies drift apart. So the item under `listings/components/` is the source,
 * and an app's component of the same name is a copy of it, byte for byte, unless
 * `OWN_VERSIONS` says why that app has its own.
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
import { APPS_DIR, COMPONENTS_DIR, rel } from '../tests/lib/paths.ts';
import { type Ledger, documentKey, lock, readLedger, sha256 } from '../tests/lib/revisions.ts';

/** Apps with a version of their own, by `<app>/<component>`, and why. */
export const OWN_VERSIONS: Readonly<Record<string, string>> = {
  'agent-zero/aio-sandbox': 'It leaves the marketplace with the other harnesses (#231).',
  'grafana/postgres': 'It creates a database for measurements and a role for each program that uses it.',
  'hermes-agent/hindsight': 'It leaves the marketplace with the other harnesses (#231).',
  'hermes-agent/pgvector': 'It leaves the marketplace with the other harnesses (#231).',
  'lobehub/seaweedfs': 'Browsers upload to it directly, so it has a public address.',
};

export type Copy = {
  /** `<app>/<component>`. */
  name: string;
  app: Item;
  source: string;
  file: string;
};

/** The components that a blueprint names, by its text: the file may not be there yet. */
const named = (blueprint: string): string[] =>
  [...blueprint.matchAll(/^\s*componentRef:\s*["']?\.\/components\/([a-z0-9-]+)\.yaml/gm)].map((match) => match[1] as string);

/** Each app's copy of a component under `listings/components/`, those in *own* left out. */
export function copies(apps = discoverItems(APPS_DIR), sources = COMPONENTS_DIR, own = OWN_VERSIONS): Copy[] {
  const found: Copy[] = [];
  for (const app of apps) {
    const held = app.componentPaths.map((file) => path.basename(file, '.yaml'));
    const wanted = app.blueprintPath === null ? [] : named(fs.readFileSync(app.blueprintPath, 'utf8'));
    for (const component of [...new Set([...held, ...wanted])].sort()) {
      const source = path.join(sources, component, '.musher', COMPONENTS, `${component}.yaml`);
      const name = `${app.slug}/${component}`;
      if (own[name] === undefined && fs.existsSync(source)) {
        found.push({ name, app, source, file: path.join(app.root, COMPONENTS, `${component}.yaml`) });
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

/** Write *file* with the revision that its change from *ledger* needs, and say so. */
function raise(file: string, key: string, ledger: Ledger, isChanged: (text: string) => boolean): string[] {
  const text = fs.readFileSync(file, 'utf8');
  const recorded = ledger[key];
  if (recorded === undefined || !isChanged(text)) return [];
  const next = raised(text, recorded.revision);
  if (next === text) return [];
  fs.writeFileSync(file, next);
  return [`${rel(file)}: revision ${recorded.revision + 1}`];
}

/** Write every copy and raise the revisions. It answers with what it did, a line each. */
export function sync(all: readonly Copy[], ledger: Ledger): string[] {
  const done: string[] = [];
  for (const source of new Set(all.map((copy) => copy.source))) {
    const component = path.basename(source, '.yaml');
    const key = path.posix.join(component, COMPONENTS, `${component}.yaml`);
    done.push(...raise(source, key, ledger, (text) => sha256(text) !== ledger[key]?.sha256));
  }
  for (const { source, file } of stale(all)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.copyFileSync(source, file);
    done.push(`${rel(file)}: written`);
  }
  const changed = all.filter(({ app, file }) => sha256(fs.readFileSync(file, 'utf8')) !== ledger[documentKey(app, file)]?.sha256);
  for (const app of new Set(changed.map((copy) => copy.app))) {
    if (app.blueprintPath !== null) done.push(...raise(app.blueprintPath, documentKey(app, app.blueprintPath), ledger, () => true));
  }
  return done;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const done = sync(copies(), readLedger());
  console.log(done.length === 0 ? 'Every copy is current.' : done.join('\n'));
  lock();
}
