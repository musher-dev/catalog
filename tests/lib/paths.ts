import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Repository root — this file lives at `<root>/tests/lib/`. */
export const REPO_ROOT: string = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
);

/** The directory of a Musher project that holds its documents (project v2 §3), so an item's root. */
export const PROJECT_DIR = '.musher';

export const ITEMS_DIR: string = path.join(REPO_ROOT, 'catalog', 'listings');

/**
 * The listings kept for agent templates (pelorus ADR 0215, catalog#155): the
 * Blueprints behind Musher's hosted agents. Each is an item like any under
 * `catalog/listings/` and is held to every rule an item is. The folder is what the
 * platform's import reads as "kept for agent templates", so an item never
 * moves between the two.
 */
export const MUSHER_AGENTS_DIR: string = path.join(REPO_ROOT, 'hosted-agents', 'templates');

/**
 * The listings kept for running a model: the Blueprints behind the engines a
 * person picks from on the Console's Models page. Kept as `hosted-agents/templates/` is,
 * and held to `tests/musher-engines.test.ts`.
 */
export const MUSHER_ENGINES_DIR: string = path.join(REPO_ROOT, 'model-engines', 'templates');

/** Every folder that holds catalog items, one item directory per entry. */
export const ITEM_DIRS: readonly string[] = [ITEMS_DIR, MUSHER_AGENTS_DIR, MUSHER_ENGINES_DIR];

/** Repo-relative path, so a failure message is something a reader can paste into an editor. */
export const rel = (absolute: string): string => path.relative(REPO_ROOT, absolute);
