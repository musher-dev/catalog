/**
 * The conditions a teammate's computer is deployed under (catalog#101).
 *
 * A node deploying AIO Sandbox, the phase-0 computer, holds a browser and a
 * shell that act with whatever the sandbox is signed in to. The security
 * review set these conditions, and this suite holds every blueprint to them:
 *
 * - a public endpoint is `RESTRICTED` and selects no `accessExemptions`. The
 *   component offers a bearer exemption, and selecting it, or `PATHS`, would
 *   let a request past the platform's sign-in on the strength of the key alone;
 * - the sandbox's key is a generated parameter, so each deployment has its own;
 * - an item that pairs the computer with a harness wires the harness to the
 *   node's private `mcpURL` with that same key, never with a literal;
 * - no listing or blueprint text of such an item puts a key in a URL.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { discoverItems, isRecord, loadItemDocuments } from './lib/catalog.ts';
import { rel } from './lib/paths.ts';

const SANDBOX_IMAGE = /^ghcr\.io\/agent-infra\/sandbox:/;
const KEY_IN_URL = /[?&](api_key|apikey|key|token)=/i;

type Doc = Record<string, unknown>;
const get = (value: unknown, ...keys: string[]): unknown =>
  keys.reduce<unknown>((acc, key) => (isRecord(acc) ? acc[key] : undefined), value);

const cases: Array<{ label: string; slug: string; blueprint: Doc; node: string; nodeDoc: Doc; text: string[] }> =
  [];
for (const item of discoverItems()) {
  if (!item.blueprintPath) continue;
  const docs = await loadItemDocuments(item);
  const blueprint = docs.blueprint?.value;
  const nodes = get(blueprint, 'spec', 'nodes');
  if (!blueprint || !isRecord(nodes)) continue;
  for (const [name, nodeDoc] of Object.entries(nodes)) {
    const ref = get(nodeDoc, 'componentRef');
    if (!isRecord(nodeDoc) || typeof ref !== 'string') continue;
    const component = docs.components.get(path.resolve(item.root, ref))?.value;
    const image = get(component, 'spec', 'workload', 'source', 'image');
    if (typeof image !== 'string' || !SANDBOX_IMAGE.test(image)) continue;
    const text = [item.blueprintPath, item.listingPath]
      .filter((p): p is string => p !== null)
      .map((p) => fs.readFileSync(p, 'utf8'));
    cases.push({ label: `${rel(item.blueprintPath)} node ${name}`, slug: item.slug, blueprint, node: name, nodeDoc, text });
  }
}

describe('a teammate computer (AIO Sandbox node)', () => {
  it('is deployed by at least one item', () => {
    assert.ok(cases.length > 0, 'no blueprint deploys an AIO Sandbox node; the suite would prove nothing');
  });

  for (const c of cases) {
    describe(c.label, () => {
      it('keeps a public endpoint behind sign-in with no access exemption', () => {
        const exposure = get(c.nodeDoc, 'exposure');
        if (exposure === undefined) return; // private: nothing outside the deployment reaches it
        assert.ok(isRecord(exposure), 'exposure must be an object');
        for (const [endpoint, value] of Object.entries(exposure)) {
          if (value === 'PRIVATE' || get(value, 'visibility') === 'PRIVATE') continue;
          assert.equal(get(value, 'access'), 'RESTRICTED', `${endpoint}: a public sandbox endpoint must be RESTRICTED`);
          const exemptions = get(value, 'accessExemptions');
          assert.ok(
            exemptions === undefined || (Array.isArray(exemptions) && exemptions.length === 0),
            `${endpoint}: selects accessExemptions ${JSON.stringify(exemptions)}; BEARER and PATHS are refused`,
          );
        }
      });

      it('takes its key from a generated parameter', () => {
        const binding = get(c.nodeDoc, 'bindings', 'apiKey');
        const param = get(binding, 'parameter');
        assert.equal(typeof param, 'string', 'apiKey must be bound to a parameter, never a literal');
        assert.ok(
          isRecord(get(c.blueprint, 'spec', 'parameters', param as string, 'generator')),
          `parameter ${String(param)} must be generated, so each deployment has its own key`,
        );
      });

      if (!c.slug.endsWith('-computer')) return;

      it('is wired to the harness through mcpURL and the same key', () => {
        const key = get(c.nodeDoc, 'bindings', 'apiKey', 'parameter');
        const nodes = get(c.blueprint, 'spec', 'nodes') as Doc;
        const harnesses = Object.entries(nodes).filter(([, n]) => get(n, 'bindings', 'mcpServerURL') !== undefined);
        assert.equal(harnesses.length, 1, 'exactly one node takes the computer as its MCP server');
        const [name, harness] = harnesses[0]!;
        assert.deepEqual(get(harness, 'bindings', 'mcpServerURL'), { node: c.node, output: 'mcpURL' }, `${name}.mcpServerURL`);
        assert.deepEqual(get(harness, 'bindings', 'mcpServerCredential'), { parameter: key }, `${name}.mcpServerCredential`);
      });

      it('never puts a key in a URL in its blueprint or listing', () => {
        for (const text of c.text) {
          assert.doesNotMatch(text, KEY_IN_URL);
        }
      });
    });
  }
});
