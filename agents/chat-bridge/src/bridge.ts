// Musher chat bridge.
//
// Runs inside a hosted agent's container, beside its harness, as the harness's own user. It talks to
// the harness on loopback only, maps the harness's events onto the chat contract in ../contract/, and
// dials OUT to Musher's relay over HTTPS: an SSE stream of commands down, batched POSTs of events up.
// Nothing listens: the bridge opens no port.
//
// This file is the source. What ships is ../dist/bridge.mjs: this file with its types erased by Node's
// own stripTypeScriptTypes and a call to main() appended (../generate.ts). It must stay one file that
// imports nothing outside node:, because the generator inlines it into a component's `command`.
//
// Configuration (environment only; the two Musher values are never logged):
//   MUSHER_CHAT_RELAY_URL   the relay's base URL, https only (https://<api>/hosted-agent-bridge/v1). Absent or
//                           empty: the bridge does nothing.
//   MUSHER_CHAT_KEY         the agent-chat key the relay issued. Absent or empty: the bridge does nothing.
//   argv[0]                 the harness: openclaw | hermes (set by the generated launcher, not by an input)
//   OpenClaw: OPENCLAW_GATEWAY_PASSWORD (the component's loopback-only gateway password), OPENCLAW_STATE_DIR
//   Hermes:   HERMES_HOME, whose .env holds API_SERVER_KEY, the harness's own loopback API key

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const BRIDGE_VERSION = "0.2.0";
// Appended to the relay base, which ends in the bridge surface's own prefix (/hosted-agent-bridge/v1).
export const RELAY_COMMANDS_PATH = "/commands";
export const RELAY_EVENTS_PATH = "/events";
// Loopback only, and not configurable: the bridge never talks to a harness anywhere else.
export const OPENCLAW_GATEWAY_URL = "ws://127.0.0.1:18789";
export const HERMES_API_URL = "http://127.0.0.1:8642";
// OpenClaw lists the Control UI's sessions beside the bridge's; the bridge files its own under this.
export const OPENCLAW_CATEGORY = "musher-chat";
export const OPENCLAW_CAPS = ["tool-events", "approvals", "chat-only-assistant-text"]; // caps shape the tool set: fixed
export const OPENCLAW_SCOPES = ["operator.read", "operator.write", "operator.approvals"];

export type Harness = "openclaw" | "hermes";
export type Choice = "once" | "always" | "deny";
export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type Obj = Record<string, any>;

export type Usage = {
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  modelCalls: number | null;
};

// An event before the relay envelope (seq, at) is added.
export type Draft = { type: string } & Obj;

export type Command = {
  commandId: string;
  type: string;
  digest?: string | null;
  threadId?: string;
  turnId?: string;
  text?: string;
  approvalId?: string;
  choice?: string;
};

/**
 * Who wrote a user row: the member, or the harness itself (a restart-recovery turn, a message routed in from
 * another session). A row without it is the member's: that is what an older bridge meant.
 */
export type Origin = "member" | "harness";

/** One history row. `id` and `createdAt` are the harness's own; null only if a harness row lacks them. */
export type ThreadMessage = {
  id: string | null;
  createdAt: string | null;
  role: "user" | "assistant" | "tool";
  text: string;
  toolName?: string | null;
  /** User rows only. */
  origin?: Origin;
  /** User rows only: what kind of harness row it is (`restart_recovery`, or the harness's own name), else null. */
  note?: string | null;
};

/** One of the bridge's threads. `createdAt` and `updatedAt` are the harness's own session times. */
export type ThreadSummary = { id: string; title: string | null; createdAt: string | null; updatedAt: string | null };

export class CommandError extends Error {
  code: string;
  constructor(code: string, detail: string) {
    super(detail);
    this.code = code;
  }
}

// ------------------------------------------------------------------------------------- configuration

export type Config = {
  harness: Harness;
  relayBase: string;
  key: string;
  stateDir: string;
  gatewayPassword: string;
  hermesEnvFile: string;
};

/**
 * The relay base from MUSHER_CHAT_RELAY_URL: https, no credentials, query or fragment, and a path (the
 * bridge surface's prefix, such as /hosted-agent-bridge/v1). Returned without a trailing slash.
 */
export function relayBase(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error("MUSHER_CHAT_RELAY_URL is not a URL");
  }
  if (url.protocol !== "https:") throw new Error("MUSHER_CHAT_RELAY_URL must use https");
  if (url.username || url.password) throw new Error("MUSHER_CHAT_RELAY_URL must not carry credentials");
  if (url.search || url.hash || raw.includes("?") || raw.includes("#")) {
    throw new Error("MUSHER_CHAT_RELAY_URL must have no query or fragment");
  }
  const prefix = url.pathname.replace(/\/+$/, "");
  if (!prefix) throw new Error("MUSHER_CHAT_RELAY_URL must name the bridge surface, such as https://<api>/hosted-agent-bridge/v1");
  return url.origin + prefix;
}

/** null when the bridge is not configured, which means: do nothing. Throws when it is misconfigured. */
export function configFromEnv(argv: readonly string[], env: Record<string, string | undefined>): Config | null {
  const rawRelay = (env.MUSHER_CHAT_RELAY_URL ?? "").trim();
  const key = (env.MUSHER_CHAT_KEY ?? "").trim();
  if (!rawRelay || !key) return null;
  const base = relayBase(rawRelay);
  const harness = argv[0];
  if (harness !== "openclaw" && harness !== "hermes") throw new Error("the harness argument must be openclaw or hermes");
  const home = harness === "openclaw" ? env.OPENCLAW_STATE_DIR : env.HERMES_HOME;
  if (!home) throw new Error(harness === "openclaw" ? "OPENCLAW_STATE_DIR is not set" : "HERMES_HOME is not set");
  const gatewayPassword = env.OPENCLAW_GATEWAY_PASSWORD ?? "";
  if (harness === "openclaw" && !gatewayPassword) throw new Error("OPENCLAW_GATEWAY_PASSWORD is not set");
  return {
    harness,
    relayBase: base,
    key,
    stateDir: path.join(home, "musher-chat-bridge"),
    gatewayPassword,
    hermesEnvFile: path.join(env.HERMES_HOME ?? "", ".env"),
  };
}

// ------------------------------------------------------------------------------------- small helpers

export function textOfParts(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.filter((p) => p && p.type === "text" && typeof p.text === "string").map((p) => p.text).join("");
  }
  return "";
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
/** A harness time (epoch seconds or milliseconds, or already a string) as ISO 8601. */
const isoOf = (v: unknown): string | null =>
  typeof v === "number" ? new Date(v > 1e12 ? v : v * 1000).toISOString() : typeof v === "string" ? v : null;
const clip = (s: string, n = 300) => (s.length > n ? s.slice(0, n) + "…" : s);
const sleep = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
/** Doubling from `base` to `cap`, with ±20% jitter. */
export const backoff = (attempt: number, cap = 30_000, base = 500) =>
  Math.min(cap, base * 2 ** Math.min(attempt, 16)) * (0.8 + Math.random() * 0.4);
/** An SSE stream that sends this much without ending a frame is dropped: it is broken or hostile. */
export const MAX_SSE_BUFFER = 1024 * 1024;

function log(message: string): void {
  process.stderr.write(`${new Date().toISOString()} musher-chat-bridge: ${message}\n`);
}

/**
 * Split an SSE byte stream's text into the data payloads of complete frames; returns the remainder.
 * `blocks` counts every complete block, comments (keepalives) included.
 */
export function sseFrames(buffer: string): { frames: string[]; rest: string; blocks: number } {
  const frames: string[] = [];
  let blocks = 0;
  const normalised = buffer.replace(/\r\n/g, "\n");
  let rest = normalised;
  let i: number;
  while ((i = rest.indexOf("\n\n")) >= 0) {
    const block = rest.slice(0, i);
    rest = rest.slice(i + 2);
    blocks++;
    const data = block
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => (l.startsWith("data: ") ? l.slice(6) : l.slice(5)))
      .join("\n");
    if (data) frames.push(data);
  }
  return { frames, rest, blocks };
}

// ------------------------------------------------------------------------------------- OpenClaw: pure mapping

