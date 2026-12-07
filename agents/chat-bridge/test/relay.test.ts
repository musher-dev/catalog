import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { RELAY_COMMANDS_PATH, RELAY_EVENTS_PATH, Relay, sseFrames, type Command } from '../src/bridge.ts';
import { assertValid } from './helpers.ts';

const ORIGIN = 'https://relay.example.test';
type Call = { url: string; init: RequestInit };

function fakeFetch(answers: (Response | (() => Response))[]) {
  const calls: Call[] = [];
  const fetcher = (async (url: URL | string, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    const next = answers.shift();
    if (!next) throw new Error('no more answers');
    return typeof next === 'function' ? next() : next;
  }) as typeof fetch;
  return { fetcher, calls };
}

function sse(chunks: string[]): Response {
  const enc = new TextEncoder();
  return new Response(new ReadableStream({ start(c) { for (const ch of chunks) c.enqueue(enc.encode(ch)); c.close(); } }),
    { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

const command = (commandId: string, type = 'thread.list'): Command => ({ commandId, type });

describe('agents/chat-bridge relay', () => {
  it('posts batches to the relay origin only, with the key, no redirects, and a contract-shaped body', async () => {
    const { fetcher, calls } = fakeFetch([new Response(null, { status: 202 })]);
    const relay = new Relay(ORIGIN, 'secret-key', 'openclaw', fetcher);
    relay.emit({ type: 'bridge.status', state: 'connected' });
    relay.emit({ type: 'turn.aborted', threadId: 't', turnId: 'r' });
    await relay.flush();
    assert.equal(calls.length, 1);
    const { url, init } = calls[0]!;
    assert.equal(url, ORIGIN + RELAY_EVENTS_PATH);
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.equal((init.headers as Record<string, string>).authorization, 'Bearer secret-key');
    const body = JSON.parse(String(init.body));
    assertValid('batch', body);
    assert.deepEqual(body.events.map((e: any) => e.seq), [1, 2]);
    assert.equal(body.harness, 'openclaw');
  });

  it('keeps events the relay refused and resends them with the same sequence numbers', async () => {
    const { fetcher, calls } = fakeFetch([new Response(null, { status: 500 }), new Response(null, { status: 409 })]);
    const relay = new Relay(ORIGIN, 'k', 'hermes', fetcher);
    relay.emit({ type: 'turn.aborted', threadId: 't', turnId: 'r' });
    await relay.flush();
    await relay.flush();
    const seqs = calls.map((c) => JSON.parse(String(c.init.body)).events.map((e: any) => e.seq));
    assert.deepEqual(seqs, [[1], [1]]);
    assert.equal((relay as any).outbox.length, 0, '409 means the relay already holds them');
  });

  it('sheds streamed text first when the relay is unreachable for long', () => {
    const relay = new Relay(ORIGIN, 'k', 'hermes', fakeFetch([]).fetcher);
    relay.emit({ type: 'turn.started', threadId: 't', turnId: 'r', commandId: crypto.randomUUID() });
    for (let i = 0; i < Relay.MAX_OUTBOX + 10; i++) relay.emit({ type: 'message.delta', threadId: 't', turnId: 'r', text: 'x' });
    relay.emit({ type: 'turn.completed', threadId: 't', turnId: 'r', text: 'all of it', usage: null });
    const outbox: any[] = (relay as any).outbox;
    assert.equal(outbox.length, Relay.MAX_OUTBOX);
    assert.equal(outbox[0].type, 'turn.started');
    assert.equal(outbox.at(-1).type, 'turn.completed');
    clearTimeout((relay as any).timer);
  });

  it('reads commands from the SSE stream, once each, and stops on 410 Gone', async () => {
    const a = crypto.randomUUID();
    const b = crypto.randomUUID();
    const { fetcher, calls } = fakeFetch([
      sse([': keepalive\r\n\r\n', `data: ${JSON.stringify(command(a))}\n`, '\n', 'data: not json\n\n',
        `data: ${JSON.stringify(command(a))}\n\nid: 2\ndata: ${JSON.stringify(command(b, 'thread.create'))}\n\n`]),
      new Response(null, { status: 410 }),
    ]);
    const relay = new Relay(ORIGIN, 'k', 'openclaw', fetcher);
    const got: Command[] = [];
    let connects = 0;
    await relay.commands((c) => got.push(c), () => connects++);
    assert.deepEqual(got.map((c) => [c.commandId, c.type]), [[a, 'thread.list'], [b, 'thread.create']]);
    assert.equal(connects, 1);
    assert.equal(calls[0]!.url, ORIGIN + RELAY_COMMANDS_PATH);
    assert.equal((calls[0]!.init.headers as Record<string, string>).accept, 'text/event-stream');
    assert.equal(calls[0]!.init.redirect, 'error');
  });

  it('splits SSE frames across chunks and line endings', () => {
    assert.deepEqual(sseFrames('data: {"a":1}\r\n\r\ndata: x\ndata: y\n\ndata: part'), { frames: ['{"a":1}', 'x\ny'], rest: 'data: part' });
    assert.deepEqual(sseFrames(': comment\n\n'), { frames: [], rest: '' });
  });
});
