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
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';

import { REPO_ROOT } from './lib/paths.ts';

/** The boot command's `context_window` function, dedented, as Python source. */
function contextWindowSource(text: string): string {
  const start = text.indexOf('        def context_window(name):');
  const end = text.indexOf('\n\n', start);
  assert.ok(start >= 0 && end > start, 'the boot command defines context_window(name)');
  return text.slice(start, end).replace(/^ {8}/gm, '');
}

/**
 * The window the boot command writes for each model name. The gateway serves
 * `anthropic/claude-…` names, and Hermes reads the window under the exact name
 * it calls, so the prefixed form must get the same window as the bare one.
 */
const WINDOWS: readonly [string, number | null][] = [
  ['claude-haiku-4-5', 200000],
  ['anthropic/claude-haiku-4-5', 200000],
  ['claude-haiku-5-5', 1000000],
  ['anthropic/claude-haiku-5-5', 1000000],
  ['anthropic/claude-sonnet-5-5', 1000000],
  ['anthropic/claude-opus-4-5', 200000],
  ['openai/gpt-5.2', null],
  ['llama3', null],
];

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

describe('the context window is matched on the model name after its provider prefix', () => {
  for (const file of GATEWAY_HERMES) {
    it(file, () => {
      const source = contextWindowSource(fs.readFileSync(path.join(REPO_ROOT, file), 'utf8'));
      const program = `import json, re, sys\n${source}\nprint(json.dumps([context_window(n) for n in json.load(sys.stdin)]))\n`;
      const run = spawnSync('python3', ['-I', '-c', program], {
        input: JSON.stringify(WINDOWS.map(([name]) => name)),
        encoding: 'utf8',
      });
      assert.equal(run.status, 0, run.stderr);
      const got: unknown = JSON.parse(run.stdout);
      assert.deepEqual(
        got,
        WINDOWS.map(([, window]) => window),
        `${file}: context_window for ${WINDOWS.map(([name]) => name).join(', ')}`,
      );
    });
  }
});
