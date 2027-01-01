"""Run one agent image as the platform does, and drive its chat bridge through a scenario.

    smoke.py <hermes|openclaw> <image>

The harness runs its own item's command (harnesses/templates/), with a stub model, so nothing is
spent, and a stub relay over HTTPS (stubs/). README.md, "The test", says what it checks and where
the parts come from. It needs Docker, openssl and 5 GB of free memory. What it makes is removed at
the end, whatever happens; SMOKE_KEEP_LOGS=1 keeps the logs of a run that passed.
"""

from __future__ import annotations

import datetime
import hashlib
import itertools
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from pathlib import Path
from typing import Any

import jsonschema

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "scripts"))

import template

CONTRACT = template.ROOT / "harnesses/chat-bridge/contract/chat-bridge.schema.json"
PINS = HERE.parent / "versions.env"
USERS = {"openclaw": "node", "hermes": "hermes"}
HOMES = {"openclaw": "/home/node", "hermes": "/opt/data"}
KEY_NAMES = {"openclaw": "MUSHER_CHAT_KEY", "hermes": "HERMES_CUSTOM_MUSHER_CHAT_API_KEY"}
SPEC_FILE = "/etc/musher/spec.yaml"
# What platform-api hands over at most (MUSHER_AGENT_SPEC), in bytes.
SPEC_LIMIT = 65536
# A spec that names a picture, which no container has.
SPEC = """\
specVersion: v2
kind: AGENT
metadata:
  slug: smoke-agent
spec:
  profile:
    displayName: Smoke
    description: Tries the image.
    avatar: media/avatar.png
  charter: |
    Smoke never deploys.
"""
BRIDGE = "/usr/local/bin/musher hosted-agent chat-bridge"

# host-agent's settings for a workload that asks for nothing (workload_shape.rs, BASELINE).
PLATFORM = [
    "--security-opt=no-new-privileges",
    "--cap-drop=all",
    *(
        f"--cap-add={name}"
        for name in [
            "CHOWN",
            "DAC_OVERRIDE",
            "FOWNER",
            "FSETID",
            "KILL",
            "NET_BIND_SERVICE",
            "SETFCAP",
            "SETGID",
            "SETPCAP",
            "SETUID",
            "SYS_CHROOT",
        ]
    ),
]

Event = dict[str, Any]


def docker(*args: str, stdin: str | None = None, check: bool = True) -> str:
    done = subprocess.run(["docker", *args], input=stdin, capture_output=True, text=True)
    if check and done.returncode:
        # The arguments can hold the test's keys, so only the verb is shown.
        raise RuntimeError(f"docker {args[0]} failed ({done.returncode}): {done.stderr[-2000:]}")
    return done.stdout


