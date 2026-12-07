import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';

import {
  OPENCLAW_DECISION_OF, OpenClawMapper, openClawChoices, openClawMessages, openClawSignaturePayload, openClawUsage,
  type Draft,
} from '../src/bridge.ts';
import { asSent, fixture } from './helpers.ts';

function replay(name: string, known = true) {
  const rows = fixture('openclaw', name);
  const frames = rows.filter((r) => r.frame).map((r) => r.frame);
  const history = rows.find((r) => r.history)!.history;
  const threadId: string = frames.map((f) => f.payload.sessionKey ?? f.payload.request?.sessionKey).find(Boolean);
  const mapper = new OpenClawMapper(known ? [threadId] : []);
  const drafts: Draft[] = [];
  for (const f of frames) {
    const out = mapper.map(f.event, f.payload);
    drafts.push(...out.events);
    if (out.final) drafts.push({ type: 'turn.completed', ...out.final, usage: openClawUsage(history.messages, out.final.turnId) });
  }
  return { events: asSent(drafts), threadId, history };
}

const types = (events: Draft[]) => events.map((e) => e.type);
const streamed = (events: Draft[]) => events.reduce((t, e) =>
  e.type === 'message.delta' ? t + e.text : e.type === 'message.snapshot' ? e.text : t, '');

describe('agents/chat-bridge OpenClaw adapter', () => {
  it('maps a text turn: deltas, then turn.completed with one model call', () => {
    const { events } = replay('turn-text');
    assert.deepEqual([...new Set(types(events))], ['message.delta', 'turn.completed']);
    const done = events.at(-1)!;
    assert.equal(done.text, streamed(events), 'the streamed text and the authoritative text agree');
    assert.equal(done.usage.modelCalls, 1);
    assert.ok(done.usage.inputTokens > 0);
  });

  it('maps a tool turn: tool.started and tool.completed share a call, and usage sums both model calls', () => {
    const { events, history } = replay('turn-tool');
    const started = events.find((e) => e.type === 'tool.started')!;
    const completed = events.find((e) => e.type === 'tool.completed')!;
    assert.equal(started.name, 'read');
    assert.equal(completed.toolCallId, started.toolCallId);
    assert.equal(completed.status, 'ok');
    const done = events.at(-1)!;
    assert.equal(done.type, 'turn.completed');
    const rows = history.messages.filter((m: any) => m.role === 'assistant' && m.__openclaw?.runId === done.turnId);
    assert.equal(done.usage.modelCalls, 2);
    assert.equal(done.usage.inputTokens, rows.reduce((a: number, m: any) => a + m.usage.input, 0));
  });

  it('never forwards the empty replace snapshot OpenClaw sends before final', () => {
    for (const name of ['turn-text', 'turn-tool', 'turn-approval-once', 'turn-approval-deny']) {
      const { events } = replay(name);
      assert.ok(events.every((e) => e.type !== 'message.snapshot' || e.text !== ''), name);
    }
  });

  it('maps an approval answered once: the choices OpenClaw allows, then the settled choice', () => {
    const { events, threadId } = replay('turn-approval-once');
    const asked = events.find((e) => e.type === 'approval.requested')!;
    assert.equal(asked.threadId, threadId);
    assert.ok(asked.turnId, 'the approval names its turn');
    assert.equal(asked.kind, 'command');
    assert.match(asked.summary, /^rm -r /);
    assert.deepEqual(asked.choices, ['once', 'deny'], 'ask=always makes allow-always unavailable');
    const settled = events.find((e) => e.type === 'approval.settled')!;
    assert.equal(settled.approvalId, asked.approvalId);
    assert.equal(settled.choice, 'once');
    assert.ok(types(events).indexOf('approval.requested') < types(events).indexOf('approval.settled'));
  });

  it('maps an approval answered deny: the command fails and the turn still completes', () => {
    const { events } = replay('turn-approval-deny');
    assert.equal(events.find((e) => e.type === 'approval.settled')!.choice, 'deny');
    assert.equal(events.find((e) => e.type === 'tool.completed')!.status, 'error');
    assert.equal(events.at(-1)!.type, 'turn.completed');
  });

  it('forwards nothing for a thread the bridge did not create', () => {
    for (const name of ['turn-text', 'turn-tool', 'turn-approval-once']) {
      assert.deepEqual(replay(name, false).events, [], name);
    }
  });

  it('maps decisions both ways', () => {
    assert.deepEqual(openClawChoices(['allow-once', 'allow-always', 'deny']), ['once', 'always', 'deny']);
    assert.deepEqual(openClawChoices(undefined), ['once', 'always', 'deny']);
    assert.deepEqual(openClawChoices(['something-new']), ['once', 'deny']);
    assert.deepEqual(OPENCLAW_DECISION_OF, { once: 'allow-once', always: 'allow-always', deny: 'deny' });
  });

  it('reads history as user, assistant and tool messages', () => {
    const messages = openClawMessages(replay('turn-tool').history.messages);
    assert.deepEqual(messages.map((m) => m.role), ['user', 'tool', 'assistant'], 'the tool-call row has no text');
    assert.equal(messages.at(-1)!.text, 'I read the file. The stub says: done reading.');
  });

  it('falls back to the rows after the last user row when history carries no run ids', () => {
    const rows = [
      { role: 'user', content: 'hi' },
      { role: 'assistant', usage: { input: 10, output: 2, cacheRead: 4, cacheWrite: 1 } },
      { role: 'toolResult' },
      { role: 'assistant', usage: { input: 20, output: 3, cacheRead: 5, cacheWrite: 0 } },
    ];
    assert.deepEqual(openClawUsage(rows, 'run-x'),
      { inputTokens: 30, outputTokens: 5, cacheReadTokens: 9, cacheWriteTokens: 1, modelCalls: 2 });
    assert.equal(openClawUsage([{ role: 'user' }], 'run-x'), null);
  });

  it('signs the v3 device payload the gateway verifies, with an empty token field', () => {
    const payload = openClawSignaturePayload({ deviceId: 'dev', clientId: 'gateway-client', mode: 'backend',
      role: 'operator', scopes: ['operator.read', 'operator.write'], signedAt: 1700000000000, nonce: 'n-1', platform: 'linux' });
    assert.equal(payload, 'v3|dev|gateway-client|backend|operator|operator.read,operator.write|1700000000000||n-1|linux|');
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const signature = crypto.sign(null, Buffer.from(payload), privateKey);
    assert.ok(crypto.verify(null, Buffer.from(payload), publicKey, signature));
  });
});
