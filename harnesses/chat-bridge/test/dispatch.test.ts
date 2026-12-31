import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { CommandError, dispatch, type Adapter, type Command } from '../src/bridge.ts';
import { asSent, assertValid } from './helpers.ts';

function adapter(ready = true): Adapter & { calls: string[] } {
  const calls: string[] = [];
  return {
    ready, calls, start() {},
    async createThread() { calls.push('create'); return { thread: { id: 't1' } }; },
    async listThreads() { return { threads: [{ id: 't1', title: null, createdAt: '2026-12-06T00:00:00.000Z', updatedAt: null }] }; },
    async messages(threadId) {
      if (threadId !== 't1') throw new CommandError('not-found', 'no such thread');
      return { messages: [{ id: '1', createdAt: '2026-12-06T00:00:00.000Z', role: 'user', text: 'hi' }] };
    },
    async send(_t, _text, commandId) { calls.push('send ' + commandId); return { turnId: 'r1' }; },
    async abort() { return {}; },
    async resolveApproval(id, choice) { calls.push(`resolve ${id} ${choice}`); return {}; },
  };
}

const cmd = (type: string, fields: Partial<Command> = {}): Command => ({ commandId: crypto.randomUUID(), type, ...fields });

describe('harnesses/chat-bridge dispatch', () => {
  it('answers every command with exactly one contract-shaped command.result', async () => {
    const a = adapter();
    const commands = [
      cmd('thread.create'), cmd('thread.list'), cmd('thread.messages', { threadId: 't1' }),
      cmd('message.send', { threadId: 't1', text: 'hello' }), cmd('turn.abort', { threadId: 't1', turnId: 'r1' }),
      cmd('approval.resolve', { approvalId: 'a1', choice: 'once' }),
    ];
    for (const c of commands) assertValid('command', c);
    const results = asSent(await Promise.all(commands.map((c) => dispatch(a, c))));
    assert.ok(results.every((r, i) => r.type === 'command.result' && r.ok === true && r.commandId === commands[i]!.commandId));
    assert.deepEqual(results[3]!.result, { turnId: 'r1' });
    assert.ok(a.calls.includes(`send ${commands[3]!.commandId}`), 'the commandId is the idempotency key');
  });

  it('turns failures into error results with a contract code, never a throw', async () => {
    const cases: [Command, string, Adapter][] = [
      [cmd('thread.list'), 'harness-unavailable', adapter(false)],
      [cmd('thread.messages', { threadId: 'nope' }), 'not-found', adapter()],
      [cmd('message.send', { threadId: 't1', text: '   ' }), 'invalid-command', adapter()],
      [cmd('message.send', { text: 'hi' }), 'invalid-command', adapter()],
      [cmd('approval.resolve', { approvalId: 'a1', choice: 'session' }), 'invalid-command', adapter()],
      [cmd('thread.delete'), 'unsupported', adapter()],
    ];
    for (const [c, code, a] of cases) {
      const [r] = asSent([await dispatch(a, c)]);
      assert.equal(r!.ok, false, c.type);
      assert.equal(r!.error.code, code, `${c.type} ${JSON.stringify(c)}`);
    }
  });
});
