/** The upgrade test (`scripts/test-upgrade.ts`): what it can say of the documents without starting anything. */
import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';

import { type Plan, environmentOf, planOf, startOrder, valuesFor } from '../scripts/run-item.ts';
import { counted, fewer } from '../scripts/test-upgrade.ts';
import { discoverItems } from './lib/catalog.ts';
import { STOREFRONT_DIRS } from './lib/paths.ts';

const hash = (password: string): string => `hash of ${password}`;

describe('upgrade test', () => {
  for (const item of discoverItems(STOREFRONT_DIRS)) {
    it(`can start ${item.label}`, () => {
      const plan = planOf(item.root);
      const values = valuesFor(plan.parameters, {}, hash);
      for (const name of startOrder(plan.nodes)) {
        const environment = environmentOf(plan, name, values);
        for (const [variable, value] of Object.entries(environment)) assert.doesNotMatch(value, /undefined|\$\{\{/, `${name}: ${variable}`);
        const inputs = Object.entries(plan.nodes[name]?.component.contract?.inputs ?? {});
        const missing = inputs.filter(([, input]) => input.required && input.target?.envVar !== undefined && !(input.target.envVar in environment));
        assert.deepEqual(missing.map(([input]) => input), [], `${path.basename(item.slug)}/${name} has a required input with no value`);
      }
    });
  }

  it('starts each part after those it waits for', () => {
    assert.deepEqual(startOrder({ web: { startAfter: [{ node: 'db' }] }, db: {} }), ['db', 'web']);
    assert.throws(() => startOrder({ a: { startAfter: [{ node: 'b' }] }, b: { startAfter: [{ node: 'a' }] } }), /circle/);
  });

  it('gives a new version the values the old one had', () => {
    const generator = { byteLength: 16, encoding: 'HEX' };
    const parameters: Plan['parameters'] = { password: { generator }, hashed: { hash: { parameter: 'password' } }, zone: { default: 'UTC' } };
    const first = valuesFor(parameters, {}, hash);
    assert.match(String(first.password), /^[0-9a-f]{32}$/);
    assert.equal(first.hashed, `hash of ${first.password}`);
    const second = valuesFor({ ...parameters, added: { generator } }, first, hash);
    assert.deepEqual({ ...second, added: undefined }, { ...first, added: undefined });
    assert.ok(second.added);
  });

  it('names the tables that lost rows', () => {
    const before = new Map(counted('public.users=2\npublic.jobs=5\npublic.empty=0\nnot a count', 'db'));
    const after = new Map(counted('public.users=3\npublic.jobs=1', 'db'));
    assert.deepEqual(fewer(before, after), ['db public.jobs: 5 -> 1']);
    assert.deepEqual(fewer(before, new Map()), ['db public.users: 2 -> gone', 'db public.jobs: 5 -> gone']);
  });
});
