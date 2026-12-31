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

/** The items that deploy a Blueprint: an app with all that it needs. */
export const APPS_DIR: string = path.join(REPO_ROOT, 'listings', 'apps');

/** The items that are one component, such as a database. */
export const COMPONENTS_DIR: string = path.join(REPO_ROOT, 'listings', 'components');

/** The starter agents. Drafts: no listing, so no item, and nothing imports them. */
export const STARTER_AGENTS_DIR: string = path.join(REPO_ROOT, 'listings', 'agents');

/** The folders of what the storefront offers. The listing's `itemType` decides between them. */
export const STOREFRONT_DIRS: readonly string[] = [APPS_DIR, COMPONENTS_DIR];

/**
 * The listings kept for agent templates (pelorus ADR 0215, catalog#155): the
 * Blueprints behind Musher's hosted agents. Each is an item like any under
 * `listings/` and is held to every rule an item is. The folder is what the
 * platform's import reads as "kept for agent templates", so an item never
 * moves between the two.
 */
export const MUSHER_AGENTS_DIR: string = path.join(REPO_ROOT, 'harnesses', 'templates');

/**
 * The listings kept for running a model: the Blueprints behind the engines a
 * person picks from on the Console's Models page. Kept as `harnesses/templates/` is,
 * and held to `tests/engine-templates.test.ts`.
 */
export const MUSHER_ENGINES_DIR: string = path.join(REPO_ROOT, 'engines');

/** The documents that say what each AI model is. No items: nothing deploys one. */
export const MODELS_DIR: string = path.join(REPO_ROOT, 'models');

/** Every folder that holds catalog items, one item directory per entry. */
export const ITEM_DIRS: readonly string[] = [...STOREFRONT_DIRS, MUSHER_AGENTS_DIR, MUSHER_ENGINES_DIR];

/** Repo-relative path, so a failure message is something a reader can paste into an editor. */
export const rel = (absolute: string): string => path.relative(REPO_ROOT, absolute);
