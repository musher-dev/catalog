/**
 * The conditions a teammate's computer is deployed under (catalog#101).
 *
 * A node deploying AIO Sandbox, the phase-0 computer, holds a browser and a
 * shell that act with whatever the sandbox is signed in to. The security
 * review set these conditions, and this suite holds every blueprint that
 * deploys the sandbox to them, whatever the item is called:
 *
 * - a public endpoint is `RESTRICTED` and selects no `accessExemptions`. The
 *   component offers a bearer exemption, and selecting it, or `PATHS`, would
 *   let a request past the platform's sign-in on the strength of the key alone;
 * - the key is a generated parameter, so each deployment has its own, bound to
 *   exactly two inputs: the sandbox's `apiKey` and one harness credential;
 * - JupyterLab and code-server are off;
 * - a node that reads the sandbox reads only its `mcpURL`, which the component
 *   builds from the private address, and no sandbox output carries the key;
 * - no blueprint or listing text puts a key in a URL. A short-lived `ticket`
 *   in a URL is the sanctioned way to watch, so it is not a key here.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { discoverItems, isRecord, loadItemDocuments } from './lib/catalog.ts';
import { rel } from './lib/paths.ts';

/** Any registry or mirror, by tag or by digest. */
const SANDBOX_IMAGE = /(^|\/)agent-infra\/sandbox(:|@|$)/;
const KEY_IN_URL =
  /[?&#;](api[_-]?key|apikey|x-aio-api-key|access[_-]?token|auth[_-]?token|id[_-]?token|token|key|secret|password|bearer|jwt[_-]?token)=/i;
/** Harness inputs that may carry the computer's key: #102's wired server, and agent-zero's own. */
const HARNESS_KEY_INPUTS = new Set(['mcpServerCredential', 'sandboxAPIKey']);

type Doc = Record<string, unknown>;
const get = (value: unknown, ...keys: string[]): unknown =>
  keys.reduce<unknown>((acc, key) => (isRecord(acc) ? acc[key] : undefined), value);

type Case = { label: string; blueprint: Doc; node: string; nodeDoc: Doc; component: Doc; text: Array<[string, string]> };
const cases: Case[] = [];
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
    const hardened = get(component, 'spec', 'contract', 'inputs', 'authHardeningHook') !== undefined;
    if (!component || !((typeof image === 'string' && SANDBOX_IMAGE.test(image)) || hardened)) continue;
    // Blueprint and listing as written; components as what they produce: the
    // parsed document without comments and `description`s, which may document
    // the forms upstream accepts without the item ever building one.
    const text: Array<[string, string]> = [item.blueprintPath, item.listingPath]
      .filter((p): p is string => p !== null)
      .map((p): [string, string] => [rel(p), fs.readFileSync(p, 'utf8')]);
    for (const [p, doc] of docs.components) {
      text.push([rel(p), JSON.stringify(doc.value ?? {}, (k, v) => (k === 'description' ? undefined : v))]);
    }
    cases.push({ label: `${rel(item.blueprintPath)} node ${name}`, blueprint, node: name, nodeDoc, component, text });
  }
}

const placeholder = (namespace: string, name: string): RegExp =>
  new RegExp(`\\$\\{\\{\\s*${namespace}\\.${name}(\\.[A-Za-z0-9_-]+)*\\s*\\}\\}`, 'g');

/** Every `{node, input}` whose binding is `{parameter: name}`, or a template naming it. */
function parameterBindings(blueprint: Doc, name: string): Array<{ node: string; input: string }> {
  const out: Array<{ node: string; input: string }> = [];
  for (const [node, doc] of Object.entries((get(blueprint, 'spec', 'nodes') as Doc) ?? {})) {
    for (const [input, binding] of Object.entries((get(doc, 'bindings') as Doc) ?? {})) {
      const template = get(binding, 'template');
      if (get(binding, 'parameter') === name || (typeof template === 'string' && placeholder('parameters', name).test(template))) {
        out.push({ node, input });
      }
    }
  }
  return out;
}

