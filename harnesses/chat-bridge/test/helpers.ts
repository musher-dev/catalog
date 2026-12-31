import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ajvModule from 'ajv/dist/2020.js';

import type { Draft } from '../src/bridge.ts';

// Ajv 8 ships CommonJS with no `exports` map (see tests/lib/spec-schemas.ts for the same re-pointing).
const Ajv2020 = ajvModule as unknown as typeof ajvModule.default;

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const BRIDGE_DIR = path.resolve(HERE, '..');
const FIXTURES = path.join(HERE, 'fixtures');

/** One recorded turn: JSON lines from the T-0072/T-0074 spikes (see fixtures/README.md). */
export function fixture(harness: 'openclaw' | 'hermes', name: string): Record<string, any>[] {
  return fs.readFileSync(path.join(FIXTURES, harness, `${name}.jsonl`), 'utf8')
    .split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

const schema = JSON.parse(fs.readFileSync(path.join(BRIDGE_DIR, 'contract', 'chat-bridge.schema.json'), 'utf8'));
const ajv = new Ajv2020({ allErrors: true, strict: false, validateFormats: false });
ajv.addSchema(schema);
const validators = {
  event: ajv.getSchema(`${schema.$id}#/$defs/Event`)!,
  command: ajv.getSchema(`${schema.$id}#/$defs/Command`)!,
  batch: ajv.getSchema(`${schema.$id}#/$defs/EventBatch`)!,
};

export function assertValid(kind: keyof typeof validators, value: unknown): void {
  const v = validators[kind];
  assert.ok(v(value), `${kind} does not match the contract: ${ajv.errorsText(v.errors)}\n${JSON.stringify(value)}`);
}

/** Adds the envelope the relay sees, and checks each event against the contract. */
export function asSent(drafts: Draft[]): Draft[] {
  return drafts.map((d, i) => {
    const e = { ...d, seq: i + 1, at: '2026-12-06T00:00:00.000Z' };
    assertValid('event', e);
    return e;
  });
}
