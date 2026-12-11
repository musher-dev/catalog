/**
 * Blueprint spec §5.1 — BP-PARAM-002, the intersection of the value schemas a
 * parameter binds.
 *
 * Inputs that declare different schemas may share a parameter as long as some
 * value satisfies them all. The specification does not ask for a general
 * satisfiability decision: it lists the conditions under which the
 * intersection is empty, each decided keyword by keyword and through `items`
 * and `properties`, and an implementation reports exactly those. This module is
 * that list, written once so every condition carries the keywords it names.
 *
 * `pattern` is compared with nothing but the members of an `enum` and a
 * generator's output language: whether two patterns share a string is left to
 * resolution, where a value that misses one is `ERR_VALUE_CONSTRAINT`.
 */
import { isRecord } from './catalog.ts';

type Schema = Record<string, unknown>;

const schemaOf = (value: unknown): Schema => (isRecord(value) ? value : {});
const numberOf = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined);

/** Arrays that are sets in a value schema: their order is not part of the schema. */
const SET_KEYWORDS = new Set(['required', 'enum']);

function equal(a: unknown, b: unknown, asSet = false): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    if (asSet) return a.every((value) => b.some((other) => equal(value, other))) && b.every((value) => a.some((other) => equal(value, other)));
    return a.every((value, index) => equal(value, b[index]));
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every((key) => equal(a[key], b[key], SET_KEYWORDS.has(key)));
  }
  return false;
}

/**
 * Two value schemas are the same schema when they differ only in mapping order
 * or in the order of a set: `required` and `enum` are sets (BP-PARAM-002).
 * Nested schemas are compared the same way, which reads a property named
 * `required` or `enum` inside `properties` as a set too; that only ever makes
 * two schemas equal that would otherwise go on to the intersection, which then
 * finds them compatible all the same.
 */
export const sameSchema = (a: Schema, b: Schema): boolean => equal(a, b);

/** Whether a value satisfies a value schema, for the keywords the bounded profile carries. */
export function satisfies(value: unknown, schema: Schema): boolean {
  const type = schema['type'];
  if (typeof type === 'string' && !hasType(value, type)) return false;
  if (Array.isArray(schema['enum']) && !schema['enum'].some((member) => equal(member, value))) return false;
  if ('const' in schema && !equal(schema['const'], value)) return false;

  if (typeof value === 'number') {
    const minimum = numberOf(schema['minimum']);
    const maximum = numberOf(schema['maximum']);
    const exclusiveMinimum = numberOf(schema['exclusiveMinimum']);
    const exclusiveMaximum = numberOf(schema['exclusiveMaximum']);
    if (minimum !== undefined && value < minimum) return false;
    if (maximum !== undefined && value > maximum) return false;
    if (exclusiveMinimum !== undefined && value <= exclusiveMinimum) return false;
    if (exclusiveMaximum !== undefined && value >= exclusiveMaximum) return false;
  }

  if (typeof value === 'string') {
    const length = [...value].length;
    const minLength = numberOf(schema['minLength']);
    const maxLength = numberOf(schema['maxLength']);
    if (minLength !== undefined && length < minLength) return false;
    if (maxLength !== undefined && length > maxLength) return false;
    if (typeof schema['pattern'] === 'string' && !matches(schema['pattern'], value)) return false;
  }

  if (Array.isArray(value)) {
    const minItems = numberOf(schema['minItems']);
    const maxItems = numberOf(schema['maxItems']);
    if (minItems !== undefined && value.length < minItems) return false;
    if (maxItems !== undefined && value.length > maxItems) return false;
    if (isRecord(schema['items']) && !value.every((item) => satisfies(item, schema['items'] as Schema))) return false;
  }

  if (isRecord(value)) {
    const properties = schemaOf(schema['properties']);
    const required = Array.isArray(schema['required']) ? schema['required'] : [];
    if (!required.every((name) => typeof name === 'string' && Object.hasOwn(value, name))) return false;
    for (const [name, member] of Object.entries(value)) {
      if (Object.hasOwn(properties, name)) {
        if (!satisfies(member, schemaOf(properties[name]))) return false;
      } else if (schema['additionalProperties'] === false) {
        return false;
      } else if (isRecord(schema['additionalProperties']) && !satisfies(member, schema['additionalProperties'])) {
        return false;
      }
    }
  }

  return true;
}

