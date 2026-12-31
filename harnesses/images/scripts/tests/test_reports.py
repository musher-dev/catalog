"""What the test takes from an item, where one drifts from the pins, and the scan's short report."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pins
import scan_report
import template

COMPONENT = """
spec:
  contract:
    inputs:
      home: {default: /opt/data, target: {envVar: HERMES_HOME}}
      key: {target: {envVar: HERMES_CUSTOM_MUSHER_CHAT_API_KEY}}
  workload:
    source: {image: "nousresearch/hermes-agent:v1.1.0"}
    command:
      - python
      - |
        before()
        # >>> musher-chat-bridge abc (generated)
        start("the bridge")
        # <<< musher-chat-bridge
        after()
"""


PINNED = {"HERMES_IMAGE": f"docker.io/nousresearch/hermes-agent:v1.1.0@sha256:{'a' * 64}"}


def test_what_an_item_runs_leaves_out_the_inlined_bridge_and_keeps_the_defaults() -> None:
    live = template.parse(COMPONENT)
    assert live["command"][1] == "before()\nafter()\n"
    assert live["env"] == {"HERMES_HOME": "/opt/data"}


@pytest.mark.parametrize("harness", sorted(template.COMPONENTS))
def test_the_real_items_are_readable_and_lose_both_scripts(harness: str) -> None:
    live = template.read(harness)
    said = "".join(live["command"])
    assert live["env"] and said
    assert "musher-chat-bridge" not in said and "musher-cdp-relay" not in said


def test_the_same_version_has_no_drift() -> None:
    assert template.drift("hermes", template.parse(COMPONENT), PINNED) == []


def test_drift_names_both_versions() -> None:
    changed = template.parse(COMPONENT.replace("v1.1.0", "v1.0.9"))
    assert template.drift("hermes", changed, PINNED) == [
        "hermes: the item runs v1.0.9, and the image is built from v1.1.0"
    ]


def test_an_item_must_pin_our_image_by_digest() -> None:
    ours = f"{pins.HARNESSES['hermes'].image}:v1.1.0-musher.4"
    named = COMPONENT.replace("nousresearch/hermes-agent:v1.1.0", ours)
    assert "without a digest" in template.drift("hermes", template.parse(named), PINNED)[0]
    exact = named.replace(ours, f"{ours}@sha256:{'b' * 64}")
    assert template.drift("hermes", template.parse(exact), PINNED) == []


def test_the_scan_report_counts_everything_and_names_what_has_a_fix() -> None:
    def found(ident: str, severity: str, fixed: str = "") -> dict:
        return {
            "VulnerabilityID": ident,
            "Severity": severity,
            "PkgName": "p",
            "InstalledVersion": "1",
            "FixedVersion": fixed,
        }

    items = [
        found("CVE-1", "CRITICAL", "2"),
        found("CVE-2", "CRITICAL"),
        found("CVE-3", "HIGH", "2"),
    ]
    said = scan_report.report(
        "hermes", "i", {"Results": [{"Target": "t", "Vulnerabilities": items}]}
    )
    assert "| CRITICAL | 2 | 1 |" in said
    assert "CVE-1" in said
    assert "CVE-2" not in said
