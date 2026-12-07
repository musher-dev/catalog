import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  hermesApiKey, hermesCompleted, hermesMessages, hermesSessionRow, mapHermesEvent, type Draft,
} from '../src/bridge.ts';
import { asSent, fixture } from './helpers.ts';

function replay(name: string) {
  const rows = fixture('hermes', name);
  const turnId: string = rows.find((r) => r.runs)!.runs.run_id;
  const [before, after] = rows.filter((r) => r.sessions).map((r) => r.sessions);
  const threadId: string = before.data[0].id;
  const run = { threadId, turnId };
  const drafts: Draft[] = [];
  const approvals: { id: string; generation: unknown }[] = [];
  for (const { sse } of rows.filter((r) => r.sse)) {
    const out = mapHermesEvent(sse, run);
    drafts.push(...out.events);
    if (out.approval) approvals.push(out.approval);
    if (out.terminal === 'completed') {
      drafts.push(hermesCompleted(sse, run, hermesSessionRow(before, threadId), hermesSessionRow(after, threadId)));
    }
  }
  return { events: asSent(drafts), approvals, before: hermesSessionRow(before, threadId)!, after: hermesSessionRow(after, threadId)! };
}

describe('agents/chat-bridge Hermes adapter', () => {
  it('maps a text run: deltas, then turn.completed with the run output', () => {
    const { events } = replay('run-text');
    const done = events.at(-1)!;
    assert.equal(done.type, 'turn.completed');
    assert.equal(done.text, events.filter((e) => e.type === 'message.delta').map((e) => e.text).join(''));
    assert.equal(done.usage.modelCalls, 1);
  });

  it('maps a tool run, with cache counts and calls from the session row difference', () => {
    const { events, before, after } = replay('run-tool');
    const started = events.find((e) => e.type === 'tool.started')!;
    assert.equal(started.name, 'read_file');
    assert.equal(events.find((e) => e.type === 'tool.completed')!.toolCallId, started.toolCallId);
    const usage = events.at(-1)!.usage;
    assert.equal(usage.modelCalls, after.api_call_count - before.api_call_count);
    assert.equal(usage.modelCalls, 2);
    assert.equal(usage.cacheReadTokens, after.cache_read_tokens - before.cache_read_tokens);
  });

  for (const answer of ['once', 'deny'] as const) {
    it(`maps an approval answered ${answer}, offering once, deny and always but not Hermes' per-session grant`, () => {
      const { events, approvals } = replay(`run-approval-${answer}`);
      const asked = events.find((e) => e.type === 'approval.requested')!;
      assert.deepEqual(asked.choices, ['once', 'deny', 'always']);
      assert.equal(asked.summary, 'rm -r /tmp/musher-approval-probe');
      assert.equal(approvals.length, 1);
      assert.equal(approvals[0]!.id, asked.approvalId);
      assert.ok(Number.isInteger(approvals[0]!.generation), 'resolving needs the execution generation');
      const settled = events.find((e) => e.type === 'approval.settled')!;
      assert.equal(settled.approvalId, asked.approvalId);
      assert.equal(settled.choice, null, 'Hermes does not say which choice settled it');
      assert.equal(events.at(-1)!.type, 'turn.completed');
    });
  }

  it('maps failed and stopped runs', () => {
    const run = { threadId: 't', turnId: 'r' };
    const failed = mapHermesEvent({ event: 'run.failed', error: 'boom' }, run);
    assert.equal(failed.terminal, 'failed');
    assert.deepEqual(failed.events[0], { type: 'turn.failed', ...run, problem: { code: 'harness-error', detail: 'boom' } });
    for (const event of ['run.cancelled', 'run.interrupted']) {
      assert.deepEqual(mapHermesEvent({ event }, run), { events: [{ type: 'turn.aborted', ...run }], terminal: 'aborted' });
    }
    assert.deepEqual(mapHermesEvent({ event: 'reasoning.delta', delta: 'x' }, run), { events: [] });
  });

  it('reads history without harness-internal rows', () => {
    const body = fixture('hermes', 'messages')[0]!.messages;
    assert.ok(body.data.some((m: any) => m.role === 'session_meta'), 'the fixture has the row to drop');
    const messages = hermesMessages(body);
    assert.ok(messages.length > 0);
    assert.ok(messages.every((m) => ['user', 'assistant', 'tool'].includes(m.role)));
    assert.ok(messages.some((m) => m.role === 'tool' && m.toolName === 'read_file'));
  });

  it('finds the session row in either answer shape', () => {
    const row = { id: 'api_1', source: 'api_server', api_call_count: 3 };
    assert.equal(hermesSessionRow({ object: 'hermes.session', session: row }, 'api_1'), row);
    assert.equal(hermesSessionRow({ object: 'list', data: [{ id: 'x' }, row] }, 'api_1'), row);
    assert.equal(hermesSessionRow({ session: row }, 'api_2'), null);
    assert.equal(hermesSessionRow(null, 'api_1'), null);
  });

  it('reads the API key from the harness .env', () => {
    assert.equal(hermesApiKey('A=1\nAPI_SERVER_KEY=abc123\n'), 'abc123');
    assert.equal(hermesApiKey('export API_SERVER_KEY="q u"\n'), 'q u');
    assert.equal(hermesApiKey('API_SERVER_KEY=\n'), null);
    assert.equal(hermesApiKey('OTHER=1\n'), null);
  });
});
