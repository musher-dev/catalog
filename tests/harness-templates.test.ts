/**
 * The listings kept for agent templates (pelorus ADR 0215, catalog#155).
 *
 * Each item under `harnesses/templates/` is the Blueprint behind one of Musher's
 * hosted agents. An agent template follows it by slug, and the platform's
 * import marks it kept for agent templates because of the folder it came
 * from, so no customer browses or deploys it as an app. Every other suite
 * holds these items to what any item is held to; this one holds what is
 * particular to them:
 *
 * - the slug is `musher-agent-<harness>`, and nothing under `listings/` takes
 *   that prefix, so the folder and the name never disagree;
 * - the listing is a BLUEPRINT whose `agentParts` are exactly `HARNESS`,
 *   which is what a template revision may pin (platform-api#2377);
 * - the Blueprint declares the two parameters a template revision names for
 *   the Musher MCP (ADR 0215, decision 6): `mcpServers`, the servers
 *   parameter, and `mcpCredential1`, the key parameter, each bound to the
 *   input of the same name on a node;
 * - the summary says it is a hosted agent's, not an app's;
 * - no listing names a kept listing as an alternative, since a kept listing
 *   has no page anyone could follow the link to.
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import YAML from 'yaml';

import { discoverItems, isRecord } from './lib/catalog.ts';
import { MUSHER_AGENTS_DIR, STOREFRONT_DIRS } from './lib/paths.ts';

const PREFIX = 'musher-agent-';
const SLUG = /^musher-agent-[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The parameters a template revision names: its servers parameter and its key parameter. */
const MCP_PARAMETERS = ['mcpServers', 'mcpCredential1'] as const;

type Doc = Record<string, unknown>;
const get = (value: unknown, ...keys: string[]): unknown =>
  keys.reduce<unknown>((acc, key) => (isRecord(acc) ? acc[key] : undefined), value);
const read = (file: string | null): Doc | undefined => {
  if (file === null) return undefined;
  const parsed: unknown = YAML.parse(fs.readFileSync(file, 'utf8'));
  return isRecord(parsed) ? parsed : undefined;
};

const kept = discoverItems(MUSHER_AGENTS_DIR);
const catalog = discoverItems(STOREFRONT_DIRS);
const keptSlugs = new Set(kept.map((item) => item.slug));

describe('listings kept for agent templates', () => {
  it(`leaves the ${PREFIX} prefix to harnesses/templates/`, () => {
    const taken = catalog.filter((item) => item.slug.startsWith(PREFIX)).map((item) => item.label);
    assert.deepEqual(taken, [], `listings/ holds ${taken.join(', ')}; a ${PREFIX}* item belongs under harnesses/templates/`);
  });

  // A harness is started from Agents in the Console, not deployed as an app (#231).
  it('leaves the HARNESS part to harnesses/templates/', () => {
    const harnesses = catalog.filter((item) => {
      const parts = get(read(item.listingPath), 'spec', 'agentParts');
      return Array.isArray(parts) && parts.includes('HARNESS');
    });
    assert.deepEqual(harnesses.map((item) => item.label), [], 'a harness belongs under harnesses/templates/ (harnesses/README.md)');
  });

  it('is never named as an alternative', () => {
    const links = [...catalog, ...kept].flatMap((item) => {
      const alternatives = get(read(item.listingPath), 'spec', 'alternatives');
      return (Array.isArray(alternatives) ? alternatives : [])
        .map((alternative) => get(alternative, 'listingRef'))
        .filter((ref): ref is string => typeof ref === 'string' && keptSlugs.has(ref))
        .map((ref) => `${item.label} -> ${ref}`);
    });
    assert.deepEqual(links, [], `listingRefs naming a kept listing: ${links.join(', ')}`);
  });
});

for (const item of kept) {
  describe(item.label, () => {
    const listing = read(item.listingPath);
    const blueprint = read(item.blueprintPath);

    it(`is named ${PREFIX}<harness>`, () => {
      assert.match(item.slug, SLUG);
    });

    it('is a BLUEPRINT listing whose only agent part is HARNESS', () => {
      assert.equal(get(listing, 'spec', 'itemType'), 'BLUEPRINT');
      assert.deepEqual(get(listing, 'spec', 'agentParts'), ['HARNESS']);
    });

    it('says it is a hosted agent\'s Blueprint', () => {
      const summary = String(get(listing, 'spec', 'summary') ?? '');
      assert.match(summary, /\bhosted (?:[\w-]+ )?agent\b/i, `${item.label}: the summary says whose Blueprint this is`);
    });

    for (const name of MCP_PARAMETERS) {
      it(`declares ${name} and binds it to a node's ${name}`, () => {
        assert.ok(isRecord(get(blueprint, 'spec', 'parameters', name)), `${item.label}: no parameter ${name}`);
        const nodes = get(blueprint, 'spec', 'nodes');
        const bound = Object.entries(isRecord(nodes) ? nodes : {}).filter(
          ([, node]) => get(node, 'bindings', name, 'parameter') === name,
        );
        assert.equal(bound.length, 1, `${item.label}: exactly one node binds ${name} to the ${name} parameter`);
      });
    }
  });
}
