/**
 * No test sets a hang limit of its own (lib/hang.ts).
 *
 * Tests have failed because the machine was busy and a limit written beside them ran out. The one limit is generous
 * and in one place, so a test that waits for a process or an event uses `run` or `within`. This reads the source of
 * the tests for the ways to write another. A short time that a test gives to the code it tests is not one of them.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { REPO_ROOT } from './lib/paths.ts';

const PROCESS = 'start the process with run() or output() from tests/lib/hang.ts, which end it when it hangs';
const EVENT = 'wait with within() from tests/lib/hang.ts, which fails when the event does not come';

const LIMITS: readonly { found: RegExp; fix: string; caught: string; allowed: string }[] = [
  {
    found: /from ['"]node:child_process['"]/,
    fix: PROCESS,
    caught: "import { spawnSync } from 'node:child_process';",
    allowed: "const line = 'imports child_process';",
  },
  {
    found: /\bPromise\.race\(/,
    fix: EVENT,
    caught: 'await Promise.race([over, limit]);',
    allowed: 'await Promise.all([over, next]);',
  },
  {
    found: /\bAbortSignal\.timeout\(/,
    fix: EVENT,
    caught: 'await fetch(url, { signal: AbortSignal.timeout(5_000) });',
    allowed: 'const relay = await createRelay({ upstream, timeoutMs: 50 });',
  },
  {
    found: /(?<![.\w])(?:describe|it|test)\(.*\{[^}]*\btimeout:/,
    fix: `leave the test's own timeout out: ${PROCESS}, and ${EVENT}`,
    caught: "it('answers', { timeout: 5_000 }, async () => {",
    allowed: 'const mealie = { url, enabled: true, timeout: 120 };',
  },
  {
    found: /\b(?:Date|performance)\.now\(\).* [<>]=? /,
    fix: `do not measure time, which depends on the machine: ${EVENT}`,
    caught: 'assert.ok(Date.now() - start < 2000);',
    allowed: 'const names = [Date.now()].map((n) => `run-${n}`);',
  },
];

/** The suite's sources: what `npm test` runs and what those import. A smoke test waits for real containers. */
const SOURCES = fs.globSync(['tests/**/*.ts', 'harnesses/**/*.test.ts', 'harnesses/*/test/**/*.ts'], { cwd: REPO_ROOT })
  .map((file) => file.split(path.sep).join('/'))
  .filter((file) => file !== 'tests/lib/hang.ts' && file !== 'tests/hang.test.ts');

const limitsIn = (text: string) =>
  text.split('\n').flatMap((line, at) => LIMITS.filter(({ found }) => found.test(line)).map(({ fix }) => ({ line: at + 1, fix })));

describe('a test waits by the shared hang limit', () => {
  it('in every test file', () => {
    assert.ok(SOURCES.includes('harnesses/chat-bridge/test/generate.test.ts'), 'the tests are found');
    const own = SOURCES.flatMap((file) =>
      limitsIn(fs.readFileSync(path.join(REPO_ROOT, file), 'utf8')).map(({ line, fix }) => `${file}:${line}: ${fix}`));
    assert.deepEqual(own, [], `a test sets a hang limit of its own:\n${own.join('\n')}`);
  });

  for (const { caught, allowed } of LIMITS) {
    it(`which a line like this would break: ${caught}`, () => {
      assert.equal(limitsIn(caught).length, 1);
      assert.equal(limitsIn(allowed).length, 0, `no hang limit: ${allowed}`);
    });
  }
});
