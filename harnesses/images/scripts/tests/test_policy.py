"""The agent images' definition, against the committed tree and broken copies of it."""

from __future__ import annotations

import shutil
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import policy


@pytest.fixture
def tree(tmp_path: Path) -> Path:
    (tmp_path / "harnesses/images/docker").mkdir(parents=True)
    for name in (policy.PINS, policy.DOCKERFILE):
        shutil.copy(policy.ROOT / name, tmp_path / name)
    return tmp_path


def test_the_committed_definition_passes() -> None:
    assert policy.check(policy.ROOT) == []


@pytest.mark.parametrize(
    ("name", "old", "new", "says"),
    [
        (policy.PINS, "@sha256:", "@sha1:", "is not exact"),
        (policy.PINS, "HERMES_REVISION=", "HERMES_REVISON=", "HERMES_REVISION is missing"),
        (policy.DOCKERFILE, "--chmod=0711", "--chmod=0755", "or the agent can read the key"),
        (policy.DOCKERFILE, "HEALTHCHECK NONE", "HEALTHCHECK CMD true", "health check"),
        (policy.DOCKERFILE, "HEALTHCHECK NONE", "# none", "has no HEALTHCHECK NONE"),
        (policy.DOCKERFILE, "ARG OPENCLAW_IMAGE", "ARG OPENCLAW_IMAGE=x:y", "has a default"),
        (policy.DOCKERFILE, "ARG VERSION", "RUN apt-get update", "no pin names"),
        (policy.DOCKERFILE, "sh /run/install", "sh -x /run/install", "no pin names"),
        (policy.DOCKERFILE, "FROM hermes-without-chrome", "FROM x/hermes:1", "without Chrome"),
        (policy.PINS, "DEBIAN_SNAPSHOT=2026", "DEBIAN_SNAPSHOT=latest", "is not exact"),
    ],
)
def test_a_broken_definition_is_refused(
    tree: Path, name: str, old: str, new: str, says: str
) -> None:
    text = (tree / name).read_text()
    assert old in text
    (tree / name).write_text(text.replace(old, new, 1))
    assert any(says in violation.message for violation in policy.check(tree))
