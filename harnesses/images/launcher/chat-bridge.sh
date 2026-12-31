# Runs the chat bridge, and starts it again when it breaks. launch.sh starts this
# and says why the key needs care.
#
#   sealed-sh chat-bridge.sh <hermes|openclaw>
#
# shellcheck shell=dash
set -u

harness=$1
key=$MUSHER_CHAT_KEY
# `sleep` below would otherwise hold it where the agent can read it.
unset MUSHER_CHAT_KEY

# As in launch.sh: this is the first check that runs as the agent's user in the
# Hermes image.
if [ -r "/proc/$$/environ" ]; then
  echo "musher-agent: chat stays off: this container cannot keep the relay's key from the agent" >&2
  exit 4
fi

child=
stopping=
stop() {
  stopping=1
  [ -z "$child" ] || kill -s TERM "$child" 2>/dev/null
}
trap stop HUP INT TERM

# A trapped signal ends `wait` early, so ask whether the process has ended.
await() {
  child=$1
  # The signal can come between the start and here.
  [ -z "$stopping" ] || kill -s TERM "$child" 2>/dev/null
  while :; do
    wait "$child"
    status=$?
    kill -0 "$child" 2>/dev/null || return 0
  done
}

while [ -z "$stopping" ]; do
  MUSHER_CHAT_KEY=$key /usr/local/bin/musher hosted-agent chat-bridge run --harness "$harness" &
  await $!

  # 0: chat is off, or it was told to stop. 4 and 64: a setting or the command
  # line is wrong, which another start does not mend.
  case $status in
    0 | 4 | 64)
      echo "musher-agent: the chat bridge ended with $status and stays off" >&2
      exit "$status"
      ;;
  esac
  [ -z "$stopping" ] || break

  echo "musher-agent: the chat bridge ended with $status; it starts again in 5 s" >&2
  /bin/sleep 5 &
  await $!
done