function hasType(value: unknown, type: string): boolean {
  switch (type) {
    case 'string':
      return typeof value === 'string';
    case 'integer':
      return Number.isInteger(value);
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'array':
      return Array.isArray(value);
    case 'object':
      return isRecord(value);
    case 'null':
      return value === null;
    default:
      return true;
  }
}

/** ECMA-262 `pattern`, unanchored as JSON Schema reads it. A pattern this engine cannot compile decides nothing. */
function matches(pattern: string, value: string): boolean {
  try {
    return new RegExp(pattern, 'u').test(value);
  } catch {
    return true;
  }
}

/**
 * Component spec §5.3.1 — an entry map: an object schema whose
 * `additionalProperties` is a string value schema and which declares nothing
 * else. It holds any property the environment-variable grammar names.
 */
const isEntryMap = (schema: Schema): boolean =>
  schema['type'] === 'object' && isRecord(schema['additionalProperties']) && !('properties' in schema);

/** COMP-ENVVAR-004 — the names an entry map's entries may take. */
const ENV_VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

/**
 * The keywords whose constraints cannot hold together across `schemas`, by the
 * first of BP-PARAM-002's conditions that empties their intersection, or null
 * when none does.
 */
export function intersectionConflict(schemas: readonly Schema[]): string | null {
  if (schemas.length < 2) return null;

  // Types: integer beside number intersects to integer; anything else differing is empty.
  const types = new Set(schemas.map((schema) => schema['type']).filter((type): type is string => typeof type === 'string'));
  let type: string | undefined;
  if (types.size === 1) type = [...types][0];
  else if (types.size === 2 && types.has('integer') && types.has('number')) type = 'integer';
  else if (types.size > 1) return '`type`';

  // An enum keeps only the members every other schema accepts.
  for (const [index, schema] of schemas.entries()) {
    const members = schema['enum'];
    if (!Array.isArray(members)) continue;
    const others = schemas.filter((_, other) => other !== index);
    if (!members.some((member) => others.every((other) => satisfies(member, other)))) return '`enum`';
  }

  const bounds = numericConflict(schemas, type === 'integer');
  if (bounds) return bounds;

  const greatest = (keyword: string): number | undefined => {
    const values = schemas.map((schema) => numberOf(schema[keyword])).filter((value): value is number => value !== undefined);
    return values.length > 0 ? Math.max(...values) : undefined;
  };
  const least = (keyword: string): number | undefined => {
    const values = schemas.map((schema) => numberOf(schema[keyword])).filter((value): value is number => value !== undefined);
    return values.length > 0 ? Math.min(...values) : undefined;
  };

  const minLength = greatest('minLength');
  const maxLength = least('maxLength');
  if (minLength !== undefined && maxLength !== undefined && minLength > maxLength) return '`minLength` and `maxLength`';

  const minItems = greatest('minItems');
  const maxItems = least('maxItems');
  if (minItems !== undefined && maxItems !== undefined && minItems > maxItems) return '`minItems` and `maxItems`';
  if (minItems !== undefined && minItems >= 1) {
    const items = schemas.map((schema) => schema['items']).filter(isRecord);
    const conflict = intersectionConflict(items);
    if (conflict) return `${conflict} under \`items\``;
  }

  // Objects: a required property every schema can hold, under schemas that meet.
  const entryMaps = schemas.filter(isEntryMap);
  const closed = schemas.filter((schema) => schema['additionalProperties'] === false);
  const required = new Set(schemas.flatMap((schema) => (Array.isArray(schema['required']) ? schema['required'] : [])).filter((name): name is string => typeof name === 'string'));
  for (const name of required) {
    if (closed.some((schema) => !Object.hasOwn(schemaOf(schema['properties']), name))) return `\`required\` and \`properties\` (${name})`;
    if (entryMaps.length > 0 && !ENV_VAR_NAME.test(name)) return `\`required\` and \`additionalProperties\` (${name})`;
    const members = schemas
      .map((schema) => {
        const properties = schemaOf(schema['properties']);
        if (Object.hasOwn(properties, name)) return schemaOf(properties[name]);
        return isEntryMap(schema) ? schemaOf(schema['additionalProperties']) : undefined;
      })
      .filter((member): member is Schema => member !== undefined);
    const conflict = intersectionConflict(members);
    if (conflict) return `${conflict} under \`properties\` (${name})`;
  }

  return null;
}

