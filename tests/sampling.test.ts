/**
 * A memory node that runs on a Musher inference gateway sends no sampling
 * temperature (platform-api#2450).
 *
 * Hindsight sends a temperature on every model call by default, and every
 * Claude 5 model refuses a non-default one with a 400 that Hindsight retries.
 * On staging that turned each retained turn into four refused calls, a hundred
 * a minute at the peak. The component omits the field with Hindsight's own
 * sentinel; this test fails if a bump or an edit drops it.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { REPO_ROOT } from './lib/paths.ts';

/** Hindsight components whose `llm` connection is a Musher inference gateway's. */
const GATEWAY_HINDSIGHT: readonly string[] = [
  'items/hermes-agent/components/hindsight.yaml',
  'items/hermes-agent-computer/components/hindsight.yaml',
  'musher-agents/musher-agent-hermes-memory/components/hindsight.yaml',
];

const OMIT = /export HINDSIGHT_API_LLM_TEMPERATURE=none;/;

describe('a gateway-backed Hindsight omits the sampling temperature', () => {
  for (const file of GATEWAY_HINDSIGHT) {
    it(file, () => {
      const text = fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');
      assert.match(
        text,
        OMIT,
        `${file} must export HINDSIGHT_API_LLM_TEMPERATURE=none before it starts Hindsight: ` +
          'the Claude 5 models refuse a sampling temperature (platform-api#2450)',
      );
    });
  }
});
