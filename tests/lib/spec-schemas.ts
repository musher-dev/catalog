/**
 * Loads the normative JSON Schema bundles for one exact, released version of
 * each `musher-dev/specifications` family, and refuses any bytes but the
 * released ones.
 *
 * The catalog is not the authority on what a valid item looks like; the spec is.
 * What this repository holds is the release itself: each family's release
 * archive, vendored byte for byte under `vendor/specifications/`. An archive
 * carries its family's bundle, specification, examples, conformance corpus and
 * whole dependency closure, so the suite needs no network at all.
 *
 * A vendored copy is still not a second authority, because nothing here is
 * trusted for being present. Each archive's SHA-256 must equal the digest
 * GitHub records for that immutable release asset, and each bundle inside it
 * must equal the `bundleSha256` the release ledger records (the specification
 * repository's `published.json`). Both are copied into `RELEASES`, never
 * computed: a digest taken from the bytes it is meant to check would check
 * nothing. vendor/specifications/README.md shows how to verify an archive
 * against GitHub before adopting it.
 *
 * Adopting a new release is a deliberate change of the archive and that
 * family's entry in `RELEASES`, in the same pull request. Each family numbers
 * its own releases, so the versions differ, but the three document families
 * sit on one core release, the one `RELEASES.core` pins.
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

export const FAMILIES = ['listing', 'blueprint', 'component', 'model'] as const;
export type Family = (typeof FAMILIES)[number];

/** Every family with a release archive: the document families, and core. */
export const ARCHIVE_FAMILIES = ['core', 'component', 'blueprint', 'listing', 'model'] as const;
export type ArchiveFamily = (typeof ARCHIVE_FAMILIES)[number];

/** The `kind` discriminator each family's documents must carry. */
export const KIND_OF: Record<Family, string> = {
  listing: 'LISTING',
  blueprint: 'BLUEPRINT',
  component: 'COMPONENT',
  model: 'MODEL',
};

/** Where the release archives are vendored. */
export const VENDOR_DIR = path.join(REPO_ROOT, 'vendor', 'specifications');

/**
 * The identity of the contract: one released version per family, with the
 * digests that pin its bytes.
 *
 * `archiveSha256` is the digest GitHub records for the release's `.tar.gz`
 * asset (`gh release view <family>/v<version> -R musher-dev/specifications
 * --json assets`), which the release's `SHA256SUMS` also lists.
 * `bundleSha256` is the family's entry in the release ledger,
 * https://specifications.musher.dev/published.json. Core publishes no bundle of
 * its own, so it carries only the archive digest.
 *
 * `core` is set where a family sits on another core release than the one below.
 * Model documents share no document and no reference with an item, so their
 * release can be newer. It goes once the items adopt the same core.
 */
export const RELEASES: Record<
  ArchiveFamily,
  { version: string; archiveSha256: string; bundleSha256?: string; core?: string }
> = {
  core: {
    version: '2.7.0',
    archiveSha256: 'c27a7737b2b83e2c954b2ed99e3d819c1c706c463cedd962271b968284e145ee',
  },
  component: {
    version: '2.6.1',
    archiveSha256: 'ccef3a6e414647bb5b38ef5f719724689f60915e069ef9eaff119685aa854613',
    bundleSha256: '9959f4361119628e0d1d2433e936a9dc9f7da8d10f61bf97c627a4498894cd6c',
  },
  blueprint: {
    version: '2.6.1',
    archiveSha256: '106ee1806f5a47a129f1123cb0af000dd92580f35ec85fad9184c7d12d18778f',
    bundleSha256: 'be974d87bcf51bd44b90c386751f4559ddedff821485b44a188a2dd0e35024b4',
  },
  listing: {
    version: '2.2.1',
    archiveSha256: 'e5bc5dcf46ca1af7480adc3371e285f78b16fc9873832ab59956e2fa22ea6a04',
    bundleSha256: '7e8c4fde740c836042f033450f6f114fef2cb22c6a6316d4e0ff09a97174cc8f',
  },
  model: {
    version: '2.0.0',
    archiveSha256: '9d8b96f8db1c94b64795d940dcbd18ba542cbca2e2a1edfcb61c1bd0057a36c3',
    bundleSha256: 'b0fed7aeb4ac44f01105b473365e2c429d179296afac945af380a092a201fcad',
    core: '2.19.0',
  },
};

