import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';

import { CommandWindow, messageDigest, type Command, type Draft } from '../src/bridge.ts';
import { assertValid } from './helpers.ts';

function send(commandId: string, text = 'hello', threadId = 't1'): Command {
  return { commandId, type: 'message.send', threadId, text };
}

function counted(result: (c: Command) => Draft) {
  let runs = 0;
  return {
    get runs() { return runs; },
    exec: (c: Command) => () => { runs++; return Promise.resolve(result(c)); },
  };
}

const ok = (c: Command): Draft => ({ type: 'command.result', commandId: c.commandId, ok: true, result: { turnId: 'turn-1' } });

describe('harnesses/chat-bridge command window', () => {
  it('answers a repeated commandId with the first result, without running it again', async () => {
    const w = new CommandWindow();
    const h = counted(ok);
    const id = crypto.randomUUID();
    const first = await w.run(send(id), h.exec(send(id)));
    const again = await w.run(send(id), h.exec(send(id)));
    assert.equal(h.runs, 1);
    assert.deepEqual(again, first);
  });

  it('answers a repeat that arrives while the first is still running with the same result', async () => {
    const w = new CommandWindow();
    let release!: () => void;
    let runs = 0;
    const id = crypto.randomUUID();
    const exec = () => { runs++; return new Promise<Draft>((r) => { release = () => r(ok(send(id))); }); };
    const a = w.run(send(id), exec);
    const b = w.run(send(id), exec);
    release();
    assert.deepEqual(await b, await a);
    assert.equal(runs, 1);
  });

  it('refuses a commandId reused for another message with command-reused, running nothing', async () => {
    const w = new CommandWindow();
    const h = counted(ok);
    const id = crypto.randomUUID();
    await w.run(send(id, 'hello'), h.exec(send(id)));
    const reused = await w.run(send(id, 'something else'), h.exec(send(id)));
    assert.equal(h.runs, 1);
    assert.equal(reused.ok, false);
    assert.equal((reused.error as { code: string }).code, 'command-reused');
    assertValid('event', { ...reused, seq: 1, at: new Date().toISOString() });
  });

  it('forgets an id after the 600 s window, so a later delivery runs', async () => {
    const w = new CommandWindow();
    let now = 1_000_000;
    w.now = () => now;
    const h = counted(ok);
    const id = crypto.randomUUID();
    await w.run(send(id), h.exec(send(id)));
    now += CommandWindow.COMMAND_ID_WINDOW_MS - 1;
    await w.run(send(id), h.exec(send(id)));
    assert.equal(h.runs, 1);
    now += 2;
    await w.run({ commandId: crypto.randomUUID(), type: 'thread.list' }, h.exec(send(id))); // prunes
    await w.run(send(id), h.exec(send(id)));
    assert.equal(h.runs, 3);
  });

  it('keeps no harness-unavailable result: nothing ran, so the retry runs', async () => {
    const w = new CommandWindow();
    let up = false;
    let runs = 0;
    const id = crypto.randomUUID();
    const exec = () => {
      runs++;
      return Promise.resolve<Draft>(up ? ok(send(id))
        : { type: 'command.result', commandId: id, ok: false, error: { code: 'harness-unavailable', detail: 'not ready' } });
    };
    assert.equal((await w.run(send(id), exec)).ok, false);
    up = true;
    assert.equal((await w.run(send(id), exec)).ok, true);
    assert.equal(runs, 2);
  });

  it('digests a message as SHA-256 hex of threadId, a newline and the text', () => {
    assert.equal(messageDigest('t1', 'hello'), crypto.createHash('sha256').update('t1\nhello').digest('hex'));
  });
});
