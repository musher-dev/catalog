#!/usr/bin/env bash
# Runs musher-agent-hermes's web component against a real AIO Sandbox, both at the images the item pins, and
# calls Hermes's own browser_exec tool through the CDP relay. Needs Docker; not part of `task check`. Run it under
# `heavy --light` whenever the relay or either pin changes:
#
#   task cdp-relay:smoke:hermes
#
# It checks: the boot points browser.cdp_url at the relay; browser_exec opens a page in the computer and reads its
# title; no browser process runs in the web container; the sandbox's key is not in the web log; and after a restart
# the relay and the browser come back. BROWSER_NO_SANDBOX: see smoke.sh.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
ITEM="$REPO/hosted-agents/templates/musher-agent-hermes/.musher"
RUN="cdp-relay-hermes-$$"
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

node --disable-warning=ExperimentalWarning "$REPO/agents/chat-bridge/smoke/component.ts" \
  "$ITEM/components/hermes-agent.yaml" "$WORK/web"
WEB_IMG="$(cat "$WORK/web/image")"
COMPUTER_IMG="$(node -e "const y=require('yaml');console.log(y.parse(require('fs').readFileSync(process.argv[1],'utf8')).spec.workload.source.image)" \
  "$ITEM/components/aio-sandbox.yaml")"
NODE_IMG="$(node -e "const y=require('yaml');console.log(y.parse(require('fs').readFileSync(process.argv[1],'utf8')).spec.workload.source.image)" \
  "$REPO/hosted-agents/templates/musher-agent-openclaw/.musher/components/openclaw.yaml")"
KEY="smoke-$(openssl rand -hex 16)"
mapfile -d '' ARGV < "$WORK/web/argv"

docker network create "$RUN" >/dev/null
docker run -d --name "$RUN-computer" --network "$RUN" --network-alias computer --memory 3g --shm-size 1g \
  -e BROWSER_NO_SANDBOX=--no-sandbox -e SANDBOX_API_KEY="$KEY" "$COMPUTER_IMG" >/dev/null
docker run -d --name "$RUN-model" --network "$RUN" --network-alias model -e LOG_DIR=/tmp \
  -v "$REPO/agents/chat-bridge/smoke:/smoke:ro" --entrypoint node "$NODE_IMG" /smoke/stub-model.mjs >/dev/null
docker run -d --name "$RUN-web" --network "$RUN" --memory 3900m --env-file "$WORK/web/env" \
  -e LLM_BASE_URL=http://model:9000/v1 -e LLM_API_KEY=stub-not-a-key -e LLM_MODEL=stub/model -e MUSHER_CHEAP_MODEL= \
  -e HERMES_DASHBOARD=0 -e MUSHER_MCP_SERVER_URL=http://computer:8080/mcp -e MUSHER_MCP_SERVER_NAME=computer \
  -e HERMES_CUSTOM_MUSHER_MCP_SERVER_API_KEY="$KEY" "$WEB_IMG" "${ARGV[@]}" >/dev/null
docker cp "$HERE/hermes-drive.py" "$RUN-web:/tmp/hermes-drive.py"

# Waits for boot number $1 to log the relay listening, and the sandbox's browser to answer through it.
wait_ready() {
  for _ in $(seq 1 100); do
    if [ "$(docker logs "$RUN-web" 2>&1 | grep -c '^cdp-relay: listening')" -ge "$1" ] \
      && docker exec "$RUN-web" node -e "fetch('http://127.0.0.1:18780/json/version').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"; then
      return 0
    fi
    sleep 3
  done
  echo "smoke: boot $1 did not become ready" >&2
  return 1
}

drive() {
  local out
  out="$(docker exec -u hermes -e HERMES_HOME=/opt/data -e HOME=/opt/data -w /opt/hermes "$RUN-web" \
    /opt/hermes/.venv/bin/python /tmp/hermes-drive.py "$1" 2>&1 | tail -n 1)"
  case "$out" in *'"success": true'*'Example Domain'*) echo "smoke: Hermes's browser_exec read $1 from the computer" ;;
    *) echo "smoke: browser_exec on $1 failed: $out" >&2; return 1 ;; esac
}

wait_ready 1
docker logs "$RUN-web" 2>&1 | grep -q "Browser: the computer's Chromium" || { echo "smoke: browser.cdp_url not set" >&2; exit 1; }
drive https://example.com/

EXES="$(docker exec "$RUN-web" sh -c 'for p in /proc/[0-9]*; do tr "\0" "\n" < "$p/cmdline" 2>/dev/null | head -n 1; done' | sort | uniq -c)"
if echo "$EXES" | grep -qiE 'chrom|headless_shell'; then echo "smoke: a browser process runs in the web container" >&2; echo "$EXES" >&2; exit 1; fi
echo "smoke: no browser process in the web container"
if docker logs "$RUN-web" 2>&1 | grep -qF "$KEY"; then echo "smoke: the sandbox key is in the web log" >&2; exit 1; fi
docker logs "$RUN-web" 2>&1 | grep '^cdp-relay:' | sort | uniq -c | sed 's/^/smoke: relay log: /' | head -5

docker restart "$RUN-web" >/dev/null
docker cp "$HERE/hermes-drive.py" "$RUN-web:/tmp/hermes-drive.py"
wait_ready 2
drive https://example.org/
echo "smoke: passed"
