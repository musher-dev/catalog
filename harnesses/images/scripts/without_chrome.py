"""Hermes's upstream image without Google Chrome and Widevine, and the proof that they are gone.

    strip IMAGE ARCH DIR     download the pinned image of one architecture into DIR, an OCI layout,
                             leaving the browser out of the layer that holds it.
                             What it downloads stays in blobs/ beside DIR for the next build
    check DIR|IMAGE REMOVED  fail when a layer of a layout, or of an image in the local Docker store,
                             holds Chrome or Widevine. REMOVED is DIR/removed.json of `strip`

Nobody may pass on Widevine without an agreement with Google, and to delete it in a later layer would
leave it in the upstream's. So `strip` writes that one layer again. It copies the archive's own bytes of
every entry that stays, headers included, so owners, modes, times, links and extended attributes cannot
change. Every other layer and the image's configuration are the upstream's, byte for byte, except for the
one layer's checksum in the configuration.

It refuses an image that it does not understand: no browser where it is expected, or one that the check
still finds elsewhere. Then a person has to look (harnesses/images/README.md, "Hermes without Chrome").
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.parse
import urllib.request
from collections.abc import Iterator
from pathlib import Path
from typing import IO, Any

# Where Hermes's package manager puts its browser: a directory for each Playwright revision.
BROWSER = re.compile(r"opt/hermes/tools/chromium[-_][^/]*(/|$)")

# What must be in no layer, whatever its path: Chrome's and Widevine's own file and directory names.
FORBIDDEN_PATH = re.compile(
    r"(^|/)(libwidevinecdm\.[^/]*|WidevineCdm|google-chrome[^/]*|chrome-linux[^/]*|chrome-headless-shell[^/]*)(/|$)"
    rf"|^{BROWSER.pattern}",
    re.IGNORECASE,
)
# And the texts that only they carry. The open Chromium knows the word Widevine; it has none of these.
FORBIDDEN_TEXT = (b"without a separate license agreement with Google",)
# Source code may name Chrome; a compiled program that does is Chrome.
FORBIDDEN_IN_PROGRAM = (b"Google Chrome for Testing", b"\0libwidevinecdm.so\0")
# ICU's data under the Unicode licence, which every Chromium of about the same age has byte for byte.
NOT_GOOGLES = "icudtl.dat"
CHUNK = 1 << 20

INDEXES = (
    "application/vnd.oci.image.index.v1+json",
    "application/vnd.docker.distribution.manifest.list.v2+json",
)
MANIFESTS = (
    "application/vnd.oci.image.manifest.v1+json",
    "application/vnd.docker.distribution.manifest.v2+json",
)


class ChromeError(Exception):
    """An image that holds what it must not, or that is not built as this expects."""


def hashed(source: IO[bytes]) -> str:
    digest = hashlib.sha256()
    while chunk := source.read(CHUNK):
        digest.update(chunk)
    return digest.hexdigest()


# --- the registry -----------------------------------------------------------------


class DockerHub:
    """Reads a public repository without a login, and trusts nothing whose digest differs."""

    def __init__(self, repository: str) -> None:
        self.base = f"https://registry-1.docker.io/v2/{repository}"
        query = urllib.parse.urlencode(
            {"service": "registry.docker.io", "scope": f"repository:{repository}:pull"}
        )
        self.auth = f"https://auth.docker.io/token?{query}"

    def download(self, what: str, digest: str, target: Path) -> None:
        # A token lasts five minutes, which one large layer can take, so each download asks anew.
        with urllib.request.urlopen(self.auth, timeout=60) as answer:
            token = json.load(answer)["token"]
        headers = {"Authorization": f"Bearer {token}", "Accept": ", ".join(INDEXES + MANIFESTS)}
        request = urllib.request.Request(f"{self.base}/{what}/{digest}", headers=headers)
        seen = hashlib.sha256()
        with urllib.request.urlopen(request, timeout=120) as answer, target.open("wb") as out:
            while chunk := answer.read(CHUNK):
                seen.update(chunk)
                out.write(chunk)
        if f"sha256:{seen.hexdigest()}" != digest:
            raise ChromeError(f"{what}/{digest}: the download is sha256:{seen.hexdigest()}")


def cached(hub: DockerHub, digest: str, cache: Path) -> Path:
    """A layer's file, downloaded once. A copy that is not whole is downloaded again."""
    path = cache / digest.removeprefix("sha256:")
    if path.exists():
        with path.open("rb") as file:
            if hashed(file) == path.name:
                return path
    cache.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(".part")
    hub.download("blobs", digest, part)
    return part.rename(path)


# --- one layer ----------------------------------------------------------------------


