# The start of an agent image: it writes the agent's spec to a file, starts the chat
# bridge beside the harness when chat is configured, and then the harness as its own
# image does.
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
#   - nothing prints a variable. The spec goes to its file, and nowhere else.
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
spec=${MUSHER_AGENT_SPEC:-}
unset MUSHER_CHAT_KEY HERMES_CUSTOM_MUSHER_CHAT_API_KEY MUSHER_CHAT_RELAY_URL MUSHER_AGENT_SPEC

# The spec that Musher hands a hosted agent, as the file that the item's command
# names. What an earlier start left goes first, whatever the agent made of it. An
# empty or half-written file would start the agent without its charter, so the file
# is read back before it gets its name, and any failure stops the container. The name
# is not agent.yaml: the CLI holds a file of that name to its folder's name and media.
# harnesses/images/README.md, "The agent's spec".
spec_file=/etc/musher/spec.yaml
write_spec() (
  umask 077
  # In OpenClaw's image the folder is the agent's, which can lock it.
  if [ -O "${spec_file%/*}" ]; then
    /bin/chmod -R u+rwX "${spec_file%/*}" || exit 1
  fi
  /bin/rm -rf "$spec_file" "$spec_file.new" || exit 1
  [ -n "$spec" ] || exit 0
  if [ "$(/usr/bin/id -u)" = 0 ]; then
    # Root's file, which the harness's user can read and not change.
    (umask 022 && /bin/mkdir -p "${spec_file%/*}") || exit 1
  fi
  printf '%s' "$spec" >"$spec_file.new" || exit 1
  size=$(/usr/bin/wc -c <"$spec_file.new") || exit 1
  if [ "$size" -gt 65536 ]; then
    echo "musher-agent: the agent's spec has $size bytes, and at most 65536 are taken" >&2
    exit 1
  fi
  # The dot keeps the line ends that a command substitution drops.
  [ "$(/bin/cat "$spec_file.new" && echo .)" = "$spec." ] || exit 1
  if [ "$harness" = hermes ] && [ "$(/usr/bin/id -u)" = 0 ]; then
    /bin/chown root:hermes "$spec_file.new" && /bin/chmod 0440 "$spec_file.new" || exit 1
  else
    /bin/chmod 0400 "$spec_file.new" || exit 1
  fi
  /bin/mv "$spec_file.new" "$spec_file"
)
if ! write_spec; then
  echo "musher-agent: the agent's spec could not be written to $spec_file, so the agent does not start" >&2
  exit 4
fi
unset spec

if [ -z "$key" ] || [ -z "$relay" ]; then
  exec "$@"
fi

# The CLI keeps its state under HOME. The bridge gets the harness's, so that it finds
# there what another command of the CLI leaves.
bridge_home=${HOME:-/}
start_bridge() {
  HOME=$bridge_home MUSHER_CHAT_KEY=$key MUSHER_CHAT_RELAY_URL=$relay \
    "$@" "$lib/sealed-sh" "$lib/chat-bridge.sh" "$harness" &
  bridge=$!
}

# Hermes: the container starts as root, and s6 has to be PID 1. It takes in the
# bridge as its child, and stops it with everything else.
if [ "$harness" = hermes ]; then
  # The image's scripts give Hermes this one later; the container starts with root's.
  bridge_home=${HERMES_HOME:-/opt/data}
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
