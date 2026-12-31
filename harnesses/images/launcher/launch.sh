# The start of an agent image: it starts the chat bridge beside the harness when
# chat is configured, and then the harness as its own image does.
#
#   sealed-sh launch.sh <hermes|openclaw> <the upstream entrypoint> [command...]
#
# The relay's key must not reach the agent, which runs commands as the same user
# as the bridge. The kernel lets no other process of a user read the memory or
# the environment of a program whose file that user may not read. So the shell
# that runs this (sealed-sh, a copy of dash) and the bridge are root's files with
# mode 0711, and only they ever hold the key. harnesses/images/README.md, "The relay's key",
# says what this covers. Three rules follow for every line here:
#
#   - no other program is started while the key is an exported variable;
#   - every program is named by its whole path, because the agent can write to
#     directories on PATH;
#   - nothing prints a variable.
#
# shellcheck shell=dash
set -u

lib=/usr/local/lib/musher

# The container's runtime can hold CAP_DAC_OVERRIDE when it starts this, and may
# then read any file, so the kernel does not seal the first program. It seals the
# second one. No process of the agent runs yet.
if [ "$1" != again ]; then
  exec "$lib/sealed-sh" "$lib/launch.sh" again "$@"
fi
harness=$2
shift 2

key=${MUSHER_CHAT_KEY:-${HERMES_CUSTOM_MUSHER_CHAT_API_KEY:-}}
relay=${MUSHER_CHAT_RELAY_URL:-}
unset MUSHER_CHAT_KEY HERMES_CUSTOM_MUSHER_CHAT_API_KEY MUSHER_CHAT_RELAY_URL

if [ -z "$key" ] || [ -z "$relay" ]; then
  exec "$@"
fi

start_bridge() {
  MUSHER_CHAT_KEY=$key MUSHER_CHAT_RELAY_URL=$relay \
    "$@" "$lib/sealed-sh" "$lib/chat-bridge.sh" "$harness" &
  bridge=$!
}

# Hermes: the container starts as root, and s6 has to be PID 1. It takes in the
# bridge as its child, and stops it with everything else.
if [ "$harness" = hermes ]; then
  if [ "$(/usr/bin/id -u)" = 0 ]; then
    # As the image's own scripts do. It ends without a capability, so the next
    # program is sealed at once; util-linux's setpriv keeps them until then.
    start_bridge /command/s6-setuidgid hermes
  else
    start_bridge
  fi
  exec "$@"
fi

# The kernel gives the /proc files of a sealed process to root. If this process
# can read its own, the agent could too: the container runs as root, or the host
# has fs.suid_dumpable=1. No chat is better than a key that leaks.
if [ -r "/proc/$$/environ" ]; then
  echo "musher-agent: chat stays off: this container cannot keep the relay's key from the agent" >&2
  exec "$@"
fi

# OpenClaw: tini passes a signal on to its own child only, so this stays PID 1
# and tells both.
start_bridge

"$@" &
main=$!

pass() {
  kill -s "$1" "$main" 2>/dev/null
  case $1 in
    TERM | INT | QUIT) kill -s TERM "$bridge" 2>/dev/null ;;
  esac
}
for signal in HUP INT QUIT TERM USR1 USR2; do
  # shellcheck disable=SC2064  # the signal's name is meant now
  trap "pass $signal" "$signal"
done

# A trapped signal ends `wait` early, so ask whether the process has ended.
await() {
  while :; do
    wait "$1"
    status=$?
    kill -0 "$1" 2>/dev/null || return 0
  done
}

await "$main"
ended=$status

# The bridge takes at most 10 s to end the open turns.
kill -s TERM "$bridge" 2>/dev/null
(
  /bin/sleep 15
  kill -s KILL "$bridge" 2>/dev/null
) &
await "$bridge"
exit "$ended"
