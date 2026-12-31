/**
 * The revision ledger: each component and blueprint document's revision and
 * the SHA-256 of its text, as `tests/data/revisions.json` records them.
 *
 * The platform publishes a document under its `metadata.revision`, and an
 * environment that imported it holds that text under that revision. A later
 * import of different text at the same revision is refused with
 * `ERR_REVISION_NOT_INCREASING`, a comment-only change included, because the
 * platform compares the text's digest, not its parsed value (platform-api,
 * `catalog/application/manifest/lowering.py`, `judge_revision`). The suite
 * cannot see what an environment holds, so the ledger stands in for it: what
 * `main` once published under a revision stays that revision's text.
 *
 * An entry is keyed by the item's slug and the document's path inside the item
 * (`openclaw/components/llm.yaml`), not by where the item sits in the
 * repository. Slugs are unique across every item folder, and the platform knows
 * a document the same way. So moving an item to another folder changes no
 * entry, and an edit made in the same change is still caught.
 *
 * Listings carry no revision and are upserted on every import, so they are
 * not recorded.
 *
 * A listing deploys its blueprint at the blueprint's revision, and that revision
 * keeps the components it was published with. So a component that changes under a
 * blueprint that does not is imported and never deployed. `lock` refuses that.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import YAML from 'yaml';

import { discoverItems, isRecord, type Item } from './catalog.ts';
import { REPO_ROOT } from './paths.ts';

export const LEDGER_FILE: string = path.join(REPO_ROOT, 'tests', 'data', 'revisions.json');

export type Entry = { revision: number; sha256: string };
export type Ledger = Record<string, Entry>;

export const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/** The ledger key of one document: `<slug>/<path inside the item>`. */
export const documentKey = (item: Pick<Item, 'slug' | 'root'>, absolute: string): string =>
  path.posix.join(item.slug, path.relative(item.root, absolute).split(path.sep).join('/'));

/** Every component and blueprint document now in the tree, by its ledger key. */
export function currentDocuments(): Ledger {
  const found: Ledger = {};
  for (const item of discoverItems()) {
    const paths = [...(item.blueprintPath ? [item.blueprintPath] : []), ...item.componentPaths];
    for (const absolute of paths) {
      const text = fs.readFileSync(absolute, 'utf8');
      const parsed: unknown = YAML.parse(text);
      const metadata = isRecord(parsed) ? parsed.metadata : undefined;
      const revision = isRecord(metadata) ? metadata.revision : undefined;
      // A document with no integer revision is the structural phase's to refuse.
      if (typeof revision !== 'number' || !Number.isInteger(revision)) continue;
      const key = documentKey(item, absolute);
      // Two folders holding one slug would let one item's entry hide the other's.
      if (key in found) throw new Error(`${key}: two items have the slug ${item.slug}`);
      found[key] = {
        revision,
        sha256: sha256(text),
      };
    }
  }
  return found;
}

export function readLedger(): Ledger {
  return fs.existsSync(LEDGER_FILE)
    ? (JSON.parse(fs.readFileSync(LEDGER_FILE, 'utf8')) as Ledger)
    : {};
}

/**
 * What is wrong with *current* against *ledger*, one line per document.
 * `changed` is text that differs at a revision the ledger already holds, the
 * one a ledger rewrite cannot fix; `stale` is everything `npm run
 * revisions:lock` fixes.
 */
export function compare(ledger: Ledger, current: Ledger): { changed: string[]; stale: string[] } {
  const changed: string[] = [];
  const stale: string[] = [];
  for (const [file, now] of Object.entries(current)) {
    const held = ledger[file];
    if (held === undefined) {
      stale.push(`${file}: not in revisions.json`);
    } else if (now.revision < held.revision) {
      changed.push(`${file}: revision ${now.revision} is below ${held.revision}, already recorded`);
    } else if (now.revision === held.revision && now.sha256 !== held.sha256) {
      changed.push(
        `${file}: the text changed at revision ${now.revision}; raise metadata.revision (a comment counts)`,
      );
    } else if (now.revision > held.revision) {
      stale.push(`${file}: revision ${now.revision}, recorded at ${held.revision}`);
    }
  }
  for (const file of Object.keys(ledger)) {
    if (!(file in current)) stale.push(`${file}: recorded but no longer in the tree`);
  }
  return { changed, stale };
}

/**
 * The items whose component changed and whose blueprint kept its revision, one line
 * each. Importing one would change nothing for whoever deploys it.
 */
export function undeployed(ledger: Ledger, current: Ledger): string[] {
  const slugs = new Set<string>();
  for (const [file, now] of Object.entries(current)) {
    const held = ledger[file];
    if (!file.endsWith('/blueprint.yaml') && held !== undefined && held.sha256 !== now.sha256) {
      slugs.add(file.slice(0, file.indexOf('/')));
    }
  }
  return [...slugs].flatMap((slug) => {
    const held = ledger[`${slug}/blueprint.yaml`];
    const now = current[`${slug}/blueprint.yaml`];
    return held !== undefined && now !== undefined && now.revision <= held.revision
      ? [`${slug}: a component changed, so raise the blueprint's metadata.revision above ${held.revision}`]
      : [];
  });
}

/** Rewrite `revisions.json` from the tree, or refuse and write nothing. */
export function lock(): void {
  const ledger = readLedger();
  const current = currentDocuments();
  const refused = [...compare(ledger, current).changed, ...undeployed(ledger, current)];
  if (refused.length > 0) {
    console.error(`revisions.json not written:\n  ${refused.join('\n  ')}`);
    process.exit(1);
  }
  const sorted = Object.fromEntries(Object.entries(current).sort(([a], [b]) => a.localeCompare(b)));
  fs.writeFileSync(LEDGER_FILE, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(`revisions.json: ${Object.keys(sorted).length} documents`);
}
