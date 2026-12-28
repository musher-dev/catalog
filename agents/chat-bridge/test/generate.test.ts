import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, it } from 'node:test';

import { parse, parseDocument } from 'yaml';

import {
  BEGIN, buildDist, carriesBridge, check, HERMES_KEY, inlineIntoCommand, inlineIntoComponentText, LOADER_HEAD, LOADER_TAIL, pack,
  payloadOf, pyBlock, shBlock, SOURCE, unpack, withoutBridge,
} from '../generate.ts';
import { BRIDGE_DIR } from './helpers.ts';

// Copies, not the live items: an unrelated edit to an item must not fail these tests (fixtures/README.md).
// Only check() reads catalog/listings/** and hosted-agents/templates/**, because proving every live copy of the bridge current is its job.
const COMPONENT_FIXTURES = path.join(BRIDGE_DIR, 'test', 'fixtures', 'components');
const COMPONENTS = {
  openclaw: path.join(COMPONENT_FIXTURES, 'openclaw.yaml'),
  hermes: path.join(COMPONENT_FIXTURES, 'hermes-agent.yaml'),
} as const;
const dist = buildDist(fs.readFileSync(SOURCE, 'utf8'));
const commandOf = (text: string): string[] => parse(text).spec.workload.command;

/** A fake `node` that records its arguments and exits with the given status. */
function fakeNode(status: number): { dir: string; record: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-bridge-'));
  const record = path.join(dir, 'record');
  fs.writeFileSync(path.join(dir, 'node'), `#!/bin/sh\nprintf '%s\\n' "$@" >> "${record}"\nexit ${status}\n`, { mode: 0o755 });
  return { dir, record };
}

