// Drives the smoke test's bridges, those in SMOKE_AGENTS, through the stub relay's test API (see smoke.sh). For each harness:
// wait for the bridge, create a thread, list it, run a text turn, a tool turn and a turn whose command
// needs a person, read the history, kill the bridge and continue the thread after the restart loop brings
// it back; for Hermes, also restart the container in the middle of a turn and continue. Then: every batch the relay received matches the contract, and the model's request prefix
// stayed byte-stable from turn to turn.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { HERMES_KEY } from '../generate.ts';
import { assertValid } from '../test/helpers.ts';

const RELAY = process.env.SMOKE_RELAY!;
const RUN = process.env.SMOKE_RUN!;
const MODEL_LOGS = process.env.SMOKE_MODEL_LOGS!;
type Agent = 'openclaw' | 'hermes';
type Ev = Record<string, any>;

/** The user that each agent runs as in its image. */
const USERS: Record<Agent, string> = { openclaw: 'node', hermes: 'hermes' };
const AGENTS = (process.env.SMOKE_AGENTS || 'openclaw hermes').split(/[\s,]+/).filter(Boolean) as Agent[];
if (!AGENTS.length || AGENTS.some((a) => !Object.hasOwn(USERS, a))) throw new Error('SMOKE_AGENTS takes openclaw and hermes');

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const say = (agent: Agent, msg: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${agent.padEnd(8)} ${msg}`);

async function events(agent: Agent, since = 0): Promise<Ev[]> {
  const r = await fetch(`${RELAY}/test/${agent}/events?since=${since}`);
  return ((await r.json()) as Ev).events;
}

async function command(agent: Agent, body: Ev): Promise<Ev> {
  const r = await fetch(`${RELAY}/test/${agent}/command`, { method: 'POST', body: JSON.stringify(body) });
  const out = (await r.json()) as Ev;
  assert.ok(r.ok, `${agent} ${body.type}: ${JSON.stringify(out)}`);
  assertValid('command', out.command);
  assert.equal(out.result.ok, true, `${agent} ${body.type} failed: ${JSON.stringify(out.result.error)}`);
  return out.result.result;
}

async function until(agent: Agent, since: number, done: (e: Ev) => boolean, seconds: number, onEvent?: (e: Ev) => Promise<void>) {
  const seen: Ev[] = [];
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    for (const e of await events(agent, since + seen.length)) {
      seen.push(e);
      if (onEvent) await onEvent(e);
      if (done(e)) return seen;
    }
    await sleep(500);
  }
  throw new Error(`${agent}: nothing ended the wait within ${seconds} s; saw ${seen.map((e) => e.type).join(', ')}`);
}

async function ready(agent: Agent, since = 0, instanceNot?: string) {
  const seen = await until(agent, since, (e) => e.type === 'bridge.status' && e.state === 'connected'
    && (!instanceNot || e.instance !== instanceNot), 480);
  return seen.at(-1)!.instance as string;
}

async function turn(agent: Agent, threadId: string, text: string, onEvent?: (e: Ev) => Promise<void>) {
  const since = (await events(agent)).length;
  const { turnId } = await command(agent, { type: 'message.send', threadId, text });
  const seen = await until(agent, since, (e) => e.turnId === turnId && /^turn\.(completed|failed|aborted)$/.test(e.type), 180, onEvent);
  const mine = seen.filter((e) => e.turnId === turnId);
  const end = mine.at(-1)!;
  assert.equal(end.type, 'turn.completed', `${agent}: ${JSON.stringify(end)}`);
  assert.ok(mine.some((e) => e.type === 'turn.started' && e.commandId), `${agent}: turn.started carries the commandId`);
  return { turnId, events: mine, end };
}

function bridgePids(agent: Agent): string[] {
  const script = 'for p in /proc/[0-9]*; do c=$(tr "\\0" " " < $p/cmdline 2>/dev/null); '
    + 'case "$c" in "musher hosted-agent chat-bridge"*) echo ${p#/proc/};; esac; done';
  return execFileSync('docker', ['exec', `${RUN}-${agent}`, 'sh', '-c', script], { encoding: 'utf8' }).split(/\s+/).filter(Boolean);
}

/**
 * Hermes' own terminal tool, given the environment its supervisor gives the gateway. Its shell must not hold the chat
 * key under any name, so this looks for the value. The key is first read where it must be, or the check proves nothing.
 */
function checkHermesShell() {
  const script = [
    'import os',
    'from tools.environments.local import LocalEnvironment',
    `key = os.environ["${HERMES_KEY}"]`,
    'out = LocalEnvironment(cwd="/tmp", timeout=30).execute("env")["output"]',
    'print("answered" if "PATH=" in out else "silent", "held" if not key or key in out else "absent")',
  ].join('\n');
  const said = execFileSync('docker', ['exec', '-u', 'hermes', '-w', '/opt/hermes', `${RUN}-hermes`,
    '/opt/hermes/.venv/bin/python', '-c', script], { encoding: 'utf8' }).trim().split('\n').at(-1);
  assert.equal(said, 'answered absent', 'hermes: a tool shell must not hold the chat key');
  say('hermes', 'a tool shell does not hold the chat key');
}

/** Main-agent requests (they offer tools) of one conversation, in order: they must only ever append. */
function checkPrefix(agent: Agent, marker: string) {
  const requests = fs.readdirSync(MODEL_LOGS).sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(MODEL_LOGS, f), 'utf8')).body)
    .filter((b) => Array.isArray(b?.tools) && b.tools.length > 0);
  const toolsOf = (b: Ev) => crypto.createHash('sha256').update(JSON.stringify(b.tools)).digest('hex');
  const group = requests.filter((b) => JSON.stringify(b.messages).includes(marker));
  assert.ok(group.length >= 3, `${agent}: found ${group.length} main requests for the thread`);
  for (let i = 1; i < group.length; i++) {
    const [a, b] = [group[i - 1]!, group[i]!];
    assert.equal(toolsOf(b), toolsOf(a), `${agent}: the tool list changed between requests ${i} and ${i + 1}`);
    const rest = (x: Ev) => JSON.stringify({ ...x, messages: undefined, tools: undefined });
    assert.equal(rest(b), rest(a), `${agent}: request parameters changed between requests ${i} and ${i + 1}`);
    const prev = JSON.stringify(a.messages).slice(0, -1);
    assert.ok(JSON.stringify(b.messages).startsWith(prev), `${agent}: request ${i + 1} rewrote earlier messages`);
  }
  say(agent, `prefix stable across ${group.length} main requests (${group.length - 1} pairs)`);
}

/** Restarts the whole container while the model is still answering; the same thread must take the next message. */
async function restartMidTurn(agent: Agent, threadId: string, instance: string) {
  const since = (await events(agent)).length;
  const { turnId } = await command(agent, { type: 'message.send', threadId, text: 'Please HANG.' });
  const deadline = Date.now() + 60_000;
  while (!fs.readdirSync(MODEL_LOGS).some((f) => f.endsWith('-hang.json'))) {
    assert.ok(Date.now() < deadline, `${agent}: the model was never asked`);
    await sleep(500);
  }
  // Sent behind the turn that is about to be lost: it must never reach the model afterwards.
  await command(agent, { type: 'message.send', threadId, text: 'Say STALE.' });
  await sleep(2000);
  execFileSync('docker', ['restart', '-t', '10', `${RUN}-${agent}`], { stdio: 'ignore' });
  await ready(agent, since, instance);
  const next = await turn(agent, threadId, 'Are you back?');
  assert.ok(next.end.text?.includes('Are you back?'), `${agent}: ${next.end.text}`);
  assert.notEqual(next.turnId, turnId);
  await sleep(3000);
  const asked = fs.readdirSync(MODEL_LOGS).filter((f) => fs.readFileSync(path.join(MODEL_LOGS, f), 'utf8').includes('Say STALE.'));
  assert.deepEqual(asked, [], `${agent}: a message queued before the restart ran after it`);
  say(agent, 'restarted in the middle of a turn; the same thread answered the next message');
}

async function scenario(agent: Agent) {
  const instance = await ready(agent);
  say(agent, 'bridge connected to the harness and the relay');
  if (agent === 'hermes') checkHermesShell();

  const { thread } = await command(agent, { type: 'thread.create' });
  const { threads } = await command(agent, { type: 'thread.list' });
  const listed = threads.find((t: Ev) => t.id === thread.id);
  assert.ok(listed, `${agent}: thread.list includes the new thread`);
  assert.ok(listed.createdAt && !Number.isNaN(Date.parse(listed.createdAt)), `${agent}: the thread has the harness's createdAt`);
  say(agent, `thread ${thread.id}`);

  const marker = `smoke ${agent} ${crypto.randomUUID().slice(0, 8)}`;
  const text = await turn(agent, thread.id, `Hello from the ${marker}.`);
  assert.ok(text.events.some((e) => e.type === 'message.delta'));
  assert.ok(text.end.text?.includes('Hello from the stub model'), `${agent}: ${text.end.text}`);
  assert.equal(text.end.usage?.modelCalls, 1);
  assert.ok(text.end.usage.inputTokens > 0);
  say(agent, `text turn: ${text.end.usage.inputTokens} input tokens, 1 call`);

  const tool = await turn(agent, thread.id, 'Please use a TOOL now.');
  const started = tool.events.find((e) => e.type === 'tool.started');
  assert.ok(started, `${agent}: tool.started`);
  assert.ok(tool.events.some((e) => e.type === 'tool.completed' && e.toolCallId === started.toolCallId && e.status === 'ok'));
  assert.equal(tool.end.usage?.modelCalls, 2);
  say(agent, `tool turn: ${started.name}, 2 calls`);
  checkPrefix(agent, marker);

  if (agent === 'openclaw') {
    // The catalog leaves OpenClaw's exec policy at upstream's default (`full`: no prompts). Ask instead.
    execFileSync('docker', ['exec', '-u', 'node', `${RUN}-openclaw`, 'node', '/app/dist/index.js', 'config', 'set',
      'tools.exec.mode', 'ask'], { stdio: 'ignore' });
    await sleep(3000);
  }
  let asked: Ev | undefined;
  const approval = await turn(agent, thread.id, 'Please APPROVE a command.', async (e) => {
    if (e.type !== 'approval.requested') return;
    asked = e;
    await command(agent, { type: 'approval.resolve', approvalId: e.approvalId, choice: 'once' });
  });
  assert.ok(asked, `${agent}: approval.requested`);
  assert.ok(asked.choices.includes('once') && asked.choices.includes('deny'));
  assert.ok(approval.events.some((e) => e.type === 'approval.settled' && e.approvalId === asked!.approvalId));
  say(agent, `approval turn: asked [${asked.choices}] for "${asked.summary}", answered once`);

  const { messages } = await command(agent, { type: 'thread.messages', threadId: thread.id });
  const said = messages.filter((m: Ev) => m.role === 'user').map((m: Ev) => m.text).join('\n');
  for (const t of [marker, 'TOOL', 'APPROVE']) assert.ok(said.includes(t), `${agent}: history holds "${t}"`);
  assert.ok(messages.some((m: Ev) => m.role === 'tool'));
  assert.ok(messages.every((m: Ev) => m.id && m.createdAt), `${agent}: every message has the harness's id and createdAt`);
  assert.equal(new Set(messages.map((m: Ev) => m.id)).size, messages.length, `${agent}: message ids are distinct`);
  say(agent, `history: ${messages.length} messages`);

  const pids = bridgePids(agent);
  assert.equal(pids.length, 1, `${agent}: exactly one bridge process (${pids.join(' ')})`);
  const before = (await events(agent)).length;
  execFileSync('docker', ['exec', `${RUN}-${agent}`, 'kill', '-9', pids[0]!]);
  const next = await ready(agent, before, instance);
  assert.notEqual(next, instance);
  const again = await turn(agent, thread.id, 'Still there after the restart?');
  assert.ok(again.end.text);
  say(agent, 'bridge killed; the restart loop brought it back and the thread continued');

  if (agent === 'hermes') await restartMidTurn(agent, thread.id, next);

  const [last] = bridgePids(agent);
  const seen = (await events(agent)).length;
  const peek = execFileSync('docker', ['exec', '-u', USERS[agent], `${RUN}-${agent}`, 'sh', '-c',
    `cat /proc/${last}/environ 2>/dev/null | wc -c`], { encoding: 'utf8' }).trim();
  assert.equal(peek, '0', `${agent}: another process of the agent's user reads the bridge's environment`);
  say(agent, `the bridge keeps its environment from ${USERS[agent]}, the user that the agent runs as`);
  const open = await command(agent, { type: 'message.send', threadId: thread.id, text: 'Please HANG again.' });
  await sleep(4000);
  execFileSync('docker', ['exec', `${RUN}-${agent}`, 'kill', last!]);
  const ended = await until(agent, seen, (e) => e.turnId === open.turnId && e.type === 'turn.failed', 20);
  await sleep(8000);
  assert.deepEqual(bridgePids(agent), [], `${agent}: a bridge that was told to stop stays stopped`);
  say(agent, `told to stop: ended the open turn with ${ended.at(-1)!.error?.code ?? ended.at(-1)!.type} and stayed stopped`);

  const { batches } = (await (await fetch(`${RELAY}/test/${agent}/batches`)).json()) as Ev;
  for (const b of batches) assertValid('batch', b);
  say(agent, `${batches.length} batches, all match the contract`);
}

const results = await Promise.allSettled(AGENTS.map((a) => scenario(a)));
let failed = false;
for (const [i, r] of results.entries()) {
  if (r.status === 'rejected') {
    failed = true;
    console.error(`${AGENTS[i]}: FAILED: ${(r.reason as Error).stack ?? r.reason}`);
  }
}
console.log(failed ? 'smoke: FAILED' : 'smoke: passed');
process.exit(failed ? 1 : 0);