def padded(size: int) -> int:
    return -(-size // tarfile.BLOCKSIZE) * tarfile.BLOCKSIZE


def without_browser(plain: IO[bytes], out: IO[bytes]) -> list[dict[str, Any]]:
    """Copy an uncompressed layer without the browser's entries; return those, empty when none."""
    removed: list[dict[str, Any]] = []
    gone: set[str] = set()
    kept_links: list[tuple[str, str]] = []
    position = 0
    with tarfile.open(fileobj=plain, mode="r:") as archive:
        for entry in archive:
            # An entry starts at its own extended header, if it has one. A gap would be bytes that
            # this loop does not see, so there must be none.
            if entry.offset != position:
                raise ChromeError(
                    f"{entry.name}: the archive has {entry.offset - position} bytes that no entry owns"
                )
            has_data = entry.isreg() or entry.type not in tarfile.SUPPORTED_TYPES
            position = entry.offset_data + (padded(entry.size) if has_data else 0)
            name = entry.name.removeprefix("./")
            if BROWSER.match(name):
                gone.add(name)
                data = archive.extractfile(entry) if entry.isreg() else None
                record = {"path": name, "size": entry.size}
                removed.append(record | ({"sha256": hashed(data)} if data else {}))
                continue
            if entry.islnk():
                kept_links.append((name, entry.linkname.removeprefix("./")))
            plain.seek(entry.offset)
            left = position - entry.offset
            while left:
                chunk = plain.read(min(CHUNK, left))
                if not chunk:
                    raise ChromeError(f"{name}: the archive ends early")
                out.write(chunk)
                left -= len(chunk)
            plain.seek(position)
    out.write(bytes(2 * tarfile.BLOCKSIZE))
    for name, target in kept_links:
        if target in gone:
            raise ChromeError(f"{name} is a hard link to {target}, which is part of the browser")
    return removed


class Tee:
    """A file that also hashes and counts what it is given."""

    def __init__(self, out: IO[bytes]) -> None:
        self.out, self.digest, self.size = out, hashlib.sha256(), 0

    def write(self, data: bytes) -> int:
        self.digest.update(data)
        self.size += len(data)
        return self.out.write(data)

    def flush(self) -> None:
        self.out.flush()

    @property
    def name(self) -> str:
        return f"sha256:{self.digest.hexdigest()}"


def strip_layer(blob: Path, blobs: Path) -> tuple[list[dict[str, Any]], str, int, str]:
    """(what was removed, the new blob's digest and size, the new uncompressed digest)."""
    with tempfile.TemporaryFile(dir=blobs) as plain:
        with gzip.open(blob) as packed:
            shutil.copyfileobj(packed, plain, CHUNK)
        plain.seek(0)
        fresh = blobs / "new"
        with fresh.open("wb") as file:
            compressed = Tee(file)
            # No name and no time, so the same upstream gives the same layer.
            with gzip.GzipFile("", "wb", 6, compressed, mtime=0) as packer:  # type: ignore[arg-type]
                contents = Tee(packer)  # type: ignore[arg-type]
                removed = without_browser(plain, contents)  # type: ignore[arg-type]
    if not removed:
        fresh.unlink()
        return [], "", 0, ""
    fresh.rename(blobs / compressed.name.removeprefix("sha256:"))
    return removed, compressed.name, compressed.size, contents.name


# --- strip ----------------------------------------------------------------------------


def names(blob: Path) -> Iterator[str]:
    with tarfile.open(blob, "r|*") as archive:
        for entry in archive:
            yield entry.name.removeprefix("./")


def strip(image: str, arch: str, layout: Path) -> str:
    match = re.fullmatch(r"docker\.io/([^:@]+):[^@]+@(sha256:[0-9a-f]{64})", image)
    if not match:
        raise ChromeError(f"{image} is not docker.io/<repository>:<tag>@sha256:<digest>")
    hub = DockerHub(match[1])
    shutil.rmtree(layout, ignore_errors=True)
    blobs = layout / "blobs/sha256"
    blobs.mkdir(parents=True)

    def read(what: str, digest: str) -> dict[str, Any]:
        path = blobs / digest.removeprefix("sha256:")
        hub.download(what, digest, path)
        value = json.loads(path.read_text())
        path.unlink()
        return value

    index = read("manifests", match[2])
    found = [m for m in index["manifests"] if m.get("platform", {}).get("architecture") == arch]
    if len(found) != 1:
        raise ChromeError(f"{image} has {len(found)} images for {arch}")
    manifest = read("manifests", found[0]["digest"])
    config = read("blobs", manifest["config"]["digest"])
    diff_ids = config["rootfs"]["diff_ids"]
    if len(diff_ids) != len(manifest["layers"]):
        raise ChromeError("the configuration and the manifest name different numbers of layers")

    removed: list[dict[str, Any]] = []
    for number, layer in enumerate(manifest["layers"]):
        blob = blobs / layer["digest"].removeprefix("sha256:")
        if not blob.exists():
            blob.hardlink_to(cached(hub, layer["digest"], layout.parent / "blobs"))
        if not any(BROWSER.match(name) for name in names(blob)):
            continue
        gone, digest, size, diff_id = strip_layer(blob, blobs)
        blob.unlink()
        print(
            f"layer {number + 1} of {len(diff_ids)}: {len(gone)} entries of the browser left out, {layer['size'] - size} bytes less compressed"
        )
        layer["digest"], layer["size"], diff_ids[number] = digest, size, diff_id
        removed += gone
    if not removed:
        raise ChromeError(
            "no browser at /opt/hermes/tools/chromium-*: upstream changed, so look where it went"
        )

    def write(value: dict[str, Any]) -> tuple[str, int]:
        data = json.dumps(value, separators=(",", ":")).encode()
        digest = hashlib.sha256(data).hexdigest()
        (blobs / digest).write_bytes(data)
        return f"sha256:{digest}", len(data)

    manifest["config"]["digest"], manifest["config"]["size"] = write(config)
    digest, size = write(manifest)
    media = manifest.get("mediaType", MANIFESTS[0])
    entry = {"mediaType": media, "digest": digest, "size": size, "platform": found[0]["platform"]}
    (layout / "index.json").write_text(json.dumps({"schemaVersion": 2, "manifests": [entry]}))
    (layout / "oci-layout").write_text('{"imageLayoutVersion":"1.0.0"}')
    (layout / "removed.json").write_text(json.dumps(removed, indent=1))
    return digest


# --- check ----------------------------------------------------------------------------


def layer_paths(root: Path) -> list[Path]:
    """The layers of a layout, or of an unpacked `docker save`."""
    if (root / "manifest.json").exists():
        (saved,) = json.loads((root / "manifest.json").read_text())
        return [root / layer for layer in saved["Layers"]]
    index = json.loads((root / "index.json").read_text())
    (entry,) = index["manifests"]
    manifest = json.loads((root / "blobs" / entry["digest"].replace(":", "/")).read_text())
    return [root / "blobs" / layer["digest"].replace(":", "/") for layer in manifest["layers"]]


def suspicious(data: IO[bytes], known: set[str]) -> str:
    """Why these bytes are Chrome's or Widevine's, or nothing."""
    digest, tail, why = hashlib.sha256(), b"", ""
    texts = FORBIDDEN_TEXT
    overlap = max(map(len, FORBIDDEN_TEXT + FORBIDDEN_IN_PROGRAM))
    while chunk := data.read(CHUNK):
        if not tail and chunk.startswith(b"\x7fELF"):
            texts += FORBIDDEN_IN_PROGRAM
        digest.update(chunk)
        window = tail + chunk
        why = why or next((f"holds {t!r}" for t in texts if t in window), "")
        tail = window[-overlap:]
    return "is a file of the browser that was left out" if digest.hexdigest() in known else why


def check_layers(layers: list[Path], removed: list[dict[str, Any]]) -> list[str]:
    # Small files repeat elsewhere without being Google's: an empty marker, a word list.
    known = {
        entry["sha256"]
        for entry in removed
        if entry["size"] >= 4096 and "sha256" in entry and Path(entry["path"]).name != NOT_GOOGLES
    }
    if not known:
        raise ChromeError("the list of removed files is empty, so the check would prove nothing")
    problems = []
    for number, layer in enumerate(layers, start=1):
        with tarfile.open(layer, "r|*") as archive:
            for entry in archive:
                name = entry.name.removeprefix("./")
                if FORBIDDEN_PATH.search(name):
                    problems.append(f"layer {number}: {name}")
                elif entry.isreg() and (why := suspicious(archive.extractfile(entry), known)):  # type: ignore[arg-type]
                    problems.append(f"layer {number}: {name} {why}")
    return problems


def check(target: str, removed: list[dict[str, Any]], work: Path) -> int:
    """The number of layers looked at; raises when one of them holds the browser."""
    if Path(target).is_dir():
        layers = layer_paths(Path(target))
        problems = check_layers(layers, removed)
    else:
        with tempfile.TemporaryDirectory(dir=work, prefix="saved-") as saved:
            with (
                subprocess.Popen(["docker", "save", target], stdout=subprocess.PIPE) as docker,
                tarfile.open(fileobj=docker.stdout, mode="r|") as archive,
            ):
                archive.extractall(saved, filter="data")
            if docker.returncode:
                raise ChromeError(f"docker save {target} failed")
            layers = layer_paths(Path(saved))
            problems = check_layers(layers, removed)
    if problems:
        raise ChromeError("Chrome or Widevine is in the image:\n  " + "\n  ".join(problems[:20]))
    return len(layers)


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    commands = parser.add_subparsers(dest="command", required=True)
    stripper = commands.add_parser("strip")
    stripper.add_argument("image")
    stripper.add_argument("arch", choices=("amd64", "arm64"))
    stripper.add_argument("layout", type=Path)
    checker = commands.add_parser("check")
    checker.add_argument("target")
    checker.add_argument("removed", type=Path)
    args = parser.parse_args()
    try:
        if args.command == "strip":
            print(strip(args.image, args.arch, args.layout))
        else:
            removed = json.loads(args.removed.read_text())
            count = check(args.target, removed, args.removed.parent)
            print(f"no Chrome and no Widevine in the {count} layers of {args.target}")
    except (ChromeError, OSError, tarfile.TarError) as error:
        print(f"without_chrome: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