/** The v3 device-auth payload the gateway verifies. The token field is empty with password auth. */
export function openClawSignaturePayload(p: {
  deviceId: string; clientId: string; mode: string; role: string; scopes: string[];
  signedAt: number; nonce: string; platform: string; deviceFamily?: string;
}): string {
  return ["v3", p.deviceId, p.clientId, p.mode, p.role, p.scopes.join(","), String(p.signedAt), "", p.nonce,
    p.platform, p.deviceFamily ?? ""].join("|");
}

const OPENCLAW_DECISIONS: Record<string, Choice> = { "allow-once": "once", "allow-always": "always", deny: "deny" };
export const OPENCLAW_DECISION_OF: Record<Choice, string> = { once: "allow-once", always: "allow-always", deny: "deny" };

export function openClawChoices(allowed: unknown): Choice[] {
  const list = Array.isArray(allowed) ? allowed : ["allow-once", "allow-always", "deny"];
  const out = list.map((d) => OPENCLAW_DECISIONS[String(d)]).filter((c): c is Choice => Boolean(c));
  return out.length ? out : ["once", "deny"];
}

// OpenClaw's own test for a user row it wrote itself (`isHostGeneratedInputProvenance`,
// src/sessions/input-provenance.ts): `external_user` is a person; the other two are the gateway or another session.
const OPENCLAW_HOST_PROVENANCE = new Set(["internal_system", "inter_session"]);
// The source tool of the turn OpenClaw dispatches after a gateway restart interrupted one
// (MAIN_SESSION_RESTART_RECOVERY_SOURCE_TOOL, src/agents/main-session-recovery/main-session-restart-dispatch.ts).
const OPENCLAW_NOTES: Record<string, string> = { main_session_restart_recovery: "restart_recovery" };

/** Who wrote an OpenClaw user row, read from the `provenance` its transcript keeps. */
export function openClawOrigin(m: Obj): { origin: Origin; note: string | null } {
  const p = m?.provenance;
  if (!OPENCLAW_HOST_PROVENANCE.has(p?.kind)) return { origin: "member", note: null };
  const tool = str(p.sourceTool);
  return { origin: "harness", note: tool === null ? null : OPENCLAW_NOTES[tool] ?? tool };
}

const isMemberRow = (m: Obj) => m?.role === "user" && openClawOrigin(m).origin === "member";

/** The turn's usage: every assistant row the run wrote (a tool turn is several model calls). */
export function openClawUsage(rows: Obj[], runId: string): Usage | null {
  let calls = rows.filter((m) => m?.role === "assistant" && m.usage && m.__openclaw?.runId === runId);
  if (calls.length === 0) {
    // Older rows carry no run id: take the assistant rows after the member's last row. A row the harness
    // wrote (a restart-recovery turn) continues the member's turn; it does not start one.
    const lastUser = rows.findLastIndex(isMemberRow);
    calls = rows.slice(lastUser + 1).filter((m) => m?.role === "assistant" && m.usage);
  }
  if (calls.length === 0) return null;
  const sum = (k: string) => calls.reduce((a, m) => a + (num(m.usage[k]) ?? 0), 0);
  return {
    inputTokens: sum("input"),
    outputTokens: sum("output"),
    cacheReadTokens: sum("cacheRead"),
    cacheWriteTokens: sum("cacheWrite"),
    modelCalls: calls.length,
  };
}

/**
 * The last thing the assistant said in a turn, after its last tool: "" if it said nothing. A row that does not name its
 * run is the turn's when it follows the message that the turn answers.
 */
export function openClawAnswer(rows: Obj[], runId: string): string {
  let answer = "";
  let follows = false;
  for (const m of rows) {
    if (isMemberRow(m)) follows = m.idempotencyKey === `${runId}:user`;
    if (!follows && m?.__openclaw?.runId !== runId) continue;
    if (m.role === "assistant") answer = textOfParts(m.content) || answer;
    else if (m.role === "toolResult" || m.role === "tool") answer = "";
  }
  return answer;
}

export function openClawMessages(rows: Obj[]): ThreadMessage[] {
  const out: ThreadMessage[] = [];
  for (const m of rows) {
    const row = { id: str(m?.__openclaw?.id) ?? str(m?.id), createdAt: isoOf(m?.timestamp) };
    if (m?.role === "user" || m?.role === "assistant") {
      const text = textOfParts(m.content);
      if (m.role === "user") out.push({ ...row, role: "user", text, ...openClawOrigin(m) });
      else if (text) out.push({ ...row, role: "assistant", text });
    } else if (m?.role === "toolResult" || m?.role === "tool") {
      out.push({ ...row, role: "tool", text: textOfParts(m.content), toolName: str(m.toolName) ?? str(m.name) });
    }
  }
  return out;
}

/** An OpenClaw session row (`sessions.list`, or `chat.history`'s `sessionInfo`) as a thread. */
export function openClawThread(s: Obj): ThreadSummary {
  return { id: String(s.key), title: str(s.label) ?? str(s.title) ?? str(s.derivedTitle),
    createdAt: isoOf(s.createdAt), updatedAt: isoOf(s.updatedAt) };
}

export type OpenClawFinal = { threadId: string; turnId: string; text: string };

/**
 * Maps OpenClaw gateway events onto contract events. Only events for threads the bridge knows are
 * forwarded: the gateway broadcasts every session's activity, the Control UI's included. A `final`
 * needs the turn's history for its usage, so it is returned for the caller to complete.
 */
export class OpenClawMapper {
  known: Set<string>;
  approvals = new Map<string, { kind: string; threadId: string; turnId: string | null }>();
  constructor(known: Iterable<string> = []) {
    this.known = new Set(known);
  }

  map(event: string, p: Obj): { events: Draft[]; final?: OpenClawFinal } {
    if (event === "chat") {
      const threadId = str(p.sessionKey);
      const turnId = str(p.runId);
      if (!threadId || !turnId || !this.known.has(threadId)) return { events: [] };
      const base = { threadId, turnId };
      switch (p.state) {
        case "delta": {
          const text = typeof p.deltaText === "string" ? p.deltaText : "";
          // An empty replace precedes every final: turn.completed.text is authoritative, so drop it.
          if (p.replace) return { events: text ? [{ type: "message.snapshot", ...base, text }] : [] };
          return { events: text ? [{ type: "message.delta", ...base, text }] : [] };
        }
        case "final":
          return { events: [], final: { ...base, text: textOfParts(p.message?.content) } };
        case "error":
          return { events: [{ type: "turn.failed", ...base, problem: { code: "harness-error",
            detail: clip(String(p.errorMessage ?? p.errorKind ?? "the turn failed")) } }] };
        case "aborted":
          return { events: [{ type: "turn.aborted", ...base }] };
        default:
          return { events: [] };
      }
    }
    if (event === "agent" && p.stream === "tool") {
      const threadId = str(p.sessionKey);
      if (!threadId || !this.known.has(threadId)) return { events: [] };
      const d: Obj = p.data ?? {};
      const base = { threadId, turnId: str(p.runId), toolCallId: str(d.toolCallId) ?? str(d.id), name: str(d.name) ?? str(d.tool) };
      if (d.phase === "start") return { events: [{ type: "tool.started", ...base }] };
      if (d.phase === "result" || d.phase === "end") {
        return { events: [{ type: "tool.completed", ...base, status: d.isError || d.error ? "error" : "ok" }] };
      }
      return { events: [] };
    }
    if (event === "exec.approval.requested" || event === "plugin.approval.requested") {
      const kind = event.startsWith("exec") ? "exec" : "plugin";
      const held = this.hold(kind, p);
      if (!held) return { events: [] };
      const { id, threadId, turnId } = held;
      const r: Obj = p.request ?? {};
      return { events: [{
        type: "approval.requested", threadId, turnId, approvalId: id,
        kind: kind === "exec" ? "command" : "plugin",
        summary: clip(String(r.command ?? p.title ?? r.title ?? ""), 2000),
        choices: openClawChoices(r.allowedDecisions),
        expiresAt: typeof p.expiresAtMs === "number" ? new Date(p.expiresAtMs).toISOString() : null,
      }] };
    }
    if (event === "exec.approval.resolved" || event === "plugin.approval.resolved") {
      const id = str(p.id) ?? str(p.approvalId);
      const held = id ? this.approvals.get(id) : undefined;
      if (!id || !held) return { events: [] };
      this.approvals.delete(id);
      return { events: [{ type: "approval.settled", threadId: held.threadId, turnId: held.turnId, approvalId: id,
        choice: OPENCLAW_DECISIONS[String(p.decision)] ?? null }] };
    }
    return { events: [] };
  }

