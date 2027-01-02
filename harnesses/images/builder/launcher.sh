#!/usr/bin/env bash
# Keeps a builder's agent running. It starts `musher agent run` in a terminal that
# a person can open, and starts it again, in the same conversation, when it ends.
#
#   launcher.sh <spec> [options of musher agent run]   the container's command
#   docker exec -it <container> tmux -L musher attach  opens the terminal
#
# `musher agent run` never starts a harness again (musher-cli's decision 0008), so
# this does. It stops on SIGTERM, and for good on an exit code that another start
# would not mend. ../builder/README.md has the whole of it.
set -uo pipefail

readonly SOCKET=musher SESSION=agent
readonly WORKDIR="${BUILDER_WORKDIR:-/workspaces}"
# Below the 10 s that Docker and Podman give a container to stop.
readonly STOP_TIMEOUT=7s
# A run that lasted this long was a good one, so the next wait is short again.
readonly GOOD_RUN_SECONDS=60
readonly MAX_DELAY_SECONDS="${BUILDER_MAX_DELAY_SECONDS:-60}"
# Claude Code's settings for an agent that nobody watches, as the team's other agents
# have them: no warning about the mode it runs in, which waits for a person, and none
# of the connectors of the Claude account it signed in with. Those are the account's,
# not the agent's. The variable is for what starts before the settings are read.
readonly CLAUDE_SETTINGS='{"skipDangerousModePermissionPrompt":true,"promptSuggestionEnabled":false,"env":{"ENABLE_CLAUDEAI_MCP_SERVERS":"false"}}'
export ENABLE_CLAUDEAI_MCP_SERVERS=false

say() { TZ=UTC printf 'builder %(%FT%TZ)T %s\n' -1 "$*"; }
t() { tmux -L "${SOCKET}" "$@"; }

# What runs in the terminal: the agent in the foreground, which needs the
# keyboard, then its exit code for the launcher. When it did not get going, the
# end of its screen goes along, for the container's log. Never after it resumed a
# conversation, which would then be in the log.
in_terminal() {
  local status_file="$1" code
  shift
  musher agent run "$@"
  code=$?
  if final "${code}" || { ((SECONDS < 10)) && [[ " $* " != *" --continue "* ]]; }; then
    tmux capture-pane -p -t "${TMUX_PANE}" | grep . | tail -n 20 >"${status_file}.said"
  fi
  printf '%s\n' "${code}" >"${status_file}.new" && mv "${status_file}.new" "${status_file}"
}

# The CLI's codes that say how it was started is wrong: a setting, a desk that is
# not the agent's, the spec, a name that does not exist, the command line.
final() {
  case "$1" in
    4 | 10 | 11 | 14 | 64) return 0 ;;
    *) return 1 ;;
  esac
}

# Claude Code keeps a folder's conversations under the folder's path, with a dash
# for each character that is no letter or digit.
has_conversation() {
  compgen -G "${CLAUDE_CONFIG_DIR:-${HOME}/.claude}/projects/${WORKDIR//[^[:alnum:]]/-}/*.jsonl" >/dev/null
}

# Claude Code waits for a person to say that the folder it starts in can be trusted.
# This folder is the image's own, and the agent works there without asking anyway, so
# the answer is written down before it starts. Never fatal: without it, the agent
# waits at that question, where a person finds it.
trust_workdir() {
  local state="${CLAUDE_CONFIG_DIR:-${HOME}}/.claude.json"
  mkdir -p "${state%/*}"
  [[ -s "${state}" ]] || (umask 077 && echo '{}' >"${state}")
  (umask 077 && jq --arg dir "${WORKDIR}" '.projects[$dir].hasTrustDialogAccepted = true' \
    "${state}" >"${state}.new") 2>/dev/null && mv "${state}.new" "${state}" && return
  rm -f "${state}.new"
  say "could not record ${WORKDIR} as trusted, so the agent may wait for a person to do so"
}

stopping="" told="" nap=""
# A trap runs only between commands, so it also ends the wait below.
stop() {
  stopping=1
  tell
  [[ -z "${nap}" ]] || kill "${nap}" 2>/dev/null
}

# Tells the agent to stop, once: the CLI passes it on and waits STOP_TIMEOUT. Only
# the CLI is told, which is the terminal's first process's one child.
tell() {
  local pane
  [[ -z "${told}" ]] || return 0
  pane="$(t list-panes -t "=${SESSION}" -F '#{pane_pid}' 2>/dev/null)" || return 0
  pkill -TERM -P "${pane}" && told=1
}

# Shows what in_terminal kept of the screen, if anything.
screen() { [[ ! -s "${status_file}.said" ]] || sed 's/^/  | /' "${status_file}.said"; }

rest() {
  sleep "$1" &
  nap=$!
  wait "${nap}"
  nap=""
}

main() {
  if [[ $# -eq 0 || "$1" == -* ]]; then
    echo "usage: launcher.sh <spec> [options of musher agent run]" >&2
    exit 64
  fi
  if [[ ! -e "$1" ]]; then
    say "there is no spec at $1, so no agent starts"
    exit 11
  fi
  local run_dir status_file code started lasted delay=1 short=0
  run_dir="$(mktemp -d)"
  status_file="${run_dir}/status"
  trap stop TERM INT HUP

  while [[ -z "${stopping}" ]]; do
    # A builder asks nobody before it acts: its machine and its own credentials
    # are what limit it.
    local -a claude=(--settings "${CLAUDE_SETTINGS}" --permission-mode bypassPermissions)
    if has_conversation; then
      if ((short > 0 && short % 3 == 0)); then
        say "three starts in a row ended early, so this one begins a new conversation"
      else
        claude+=(--continue)
      fi
    fi
    trust_workdir
    rm -f "${status_file}" "${status_file}.said"
    started="${SECONDS}"
    say "starting the agent${claude[4]:+ in the conversation it had}"
    t new-session -d -s "${SESSION}" -x 200 -y 50 -c "${WORKDIR}" \
      "$0" --in-terminal "${status_file}" "$@" \
      --harness claude-code --stop-timeout "${STOP_TIMEOUT}" -- "${claude[@]}"
    while t has-session -t "=${SESSION}" 2>/dev/null; do
      [[ -z "${stopping}" ]] || tell
      rest 1
    done

    # No code: the terminal itself was ended, or killed for want of memory.
    code="$(cat "${status_file}" 2>/dev/null)" || code="none"
    [[ -z "${stopping}" ]] || break
    lasted=$((SECONDS - started))
    if final "${code}"; then
      say "the agent was not started (exit code ${code})"
      screen
      exit "${code}"
    fi
    if ((lasted >= GOOD_RUN_SECONDS)); then
      delay=1 short=0
    else
      short=$((short + 1))
    fi
    say "the agent ended after ${lasted} s (exit code ${code}); it starts again in ${delay} s"
    screen
    rest "${delay}"
    delay=$((delay * 2 > MAX_DELAY_SECONDS ? MAX_DELAY_SECONDS : delay * 2))
  done
  say "stopped"
}

if [[ "${1:-}" == --in-terminal ]]; then
  shift
  in_terminal "$@"
else
  main "$@"
fi