/** The released version of one family, as the release tag spells it. */
export const releaseOf = (family: ArchiveFamily): string => RELEASES[family].version;

/** The major version a release belongs to, as the archive's root directory spells it. */
const majorOf = (family: ArchiveFamily): string => `v${releaseOf(family).split('.')[0]}`;

/** The exact release URL a bundle names as its `$id`, and the editor reads it from. */
export const schemaUrl = (family: Family): string =>
  `https://specifications.musher.dev/${family}/v${releaseOf(family)}/${family}.schema.json`;

/** The vendored archive of one family's release. */
export const archivePath = (family: ArchiveFamily): string =>
  path.join(VENDOR_DIR, `${family}-v${releaseOf(family)}.tar.gz`);

let unpacked: string | null = null;

/**
 * Verify every vendored archive against its pinned digest and unpack them all,
 * once per process, into one scratch directory. An archive whose bytes differ
 * from the release asset is never opened.
 */
export function releasesRoot(): string {
  if (unpacked !== null) return unpacked;

  const into = fs.mkdtempSync(path.join(os.tmpdir(), 'musher-catalog-specifications-'));
  process.on('exit', () => fs.rmSync(into, { recursive: true, force: true }));

  for (const family of ARCHIVE_FAMILIES) {
    const archive = archivePath(family);
    if (!fs.existsSync(archive)) {
      throw new Error(`${path.relative(REPO_ROOT, archive)} is missing: the ${family}/v${releaseOf(family)} release is vendored, never fetched`);
    }
    const sha256 = createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
    if (sha256 !== RELEASES[family].archiveSha256) {
      throw new Error(
        `${path.relative(REPO_ROOT, archive)} has sha256 ${sha256}, but the ${family}/v${releaseOf(family)} ` +
          `release asset is ${RELEASES[family].archiveSha256}. Whatever is vendored is not that release.`,
      );
    }
    execFileSync('tar', ['-xzf', archive, '-C', into]);
  }

  unpacked = into;
  return into;
}

/** The directory one family's archive unpacks to, e.g. `component-v2`. */
export const releaseDir = (family: ArchiveFamily): string => path.join(releasesRoot(), `${family}-${majorOf(family)}`);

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
 * the pinned archive rather than copied, so adopting a release adopts its
 * protocols. An empty registry would quietly make every member unknown, so it
 * is refused.
 */
export function protocolRegistry(): ProtocolRecord[] {
  const directory = path.join(releaseDir('component'), 'protocols');
  const records = fs
    .readdirSync(directory)
    .filter((file) => file.endsWith('.json') && file !== 'categories.json')
    .map((file) => JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8')) as ProtocolRecord);
  if (records.length === 0) {
    throw new Error(`component/v${releaseOf('component')} carries no protocol records in protocols/`);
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
  sha256: string;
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
  const file = path.join(releaseDir(family), `${family}.schema.json`);
  const origin = `${path.relative(REPO_ROOT, archivePath(family))}:${path.basename(releaseDir(family))}/${family}.schema.json`;
  const text = fs.readFileSync(file, 'utf8');

  // The digest is checked before the bytes are even parsed: anything else is not
  // the release this corpus is pinned to, whatever it claims to be.
  const sha256 = createHash('sha256').update(text).digest('hex');
  if (sha256 !== RELEASES[family].bundleSha256) {
    throw new Error(
      `${family} schema in ${origin} has sha256 ${sha256}, but the ${family}/v${releaseOf(family)} ` +
        `release ledger records ${RELEASES[family].bundleSha256}.`,
    );
  }

  let schema: Record<string, unknown>;
  try {
    schema = JSON.parse(text) as Record<string, unknown>;
  } catch (error) {
    throw new Error(`${family} schema in ${origin} is not valid JSON: ${(error as Error).message}`);
  }
  assertIsFamilyBundle(family, schema, origin);

  // A released bundle carries its exact-version `$id`.
  if (schema['$id'] !== schemaUrl(family)) {
    throw new Error(`${family} schema in ${origin}: $id is ${String(schema['$id'])}, expected ${schemaUrl(family)}`);
  }

  return { family, schema, origin, sha256 };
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
