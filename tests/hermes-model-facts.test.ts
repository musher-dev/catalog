/**
 * A Hermes Agent on a Musher inference gateway is told the two model facts the
 * gateway does not publish (platform-api#2680).
 *
 * Without a context window, Hermes probes the gateway as if it were Ollama on
 * every message (POST <base>/api/show, a 404). Without `supports_reasoning:
 * false`, its custom provider sends `reasoning_effort: medium`, which the
 * gateway refuses with a 400 until it accepts the field, so a new session's
 * first calls are each sent twice. The boot command writes both; this test
 * fails if a bump or an edit drops either.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { REPO_ROOT } from './lib/paths.ts';

/** Hermes components whose boot command points Hermes at a Musher inference gateway. */
const GATEWAY_HERMES: readonly string[] = [
  'items/hermes-agent/components/hermes-agent.yaml',
  'items/hermes-agent-computer/components/hermes-agent.yaml',
  'musher-agents/musher-agent-hermes/components/hermes-agent.yaml',
];

const FACTS: readonly [RegExp, string][] = [
  [
    /providers\["musher"\]\["models"\] = \{\s*name: \{"context_length": window\}/,
    'write each served model\'s window as providers.musher.models.<model>.context_length',
  ],
  [/entry\["supports_reasoning"\] = False/, 'mark each served model supports_reasoning: false'],
  [/overrides\["custom"\] = custom/, 'write the marks under model_overrides.custom'],
];

describe('a gateway-backed Hermes is told the model facts the gateway does not publish', () => {
  for (const file of GATEWAY_HERMES) {
    it(file, () => {
      const text = fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');
      for (const [pattern, what] of FACTS) {
        assert.match(text, pattern, `${file}'s boot command must ${what} (platform-api#2680)`);
      }
    });
  }
});