describe('agents/chat-bridge generator', () => {
  it('dist/bridge.mjs, and every component carrying the bridge, are current (npm run bridge:build)', () => {
    assert.deepEqual(check(), []);
  });

  for (const [harness, file] of Object.entries(COMPONENTS) as [keyof typeof COMPONENTS, string][]) {
    it(`inlines into the ${harness} component above its final exec, idempotently and reversibly`, () => {
      const text = fs.readFileSync(file, 'utf8');
      const once = inlineIntoComponentText(text, dist);
      assert.equal(inlineIntoComponentText(once, dist), once, 'running it twice changes nothing');
      const before = commandOf(text);
      const after = commandOf(once);
      assert.ok(carriesBridge(after) && !carriesBridge(before));
      assert.deepEqual(withoutBridge(after), before, 'taking the block out gives the original command back');
      assert.deepEqual(after, inlineIntoCommand(before, harness, dist));
      assert.equal(once.split('\n').length - text.split('\n').length, harness === 'openclaw' ? 1 : 9);
      assert.ok(Buffer.byteLength(after[2]!) < 128 * 1024, 'one argument stays under Linux MAX_ARG_STRLEN');
      const script = after[2]!;
      const block = script.indexOf(harness === 'openclaw' ? BEGIN : '# >>> musher-chat-bridge');
      assert.ok(block > 0 && block < script.lastIndexOf(harness === 'openclaw' ? 'exec node' : 'os.execvp('));
    });
  }

  it('check() names a component that carries an older bridge, and passes one that carries the current one', () => {
    const items = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-bridge-items-'));
    const older = buildDist(fs.readFileSync(SOURCE, 'utf8') + '\n// an older bridge\n');
    for (const [slug, harness, d] of [['old', 'openclaw', older], ['current', 'hermes', dist]] as const) {
      fs.mkdirSync(path.join(items, slug, '.musher', 'components'), { recursive: true });
      fs.writeFileSync(path.join(items, slug, '.musher', 'components', `${harness}.yaml`),
        inlineIntoComponentText(fs.readFileSync(COMPONENTS[harness], 'utf8'), d));
    }
    const stale = check(items);
    assert.equal(stale.length, 1);
    assert.match(stale[0]!.file, /old[/\\]\.musher[/\\]components[/\\]openclaw\.yaml$/);
    assert.match(stale[0]!.problem, /carries an older bridge/);
  });

  it('the sh launcher starts nothing without both relay settings, and the bridge with them', () => {
    const { dir, record } = fakeNode(0);
    const run = (env: Record<string, string>) => spawnSync('sh', ['-c', `set -e; ${shBlock('openclaw', dist)} wait`],
      { env: { PATH: `${dir}:${process.env.PATH}`, ...env }, encoding: 'utf8', timeout: 20_000 });
    assert.equal(run({ MUSHER_CHAT_KEY: 'k' }).status, 0);
    assert.equal(run({ MUSHER_CHAT_RELAY_URL: 'https://r' }).status, 0);
    assert.equal(fs.existsSync(record), false, 'no node was started');
    assert.equal(run({ MUSHER_CHAT_RELAY_URL: 'https://r', MUSHER_CHAT_KEY: 'k' }).status, 0);
    const args = fs.readFileSync(record, 'utf8').split('\n');
    assert.deepEqual([args[0], args[3], args[4]], ['--input-type=module', '--', 'openclaw']);
    assert.ok(args[2]!.startsWith(LOADER_HEAD), 'the exit status 0 ended the loop');
  });

  it('the sh launcher hands the key to the bridge only: the harness exec\'d after it, and its shells, lack it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-bridge-env-'));
    const record = path.join(dir, 'record');
    fs.writeFileSync(path.join(dir, 'node'),
      `#!/bin/sh\nprintf 'bridge:%s:%s\\n' "\${MUSHER_CHAT_KEY:-unset}" "\${MUSHER_CHAT_RELAY_URL:-unset}" >> "${record}"\n`,
      { mode: 0o755 });
    const harness = 'sh -c \'printf "harness:%s:%s\\n" "${MUSHER_CHAT_KEY:-unset}" "${MUSHER_CHAT_RELAY_URL:-unset}"\'';
    const r = spawnSync('sh', ['-c', `export MUSHER_CHAT_KEY MUSHER_CHAT_RELAY_URL; ${shBlock('openclaw', dist)} wait; exec ${harness}`],
      { env: { PATH: `${dir}:${process.env.PATH}`, MUSHER_CHAT_RELAY_URL: 'https://r', MUSHER_CHAT_KEY: 'k' }, encoding: 'utf8',
        timeout: 20_000 });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, 'harness:unset:unset\n');
    assert.equal(fs.readFileSync(record, 'utf8'), 'bridge:k:https://r\n');
  });

  it('the python launcher hands the key to the bridge only: the harness exec\'d after it lacks it', (t) => {
    if (spawnSync('python3', ['--version']).status !== 0) return t.skip('no python3');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-bridge-env-'));
    const record = path.join(dir, 'record');
    fs.writeFileSync(path.join(dir, 'node'),
      `#!/bin/sh\nprintf 'bridge:%s\\n' "\${MUSHER_CHAT_KEY:-unset}" >> "${record}"\n`, { mode: 0o755 });
    const wait = `import time\nfor _ in range(100):\n    if os.path.exists(${JSON.stringify(record)}): break\n    time.sleep(0.05)\n`;
    const harness = 'os.execvp("sh", ["sh", "-c", "printf \'harness:%s\\\\n\' \\"${MUSHER_CHAT_KEY:-unset}\\""])\n';
    const r = spawnSync('python3', ['-c', `import os\nimport subprocess\n${pyBlock('hermes', dist)}${wait}${harness}`],
      { env: { PATH: `${dir}:${process.env.PATH}`, MUSHER_CHAT_RELAY_URL: 'https://r', [HERMES_KEY]: 'k' }, encoding: 'utf8',
        timeout: 20_000 });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, 'harness:unset\n');
    assert.equal(fs.readFileSync(record, 'utf8'), 'bridge:k\n');
  });

  it('the sh launcher does not restart a misconfigured bridge (exit 78)', () => {
    const { dir, record } = fakeNode(78);
    const r = spawnSync('sh', ['-c', `${shBlock('openclaw', dist)} wait`],
      { env: { PATH: `${dir}:${process.env.PATH}`, MUSHER_CHAT_RELAY_URL: 'x', MUSHER_CHAT_KEY: 'k' }, timeout: 20_000 });
    assert.equal(r.status, 0);
    assert.equal(fs.readFileSync(record, 'utf8').split('--input-type=module').length - 1, 1);
  });

  it('the python launcher starts nothing without both relay settings, and the bridge with them', (t) => {
    if (spawnSync('python3', ['--version']).status !== 0) return t.skip('no python3');
    const { dir, record } = fakeNode(0);
    const wait = `import time\nfor _ in range(100):\n    if os.path.exists(${JSON.stringify(record)}): break\n    time.sleep(0.05)\n`;
    const run = (env: Record<string, string>) => spawnSync('python3',
      ['-c', `import os\nimport subprocess\n${pyBlock('hermes', dist)}${wait}`],
      { env: { PATH: `${dir}:${process.env.PATH}`, ...env }, encoding: 'utf8', timeout: 20_000 });
    assert.equal(run({ MUSHER_CHAT_RELAY_URL: 'https://r' }).status, 0);
    assert.equal(fs.existsSync(record), false);
    assert.equal(run({ MUSHER_CHAT_RELAY_URL: 'https://r', [HERMES_KEY]: 'k' }).status, 0);
    assert.match(fs.readFileSync(record, 'utf8'), /^--input-type=module\n[\s\S]*\n--\nhermes\n$/);
  });

  it('check() refuses a Hermes component whose key has a name its tools inherit', () => {
    const items = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-bridge-name-'));
    fs.mkdirSync(path.join(items, 'x', '.musher', 'components'), { recursive: true });
    const file = path.join(items, 'x', '.musher', 'components', 'hermes-agent.yaml');
    const doc = parseDocument(inlineIntoComponentText(fs.readFileSync(COMPONENTS.hermes, 'utf8'), dist));
    for (const [envVar, problems] of [[HERMES_KEY, 0], ['MUSHER_CHAT_KEY', 1]] as const) {
      doc.setIn(['spec', 'contract', 'inputs', 'chatKey'], { schema: { type: 'string' }, sensitive: true, target: { envVar } });
      fs.writeFileSync(file, doc.toString({ lineWidth: 0 }));
      assert.equal(check(items).length, problems, envVar);
    }
    assert.match(HERMES_KEY, /^HERMES_CUSTOM_.+_API_KEY$/);
  });

  it('carries the bridge gzipped, and the loader really inflates and imports it with Node alone', () => {
    const module = "console.log('loaded ' + process.argv.at(-1));\n";
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', LOADER_HEAD + pack(module) + LOADER_TAIL, '--', 'hermes'],
      { encoding: 'utf8', timeout: 20_000 });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, 'loaded hermes\n');
    assert.equal(unpack(pack(dist)), dist);
    const command = inlineIntoCommand(commandOf(fs.readFileSync(COMPONENTS.openclaw, 'utf8')), 'openclaw', dist);
    assert.equal(unpack(payloadOf(command)!), dist);
  });

  it('check() accepts a payload another zlib compressed differently, and refuses one that inflates to other code', () => {
    const items = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-bridge-zlib-'));
    fs.mkdirSync(path.join(items, 'x', '.musher', 'components'), { recursive: true });
    const file = path.join(items, 'x', '.musher', 'components', 'openclaw.yaml');
    const base = fs.readFileSync(COMPONENTS.openclaw, 'utf8');
    const current = inlineIntoComponentText(base, dist);
    const other = zlibOther(dist);
    assert.notEqual(other, pack(dist));
    fs.writeFileSync(file, current.replace(pack(dist), other));
    assert.deepEqual(check(items), []);
    fs.writeFileSync(file, current.replace(pack(dist), pack(dist + '// tampered\n')));
    assert.equal(check(items).length, 1);
  });

  it('keeps every recorded fixture free of credentials', () => {
    const dir = path.join(BRIDGE_DIR, 'test', 'fixtures');
    const files = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.jsonl'));
    assert.ok(files.length >= 9);
    for (const f of files) {
      const text = fs.readFileSync(path.join(dir, f), 'utf8');
      assert.doesNotMatch(text, /Bearer |"password"\s*:|API_SERVER_KEY=|"auth"\s*:\s*\{|"signature"\s*:/, f);
    }
  });
});

/** The same source compressed at another level: what a different zlib might produce. */
function zlibOther(source: string): string {
  return gzipSync(Buffer.from(source, 'utf8'), { level: 1 }).toString('base64');
}