  /**
   * Holds an approval, from a requested event or a pending-approval listing (the same shape), if it was
   * raised in one of the bridge's threads. Returns null for any other: the Control UI's are not ours.
   */
  hold(kind: "exec" | "plugin", p: Obj): { id: string; kind: string; threadId: string; turnId: string | null } | null {
    const r: Obj = p?.request ?? {};
    const threadId = str(r.sessionKey) ?? str(p?.sessionKey);
    const id = str(p?.id) ?? str(p?.approvalId);
    if (!id || !threadId || !this.known.has(threadId)) return null;
    const held = { kind, threadId, turnId: str(r.runId) ?? str(p.runId) };
    this.approvals.set(id, held);
    return { id, ...held };
  }
}

// ------------------------------------------------------------------------------------- Hermes: pure mapping

export type HermesRun = { threadId: string; turnId: string };

/** The session row, from GET /api/sessions/{id} ({ session }) or from a list ({ data: [...] }). */
export function hermesSessionRow(body: Obj | null, threadId: string): Obj | null {
  if (body?.session?.id === threadId) return body.session;
  const rows: Obj[] = body?.data ?? body?.sessions ?? [];
  return rows.find((s) => s?.id === threadId) ?? null;
}

export function hermesUsage(completed: Obj, before: Obj | null, after: Obj | null): Usage | null {
  const u: Obj | undefined = completed.usage;
  if (!u) return null;
  const diff = (k: string) => (before && after ? (num(after[k]) ?? 0) - (num(before[k]) ?? 0) : null);
  return {
    inputTokens: num(u.input_tokens),
    outputTokens: num(u.output_tokens),
    cacheReadTokens: diff("cache_read_tokens"),
    cacheWriteTokens: diff("cache_write_tokens"),
    modelCalls: diff("api_call_count"),
  };
}

/**
 * Maps one Hermes run event. `terminal` says the run is over; for run.completed the caller supplies the
 * session row after the run to finish the usage (cache counts are the session row's difference).
 */
export function mapHermesEvent(ev: Obj, run: HermesRun):
  { events: Draft[]; terminal?: "completed" | "failed" | "aborted"; approval?: { id: string; generation: unknown } } {
  const base = { threadId: run.threadId, turnId: run.turnId };
  switch (ev.event) {
    case "message.delta":
      return { events: typeof ev.delta === "string" && ev.delta ? [{ type: "message.delta", ...base, text: ev.delta }] : [] };
    case "tool.started":
      return { events: [{ type: "tool.started", ...base, toolCallId: str(ev.tool_call_id), name: str(ev.tool),
        summary: str(ev.preview) }] };
    case "tool.completed":
      return { events: [{ type: "tool.completed", ...base, toolCallId: str(ev.tool_call_id), name: str(ev.tool),
        status: ev.error ? "error" : "ok" }] };
    case "approval.request": {
      const id = str(ev.prompt_id) ?? str(ev.request_id);
      if (!id) return { events: [] };
      // Hermes also offers "session"; the contract has no per-thread grant, so it is not offered.
      const choices = (Array.isArray(ev.choices) ? ev.choices : ["once", "deny"])
        .filter((c: unknown): c is Choice => c === "once" || c === "always" || c === "deny");
      return {
        events: [{ type: "approval.requested", ...base, approvalId: id, kind: "command",
          summary: clip(String(ev.command ?? ev.description ?? ""), 2000), choices, expiresAt: null }],
        approval: { id, generation: ev.execution_generation },
      };
    }
    case "approval.settled": {
      const id = str(ev.prompt_id) ?? str(ev.request_id);
      const choice = ev.choice === "once" || ev.choice === "always" || ev.choice === "deny" ? ev.choice : null;
      return { events: id ? [{ type: "approval.settled", ...base, approvalId: id, choice }] : [] };
    }
    case "run.completed":
      return { events: [], terminal: "completed" };
    case "run.failed":
      return { events: [{ type: "turn.failed", ...base, problem: { code: "harness-error",
        detail: clip(String(ev.error ?? "the run failed")) } }], terminal: "failed" };
    case "run.cancelled":
    case "run.interrupted":
      return { events: [{ type: "turn.aborted", ...base }], terminal: "aborted" };
    default:
      return { events: [] };
  }
}

export function hermesCompleted(ev: Obj, run: HermesRun, before: Obj | null, after: Obj | null): Draft {
  return { type: "turn.completed", threadId: run.threadId, turnId: run.turnId,
    text: typeof ev.output === "string" ? ev.output : null, usage: hermesUsage(ev, before, after) };
}

export function hermesMessages(body: Obj): ThreadMessage[] {
  const rows: Obj[] = body?.data ?? body?.messages ?? [];
  return rows
    .filter((m) => m?.role === "user" || m?.role === "assistant" || m?.role === "tool")
    .map((m): ThreadMessage => {
      const text = typeof m.content === "string" ? m.content : textOfParts(m.content);
      const row = { id: m.id === null || m.id === undefined ? null : String(m.id), createdAt: isoOf(m.timestamp) };
      if (m.role === "tool") return { ...row, role: "tool", text, toolName: str(m.tool_name) };
      // Hermes marks a turn it injected with `display_kind`, but it writes the same value on the rows the
      // bridge's own runs persist, so it does not tell the member from the harness here: every row is the member's.
      return m.role === "user" ? { ...row, role: "user", text, origin: "member", note: null } : { ...row, role: m.role, text };
    })
    .filter((m) => m.role !== "assistant" || m.text !== "");
}

/** A Hermes session row (`GET /api/sessions`) as a thread. */
export function hermesThread(s: Obj): ThreadSummary {
  return { id: String(s.id), title: str(s.title), createdAt: isoOf(s.started_at), updatedAt: isoOf(s.last_active) };
}

