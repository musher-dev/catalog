"""The agent images carry pinned bytes alone, and keep the relay's key sealed.

`harnesses/images/README.md` is the reference. The rule holds what a review could miss:

- `harnesses/images/versions.env` has every pin, and each is exact: an image by tag and digest, the musher CLI by
  version and sha256;
- `harnesses/images/docker/Dockerfile` gives no pin a default and downloads nothing, so what an image holds is its
  upstream image and the files named there. The one `RUN` it may have is Hermes's browser, whose script
  takes packages from one dated snapshot of Debian's archive;
- Hermes's stage starts from the image without Google Chrome that `harnesses/images/build.sh` makes, never from the
  upstream's own, whose Widevine nobody may pass on;
- the bridge and the shell that starts it are root's files with mode 0711. The kernel keeps a
  process's memory and environment from others only while its user cannot read its program, so a
  readable copy would hand the relay's key to the agent;
- no health check: it would run as the agent's user with the key in its environment.
"""

from __future__ import annotations

import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Final

ROOT = Path(__file__).resolve().parents[3]
PINS: Final[str] = "harnesses/images/versions.env"
DOCKERFILE: Final[str] = "harnesses/images/docker/Dockerfile"

IMAGE: Final[re.Pattern[str]] = re.compile(r"[a-z0-9./-]+:[A-Za-z0-9._-]+@sha256:[0-9a-f]{64}")
SHA256: Final[re.Pattern[str]] = re.compile(r"[0-9a-f]{64}")
REQUIRED: Final[dict[str, re.Pattern[str]]] = {
    "HERMES_IMAGE": IMAGE,
    "HERMES_REVISION": re.compile(r"[1-9]\d*"),
    "HERMES_CHROMIUM_VERSION": re.compile(r"[0-9.]+-[0-9A-Za-z.+~]+"),
    "DEBIAN_SNAPSHOT": re.compile(r"20\d{6}T\d{6}Z"),
    "OPENCLAW_IMAGE": IMAGE,
    "OPENCLAW_REVISION": re.compile(r"[1-9]\d*"),
    "MUSHER_CLI_VERSION": re.compile(r"\d+\.\d+\.\d+"),
    "MUSHER_CLI_SLIM_AMD64_SHA256": SHA256,
    "MUSHER_CLI_SLIM_ARM64_SHA256": SHA256,
    "TEST_NODE_IMAGE": IMAGE,
}
CHROMIUM: Final[str] = (
    "RUN --mount=type=bind,source=docker/install-chromium.sh,target=/run/install-chromium.sh"
    " sh /run/install-chromium.sh"
)
WITHOUT_CHROME: Final[str] = "FROM hermes-without-chrome AS hermes-upstream"
SEALED: Final[tuple[str, ...]] = ("/usr/local/lib/musher/sealed-sh", "/usr/local/bin/musher")


@dataclass(frozen=True)
class Violation:
    path: Path
    line: int
    message: str


def _check_pins(root: Path) -> list[Violation]:
    violations = []
    seen: dict[str, int] = {}
    for number, raw in enumerate((root / PINS).read_text().splitlines(), start=1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        key, separator, value = line.partition("=")
        if not separator or key not in REQUIRED or key in seen:
            message = f"{key} is not a pin that an agent image reads, or is set twice"
            violations.append(Violation(root / PINS, number, message))
            continue
        seen[key] = number
        if not REQUIRED[key].fullmatch(value):
            message = f"{key} is not exact: it must match {REQUIRED[key].pattern}"
            violations.append(Violation(root / PINS, number, message))
    for key in REQUIRED.keys() - seen.keys():
        violations.append(Violation(root / PINS, 0, f"{key} is missing"))
    return violations


def _check_dockerfile(root: Path) -> list[Violation]:
    path = root / DOCKERFILE
    violations = []
    stages: dict[str, set[str]] = {}
    stage = ""
    for number, line in enumerate(path.read_text().splitlines(), start=1):
        words = line.split()
        if not words or line.startswith((" ", "#")):
            continue
        instruction = words[0].upper()
        if instruction == "FROM":
            stage = words[-1]
            stages[stage] = set()
        if instruction == "ARG" and "=" in line:
            message = f"{words[1].split('=')[0]} has a default; its one source is {PINS}"
            violations.append(Violation(path, number, message))
        if instruction in ("RUN", "ADD") and line != CHROMIUM:
            message = f"{instruction} can bring in bytes that no pin names; COPY a verified file"
            violations.append(Violation(path, number, message))
        if instruction == "HEALTHCHECK":
            if words[1:] == ["NONE"]:
                stages[stage].add("healthcheck")
            else:
                message = "a health check runs as the agent's user with the relay's key"
                violations.append(Violation(path, number, message))
        if instruction == "COPY" and words[-1] in SEALED:
            stages[stage].add(words[-1])
            if "--chown=0:0" not in words or "--chmod=0711" not in words:
                message = (
                    f"{words[-1]} must be root's with mode 0711, or the agent can read the key"
                )
                violations.append(Violation(path, number, message))
    if WITHOUT_CHROME not in path.read_text().splitlines():
        message = f"Hermes must start from the image without Chrome: `{WITHOUT_CHROME}`"
        violations.append(Violation(path, 0, message))
    for harness in ("hermes", "openclaw"):
        for part in ("healthcheck", *SEALED):
            if part not in stages.get(harness, set()):
                what = "HEALTHCHECK NONE" if part == "healthcheck" else f"COPY to {part}"
                violations.append(Violation(path, 0, f"the stage {harness} has no {what}"))
    return violations


def check(root: Path) -> list[Violation]:
    return _check_pins(root) + _check_dockerfile(root)


if __name__ == "__main__":
    found = check(ROOT)
    for violation in found:
        path = violation.path.relative_to(ROOT)
        print(f"{path}:{violation.line}: {violation.message}", file=sys.stderr)
    sys.exit(1 if found else 0)