/** The greatest lower bound against the least upper bound, and for integers whether one lies between. */
function numericConflict(schemas: readonly Schema[], integer: boolean): string | null {
  let lower: { value: number; exclusive: boolean; keyword: string } | undefined;
  let upper: { value: number; exclusive: boolean; keyword: string } | undefined;

  for (const schema of schemas) {
    for (const [keyword, exclusive] of [
      ['minimum', false],
      ['exclusiveMinimum', true],
    ] as const) {
      const value = numberOf(schema[keyword]);
      if (value === undefined) continue;
      if (!lower || value > lower.value || (value === lower.value && exclusive)) lower = { value, exclusive, keyword };
    }
    for (const [keyword, exclusive] of [
      ['maximum', false],
      ['exclusiveMaximum', true],
    ] as const) {
      const value = numberOf(schema[keyword]);
      if (value === undefined) continue;
      if (!upper || value < upper.value || (value === upper.value && exclusive)) upper = { value, exclusive, keyword };
    }
  }
  if (!lower || !upper) return null;

  const named = `\`${lower.keyword}\` and \`${upper.keyword}\``;
  if (lower.value > upper.value) return named;
  if (lower.value === upper.value && (lower.exclusive || upper.exclusive)) return named;
  if (integer) {
    const low = lower.exclusive ? Math.floor(lower.value) + 1 : Math.ceil(lower.value);
    const high = upper.exclusive ? Math.ceil(upper.value) - 1 : Math.floor(upper.value);
    if (low > high) return named;
  }
  return null;
}

/** Each generator encoding's alphabet — blueprint spec §5.2, BP-PARAM-004. */
const ALPHABETS: Record<string, string> = {
  HEX: '0123456789abcdef',
  BASE64: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',
  BASE64URL: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_',
};

/**
 * BP-PARAM-004's output language: every string of the encoded length whose
 * characters are drawn from the encoding's alphabet, with BASE64's `=` padding
 * in its fixed last positions.
 */
function outputLanguage(generator: Schema): { length: number; alphabet: string; padding: number } {
  const bytes = typeof generator['byteLength'] === 'number' ? generator['byteLength'] : 32;
  switch (generator['encoding']) {
    case 'BASE64':
      return { length: 4 * Math.ceil(bytes / 3), alphabet: ALPHABETS['BASE64']!, padding: (3 - (bytes % 3)) % 3 };
    case 'BASE64URL':
      return { length: Math.ceil((4 * bytes) / 3), alphabet: ALPHABETS['BASE64URL']!, padding: 0 };
    default:
      return { length: 2 * bytes, alphabet: ALPHABETS['HEX']!, padding: 0 };
  }
}

/**
 * BP-PARAM-002's last condition: a generated parameter whose inputs declare
 * different schemas can produce a value, among those its output language holds,
 * that fails one of them. Length, type and `enum` are decided exactly. A
 * `pattern` is decided against strings that between them use every character
 * of the alphabet in every position class — each character repeated, and the
 * alphabet cycled — which is exact for the character-class patterns such a
 * schema writes, and never reports a pattern every string of the language
 * satisfies.
 */
export function generatorConflict(generator: Schema, schemas: readonly Schema[]): string | null {
  const { length, alphabet, padding } = outputLanguage(generator);
  const body = length - padding;
  const pad = '='.repeat(padding);
  const samples = [
    ...[...alphabet].map((character) => character.repeat(body) + pad),
    Array.from({ length: body }, (_, index) => alphabet[index % alphabet.length]).join('') + pad,
  ];

  for (const schema of schemas) {
    if (typeof schema['type'] === 'string' && schema['type'] !== 'string') return '`type`';
    const minLength = numberOf(schema['minLength']);
    const maxLength = numberOf(schema['maxLength']);
    if (minLength !== undefined && length < minLength) return '`minLength`';
    if (maxLength !== undefined && length > maxLength) return '`maxLength`';
    if (Array.isArray(schema['enum']) && !samples.every((sample) => schema['enum'] && (schema['enum'] as unknown[]).includes(sample))) return '`enum`';
    const pattern = schema['pattern'];
    if (typeof pattern === 'string' && !samples.every((sample) => matches(pattern, sample))) return '`pattern`';
  }
  return null;
}
