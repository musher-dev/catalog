// Stub OpenAI-compatible model for the chat bridge smoke test. No real model is called.
// - GET  /v1/models                -> one model, "stub/model"
// - POST /v1/chat/completions      -> a scripted answer, streamed or not
// - GET  /page                     -> a page whose text only a browser that runs scripts can make
// Every request body is written to $LOG_DIR/<n>-<tag>.json, so request prefixes can be compared.
// Script, from the user messages since the last assistant message (OpenClaw adds a runtime-context
// message after the member's): after a tool result, answer in text; "APPROVE" calls a command tool with
// a command that needs a person; "HANG" is never answered the first time (a restart cuts it off); "TOOL" calls a file-reading tool; "BROWSE" calls Hermes's browser tool; anything else gets an echo.
import http from "node:http";
import fs from "node:fs";

const LOG_DIR = process.env.LOG_DIR || "/logs";
const PORT = Number(process.env.PORT || 9000);
fs.mkdirSync(LOG_DIR, { recursive: true });
let n = 0;
let hung = false;

const READ_TOOLS = ["read", "read_file", "file_read"];

function pickTool(tools) {
  const names = (tools || []).map((t) => t?.function?.name).filter(Boolean);
  for (const want of READ_TOOLS) if (names.includes(want)) return want;
  return null;
}

function textOf(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((p) => p?.text || "").join("");
  return "";
}

function decide(body) {
  const msgs = body.messages || [];
  const last = msgs[msgs.length - 1] || {};
  if (last.role === "tool") return { text: "I read the file. The stub says: done reading." };
  // The new turn is every user message after the last assistant one (OpenClaw appends a
  // separate runtime-context user message after the member's own).
  const lastAsst = msgs.map((m) => m.role).lastIndexOf("assistant");
  const turnUsers = msgs.slice(lastAsst + 1).filter((m) => m.role === "user");
  const said = turnUsers.map((m) => textOf(m.content)).join(" ").replace(/^\[[^\]]*\]\s*/, "");
  if (said.includes("HANG") && (!hung || said.includes("HANG again"))) {
    hung = true;
    return { hang: true, text: "" };
  }
  if (said.includes("APPROVE")) {
    const names = (body.tools || []).map((t) => t?.function?.name);
    // A command that needs a human: OpenClaw exec with a per-call ask, Hermes' recursive-delete guard.
    if (names.includes("exec")) return { tool: "exec", args: { command: "rm -r /tmp/musher-approval-probe", ask: "always" } };
    if (names.includes("terminal")) return { tool: "terminal", args: { command: "rm -r /tmp/musher-approval-probe" } };
    return { text: "No command tool was offered." };
  }
  if (said.includes("BROWSE")) {
    const code = 'new_tab("http://model:9000/page")\nwait_for_load()\nprint(js("document.body.innerText"))';
    return { tool: "browser_exec", args: { code } };
  }
  if (said.includes("TOOL")) {
    const tool = pickTool(body.tools);
    if (tool) {
      const args = tool === "read" ? { path: "/etc/hostname" } : { path: "/etc/hostname" };
      return { tool, args };
    }
    return { text: "No read tool was offered." };
  }
  return { text: "Hello from the stub model. You said: " + said.slice(0, 60) };
}

function usage(body) {
  const chars = JSON.stringify(body.messages || []).length + JSON.stringify(body.tools || []).length;
  const prompt = Math.ceil(chars / 4);
  return { prompt_tokens: prompt, completion_tokens: 12, total_tokens: prompt + 12,
    prompt_tokens_details: { cached_tokens: 0 } };
}

const server = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    if (req.method === "GET" && req.url.endsWith("/models")) {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ object: "list", data: [{ id: "stub/model", object: "model", owned_by: "stub" }] }));
    }
    if (req.method === "GET" && req.url === "/page") {
      res.writeHead(200, { "content-type": "text/html" });
      return res.end('<title>stub</title><script>document.write("rendered " + 6 * 7 + " by " + navigator.userAgent)</script>');
    }
    if (req.method !== "POST" || !req.url.endsWith("/chat/completions")) {
      res.writeHead(404); return res.end("not found");
    }
    let body;
    try { body = JSON.parse(raw); } catch { res.writeHead(400); return res.end("bad json"); }
    n += 1;
    const d = decide(body);
    const tag = d.tool ? "tool-" + d.tool : d.hang ? "hang" : "text";
    fs.writeFileSync(`${LOG_DIR}/${String(n).padStart(3, "0")}-${tag}.json`, JSON.stringify({
      at: new Date().toISOString(), url: req.url, headers: req.headers, body }, null, 2));
    if (d.hang) return; // the socket stays open until the harness goes away
    const id = "chatcmpl-stub-" + n;
    const model = body.model || "stub/model";
    const created = Math.floor(Date.now() / 1000);
    const u = usage(body);
    if (!body.stream) {
      const message = d.tool
        ? { role: "assistant", content: null, tool_calls: [{ id: "call_" + n, type: "function",
            function: { name: d.tool, arguments: JSON.stringify(d.args) } }] }
        : { role: "assistant", content: d.text };
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ id, object: "chat.completion", created, model,
        choices: [{ index: 0, message, finish_reason: d.tool ? "tool_calls" : "stop" }], usage: u }));
    }
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    const send = (obj) => res.write("data: " + JSON.stringify(obj) + "\n\n");
    const chunk = (delta, finish = null) => ({ id, object: "chat.completion.chunk", created, model,
      choices: [{ index: 0, delta, finish_reason: finish }] });
    const parts = [];
    if (d.tool) {
      parts.push(chunk({ role: "assistant", content: null, tool_calls: [{ index: 0, id: "call_" + n,
        type: "function", function: { name: d.tool, arguments: "" } }] }));
      parts.push(chunk({ tool_calls: [{ index: 0, function: { arguments: JSON.stringify(d.args) } }] }));
      parts.push(chunk({}, "tool_calls"));
    } else {
      parts.push(chunk({ role: "assistant", content: "" }));
      for (const w of d.text.match(/.{1,8}/g)) parts.push(chunk({ content: w }));
      parts.push(chunk({}, "stop"));
    }
    if (body.stream_options?.include_usage) {
      parts.push({ id, object: "chat.completion.chunk", created, model, choices: [], usage: u });
    }
    let i = 0;
    const tick = () => {
      if (i < parts.length) { send(parts[i++]); setTimeout(tick, 30); }
      else { res.write("data: [DONE]\n\n"); res.end(); }
    };
    tick();
  });
});
server.listen(PORT, "0.0.0.0", () => console.log("stub model on", PORT, "logging to", LOG_DIR));
