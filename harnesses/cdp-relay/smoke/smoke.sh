#!/usr/bin/env bash
# Runs musher-agent-openclaw's web component against a real AIO Sandbox, both at the images the item pins, and
# drives OpenClaw's own browser tool through the CDP relay. Needs Docker and about 9 GB of images; not part of
# `task check`. Run it under `heavy --light` in the dev container whenever the relay or either pin changes:
#
#   task cdp-relay:smoke
#
# It checks: /json/version through the relay is rewritten to loopback; `openclaw browser open` and `snapshot`
# work (a WebSocket session and a navigation); no Chromium runs in the web container, which is held to
# general.standard.nano's 1.9 GiB; the sandbox's key never appears in the web container's log; and after a
# restart the relay and the browser come back.
#
# BROWSER_NO_SANDBOX=--no-sandbox is for Docker hosts that refuse Chromium's user namespaces (this dev container's
# does); a Musher computer node does not need it, and the blueprint does not set it.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
ITEM="$REPO/harnesses/templates/musher-agent-openclaw/.musher"
RUN="cdp-relay-smoke-$$"
WORK="$(mktemp -d)"

cleanup() {
  status=$?
  if [ "$status" -ne 0 ]; then docker logs "$RUN-web" > "$WORK/web.log" 2>&1 || true; echo "smoke: logs in $WORK" >&2; fi
  docker rm -f "$RUN-web" "$RUN-computer" "$RUN-model" >/dev/null 2>&1 || true
  docker network rm "$RUN" >/dev/null 2>&1 || true
  [ "$status" -ne 0 ] || rm -rf "$WORK"
  exit "$status"
}
trap cleanup EXIT INT TERM

node --disable-warning=ExperimentalWarning "$REPO/harnesses/chat-bridge/smoke/component.ts" \
  "$ITEM/components/openclaw.yaml" "$WORK/web"
WEB_IMG="$(cat "$WORK/web/image")"
COMPUTER_IMG="$(node -e "const y=require('yaml');console.log(y.parse(require('fs').readFileSync(process.argv[1],'utf8')).spec.workload.source.image)" \
  "$ITEM/components/aio-sandbox.yaml")"
KEY="smoke-$(openssl rand -hex 16)"
mapfile -d '' ARGV < "$WORK/web/argv"

docker network create "$RUN" >/dev/null
docker run -d --name "$RUN-computer" --network "$RUN" --network-alias computer --memory 3g --shm-size 1g \
  -e BROWSER_NO_SANDBOX=--no-sandbox -e SANDBOX_API_KEY="$KEY" "$COMPUTER_IMG" >/dev/null
docker run -d --name "$RUN-model" --network "$RUN" --network-alias model -e LOG_DIR=/tmp \
  -v "$REPO/harnesses/chat-bridge/smoke:/smoke:ro" --entrypoint node "$WEB_IMG" /smoke/stub-model.mjs >/dev/null
docker run -d --name "$RUN-web" --network "$RUN" --memory 1946m --env-file "$WORK/web/env" \
  -e LLM_BASE_URL=http://model:9000/v1 -e LLM_API_KEY=stub-not-a-key -e LLM_MODEL=stub/model -e MUSHER_CHEAP_MODEL= \
  -e OPENCLAW_GATEWAY_PASSWORD="$(openssl rand -hex 16)" -e OPENCLAW_PUBLIC_ORIGIN=https://openclaw.smoke.invalid \
  -e 'OPENCLAW_TRUSTED_PROXIES=["10.255.255.1/32"]' -e OPENCLAW_IDENTITY_HEADER=x-musher-viewer \
  -e MUSHER_MCP_SERVER_URL=http://computer:8080/mcp -e MUSHER_MCP_SERVER_NAME=computer -e MUSHER_MCP_SERVER_TOKEN="$KEY" \
  "$WEB_IMG" "${ARGV[@]}" >/dev/null

# Waits for the gateway's boot number $1 to log "http server listening", and the sandbox's browser to answer.
wait_ready() {
  for _ in $(seq 1 120); do
    if [ "$(docker logs "$RUN-web" 2>&1 | grep -c '\[gateway\] http server listening')" -ge "$1" ] \
      && docker exec "$RUN-web" node -e "fetch('http://127.0.0.1:18780/json/version').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"; then
      return 0
    fi
    sleep 3
  done
  echo "smoke: boot $1 did not become ready" >&2
  return 1
}
oc() { docker exec "$RUN-web" sh -c 'cd /app && node dist/index.js browser --password "$OPENCLAW_GATEWAY_PASSWORD" "$@"' oc "$@"; }

drive() {
  local ws
  ws="$(docker exec "$RUN-web" node -e "fetch('http://127.0.0.1:18780/json/version').then(r=>r.json()).then(j=>console.log(j.webSocketDebuggerUrl))")"
  case "$ws" in ws://127.0.0.1:18780/devtools/browser/*) echo "smoke: /json/version rewritten: $ws" ;;
    *) echo "smoke: /json/version not rewritten: $ws" >&2; return 1 ;; esac
  # Just after a boot the CLI can meet the state database's maintenance window; give it a minute.
  local i
  for i in $(seq 1 12); do oc open "$1" 2>&1 | grep -q "opened: $1" && break; sleep 5; done
  [ "$i" -lt 12 ] || { echo "smoke: browser open $1 failed" >&2; return 1; }
  oc snapshot | grep -q 'documentation examples' || { echo "smoke: snapshot of $1 lacks its text" >&2; return 1; }
  echo "smoke: OpenClaw's browser opened $1 in the computer and read it"
}

wait_ready 1
drive https://example.com/

# Executable names only (argv[0]): the inlined relay and bridge carry base64 that can spell anything.
EXES="$(docker exec "$RUN-web" sh -c 'for p in /proc/[0-9]*; do tr "\0" "\n" < "$p/cmdline" 2>/dev/null | head -n 1; done' | sort | uniq -c)"
echo "$EXES" | sed 's/^/smoke: web process: /'
if echo "$EXES" | grep -qiE 'chrom|headless_shell'; then
  echo "smoke: a browser process runs in the web container" >&2
  exit 1
fi
echo "smoke: no browser process in the web container"
echo "smoke: web memory peak $(( $(docker exec "$RUN-web" cat /sys/fs/cgroup/memory.peak) / 1048576 )) MiB of 1946"
if docker logs "$RUN-web" 2>&1 | grep -qF "$KEY"; then echo "smoke: the sandbox key is in the web log" >&2; exit 1; fi
docker logs "$RUN-web" 2>&1 | grep '^cdp-relay:' | sort | uniq -c | sed 's/^/smoke: relay log: /' | head -5

docker restart "$RUN-web" >/dev/null
wait_ready 2
drive https://example.org/
echo "smoke: passed"
