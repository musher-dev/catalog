/**
 * Doom asks for no login of its own (platform-console#791). A generated
 * parameter that carries `ui` is offered to the deployer to reveal
 * (blueprint spec, BP-PARAM-012), and the console's deployment page names it
 * as a sign-in detail. Nobody types Doom's VNC password, so it carries none.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { discoverItems, isRecord, loadItemDocuments } from './lib/catalog.ts';

describe('catalog/listings/doom/.musher', () => {
  it('offers the deployer no generated credential to sign in with', async () => {
    const item = discoverItems().find(({ label }) => label === 'catalog/listings/doom/.musher');
    assert.ok(item);
    const { blueprint } = await loadItemDocuments(item);
    const spec = isRecord(blueprint?.value) ? blueprint.value.spec : undefined;
    assert.ok(isRecord(spec) && isRecord(spec.parameters));
    const generated = Object.entries(spec.parameters).filter(([, p]) => isRecord(p) && 'generator' in p);
    assert.deepEqual(generated.map(([name]) => name), ['sessionPassword']);
    assert.deepEqual(generated.filter(([, p]) => isRecord(p) && 'ui' in p), []);
  });
});
