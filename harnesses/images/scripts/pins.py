"""The agent images' pins (harnesses/images/versions.env): their tags, their moves, and what falls behind.

    tag HARNESS          print the image and the tag that the pins give it
    check --base REF     fail when a change to what an image holds keeps its published tag
    move                 move both upstream images, the musher CLI and Hermes's Chromium to their newest releases,
                         count the revisions, and refresh the licence files that follow a version
    behind               report the pins that a newer release exists for

`move` takes a stable release alone and never goes back: upstream publishes canaries, betas and
maintenance releases of older lines beside it. A pin whose source cannot be read stays where it is
and warns, so one registry's outage does not hold back the other pins; `behind`,
which the weekly report runs, shows a pin that stays too long.
"""

from __future__ import annotations

import argparse
import json
import lzma
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
PINS = "harnesses/images/versions.env"
REGISTRY = "ghcr.io/musher-dev"
CLI = "musher-dev/musher-cli"
ARCHES = ("amd64", "arm64")

Version = tuple[int, int, int]


class PinError(Exception):
    """A pin that cannot be read, or a release that is not what it should be."""


@dataclass(frozen=True)
class Harness:
    name: str
    repository: str  # on GitHub: its releases say which version is stable
    release: re.Pattern[str]  # a stable release's tag
    image_tag: str  # the image's tag for a version
    stay_in_major: bool

    @property
    def image(self) -> str:
        return f"{REGISTRY}/musher-agent-{self.name}"

    def key(self, what: str) -> str:
        return f"{self.name.upper()}_{what}"


HARNESSES = {
    harness.name: harness
    for harness in (
        # A new major waits for a person: the template's command may not fit it.
        # Hermes numbered its releases by date before 1.0 (v2026.9.24).
        Harness(
            "hermes",
            "NousResearch/hermes-agent",
            re.compile(r"^v(\d{1,3})\.(\d+)\.(\d+)$"),
            "v{}",
            stay_in_major=True,
        ),
        # Versions are dates, so a new year is no major.
        Harness(
            "openclaw",
            "openclaw/openclaw",
            re.compile(r"^v(20\d\d)\.(\d+)\.(\d+)$"),
            "{}",
            stay_in_major=False,
        ),
    )
}


# --- the file -------------------------------------------------------------------


def parse(text: str) -> dict[str, str]:
    lines = (line.strip() for line in text.splitlines())
    return dict(line.split("=", 1) for line in lines if line and not line.startswith("#"))


def replace(text: str, values: dict[str, str]) -> str:
    """Set each KEY=value line and leave every other byte alone."""
    for key, value in values.items():
        text, count = re.subn(rf"(?m)^{key}=.*$", lambda _, k=key, v=value: f"{k}={v}", text)
        if count != 1:
            raise PinError(f"{PINS} has {count} lines for {key}")
    return text


def split(image: str) -> tuple[str, str, str]:
    """(repository, tag, digest) of `repository:tag@sha256:...`."""
    match = re.fullmatch(r"([^@]+):([^:@/]+)@(sha256:[0-9a-f]{64})", image)
    if not match:
        raise PinError(f"{image!r} is not repository:tag@sha256:<digest>")
    return match[1], match[2], match[3]


def tag(pins: dict[str, str], harness: Harness) -> str:
    """`<upstream tag>-musher.<revision>`: platform-api shows the tag as the harness's version."""
    _, upstream, _ = split(pins[harness.key("IMAGE")])
    return f"{upstream}-musher.{pins[harness.key('REVISION')]}"


# --- what an image holds ----------------------------------------------------------


def git(*args: str) -> str:
    done = subprocess.run(["git", "-C", str(ROOT), *args], capture_output=True, text=True)
    if done.returncode:
        raise PinError(f"git {args[0]}: {done.stderr.strip()}")
    return done.stdout


