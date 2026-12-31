"""Turn trivy's JSON report of an agent image into a short Markdown one.

    scan_report.py <harness> <image> <trivy report>

It counts what trivy found in the whole image, upstream's part included, and names the critical
findings that a fix exists for. Nothing here fails a build: harnesses/images/README.md, "The scan", says why.
"""

from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path

SEVERITIES = ("CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN")
SHOWN = 25


def report(harness: str, image: str, found: dict) -> str:
    every: Counter[str] = Counter()
    fixable: Counter[str] = Counter()
    critical: dict[tuple[str, str, str, str], str] = {}
    for result in found.get("Results") or []:
        for item in result.get("Vulnerabilities") or []:
            every[item["Severity"]] += 1
            if not item.get("FixedVersion"):
                continue
            fixable[item["Severity"]] += 1
            if item["Severity"] == "CRITICAL":
                key = (item["VulnerabilityID"], item["PkgName"], item["InstalledVersion"])
                critical[(*key, item["FixedVersion"])] = item.get("PkgPath") or result["Target"]
    lines = [
        f"### {harness}: `{image}`",
        "",
        "| Severity | Found | With a fix |",
        "| --- | --- | --- |",
        *(f"| {name} | {every[name]} | {fixable[name]} |" for name in SEVERITIES if every[name]),
        "",
    ]
    if critical:
        lines += [
            "Critical, with a fix:",
            "",
            "| Id | Package | Installed | Fixed in | Where |",
            "| --- | --- | --- | --- | --- |",
            *(
                f"| {ident} | {package} | {installed} | {fixed} | `{where}` |"
                for (ident, package, installed, fixed), where in sorted(critical.items())[:SHOWN]
            ),
            "",
        ]
        if len(critical) > SHOWN:
            lines += [
                f"And {len(critical) - SHOWN} more: the full report is the run's artifact.",
                "",
            ]
    return "\n".join(lines)


if __name__ == "__main__":
    if len(sys.argv) != 4:
        print(__doc__, file=sys.stderr)
        sys.exit(2)
    print(report(sys.argv[1], sys.argv[2], json.loads(Path(sys.argv[3]).read_text())))
