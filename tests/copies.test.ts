/**
 * Declared copies (catalog#111). A repo-local `componentRef` cannot leave its
 * item directory, so an item that runs another item's component carries its
 * own copy of the file. Each pair below is a copy that must stay byte for byte
 * equal to its source: same text, so same revision, and the same revision
 * ledger entry in both places.
 *
 * Change the source and the copy in the same pull request. This is the one
 * standing exception to "one item per pull request" besides adopting a new
 * specification release (README, Validation).
 *
 * A pair is listed here only when the copy is meant to be identical. A copy
 * that deliberately differs from its origin, such as `hermes-agent`'s
 * `pgvector.yaml`, adapted from the `postgres` item's component, is not a pair
 * with that origin (though `hermes-agent-computer`'s identical copy of it is).
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { REPO_ROOT } from './lib/paths.ts';

export type CopyPair = { copy: string; of: string };

/** `copy` must equal `of`, byte for byte. Paths are relative to the repository root. */
export const COPIES: readonly CopyPair[] = [
  { copy: 'items/openclaw-computer/components/openclaw.yaml', of: 'items/openclaw/components/openclaw.yaml' },
  {
    copy: 'items/hermes-agent-computer/components/hermes-agent.yaml',
    of: 'items/hermes-agent/components/hermes-agent.yaml',
  },
  { copy: 'items/hermes-agent-computer/components/hindsight.yaml', of: 'items/hermes-agent/components/hindsight.yaml' },
  { copy: 'items/openclaw-computer/components/llm.yaml', of: 'items/openclaw/components/llm.yaml' },
  { copy: 'items/hermes-agent-computer/components/llm.yaml', of: 'items/hermes-agent/components/llm.yaml' },
  {
    copy: 'items/hermes-agent-computer/components/hindsight-control-plane.yaml',
    of: 'items/hermes-agent/components/hindsight-control-plane.yaml',
  },
  { copy: 'items/hermes-agent-computer/components/pgvector.yaml', of: 'items/hermes-agent/components/pgvector.yaml' },
  { copy: 'items/n8n-queue/components/redis.yaml', of: 'items/redis/components/redis.yaml' },
  { copy: 'items/dify/components/pgvector.yaml', of: 'items/pgvector/components/pgvector.yaml' },
  { copy: 'items/dify/components/redis.yaml', of: 'items/redis/components/redis.yaml' },
  { copy: 'items/dify/components/seaweedfs.yaml', of: 'items/seaweedfs/components/seaweedfs.yaml' },
  { copy: 'items/lobehub/components/pgvector.yaml', of: 'items/pgvector/components/pgvector.yaml' },
  { copy: 'items/lobehub/components/redis.yaml', of: 'items/redis/components/redis.yaml' },
  { copy: 'items/plane/components/postgres.yaml', of: 'items/postgres/components/postgres.yaml' },
  { copy: 'items/plane/components/valkey.yaml', of: 'items/valkey/components/valkey.yaml' },
  { copy: 'items/plane/components/seaweedfs.yaml', of: 'items/seaweedfs/components/seaweedfs.yaml' },
];

/** One problem per pair that does not hold, each saying what to do about it. */
export function drift(pairs: readonly CopyPair[], read: (file: string) => Buffer | undefined): string[] {
  const problems: string[] = [];
  for (const { copy, of } of pairs) {
    const source = read(of);
    const copied = read(copy);
    if (source === undefined || copied === undefined) {
      const missing = [source === undefined ? of : undefined, copied === undefined ? copy : undefined].filter(Boolean);
      problems.push(
        `${missing.join(' and ')} not found. Restore it, or remove the pair { copy: ${copy}, of: ${of} } from COPIES in tests/copies.test.ts.`,
      );
      continue;
    }
    if (!source.equals(copied)) {
      problems.push(
        `${copy} differs from its source ${of}. Make the same change in both:\n` +
          `    cp ${of} ${copy}\n` +
          `  (or \`cp ${copy} ${of}\` if the change was made in the copy), then npm run revisions:lock.`,
      );
    }
  }
  return problems;
}

const readFromRepo = (file: string): Buffer | undefined => {
  try {
    return fs.readFileSync(path.join(REPO_ROOT, file));
  } catch {
    return undefined;
  }
};

describe('declared copies', () => {
  it('every copy equals its source, byte for byte', () => {
    const problems = drift(COPIES, readFromRepo);
    assert.deepEqual(problems, [], `\n  ${problems.join('\n  ')}`);
  });

  it('every pair names two different files, and no copy is declared twice', () => {
    const copies = COPIES.map((pair) => pair.copy);
    assert.deepEqual(
      COPIES.filter((pair) => pair.copy === pair.of),
      [],
    );
    assert.equal(new Set(copies).size, copies.length, 'a copy is declared twice');
  });
});

describe('declared copy rules', () => {
  const files: Record<string, string> = { 'a.yaml': 'text\n', 'b.yaml': 'text\n', 'c.yaml': 'text \n' };
  const read = (file: string): Buffer | undefined => {
    const text = files[file];
    return text === undefined ? undefined : Buffer.from(text);
  };

  it('accepts an identical copy', () => {
    assert.deepEqual(drift([{ copy: 'b.yaml', of: 'a.yaml' }], read), []);
  });
  it('refuses a copy that differs by one byte, and says which file to copy where', () => {
    const problems = drift([{ copy: 'c.yaml', of: 'a.yaml' }], read);
    assert.equal(problems.length, 1);
    const problem = problems[0] ?? '';
    assert.match(problem, /c\.yaml differs from its source a\.yaml/);
    assert.match(problem, /cp a\.yaml c\.yaml/);
  });
  it('refuses a pair whose copy or source is missing', () => {
    assert.equal(drift([{ copy: 'gone.yaml', of: 'a.yaml' }], read).length, 1);
    assert.equal(drift([{ copy: 'b.yaml', of: 'gone.yaml' }], read).length, 1);
  });
});