def unbumped(base: str) -> list[str]:
    """The images whose content differs from `base`'s while their tag does not."""
    try:
        before = parse(git("show", f"{base}:{PINS}"))
    except PinError:
        return []  # the first change that has agent images
    now = parse((ROOT / PINS).read_text())
    problems = []
    for harness in HARNESSES.values():
        if tag(before, harness) != tag(now, harness):
            continue
        inputs = [
            "harnesses/images/docker/Dockerfile",
            "harnesses/images/launcher",
            f"harnesses/images/licenses/{harness.name}",
        ]
        changed = git("diff", "--name-only", base, "--", *inputs).split()
        keys = [harness.key("IMAGE"), *(key for key in now if key.startswith("MUSHER_CLI_"))]
        if harness.name == "hermes":
            inputs += [
                "harnesses/images/docker/install-chromium.sh",
                "harnesses/images/scripts/without_chrome.py",
            ]
            keys += ["HERMES_CHROMIUM_VERSION", "DEBIAN_SNAPSHOT"]
        changed += [f"{PINS} ({key})" for key in keys if before.get(key) != now[key]]
        if changed:
            problems.append(
                f"{harness.name}: {', '.join(changed)} changed, and its tag is still "
                f"{tag(now, harness)}. Raise {harness.key('REVISION')} in {PINS}."
            )
    return problems


# --- the sources ----------------------------------------------------------------


def gh_api(path: str, raw: bool = False) -> str:
    accept = ["-H", "Accept: application/vnd.github.raw"] if raw else []
    done = subprocess.run(["gh", "api", *accept, path], capture_output=True, text=True)
    if done.returncode:
        raise PinError(f"gh api {path}: {done.stderr.strip()[:300]}")
    return done.stdout


def text(version: Version) -> str:
    return ".".join(str(part) for part in version)


def releases(repository: str, pattern: re.Pattern[str]) -> list[Version]:
    listing = json.loads(gh_api(f"repos/{repository}/releases?per_page=100"))
    found = [
        tuple(int(part) for part in match.groups())
        for release in listing
        if not release["draft"] and not release["prerelease"]
        if (match := pattern.match(release["tag_name"]))
    ]
    if not found:
        raise PinError(f"{repository}: no stable release among its newest 100")
    return found  # type: ignore[return-value]


def newest(versions: list[Version], pinned: Version, stay_in_major: bool) -> Version:
    return max([pinned, *(v for v in versions if not stay_in_major or v[0] == pinned[0])])


def fetch(url: str, headers: dict[str, str], method: str = "GET") -> tuple[bytes, dict[str, str]]:
    request = urllib.request.Request(url, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=60) as answer:
            return answer.read(), {name.lower(): value for name, value in answer.headers.items()}
    except (urllib.error.URLError, TimeoutError) as error:
        raise PinError(f"{method} {url}: {error}") from error


def digest(repository: str, image_tag: str) -> str:
    """The digest of a public image's index, asked of its registry without a login."""
    host, path = repository.split("/", 1)
    api, auth, service = {
        "docker.io": ("registry-1.docker.io", "auth.docker.io", "registry.docker.io"),
        "ghcr.io": ("ghcr.io", "ghcr.io", "ghcr.io"),
    }[host]
    query = urllib.parse.urlencode({"service": service, "scope": f"repository:{path}:pull"})
    token = json.loads(fetch(f"https://{auth}/token?{query}", {})[0])["token"]
    accept = "application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json"
    _, headers = fetch(
        f"https://{api}/v2/{path}/manifests/{image_tag}",
        {"Authorization": f"Bearer {token}", "Accept": accept},
        "HEAD",
    )
    if "index" not in headers.get("content-type", "") and "list" not in headers.get(
        "content-type", ""
    ):
        raise PinError(f"{repository}:{image_tag} is not an image index")
    return headers["docker-content-digest"]


# --- the licence files that follow a version ----------------------------------------


