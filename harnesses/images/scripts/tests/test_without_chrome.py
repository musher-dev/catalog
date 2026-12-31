"""What `without_chrome.py` leaves alone, what it refuses, and that its check can see."""

from __future__ import annotations

import gzip
import io
import json
import sys
import tarfile
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import without_chrome as wc

CHROME = b"\x7fELF" + b"x" * 9000 + b"Google Chrome for Testing"
HOME = "opt/hermes/tools/chromium-1254"


def layer(*entries: tuple[str, bytes | None, dict]) -> bytes:
    """An uncompressed layer; an entry without content is what its fields say, or a directory."""
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode="w", format=tarfile.PAX_FORMAT) as archive:
        for name, data, fields in entries:
            entry = tarfile.TarInfo(name)
            entry.type = tarfile.REGTYPE if data is not None else tarfile.DIRTYPE
            entry.size = len(data or b"")
            for field, value in fields.items():
                setattr(entry, field, value)
            archive.addfile(entry, io.BytesIO(data or b""))
    return out.getvalue()


KEPT = (
    ("opt/hermes/tools/", None, {"mode": 0o755}),
    (
        "opt/hermes/tools/uv",
        b"u" * 700,
        {"mode": 0o4711, "uid": 7, "mtime": 1.5, "pax_headers": {"SCHILY.xattr.user.a": "b"}},
    ),
    ("opt/hermes/tools/uvx", None, {"type": tarfile.LNKTYPE, "linkname": "opt/hermes/tools/uv"}),
    ("opt/hermes/tools/" + "long" * 50, b"", {}),
    ("usr/local/bin/uv", None, {"type": tarfile.SYMTYPE, "linkname": "/opt/hermes/tools/uv"}),
)
BROWSER = (
    (f"{HOME}/", None, {}),
    (f"{HOME}/chrome-linux64/chrome", CHROME, {"mode": 0o755, "pax_headers": {"comment": "c"}}),
)


def stripped(data: bytes) -> tuple[bytes, list[dict]]:
    out = io.BytesIO()
    removed = wc.without_browser(io.BytesIO(data), out)
    return out.getvalue(), removed


def test_the_rest_of_the_layer_is_the_same_bytes() -> None:
    left, removed = stripped(layer(*KEPT[:2], *BROWSER, *KEPT[2:]))
    without = layer(*KEPT)
    assert left.rstrip(b"\0") == without.rstrip(b"\0")
    assert [entry["path"] for entry in removed] == [HOME, f"{HOME}/chrome-linux64/chrome"]


def test_a_hard_link_into_the_browser_is_refused() -> None:
    link = {"type": tarfile.LNKTYPE, "linkname": f"{HOME}/chrome-linux64/chrome"}
    with pytest.raises(wc.ChromeError, match="hard link"):
        stripped(layer(*BROWSER, ("usr/bin/chrome", None, link)))


def test_a_layer_without_the_browser_loses_nothing() -> None:
    data = layer(*KEPT)
    left, removed = stripped(data)
    assert removed == [] and left.rstrip(b"\0") == data.rstrip(b"\0")


@pytest.mark.parametrize(
    ("name", "data"),
    [
        (f"{HOME}/anything", b"x"),
        ("srv/WidevineCdm/manifest.json", b"{}"),
        ("usr/lib/x/libwidevinecdm.so", b""),
        ("srv/renamed", CHROME),
        ("srv/other-version", b"\x7fELF" + b"y" * wc.CHUNK + b"\0libwidevinecdm.so\0"),
        (
            "srv/licence",
            b"distribute the Software\nwithout a separate license agreement with Google.",
        ),
        ("srv/same-bytes", b"p" * 5000),
    ],
)
def test_the_check_finds_the_browser_under_any_name(tmp_path: Path, name: str, data: bytes) -> None:
    blob = tmp_path / "layer"
    blob.write_bytes(gzip.compress(layer(*KEPT, (name, data, {}))))
    known = [{"path": "x", "size": 5000, "sha256": wc.hashed(io.BytesIO(b"p" * 5000))}]
    assert len(wc.check_layers([blob], known)) == 1


def test_the_check_passes_source_code_that_names_chrome(tmp_path: Path) -> None:
    blob = tmp_path / "layer"
    blob.write_bytes(gzip.compress(layer(*KEPT, ("a.py", b'"Google Chrome for Testing"', {}))))
    known = [{"path": "x", "size": 5000, "sha256": "0" * 64}]
    assert wc.check_layers([blob], known) == []
    with pytest.raises(wc.ChromeError, match="prove nothing"):
        wc.check_layers([blob], [])


class Registry:
    """A registry with one image of two layers."""

    def __init__(self, second: bytes) -> None:
        self.blobs: dict[str, bytes] = {}
        self.plain = [layer(("etc/hosts", b"h", {})), second]
        layers = [self.add(gzip.compress(data)) for data in self.plain]
        self.settings = {"Env": ["A=b"], "Volumes": {"/opt/data": {}}}
        config = {
            "config": self.settings,
            "rootfs": {"diff_ids": [wc.hashed(io.BytesIO(d)) for d in self.plain]},
        }
        manifest = {"config": self.add(json.dumps(config).encode()), "layers": layers}
        entry = self.add(json.dumps(manifest).encode()) | {"platform": {"architecture": "amd64"}}
        self.index = self.add(json.dumps({"manifests": [entry]}).encode())["digest"]

    def add(self, data: bytes) -> dict:
        digest = f"sha256:{wc.hashed(io.BytesIO(data))}"
        self.blobs[digest] = data
        return {"digest": digest, "size": len(data)}

    def download(self, _: str, digest: str, target: Path) -> None:
        target.write_bytes(self.blobs[digest])


def test_strip_changes_one_layer_and_keeps_every_setting(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    hub = Registry(layer(*KEPT, *BROWSER))
    monkeypatch.setattr(wc, "DockerHub", lambda _: hub)
    out = tmp_path / "hermes"
    digest = wc.strip(f"docker.io/a/b:v1@{hub.index}", "amd64", out)
    blobs = out / "blobs/sha256"
    manifest = json.loads((blobs / digest[7:]).read_text())
    config = json.loads((blobs / manifest["config"]["digest"][7:]).read_text())
    assert manifest["layers"][0]["digest"] in hub.blobs
    assert manifest["layers"][1]["digest"] not in hub.blobs
    assert config["config"] == hub.settings
    plain = gzip.decompress((blobs / manifest["layers"][1]["digest"][7:]).read_bytes())
    assert config["rootfs"]["diff_ids"][1] == f"sha256:{wc.hashed(io.BytesIO(plain))}"
    assert wc.check(str(out), json.loads((out / "removed.json").read_text()), tmp_path) == 2


def test_an_upstream_without_the_browser_stops_the_build(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    hub = Registry(layer(*KEPT))
    monkeypatch.setattr(wc, "DockerHub", lambda _: hub)
    with pytest.raises(wc.ChromeError, match="upstream changed"):
        wc.strip(f"docker.io/a/b:v1@{hub.index}", "amd64", tmp_path / "hermes")
