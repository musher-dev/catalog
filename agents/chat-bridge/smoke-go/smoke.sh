#!/usr/bin/env bash
# Chat bridge smoke test: the hosted agents' OpenClaw and Hermes images, booted with their own component
# commands and the Go bridge in place of the script, a stub model (no spend) and a stub relay over HTTPS.
# drive.ts then runs the scenario against each and checks every event against the contract.
#
# SMOKE_AGENTS says which to run: openclaw, hermes, or both, which is the default.
#
#   task bridge:smoke                (locally: heavy --light -- agents/chat-bridge/smoke/smoke.sh)
#
# Needs Docker and about 8 GB of images. It is not in CI: the two images alone take minutes to pull, and
# OpenClaw takes about 90 s to start. Containers and the network are removed on exit, whatever happens.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
RUN="chat-bridge-smoke-$$"
WORK="$(mktemp -d)"
KEEP="${SMOKE_KEEP_LOGS:-}"
NAMES=("$RUN-model" "$RUN-relay" "$RUN-openclaw" "$RUN-hermes")
export SMOKE_AGENTS="${SMOKE_AGENTS:-openclaw hermes}"
SMOKE_AGENTS="${SMOKE_AGENTS//,/ }"
for agent in $SMOKE_AGENTS; do
  case "$agent" in openclaw|hermes) ;; *) echo "smoke: SMOKE_AGENTS takes openclaw and hermes, not $agent" >&2; exit 2 ;; esac
done
runs() { case " $SMOKE_AGENTS " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }
NODE_IMG=node:24-alpine
: "${MUSHER_SLIM:?the slim program}"

cleanup() {
  status=$?
  for n in "${NAMES[@]}"; do
    if [ "$status" -ne 0 ] || [ -n "$KEEP" ]; then
      docker logs "$n" > "$WORK/$n.log" 2>&1 || true
    fi
    docker rm -f "$n" >/dev/null 2>&1 || true
  done
  docker network rm "$RUN" >/dev/null 2>&1 || true
  if [ "$status" -ne 0 ] || [ -n "$KEEP" ]; then
    echo "smoke: logs kept in $WORK" >&2
  else
    rm -rf "$WORK"
  fi
  exit "$status"
}
trap cleanup EXIT INT TERM

node() { command node --disable-warning=ExperimentalWarning "$@"; }

# A throwaway CA and a certificate for the name `relay`, so the bridge speaks HTTPS with verification on.
mkdir -p "$WORK/tls" "$WORK/model-logs"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 1 -subj /CN=smoke-ca \
  -keyout "$WORK/tls/ca-key.pem" -out "$WORK/tls/ca.pem" 2>/dev/null
openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj /CN=relay \
  -keyout "$WORK/tls/key.pem" -out "$WORK/tls/req.pem" 2>/dev/null
printf 'subjectAltName=DNS:relay\n' > "$WORK/tls/ext"
openssl x509 -req -in "$WORK/tls/req.pem" -CA "$WORK/tls/ca.pem" -CAkey "$WORK/tls/ca-key.pem" -CAcreateserial \
  -days 1 -extfile "$WORK/tls/ext" -out "$WORK/tls/cert.pem" 2>/dev/null
chmod -R a+rX "$WORK"
chmod a+rwx "$WORK/model-logs"

OC_KEY="smoke-key-openclaw-$(openssl rand -hex 8)"
HE_KEY="smoke-key-hermes-$(openssl rand -hex 8)"
if runs openclaw; then
  node "$HERE/component.ts" "$REPO/hosted-agents/templates/musher-agent-openclaw/.musher/components/openclaw.yaml" "$WORK/openclaw"
fi
if runs hermes; then
  node "$HERE/component.ts" "$REPO/hosted-agents/templates/musher-agent-hermes/.musher/components/hermes-agent.yaml" "$WORK/hermes"
fi

docker network create "$RUN" >/dev/null
docker run -d --name "$RUN-model" --network "$RUN" --network-alias model -e LOG_DIR=/logs \
  -v "$HERE:/smoke:ro" -v "$WORK/model-logs:/logs" --entrypoint node "$NODE_IMG" /smoke/stub-model.mjs >/dev/null
docker run -d --name "$RUN-relay" --network "$RUN" --network-alias relay -p 127.0.0.1::9100 \
  -e "RELAY_KEYS={\"$OC_KEY\":\"openclaw\",\"$HE_KEY\":\"hermes\"}" -e TLS_DIR=/tls \
  -v "$HERE:/smoke:ro" -v "$WORK/tls:/tls:ro" --entrypoint node "$NODE_IMG" /smoke/stub-relay.mjs >/dev/null

# Inputs the components require, and the stub model in place of a connection. Everything else is the
# component's own default.
common=(-e LLM_BASE_URL=http://model:9000/v1 -e LLM_API_KEY=stub-not-a-key -e LLM_MODEL=stub/model
  -e MUSHER_CHEAP_MODEL= -e MUSHER_CHAT_RELAY_URL=https://relay:9443/hosted-agent-bridge/v1 -e SSL_CERT_FILE=/tls/ca.pem -v "$MUSHER_SLIM:/usr/local/bin/musher:ro"
  -v "$WORK/tls/ca.pem:/tls/ca.pem:ro")
# The memory hosted agents get: both items ask for general.standard.small, 4 GB. The standalone OpenClaw app
# asks for 2 GB, where OpenClaw 2026.11.2 was killed for memory in this test (#193).
if runs openclaw; then
  mapfile -d '' OC_ARGV < "$WORK/openclaw/argv"
  docker run -d --name "$RUN-openclaw" --network "$RUN" --memory 4g --memory-swap 4g --env-file "$WORK/openclaw/env" "${common[@]}" \
    -e MUSHER_CHAT_KEY="$OC_KEY" -e OPENCLAW_GATEWAY_PASSWORD="$(openssl rand -hex 16)" \
    -e OPENCLAW_PUBLIC_ORIGIN=https://openclaw.smoke.invalid -e 'OPENCLAW_TRUSTED_PROXIES=["10.255.255.1/32"]' \
    -e OPENCLAW_IDENTITY_HEADER=x-musher-viewer "$(cat "$WORK/openclaw/image")" "${OC_ARGV[@]}" >/dev/null
fi
if runs hermes; then
  mapfile -d '' HE_ARGV < "$WORK/hermes/argv"
  docker run -d --name "$RUN-hermes" --network "$RUN" --memory 4g --memory-swap 4g --env-file "$WORK/hermes/env" "${common[@]}" \
    -e HERMES_CUSTOM_MUSHER_CHAT_API_KEY="$HE_KEY" -e HERMES_DASHBOARD=0 "$(cat "$WORK/hermes/image")" "${HE_ARGV[@]}" >/dev/null
fi

RELAY_TEST="http://$(docker port "$RUN-relay" 9100/tcp | head -n 1)"
echo "smoke: containers up; driving through $RELAY_TEST"
SMOKE_RELAY="$RELAY_TEST" SMOKE_RUN="$RUN" SMOKE_MODEL_LOGS="$WORK/model-logs" node "$HERE/drive.ts"
