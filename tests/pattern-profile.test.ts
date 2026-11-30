/**
 * Every value-schema `pattern` passes the platform's pattern screen.
 *
 * Component v2 §6.3 bounds patterns to a profile, and this repository's
 * validator applies the specification's reading of it. The platform's
 * importer screens patterns more strictly: it refuses `(`, `)` and `|`
 * anywhere, a `|` inside a character class included, which the specification
 * does not forbid (platform-api `platform/spec/logical_values/patterns.py`,
 * `_screen`). An item the platform refuses never reaches the storefront, so
 * the stricter screen is the one that has to hold here. Each rule below is
 * that screen's, in its order.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { discoverItems, isRecord, loadItemDocuments } from './lib/catalog.ts';
import { rel } from './lib/paths.ts';

const ATOMIC = /\\.|\[(?:\\.|[^\]\\])*\]/gs;
const QUANTIFIER = /[*+?]|\{[0-9]+(?:,[0-9]*)?\}/g;
const FORBIDDEN_ESCAPE = /\\(?:[1-9]|[pPkKbB])/;

/** Why the platform's screen refuses `pattern`, or null when it passes. */
export function screen(pattern: string): string | null {
  if (pattern.length > 256) return 'a pattern is at most 256 characters';
  if (!/^[\x20-\x7e]*$/.test(pattern)) return 'a pattern is printable ASCII only';
  if (/[()|]/.test(pattern)) return 'a pattern cannot use (, ) or |, even inside a character class';
  if (FORBIDDEN_ESCAPE.test(pattern)) return 'a pattern cannot use backreferences, property or word-boundary escapes';
  const quantifiers = pattern.replace(ATOMIC, 'x').match(QUANTIFIER) ?? [];
  if (quantifiers.length > 1) return 'a pattern may quantify at most one atom';
  if (quantifiers.length > 0 && !pattern.startsWith('^')) return "a quantified pattern must begin with '^'";
  const bounds = quantifiers.flatMap((q) => q.match(/[0-9]+/g) ?? []).map(Number);
  if (bounds.some((b) => b > 1024)) return 'a repetition bound is at most 1024';
  return null;
}

/** Every `pattern` string inside a value schema of `doc`, with its JSON pointer. */
function patterns(value: unknown, pointer = ''): Array<[string, string]> {
  if (Array.isArray(value)) return value.flatMap((v, i) => patterns(v, `${pointer}/${i}`));
  if (!isRecord(value)) return [];
  const found: Array<[string, string]> = [];
  if (typeof value['pattern'] === 'string' && typeof value['type'] === 'string') {
    found.push([`${pointer}/pattern`, value['pattern']]);
  }
  for (const [key, child] of Object.entries(value)) found.push(...patterns(child, `${pointer}/${key}`));
  return found;
}

describe('value-schema patterns pass the platform pattern screen', () => {
  it('rejects what the platform rejects', () => {
    assert.match(screen('^[a-z|~]*$') ?? '', /cannot use/);
    assert.match(screen('^a+b*$') ?? '', /at most one atom/);
    assert.match(screen('a+') ?? '', /must begin/);
    assert.equal(screen('^https://[!-#%-_a-z~]*$'), null);
  });

  for (const item of discoverItems()) {
    it(`items/${item.slug}`, async () => {
      const docs = await loadItemDocuments(item);
      const all = [...docs.components.values(), ...(docs.blueprint ? [docs.blueprint] : [])];
      for (const doc of all) {
        for (const [pointer, pattern] of patterns(doc.value)) {
          const why = screen(pattern);
          assert.equal(why, null, `${rel(doc.path)}${pointer}: ${JSON.stringify(pattern)}: ${why}`);
        }
      }
    });
  }
});
