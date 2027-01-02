"""The builder's launcher, in a real tmux, with a stand-in for the musher CLI.

The stand-in writes down how it was started and does what the test's plan says for
that start. The image's own test (builder/smoke.sh) runs the real CLI.
"""

from __future__ import annotations

import json
import os
import shutil
import signal
import subprocess
import time
from collections.abc import Iterator
from pathlib import Path

import pytest

LAUNCHER = Path(__file__).resolve().parents[2] / "builder/launcher.sh"

# A machine without tmux skips these; CI must not.
pytestmark = pytest.mark.skipif(
    shutil.which("tmux") is None and "CI" not in os.environ, reason="needs tmux"
)

MUSHER = """#!/usr/bin/env bash
# Each start takes the next line of `plan`: an exit code, or `stay`.
count=$(($(cat "$DIR/count" 2>/dev/null || echo 0) + 1))
echo "$count" >"$DIR/count"
printf '%s\\n' "$*" >>"$DIR/starts"
[ -t 0 ] && [ -t 1 ] && echo terminal >>"$DIR/terminal"
pwd >"$DIR/pwd"
echo "${ENABLE_CLAUDEAI_MCP_SERVERS:-unset}" >"$DIR/connectors"
step=$(sed -n "${count}p" "$DIR/plan")
case "$step" in
  stay)
    trap 'echo "told to stop" >>"$DIR/told"; exit 0' TERM
    echo $$ >"$DIR/pid"
    while :; do sleep 0.1; done
    ;;
  *)
    echo "the CLI says $step"
    exit "$step"
    ;;
esac
"""

SETTINGS = (
    '{"skipDangerousModePermissionPrompt":true,"promptSuggestionEnabled":false,'
    '"env":{"ENABLE_CLAUDEAI_MCP_SERVERS":"false"}}'
)


class Run:
    def __init__(self, tmp: Path) -> None:
        self.dir = tmp
        self.work = tmp / "work.space"
        self.claude = tmp / "claude"
        (tmp / "bin").mkdir()
        self.work.mkdir()
        (tmp / "bin/musher").write_text(MUSHER)
        (tmp / "bin/musher").chmod(0o755)
        (tmp / "spec.yaml").write_text("kind: Agent\n")
        self.process: subprocess.Popen[str] | None = None

    def start(self, plan: list[str], *args: str) -> subprocess.Popen[str]:
        (self.dir / "plan").write_text("\n".join([*plan, "stay"]) + "\n")
        env = {
            **os.environ,
            "PATH": f"{self.dir / 'bin'}:{os.environ['PATH']}",
            "DIR": str(self.dir),
            "TMUX_TMPDIR": str(self.dir),
            "CLAUDE_CONFIG_DIR": str(self.claude),
            "BUILDER_WORKDIR": str(self.work),
            "BUILDER_MAX_DELAY_SECONDS": "1",
        }
        env.pop("TMUX", None)
        self.process = subprocess.Popen(
            [str(LAUNCHER), *(args or (str(self.dir / "spec.yaml"),))],
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
        )
        return self.process

    def conversation(self) -> None:
        """What Claude Code leaves of a conversation held in the work folder."""
        name = "".join(c if c.isascii() and c.isalnum() else "-" for c in str(self.work))
        folder = self.claude / "projects" / name
        folder.mkdir(parents=True)
        (folder / "0000.jsonl").write_text("{}\n")

    def starts(self) -> list[str]:
        path = self.dir / "starts"
        return path.read_text().splitlines() if path.exists() else []

    def until(self, what: str, count: int = 1) -> None:
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            path = self.dir / what
            if path.exists() and len(path.read_text().splitlines()) >= count:
                return
            time.sleep(0.05)
        raise AssertionError(f"no {what} after 20 s; starts: {self.starts()}")

    def stop(self) -> tuple[int, str]:
        assert self.process is not None
        self.process.send_signal(signal.SIGTERM)
        said, _ = self.process.communicate(timeout=10)
        return self.process.returncode, said


@pytest.fixture
def run(tmp_path: Path) -> Iterator[Run]:
    one = Run(tmp_path)
    yield one
    if one.process is not None and one.process.poll() is None:
        one.process.kill()
        one.process.wait()
    subprocess.run(
        ["tmux", "-L", "musher", "kill-server"],
        env={**os.environ, "TMUX_TMPDIR": str(tmp_path)},
        capture_output=True,
        check=False,
    )


