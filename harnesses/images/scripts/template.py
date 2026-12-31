"""What the hosted harnesses' items run, for the smoke test, and where they name another version.

    template.py drift    report where an item and versions.env differ; exits 0 either way

`read` leaves out the two scripts that the items carry in their command: the chat bridge, which the
image starts by itself, and the relay of the computer's browser, which the test does not use.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import yaml

import pins as image_pins

ROOT = Path(__file__).resolve().parents[3]

COMPONENTS = {
    "openclaw": "harnesses/templates/musher-agent-openclaw/.musher/components/openclaw.yaml",
    "hermes": "harnesses/templates/musher-agent-hermes/.musher/components/hermes-agent.yaml",
}
BLOCKS = (
    # OpenClaw's command is one line of shell, Hermes's is Python.
    r': "(musher-(?:cdp-relay|chat-bridge)) begin .*?: "\1 end"; ?',
    r"# >>> (musher-(?:cdp-relay|chat-bridge)) .*?# <<< \1\n",
)


def strip(argument: str) -> str:
    for block in BLOCKS:
        argument = re.sub(block, "", argument, flags=re.S)
    return argument


def parse(component: str) -> dict:
    spec = yaml.safe_load(component)["spec"]
    env = {}
    for entry in (spec.get("contract", {}).get("inputs") or {}).values():
        name = (entry.get("target") or {}).get("envVar")
        if name and "default" in entry:
            value = entry["default"]
            env[name] = value if isinstance(value, str) else json.dumps(value)
    return {
        "image": spec["workload"]["source"]["image"],
        "env": env,
        "command": [strip(argument) for argument in spec["workload"]["command"]],
    }


def read(harness: str) -> dict:
    """The image, settings and command of one harness's item."""
    return parse((ROOT / COMPONENTS[harness]).read_text())


def version(image: str) -> str:
    """The upstream version in an image's tag, ours or upstream's."""
    return image.split("@")[0].rsplit(":", 1)[-1].split("-musher.")[0]


def drift(harness: str, live: dict, pinned: dict[str, str]) -> list[str]:
    ours = image_pins.HARNESSES[harness]
    lines = []
    runs, builds = version(live["image"]), image_pins.split(pinned[ours.key("IMAGE")])[1]
    if runs != builds:
        lines.append(f"{harness}: the item runs {runs}, and the image is built from {builds}")
    if live["image"].startswith(ours.image) and "@sha256:" not in live["image"]:
        lines.append(f"{harness}: the item names our image without a digest")
    return lines


def main() -> int:
    if sys.argv[1:] != ["drift"]:
        print(__doc__, file=sys.stderr)
        return 2
    pinned = image_pins.parse((ROOT / image_pins.PINS).read_text())
    for harness in COMPONENTS:
        for line in drift(harness, read(harness), pinned):
            print(f"- {line}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
