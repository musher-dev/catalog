# Recorded harness frames

Real frames from `ghcr.io/openclaw/openclaw:2026.11.2` and `nousresearch/hermes-agent:v0.23.3`. They were
booted with this catalog's own boot commands, with a stub model and a stub relay, during spikes T-0072
and T-0074. No model was paid for, except in the one recorded on staging (below). Each file holds
one turn as JSON lines, in the order the bridge received them.

| File | Lines |
| --- | --- |
| `openclaw/turn-*.jsonl` | `{"frame": …}` for every gateway event of the run, then `{"history": …}`: the `chat.history` answer the bridge read for the turn's usage |
| `hermes/run-*.jsonl` | `{"sessions": …}` before the run, `{"runs": …}` for the `POST /v1/runs` answer, `{"sse": …}` for each run event, then `{"sessions": …}` after the run |
| `hermes/messages.jsonl` | One `GET /api/sessions/{id}/messages` answer, which includes a `session_meta` row |
| `components/*.yaml` | Copies of two catalog components, for the generator's tests (see below) |

**Redaction.**

- Connect frames are left out: they carry the device signature and, in the request, the gateway password.
- No request header was recorded, so no API key or relay key appears here.
- A test fails if any credential-shaped string turns up in these files.

**Turns.**

- `text`: a plain reply.
- `tool`: a file read.
- `approval-once` and `approval-deny`: a command that needs a person, answered "once" and "deny".
- OpenClaw asks only with `tools.exec.mode: ask`. Hermes asks by default for a dangerous command.

The stub model's replies are canned, and the first text turn echoes OpenClaw's runtime-context message.
That is what the stub saw, not a bridge defect.

**Component copies.**

`components/openclaw.yaml` and `components/hermes-agent.yaml` are byte-for-byte copies of
`items/openclaw/components/openclaw.yaml` (image `ghcr.io/openclaw/openclaw:2026.11.2`) and
`items/hermes-agent/components/hermes-agent.yaml` (image `nousresearch/hermes-agent:v0.23.3`), as of
catalog commit `a4bfd2c`. The generator's inlining tests run against them, so an unrelated edit to either
item cannot fail those tests. They are not declared copies in `tests/copies.test.ts` and may drift from
their items. Refresh them when a boot command changes shape (its final `exec` or `os.execvp`, or its
scalar style), and update the line counts the tests assert in the same change. Only `check()` reads
`items/**`.

**Recorded on staging.** `openclaw/history-restart-recovery.jsonl` is one `chat.history` answer from a hosted
OpenClaw 2026.11.2 agent on Musher's staging, with a real model, that was restarted while it ran a command
(catalog#164): the member's message and the interrupted tool call, then the turn OpenClaw writes itself after a
restart (`provenance.kind: "internal_system"`, `sourceTool: "main_session_restart_recovery"`), then the finished
reply. Only `sessionKey` and `messages` are kept; the session's settings and usage are left out.
