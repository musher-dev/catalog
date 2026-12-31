import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  MAX_BATCH_BYTES, MAX_SSE_BUFFER, RELAY_COMMANDS_PATH, RELAY_EVENTS_PATH, Relay, SHORTENED, sseFrames, supersededWaitMs,
  type Command,
} from '../src/bridge.ts';
import { assertValid } from './helpers.ts';

const ORIGIN = 'https://relay.example.test/hosted-agent-bridge/v1';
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
const status = (n: number) => new Response(null, { status: n });
const posted = (calls: Call[]) => calls.map((c) => JSON.parse(String(c.init.body)).events.map((e: any) => e.seq));
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const stop = (relay: Relay) => clearTimeout((relay as any).timer);

/** Collects what the bridge logs while `fn` runs. */
async function logged(fn: () => Promise<unknown>): Promise<string> {
  const write = process.stderr.write;
  let out = '';
  process.stderr.write = ((chunk: string) => { out += chunk; return true; }) as typeof process.stderr.write;
  try {
    await fn();
  } finally {
    process.stderr.write = write;
  }
  return out;
}

/** A relay whose command stream sleeps are recorded instead of waited. */
function streamRelay(answers: (Response | (() => Response))[]) {
  const { fetcher, calls } = fakeFetch(answers);
  const relay = new Relay(ORIGIN, 'k', 'openclaw', fetcher);
  const delays: number[] = [];
  relay.sleep = async (ms) => { delays.push(ms); };
  return { relay, calls, delays };
}

