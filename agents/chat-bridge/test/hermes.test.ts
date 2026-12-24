import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  HermesAdapter, MAX_SSE_BUFFER, hermesApiKey, hermesCompleted, hermesMessages, hermesSessionRow, hermesThread, mapHermesEvent,
  type Config, type Draft,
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

/** Follows one run whose event stream sends `chunks` and then stays open until it is aborted. */
async function follow(chunks: string[]): Promise<Draft[]> {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-bridge-hermes-'));
  fs.writeFileSync(path.join(home, '.env'), 'API_SERVER_KEY=test-key\n');
  const cfg: Config = { harness: 'hermes', relayBase: 'https://r/hosted-agent-bridge/v1', key: 'k', stateDir: home, gatewayPassword: '',
    hermesEnvFile: path.join(home, '.env') };
  const fetcher = (async (_url: URL, init: RequestInit) => new Response(new ReadableStream({
    start(c) {
      for (const ch of chunks) c.enqueue(new TextEncoder().encode(ch));
      init.signal?.addEventListener('abort', () => c.error(init.signal!.reason));
    },
  }), { status: 200 })) as typeof fetch;
  const emitted: Draft[] = [];
  await (new HermesAdapter(cfg, (d) => emitted.push(d), fetcher) as any).follow({ threadId: 's', turnId: 'r' }, null);
  return emitted;
}

/** A Hermes API whose runs have the given states; records every call that changes something. */
function hermes(home: string, runs: Record<string, any>) {
  const calls: string[] = [];
  let n = 0;
  const cfg: Config = { harness: 'hermes', relayBase: 'https://r/hosted-agent-bridge/v1', key: 'k',
    stateDir: path.join(home, 'musher-chat-bridge'), gatewayPassword: '', hermesEnvFile: path.join(home, '.env') };
  const fetcher = (async (url: URL, init: RequestInit) => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    const [, id, action] = /^\/v1\/runs\/([^/]+)(?:\/(.+))?$/.exec(url.pathname) ?? [];
    if (url.pathname.startsWith('/api/sessions/')) {
      return json({ session: { id: url.pathname.split('/').at(-1), source: 'api_server' } });
    }
    if (url.pathname === '/v1/runs') {
      calls.push('send');
      return json({ run_id: `new-${++n}` });
    }
    if (action === 'events') return new Response(null, { status: 503 }); // the stream dies: the run stays open
    if (init.method === 'GET') return runs[id!] ? json(runs[id!]) : json({}, 404);
    calls.push(`${action} ${id} ${init.body}`);
    return json({});
  }) as typeof fetch;
  return { calls, runs, adapter: new HermesAdapter(cfg, () => {}, fetcher) };
}

function hermesHome(): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-bridge-hermes-'));
  fs.writeFileSync(path.join(home, '.env'), 'API_SERVER_KEY=test-key\n');
  return home;
}

describe('agents/chat-bridge Hermes adapter', () => {
  it('after a restart, cancels queued runs, then discards the lost one, then sends', async () => {
    const home = hermesHome();
    const first = hermes(home, { 'new-1': { status: 'running' } }).adapter;
    await first.send('t', 'a', 'c1');
    await first.send('t', 'b', 'c2');
    // A new bridge: only the file on the volume knows the runs.
    const after = hermes(home, {
      'new-1': { status: 'unknown', admission_id: 'adm', execution_generation: 2 }, 'new-2': { status: 'queued' } });
    await after.adapter.send('t', 'c', 'c3');
    assert.deepEqual(after.calls,
      ['stop new-2 {}', 'resolve-unknown new-1 {"admission_id":"adm","execution_generation":2}', 'send']);
  });

  it('leaves a run queued behind a live one alone, and another thread alone', async () => {
    const home = hermesHome();
    const h = hermes(home, {});
    await h.adapter.send('t', 'a', 'c1');
    await h.adapter.send('t', 'b', 'c2');
    await h.adapter.send('other', 'x', 'c3');
    Object.assign(h.runs, { 'new-1': { status: 'running' }, 'new-2': { status: 'queued' },
      'new-3': { status: 'unknown', admission_id: 'adm', execution_generation: 1 } });
    h.calls.length = 0;
    await h.adapter.send('t', 'c', 'c4');
    assert.deepEqual(h.calls, ['send']);
  });

  it('forgets runs that ended or that Hermes no longer has, and starts from a damaged file', async () => {
    const home = hermesHome();
    const file = path.join(home, 'musher-chat-bridge', 'hermes-runs.json');
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, '[["gone","t"],["do');
    await hermes(home, {}).adapter.send('t', 'a', 'c1');
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), [['new-1', 't']]);
    fs.writeFileSync(file, '[["gone","t"],["done","t"]]');
    await hermes(home, { done: { status: 'completed' } }).adapter.send('t', 'b', 'c2');
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), [['new-1', 't']]);
  });

  it('fails a turn whose event stream goes silent, keepalives aside', async () => {
    const before = HermesAdapter.FOLLOW_IDLE_MS;
    HermesAdapter.FOLLOW_IDLE_MS = 30;
    try {
      const events = await follow([': keepalive\n\n', 'data: {"event":"message.delta","delta":"hi"}\n\n']);
      assert.deepEqual(events.map((e) => e.type), ['message.delta', 'turn.failed']);
      assert.match(events.at(-1)!.problem.detail, /silent/);
    } finally {
      HermesAdapter.FOLLOW_IDLE_MS = before;
    }
  });

  it('fails a turn whose event stream sends over 1 MiB without ending a frame', async () => {
    const events = await follow(['data: ' + 'x'.repeat(MAX_SSE_BUFFER)]);
    assert.deepEqual(events.map((e) => e.type), ['turn.failed']);
    assert.match(events[0]!.problem.detail, /over 1 MiB/);
  });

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

  it("gives each history message the harness's own row number and time, as the contract allows", () => {
    const body = fixture('hermes', 'messages')[0]!.messages;
    const messages = hermesMessages(body);
    const first = body.data[0];
    assert.deepEqual([messages[0]!.id, messages[0]!.createdAt],
      [String(first.id), new Date(first.timestamp * 1000).toISOString()]);
    assert.equal(new Set(messages.map((m) => m.id)).size, messages.length, 'ids are distinct');
    assert.ok(messages.every((m) => m.id && m.createdAt), 'no recorded row lacks either');
    asSent([{ type: 'command.result', commandId: crypto.randomUUID(), ok: true, result: { messages } }]);
  });

  it("lists a thread with the session's own start and last-activity times", () => {
    const row = fixture('hermes', 'run-text').find((r) => r.sessions)!.sessions.data[0];
    const thread = hermesThread(row);
    assert.deepEqual(thread, { id: row.id, title: null, createdAt: new Date(row.started_at * 1000).toISOString(),
      updatedAt: new Date(row.last_active * 1000).toISOString() });
    asSent([{ type: 'command.result', commandId: crypto.randomUUID(), ok: true, result: { threads: [thread] } }]);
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
