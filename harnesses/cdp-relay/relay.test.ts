// Unit tests for harnesses/cdp-relay/relay.mjs against a fake sandbox. The real-sandbox test is smoke/smoke.sh.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { HANG_MS, within } from '../../tests/lib/hang.ts';
import { check } from './generate.ts';

type Relay = (o: {
  upstream: string;
  key: string;
  port?: number;
  timeoutMs?: number;
  log?: (...a: unknown[]) => void;
}) => Promise<http.Server>;
const here = path.dirname(fileURLToPath(import.meta.url));
const { createRelay } = (await import(pathToFileURL(path.join(here, 'relay.mjs')).href)) as { createRelay: Relay };

const KEY = 'test-key-not-a-secret';
const port = (s: http.Server) => (s.address() as AddressInfo).port;

/** A relay to this upstream, with this time limit, answers that the browser is not reachable. */
async function refuses(upstream: string, timeoutMs: number): Promise<void> {
  const relay = await createRelay({ upstream, key: KEY, port: 0, timeoutMs, log: () => {} });
  try {
    const res = await within(fetch(`http://127.0.0.1:${port(relay)}/json/version`), 'the answer of the relay');
    assert.equal(res.status, 502);
    assert.match(await res.text(), /the browser is not reachable/);
  } finally {
    relay.close();
  }
}

describe('cdp-relay', () => {
  const seen: { path: string; key: unknown }[] = [];
  const lines: string[] = [];
  let sandbox: http.Server;
  let relay: http.Server;
  let base: string;

  before(async () => {
    // Answers like the AIO Sandbox's nginx: a 401 without the key, and a discovery document whose WebSocket URL
    // names the host the request came in on, under /cdp.
    sandbox = http.createServer((req, res) => {
      seen.push({ path: req.url ?? '', key: req.headers['x-aio-api-key'] });
      if (req.headers['x-aio-api-key'] !== KEY) return void res.writeHead(401).end();
      const ws = `ws://${req.headers.host}/cdp/devtools/browser/abc`;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ Browser: 'Chrome/146', webSocketDebuggerUrl: ws, devtoolsFrontendUrl: `/devtools/inspector.html?ws=${req.headers.host}/cdp/devtools/page/1` }));
    });
    await new Promise<void>((ok) => sandbox.listen(0, '127.0.0.1', ok));
    relay = await createRelay({
      upstream: `http://127.0.0.1:${port(sandbox)}/cdp`,
      key: KEY,
      port: 0,
      timeoutMs: HANG_MS,
      log: (...a) => lines.push(a.join(' ')),
    });
    base = `http://127.0.0.1:${port(relay)}`;
  });
  after(() => {
    relay.close();
    sandbox.close();
  });

  it('listens on loopback only', () => {
    assert.equal((relay.address() as AddressInfo).address, '127.0.0.1');
  });

  it('adds the key as a header and maps /json to the sandbox /cdp/json', async () => {
    const res = await fetch(`${base}/json/version`);
    assert.equal(res.status, 200);
    assert.deepEqual(seen.at(-1), { path: '/cdp/json/version', key: KEY });
  });

  it('rewrites the advertised WebSocket URLs to itself', async () => {
    const body = (await (await fetch(`${base}/json/version`)).json()) as Record<string, string>;
    assert.equal(body.webSocketDebuggerUrl, `ws://127.0.0.1:${port(relay)}/devtools/browser/abc`);
    assert.equal(body.devtoolsFrontendUrl, `/devtools/inspector.html?ws=127.0.0.1:${port(relay)}/devtools/page/1`);
  });

  it('refuses paths that are not CDP, without asking the sandbox', async () => {
    const before = seen.length;
    assert.equal((await fetch(`${base}/v1/shell/exec`)).status, 404);
    assert.equal(seen.length, before);
  });

  it('never logs the key or a query string', async () => {
    await fetch(`${base}/json/list?secret=q`);
    assert.ok(lines.length > 0);
    for (const line of lines) {
      assert.ok(!line.includes(KEY), line);
      assert.ok(!line.includes('secret=q'), line);
    }
  });

  it('fails closed when the sandbox cannot be reached, without waiting for its time limit', async () => {
    await refuses('http://127.0.0.1:1/cdp', HANG_MS * 2);
  });

  it('fails closed at its time limit when the sandbox takes the request and does not answer', async () => {
    const silent = http.createServer(() => {});
    await new Promise<void>((ok) => silent.listen(0, '127.0.0.1', ok));
    try {
      await refuses(`http://127.0.0.1:${port(silent)}/cdp`, 50);
    } finally {
      silent.close();
    }
  });

  it('is inlined, current, into every component that runs it', () => {
    assert.deepEqual(check(), []);
  });
});