class Smoke:
    def __init__(self, harness: str, image: str, work: Path) -> None:
        self.harness, self.image, self.work = harness, image, work
        self.run = f"agent-image-smoke-{os.getpid()}"
        self.names = [f"{self.run}-{part}" for part in ("model", "relay", "agent")]
        self.agent = self.names[2]
        self.key = f"smoke-key-{secrets.token_hex(16)}"
        self.model_logs = work / "model-logs"
        self.relay = ""
        self.template = template.read(harness)
        schema = json.loads(CONTRACT.read_text())
        self.validators = {
            kind: jsonschema.Draft202012Validator({**schema, "$ref": f"#/$defs/{kind}"})
            for kind in ("Command", "EventBatch")
        }

    def say(self, message: str) -> None:
        print(f"{time.strftime('%H:%M:%S')} {self.harness:8} {message}", flush=True)

    # --- the containers -------------------------------------------------------

    def certificates(self) -> None:
        """A throwaway CA and a certificate for `relay`, so the bridge verifies TLS as it does live."""
        tls = self.work / "tls"
        tls.mkdir()
        key = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes"]
        (tls / "ext").write_text("subjectAltName=DNS:relay\n")
        for args in (
            [
                "req",
                "-x509",
                *key,
                "-days",
                "1",
                "-subj",
                "/CN=smoke-ca",
                "-keyout",
                "ca-key.pem",
                "-out",
                "ca.pem",
            ],
            ["req", *key, "-subj", "/CN=relay", "-keyout", "key.pem", "-out", "req.pem"],
            [
                "x509",
                "-req",
                "-in",
                "req.pem",
                "-CA",
                "ca.pem",
                "-CAkey",
                "ca-key.pem",
                "-CAcreateserial",
                "-days",
                "1",
                "-extfile",
                "ext",
                "-out",
                "cert.pem",
            ],
        ):
            subprocess.run(["openssl", *args], cwd=tls, check=True, capture_output=True)
        self.model_logs.mkdir()
        subprocess.run(["chmod", "-R", "a+rX", str(self.work)], check=True)
        self.model_logs.chmod(0o777)

    def start(self) -> None:
        self.certificates()
        node = re.search(r"^TEST_NODE_IMAGE=(.+)$", PINS.read_text(), re.M)[1]
        docker("network", "create", self.run)
        stub = ["run", "-d", "--network", self.run, "-v", f"{HERE / 'stubs'}:/stubs:ro"]
        docker(
            *stub, "--name", self.names[0], "--network-alias", "model", "-e", "LOG_DIR=/logs",
            "-v", f"{self.model_logs}:/logs", "--entrypoint", "node", node, "/stubs/stub-model.mjs",
        )  # fmt: skip
        docker(
            *stub, "--name", self.names[1], "--network-alias", "relay", "-p", "127.0.0.1::9100",
            "-e", f"RELAY_KEYS={json.dumps({self.key: self.harness})}", "-e", "TLS_DIR=/tls",
            "-v", f"{self.work / 'tls'}:/tls:ro", "--entrypoint", "node", node, "/stubs/stub-relay.mjs",
        )  # fmt: skip
        self.relay = "http://" + docker("port", self.names[1], "9100/tcp").splitlines()[0]

        self.start_agent({"MUSHER_AGENT_SPEC": SPEC} if self.harness == "openclaw" else {})

    def start_agent(self, extra: dict[str, str]) -> None:
        """The agent, as its item starts it, with what Musher fills in and *extra*."""
        env = {
            **self.template["env"],
            "LLM_BASE_URL": "http://model:9000/v1",
            "LLM_API_KEY": "stub-not-a-key",
            "LLM_MODEL": "stub/model",
            "MUSHER_CHEAP_MODEL": "",
            "SSL_CERT_FILE": "/tls/ca.pem",
            "MUSHER_CHAT_RELAY_URL": "https://relay:9443/hosted-agent-bridge/v1",
            KEY_NAMES[self.harness]: self.key,
        }
        if self.harness == "openclaw":
            env |= {
                "OPENCLAW_GATEWAY_PASSWORD": secrets.token_hex(16),
                "OPENCLAW_PUBLIC_ORIGIN": "https://openclaw.smoke.invalid",
                "OPENCLAW_TRUSTED_PROXIES": '["10.255.255.1/32"]',
                "OPENCLAW_IDENTITY_HEADER": "x-musher-viewer",
            }
        else:
            env["HERMES_DASHBOARD"] = "0"
        env |= extra
        # The memory that the templates ask for.
        docker(
            "run", "-d", "--name", self.agent, "--network", self.run, *PLATFORM,
            "--memory", "4g", "--memory-swap", "4g",
            *(arg for name, value in env.items() for arg in ("-e", f"{name}={value}")),
            "-v", f"{self.work / 'tls' / 'ca.pem'}:/tls/ca.pem:ro",
            self.image, *self.template["command"],
        )  # fmt: skip

    def remove(self, keep_logs: bool) -> None:
        for name in self.names:
            if keep_logs:
                with (self.work / f"{name}.log").open("w") as log:
                    subprocess.run(["docker", "logs", name], stdout=log, stderr=log)
            docker("rm", "-f", "-v", name, check=False)
        docker("network", "rm", self.run, check=False)

    # --- the relay ------------------------------------------------------------

    def fetch(self, what: str, body: Event | None = None) -> Event:
        data = None if body is None else json.dumps(body).encode()
        request = urllib.request.Request(f"{self.relay}/test/{self.harness}/{what}", data=data)
        try:
            with urllib.request.urlopen(request, timeout=60) as answer:
                return json.load(answer)
        except urllib.error.HTTPError as error:
            raise AssertionError(f"relay {what}: {error.code} {error.read()[:500]!r}") from error

    def events(self, since: int = 0) -> list[Event]:
        return self.fetch(f"events?since={since}")["events"]

    def valid(self, kind: str, value: Event) -> None:
        errors = [error.message[:300] for error in self.validators[kind].iter_errors(value)]
        assert not errors, f"{kind} does not match the contract: {errors}"

    def command(self, **body: Any) -> Event:
        answer = self.fetch("command", body)
        self.valid("Command", answer["command"])
        result = answer["result"]
        assert result["ok"] is True, f"{body['type']} failed: {result.get('error')}"
        return result.get("result") or {}

    def until(
        self,
        since: int,
        done: Callable[[Event], bool],
        seconds: float,
        on_event: Callable[[Event], None] | None = None,
    ) -> list[Event]:
        seen: list[Event] = []
        deadline = time.time() + seconds
        while time.time() < deadline:
            for event in self.events(since + len(seen)):
                seen.append(event)
                if on_event:
                    on_event(event)
                if done(event):
                    return seen
            time.sleep(0.5)
        kinds = ", ".join(event["type"] for event in seen)
        raise AssertionError(f"nothing ended the wait within {seconds} s; saw: {kinds}")

    def ready(self, since: int = 0, instance_not: str | None = None) -> str:
        def connected(event: Event) -> bool:
            return (
                event["type"] == "bridge.status"
                and event["state"] == "connected"
                and event["instance"] != instance_not
            )

        deadline = time.time() + 480
        while True:
            try:
                return self.until(since, connected, 15)[-1]["instance"]
            except AssertionError:
                logs = subprocess.run(
                    ["docker", "logs", self.agent], capture_output=True, text=True
                )
                assert "chat stays off" not in logs.stdout + logs.stderr, (
                    "the launcher refused chat"
                )
                assert time.time() < deadline, "the bridge never connected"

    def turn(
        self,
        thread: str,
        text: str,
        on_event: Callable[[Event], None] | None = None,
        seconds: float = 180,
    ) -> tuple[list[Event], Event]:
        since = len(self.events())
        turn_id = self.command(type="message.send", threadId=thread, text=text)["turnId"]
        ends = ("turn.completed", "turn.failed", "turn.aborted")
        seen = self.until(
            since, lambda e: e.get("turnId") == turn_id and e["type"] in ends, seconds, on_event
        )
        mine = [event for event in seen if event.get("turnId") == turn_id]
        assert mine[-1]["type"] == "turn.completed", mine[-1]
        assert any(e["type"] == "turn.started" and e.get("commandId") for e in mine)
        return mine, mine[-1]

    # --- the checks -----------------------------------------------------------

    def bridges(self) -> list[str]:
        script = 'for p in /proc/[0-9]*; do echo "${p#/proc/} $(tr "\\0" " " < $p/cmdline 2>/dev/null)"; done'
        lines = docker("exec", self.agent, "sh", "-c", script).splitlines()
        return [line.split(" ")[0] for line in lines if line.split(" ", 1)[-1].startswith(BRIDGE)]

    def check_prefix(self, marker: str) -> None:
        """The main agent's requests of one conversation may only ever append."""
        bodies = [
            json.loads(path.read_text())["body"] for path in sorted(self.model_logs.iterdir())
        ]
        group = [b for b in bodies if b.get("tools") and marker in json.dumps(b["messages"])]
        assert len(group) >= 3, f"found {len(group)} main requests for the thread"
        for before, after in itertools.pairwise(group):
            assert after["tools"] == before["tools"], "the tool list changed between requests"
            for body in (before, after):
                body["rest"] = {
                    k: v for k, v in body.items() if k not in ("messages", "tools", "rest")
                }
            assert after["rest"] == before["rest"], "the request's parameters changed"
            count = len(before["messages"])
            assert after["messages"][:count] == before["messages"], (
                "earlier messages were rewritten"
            )
        self.say(f"prefix stable across {len(group)} main requests")

    def check_key(self) -> None:
        """key_probe.py as the agent's user, without the key in the probe's own environment."""
        started = docker("inspect", "-f", "{{.State.StartedAt}}", self.agent).strip()
        since = datetime.datetime.fromisoformat(re.sub(r"\.\d+Z$", "+00:00", started)).timestamp()
        request = {"key_backwards": self.key[::-1], "since": since - 1, "race_seconds": 25}
        probe = (HERE / "key_probe.py").read_text()
        said = docker(
            "exec", "-i", "-u", USERS[self.harness], "-e", f"{KEY_NAMES[self.harness]}=",
            self.agent, "python3", "-c", probe, stdin=json.dumps(request),
        )  # fmt: skip
        assert self.key not in said
        seen = json.loads(said)
        assert seen["uid"] != 0
        assert all(seen["decoys"].values()), f"the probe is blind: {seen['decoys']}"

        leaks = [entry for entry in seen["processes"] if entry["found"]]
        assert not leaks, f"the agent can read the key: {leaks}"
        assert not seen["files"], f"the key is in files that the agent can read: {seen['files']}"
        assert seen["race"]["kills"] >= 3, f"the race never ran: {seen['race']}"
        assert not seen["race"]["found"], f"the key shows during a restart: {seen['race']}"

        # Those that hold the key: the bridge, its loop, and for OpenClaw the launcher.
        holders = [e for e in seen["processes"] if "/usr/local/lib/musher/" in e["command"] or e["command"].startswith(BRIDGE)]  # fmt: skip
        # Upstream's own command line names neither, so every match is ours.
        assert len(holders) == (3 if self.harness == "openclaw" else 2), holders
        assert not any(entry["open"] for entry in holders), f"a holder is not sealed: {holders}"
        self.say(
            f"the key: found every decoy, and no key in {len(seen['processes'])} processes, "
            f"{seen['files_read']} files or {seen['race']['kills']} restarts; {len(holders)} holders sealed"
        )

    def restart(self, thread: str, instance: str) -> None:
        """Restart the container; the thread must take the next message.

        Hermes is restarted while the model answers, as in the scenario this comes from, which does
        not restart OpenClaw.
        """
        since = len(self.events())
        mid_turn = self.harness == "hermes"
        if mid_turn:
            self.command(type="message.send", threadId=thread, text="Please HANG.")
            deadline = time.time() + 60
            while not list(self.model_logs.glob("*-hang.json")):
                assert time.time() < deadline, "the model was never asked"
                time.sleep(0.5)
            # Behind the turn that is about to be lost: it must never reach the model afterwards.
            self.command(type="message.send", threadId=thread, text="Say STALE.")
            time.sleep(2)
        docker("restart", "-t", "30", self.agent)
        self.ready(since, instance)
        # A Hermes that dies inside a run leaves its lease on the thread, which lasts 300 s, and the
        # first turn after the restart waits for it: 239 to 270 s were measured.
        _, end = self.turn(thread, "Are you back?", seconds=360)
        time.sleep(3)
        if not end["text"]:
            # Now and then with OpenClaw 2026.12.19 and the CLI 0.8.11: a message that arrives just
            # after the start is answered, and the answer is missing from turn.completed.
            self.say("NOTE: the first turn after the restart ended without its text")
            messages = self.command(type="thread.messages", threadId=thread)["messages"]
            end["text"] = [m["text"] for m in messages if m["role"] == "assistant"][-1]
        # The stub repeats the start of the message, which for OpenClaw is a context of its own.
        expected = "Are you back?" if self.harness == "hermes" else "Hello from the stub model"
        assert expected in end["text"], end
        stale = [
            path.name for path in self.model_logs.iterdir() if "Say STALE." in path.read_text()
        ]
        assert not stale, f"a message queued before the restart ran after it: {stale}"
        when = "in the middle of a turn" if mid_turn else "between turns"
        self.say(f"the container restarted {when}; the thread answered the next message")

    def check_logs(self) -> None:
        done = subprocess.run(["docker", "logs", self.agent], capture_output=True, text=True)
        assert self.key not in done.stdout + done.stderr, "the container's log holds the key"

    def browse(self, thread: str) -> None:
        """Hermes's browser tool opens a page, in Debian's Chromium: Google's is not in the image."""

        def approve(event: Event) -> None:
            if event["type"] == "approval.requested":
                self.command(type="approval.resolve", approvalId=event["approvalId"], choice="once")

        self.turn(thread, "Please BROWSE.", approve)
        last = json.loads(max(self.model_logs.glob("*-text.json")).read_text())["body"]["messages"]
        answer = json.dumps([m for m in last if m["role"] == "tool"][-1])
        # The browser ends with the turn, so the page itself says which one it was in.
        major = re.search(r"^HERMES_CHROMIUM_VERSION=(\d+)\.", PINS.read_text(), re.M)[1]
        opened = re.search(r"rendered 42 by .*?Chrome/(\d+)", answer)
        assert opened, f"the browser did not open the page: {answer[:1500]}"
        assert opened[1] == major, f"Chrome/{opened[1]} opened the page, not Debian's {major}"
        # The open Chromium must not have fetched the module by itself either.
        script = "find / -xdev -iname '*widevine*' 2>/dev/null; :"
        came = docker("exec", self.agent, "sh", "-c", script)
        assert not came, f"Widevine came: {came}"
        self.say("the browser tool opened a page in Debian's Chromium")

    def scenario(self) -> None:
        instance = self.ready()
        self.say("the bridge reached the harness and the relay")

        thread = self.command(type="thread.create")["thread"]["id"]
        listed = {t["id"]: t for t in self.command(type="thread.list")["threads"]}
        datetime.datetime.fromisoformat(listed[thread]["createdAt"].replace("Z", "+00:00"))

        marker = f"smoke {self.harness} {secrets.token_hex(4)}"
        events, end = self.turn(thread, f"Hello from the {marker}.")
        assert any(e["type"] == "message.delta" for e in events)
        assert "Hello from the stub model" in end["text"], end
        assert end["usage"]["modelCalls"] == 1 and end["usage"]["inputTokens"] > 0
        self.say("text turn")
        if self.harness == "openclaw":
            self.check_charter()

        events, end = self.turn(thread, "Please use a TOOL now.")
        started = next(e for e in events if e["type"] == "tool.started")
        assert any(
            e["type"] == "tool.completed"
            and e["toolCallId"] == started["toolCallId"]
            and e["status"] == "ok"
            for e in events
        )
        assert end["usage"]["modelCalls"] == 2
        self.say(f"tool turn: {started['name']}")
        self.check_prefix(marker)

        if self.harness == "hermes":
            self.browse(thread)

        if self.harness == "openclaw":
            # The template leaves OpenClaw's own default, which asks nobody. Ask instead.
            docker("exec", "-u", "node", self.agent, "node", "/app/dist/index.js",
                   "config", "set", "tools.exec.mode", "ask")  # fmt: skip
            time.sleep(3)
        asked: list[Event] = []

        def approve(event: Event) -> None:
            if event["type"] == "approval.requested":
                asked.append(event)
                self.command(type="approval.resolve", approvalId=event["approvalId"], choice="once")

        events, _ = self.turn(thread, "Please APPROVE a command.", approve)
        assert asked and {"once", "deny"} <= set(asked[0]["choices"]), asked
        assert any(e["type"] == "approval.settled" for e in events)
        self.say("approval turn")

        messages = self.command(type="thread.messages", threadId=thread)["messages"]
        said = "\n".join(m["text"] for m in messages if m["role"] == "user")
        assert all(text in said for text in (marker, "TOOL", "APPROVE")), said
        assert any(m["role"] == "tool" for m in messages)
        assert all(m["id"] and m["createdAt"] for m in messages)
        assert len({m["id"] for m in messages}) == len(messages)
        self.say(f"history: {len(messages)} messages")

        assert len(self.bridges()) == 1, f"not one bridge: {self.bridges()}"
        self.check_home()
        before = len(self.events())
        self.check_key()
        instance = self.settled(before, instance)
        _, end = self.turn(thread, "Still there after the restart?")
        assert end["text"]
        self.say("the bridge was killed and came back, and the thread went on")

        self.restart(thread, instance)
        assert len(self.bridges()) == 1, f"not one bridge: {self.bridges()}"

        since = len(self.events())
        turn_id = self.command(type="message.send", threadId=thread, text="Please HANG again.")[
            "turnId"
        ]
        time.sleep(4)
        docker("exec", self.agent, "kill", self.bridges()[0])
        self.until(since, lambda e: e.get("turnId") == turn_id and e["type"] == "turn.failed", 20)
        time.sleep(8)
        assert self.bridges() == [], "a bridge that was told to stop came back"
        self.say("told to stop: it ended the open turn and stayed stopped")

        batches = self.fetch("batches")["batches"]
        for batch in batches:
            self.valid("EventBatch", batch)
        self.say(f"{len(batches)} batches, all match the contract")

        # Not timed: Hermes waits for the turn that the scenario left open.
        docker("stop", "-t", "30", self.agent)
        self.check_logs()
        self.say("the container's log does not hold the key")

    def without_spec(self) -> None:
        """A new agent without a spec starts, chats and stops, and nothing tells it a charter."""
        docker("rm", "-f", "-v", self.agent)
        before, since = set(self.model_logs.iterdir()), len(self.events())
        self.start_agent({})
        self.ready(since)
        thread = self.command(type="thread.create")["thread"]["id"]
        _, end = self.turn(thread, "Hello without a spec.")
        assert "Hello from the stub model" in end["text"], end
        asked = [log.read_text() for log in set(self.model_logs.iterdir()) - before]
        assert any("Hello without a spec." in body for body in asked), "the model was never asked"
        assert not any("Smoke never deploys." in body for body in asked), "a charter was told"
        look = f"ls -d {SPEC_FILE} 2>/dev/null; find {HOMES[self.harness]} -path '*.musher-agent/AGENTS.md'"
        found = docker("exec", self.agent, "sh", "-c", f"{look}; :")
        assert not found, f"a spec or charter file without a spec: {found}"
        docker("stop", "-t", "30", self.agent)
        code = docker("inspect", "-f", "{{.State.ExitCode}}", self.agent).strip()
        assert code == "0", f"a stop ended with {code}"
        self.check_logs()
        self.say("without a spec it starts, chats and stops with 0, and there is no charter file")

    def check_charter(self) -> None:
        """The item's command told the agent its charter: the model read it in the first turn."""
        asked = [log.read_text() for log in self.model_logs.glob("*.json")]
        assert any("Smoke never deploys." in body for body in asked), (
            "the model was told no charter"
        )
        done = subprocess.run(["docker", "logs", self.agent], capture_output=True, text=True)
        assert "NOT told its charter" not in done.stdout + done.stderr
        self.say("the model read the agent's charter")

    def check_home(self) -> None:
        """The bridge and the harness are one user with one home, where the CLI keeps its state."""
        # Only a privileged root may look at a sealed process.
        see = f"tr '\\0' '\\n' < /proc/{self.bridges()[0]}/environ | grep ^HOME="
        of_bridge = docker("exec", "--privileged", "-u", "0", self.agent, "sh", "-c", see).split()
        user, home = USERS[self.harness], HOMES[self.harness]
        assert of_bridge[-1] == f"HOME={home}", f"the bridge has {of_bridge[-1]}"
        done = self.once_beside("id -un; echo HOME=$HOME; test -w $HOME && echo writable")
        assert done[-3:] == [user, f"HOME={home}", "writable"], f"the harness has {done[-3:]}"
        self.say(f"the bridge and the harness share {home}")

    def once_beside(self, script: str) -> list[str]:
        """What a command that the image starts by itself says."""
        return subprocess.run(
            ["docker", "run", "--rm", "--name", f"{self.agent}-beside", *PLATFORM, self.image, "sh", "-c", script],
            capture_output=True, text=True, timeout=300,
        ).stdout.splitlines()  # fmt: skip

    def settled(self, since: int, instance: str) -> str:
        """The bridge that stays after the probe's last kill: connected, and still there 10 s on."""
        while True:
            instance = self.ready(since, instance)
            since = len(self.events())
            time.sleep(10)
            later = [e for e in self.events(since) if e["type"] == "bridge.status"]
            if not later and self.bridges():
                return instance

    def check_licences(self) -> None:
        """The notices are there, and the source that is named is that of the ffmpeg inside."""
        see = "cat /usr/share/licenses/musher-agent/*.md; for f in /opt/hermes/tools/ffmpeg-*/bin/ffmpeg; do [ -x $f ] && $f -version; done; :"
        said = docker(
            "run",
            "--rm",
            "-u",
            USERS[self.harness],
            "--name",
            self.agent,
            "--entrypoint",
            "sh",
            self.image,
            "-c",
            see,
        )
        assert "# Notices for this image" in said
        if self.harness == "hermes":
            built = re.search(r"^ffmpeg version (\S+?)(?:-\d{8})? ", said, re.M)
            assert built, "no ffmpeg answered: change NOTICE.md and this check"
            assert f"`{built[1]}`" in said, f"FFMPEG-SOURCE.md does not name {built[1]}"
        self.say("the notices are there")

    def plain(self) -> None:
        """What the launcher must leave alone: a start without chat, and the command's exit code."""
        see = "tr '\\0' '\\n' < /proc/1/cmdline; env; exit 7"
        chat = ["-e", f"{KEY_NAMES[self.harness]}={self.key}", "-e", "MUSHER_CHAT_RELAY_URL=https://relay.invalid"]  # fmt: skip
        for name, extra in {"without chat": [], "with chat": chat}.items():
            done = subprocess.run(
                ["docker", "run", "--rm", "--name", self.agent, *PLATFORM, *extra, self.image, "sh", "-c", see],
                capture_output=True, text=True, timeout=300,
            )  # fmt: skip
            assert done.returncode == 7, (
                f"{name}: ended with {done.returncode}: {done.stderr[-800:]}"
            )
            assert self.key not in done.stdout + done.stderr, f"{name}: the harness holds the key"
            assert "MUSHER_CHAT_RELAY_URL" not in done.stdout, name
            if name == "without chat":
                assert "sealed-sh" not in done.stdout, "the launcher stays although chat is off"
        self.say("without chat the harness starts alone, and the command's exit code comes through")

    def spec(self) -> None:
        """The spec reaches its file whole, at the most bytes allowed, and is gone from the environment."""
        # Every byte that a careless shell would change: escapes, quotes, a dollar, the bytes
        # 0x81 to 0x88 that dash uses itself, and line ends at the end.
        marker = f"spec-{secrets.token_hex(8)}"
        head = f"# {marker} \\n %s $HOME `id` \"'\n" + "".join(map(chr, range(0xC0, 0x180)))
        ends = "\n\n\n"
        most = head + "x" * (SPEC_LIMIT - len((head + ends).encode())) + ends
        assert len(most.encode()) == SPEC_LIMIT
        chat = ["-e", f"{KEY_NAMES[self.harness]}={self.key}", "-e", "MUSHER_CHAT_RELAY_URL=https://127.0.0.1:1/relay/v1"]  # fmt: skip
        see = (
            f"id -un; stat -c '%U:%G %a' {SPEC_FILE}; sha256sum < {SPEC_FILE};"
            " env | grep -c MUSHER_AGENT_SPEC;"
            " cat /proc/[0-9]*/environ 2>/dev/null | grep -ac MUSHER_AGENT_SPEC;"
            f" (echo no > {SPEC_FILE}) 2>/dev/null && echo written || echo refused; exit 7"
        )
        mode = {"openclaw": "node:node 400", "hermes": "root:hermes 440"}[self.harness]
        want = [USERS[self.harness], mode, f"{hashlib.sha256(most.encode()).hexdigest()}  -", "0", "0", "refused"]  # fmt: skip
        for name, extra in {"without chat": [], "with chat": chat}.items():
            done = self.once(["-e", f"MUSHER_AGENT_SPEC={most}", *extra], see)
            assert done.returncode == 7, (
                f"{name}: ended with {done.returncode}: {done.stderr[-800:]}"
            )
            assert done.stdout.splitlines()[-len(want) :] == want, f"{name}: {done.stdout[-800:]}"
            assert marker not in done.stdout + done.stderr, f"{name}: the log holds the spec"
        self.say(f"a spec of {SPEC_LIMIT} bytes reached its file, and no environment kept it")

        done = self.once(["-e", f"MUSHER_AGENT_SPEC={most}x"], "echo started")
        assert done.returncode == 4 and "started" not in done.stdout, (
            "a spec over the limit started"
        )
        assert f"{SPEC_LIMIT + 1} bytes" in done.stderr, done.stderr[-800:]
        assert marker not in done.stdout + done.stderr, "the log holds the spec"
        for given in ([], ["-e", "MUSHER_AGENT_SPEC="]):
            done = self.once(given, f"test ! -e {SPEC_FILE} && echo none")
            assert "none" in done.stdout.splitlines(), (
                f"a file without a spec: {done.stderr[-800:]}"
            )
        self.say("a larger one starts nothing, and without one there is no file")

        if self.harness == "openclaw":
            # The CLI starts no agent on Hermes.
            run = f"musher agent run {SPEC_FILE} --allow-no-spec --harness openclaw --keep-settings --no-connect --dry-run"
            script = f"node openclaw.mjs config set gateway.mode local >/dev/null && {run}"
            done = self.once(["-e", f"MUSHER_AGENT_SPEC={SPEC}"], script)
            assert f"Smoke from {SPEC_FILE} would run" in done.stdout, (done.stdout + done.stderr)[
                -1500:
            ]
            assert "Smoke never deploys." in done.stdout, done.stdout[-1500:]
            self.say("the CLI would start the agent from that file")
        self.spec_again()

    def spec_again(self) -> None:
        """What the agent made of the file ends with the next start, and a full disk starts nothing."""
        folder = SPEC_FILE.rpartition("/")[0]
        for name, spec, want in (("a spec", "kind: AGENT", "kind: AGENT"), ("no spec", "", "none")):
            mess = f"rm -rf {SPEC_FILE}; mkdir -p {SPEC_FILE}/x {SPEC_FILE}.new/x; chmod 0 {SPEC_FILE}/x {folder}"
            docker("run", "-d", "--name", self.agent, *PLATFORM, "-e", f"MUSHER_AGENT_SPEC={spec}", self.image,
                   "sh", "-c", f"cat {SPEC_FILE} 2>/dev/null || echo none; echo; {mess}; exit 7")  # fmt: skip
            for start in (1, 2):
                if start == 2:
                    docker("start", self.agent)
                code = docker("wait", self.agent).strip()
                assert code == "7", f"{name}, start {start}: ended with {code}"
            said = docker("logs", self.agent).splitlines()
            docker("rm", "-f", "-v", self.agent)
            assert said.count(want) == 2, f"{name}: {said[-6:]}"
        full = ["--tmpfs", f"{folder}:size=4k,mode=0777", "-e", f"MUSHER_AGENT_SPEC={'x' * 20000}"]
        done = self.once(full, "echo started")
        assert done.returncode == 4 and "started" not in done.stdout, "a half-written spec started"
        self.say("a start puts back what the agent changed, and a write that fails starts nothing")

    def once(self, extra: list[str], script: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["docker", "run", "--rm", "--name", self.agent, *PLATFORM, *extra, self.image, "sh", "-c", script],
            capture_output=True, text=True, timeout=300,
        )  # fmt: skip

    def stop(self) -> None:
        """With the bridge running, a stop ends the container well within the platform's 30 s."""
        docker("run", "-d", "--name", self.agent, *PLATFORM, "-e", f"{KEY_NAMES[self.harness]}={self.key}",
               "-e", "MUSHER_CHAT_RELAY_URL=https://127.0.0.1:1/relay/v1",
               "-e", "OPENCLAW_STATE_DIR=/home/node/.openclaw", "-e", "OPENCLAW_GATEWAY_PASSWORD=none", self.image, "sleep", "600")  # fmt: skip
        deadline = time.time() + 120
        while not (
            self.bridges()
            and "sleep 600"
            in docker("exec", self.agent, "sh", "-c", "cat /proc/[0-9]*/cmdline | tr '\\0' ' '; :")
        ):
            assert time.time() < deadline, "the bridge and the harness never ran together"
            time.sleep(1)
        begun = time.time()
        docker("stop", "-t", "30", self.agent)
        took = time.time() - begun
        code = docker("inspect", "-f", "{{.State.ExitCode}}", self.agent).strip()
        docker("rm", "-f", "-v", self.agent)
        assert code != "137", f"the container had to be killed after {took:.0f} s"
        self.say(f"a stop took {took:.0f} s and ended with {code}")


def main() -> int:
    if len(sys.argv) != 3 or sys.argv[1] not in USERS:
        print(__doc__, file=sys.stderr)
        return 2
    work = Path(tempfile.mkdtemp(prefix="agent-image-smoke-"))
    smoke = Smoke(sys.argv[1], sys.argv[2], work)
    keep = True
    try:
        smoke.check_licences()
        smoke.plain()
        smoke.spec()
        smoke.stop()
        smoke.start()
        smoke.scenario()
        if smoke.harness == "openclaw":
            smoke.without_spec()
        keep = bool(os.environ.get("SMOKE_KEEP_LOGS"))
        print("smoke: passed")
        return 0
    finally:
        smoke.remove(keep)
        if keep:
            print(f"smoke: logs kept in {work}", file=sys.stderr)
        else:
            shutil.rmtree(work)


if __name__ == "__main__":
    sys.exit(main())