describe('harnesses/chat-bridge relay', () => {
  it('posts batches under the relay base only, with the key, no redirects, and a contract-shaped body', async () => {
    const { fetcher, calls } = fakeFetch([new Response(null, { status: 202 })]);
    const relay = new Relay(ORIGIN, 'secret-key', 'openclaw', fetcher);
    relay.emit({ type: 'bridge.status', state: 'connected' });
    relay.emit({ type: 'turn.aborted', threadId: 't', turnId: 'r' });
    await relay.flush();
    assert.equal(calls.length, 1);
    const { url, init } = calls[0]!;
    assert.equal(url, ORIGIN + RELAY_EVENTS_PATH);
    assert.equal(String(url), 'https://relay.example.test/hosted-agent-bridge/v1/events');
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

  it('reads commands from the SSE stream, repeats included, and stops on 410 Gone', async () => {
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
    // A repeat is delivered: the CommandWindow answers it with its first result.
    assert.deepEqual(got.map((c) => [c.commandId, c.type]), [[a, 'thread.list'], [a, 'thread.list'], [b, 'thread.create']]);
    assert.equal(connects, 1);
    assert.equal(calls[0]!.url, `${ORIGIN}${RELAY_COMMANDS_PATH}?instance=${relay.instance}`);
    const headers = calls[0]!.init.headers as Record<string, string>;
    assert.equal(headers.accept, 'text/event-stream');
    assert.equal(headers['x-musher-bridge-instance'], undefined, 'the instance goes in the query, not a header');
    assert.equal(calls[0]!.init.redirect, 'error');
  });

  it('halves a batch the relay refuses as too large, then goes back to full batches', async () => {
    const { fetcher, calls } = fakeFetch([status(413), status(202), status(413), status(202), status(202), status(202)]);
    const relay = new Relay(ORIGIN, 'k', 'hermes', fetcher);
    for (let i = 0; i < Relay.MAX_BATCH; i++) relay.emit({ type: 'turn.aborted', threadId: 't', turnId: String(i) });
    while ((relay as any).outbox.length) assert.equal(await relay.flush(), (relay as any).outbox.length ? 0 : -1);
    assert.deepEqual(posted(calls).map((b) => b.length), [100, 50, 50, 25, 25]);
    assert.deepEqual([1, 3, 4].flatMap((i) => posted(calls)[i]!), range(1, 100), 'every event delivered once, in order');
    for (let i = 0; i < Relay.MAX_BATCH + 1; i++) relay.emit({ type: 'turn.aborted', threadId: 't', turnId: String(i) });
    await relay.flush();
    assert.equal(posted(calls).at(-1)!.length, Relay.MAX_BATCH, 'the split ends once the refused range is through');
    stop(relay);
  });

  it('drops a single event still too large, logging only its type and seq, and goes on', async () => {
    const { fetcher, calls } = fakeFetch([status(413), status(413), status(202)]);
    const relay = new Relay(ORIGIN, 'k', 'hermes', fetcher);
    relay.emit({ type: 'message.delta', threadId: 't', turnId: 'r', text: 'SECRET-TEXT' });
    relay.emit({ type: 'turn.aborted', threadId: 't', turnId: 'r' });
    const log = await logged(async () => { while ((relay as any).outbox.length) await relay.flush(); });
    assert.deepEqual(posted(calls), [[1, 2], [1], [2]]);
    assert.match(log, /seq 1 \(message\.delta\) as too large \(413\); dropped it/);
    assert.doesNotMatch(log, /SECRET-TEXT/);
    stop(relay);
  });

  for (const refused of [400, 422]) {
    it(`drops a batch the relay rejects with ${refused}, logging only the count and seq range`, async () => {
      const { fetcher, calls } = fakeFetch([status(refused), status(202)]);
      const relay = new Relay(ORIGIN, 'k', 'openclaw', fetcher);
      for (let i = 0; i < 3; i++) relay.emit({ type: 'message.delta', threadId: 't', turnId: 'r', text: 'SECRET-TEXT' });
      const log = await logged(() => relay.flush());
      assert.equal((relay as any).outbox.length, 0);
      assert.match(log, new RegExp(`rejected 3 events, seq 1-3 \\(${refused}\\); dropped them`));
      assert.doesNotMatch(log, /SECRET-TEXT/);
      relay.emit({ type: 'turn.aborted', threadId: 't', turnId: 'r' });
      await relay.flush();
      assert.deepEqual(posted(calls), [[1, 2, 3], [4]], 'later events are not blocked');
      stop(relay);
    });
  }

  it('backs off exponentially on 5xx and network failures, to 60 s, and resets on success', async () => {
    const answers: (Response | (() => Response))[] = [status(500), status(503), () => { throw new TypeError('fetch failed'); }];
    for (let i = 0; i < 6; i++) answers.push(status(502));
    answers.push(status(202), status(500), status(401));
    const { fetcher } = fakeFetch(answers);
    const relay = new Relay(ORIGIN, 'k', 'openclaw', fetcher);
    relay.emit({ type: 'turn.aborted', threadId: 't', turnId: 'r' });
    const waits: number[] = [];
    await logged(async () => { for (let i = 0; i < 9; i++) waits.push(await relay.flush()); });
    const nominal = [2, 4, 8, 16, 32, 60, 60, 60, 60].map((s) => s * 1000);
    waits.forEach((w, i) => assert.ok(w >= nominal[i]! * 0.8 && w <= nominal[i]! * 1.2, `wait ${i} was ${w}`));
    assert.equal(await relay.flush(), -1, 'delivered');
    relay.emit({ type: 'turn.aborted', threadId: 't', turnId: 'r' });
    const after = await logged(async () => waits.push(await relay.flush()));
    assert.ok(waits.at(-1)! <= 2_400, 'success reset the back-off');
    assert.match(after, /\(500\); retrying/);
    assert.equal(await logged(() => relay.flush()).then(() => (relay as any).failures), 1, '401 does not grow it');
    stop(relay);
  });

  it('waits 60 s after 401 or 403', async () => {
    const { fetcher } = fakeFetch([status(401), status(403)]);
    const relay = new Relay(ORIGIN, 'k', 'openclaw', fetcher);
    relay.emit({ type: 'turn.aborted', threadId: 't', turnId: 'r' });
    await logged(async () => {
      assert.equal(await relay.flush(), 60_000);
      assert.equal(await relay.flush(), 60_000);
    });
    stop(relay);
  });

  it('never sheds a command.result or a turn\'s end, even when nothing else is left to shed', () => {
    const relay = new Relay(ORIGIN, 'k', 'hermes', fakeFetch([]).fetcher);
    relay.emit({ type: 'command.result', commandId: 'c', ok: true, result: {} });
    relay.emit({ type: 'turn.failed', threadId: 't', turnId: 'r', problem: { code: 'harness-error', detail: 'x' } });
    for (let i = 0; i < Relay.MAX_OUTBOX; i++) relay.emit({ type: 'tool.started', threadId: 't', turnId: 'r', toolCallId: 'x', name: 'n' });
    let outbox: any[] = (relay as any).outbox;
    assert.equal(outbox.length, Relay.MAX_OUTBOX);
    assert.deepEqual(outbox.slice(0, 2).map((e) => e.type), ['command.result', 'turn.failed']);
    const relay2 = new Relay(ORIGIN, 'k', 'hermes', fakeFetch([]).fetcher);
    for (let i = 0; i < Relay.MAX_OUTBOX + 5; i++) relay2.emit({ type: 'turn.aborted', threadId: 't', turnId: String(i) });
    outbox = (relay2 as any).outbox;
    assert.equal(outbox.length, Relay.MAX_OUTBOX + 5, 'only protected events: none is shed');
    stop(relay);
    stop(relay2);
  });

  it('does not reset the reconnect back-off for a 200 that closes before any frame', async () => {
    const { relay, calls, delays } = streamRelay([sse([]), sse([]), sse([]), sse(['data: {"partial']), status(410)]);
    await logged(() => relay.commands(() => {}, () => {}));
    assert.equal(calls.length, 5);
    const nominal = [500, 1000, 2000, 4000];
    delays.forEach((d, i) => assert.ok(d >= nominal[i]! * 0.8 && d <= nominal[i]! * 1.2, `delay ${i} was ${d}`));
  });

  it('resets the back-off once a stream sends a frame, a keepalive comment included', async () => {
    const { relay, delays } = streamRelay([sse([]), sse([]), sse([]), sse([': keepalive\n\n']), status(410)]);
    await logged(() => relay.commands(() => {}, () => {}));
    assert.ok(delays[2]! >= 1600, 'still growing before the keepalive');
    assert.ok(delays[3]! <= 600, `reset after the keepalive (${delays[3]})`);
  });

  it('resets the back-off for a stream that lived 30 s, even with no frame', async () => {
    const { relay, delays } = streamRelay([sse([]), sse([]), sse([]), sse([]), status(410)]);
    let reads = 0;
    // Two reads a stream, when it opens and when it closes: the fourth stream closes 30 s after it opened.
    relay.now = () => (++reads === 8 ? Relay.HEALTHY_STREAM_MS : 0);
    await logged(() => relay.commands(() => {}, () => {}));
    assert.ok(delays[2]! >= 1600);
    assert.ok(delays[3]! <= 600, `reset after a long-lived stream (${delays[3]})`);
  });

  it('drops and reopens a command stream that sends over 1 MiB without ending a frame', async () => {
    const a = crypto.randomUUID();
    const big = 'data: ' + 'x'.repeat(MAX_SSE_BUFFER);
    const { relay, calls } = streamRelay([sse([big, `\n\ndata: ${JSON.stringify(command(crypto.randomUUID()))}\n\n`]),
      sse([`data: ${JSON.stringify(command(a))}\n\n`]), status(410)]);
    const got: string[] = [];
    const log = await logged(() => relay.commands((c) => got.push(c.commandId), () => {}));
    assert.equal(calls.length, 3);
    assert.deepEqual(got, [a], 'nothing from the oversized stream');
    assert.match(log, /over 1 MiB without ending a frame; reconnecting/);
  });

  it('stops reading on stream.superseded and stays off for retryAfterSec before connecting again', async () => {
    const a = crypto.randomUUID();
    const late = crypto.randomUUID();
    const { relay, calls, delays } = streamRelay([
      sse([`data: ${JSON.stringify(command(a))}\n\ndata: {"type":"stream.superseded","retryAfterSec":300}\n\n`,
        `data: ${JSON.stringify(command(late))}\n\n`]),
      status(410)]);
    const got: string[] = [];
    const log = await logged(() => relay.commands((c) => got.push(c.commandId), () => {}));
    assert.deepEqual(got, [a], 'nothing after the superseded frame');
    assert.equal(calls.length, 2);
    assert.deepEqual(delays, [300_000]);
    assert.match(log, /a newer command stream replaced this one; connecting again in 300 s/);
  });

  it('bounds the wait stream.superseded asks for', () => {
    assert.equal(supersededWaitMs(300), 300_000);
    assert.equal(supersededWaitMs(undefined), 300_000);
    assert.equal(supersededWaitMs(0), 300_000);
    assert.equal(supersededWaitMs(86_400), 3_600_000);
  });

  it('splits SSE frames across chunks and line endings', () => {
    assert.deepEqual(sseFrames('data: {"a":1}\r\n\r\ndata: x\ndata: y\n\ndata: part'),
      { frames: ['{"a":1}', 'x\ny'], rest: 'data: part', blocks: 2 });
    assert.deepEqual(sseFrames(': comment\n\n'), { frames: [], rest: '', blocks: 1 }, 'a keepalive is a block');
  });
});

/** The relay's own limit: a body over 256 KiB, in bytes, is 413 (platform-api `MAX_BATCH_BYTES`). */
const RELAY_LIMIT = 256 * 1024;

/** A relay that answers as platform-api does, and what it took. */
function sizedRelay(limit = RELAY_LIMIT) {
  const taken: any[] = [];
  const sizes: number[] = [];
  const fetcher = (async (_url: URL | string, init: RequestInit = {}) => {
    const size = Buffer.byteLength(String(init.body));
    sizes.push(size);
    if (size > limit) return status(413);
    const body = JSON.parse(String(init.body));
    assertValid('batch', body);
    taken.push(...body.events);
    return status(204);
  }) as typeof fetch;
  const relay = new Relay(ORIGIN, 'k', 'openclaw', fetcher);
  const drain = () => logged(async () => { while ((relay as any).outbox.length) await relay.flush(); stop(relay); });
  return { relay, taken, sizes, drain };
}

const row = (i: number, text: string) =>
  ({ id: `m${i}`, createdAt: '2026-12-28T00:00:00.000Z', role: 'assistant', text });
const history = (messages: unknown[]) =>
  ({ type: 'command.result', commandId: crypto.randomUUID(), ok: true, result: { messages } });

describe('harnesses/chat-bridge relay, events over the relay\'s 256 KiB', () => {
  it('answers a long history with its newest messages', async () => {
    const { relay, taken, drain } = sizedRelay();
    const sent = history(range(1, 200).map((i) => row(i, `${i} ` + 'x'.repeat(4000))));
    relay.emit(sent);
    await drain();
    assert.equal(taken.length, 1, 'the command has its one answer');
    assert.equal(taken[0].commandId, sent.commandId);
    assert.equal(taken[0].ok, true);
    const ids = taken[0].result.messages.map((m: any) => m.id);
    assert.deepEqual(ids, range(201 - ids.length, 200).map((i) => `m${i}`), 'the newest, in order, with no gap');
    assert.ok(taken[0].result.messages[0].text.endsWith(SHORTENED), 'the oldest one kept fills the room left');
    assert.ok(taken[0].result.messages.slice(1).every((m: any) => !m.text.includes(SHORTENED)));
  });

  it('counts bytes, not characters, and never cuts a character in half', async () => {
    for (const text of ['é'.repeat(200_000), '😀'.repeat(100_000), 'a' + '😀'.repeat(100_000), '"\\\n'.repeat(60_000)]) {
      const { relay, taken, sizes, drain } = sizedRelay();
      relay.emit(history([row(1, 'older'), row(2, text)]));
      await drain();
      assert.equal(taken[0].ok, true);
      assert.deepEqual(taken[0].result.messages.map((m: any) => m.id), ['m2']);
      const got: string = taken[0].result.messages[0].text;
      assert.ok(Buffer.from(got).toString() === got && got.endsWith(SHORTENED) && text.startsWith(got.slice(0, -SHORTENED.length)));
      assert.ok(sizes.length === 1 && sizes[0]! > MAX_BATCH_BYTES - 16, `sent ${sizes}`);
    }
  });

  it('fills the body when an old message is the large one, so the relay still marks the page truncated', async () => {
    // The relay says `truncated` only when it cuts a page itself, to 64 KiB. A page cut to its small new rows would
    // pass for the whole history.
    const { relay, taken, sizes, drain } = sizedRelay();
    relay.emit(history([row(1, 'first'), row(2, 'x'.repeat(300_000)), row(3, 'last')]));
    await drain();
    assert.deepEqual(taken[0].result.messages.map((m: any) => m.id), ['m2', 'm3']);
    assert.equal(taken[0].result.messages[1].text, 'last');
    assert.ok(sizes[0]! > 200 * 1024);
  });

  it('leaves an event that fits exactly as it is', async () => {
    const { relay, taken, drain } = sizedRelay();
    const sent = history([row(1, 'x'.repeat(200_000)), row(2, 'y')]);
    assert.equal(await logged(async () => relay.emit(sent)), '', 'nothing to log');
    await drain();
    assert.deepEqual(taken[0].result, sent.result);
  });

  it('keeps the newest threads of a list too long to send', async () => {
    const { relay, taken, drain } = sizedRelay();
    relay.emit({ type: 'command.result', commandId: crypto.randomUUID(), ok: true, result: { threads: range(1, 200)
      .map((i) => ({ id: `t${i}`, title: '題'.repeat(1000), createdAt: null, updatedAt: null })) } });
    await drain();
    const ids = taken[0].result.threads.map((t: any) => t.id);
    assert.ok(ids.length > 50 && ids.length < 200);
    assert.deepEqual(ids, range(1, ids.length).map((i) => `t${i}`));
  });

  it('shortens a reply too long to send, so the turn still ends', async () => {
    const { relay, taken, drain } = sizedRelay();
    const usage = { inputTokens: 1, outputTokens: 2, cacheReadTokens: null, cacheWriteTokens: null, modelCalls: 1 };
    const log = await logged(async () => {
      relay.emit({ type: 'turn.completed', threadId: 't', turnId: 'r', text: 'z'.repeat(400_000), usage });
    });
    await drain();
    assert.equal(taken[0].type, 'turn.completed');
    assert.ok(taken[0].text.startsWith('zzz') && taken[0].text.endsWith(SHORTENED));
    assert.deepEqual(taken[0].usage, usage);
    assert.match(log, /seq 1 \(turn\.completed\) is over the relay's 256 KiB; shortened it/);
    assert.doesNotMatch(log, /zzz/);
  });

  it('answers that the command failed when no cut makes its result fit', async () => {
    const { relay, taken, drain } = sizedRelay();
    const commandId = crypto.randomUUID();
    relay.emit({ type: 'command.result', commandId, ok: true, result: { turnId: 'x'.repeat(300_000) } });
    await drain();
    assert.deepEqual(taken.map((e) => [e.commandId, e.ok, e.error.code]), [[commandId, false, 'harness-error']]);
  });

  it('answers that the command failed when the relay refuses even a result that should fit', async () => {
    const { relay, taken, drain } = sizedRelay(1000); // something in between with a lower limit
    const sent = history([row(1, 'x'.repeat(5000))]);
    relay.emit(sent);
    relay.emit({ type: 'turn.aborted', threadId: 't', turnId: 'r' });
    await drain();
    assert.deepEqual(taken.map((e) => [e.seq, e.type]), [[1, 'command.result'], [2, 'turn.aborted']]);
    assert.equal(taken[0].commandId, sent.commandId);
    assert.equal(taken[0].error.code, 'harness-error');
  });
});