def ffmpeg_source(version: str) -> str:
    """Where the source of the ffmpeg in Hermes's image is, from Hermes's own lock file."""
    lock = json.loads(
        gh_api(f"repos/NousResearch/hermes-agent/contents/pm/lock.json?ref=v{version}", True)
    )
    entry = _find(lock, "ffmpeg")
    urls = {arch: entry["artifacts"][f"linux-{arch}"] for arch in ("x64", "arm64")}
    match = re.fullmatch(
        r"https://github\.com/BtbN/FFmpeg-Builds/releases/download/(autobuild-[0-9-]+)/"
        r"ffmpeg-(n[0-9.]+(?:-\d+-g([0-9a-f]+))?)-linux64-gpl-[0-9.]+\.tar\.xz",
        urls["x64"]["url"],
    )
    if not match:
        raise PinError("Hermes takes its ffmpeg from somewhere new: write its source by hand")
    build, name, short = match.groups()
    ref = short or name
    source = json.loads(gh_api(f"repos/FFmpeg/FFmpeg/commits/{ref}"))["sha"]
    scripts = json.loads(gh_api(f"repos/BtbN/FFmpeg-Builds/commits/{build}"))["sha"]
    return f"""# The source of the ffmpeg in this image

<!-- Written by `task images:pins:move` from the lock file of Hermes Agent v{version}. -->

The image holds the ffmpeg build below, as Nous Research's image does. It is a GPL build (it has x264,
x265 and others) and is under the GNU General Public License, version 3 or later. The licence's text is
beside the program, in `/opt/hermes/tools/ffmpeg-{entry["version"]}-linux-*/LICENSE.txt`. Musher did not
change it.

| What | Where |
| --- | --- |
| Build | `{name}` |
| Binary, amd64 | <{urls["x64"]["url"]}> |
| Its sha256 | `{urls["x64"]["sha256"]}` |
| Binary, arm64 | <{urls["arm64"]["url"]}> |
| Its sha256 | `{urls["arm64"]["sha256"]}` |
| ffmpeg's source | <https://github.com/FFmpeg/FFmpeg/tree/{source}> |
| Build scripts | <https://github.com/BtbN/FFmpeg-Builds/tree/{scripts}> |

The build scripts name the source, at one revision, of every library that is built in (`scripts.d/`), and
hold the patches and the options of the build.
"""


def _find(node: object, name: str) -> dict:
    if isinstance(node, dict):
        if isinstance(node.get(name), dict) and "artifacts" in node[name]:
            return node[name]
        for value in node.values():
            if found := _find(value, name):
                return found
    return {}


def licence_files(harness: Harness, version: str) -> dict[str, str]:
    base = f"harnesses/images/licenses/{harness.name}"
    if harness.name == "hermes":
        return {f"{base}/FFMPEG-SOURCE.md": ffmpeg_source(version)}
    # OpenClaw's image has neither file.
    return {
        f"{base}/{name}": gh_api(f"repos/{harness.repository}/contents/{name}?ref=v{version}", True)
        for name in ("LICENSE", "THIRD_PARTY_NOTICES.md")
    }


# --- move -----------------------------------------------------------------------


def moved_cli(pins: dict[str, str]) -> dict[str, str]:
    pinned = tuple(int(part) for part in pins["MUSHER_CLI_VERSION"].split("."))
    target = newest(releases(CLI, re.compile(r"^v(\d+)\.(\d+)\.(\d+)$")), pinned, True)  # type: ignore[arg-type]
    if target == pinned:
        return {}
    version = text(target)
    sums, _ = fetch(f"https://github.com/{CLI}/releases/download/v{version}/checksums.txt", {})
    listed = {name: sha for sha, name in (line.split() for line in sums.decode().splitlines())}
    values = {"MUSHER_CLI_VERSION": version}
    for arch in ARCHES:
        name = f"musher_{version}_linux_{arch}_slim.tar.gz"
        if not re.fullmatch(r"[0-9a-f]{64}", listed.get(name, "")):
            raise PinError(f"{CLI} v{version}: checksums.txt has no {name}")
        values[f"MUSHER_CLI_SLIM_{arch.upper()}_SHA256"] = listed[name]
    return values


def debian_chromium(snapshot: str, arch: str) -> str:
    """The version of Chromium in trixie's security archive, as it was at `snapshot`."""
    url = (
        f"https://snapshot.debian.org/archive/debian-security/{snapshot}"
        f"/dists/trixie-security/main/binary-{arch}/Packages.xz"
    )
    listing = lzma.decompress(fetch(url, {})[0]).decode()
    found = re.search(r"(?m)^Package: chromium\n(?:.+\n)*?Version: (\S+)$", listing)
    if not found:
        raise PinError(f"{url} has no chromium")
    return found[1]


def moved_chromium(pins: dict[str, str]) -> dict[str, str]:
    """Follow Debian's Chromium, whose updates are security fixes. The snapshot moves with it alone,
    or every day would make a new image."""
    now = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    versions = {debian_chromium(now, arch) for arch in ARCHES}
    if len(versions) > 1:
        raise PinError(f"Debian has not built it for every architecture yet: {sorted(versions)}")
    version = versions.pop()
    if version == pins["HERMES_CHROMIUM_VERSION"]:
        return {}
    return {"HERMES_CHROMIUM_VERSION": version, "DEBIAN_SNAPSHOT": now}


