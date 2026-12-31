import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { describe, it } from 'node:test';

import { buildDist, SOURCE } from '../generate.ts';
import { configFromEnv, main, relayBase } from '../src/bridge.ts';

const KEY = 'agent-chat-key-that-must-never-be-logged';
const base = { MUSHER_CHAT_RELAY_URL: 'https://relay.example.test/hosted-agent-bridge/v1', MUSHER_CHAT_KEY: KEY };

describe('harnesses/chat-bridge configuration', () => {
  it('accepts only an https base that names the bridge surface', () => {
    assert.equal(relayBase('https://relay.example.test/hosted-agent-bridge/v1'),
      'https://relay.example.test/hosted-agent-bridge/v1');
    assert.equal(relayBase(' https://relay.example.test:8443/hosted-agent-bridge/v1/ '),
      'https://relay.example.test:8443/hosted-agent-bridge/v1');
    for (const bad of ['http://relay.example.test/hosted-agent-bridge/v1', 'https://u:p@relay.example.test/hosted-agent-bridge/v1',
      'https://relay.example.test', 'https://relay.example.test/', 'https://relay.example.test/hosted-agent-bridge/v1?a=1',
      'https://relay.example.test/hosted-agent-bridge/v1#x', 'https://relay.example.test/hosted-agent-bridge/v1?',
      'ws://relay.example.test/hosted-agent-bridge/v1', 'relay.example.test/hosted-agent-bridge/v1']) {
      assert.throws(() => relayBase(bad), Error, bad);
    }
  });

  it('is off, not an error, when either relay setting is absent or empty', () => {
    assert.equal(configFromEnv(['openclaw'], {}), null);
    assert.equal(configFromEnv(['openclaw'], { MUSHER_CHAT_RELAY_URL: base.MUSHER_CHAT_RELAY_URL }), null);
    assert.equal(configFromEnv(['hermes'], { MUSHER_CHAT_KEY: KEY }), null);
    assert.equal(configFromEnv(['hermes'], { MUSHER_CHAT_RELAY_URL: ' ', MUSHER_CHAT_KEY: KEY }), null);
  });

  it('needs the harness and its own settings once it is on', () => {
    assert.throws(() => configFromEnv(['other'], base), /openclaw or hermes/);
    assert.throws(() => configFromEnv(['openclaw'], { ...base, OPENCLAW_STATE_DIR: '/s' }), /OPENCLAW_GATEWAY_PASSWORD/);
    assert.throws(() => configFromEnv(['hermes'], base), /HERMES_HOME/);
    const oc = configFromEnv(['openclaw'], { ...base, OPENCLAW_STATE_DIR: '/s', OPENCLAW_GATEWAY_PASSWORD: 'pw' })!;
    assert.equal(oc.stateDir, '/s/musher-chat-bridge');
    const he = configFromEnv(['hermes'], { ...base, HERMES_HOME: '/opt/data' })!;
    assert.equal(he.hermesEnvFile, '/opt/data/.env');
  });

  it('does nothing at all without relay settings: no request, no file, no exit code', async () => {
    const realFetch = globalThis.fetch;
    let fetched = false;
    globalThis.fetch = (async () => { fetched = true; throw new Error('no'); }) as typeof fetch;
    try {
      await main(['openclaw'], { OPENCLAW_STATE_DIR: '/nonexistent/should-not-be-created' });
    } finally {
      globalThis.fetch = realFetch;
    }
    assert.equal(fetched, false);
    assert.equal(fs.existsSync('/nonexistent/should-not-be-created'), false);
    assert.equal(process.exitCode, undefined);
  });

  it('as shipped, exits 0 silently when off, and 78 without echoing the key when misconfigured', () => {
    const dist = buildDist(fs.readFileSync(SOURCE, 'utf8'));
    const code = `await import('data:text/javascript;base64,${Buffer.from(dist).toString('base64')}')`;
    const run = (env: Record<string, string>) => spawnSync(process.execPath, ['--input-type=module', '-e', code, '--', 'openclaw'],
      { env: { PATH: process.env.PATH ?? '', ...env }, encoding: 'utf8', timeout: 20_000 });
    const off = run({});
    assert.equal(off.status, 0);
    assert.equal(off.stdout + off.stderr, '');
    const bad = run({ MUSHER_CHAT_RELAY_URL: 'http://relay.example.test', MUSHER_CHAT_KEY: KEY });
    assert.equal(bad.status, 78);
    assert.match(bad.stderr, /must use https/);
    assert.ok(!(bad.stdout + bad.stderr).includes(KEY));
  });
});
