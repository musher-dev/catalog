// cdp-relay: a loopback-only relay from OpenClaw's browser tool to the AIO Sandbox's Chromium.
//
// Why it exists: the sandbox's nginx asks every request for its key (Authorization: Bearer,
// X-AIO-API-Key or ?api_key=), and OpenClaw 2026.11.2 takes a remote CDP endpoint only as a URL
// (`browser.profiles.<name>.cdpUrl`), with auth only as a query token or user:pass in that URL. A
// key in a URL ends up in config files, logs and error messages, so instead this relay listens on
// 127.0.0.1, adds the key as a header from the environment, and OpenClaw's cdpUrl carries no secret.
// It goes away when OpenClaw lets a CDP profile send headers.
//
// What it does:
// - http://127.0.0.1:<port>/json/...      ->  <upstream>/json/...       (upstream ends in /cdp)
// - ws://127.0.0.1:<port>/devtools/...    ->  <upstream>/devtools/...   (WebSocket, piped both ways)
// - JSON answers have every ws://.../cdp/devtools/... URL rewritten to ws://127.0.0.1:<port>/devtools/...
// - When the sandbox does not answer it fails closed: HTTP 502 with "the browser is not reachable",
//   within CDP_RELAY_TIMEOUT_MS, never a hang.
// - Logs one line per request: method, path, upstream host and status. Never headers, query or key.
//
// Environment: CDP_RELAY_UPSTREAM (http(s)://host:port/cdp), CDP_RELAY_KEY (the sandbox's key),
// CDP_RELAY_PORT (default 18780), CDP_RELAY_TIMEOUT_MS (default 10000). Node built-ins only.

import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';

const UNREACHABLE = 'the browser is not reachable: the computer did not answer';

export function createRelay({ upstream, key, port = 18780, timeoutMs = 10000, log = defaultLog }) {
  const up = new URL(upstream);
  if (up.protocol !== 'http:' && up.protocol !== 'https:') throw new Error('cdp-relay: upstream must be http or https');
  const base = up.pathname.replace(/\/+$/, '');
  const secure = up.protocol === 'https:';
  const upPort = Number(up.port) || (secure ? 443 : 80);
  const local = () => `127.0.0.1:${server.address().port}`;

  // Only the CDP discovery and DevTools paths go through; nothing else on the sandbox is reachable.
  const allowed = (p) => /^\/(json(\/[^?]*)?|devtools\/[^?]+)$/.test(p);

  const rewrite = (text) =>
    text.replace(/wss?:\/\/[^/"\s]+\/[^"\s]*?\/devtools\//g, () => `ws://${local()}/devtools/`)
      .replace(/(ws=)[^/&"\s]+\/[^&"\s]*?\/devtools\//g, (_m, ws) => `${ws}${local()}/devtools/`);

  const server = http.createServer((req, res) => {
    const pathOnly = (req.url || '/').split('?')[0];
    if (!allowed(pathOnly)) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('cdp-relay: not a CDP path\n');
      log(req.method, pathOnly, '-', 404);
      return;
    }
    const query = (req.url || '').slice(pathOnly.length);
    const fwd = (secure ? https : http).request(
      {
        host: up.hostname,
        port: upPort,
        method: req.method,
        path: base + pathOnly + query,
        headers: { 'x-aio-api-key': key, accept: 'application/json' },
        timeout: timeoutMs,
      },
      (upRes) => {
        const chunks = [];
        upRes.on('data', (c) => chunks.push(c));
        upRes.on('end', () => {
          const body = rewrite(Buffer.concat(chunks).toString('utf8'));
          const status = upRes.statusCode || 502;
          res.writeHead(status, { 'content-type': upRes.headers['content-type'] || 'application/json' }).end(body);
          log(req.method, pathOnly, up.host, status);
        });
      },
    );
    let failed = false;
    const fail = () => {
      if (failed) return;
      failed = true;
      fwd.destroy();
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' }).end(UNREACHABLE + '\n');
      log(req.method, pathOnly, up.host, 502);
    };
    fwd.on('timeout', fail);
    fwd.on('error', fail);
    req.pipe(fwd);
  });

  server.on('upgrade', (req, client, head) => {
    const pathOnly = (req.url || '/').split('?')[0];
    const refuse = (status, text) => {
      client.end(`HTTP/1.1 ${status}\r\ncontent-type: text/plain\r\nconnection: close\r\n\r\n${text}\n`);
      log('WS', pathOnly, status === '404 Not Found' ? '-' : up.host, Number.parseInt(status, 10));
    };
    if (!/^\/devtools\/[^?]+$/.test(pathOnly)) return refuse('404 Not Found', 'cdp-relay: not a DevTools path');
    const opts = { host: up.hostname, port: upPort, servername: up.hostname };
    const sock = secure ? tls.connect(opts) : net.connect(opts);
    sock.setTimeout(timeoutMs);
    let open = false;
    let done = false;
    const lines = [`GET ${base}${pathOnly} HTTP/1.1`, `host: ${up.host}`, `x-aio-api-key: ${key}`];
    for (const [name, value] of Object.entries(req.headers)) {
      if (/^(host|x-aio-api-key|authorization|origin)$/i.test(name)) continue;
      lines.push(`${name}: ${value}`);
    }
    sock.once(secure ? 'secureConnect' : 'connect', () => {
      sock.write(lines.join('\r\n') + '\r\n\r\n');
      if (head && head.length) sock.write(head);
    });
    // The first bytes back are the upstream's status line: log it, then pipe everything through.
    sock.once('data', (first) => {
      open = true;
      sock.setTimeout(0);
      const status = Number((/^HTTP\/1\.1 (\d{3})/.exec(first.toString('latin1')) || [])[1] || 0);
      log('WS', pathOnly, up.host, status);
      client.write(first);
      sock.pipe(client);
      client.pipe(sock);
    });
    const down = () => {
      if (done) return;
      done = true;
      if (!open) return refuse('502 Bad Gateway', UNREACHABLE);
      client.destroy();
    };
    sock.on('timeout', () => sock.destroy(new Error('timeout')));
    sock.on('error', down);
    sock.on('close', () => (open ? client.destroy() : down()));
    client.on('error', () => sock.destroy());
    client.on('close', () => sock.destroy());
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

function defaultLog(method, path, host, status) {
  process.stdout.write(`cdp-relay: ${method} ${path} -> ${host} ${status}\n`);
}

export async function main(env = process.env) {
  const upstream = env.CDP_RELAY_UPSTREAM;
  const key = env.CDP_RELAY_KEY;
  if (!upstream || !key) {
    process.stderr.write('cdp-relay: CDP_RELAY_UPSTREAM and CDP_RELAY_KEY are required; not starting\n');
    process.exit(78);
  }
  const port = Number(env.CDP_RELAY_PORT || 18780);
  const timeoutMs = Number(env.CDP_RELAY_TIMEOUT_MS || 10000);
  const server = await createRelay({ upstream, key, port, timeoutMs });
  process.stdout.write(`cdp-relay: listening on 127.0.0.1:${server.address().port} for ${new URL(upstream).host}\n`);
}