export function hermesApiKey(envFileText: string): string | null {
  for (const line of envFileText.split("\n")) {
    const m = /^\s*(?:export\s+)?API_SERVER_KEY\s*=\s*(.*)$/.exec(line);
    if (m && m[1] !== undefined) {
      const v = m[1].trim().replace(/^(['"])(.*)\1$/, "$2");
      return v || null;
    }
  }
  return null;
}

// ------------------------------------------------------------------------------------- relay

export type Emit = (draft: Draft) => void;

/** The largest events body the relay takes, in bytes (platform-api's MAX_BATCH_BYTES); a larger one is 413. */
export const MAX_BATCH_BYTES = 256 * 1024;
/** Ends a text the bridge had to cut, so whoever reads it knows there was more. */
export const SHORTENED = "\n\n… [shortened: too long to send in full]";
const jsonBytes = (v: unknown): number => Buffer.byteLength(JSON.stringify(v), "utf8");

/** The start of `text` and the mark, in at most `room` bytes of JSON; null when not even one character fits. */
export function shorten(text: string, room: number): string | null {
  if (jsonBytes(text) <= room) return text;
  const left = room - jsonBytes(SHORTENED);
  let lo = 0;
  let hi = Math.min(text.length, left);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (jsonBytes(text.slice(0, mid)) <= left) lo = mid;
    else hi = mid - 1;
  }
  if (/[\uD800-\uDBFF]/.test(text.charAt(lo - 1))) lo--; // half an emoji is not valid text
  return lo > 0 ? text.slice(0, lo) + SHORTENED : null;
}

/**
 * The event in at most `room` bytes, or null when no cut makes it fit. A streamed text or a turn's reply is
 * shortened. A history keeps its newest messages and as much of the next older one as fits; a thread list keeps its
 * first (newest) threads. Both stay as large as fits on purpose: the relay then always cuts them further for its own,
 * smaller frame, and that is what tells the member the page is `truncated`. The contract gives the bridge no such
 * field, so a page cut to less than a relay frame would pass for the whole history.
 */
export function fitEvent(e: Obj, room: number): Obj | null {
  const over = jsonBytes(e) - room;
  if (over <= 0) return e;
  if (typeof e.text === "string") {
    const text = shorten(e.text, jsonBytes(e.text) - over);
    return text === null ? null : { ...e, text };
  }
  const list = Array.isArray(e.result?.messages) ? "messages" : Array.isArray(e.result?.threads) ? "threads" : null;
  if (!list) return null;
  const rows: Obj[] = list === "messages" ? e.result[list].toReversed() : e.result[list]; // newest first
  let left = room - jsonBytes({ ...e, result: { ...e.result, [list]: [] } });
  const kept: Obj[] = [];
  for (const row of rows) {
    const cost = jsonBytes(row) + 1; // and its comma
    if (cost > left) {
      const text = list === "messages" ? shorten(row.text, jsonBytes(row.text) - (cost - left)) : null;
      if (text !== null) kept.push({ ...row, text });
      break;
    }
    kept.push(row);
    left -= cost;
  }
  if (kept.length === 0) return null;
  return { ...e, result: { ...e.result, [list]: list === "messages" ? kept.reverse() : kept } };
}

/** The answer to a command whose own result cannot be sent: the member is told, instead of waiting for nothing. */
const tooLarge = (e: Obj): Obj => ({ type: "command.result", commandId: e.commandId, ok: false,
  error: { code: "harness-error", detail: "the agent's answer is too large to send" }, seq: e.seq, at: e.at });

/** Outbound only: commands arrive on an SSE stream the bridge opens; events leave in batched POSTs. */
export class Relay {
  private outbox: Obj[] = [];
  private seq = 0;
  private flushing = false;
  private timer: NodeJS.Timeout | null = null;
  private failures = 0; // consecutive 5xx or network failures posting events
  private split: { size: number; until: number } | null = null; // after a 413: smaller batches up to `until`
  readonly instance = crypto.randomUUID();
  static readonly MAX_OUTBOX = 2000;
  static readonly MAX_BATCH = 100;
  /** A stream that lived this long was healthy even if it sent nothing: its end does not grow the back-off. */
  static readonly HEALTHY_STREAM_MS = 30_000;
  // Events the console cannot do without: never shed, whatever the outbox holds.
  static readonly KEEP = new Set(["command.result", "turn.completed", "turn.failed", "turn.aborted"]);

  private base: string;
  private key: string;
  private harness: Harness;
  private fetcher: typeof fetch;
  // Seams for the tests.
  sleep: (ms: number) => Promise<void> = sleep;
  now: () => number = Date.now;

  constructor(base: string, key: string, harness: Harness, fetcher: typeof fetch = fetch) {
    this.base = base.replace(/\/+$/, "");
    this.key = key;
    this.harness = harness;
    this.fetcher = fetcher;
  }

  emit: Emit = (draft) => {
    this.outbox.push(this.fit({ ...draft, seq: ++this.seq, at: new Date().toISOString() }));
    if (this.outbox.length > Relay.MAX_OUTBOX) {
      // Shed streamed text first (turn.completed carries the whole text anyway), then anything but KEEP.
      let i = this.outbox.findIndex((e) => e.type === "message.delta" || e.type === "message.snapshot");
      if (i < 0) i = this.outbox.findIndex((e) => !Relay.KEEP.has(e.type));
      if (i >= 0) this.outbox.splice(i, 1);
    }
    if (!this.timer) this.timer = setTimeout(() => void this.flush(), 50);
  };

  private body(events: Obj[]): Obj {
    return { instance: this.instance, harness: this.harness, bridgeVersion: BRIDGE_VERSION, events };
  }

  /** The event, cut if a batch of it alone would be over the relay's limit. A command.result always comes out in it. */
  private fit(event: Obj): Obj {
    const fitted = fitEvent(event, MAX_BATCH_BYTES - jsonBytes(this.body([])));
    if (fitted === event) return event;
    log(`event seq ${event.seq} (${clip(String(event.type), 64)}) is over the relay's 256 KiB; `
      + (fitted ? "shortened it" : "it cannot be shortened"));
    return fitted ?? (event.type === "command.result" ? tooLarge(event) : event);
  }

  private request(pathname: string, init: RequestInit): Promise<Response> {
    const url = new URL(this.base + pathname);
    if (url.href !== this.base + pathname) throw new Error("refusing a request outside the relay base");
    return this.fetcher(url, {
      ...init,
      redirect: "error",
      headers: { ...(init.headers as Obj), authorization: `Bearer ${this.key}`,
        "user-agent": `musher-chat-bridge/${BRIDGE_VERSION} (${this.harness})` },
    });
  }

  private settle(batch: Obj[]): void {
    const last = batch[batch.length - 1]?.seq ?? 0;
    this.outbox = this.outbox.filter((e) => e.seq > last);
    if (this.split && last >= this.split.until) this.split = null;
  }

  /**
   * Posts the oldest waiting events. Returns how long until the next attempt (ms), or -1 when nothing waits.
   * 2xx and 409 deliver the batch. 413 halves it. A single event the relay still refuses is dropped, but a
   * command's result is first replaced by a failed one: every command gets an answer. 400 and 422 drop the
   * batch: resending the same events would block every later one. 401 and 403 wait 60 s. Anything else, and a
   * network failure, backs off from 2 s to 60 s.
   */
  async flush(): Promise<number> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.flushing || this.outbox.length === 0) return -1;
    this.flushing = true;
    const batch = this.outbox.slice(0, this.split?.size ?? Relay.MAX_BATCH);
    const first = batch[0]!.seq;
    const last = batch[batch.length - 1]!.seq;
    let wait = 0;
    try {
      const r = await this.request(RELAY_EVENTS_PATH, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(this.body(batch)),
        signal: AbortSignal.timeout(30_000),
      });
      await r.body?.cancel();
      if (r.ok || r.status === 409) {
        // 409: the relay already holds these sequence numbers. Either way, they are delivered.
        this.failures = 0;
        this.settle(batch);
      } else if (r.status === 413) {
        this.failures = 0;
        if (batch.length > 1) {
          this.split = { size: Math.ceil(batch.length / 2), until: Math.max(last, this.split?.until ?? 0) };
          log(`the relay refused ${batch.length} events as too large (413); sending ${this.split.size} at a time`);
        } else if (batch[0]!.type === "command.result" && batch[0]!.ok) {
          log(`the relay refused event seq ${first} (command.result) as too large (413); answering that it failed`);
          this.outbox = this.outbox.map((e) => (e.seq === first ? tooLarge(e) : e));
        } else {
          log(`the relay refused event seq ${first} (${clip(String(batch[0]!.type), 64)}) as too large (413); dropped it`);
          this.settle(batch);
        }
      } else if (r.status === 400 || r.status === 422) {
        this.failures = 0;
        log(`the relay rejected ${batch.length} events, seq ${first}-${last} (${r.status}); dropped them`);
        this.settle(batch);
      } else if (r.status === 401 || r.status === 403) {
        wait = 60_000;
        log(`the relay refused events (${r.status}); retrying in 60 s`);
      } else {
        wait = backoff(this.failures++, 60_000, 2_000);
        log(`the relay refused events (${r.status}); retrying`);
      }
    } catch (e) {
      wait = backoff(this.failures++, 60_000, 2_000);
      log(`posting events failed (${(e as Error).name}); retrying`);
    } finally {
      this.flushing = false;
    }
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.outbox.length === 0) return -1;
    this.timer = setTimeout(() => void this.flush(), wait);
    return wait;
  }

  /** Holds the command stream open for good. Resolves only when the relay answers 410 Gone. */
  async commands(onCommand: (c: Command) => void, onConnect: () => void): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      const abort = new AbortController();
      let watchdog: NodeJS.Timeout | null = null;
      const arm = () => {
        if (watchdog) clearTimeout(watchdog);
        watchdog = setTimeout(() => abort.abort(), 75_000); // the relay sends a comment every 15 s
      };
      // A 200 that closes at once must not reset the back-off, or a misbehaving proxy gets two
      // connections a second for good. A stream is healthy once it has sent one whole frame, a
      // keepalive comment included, or has lived HEALTHY_STREAM_MS.
      let healthy = false;
      let openedAt: number | null = null;
      try {
        arm();
        const r = await this.request(`${RELAY_COMMANDS_PATH}?instance=${this.instance}`, {
          headers: { accept: "text/event-stream" },
          signal: abort.signal,
        });
        if (r.status === 410) {
          await r.body?.cancel();
          log("the relay says chat is off for this agent; stopping");
          return;
        }
        if (!r.ok || !r.body) {
          await r.body?.cancel();
          const authProblem = r.status === 401 || r.status === 403;
          log(`the relay refused the command stream (${r.status})`);
          await this.sleep(authProblem ? Math.max(60_000, backoff(attempt, 300_000)) : backoff(attempt));
          continue;
        }
        openedAt = this.now();
        log("connected to the relay");
        onConnect();
        const reader = r.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let overflow = false;
        let superseded: number | null = null;
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          arm();
          buffer += decoder.decode(value, { stream: true });
          const { frames, rest, blocks } = sseFrames(buffer);
          buffer = rest;
          if (blocks > 0) healthy = true;
          if (buffer.length > MAX_SSE_BUFFER) {
            overflow = true;
            log("the command stream sent over 1 MiB without ending a frame; reconnecting");
            abort.abort();
            break;
          }
          for (const data of frames) {
            let c: Command;
            try {
              c = JSON.parse(data);
            } catch {
              log("ignored a command that is not JSON");
              continue;
            }
            if (c && (c as Obj).type === "stream.superseded") {
              superseded = supersededWaitMs((c as Obj).retryAfterSec);
              break;
            }
            if (!c || typeof c.commandId !== "string" || typeof c.type !== "string") continue;
            onCommand(c); // a repeated commandId is the CommandWindow's to answer
          }
          if (superseded !== null) {
            abort.abort();
            break;
          }
        }
        if (superseded !== null) {
          // A newer stream of this agent holds the commands now. Reconnecting at once would replace it, and the two
          // bridges would take turns replacing each other: stay off for the time the relay asks.
          log(`a newer command stream replaced this one; connecting again in ${superseded / 1000} s`);
          if (watchdog) clearTimeout(watchdog);
          watchdog = null;
          await this.sleep(superseded);
          attempt = -1;
          continue;
        }
        if (!overflow) log("the relay closed the command stream");
      } catch (e) {
        log(`the command stream failed (${(e as Error).name})`);
      } finally {
        if (watchdog) clearTimeout(watchdog);
      }
      if (healthy || (openedAt !== null && this.now() - openedAt >= Relay.HEALTHY_STREAM_MS)) attempt = 0;
      await this.sleep(backoff(attempt));
    }
  }
}

