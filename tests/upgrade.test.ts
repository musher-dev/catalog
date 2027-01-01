/** The upgrade test (`scripts/test-upgrade.ts`): what it can say of the documents without starting anything. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { type Plan, environmentOf, planOf, startOrder, valuesFor } from '../scripts/run-item.ts';
import { asRun, counted, fewer } from '../scripts/test-upgrade.ts';
import { discoverItems } from './lib/catalog.ts';
import { output } from './lib/hang.ts';
import { REPO_ROOT, STOREFRONT_DIRS } from './lib/paths.ts';

const hash = (password: string): string => `hash of ${password}`;

describe('upgrade test', () => {
  it('leaves no copy of a released item behind', () => {
    const script = "const { released } = await import('./scripts/run-item.ts'); console.log(released('HEAD', 'listings/components/redis'));";
    const copy = output(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', script], { cwd: REPO_ROOT }).trim();
    assert.match(copy, /released-item-/);
    assert.ok(!fs.existsSync(copy), `${copy} is still there`);
  });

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

  it('tries an item again when something it runs on changes, and not for its text', () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'as-run-'));
    const written = (blueprint: string, component: string): string => {
      fs.mkdirSync(path.join(folder, 'components'), { recursive: true });
      fs.writeFileSync(path.join(folder, 'blueprint.yaml'), blueprint);
      fs.writeFileSync(path.join(folder, 'components/web.yaml'), component);
      return asRun(folder);
    };
    const blueprint = 'metadata: {revision: 1}\nspec: {parameters: {key: {generator: {byteLength: 32, encoding: HEX}}}, nodes: {web: {componentRef: ./components/web.yaml}}}\n';
    const component = 'metadata: {revision: 1}\nspec: {type: SERVICE, workload: {source: {image: "web:1"}}, contract: {inputs: {key: {description: A key}}}}\n';
    const first = written(blueprint, component);
    assert.equal(written(`# Why.\n${blueprint.replace('revision: 1', 'revision: 2')}`, component.replace('A key', 'The key')), first);
    assert.notEqual(written(blueprint.replace('HEX', 'BASE64URL'), component), first);
    assert.notEqual(written(blueprint, component.replace('web:1', 'web:2')), first);
    fs.rmSync(folder, { recursive: true });
  });

  it('names the tables that lost rows', () => {
    const before = new Map(counted('public.users=2\npublic.jobs=5\npublic.empty=0\nnot a count', 'db'));
    const after = new Map(counted('public.users=3\npublic.jobs=1', 'db'));
    assert.deepEqual(fewer(before, after), ['db public.jobs: 5 -> 1']);
    assert.deepEqual(fewer(before, new Map()), ['db public.users: 2 -> gone', 'db public.jobs: 5 -> gone']);
  });
});
