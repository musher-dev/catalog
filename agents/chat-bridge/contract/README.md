# Chat bridge wire contract (version 1)

This is what passes between the chat bridge, inside a hosted agent's container, and platform-api's relay.
[`chat-bridge.schema.json`](chat-bridge.schema.json) is its machine-readable form, and the bridge's tests
validate everything it emits against it.

> [!IMPORTANT]
> **The source is platform-api's
> [`contracts/chat-bridge/`](https://github.com/musher-dev/platform-api/tree/main/platform-api/contracts/chat-bridge),
> exported from the relay's own models.** Where the two differ, that one decides. This copy is kept by hand so
> the bridge's tests need no network. It is not a declared dependency, because platform-api already depends on
> this repository and the two would form a cycle.

## Shape

The bridge opens no port. It dials out over HTTPS to the relay's base URL, `MUSHER_CHAT_RELAY_URL`
(`https://<api>/hosted-agent-bridge/v1`), and nowhere else. It appends `/commands` and `/events` to it:

```text
bridge ── GET  /hosted-agent-bridge/v1/commands  (SSE, held open) ──▶ relay   commands come down
bridge ── POST /hosted-agent-bridge/v1/events    (JSON batches)   ──▶ relay   events go up
```

These are two HTTP flows, not one WebSocket, because platform-api serves no WebSockets. They sit on an API
surface of their own, `/hosted-agent-bridge/v1`, not under `/v1`: platform-api binds each key audience to
one surface, and these routes take only the `agent-chat` audience.

## Authentication

- Every request carries `Authorization: Bearer <agent-chat key>`.
  - The key is the component's `chatKey` input, which the bridge reads as `MUSHER_CHAT_KEY`.
  - Its audience is `agent-chat`, and it is bound to one deployment node.
  - A key from another audience is refused.
- The relay derives the agent from the key alone. No request names a deployment, and the bridge can act
  only as its own agent.
- Answer `401` for a missing or unknown key, and `403` for a key from another audience or a revoked one.
  The bridge then waits at least 60 s before it tries again, so a bad key cannot make it spin.
- Answer `410 Gone` on the command stream when chat is off for this agent. The bridge then exits, and its
  restart loop stops with it. It starts again the next time the container boots.
- The bridge follows no redirects.

## `GET /hosted-agent-bridge/v1/commands`

- **Response:** `200`, `Content-Type: text/event-stream`.
- **Frames:** each command is one frame, `data: <Command JSON>\n\n`.
- **Keepalive:** send a comment line (`: keepalive`) at least every 15 s. After 75 s with no byte, the
  bridge treats the stream as dead and reconnects.
- **Frame size:** a frame must end within 1 MiB. A stream that sends more without ending a frame is
  dropped and reopened.
- **One stream per agent:** the bridge names its instance in the query, `GET /commands?instance=<instance>`.
  A newer stream of the same agent ends every older one with a last frame
  `{"type": "stream.superseded", "retryAfterSec": 300}`, which has no `commandId`. The bridge then stops reading
  and connects again only after `retryAfterSec` (300 s if absent, at most an hour), so two live bridges of one
  agent do not take turns replacing each other.
- **Delivery is at least once.** A member's retried `message.send` comes again under the same `commandId`. For
  600 s after it first sees an id, the bridge answers each further delivery with the first delivery's
  `command.result`, without running the command again. It does not keep a `harness-unavailable` result, since
  nothing ran. A `message.send` repeated under an id with another message (SHA-256 of `threadId`, a newline and
  the text: the relay's `digest`) runs nothing and is answered `command-reused`. `message.send` is also
  idempotent in both harnesses: OpenClaw's `idempotencyKey` and Hermes' `Idempotency-Key` are both the
  `commandId`.
- **Queueing:** deliver a command queued while no stream was open when the stream connects. Fail it if it
  is older than about 30 s.
- **Reconnects:** the bridge reconnects after a back-off of 0.5 s, doubling to a 30 s cap, with ±20%
  jitter. The back-off starts over only after a stream has sent one whole frame (a keepalive comment
  counts) or has lived 30 s. A `200` that closes at once therefore keeps backing off. Send the first
  keepalive as soon as the stream opens.

### Commands

Every command gets exactly one `command.result` event, success or not.

| `type` | Fields | `command.result.result` |
| --- | --- | --- |
| `thread.create` | (none) | `{ thread: { id } }` |
| `thread.list` | (none) | `{ threads: [{ id, title, createdAt, updatedAt }] }`, the bridge's own threads only, with the harness's own session times |
| `thread.messages` | `threadId` | `{ messages: [{ id, createdAt, role: user\|assistant\|tool, text, toolName?, origin?, note? }] }`, without harness-internal rows; `id` and `createdAt` are the harness's own |
| `message.send` | `threadId`, `text` | `{ turnId }`, after the harness has accepted the turn |
| `turn.abort` | `threadId`, `turnId` | `{}` |
| `approval.resolve` | `approvalId`, `choice` (`once`, `always` or `deny`) | `{}`. `not-found` unless the approval was raised in one of the bridge's own threads |

Threads and messages carry the harness's own ids and times, so the relay can serve Pelorus's `ChatThread`
and `ChatMessage` (pelorus#797) without storing anything:

- **Threads:** `createdAt` is the session's creation time (OpenClaw `createdAt`, Hermes `started_at`), and
  `updatedAt` its last activity (OpenClaw `updatedAt`, Hermes `last_active`), which the relay serves as
  `lastMessageAt`.
- **Messages:** `id` is OpenClaw's message id or Hermes's row number, and `createdAt` the row's timestamp.
  The relay fills `threadId` from the command and folds a `tool` row into the assistant message before it.
- Either is null only when a harness row lacks it. The recorded frames and the smoke test have none.
- **Who wrote a user row:** `origin` is `member` for the member's own message and `harness` for a turn the
  harness wrote itself and recorded as a user row, such as OpenClaw's restart-recovery turn
  (`[System] Your previous turn was interrupted…`). `note` names a harness row's kind: `restart_recovery` for
  that turn, otherwise the harness's own name for it (OpenClaw's `provenance.sourceTool`), or null. A row
  without `origin`, as an older bridge sends, is the member's. OpenClaw marks these rows with
  `provenance.kind` `internal_system` or `inter_session`; Hermes v0.23.3 writes the same `display_kind` on the
  bridge's own runs as on the turns it injects, so every Hermes user row is `member`.

An error result names one of these codes:

| `error.code` | Meaning |
| --- | --- |
| `harness-unavailable` | The harness is still starting, or has stopped |
| `harness-error` | The harness refused the command or failed it |
| `not-found` | No such thread or approval belongs to this bridge |
| `invalid-command` | The command is malformed |
| `unsupported` | The bridge does not know this command type |
| `command-reused` | The `commandId` was already used, within 600 s, for another message |

## `POST /hosted-agent-bridge/v1/events`

- **Body:** `{ instance, harness, bridgeVersion, events: [...] }`, with 1 to 100 events. A body is at
  most 256 KiB, counted in bytes.
- **An event too large for a body of its own** is cut before it is sent. The text of a reply (`message.delta`,
  `message.snapshot`, `turn.completed`) is shortened, and ends in `… [shortened: too long to send in full]`.
  - **`thread.messages`:** the oldest messages are left out, and the oldest one kept is shortened to fill the body.
    The body is filled on purpose. The relay cuts any page to its own 64 KiB frame, and tells the member it is
    `truncated` only when it does. The bridge has no field to say so itself.
  - **`thread.list`:** the oldest threads are left out.
  - **Any other `command.result`** is sent as failed, with `harness-error`.
- **`instance`:** a UUID that is new each time the bridge process starts.
- **`seq`:** counts from 1 within an instance and only rises. It has gaps where the bridge dropped
  events (below), so a gap is not a lost batch to wait for.
- **Success:** answer `2xx` once the whole batch is stored.
- **Other answers:**

  | Status | What the bridge does |
  | --- | --- |
  | `413` | Halves the batch and resends, down to one event. One event still refused is dropped, and the bridge logs its `type` and `seq`. A `command.result` is instead sent again as failed (`harness-error`), under the same `seq`, so the command still gets its answer. |
  | `400`, `422` | Drops the batch and logs its count and `seq` range. Resending it would block every later event. |
  | `401`, `403` | Resends after 60 s. |
  | anything else, or no answer | Resends after a back-off of 2 s, doubling to 60 s, with ±20% jitter. A delivered batch resets it. |

  Reserve `400` and `422` for a batch that can never be stored: an answer the bridge should retry is a
  `5xx`.
- **Duplicates:** store events idempotently by `(instance, seq)`. A batch the relay already holds is
  answered `2xx` (or `409`), and the bridge treats both as delivered.
- **Overflow:** when the relay is unreachable for long, the bridge drops the oldest `message.delta` and
  `message.snapshot` events first, beyond 2,000 waiting. `turn.completed.text` makes up for them. When
  none is left, it drops the oldest other event, but never a `command.result`, `turn.completed`,
  `turn.failed` or `turn.aborted`.
- **New instance:** a turn still open under an older instance will never complete. When a new instance
  first posts, fail those turns as `bridge-restarted` toward the console.

### Events

Every event carries `seq`, `at` and `type`. Thread and turn ids are the harness's own and opaque.

| `type` | Fields | Notes |
| --- | --- | --- |
| `bridge.status` | `state`: `connected` or `harness-unavailable` | Sent on every stream connect and whenever it changes. It describes the harness, not the relay link. |
| `command.result` | `commandId`, `ok`, then `result` or `error` | One for each command |
| `turn.started` | `threadId`, `turnId`, `commandId` | `commandId` links the turn to the member's send |
| `message.delta` | `threadId`, `turnId`, `text` | Appends text |
| `message.snapshot` | `threadId`, `turnId`, `text` | Replaces the streamed text so far. Empty snapshots are never sent. |
| `tool.started` | `threadId`, `turnId`, `toolCallId`, `name`, `summary?` | |
| `tool.completed` | `threadId`, `turnId`, `toolCallId`, `name`, `status`: `ok` or `error` | |
| `approval.requested` | `threadId`, `turnId`, `approvalId`, `kind`: `command` or `plugin`, `summary`, `choices`, `expiresAt` | `choices` lists only what the harness offers for this request |
| `approval.settled` | `threadId`, `turnId`, `approvalId`, `choice` (`null` if the harness does not say) | Answered from anywhere, or timed out |
| `turn.completed` | `threadId`, `turnId`, `text`, `usage` | **`text` is authoritative.** The console replaces its streamed buffer with it. |
| `turn.failed` | `threadId`, `turnId`, `problem` | |
| `turn.aborted` | `threadId`, `turnId` | |

`usage` is `{ inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, modelCalls }`, or `null`, and any
member may be `null`.

- **What it counts:** the sum of the turn's own model calls. A turn with a tool call is two calls.
- **What it leaves out:** the harness's utility calls, which the bridge cannot see:
  - session titles;
  - OpenClaw's activity recaps;
  - Hermes' approval reviewer.

  The gateway's own usage stays the figure that money is computed from.
- **Where each harness's figure comes from:**
  - **OpenClaw:** the assistant rows its `chat.history` records for the run.
  - **Hermes:** `inputTokens` and `outputTokens` from `run.completed`, and the cache counts as the change in
    its session row across the turn. `modelCalls` is `null`, because Hermes does not report it.

## Versioning

- **Additive changes** keep version 1: a new event type, or a new optional field. The relay ignores event
  types it does not know, and the bridge ignores command fields it does not know.
- **Anything else is version 2,** with a new path prefix.
- **`bridgeVersion` in each batch** tells the relay which bridge it is talking to.