def test_it_starts_the_agent_in_a_terminal_and_passes_its_options_on(run: Run) -> None:
    spec = str(run.dir / "spec.yaml")
    run.start([], spec, "--desk", "desk.yaml", "--no-connect")
    run.until("pid")
    assert run.starts() == [
        f"agent run {spec} --desk desk.yaml --no-connect --harness claude-code --stop-timeout 7s"
        f" -- --settings {SETTINGS} --permission-mode bypassPermissions"
    ]
    assert (run.dir / "terminal").exists()
    assert (run.dir / "pwd").read_text().strip() == str(run.work)


def test_nothing_waits_for_a_person_once_it_is_signed_in(run: Run) -> None:
    # What Claude Code knows already stays, and its folder is trusted before it starts.
    run.claude.mkdir()
    state = run.claude / ".claude.json"
    state.write_text('{"userID": "kept", "projects": {"/elsewhere": {"allowedTools": ["x"]}}}')
    run.start([])
    run.until("pid")
    assert json.loads(state.read_text()) == {
        "userID": "kept",
        "projects": {
            "/elsewhere": {"allowedTools": ["x"]},
            str(run.work): {"hasTrustDialogAccepted": True},
        },
    }
    assert (run.dir / "connectors").read_text().strip() == "false"


def test_a_first_start_trusts_its_folder_too(run: Run) -> None:
    run.start([])
    run.until("pid")
    state = run.claude / ".claude.json"
    assert json.loads(state.read_text())["projects"][str(run.work)]["hasTrustDialogAccepted"]
    assert state.stat().st_mode & 0o077 == 0


def test_a_state_that_cannot_be_read_is_left_alone_and_said(run: Run) -> None:
    run.claude.mkdir()
    state = run.claude / ".claude.json"
    state.write_text("{not json")
    run.start([])
    run.until("pid")
    _, said = run.stop()
    assert state.read_text() == "{not json"
    assert "could not record" in said


def test_an_agent_that_ends_is_started_again(run: Run) -> None:
    # A failure, an end that nobody asked for, and a killed harness.
    run.start(["1", "0", "6"])
    run.until("starts", 4)
    run.until("pid")
    code, said = run.stop()
    assert code == 0
    assert said.count("starts again") == 3
    assert "exit code 6" in said
    assert "  | the CLI says 6" in said


def test_it_comes_back_in_the_conversation_it_had(run: Run) -> None:
    run.start(["6"])
    run.until("starts")
    run.conversation()
    run.until("pid")
    first, second = run.starts()
    assert "--continue" not in first
    assert second.endswith("--continue")


def test_a_conversation_that_cannot_be_resumed_does_not_keep_the_agent_down(run: Run) -> None:
    run.conversation()
    run.start(["6", "6", "6"])
    run.until("pid")
    assert [line.endswith("--continue") for line in run.starts()] == [True, True, True, False]
    # The screen of a conversation that was resumed is not for the container's log.
    _, said = run.stop()
    assert "the CLI says" not in said


def test_told_to_stop_it_stops_the_agent_once_and_ends_with_0(run: Run) -> None:
    run.start([])
    run.until("pid")
    code, said = run.stop()
    assert code == 0
    assert said.splitlines()[-1].endswith("stopped")
    assert (run.dir / "told").read_text().splitlines() == ["told to stop"]
    assert len(run.starts()) == 1


def test_it_stops_while_it_waits_to_start_again(run: Run) -> None:
    run.start(["6"] * 20)
    run.until("starts", 2)
    began = time.monotonic()
    code, _ = run.stop()
    assert code == 0
    assert time.monotonic() - began < 5


@pytest.mark.parametrize("code", [4, 10, 11, 14, 64])
def test_what_another_start_would_not_mend_ends_it_and_is_said(run: Run, code: int) -> None:
    process = run.start([str(code)])
    said, _ = process.communicate(timeout=20)
    assert process.returncode == code
    assert f"the CLI says {code}" in said
    assert len(run.starts()) == 1


def test_a_terminal_that_is_killed_is_a_run_that_ended(run: Run) -> None:
    run.start(["stay"])
    run.until("pid")
    subprocess.run(
        ["tmux", "-L", "musher", "kill-server"],
        env={**os.environ, "TMUX_TMPDIR": str(run.dir)},
        check=True,
    )
    run.until("starts", 2)
    _, said = run.stop()
    assert "exit code none" in said


@pytest.mark.parametrize(("args", "code"), [((), 64), (("--desk", "x"), 64), (("/no/spec",), 11)])
def test_without_a_spec_nothing_starts(run: Run, args: tuple[str, ...], code: int) -> None:
    done = subprocess.run(
        [str(LAUNCHER), *args], capture_output=True, text=True, check=False, timeout=10
    )
    assert done.returncode == code
    assert done.stdout + done.stderr
