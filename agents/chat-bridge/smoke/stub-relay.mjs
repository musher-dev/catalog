// Stub of platform-api's relay for the chat bridge smoke test: the bridge-facing half of the contract
// (../contract/README.md) over HTTPS, and a plain-HTTP test API for the driver.
//
//   HTTPS :9443   GET  /hosted-agent-bridge/v1/commands   SSE of commands, keepalive every 15 s
//                 POST /hosted-agent-bridge/v1/events     batches, stored by (instance, seq)
//   HTTP  :9100   POST /test/<agent>/command              queue a command; answers its command.result (30 s)
//                 GET  /test/<agent>/events?since=N        every event so far, in arrival order
//                 GET  /test/<agent>/batches               every batch body, for schema validation
//
// RELAY_KEYS maps each bridge key to an agent name: {"<key>": "openclaw", ...}. TLS_DIR holds key.pem
// and cert.pem for the name `relay`.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";

const KEYS = JSON.parse(process.env.RELAY_KEYS || "{}");
const TLS_DIR = process.env.TLS_DIR || "/tls";
const agents = new Map();
const agent = (name) => {
  if (!agents.has(name)) agents.set(name, { stream: null, queue: [], events: [], batches: [], seen: new Set(), waiters: new Map() });
  return agents.get(name);
};

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(body === undefined ? "" : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((ok, no) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > 256 * 1024) no(new Error("body over 256 KiB"));
      chunks.push(c);
    });
    req.on("end", () => ok(Buffer.concat(chunks).toString("utf8")));
    req.on("error", no);
  });
}

function deliver(a) {
  while (a.stream && a.queue.length) a.stream.write(`data: ${JSON.stringify(a.queue.shift())}\n\n`);
}

const bridgeFacing = https.createServer({
  key: fs.readFileSync(`${TLS_DIR}/key.pem`), cert: fs.readFileSync(`${TLS_DIR}/cert.pem`),
}, async (req, res) => {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || "");
  const name = m && KEYS[m[1]];
  if (!name) return send(res, 401, { error: "unknown key" });
  const a = agent(name);
  const url = new URL(req.url, "https://relay");
  if (req.method === "GET" && url.pathname === "/hosted-agent-bridge/v1/commands") {
    if (a.stream) a.stream.end(); // a newer stream replaces the older one
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    res.write(": connected\n\n");
    a.stream = res;
    const keepalive = setInterval(() => res.write(": keepalive\n\n"), 15_000);
    req.on("close", () => {
      clearInterval(keepalive);
      if (a.stream === res) a.stream = null;
    });
    console.log(name, "bridge connected, instance", req.headers["x-musher-bridge-instance"]);
    return deliver(a);
  }
  if (req.method === "POST" && url.pathname === "/hosted-agent-bridge/v1/events") {
    let batch;
    try {
      batch = JSON.parse(await readBody(req));
    } catch {
      return send(res, 400, { error: "not JSON" });
    }
    a.batches.push(batch);
    for (const e of batch.events || []) {
      const id = `${batch.instance}/${e.seq}`;
      if (a.seen.has(id)) continue;
      a.seen.add(id);
      a.events.push({ ...e, instance: batch.instance, relaySeq: a.events.length + 1 });
      if (e.type === "command.result" && a.waiters.has(e.commandId)) a.waiters.get(e.commandId)(e);
    }
    return send(res, 202, {});
  }
  return send(res, 404, { error: "no such route" });
});

const testApi = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://relay");
  const m = /^\/test\/([a-z]+)\/(command|events|batches)$/.exec(url.pathname);
  if (!m) return send(res, 404, { error: "no such route" });
  const a = agent(m[1]);
  if (m[2] === "events") return send(res, 200, { events: a.events.slice(Number(url.searchParams.get("since") || 0)) });
  if (m[2] === "batches") return send(res, 200, { batches: a.batches });
  const command = { commandId: crypto.randomUUID(), ...JSON.parse(await readBody(req)) };
  const result = new Promise((ok) => {
    a.waiters.set(command.commandId, ok);
    setTimeout(() => ok(null), 30_000);
  });
  a.queue.push(command);
  deliver(a);
  const r = await result;
  a.waiters.delete(command.commandId);
  return r ? send(res, 200, { command, result: r }) : send(res, 504, { command, error: "no command.result within 30 s" });
});

bridgeFacing.listen(9443, "0.0.0.0", () => console.log("relay (bridge-facing, https) on 9443"));
testApi.listen(9100, "0.0.0.0", () => console.log("relay test API (http) on 9100"));
