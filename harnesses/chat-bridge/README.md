# Chat bridge

The chat bridge lets a member chat with a hosted agent from the Musher console. It runs inside the agent's
container, beside the harness and as the harness's own user. It talks to the harness on loopback only,
turns the harness's events into one contract, and dials **out** to platform-api's relay over HTTPS. It
opens no port.

```text
console ⇄ platform-api relay  ◀── HTTPS, outbound only ──  bridge ── loopback ──▶ OpenClaw gateway (ws :18789)
                                                                      └─ loopback ──▶ Hermes Runs API (http :8642)
```

One item carries this script: `musher-agent-hermes`, behind Musher's Hermes Agent hosted-agent template.
`musher-agent-openclaw` did until its revision 30. Its image now has the bridge, as a command of the musher CLI
([`images/`](../images/README.md)), and OpenClaw agents made before then keep the script. platform-api fills its
two inputs when it commissions a hosted agent (see [Applying it to an item](#applying-it-to-an-item)).

## Layout

| Path | What it is |
| --- | --- |
| [`src/bridge.ts`](src/bridge.ts) | The source: one file that imports nothing outside `node:`. It holds the OpenClaw and Hermes adapters. |
| [`dist/bridge.mjs`](dist/bridge.mjs) | **Generated.** The source with its types erased by Node's own `stripTypeScriptTypes`, plus `await main()`. This is what ships. |
| [`generate.ts`](generate.ts) | Builds `dist/`, inlines the bridge into a component's `command`, and checks that both are current |
| [`contract/`](contract/README.md) | A local copy of the wire contract: relay routes, authentication, and the JSON Schema of commands and events |
| [`test/`](test/) | Unit tests on frames recorded from the real images (`test/fixtures/`), run by `npm test` |
| [`smoke/`](smoke/) | A Docker test against the pinned images, with a stub model and a stub relay: `task bridge:smoke` |

## Delivery: inlined into the component's command

Component spec v2 has no file or sidecar slot. Fetching the bridge at boot would need egress and a host
to fetch it from. Both images already ship Node (24 and 26), so instead `npm run bridge:inline` puts a
launcher into the component's own boot command, just above the final `exec` of the harness:

- **OpenClaw (`sh`):** one line.
  - If both `MUSHER_CHAT_RELAY_URL` and `MUSHER_CHAT_KEY` are set, it starts a background restart loop.
  - The loop runs `node --input-type=module -e "…gunzipSync(…'H4sI…')…" -- openclaw`, which inflates the
    bridge with Node's own zlib and imports it as a `data:` URL.
- **Hermes (`python`):** seven lines that check the same two settings, the key under its Hermes name (see
  [Configuration](#configuration)), then run the same loop with `subprocess.Popen`.

How it behaves:

- **Restarts:** exit 0 (nothing configured, or the relay answered 410 Gone) and exit 78 (misconfigured)
  end the loop. Any other exit restarts the bridge after 5 s.
- **Without the settings:** nothing starts at all, not even a subshell. It costs nothing.
- **Why base64:** the bridge travels as one base64 `data:` URL because a multi-line source would not
  survive OpenClaw's folded (`>-`) script. It also needs no temporary file, no quoting and no `base64`
  tool in the image.
- **Why gzip:** the Musher YAML profile bounds a scalar at 64 KiB, and the whole boot script is one
  scalar. The bridge is about 91 KB in plain base64 and 26 KB gzipped, so each boot script stays under 42 KB.
- **Integrity:** the block carries the source's SHA-256. `npm test` fails if any component carries a copy
  that does not inflate to exactly what `src/bridge.ts` builds to. It compares the inflated source, not
  the compressed bytes, so another zlib producing other bytes is not reported as stale.

## Configuration

The bridge reads only the environment. It never logs or echoes either Musher value.

| Variable | From | Meaning |
| --- | --- | --- |
| `MUSHER_CHAT_RELAY_URL` | a new optional input | The relay's base URL, `https://<api>/hosted-agent-bridge/v1`. It must be `https://` with a path and no credentials, query or fragment; the bridge appends `/commands` and `/events`. |
| `MUSHER_CHAT_KEY` | a new optional, sensitive input | The `agent-chat` key the relay issued for this node. In a Hermes component the input sets `HERMES_CUSTOM_MUSHER_CHAT_API_KEY`, and the launcher gives it to the bridge under this name |
| `OPENCLAW_GATEWAY_PASSWORD`, `OPENCLAW_STATE_DIR` | the OpenClaw component's existing inputs | The loopback-only gateway password, and where the bridge keeps its device key |
| `HERMES_HOME` | the Hermes component's existing input | Whose `.env` holds `API_SERVER_KEY`, Hermes' own loopback key, which the image generates |

## Security properties

- **Outbound:** the relay base URL only, HTTPS with certificate verification, and no redirects followed.
  Every relay URL is the configured base plus `/commands` or `/events`, and is checked against it.
- **Harness:** `127.0.0.1` only, at fixed ports. No setting points the bridge anywhere else.
- **Credentials:** the relay key and the gateway password come only from the environment. They are never
  logged, and an error message never includes a response body from the relay.
- **The key stays with the bridge:** the launcher unsets `MUSHER_CHAT_KEY` and `MUSHER_CHAT_RELAY_URL` (sh) or pops
  them from `os.environ` (Python) after it starts the bridge and before it execs the harness. So the harness, and
  every tool shell its model runs, does not inherit them: `env` in a tool call does not show the key.
  - **Hermes differs:** its image starts the gateway and the dashboard under a supervisor, with the container's
    environment, so those two do hold the key. It has a name that Hermes strips from every child it spawns,
    `HERMES_CUSTOM_*_API_KEY`, so their tool shells do not inherit it. The smoke test looks for the key's value in one.
  - **What is left:** the bridge's own process still holds the key, and it runs as the harness's uid. A process of
    that uid that goes looking can read it from `/proc/<bridge pid>/environ`. A prompt-injected agent that does
    so could open the command stream as this agent until the key expires (89 days; rotation is
    musher-dev/platform-api#2140). Closing that needs the bridge under another uid, or the key in a file only it
    can read, which neither image offers today.
- **Scope of what it forwards:**
  - OpenClaw broadcasts every session's activity, the Control UI's included. The bridge forwards events
    only for threads it created, which it files under the session category `musher-chat`.
  - Hermes runs are followed one by one, so only the bridge's own are seen.
  - An OpenClaw approval is answered only if it was raised in one of the bridge's threads (see
    [OpenClaw approvals](#openclaw-2026112)), so the relay cannot answer one the Control UI shows.
- **Recorded fixtures** hold no credential, and a test enforces that.

## The harnesses

### OpenClaw 2026.11.2

The bridge connects to the gateway with no pairing step:

- **Connection:** WebSocket protocol 4, client `gateway-client` in `backend` mode, role `operator`.
- **Scopes:** `operator.read`, `operator.write`, `operator.approvals`.
- **Authentication:** the component's gateway password, which OpenClaw honours only for loopback-direct
  clients, plus an Ed25519 device that signs the v3 payload:
  `v3|deviceId|gateway-client|backend|operator|scopes|signedAt||nonce|linux|`.
- **What the gateway does:** it admits the bridge with exactly those scopes. It writes no pairing record
  and issues no device token.
- **Startup refusals:** from 2026.12.19 the gateway admits the bridge a few seconds before it serves chats, and
  refuses a method until then without running it (`details.reason` `startup-…`). The bridge sends such a request
  again for up to 20 s, less than the 30 s the relay waits for a command.
- **Cold boot:** the gateway answers `UNAVAILABLE` ("gateway starting") for about 90 s, and the bridge
  retries.

What the bridge does with OpenClaw's events:

- **Usage:** the live `final` frame carries none, so the bridge reads `chat.history` and sums the
  assistant rows recorded for the run. Each row carries `__openclaw.runId`.
- **An end without its text:** OpenClaw can leave `message` out of a `final` when it has saved the answer already.
  The bridge then takes the answer from `chat.history`. When that cannot be read, `text` is `null` and not empty.
- **Empty snapshot:** the empty `replace` snapshot OpenClaw sends before every `final` is dropped.
- **Approvals:** OpenClaw asks only when `tools.exec.mode` is `ask` (or `auto`, or set per session).
  - The catalog leaves upstream's default, `full`, under which nothing ever asks.
  - The choices offered follow the request's `allowedDecisions`. With `ask: "always"`, `allow-always` is
    unavailable, so only `once` and `deny` are offered.
  - `approval.resolve` answers only an approval raised in one of the bridge's threads. The bridge holds
    each one it forwarded, with its kind (`exec` or `plugin`).
  - After a bridge restart it no longer holds them. It then looks the id up with `exec.approval.list` and
    `plugin.approval.list` (scope `operator.approvals`), whose rows carry `request.sessionKey`. It answers
    only if that session is one of its threads, with the kind of the list that held it. Anything else is
    `not-found`, and the gateway is not asked to resolve it.
  - `approval.get` is not used for this: for a pending approval it returns no session.
- **Activity recaps:** after every turn, OpenClaw makes a recap call to its utility model (up to 240
  output tokens).
  - Setting `agents.defaults.utilityModel` to `""` turns recaps off. The gateway skips them when no utility
    model resolves (`canTrack`, `src/gateway/session-activity-summaries.ts`).
  - Titles then go to the primary model instead.
  - The boot command today writes the cheap model, or the primary, into that key on every boot. Choosing
    is a template decision, left to the task that applies the bridge.

### Hermes v0.23.3

The bridge uses the Runs API on `127.0.0.1:8642`, with the key the image writes into `$HERMES_HOME/.env`.

| Bridge action | Hermes call |
| --- | --- |
| Create a thread | `POST /api/sessions` |
| Start a turn | `POST /v1/runs`, with `Idempotency-Key` set to the commandId |
| Follow the turn | `GET /v1/runs/{id}/events` (SSE) |
| Answer an approval | `POST /v1/runs/{id}/approval`, with `{ request_id, execution_generation, choice }` |
| Read history | `GET /api/sessions/{id}/messages`, without its `session_meta` row |
| Continue after a restart | `GET /v1/runs/{id}`, `POST /v1/runs/{id}/stop` and `POST /v1/runs/{id}/resolve-unknown` |

- **Usage:** input and output come from `run.completed`. Cache counts and calls are the change in the
  session row across the run.
- **Approvals:** Hermes asks by default for a command its guard flags, such as `rm -r`.
  - It offers `once`, `deny`, `session` and `always`. The bridge drops `session`, which has no counterpart
    in the contract.
  - Before asking a person, Hermes asks its own "smart approval" reviewer, one more utility model call.
- **A turn cut off by a restart:** Hermes marks it `unknown` and blocks its thread until a client discards it
  ([#191](https://github.com/musher-dev/catalog-content/issues/191)). It does this by itself for messaging platforms,
  not for API runs.
  - The bridge keeps the ids of its unfinished runs in `$HERMES_HOME/musher-chat-bridge/hermes-runs.json`.
  - Before it sends a message, it cancels the thread's queued runs, then discards its lost one. The order
    matters: a queued message was already reported as failed, and would run once the block clears.
  - Nothing is run again. The member asks again if they still want it.
- **A turn always gets an end:** when a run's events break off, the bridge asks Hermes for the run's state.
  - It reports the end of a run that has ended, and goes on from the last event (`last_seq`) in one that has not.
    It never sends the message again, because the agent could then act twice.
  - After Hermes dies in a run, it can keep the thread's next run waiting for 300 s, and sends only keepalives. A run
    with no sign of work for 10 minutes is stopped and fails, unless it is queued behind another.
- **Startup refusals:** while it starts, Hermes answers 503 with `Retry-After` and keeps nothing. The bridge sends such
  a request again, with the same idempotency key, for up to 20 s.
- **Markdown:** the API-server platform hint tells the agent to write plain text. The template should set
  `platform_hints.api_server.replace` so replies use Markdown, which the console renders.

## Testing

```sh
npm test                      # includes harnesses/chat-bridge/test: adapters on recorded frames, relay, launcher, contract
npm run bridge:build          # after changing src/bridge.ts; npm test fails until dist/ is rebuilt
task bridge:smoke             # Docker; in the dev container: heavy --light -- harnesses/chat-bridge/smoke/smoke.sh
```

The smoke test boots the two hosted items (`harnesses/templates/`) with their real component commands and memory (4
GB), with the current bridge
inlined. It uses a stub model, so nothing is paid for, and a stub relay over HTTPS with a throwaway CA.
For each harness it checks:

- create and list a thread;
- a text turn, a tool turn, and a turn whose command needs approval (answered `once`);
- read the history;
- kill the bridge, and continue the thread once the restart loop has brought it back;
- for Hermes, restart the container in the middle of a turn: the same thread answers the next message, and a
  message queued before the restart never reaches the model;
- every batch the relay received matches the contract;
- the model's request prefix stayed byte-stable from turn to turn.

It takes about four minutes once the images are pulled. It is not in CI: the two images are about
7.6 GB, more than CI should pull on every pull request.

## Bumping a harness pin

1. Change the image in the component.
2. Re-read the adapter's upstream sources, listed in `src/bridge.ts`'s OpenClaw and Hermes sections.
3. Run `task bridge:smoke`.
4. If frames changed, record new fixtures and update the adapter in the same pull request.

## Applying it to an item

For each harness component:

1. Run `npm run bridge:inline -- listings/apps/<item>/.musher/components/<component>.yaml`.
2. Add two optional inputs: `chatRelayURL` (to `MUSHER_CHAT_RELAY_URL`) and `chatKey` (sensitive, to
   `MUSHER_CHAT_KEY`, or to `HERMES_CUSTOM_MUSHER_CHAT_API_KEY` in a Hermes component).
3. In the blueprint, bind both to parameters of the same names that carry no default and no `ui`.
   platform-api fills them at commission: `chatKey` with the agent-chat key it issues, and
   `chatRelayURL` with its own `/hosted-agent-bridge/v1` URL. The template revision names both
   parameters (`chat_key_parameter`, `chat_relay_url_parameter`), and platform-api refuses to publish
   one whose key parameter reaches any input that is not sensitive.
4. Bump the revisions and copy the component to any item that declares a copy of it.

Without the inputs bound, the launcher starts nothing.
