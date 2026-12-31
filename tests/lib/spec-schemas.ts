/**
 * Loads the normative JSON Schema bundles of one exact release of
 * `musher-dev/specifications`, and refuses any bytes but the released ones.
 *
 * The catalog is not the authority on what a valid item looks like; the spec is.
 * What this repository holds is the release itself: its archive, the pack,
 * vendored byte for byte under `vendor/specifications/`. A pack carries core and
 * every family, each with its bundle, specification, examples and conformance
 * corpus, so the suite needs no network at all.
 *
 * A vendored copy is still not a second authority, because nothing here is
 * trusted for being present. The archive's SHA-256 must equal the digest GitHub
 * records for that immutable release asset. It is copied into `RELEASE`, never
 * computed: a digest taken from the bytes it is meant to check would check
 * nothing. vendor/specifications/README.md shows how to verify an archive
 * against GitHub before adopting it.
 *
 * Nothing about the source is configurable. A knob for the version, a mirror, or
 * a local checkout would each be a second answer to "what is the contract",
 * which is the thing this module exists to have only one of.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import ajvModule, { type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js';

import { REPO_ROOT } from './paths.ts';

// Ajv 8 ships CommonJS with no `exports` map, so under module:nodenext TypeScript
// types the default import as the module namespace while Node hands back the class
// itself. Re-point the binding at the constructor the namespace declares.
const Ajv2020 = ajvModule as unknown as typeof ajvModule.default;

export const FAMILIES = ['listing', 'blueprint', 'component', 'model', 'agent'] as const;
export type Family = (typeof FAMILIES)[number];

/** What this suite reads from the pack: core, and the document families. */
export const SPECIFICATIONS = ['core', ...FAMILIES] as const;
export type Specification = (typeof SPECIFICATIONS)[number];

/** The `kind` discriminator each family's documents must carry. */
export const KIND_OF: Record<Family, string> = {
  listing: 'LISTING',
  blueprint: 'BLUEPRINT',
  component: 'COMPONENT',
  model: 'MODEL',
  agent: 'AGENT',
};

/** Where the pack is vendored. */
export const VENDOR_DIR = path.join(REPO_ROOT, 'vendor', 'specifications');

/**
 * The identity of the contract: one released pack, with the digest GitHub
 * records for its archive (`gh release view v<version> -R
 * musher-dev/specifications --json assets`). The version is the pack's, and says
 * nothing about a family's major.
 */
export const RELEASE = {
  version: '2.21.0',
  archiveSha256: 'bca2125e22f006327a38656f0e7f8058bf3edccc4d7c166536afcd7967bed2a3',
};

/** The vendored archive. */
export const ARCHIVE = path.join(VENDOR_DIR, `specifications-pack-v${RELEASE.version}.tar.gz`);

let unpacked: string | null = null;

/**
 * Verify the vendored archive against its pinned digest and unpack it, once per
 * process, into a scratch directory. An archive whose bytes differ from the
 * release asset is never opened.
 */
export function packRoot(): string {
  if (unpacked !== null) return unpacked;

  const name = path.relative(REPO_ROOT, ARCHIVE);
  if (!fs.existsSync(ARCHIVE)) throw new Error(`${name} is missing: the release is vendored, never fetched`);
  const sha256 = createHash('sha256').update(fs.readFileSync(ARCHIVE)).digest('hex');
  if (sha256 !== RELEASE.archiveSha256) {
    throw new Error(
      `${name} has sha256 ${sha256}, but the v${RELEASE.version} release asset is ${RELEASE.archiveSha256}. ` +
        'Whatever is vendored is not that release.',
    );
  }

  const into = fs.mkdtempSync(path.join(os.tmpdir(), 'musher-catalog-specifications-'));
  process.on('exit', () => fs.rmSync(into, { recursive: true, force: true }));
  execFileSync('tar', ['-xzf', ARCHIVE, '-C', into]);

  unpacked = into;
  return into;
}

/** The directory of one specification in the pack: `core`, or `families/<family>`. */
export const specificationDir = (name: Specification): string =>
  path.join(packRoot(), name === 'core' ? 'core' : path.join('families', name));

/** One record of component's protocol registry, reduced to the members the semantic phase reads. */
export type ProtocolRecord = {
  id: string;
  members: {
    name: string;
    role?: string;
    presence: 'required' | 'optional' | 'derived';
    sensitive: boolean;
    default?: unknown;
    schema?: { type?: string };
  }[];
};

