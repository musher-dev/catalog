/**
 * Hindsight sends no sampling temperature unless someone sets one
 * (platform-api#2450).
 *
 * It sends one on every model call by default, and every Claude 5 model refuses
 * it with a 400 that Hindsight retries. On staging that turned each retained turn
 * into four refused calls, a hundred a minute at the peak. The component omits the
 * field with Hindsight's own sentinel; this test fails if a bump or an edit drops it.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { it } from 'node:test';
import fs from 'node:fs';

import YAML from 'yaml';

import { COMPONENTS_DIR } from './lib/paths.ts';

it('Hindsight leaves the sampling temperature out by default', () => {
  const file = path.join(COMPONENTS_DIR, 'hindsight', '.musher', 'components', 'hindsight.yaml');
  const { spec } = YAML.parse(fs.readFileSync(file, 'utf8')) as {
    spec: { contract: { inputs: Record<string, { default?: string; target?: { envVar?: string } }> } };
  };
  const temperature = Object.values(spec.contract.inputs).find(({ target }) => target?.envVar === 'HINDSIGHT_API_LLM_TEMPERATURE');
  assert.equal(temperature?.default, 'none', 'the Claude 5 models refuse a sampling temperature (platform-api#2450)');
});
