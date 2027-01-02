#!/usr/bin/env bash
#
# Run a builder's image as its machine does, and prove what it has to do.
#
#   smoke.sh <image>
#
# It needs Docker, `--privileged` included, and no network or sign-in: a stand-in
# takes Claude Code's place and writes down what it was told. Everything else is the
# image's own: the computer, its Docker, the musher CLI and the launcher.
set -euo pipefail

image="${1:?usage: smoke.sh <image>}"
name="builder-smoke-$$"
work="$(mktemp -d)"
failed=0

cleanup() {
  docker rm -f "${name}" >/dev/null 2>&1 || true
  docker volume rm -f "${name}-work" "${name}-docker" >/dev/null 2>&1 || true
  rm -rf "${work}"
}
trap cleanup EXIT

ok() { echo "  ok   $*"; }
fail() {
  echo "  FAIL $*"
  failed=1
}
# Passes when the command after the label does.
holds() {
  local what="$1"
  shift
  if "$@" >/dev/null 2>&1; then ok "${what}"; else fail "${what}"; fi
}
within() {
  local _try seconds="$1"
  shift
  for ((_try = 0; _try < seconds * 2; _try++)); do
    ! "$@" >/dev/null 2>&1 || return 0
    sleep 0.5
  done
  return 1
}
inside() { docker exec "${name}" "$@"; }

# The stand-in keeps a conversation where Claude Code does, and its briefing.
mkdir -p "${work}/agent/smoke-builder"
cat >"${work}/claude" <<'CLAUDE'
#!/usr/bin/env bash
[[ "${1:-}" != --version ]] || { echo "0.0.0 (Claude Code)"; exit 0; }
state="${CLAUDE_CONFIG_DIR:?}"
mkdir -p "${state}/projects/-workspaces" "${state}/smoke"
printf '%s\n' "$*" >>"${state}/smoke/starts"
id -u >"${state}/smoke/uid"
docker info >/dev/null 2>&1 && touch "${state}/smoke/docker-was-up"
while (($#)); do
  [[ "$1" != --append-system-prompt-file ]] || cp "$2" "${state}/smoke/briefing"
  shift
done
echo '{}' >"${state}/projects/-workspaces/1.jsonl"
echo $$ >"${state}/smoke/pid"
trap 'echo told >>"${state}/smoke/told"; exit 0' TERM
while :; do sleep 0.2; done
CLAUDE
chmod 755 "${work}" "${work}/claude" "${work}/agent" "${work}/agent/smoke-builder"
cat >"${work}/agent/smoke-builder/agent.yaml" <<'SPEC'
specVersion: v2
kind: AGENT
metadata:
  slug: smoke-builder
spec:
  profile:
    displayName: Smoke Builder
    title: Test
    description: Proves that a builder's image starts an agent from its spec.
  charter: |
    The charter of the smoke test.
SPEC
# An agent's spec that says nobody's name.
grep -v displayName "${work}/agent/smoke-builder/agent.yaml" >"${work}/wrong.yaml"
chmod -R a+rX "${work}"

claude="$(docker run --rm --entrypoint bash "${image}" -c 'command -v claude')"
start() {
  docker run -d --name "${name}" --privileged \
    -v "${name}-work:/workspaces" -v "${name}-docker:/var/lib/docker" \
    -v "${work}/agent:/etc/musher/agents:ro" -v "${work}/wrong.yaml:/etc/musher/wrong.yaml:ro" \
    -v "${work}/claude:${claude}:ro" \
    "${image}" /usr/local/lib/musher/launcher.sh "$@" >/dev/null
}
smoke=/workspaces/.agent/claude/smoke
claude_state=/workspaces/.agent/claude/.claude.json
spec=/etc/musher/agents/smoke-builder
started() { [[ "$(inside cat "${smoke}/starts" 2>/dev/null | wc -l)" -ge "$1" ]]; }

echo "Testing ${image}"
start "${spec}" --no-connect
if ! within 60 inside test -f "${smoke}/pid"; then
  fail "the agent did not start: $(docker logs "${name}" 2>&1 | tail -5)"
  exit 1
fi
ok "the agent starts from its spec"
holds "it runs as a user that is not root" inside bash -c "[[ \$(cat ${smoke}/uid) != 0 ]]"
holds "it is told its charter" inside grep -q 'The charter of the smoke test' "${smoke}/briefing"
holds "Docker runs before the agent does" inside test -f "${smoke}/docker-was-up"
holds "a person can open its terminal" inside tmux -L musher has-session -t agent
holds "no first question waits for a person" inside bash -c \
  "grep -q skipDangerousModePermissionPrompt ${smoke}/starts &&
    jq -e '.projects[\"/workspaces\"].hasTrustDialogAccepted' ${claude_state}"

inside bash -c "kill -KILL \$(cat ${smoke}/pid)"
if within 20 started 2 && inside bash -c "tail -n 1 ${smoke}/starts | grep -q -- --continue"; then
  ok "killed, it comes back in the conversation it had"
else
  fail "killed, it did not come back in its conversation: $(docker logs "${name}" 2>&1 | tail -3)"
fi

inside bash -c 'echo kept >/workspaces/repos/file && gh --version' >/dev/null 2>&1 || true
began="${SECONDS}"
docker stop "${name}" >/dev/null
code="$(docker inspect --format '{{.State.ExitCode}}' "${name}")"
if [[ "${code}" == 0 ]] && ((SECONDS - began < 9)); then
  ok "told to stop, it ends with 0 in $((SECONDS - began)) s"
else
  fail "told to stop, it ended with ${code} after $((SECONDS - began)) s"
fi

docker rm "${name}" >/dev/null
start "${spec}" --no-connect
if within 60 started 3; then
  holds "a new container on its volume has its files" inside grep -q kept /workspaces/repos/file
  holds "and its conversation" inside bash -c "tail -n 1 ${smoke}/starts | grep -q -- --continue"
  holds "and told the agent to stop before" inside grep -q told "${smoke}/told"
else
  fail "a new container on its volume did not start the agent: $(docker logs "${name}" 2>&1 | tail -3)"
fi
docker rm -f "${name}" >/dev/null

start /etc/musher/wrong.yaml --no-connect
code="$(timeout 60 docker wait "${name}")" || code="none"
if [[ "${code}" == 11 ]] && docker logs "${name}" 2>&1 | grep -q '  | '; then
  ok "a spec that is wrong ends the container with 11, and its log says why"
else
  fail "a spec that is wrong ended with ${code}: $(docker logs "${name}" 2>&1 | tail -3)"
fi

holds "no variable of the image holds a credential" bash -c \
  "! docker image inspect '${image}' --format '{{json .Config.Env}}' | grep -qiE '(TOKEN|SECRET|API_KEY|PASSWORD)='"
((failed == 0)) || exit 1
echo "smoke.sh: ${image} passed"