/**
 * Component spec §6.4: the protocol registry, one JSON file per protocol beside
 * `categories.json`, is normative for each protocol's members. It is read from
 * the pinned pack rather than copied, so adopting a release adopts its
 * protocols. An empty registry would quietly make every member unknown, so it
 * is refused.
 */
export function protocolRegistry(): ProtocolRecord[] {
  const directory = path.join(specificationDir('component'), 'protocols');
  const records = fs
    .readdirSync(directory)
    .filter((file) => file.endsWith('.json') && file !== 'categories.json')
    .map((file) => JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8')) as ProtocolRecord);
  if (records.length === 0) {
    throw new Error(`v${RELEASE.version} carries no component protocol records in protocols/`);
  }
  return records;
}

/** Every `$ref` in a published bundle resolves inside `$defs`; anything else is external. */
export function externalRefs(node: unknown, found: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const child of node) externalRefs(child, found);
  } else if (node !== null && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref' && typeof value === 'string' && !value.startsWith('#')) found.push(value);
      else externalRefs(value, found);
    }
  }
  return found;
}

/**
 * Sanity on the artifact itself, before the corpus is validated with it. An
 * archive holding another family's bundle, or a truncated one, would otherwise
 * validate every item against nothing at all.
 */
function assertIsFamilyBundle(family: Family, schema: Record<string, unknown>, origin: string): void {
  const where = `${family} schema from ${origin}`;

  if (schema['$schema'] !== 'https://json-schema.org/draft/2020-12/schema') {
    throw new Error(`${where}: expected a JSON Schema 2020-12 document, got $schema=${String(schema['$schema'])}`);
  }

  // The `kind` discriminator is what establishes the family.
  const properties = schema['properties'] as Record<string, { const?: unknown }> | undefined;
  const kind = properties?.['kind']?.const;
  if (kind !== KIND_OF[family]) {
    throw new Error(`${where}: root kind discriminator is ${JSON.stringify(kind)}, expected ${KIND_OF[family]}`);
  }

  // spec README: "Every published schema is a self-contained compound document."
  const external = externalRefs(schema);
  if (external.length > 0) {
    throw new Error(`${where}: not self-contained — external $ref(s): ${external.join(', ')}`);
  }
}

export type FetchedSchema = {
  family: Family;
  schema: Record<string, unknown>;
  origin: string;
};

const inFlight = new Map<Family, Promise<FetchedSchema>>();

/** Load (once per process) and structurally vet one family's bundle. */
export function loadSchema(family: Family): Promise<FetchedSchema> {
  let pending = inFlight.get(family);
  if (!pending) {
    pending = resolveSchema(family);
    inFlight.set(family, pending);
  }
  return pending;
}

export const loadAllSchemas = (): Promise<FetchedSchema[]> => Promise.all(FAMILIES.map(loadSchema));

async function resolveSchema(family: Family): Promise<FetchedSchema> {
  const file = path.join(specificationDir(family), `${family}.schema.json`);
  const origin = `${path.relative(REPO_ROOT, ARCHIVE)}:${path.relative(packRoot(), file)}`;

  let schema: Record<string, unknown>;
  try {
    schema = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch (error) {
    throw new Error(`${family} schema in ${origin} is not valid JSON: ${(error as Error).message}`);
  }
  assertIsFamilyBundle(family, schema, origin);

  return { family, schema, origin };
}

/**
 * `validateFormats: false` is not a convenience. Core spec §6.2 makes the
 * JSON Schema `format` keyword an annotation that asserts nothing, and forbids a
 * validator from rejecting a document because a value fails one.
 */
const ajv = new Ajv2020({ allErrors: true, strict: false, validateFormats: false });

const validators = new Map<Family, ValidateFunction>();

export async function validatorFor(family: Family): Promise<ValidateFunction> {
  let validate = validators.get(family);
  if (!validate) {
    const { schema } = await loadSchema(family);
    validate = ajv.compile(schema);
    validators.set(family, validate);
  }
  return validate;
}

/** A validator for a schema that is not one of the pack's. */
export const validatorOf = (schema: Record<string, unknown>): ValidateFunction => ajv.compile(schema);

/** Ajv errors as one readable block, deepest instance path first so the specific cause leads. */
export function formatAjvErrors(errors: ErrorObject[] | null | undefined): string {
  return (errors ?? [])
    .slice()
    .sort((a, b) => b.instancePath.length - a.instancePath.length)
    .map((error) => {
      const at = error.instancePath === '' ? '/' : error.instancePath;
      const params = Object.entries(error.params ?? {})
        .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
        .join(' ');
      return `  ${at} ${error.message}${params ? ` (${params})` : ''}`;
    })
    .join('\n');
}