/** Every binding that reads node `sandbox`, directly or through a template, with the output it reads. */
function sandboxReaders(blueprint: Doc, sandbox: string): Array<{ node: string; input: string; output: unknown }> {
  const out: Array<{ node: string; input: string; output: unknown }> = [];
  for (const [node, doc] of Object.entries((get(blueprint, 'spec', 'nodes') as Doc) ?? {})) {
    for (const [input, binding] of Object.entries((get(doc, 'bindings') as Doc) ?? {})) {
      if (get(binding, 'node') === sandbox) out.push({ node, input, output: get(binding, 'output') });
      const template = get(binding, 'template');
      if (typeof template !== 'string') continue;
      for (const m of template.matchAll(new RegExp(`\\$\\{\\{\\s*nodes\\.${sandbox}\\.outputs\\.([A-Za-z0-9_-]+)\\s*\\}\\}`, 'g'))) {
        out.push({ node, input, output: `${m[1]} (in a template)` });
      }
    }
  }
  return out;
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

      it('takes a generated key bound to the sandbox and one harness credential only', () => {
        const key = get(c.nodeDoc, 'bindings', 'apiKey', 'parameter');
        assert.equal(typeof key, 'string', 'apiKey must be bound to a parameter, never a literal');
        assert.ok(
          isRecord(get(c.blueprint, 'spec', 'parameters', key as string, 'generator')),
          `parameter ${String(key)} must be generated, so each deployment has its own key`,
        );
        const bound = parameterBindings(c.blueprint, key as string);
        const others = bound.filter((b) => !(b.node === c.node && b.input === 'apiKey'));
        assert.equal(others.length, 1, `${String(key)} must reach exactly one other input; it reaches ${JSON.stringify(bound)}`);
        assert.notEqual(others[0]!.node, c.node, `${String(key)} is bound to a second input of the sandbox itself`);
        assert.ok(HARNESS_KEY_INPUTS.has(others[0]!.input), `${String(key)} reaches ${others[0]!.input}, not a harness credential`);
      });

      it('turns JupyterLab and code-server off, and keeps the auth hardening', () => {
        for (const flag of ['disableJupyter', 'disableCodeServer']) {
          assert.deepEqual(get(c.nodeDoc, 'bindings', flag), { value: 'true' }, `${flag} must be bound to 'true'`);
        }
        assert.equal(
          get(c.nodeDoc, 'bindings', 'authHardeningHook'),
          undefined,
          'authHardeningHook must stay unbound, so the component default that narrows unauthenticated routes applies',
        );
      });

      it('is read only through its private mcpURL, and publishes no key', () => {
        const template = get(c.component, 'spec', 'contract', 'outputs', 'mcpURL', 'from', 'template');
        assert.equal(typeof template, 'string', 'mcpURL must be a template output');
        assert.match(
          template as string,
          /^http:\/\/\$\{\{\s*self\.endpoints\.[a-z0-9-]+\.privateAddress\s*\}\}\/mcp$/,
          'mcpURL must be the private address, and nothing else, as its host',
        );
        for (const [name, output] of Object.entries((get(c.component, 'spec', 'contract', 'outputs') as Doc) ?? {})) {
          assert.notEqual(get(output, 'from', 'input'), 'apiKey', `output ${name} forwards the key`);
          const t = get(output, 'from', 'template');
          assert.ok(typeof t !== 'string' || !/apiKey/.test(t), `output ${name} builds a value from the key`);
        }
        const nodes = get(c.blueprint, 'spec', 'nodes') as Doc;
        const readers = sandboxReaders(c.blueprint, c.node);
        assert.ok(readers.length > 0, 'no node reads the sandbox; a computer nothing drives is not this pattern');
        for (const r of readers) {
          assert.equal(r.output, 'mcpURL', `${r.node}.${r.input} reads ${String(r.output)}, not mcpURL`);
        }
        const wired = Object.entries(nodes).filter(([, doc]) => get(doc, 'bindings', 'mcpServerURL') !== undefined);
        for (const [node, doc] of wired) {
          assert.deepEqual(get(doc, 'bindings', 'mcpServerURL'), { node: c.node, output: 'mcpURL' }, `${node}.mcpServerURL`);
          const key = get(c.nodeDoc, 'bindings', 'apiKey', 'parameter');
          assert.deepEqual(get(doc, 'bindings', 'mcpServerCredential'), { parameter: key }, `${node}.mcpServerCredential`);
        }
      });

      it('never puts a key in a URL in its blueprint, listing or components', () => {
        for (const [file, text] of c.text) {
          const hit = text.match(KEY_IN_URL);
          assert.equal(hit, null, `${file} puts a key in a URL: ${hit?.[0]}`);
        }
      });
    });
  }
});