// ------------------------------------------------------------------------------------- adapters

export interface Adapter {
  readonly ready: boolean;
  start(): void;
  createThread(): Promise<{ thread: { id: string } }>;
  listThreads(): Promise<{ threads: ThreadSummary[] }>;
  messages(threadId: string): Promise<{ messages: ThreadMessage[] }>;
  send(threadId: string, text: string, commandId: string): Promise<{ turnId: string }>;
  abort(threadId: string, turnId: string): Promise<Obj>;
  resolveApproval(approvalId: string, choice: Choice): Promise<Obj>;
}

type Pending = { ok: (v: Obj) => void; no: (e: Error) => void; timer: NodeJS.Timeout };

/** A request the harness refused, without running it, because it is still starting. */
export class GatewayStarting extends Error {}

/**
 * Makes a request again while the harness refuses it because it starts, so a member who writes right after a restart
 * gets a late answer rather than an error.
 */
async function whenStarted<T>(once: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + OpenClawAdapter.STARTUP_WAIT_MS;
  for (;;) {
    try {
      return await once();
    } catch (e) {
      if (!(e instanceof GatewayStarting)) throw e;
      if (Date.now() >= deadline) throw new CommandError("harness-unavailable", e.message);
      await sleep(OpenClawAdapter.STARTUP_RETRY_MS);
    }
  }
}

/** The error of a refused request. Only the startup refusal is safe to send again: nothing ran. */
export function openClawRefusal(error: Obj): Error {
  const text = clip(`${error.code ?? ""} ${error.message ?? ""}`);
  const starting = error.code === "UNAVAILABLE" && error.retryable === true
    && String(error.details?.reason ?? "").startsWith("startup-");
  return starting ? new GatewayStarting(text) : new Error(text);
}

export class OpenClawAdapter implements Adapter {
  /**
   * How long a request waits for a harness, Hermes too, that is still starting. It must end well before the relay stops
   * waiting for the command (30 s), or a message the member was told had failed would still be sent.
   */
  static STARTUP_WAIT_MS = 20_000;
  static STARTUP_RETRY_MS = 500;
  /** How long a new socket may wait for the gateway's connect.challenge before it is dropped and retried. */
  static HANDSHAKE_TIMEOUT_MS = 30_000;
  ready = false;
  private ws: WebSocket | null = null;
  private pending = new Map<string, Pending>();
  private mapper: OpenClawMapper;
  private threadsFile: string;
  private cfg: Config;
  private emit: Emit;

  constructor(cfg: Config, emit: Emit) {
    this.cfg = cfg;
    this.emit = emit;
    fs.mkdirSync(cfg.stateDir, { recursive: true, mode: 0o700 });
    this.threadsFile = path.join(cfg.stateDir, "openclaw-threads.json");
    let known: string[] = [];
    try {
      known = JSON.parse(fs.readFileSync(this.threadsFile, "utf8"));
    } catch {}
    this.mapper = new OpenClawMapper(Array.isArray(known) ? known : []);
  }

  private remember(threadId: string): void {
    if (this.mapper.known.has(threadId)) return;
    this.mapper.known.add(threadId);
    const tmp = this.threadsFile + ".next";
    fs.writeFileSync(tmp, JSON.stringify([...this.mapper.known]), { mode: 0o600 });
    fs.renameSync(tmp, this.threadsFile);
  }

  private device(): { deviceId: string; publicKey: string; privateKeyPem: string } {
    const file = path.join(this.cfg.stateDir, "openclaw-device.json");
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {}
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
    const raw = publicKey.export({ type: "spki", format: "der" }).subarray(-32);
    const id = {
      deviceId: crypto.createHash("sha256").update(raw).digest("hex"),
      publicKey: raw.toString("base64url"),
      privateKeyPem: String(privateKey.export({ type: "pkcs8", format: "pem" })),
    };
    fs.writeFileSync(file, JSON.stringify(id), { mode: 0o600 });
    return id;
  }

  start(): void {
    void (async () => {
      const dev = this.device();
      for (let attempt = 0; ; attempt++) {
        try {
          await this.connect(dev);
          return;
        } catch (e) {
          // A cold gateway answers a retryable UNAVAILABLE ("gateway starting") for a minute or two.
          if (attempt % 10 === 0) log(`the OpenClaw gateway is not ready (${clip((e as Error).message, 120)})`);
          await sleep(Math.min(backoff(attempt), 5_000));
        }
      }
    })();
  }

