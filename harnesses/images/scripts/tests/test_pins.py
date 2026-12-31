"""The agent images' pins: what a tag is, which releases a move takes, and what needs a new tag."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pins

OLD, NEW = "sha256:" + "a" * 64, "sha256:" + "b" * 64
FILE = f"""# a comment
HERMES_IMAGE=docker.io/nousresearch/hermes-agent:v1.1.0@{OLD}
HERMES_REVISION=3
HERMES_CHROMIUM_VERSION=156.0.1-1~deb13u1
DEBIAN_SNAPSHOT=20261229T000000Z
OPENCLAW_IMAGE=ghcr.io/openclaw/openclaw:2026.12.19@{OLD}
OPENCLAW_REVISION=2
MUSHER_CLI_VERSION=0.8.11
MUSHER_CLI_SLIM_AMD64_SHA256={"1" * 64}
MUSHER_CLI_SLIM_ARM64_SHA256={"2" * 64}
"""


@pytest.fixture
def world(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> dict:
    """A repository with FILE, and sources that a test changes. By default nothing is newer."""
    for name in ("hermes", "openclaw"):
        (tmp_path / "harnesses/images/licenses" / name).mkdir(parents=True)
    (tmp_path / pins.PINS).write_text(FILE)
    state = {
        "root": tmp_path,
        "tags": {
            "NousResearch/hermes-agent": ["v1.1.0"],
            "openclaw/openclaw": ["v2026.12.19"],
            pins.CLI: ["v0.8.11"],
        },
        "digests": {"v1.1.0": OLD, "2026.12.19": OLD},
        "chromium": {"amd64": "156.0.1-1~deb13u1", "arm64": "156.0.1-1~deb13u1"},
    }

    def releases(repository: str, pattern) -> list:
        matches = [pattern.match(tag) for tag in state["tags"][repository]]
        return [tuple(int(part) for part in match.groups()) for match in matches if match]

    def digest(_: str, tag: str) -> str:
        if tag not in state["digests"]:
            raise pins.PinError(f"no {tag}")
        return state["digests"][tag]

    monkeypatch.setattr(pins, "releases", releases)
    monkeypatch.setattr(pins, "digest", digest)
    monkeypatch.setattr(pins, "debian_chromium", lambda _, arch: state["chromium"][arch])
    monkeypatch.setattr(
        pins, "licence_files", lambda harness, v: {f"harnesses/images/licenses/{harness.name}/L": v}
    )
    sums = (
        f"{'3' * 64}  musher_0.9.0_linux_amd64_slim.tar.gz\n"
        f"{'4' * 64}  musher_0.9.0_linux_arm64_slim.tar.gz\n"
    )
    monkeypatch.setattr(pins, "fetch", lambda url, headers: (sums.encode(), {}))
    return state


def moved(world: dict) -> dict[str, str]:
    pins.move(world["root"])
    return pins.parse((world["root"] / pins.PINS).read_text())


def test_the_tag_is_the_upstream_tag_and_our_revision() -> None:
    held = pins.parse(FILE)
    assert pins.tag(held, pins.HARNESSES["hermes"]) == "v1.1.0-musher.3"
    assert pins.tag(held, pins.HARNESSES["openclaw"]) == "2026.12.19-musher.2"


def test_nothing_newer_changes_nothing(world: dict) -> None:
    moved(world)
    assert (world["root"] / pins.PINS).read_text() == FILE


def test_a_new_upstream_version_starts_at_revision_one(world: dict) -> None:
    world["tags"]["openclaw/openclaw"] += ["v2026.12.22", "v2026.11.35"]
    world["digests"]["2026.12.22"] = NEW
    now = moved(world)
    assert now["OPENCLAW_IMAGE"] == f"ghcr.io/openclaw/openclaw:2026.12.22@{NEW}"
    assert (now["OPENCLAW_REVISION"], now["HERMES_REVISION"]) == ("1", "3")
    assert (world["root"] / "harnesses/images/licenses/openclaw/L").read_text() == "2026.12.22"


def test_a_rebuilt_upstream_tag_is_a_new_revision(world: dict) -> None:
    world["digests"]["v1.1.0"] = NEW
    now = moved(world)
    assert (now["HERMES_IMAGE"][-71:], now["HERMES_REVISION"]) == (NEW, "4")


def test_a_new_cli_is_a_new_revision_of_both(world: dict) -> None:
    world["tags"][pins.CLI].append("v0.9.0")
    now = moved(world)
    assert now["MUSHER_CLI_VERSION"] == "0.9.0"
    assert now["MUSHER_CLI_SLIM_ARM64_SHA256"] == "4" * 64
    assert (now["HERMES_REVISION"], now["OPENCLAW_REVISION"]) == ("4", "3")


def test_a_new_chromium_is_a_new_revision_of_hermes_alone(
    world: dict, capsys: pytest.CaptureFixture[str]
) -> None:
    world["chromium"]["amd64"] = "156.0.2-1~deb13u1"
    assert moved(world)["HERMES_REVISION"] == "3"
    assert "not built it for every architecture" in capsys.readouterr().out
    world["chromium"]["arm64"] = "156.0.2-1~deb13u1"
    now = moved(world)
    assert now["HERMES_CHROMIUM_VERSION"] == "156.0.2-1~deb13u1"
    assert now["DEBIAN_SNAPSHOT"] > "20261229T000000Z"
    assert (now["HERMES_REVISION"], now["OPENCLAW_REVISION"]) == ("4", "2")


def test_a_new_year_is_taken_and_a_new_hermes_major_waits(
    world: dict, capsys: pytest.CaptureFixture[str]
) -> None:
    world["tags"]["openclaw/openclaw"].append("v2027.1.2")
    world["tags"]["NousResearch/hermes-agent"] += ["v2.0.0", "v2026.9.24"]
    world["digests"]["2027.1.2"] = NEW
    now = moved(world)
    assert "2027.1.2@" in now["OPENCLAW_IMAGE"]
    assert "v1.1.0@" in now["HERMES_IMAGE"]
    said = capsys.readouterr().out
    assert "2.0.0 is a new major" in said
    assert "2026.9.24" not in said


def test_a_source_that_does_not_answer_holds_back_its_own_pin_alone(
    world: dict, capsys: pytest.CaptureFixture[str]
) -> None:
    world["tags"]["NousResearch/hermes-agent"].append("v1.1.2")  # its image is not there yet
    world["tags"]["openclaw/openclaw"].append("v2026.12.22")
    world["digests"]["2026.12.22"] = NEW
    now = moved(world)
    assert "v1.1.0@" in now["HERMES_IMAGE"] and now["HERMES_REVISION"] == "3"
    assert "2026.12.22@" in now["OPENCLAW_IMAGE"]
    assert "hermes stays where it is" in capsys.readouterr().out


def test_a_change_to_an_image_needs_a_new_tag(world: dict, monkeypatch: pytest.MonkeyPatch) -> None:
    root = world["root"]
    monkeypatch.setattr(pins, "ROOT", root)

    def git(*args: str) -> None:
        name = ["-c", "user.name=t", "-c", "user.email=t@localhost"]
        subprocess.run(["git", "-C", str(root), *name, *args], check=True, capture_output=True)

    (root / "harnesses/images/launcher").mkdir()
    launcher = root / "harnesses/images/launcher/launch.sh"
    launcher.write_text("one")
    git("init", "-q")
    git("add", "-A")
    git("commit", "-q", "-m", "base")
    assert pins.unbumped("HEAD") == []

    launcher.write_text("two")
    assert [line.split(":")[0] for line in pins.unbumped("HEAD")] == ["hermes", "openclaw"]
    held = root / pins.PINS
    held.write_text(FILE.replace("HERMES_REVISION=3", "HERMES_REVISION=4"))
    assert [line.split(":")[0] for line in pins.unbumped("HEAD")] == ["openclaw"]
