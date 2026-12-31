import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { within } from '../../../tests/lib/hang.ts';
import {
  CommandError, GatewayStarting, OPENCLAW_DECISION_OF, OpenClawAdapter, OpenClawMapper, openClawChoices, openClawMessages, openClawRefusal, openClawThread,
  openClawSignaturePayload, openClawUsage, type Config, type Draft,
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

/** An adapter on a throwaway state dir whose gateway requests are answered by `answer`. */
function adapterWith(known: string[], answer: (method: string, params: any) => unknown,
  emit: (d: Draft) => void = () => {}) {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-bridge-openclaw-'));
  const cfg: Config = { harness: 'openclaw', relayBase: 'https://r/hosted-agent-bridge/v1', key: 'k', stateDir, gatewayPassword: 'p', hermesEnvFile: '' };
  const adapter = new OpenClawAdapter(cfg, emit);
  const mapper: OpenClawMapper = (adapter as any).mapper;
  for (const k of known) mapper.known.add(k);
  const requests: [string, any][] = [];
  (adapter as any).request = async (method: string, params: any) => {
    requests.push([method, params]);
    return answer(method, params);
  };
  return { adapter, mapper, requests };
}

const pending = (id: string, sessionKey: string, kind = 'exec') =>
  ({ id, approvalKind: kind, request: { command: 'rm -r x', sessionKey, runId: 'run-1' }, createdAtMs: 1, expiresAtMs: 2 });

const types = (events: Draft[]) => events.map((e) => e.type);
const streamed = (events: Draft[]) => events.reduce((t, e) =>
  e.type === 'message.delta' ? t + e.text : e.type === 'message.snapshot' ? e.text : t, '');

describe('harnesses/chat-bridge OpenClaw adapter', () => {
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

  it("gives each history message the harness's own id and time, as the contract allows", () => {
    const rows = replay('turn-tool').history.messages;
    const messages = openClawMessages(rows);
    const user = rows.find((m: any) => m.role === 'user');
    assert.deepEqual([messages[0]!.id, messages[0]!.createdAt],
      [user.__openclaw.id, new Date(user.timestamp).toISOString()]);
    assert.equal(new Set(messages.map((m) => m.id)).size, messages.length, 'ids are distinct');
    assert.ok(messages.every((m) => m.id && m.createdAt), 'no recorded row lacks either');
    asSent([{ type: 'command.result', commandId: crypto.randomUUID(), ok: true, result: { messages } }]);
  });

  it("lists a thread with the session's own creation and last-activity times", () => {
    const info = replay('turn-tool').history.sessionInfo;
    const thread = openClawThread(info);
    assert.deepEqual(thread, { id: info.key, title: null, createdAt: new Date(info.createdAt).toISOString(),
      updatedAt: new Date(info.updatedAt).toISOString() });
    assert.ok(thread.createdAt! < thread.updatedAt!);
    asSent([{ type: 'command.result', commandId: crypto.randomUUID(), ok: true, result: { threads: [thread] } }]);
  });

  it("marks OpenClaw's restart-recovery turn as the harness's, never as the member's", () => {
    const rows = fixture('openclaw', 'history-restart-recovery')[0]!.history.messages;
    const messages = openClawMessages(rows);
    assert.deepEqual(messages.map((m) => [m.role, m.origin, m.note]), [
      ['user', 'member', null],
      ['user', 'harness', 'restart_recovery'],
      ['assistant', undefined, undefined],
      ['tool', undefined, undefined],
      ['tool', undefined, undefined],
      ['assistant', undefined, undefined],
    ]);
    assert.match(messages[1]!.text, /^\[System\] Your previous turn was interrupted/);
    asSent([{ type: 'command.result', commandId: crypto.randomUUID(), ok: true, result: { messages } }]);
  });

  it("marks every host-generated provenance kind as the harness's, and passes another source tool through", () => {
    const row = (provenance: unknown) => ({ role: 'user', content: 'x', timestamp: 1, provenance, __openclaw: { id: 'r' } });
    const marks = (provenance: unknown) => {
      const [m] = openClawMessages([row(provenance)]);
      return [m!.origin, m!.note];
    };
    assert.deepEqual(marks({ kind: 'inter_session', sourceTool: 'sessions_send' }), ['harness', 'sessions_send']);
    assert.deepEqual(marks({ kind: 'internal_system' }), ['harness', null]);
    assert.deepEqual(marks({ kind: 'external_user' }), ['member', null]);
    assert.deepEqual(marks(undefined), ['member', null], 'a row with no provenance is the member\'s, as before');
    assert.deepEqual(marks({ kind: 'something_new' }), ['member', null]);
  });

  it('does not take a harness row for the last user row when history carries no run ids', () => {
    const rows = [
      { role: 'user', content: 'Howdy', provenance: { kind: 'external_user' } },
      { role: 'assistant', usage: { input: 10, output: 2, cacheRead: 0, cacheWrite: 0 } },
      { role: 'user', content: '[System] Your previous turn was interrupted…',
        provenance: { kind: 'internal_system', sourceTool: 'main_session_restart_recovery' } },
      { role: 'assistant', usage: { input: 20, output: 3, cacheRead: 0, cacheWrite: 0 } },
    ];
    assert.deepEqual(openClawUsage(rows, 'run-x'),
      { inputTokens: 30, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0, modelCalls: 2 });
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

  describe('an end without its text, which OpenClaw sends when it has saved the answer already', () => {
    const user = (id: string) => ({ role: 'user', content: 'x', idempotencyKey: `${id}:user` });
    const said = (content: unknown, runId?: string) => ({ role: 'assistant', content, __openclaw: { runId } });
    const old = [user('run-0'), said('old', 'run-0'), user('run-1')];
    const tool = [said('I look', 'run-1'), { role: 'toolResult', content: 'x' }];
    for (const [name, message, history, text] of [
      ['takes the answer from the history', undefined, [...old, said([{ type: 'text', text: 'new' }], 'run-1')], 'new'],
      ['knows a row that does not name its turn', undefined, [...old, said('new'), user('run-2'), said('newer')], 'new'],
      ['takes only what came after the last tool', undefined, [...old, ...tool, said('new')], 'new'],
      ['is empty when the agent said nothing after its last tool', undefined, [...old, ...tool], ''],
      ['keeps a text that the end has', { content: 'told' }, [...old, said('new', 'run-1')], 'told'],
      ['has no text when the history cannot be read', undefined, null, null],
      ['keeps its own text when the history cannot be read', { content: 'told' }, null, 'told'],
    ] as const) {
      it(name, async () => {
        const events = await within(new Promise<Draft[]>((ok) => {
          const { adapter } = adapterWith(['mine'], () => {
            if (!history) throw new Error('no history');
            return { messages: history };
          }, (d) => ok([d]));
          (adapter as any).onEvent('chat', { sessionKey: 'mine', runId: 'run-1', state: 'final', message });
        }), 'the end of the turn');
        assert.deepEqual(asSent(events).map((e) => [e.type, e.text]), [['turn.completed', text]]);
      });
    }
  });

  it('signs the v3 device payload the gateway verifies, with an empty token field', () => {
    const payload = openClawSignaturePayload({ deviceId: 'dev', clientId: 'gateway-client', mode: 'backend',
      role: 'operator', scopes: ['operator.read', 'operator.write'], signedAt: 1700000000000, nonce: 'n-1', platform: 'linux' });
    assert.equal(payload, 'v3|dev|gateway-client|backend|operator|operator.read,operator.write|1700000000000||n-1|linux|');
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const signature = crypto.sign(null, Buffer.from(payload), privateKey);
    assert.ok(crypto.verify(null, Buffer.from(payload), publicKey, signature));
  });

  it('resolves an approval it holds with the kind it was raised as', async () => {
    const { adapter, mapper, requests } = adapterWith(['mine'], () => ({}));
    mapper.map('plugin.approval.requested', { id: 'a-1', request: { sessionKey: 'mine', title: 't' } });
    await adapter.resolveApproval('a-1', 'once');
    assert.deepEqual(requests, [['approval.resolve', { id: 'a-1', kind: 'plugin', decision: 'allow-once' }]]);
  });

  it('after a restart, resolves an approval only once the gateway shows it was raised in one of its threads', async () => {
    const { adapter, requests } = adapterWith(['mine'], (method) =>
      method === 'exec.approval.list' ? [pending('other', 'agent:main:dashboard:ui')] :
      method === 'plugin.approval.list' ? [pending('p-1', 'mine', 'plugin')] : {});
    await adapter.resolveApproval('p-1', 'deny');
    assert.deepEqual(requests.map(([m]) => m), ['exec.approval.list', 'plugin.approval.list', 'approval.resolve']);
    assert.deepEqual(requests.at(-1)![1], { id: 'p-1', kind: 'plugin', decision: 'deny' }, 'the kind comes from the gateway');
  });

  it('refuses an approval raised in a thread that is not its own, such as a Control UI session', async () => {
    const { adapter, mapper, requests } = adapterWith(['mine'], (method) =>
      method === 'exec.approval.list' ? [pending('ui-1', 'agent:main:dashboard:ui')] : []);
    mapper.map('exec.approval.requested', pending('ui-2', 'agent:main:dashboard:ui'));
    for (const id of ['ui-1', 'ui-2', 'unknown']) {
      await assert.rejects(adapter.resolveApproval(id, 'always'),
        (e: unknown) => e instanceof CommandError && e.code === 'not-found', id);
    }
    assert.ok(requests.every(([m]) => m !== 'approval.resolve'), 'nothing was resolved');
  });

  it('tells the refusal of a starting gateway, where nothing ran, from every other one', () => {
    const starting = { code: 'UNAVAILABLE', message: 'sessions.create unavailable during gateway startup', retryable: true,
      retryAfterMs: 500, details: { reason: 'startup-sidecars', method: 'sessions.create' } };
    assert.ok(openClawRefusal(starting) instanceof GatewayStarting);
    for (const other of [{ ...starting, details: undefined }, { ...starting, retryable: false }, { ...starting, code: 'INTERNAL' }, {}]) {
      assert.ok(!(openClawRefusal(other) instanceof GatewayStarting));
    }
  });

  it('sends a request again while the gateway starts, gives up as not ready, and repeats no other refusal', async () => {
    const wait = OpenClawAdapter.STARTUP_WAIT_MS;
    const every = OpenClawAdapter.STARTUP_RETRY_MS;
    OpenClawAdapter.STARTUP_RETRY_MS = 1;
    try {
      const cfg: Config = { harness: 'openclaw', relayBase: 'https://r/hosted-agent-bridge/v1', key: 'k', gatewayPassword: 'p',
        stateDir: fs.mkdtempSync(path.join(os.tmpdir(), 'chat-bridge-openclaw-')), hermesEnvFile: '' };
      const adapter = new OpenClawAdapter(cfg, () => {}) as any;
      const answers: (Error | object)[] = [new GatewayStarting('starting'), new GatewayStarting('starting'), { key: 'k1' }];
      let calls = 0;
      adapter.once = async () => {
        const a = answers[Math.min(calls++, answers.length - 1)]!;
        if (a instanceof Error) throw a;
        return a;
      };
      assert.deepEqual(await adapter.createThread(), { thread: { id: 'k1' } });
      assert.equal(calls, 3);

      OpenClawAdapter.STARTUP_WAIT_MS = 0;
      answers.splice(0, answers.length, new GatewayStarting('starting'));
      await assert.rejects(adapter.createThread(), (e: CommandError) => e.code === 'harness-unavailable');

      calls = 0;
      answers.splice(0, answers.length, new Error('INTERNAL boom'));
      await assert.rejects(adapter.createThread(), /boom/);
      assert.equal(calls, 1);
    } finally {
      OpenClawAdapter.STARTUP_WAIT_MS = wait;
      OpenClawAdapter.STARTUP_RETRY_MS = every;
    }
  });

  it('gives up on a gateway that never sends connect.challenge, and closes the socket', async () => {
    const real = globalThis.WebSocket;
    const before = OpenClawAdapter.HANDSHAKE_TIMEOUT_MS;
    let closed = 0;
    class SilentSocket {
      static OPEN = 1;
      readyState = 0;
      onmessage: unknown; onclose: (() => void) | null = null; onerror: unknown;
      send() {}
      close() { closed++; this.onclose?.(); }
    }
    (globalThis as any).WebSocket = SilentSocket;
    OpenClawAdapter.HANDSHAKE_TIMEOUT_MS = 20;
    try {
      const { adapter } = adapterWith([], () => ({}));
      await assert.rejects((adapter as any).connect({ deviceId: 'd', publicKey: 'p', privateKeyPem: '' }), /no connect\.challenge/);
      assert.equal(closed, 1);
      assert.equal(adapter.ready, false);
    } finally {
      (globalThis as any).WebSocket = real;
      OpenClawAdapter.HANDSHAKE_TIMEOUT_MS = before;
    }
  });
});