  private connect(dev: { deviceId: string; publicKey: string; privateKeyPem: string }): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(OPENCLAW_GATEWAY_URL);
      let settled = false;
      let admitted = false; // only an admitted socket becomes this.ws or triggers a reconnect
      const handshake = setTimeout(() => {
        if (settled) return;
        settled = true;
        ws.close();
        reject(new Error("the gateway sent no connect.challenge"));
      }, OpenClawAdapter.HANDSHAKE_TIMEOUT_MS);
      ws.onmessage = (m: MessageEvent) => {
        let f: Obj;
        try {
          f = JSON.parse(String(m.data));
        } catch {
          return;
        }
        if (f.type === "event" && f.event === "connect.challenge") {
          clearTimeout(handshake);
          if (settled) return;
          const nonce = String(f.payload?.nonce ?? "");
          const signedAt = Number(f.payload?.ts ?? Date.now());
          const client = { id: "gateway-client", version: BRIDGE_VERSION, platform: "linux", mode: "backend" };
          const payload = openClawSignaturePayload({ deviceId: dev.deviceId, clientId: client.id, mode: client.mode,
            role: "operator", scopes: OPENCLAW_SCOPES, signedAt, nonce, platform: client.platform });
          const signature = crypto.sign(null, Buffer.from(payload, "utf8"), dev.privateKeyPem).toString("base64url");
          this.once("connect", {
            minProtocol: 4, maxProtocol: 4, client, role: "operator", scopes: OPENCLAW_SCOPES, caps: OPENCLAW_CAPS,
            commands: [], permissions: {}, auth: { password: this.cfg.gatewayPassword },
            userAgent: `musher-chat-bridge/${BRIDGE_VERSION}`,
            device: { id: dev.deviceId, publicKey: dev.publicKey, signature, signedAt, nonce },
          }, ws).then(() => {
            settled = admitted = true;
            this.ws = ws;
            this.ready = true;
            log("connected to the OpenClaw gateway");
            this.emit({ type: "bridge.status", state: "connected" });
            resolve();
          }, (e: Error) => {
            settled = true;
            ws.close();
            reject(e);
          });
          return;
        }
        if (f.type === "res") {
          const p = this.pending.get(f.id);
          if (p) {
            this.pending.delete(f.id);
            clearTimeout(p.timer);
            if (f.ok) p.ok(f.payload ?? {});
            else p.no(openClawRefusal(f.error ?? {}));
          }
          return;
        }
        if (f.type === "event") this.onEvent(String(f.event), f.payload ?? {});
      };
      ws.onclose = () => {
        clearTimeout(handshake);
        if (!admitted) {
          if (!settled) {
            settled = true;
            reject(new Error("the gateway closed the socket before admitting the bridge"));
          }
          return;
        }
        this.ready = false;
        this.ws = null;
        for (const p of this.pending.values()) {
          clearTimeout(p.timer);
          p.no(new Error("the gateway closed the socket"));
        }
        this.pending.clear();
        log("the OpenClaw gateway closed the socket; reconnecting");
        this.emit({ type: "bridge.status", state: "harness-unavailable" });
        setTimeout(() => this.start(), 1_000);
      };
      ws.onerror = () => {};
    });
  }

  /**
   * One request on the admitted socket. OpenClaw admits the bridge a little before it serves chats, and until
   * then refuses a method without running it.
   */
  private request(method: string, params: Obj): Promise<Obj> {
    return whenStarted(() => this.once(method, params));
  }

  private once(method: string, params: Obj, ws: WebSocket | null = this.ws): Promise<Obj> {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new CommandError("harness-unavailable", "the OpenClaw gateway is not connected"));
    }
    const id = crypto.randomUUID();
    ws.send(JSON.stringify({ type: "req", id, method, params }));
    return new Promise((ok, no) => {
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) no(new Error(`${method} timed out`));
      }, 60_000);
      this.pending.set(id, { ok, no, timer });
    });
  }

  private onEvent(name: string, payload: Obj): void {
    const { events, final } = this.mapper.map(name, payload);
    for (const e of events) this.emit(e);
    if (final) {
      // The live final frame carries no usage; the turn's history rows do. It has no text either when OpenClaw saved
      // the answer before it, as in the first turn after a start: null then says that the text is not known.
      this.request("chat.history", { sessionKey: final.threadId, limit: 40 }).then(
        (h) => this.emit({ type: "turn.completed", ...final,
          text: final.text || openClawAnswer(h.messages ?? [], final.turnId), usage: openClawUsage(h.messages ?? [], final.turnId) }),
        () => this.emit({ type: "turn.completed", ...final, text: final.text || null, usage: null }),
      );
    }
  }

  async createThread() {
    const r = await this.request("sessions.create", { category: OPENCLAW_CATEGORY });
    const id = str(r.key) ?? str(r.sessionKey);
    if (!id) throw new CommandError("harness-error", "sessions.create returned no key");
    this.remember(id);
    return { thread: { id } };
  }

  async listThreads() {
    const r = await this.request("sessions.list", { limit: 200 });
    const rows: Obj[] = r.sessions ?? r.rows ?? [];
    const mine = rows.filter((s) => s?.category === OPENCLAW_CATEGORY || this.mapper.known.has(s?.key));
    for (const s of mine) if (typeof s.key === "string") this.remember(s.key);
    return { threads: mine.map(openClawThread) };
  }

  private own(threadId: string): void {
    if (!this.mapper.known.has(threadId)) throw new CommandError("not-found", "no such thread");
  }

  async messages(threadId: string) {
    this.own(threadId);
    const r = await this.request("chat.history", { sessionKey: threadId, limit: 200 });
    return { messages: openClawMessages(r.messages ?? []) };
  }

  async send(threadId: string, text: string, commandId: string) {
    this.own(threadId);
    const r = await this.request("chat.send", { sessionKey: threadId, message: text, idempotencyKey: commandId });
    const turnId = str(r.runId) ?? commandId;
    this.emit({ type: "turn.started", threadId, turnId, commandId });
    return { turnId };
  }

  async abort(threadId: string, turnId: string) {
    this.own(threadId);
    await this.request("chat.abort", { sessionKey: threadId, runId: turnId });
    return {};
  }

  /**
   * Only an approval raised in one of the bridge's own threads: the relay must not be able to answer one
   * the Control UI is showing. One the bridge does not hold (it restarted since the request) is looked up
   * among the gateway's pending approvals, which carry their session and kind.
   */
  async resolveApproval(approvalId: string, choice: Choice) {
    const held = this.mapper.approvals.get(approvalId) ?? await this.lookupApproval(approvalId);
    if (!held) throw new CommandError("not-found", "no such approval");
    await this.request("approval.resolve", { id: approvalId, kind: held.kind, decision: OPENCLAW_DECISION_OF[choice] });
    return {};
  }

  /** exec.approval.list and plugin.approval.list answer [{ id, request: { sessionKey, runId, … }, … }]. */
  private async lookupApproval(approvalId: string) {
    for (const kind of ["exec", "plugin"] as const) {
      const r: unknown = await this.request(`${kind}.approval.list`, {});
      const rows: Obj[] = Array.isArray(r) ? r : ((r as Obj)?.approvals ?? []);
      const row = rows.find((a) => a?.id === approvalId);
      if (row) return this.mapper.hold(kind, row);
    }
    return null;
  }
}

const HERMES_ENDED = new Set(["completed", "failed", "cancelled", "interrupted"]);

class RunIdle extends Error {
  constructor() {
    super(`the run did nothing for ${HermesAdapter.PATIENCE_MS / 60_000} minutes, so it was stopped`);
  }
}

/** A run being followed, and how far its events were heard. */
type Followed = HermesRun & {
  before: Obj | null;
  /** The number Hermes gave the last event. */
  seq: number | null;
  /** There was a sign of work. */
  began: boolean;
  /** Streams in a row with nothing new. */
  empty: number;
};

export class HermesAdapter implements Adapter {
  /** Hermes sends a keepalive comment every 10 s on a run's events; this long with no byte means it is gone. */
  static FOLLOW_IDLE_MS = 60_000;
  /**
   * How long a run may show no sign of work. After Hermes died in a run it keeps the next one out of the thread for
   * up to five minutes, and sends only keepalives. An answer that comes after those is still wanted.
   */
  static PATIENCE_MS = 600_000;
  /** How many streams of a run in a row may end with nothing new in them. */
  static MAX_EMPTY_STREAMS = 3;
  ready = false;
  /** Unfinished runs kept at most; the oldest go first (threads nobody returned to). */
  static MAX_OPEN_RUNS = 200;
  private approvals = new Map<string, { turnId: string; generation: unknown }>();
  /** Run id to thread id, for runs this bridge started and has not seen end. On disk, so a restart keeps it. */
  private open: Map<string, string>;
  private openFile: string;

  private cfg: Config;
  private emit: Emit;
  private fetcher: typeof fetch;

  constructor(cfg: Config, emit: Emit, fetcher: typeof fetch = fetch) {
    this.cfg = cfg;
    this.emit = emit;
    this.fetcher = fetcher;
    fs.mkdirSync(cfg.stateDir, { recursive: true, mode: 0o700 });
    this.openFile = path.join(cfg.stateDir, "hermes-runs.json");
    try {
      this.open = new Map(JSON.parse(fs.readFileSync(this.openFile, "utf8")));
    } catch {
      this.open = new Map(); // no file yet, or one cut short
    }
  }