def moved_harness(pins: dict[str, str], harness: Harness) -> tuple[dict[str, str], dict[str, str]]:
    """(the pins to set, the licence files to write); both empty when nothing moved."""
    repository, pinned_tag, pinned_digest = split(pins[harness.key("IMAGE")])
    pinned = tuple(int(part) for part in pinned_tag.removeprefix("v").split("."))
    found = releases(harness.repository, harness.release)
    target = newest(found, pinned, harness.stay_in_major)  # type: ignore[arg-type]
    if harness.stay_in_major and max(found) > target:
        warn(f"{harness.name}: {text(max(found))} is a new major, which a person has to take")
    version = text(target)
    target_tag = harness.image_tag.format(version)
    now = digest(repository, target_tag)
    # The same tag can come back with a new digest: upstream rebuilt it.
    if (target_tag, now) == (pinned_tag, pinned_digest):
        return {}, {}
    values = {harness.key("IMAGE"): f"{repository}:{target_tag}@{now}"}
    return values, licence_files(harness, version)


def warn(message: str) -> None:
    print(f"::warning title=Agent image pins::{message}")


def move(root: Path) -> None:
    path = root / PINS
    before = path.read_text()
    pins = parse(before)
    values: dict[str, str] = {}
    files: dict[str, str] = {}

    def attempt(name: str, step: Callable[[], None]) -> None:
        try:
            step()
        except (PinError, KeyError, ValueError) as error:
            warn(f"{name} stays where it is: {error}")

    attempt("the musher CLI", lambda: values.update(moved_cli(pins)))
    cli_moved = bool(values)
    attempt("Hermes's Chromium", lambda: values.update(moved_chromium(pins)))

    def one(harness: Harness) -> None:
        new, licences = moved_harness(pins, harness)
        values.update(new)
        files.update(licences)

    for harness in HARNESSES.values():
        attempt(harness.name, lambda harness=harness: one(harness))
        image = values.get(harness.key("IMAGE"), pins[harness.key("IMAGE")])
        if split(image)[1] != split(pins[harness.key("IMAGE")])[1]:
            values[harness.key("REVISION")] = "1"
        elif (
            harness.key("IMAGE") in values
            or cli_moved
            or (harness.name == "hermes" and "HERMES_CHROMIUM_VERSION" in values)
        ):
            values[harness.key("REVISION")] = str(int(pins[harness.key("REVISION")]) + 1)

    path.write_text(replace(before, values))
    for name, content in files.items():
        (root / name).write_text(content)
    for key, value in values.items():
        print(f"{key}: {pins[key]} -> {value}")
    if not values:
        print("The agent images' pins are current.")


def behind(root: Path) -> list[str]:
    pins = parse((root / PINS).read_text())
    lines = []
    for harness in HARNESSES.values():
        pinned = split(pins[harness.key("IMAGE")])[1]
        latest = max(releases(harness.repository, harness.release))
        if harness.image_tag.format(text(latest)) != pinned:
            lines.append(f"{harness.name}: {pinned} is pinned, {text(latest)} is released")
    latest_cli = text(max(releases(CLI, re.compile(r"^v(\d+)\.(\d+)\.(\d+)$"))))
    if latest_cli != pins["MUSHER_CLI_VERSION"]:
        lines.append(
            f"musher CLI: {pins['MUSHER_CLI_VERSION']} is pinned, {latest_cli} is released"
        )
    return lines


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("tag").add_argument("harness", choices=sorted(HARNESSES))
    commands.add_parser("check").add_argument("--base", required=True)
    commands.add_parser("move")
    commands.add_parser("behind")
    args = parser.parse_args()
    try:
        if args.command == "tag":
            harness = HARNESSES[args.harness]
            print(f"{harness.image}:{tag(parse((ROOT / PINS).read_text()), harness)}")
        elif args.command == "check":
            problems = unbumped(args.base)
            for problem in problems:
                print(f"::error title=A new image needs a new tag::{problem}")
            return 1 if problems else 0
        elif args.command == "move":
            move(ROOT)
        else:
            for line in behind(ROOT):
                print(f"- {line}")
    except PinError as error:
        print(f"pins: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