  private saveOpen(): void {
    for (const id of this.open.keys()) {
      if (this.open.size <= HermesAdapter.MAX_OPEN_RUNS) break;
      this.open.delete(id);
    }
    const tmp = `${this.openFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify([...this.open]), { mode: 0o600 });
    fs.renameSync(tmp, this.openFile);
  }

  private forget(turnId: string): void {
    if (this.open.delete(turnId)) this.saveOpen();
  }

  /**
   * Hermes marks a run it lost in a restart `unknown` and blocks the thread until a client discards it. A
   * message sent meanwhile is queued, and would run once the block clears, long after the member was told
   * it failed. So before a new message is sent, the thread's queued runs are cancelled and only then its lost
   * ones discarded. Nothing old runs: the member decides whether to ask again.
   */
  private async discardLostRuns(threadId: string): Promise<void> {
    const queued: string[] = [];
    const lost: Obj[] = [];
    for (const [turnId, thread] of [...this.open]) {
      if (thread !== threadId) continue;
      let run: Obj;
      try {
        run = await this.call("GET", `/v1/runs/${encodeURIComponent(turnId)}`);
      } catch (e) {
        if (!(e instanceof CommandError && e.code === "not-found")) throw e;
        this.forget(turnId);
        continue;
      }
      if (run.status === "unknown") lost.push({ ...run, turnId });
      else if (run.status === "queued") queued.push(turnId);
      else if (HERMES_ENDED.has(run.status)) this.forget(turnId);
    }
    if (lost.length === 0) return; // a run queued behind a live one is an ordinary wait
    for (const turnId of queued) {
      await this.call("POST", `/v1/runs/${encodeURIComponent(turnId)}/stop`, {});
      this.forget(turnId);
    }
    for (const run of lost) {
      await this.call("POST", `/v1/runs/${encodeURIComponent(run.turnId)}/resolve-unknown`,
        { admission_id: run.admission_id, execution_generation: run.execution_generation });
      this.forget(run.turnId);
    }
    log(`discarded ${lost.length} run(s) Hermes lost in a restart and ${queued.length} queued behind them`);
  }

  private key(): string {
    const k = hermesApiKey(fs.readFileSync(this.cfg.hermesEnvFile, "utf8"));
    if (!k) throw new CommandError("harness-unavailable", "the Hermes API key is not written yet");
    return k;
  }

  private call(method: string, pathname: string, body?: Obj, headers: Obj = {}): Promise<Obj> {
    return whenStarted(() => this.once(method, pathname, body, headers));
  }

  private async once(method: string, pathname: string, body?: Obj, headers: Obj = {}): Promise<Obj> {
    const r = await this.fetcher(new URL(pathname, HERMES_API_URL), {
      method, redirect: "error", signal: AbortSignal.timeout(60_000),
      headers: { authorization: `Bearer ${this.key()}`, "content-type": "application/json", ...headers },
      body: body ? JSON.stringify(body) : null,
    });
    const text = await r.text();
    if (r.status === 404) throw new CommandError("not-found", `${method} ${pathname.split("?")[0]} answered 404`);
    if (!r.ok) {
      const detail = `${method} ${pathname.split("?")[0]} answered ${r.status}`;
      // Hermes says when to come back only of what it did not do.
      if (r.status === 503 && r.headers.has("retry-after")) throw new GatewayStarting(detail);
      throw new CommandError("harness-error", detail);
    }
    return text ? JSON.parse(text) : {};
  }

  start(): void {
    void (async () => {
      for (let attempt = 0; ; attempt++) {
        try {
          await this.call("GET", "/v1/capabilities");
          this.ready = true;
          log("connected to the Hermes API server");
          this.emit({ type: "bridge.status", state: "connected" });
          return;
        } catch (e) {
          if (attempt % 10 === 0) log(`the Hermes API server is not ready (${clip((e as Error).message, 120)})`);
          await sleep(Math.min(backoff(attempt), 5_000));
        }
      }
    })();
  }

  async createThread() {
    const r = await this.call("POST", "/api/sessions", {});
    const id = str(r.session?.id) ?? str(r.id);
    if (!id) throw new CommandError("harness-error", "POST /api/sessions returned no id");
    return { thread: { id } };
  }

  async listThreads() {
    const r = await this.call("GET", "/api/sessions?source=api_server&limit=200");
    const rows: Obj[] = r.data ?? r.sessions ?? [];
    return { threads: rows.map(hermesThread) };
  }

  async messages(threadId: string) {
    await this.own(threadId);
    return { messages: hermesMessages(await this.call("GET",
      `/api/sessions/${encodeURIComponent(threadId)}/messages?limit=200&order=oldest`)) };
  }

  private async sessionRow(threadId: string): Promise<Obj | null> {
    try {
      return hermesSessionRow(await this.call("GET", `/api/sessions/${encodeURIComponent(threadId)}`), threadId);
    } catch {
      return null;
    }
  }

  /** Only the API server's own sessions are chat threads: never a messaging platform's. */
  private async own(threadId: string): Promise<Obj> {
    const row = await this.sessionRow(threadId);
    if (!row || (typeof row.source === "string" && row.source !== "api_server")) {
      throw new CommandError("not-found", "no such thread");
    }
    return row;
  }

  async send(threadId: string, text: string, commandId: string) {
    const before = await this.own(threadId);
    await this.discardLostRuns(threadId);
    const r = await this.call("POST", "/v1/runs", { input: text, session_id: threadId }, { "Idempotency-Key": commandId });
    const turnId = str(r.run_id);
    if (!turnId) throw new CommandError("harness-error", "POST /v1/runs returned no run id");
    this.open.set(turnId, threadId);
    this.saveOpen();
    this.emit({ type: "turn.started", threadId, turnId, commandId });
    void this.follow({ threadId, turnId, before, seq: null, began: false, empty: 0 });
    return { turnId };
  }

  /** Sends what happens in a run, and always an end of it. */
  private async follow(run: Followed): Promise<void> {
    try {
      for (;;) {
        try {
          return await this.events(run);
        } catch (e) {
          if (await this.settle(run, e as Error)) return;
        }
      }
    } catch (e) {
      // Hermes may go on with the run, so it stays in the file: the thread's next message asks what became of it.
      this.emit({ type: "turn.failed", threadId: run.threadId, turnId: run.turnId,
        problem: { code: "harness-error", detail: clip((e as Error).message) } });
    }
  }

  /**
   * Asks what became of a run whose events broke off. True: it had ended, and its end is sent. False: its events are
   * worth another try. Throws why the turn fails. The message is never sent again: the agent could act on it twice.
   */
  private async settle(run: Followed, why: Error): Promise<boolean> {
    const url = `/v1/runs/${encodeURIComponent(run.turnId)}`;
    const state = await this.call("GET", url).catch(() => {
      throw why; // it says more than that Hermes does not answer now
    });
    if (state.status === "unknown") throw new Error("Hermes lost the run when it started anew");
    // The state has what the last event would have had.
    if (HERMES_ENDED.has(state.status)) return this.pass(run, { ...state, event: `run.${state.status}` });
    if (why instanceof RunIdle) {
      if (state.status === "queued") return false; // another run of the thread has its turn first
      // The member is told that it failed, so it must not act later.
      await this.call("POST", `${url}/stop`, {}).catch((e: Error) => log(`cannot stop an idle run: ${clip(e.message, 120)}`));
      throw why;
    }
    // Without a number to go on from, Hermes would tell everything again.
    if (++run.empty >= HermesAdapter.MAX_EMPTY_STREAMS || (run.began && run.seq === null)) throw why;
    await sleep(backoff(run.empty - 1));
    return false;
  }

  /** Sends what one event means. True: it was the run's last. */
  private async pass(run: Followed, ev: Obj): Promise<boolean> {
    const out = mapHermesEvent(ev, run);
    if (out.approval) this.approvals.set(out.approval.id, { turnId: run.turnId, generation: out.approval.generation });
    if (out.terminal) this.forget(run.turnId);
    for (const e of out.events) this.emit(e);
    if (out.terminal === "completed") this.emit(hermesCompleted(ev, run, run.before, await this.sessionRow(run.threadId)));
    return Boolean(out.terminal);
  }

  /** Passes on a run's events, from where they were last heard, until its last one. Throws when they break off. */
  private async events(run: Followed): Promise<void> {
    const abort = new AbortController();
    let stopped: Error | null = null;
    const stopAfter = (ms: number, why: Error) => setTimeout(() => {
      stopped = why;
      abort.abort();
    }, ms);
    const silent = new Error(`the run's event stream was silent for ${HermesAdapter.FOLLOW_IDLE_MS / 1000} s`);
    let watchdog = stopAfter(HermesAdapter.FOLLOW_IDLE_MS, silent);
    const patience = run.began ? undefined : stopAfter(HermesAdapter.PATIENCE_MS, new RunIdle());
    try {
      const from = run.seq === null ? "" : `?last_seq=${run.seq}`;
      const res = await this.fetcher(new URL(`/v1/runs/${encodeURIComponent(run.turnId)}/events${from}`, HERMES_API_URL), {
        redirect: "error", signal: abort.signal,
        headers: { authorization: `Bearer ${this.key()}`, accept: "text/event-stream" } });
      if (!res.ok || !res.body) throw new Error(`the run's events answered ${res.status}`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        clearTimeout(watchdog);
        watchdog = stopAfter(HermesAdapter.FOLLOW_IDLE_MS, silent);
        buffer += decoder.decode(value, { stream: true });
        const { frames, rest } = sseFrames(buffer);
        buffer = rest;
        if (buffer.length > MAX_SSE_BUFFER) {
          abort.abort();
          throw new Error("the run's event stream sent over 1 MiB without ending a frame");
        }
        for (const data of frames) {
          let ev: Obj;
          try {
            ev = JSON.parse(data);
          } catch {
            continue;
          }
          run.empty = 0;
          run.seq = num(ev.seq) ?? run.seq;
          run.began ||= ev.event !== "run.queued";
          if (run.began) clearTimeout(patience);
          if (await this.pass(run, ev)) {
            await reader.cancel().catch(() => {});
            return;
          }
        }
      }
      throw new Error("the run's event stream ended before the run did");
    } catch (e) {
      throw stopped ?? e;
    } finally {
      clearTimeout(watchdog);
      clearTimeout(patience);
    }
  }

  async abort(threadId: string, turnId: string) {
    await this.own(threadId);
    await this.call("POST", `/v1/runs/${encodeURIComponent(turnId)}/stop`, {});
    return {};
  }

  async resolveApproval(approvalId: string, choice: Choice) {
    const held = this.approvals.get(approvalId);
    if (!held) throw new CommandError("not-found", "no such approval");
    await this.call("POST", `/v1/runs/${encodeURIComponent(held.turnId)}/approval`,
      { request_id: approvalId, execution_generation: held.generation, choice });
    this.approvals.delete(approvalId);
    return {};
  }
}

// ------------------------------------------------------------------------------------- dispatch and main

/** How long to stay off after stream.superseded: the relay's retryAfterSec, 300 s if it sent none, at most an hour. */
export function supersededWaitMs(retryAfterSec: unknown): number {
  const sec = typeof retryAfterSec === "number" && Number.isFinite(retryAfterSec) && retryAfterSec >= 1
    ? Math.min(retryAfterSec, 3600) : 300;
  return Math.round(sec * 1000);
}

/** SHA-256 hex of threadId, a newline and text: the relay's `digest` of a message.send. */
export function messageDigest(threadId: unknown, text: unknown): string {
  return crypto.createHash("sha256").update(`${String(threadId ?? "")}\n${String(text ?? "")}`).digest("hex");
}

/**
 * Delivery is at least once: a member's retried send comes again under the same commandId. For COMMAND_ID_WINDOW_MS
 * after an id is first seen, each further delivery is answered with the first delivery's command.result, without
 * running the command again. A message.send repeated with another message under that id is refused with
 * command-reused. A result of harness-unavailable is not kept: nothing ran, so a retry once the harness is up runs.
 */
export class CommandWindow {
  static readonly COMMAND_ID_WINDOW_MS = 600_000;
  static readonly MAX_IDS = 5000;
  private held = new Map<string, { at: number; digest: string | null; result: Promise<Draft> }>();
  now: () => number = Date.now;

  run(c: Command, exec: () => Promise<Draft>): Promise<Draft> {
    const now = this.now();
    for (const [id, h] of this.held) {
      if (now - h.at < CommandWindow.COMMAND_ID_WINDOW_MS && this.held.size <= CommandWindow.MAX_IDS) break;
      this.held.delete(id); // the Map keeps insertion order: the oldest go first
    }
    const digest = c.type === "message.send" ? messageDigest(c.threadId, c.text) : null;
    const prior = this.held.get(c.commandId);
    if (prior) {
      if (prior.digest !== digest) {
        return Promise.resolve({ type: "command.result", commandId: c.commandId, ok: false,
          error: { code: "command-reused", detail: "this commandId was used for another command" } });
      }
      return prior.result;
    }
    const result = exec().then((r) => {
      if (r.ok === false && (r.error as Obj | undefined)?.code === "harness-unavailable") this.held.delete(c.commandId);
      return r;
    });
    this.held.set(c.commandId, { at: now, digest, result });
    return result;
  }
}

const CHOICES = new Set(["once", "always", "deny"]);

/** Runs one command and returns its command.result event. Every command gets exactly one. */
export async function dispatch(adapter: Adapter, c: Command): Promise<Draft> {
  const result = (r: Obj): Draft => ({ type: "command.result", commandId: c.commandId, ok: true, result: r });
  const need = (v: unknown, name: string): string => {
    if (typeof v !== "string" || v === "" || v.length > 512) throw new CommandError("invalid-command", `${name} is required`);
    return v;
  };
  try {
    if (!adapter.ready) throw new CommandError("harness-unavailable", "the harness is not ready");
    switch (c.type) {
      case "thread.create": return result(await adapter.createThread());
      case "thread.list": return result(await adapter.listThreads());
      case "thread.messages": return result(await adapter.messages(need(c.threadId, "threadId")));
      case "message.send": {
        if (typeof c.text !== "string" || c.text.trim() === "") throw new CommandError("invalid-command", "text is required");
        return result(await adapter.send(need(c.threadId, "threadId"), c.text, c.commandId));
      }
      case "turn.abort": return result(await adapter.abort(need(c.threadId, "threadId"), need(c.turnId, "turnId")));
      case "approval.resolve": {
        if (!CHOICES.has(String(c.choice))) throw new CommandError("invalid-command", "choice must be once, always or deny");
        return result(await adapter.resolveApproval(need(c.approvalId, "approvalId"), c.choice as Choice));
      }
      default: throw new CommandError("unsupported", `unknown command type ${clip(String(c.type), 64)}`);
    }
  } catch (e) {
    const code = e instanceof CommandError ? e.code : "harness-error";
    return { type: "command.result", commandId: c.commandId, ok: false, error: { code, detail: clip((e as Error).message) } };
  }
}

/** Returns without doing anything when the bridge is not configured. */
export async function main(argv = process.argv.slice(1), env = process.env): Promise<void> {
  let cfg: Config | null;
  try {
    cfg = configFromEnv(argv.filter((a) => a !== "--"), env);
  } catch (e) {
    log(`not starting: ${(e as Error).message}`);
    process.exitCode = 78; // EX_CONFIG: the launcher does not restart a misconfigured bridge
    return;
  }
  if (!cfg) return;
  const relay = new Relay(cfg.relayBase, cfg.key, cfg.harness);
  const adapter: Adapter = cfg.harness === "openclaw" ? new OpenClawAdapter(cfg, relay.emit) : new HermesAdapter(cfg, relay.emit);
  log(`starting ${BRIDGE_VERSION} for ${cfg.harness}`);
  adapter.start();
  const ids = new CommandWindow();
  await relay.commands(
    (c) => void ids.run(c, () => dispatch(adapter, c)).then(relay.emit),
    () => relay.emit({ type: "bridge.status", state: adapter.ready ? "connected" : "harness-unavailable" }),
  );
  await relay.flush();
  process.exit(0);
}
