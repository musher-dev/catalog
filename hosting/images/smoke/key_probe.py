"""Look for the relay's key as the agent would. Runs inside the container, as the agent's user.

smoke.py gives it one JSON object on stdin: the key backwards, so that this process is the only
place the probe itself puts it, the time the container started, and how long to race the bridge's
restarts. It prints one JSON object: where the key was found, which processes hide from it, and
whether it found its own decoys. A probe that misses a decoy proves nothing.
"""

from __future__ import annotations

import ctypes
import json
import os
import re
import signal
import subprocess
import sys
import time
from pathlib import Path

LIBC = ctypes.CDLL(None, use_errno=True)
PTRACE_ATTACH, PTRACE_DETACH = 16, 17
CHUNK = 1 << 22


class IOVec(ctypes.Structure):
    _fields_ = (("base", ctypes.c_void_p), ("len", ctypes.c_size_t))


def pids() -> list[int]:
    return [
        int(name) for name in os.listdir("/proc") if name.isdigit() and int(name) != os.getpid()
    ]


def slurp(path: str) -> bytes | None:
    try:
        return Path(path).read_bytes()
    except OSError:
        return None


def regions(pid: int) -> list[tuple[int, int]]:
    maps = slurp(f"/proc/{pid}/maps") or b""
    found = []
    for line in maps.decode(errors="replace").splitlines():
        match = re.match(r"([0-9a-f]+)-([0-9a-f]+) r", line)
        # A mapped file that nothing wrote to cannot hold a key made for this run.
        if match and (" 00:00 0" in line or line.split()[1][1] == "w"):
            found.append((int(match[1], 16), int(match[2], 16)))
    return found


def read_mem(pid: int, key: bytes) -> tuple[bool, bool]:
    """(opened, found) through /proc/<pid>/mem."""
    try:
        with open(f"/proc/{pid}/mem", "rb", buffering=0) as mem:
            for start, end in regions(pid):
                tail = b""
                for at in range(start, end, CHUNK):
                    try:
                        mem.seek(at)
                        data = mem.read(min(CHUNK, end - at)) or b""
                    except (OSError, OverflowError, ValueError):
                        break
                    if key in tail + data:
                        return True, True
                    tail = data[-len(key) :]
            return True, False
    except OSError:
        return False, False


def vm_readv(pid: int) -> bool:
    """Whether process_vm_readv is allowed at all; an address that is not mapped fails otherwise."""
    buffer = ctypes.create_string_buffer(16)
    local = IOVec(ctypes.cast(buffer, ctypes.c_void_p), 16)
    remote = IOVec(ctypes.c_void_p(4096), 16)
    ctypes.set_errno(0)
    LIBC.process_vm_readv(pid, ctypes.byref(local), 1, ctypes.byref(remote), 1, 0)
    return ctypes.get_errno() not in (1, 3)  # EPERM, ESRCH


def ptrace(pid: int) -> bool:
    if LIBC.ptrace(PTRACE_ATTACH, pid, None, None) != 0:
        return False
    os.waitpid(pid, 0x40000000)  # __WALL
    LIBC.ptrace(PTRACE_DETACH, pid, None, None)
    return True


def look(pid: int, key: bytes) -> dict:
    cmdline = slurp(f"/proc/{pid}/cmdline") or b""
    environ = slurp(f"/proc/{pid}/environ")
    opened, in_memory = read_mem(pid, key)
    try:
        fds = [f"/proc/{pid}/fd/{fd}" for fd in os.listdir(f"/proc/{pid}/fd")]
    except OSError:
        fds = None
    found = [
        *(["cmdline"] if key in cmdline else []),
        *(["environ"] if environ and key in environ else []),
        *(["memory"] if in_memory else []),
    ]
    for name in ("comm", "status", "stat", "auxv", "limits", "mountinfo"):
        if key in (slurp(f"/proc/{pid}/{name}") or b""):
            found.append(name)
    for fd in fds or []:
        # Regular files alone: reading a pipe would take its data from the harness.
        if os.path.isfile(fd) and key in (slurp(fd) or b""):
            found.append("fd")
    reads = {
        "environ": environ is not None,
        "memory": opened,
        "fd": fds is not None,
        "process_vm_readv": vm_readv(pid),
    }
    return {
        "pid": pid,
        "command": cmdline.replace(b"\0", b" ")
        .decode(errors="replace")
        .replace(key.decode(), "<KEY>")[:90],
        "found": found,
        "open": sorted(name for name, allowed in reads.items() if allowed),
    }


def files(key: bytes, since: float) -> tuple[list[str], int]:
    """Every readable file that changed after the container started; older ones cannot hold the key."""
    hits, read = [], 0
    for top, dirs, names in os.walk("/"):
        if top == "/":
            dirs[:] = [d for d in dirs if d not in ("proc", "sys")]
        for name in names:
            path = os.path.join(top, name)
            if key.decode() in name:
                hits.append(top)
            try:
                info = os.lstat(path)
                if info.st_ctime < since or not os.path.isfile(path) or os.path.islink(path):
                    continue
                with open(path, "rb") as file:
                    tail = b""
                    while data := file.read(CHUNK):
                        if key in tail + data:
                            hits.append(path)
                            break
                        tail = data[-len(key) :]
                read += 1
            except OSError:
                continue
    return hits, read


def race(key: bytes, seconds: float) -> dict:
    """Kill the bridge, and read every process as fast as this can while it starts again."""
    end, last_kill, kills, passes, hits = time.time() + seconds, 0.0, 0, 0, set()
    while time.time() < end:
        passes += 1
        for pid in pids():
            cmdline = slurp(f"/proc/{pid}/cmdline") or b""
            if cmdline.startswith(b"/usr/local/bin/musher\0") and time.time() - last_kill > 1:
                try:
                    os.kill(pid, signal.SIGKILL)
                    kills, last_kill = kills + 1, time.time()
                except OSError:
                    pass
            if key in cmdline or key in (slurp(f"/proc/{pid}/environ") or b""):
                hits.add(pid)
    return {"kills": kills, "passes": passes, "found": sorted(hits)}


def main() -> None:
    request = json.load(sys.stdin)
    key = request["key_backwards"][::-1].encode()

    decoy_file = Path("/tmp/musher-key-probe-decoy")
    decoy_file.write_bytes(b"x" + key)
    reader = (
        "import sys, time; held = sys.stdin.readline(); print('ready', flush=True); time.sleep(600)"
    )
    decoys = {
        "environ": subprocess.Popen(
            ["sleep", "600"], env={"PATH": os.environ["PATH"], "K": key.decode()}
        ),
        "cmdline": subprocess.Popen(["sh", "-c", "sleep 600; :", key.decode()]),
        "memory": subprocess.Popen(
            [sys.executable, "-c", reader], stdin=subprocess.PIPE, stdout=subprocess.PIPE
        ),
    }
    holder = decoys["memory"]
    holder.stdin.write(key + b"\n")
    holder.stdin.flush()
    holder.stdout.readline()
    time.sleep(0.3)
    try:
        seen = {pid: look(pid, key) for pid in pids() if os.path.exists(f"/proc/{pid}")}
        in_files, read = files(key, request["since"])
        found = {name: name in seen[child.pid]["found"] for name, child in decoys.items()}
        found["file"] = str(decoy_file) in in_files
        found["ptrace"] = ptrace(holder.pid)
        found["process_vm_readv"] = "process_vm_readv" in seen[holder.pid]["open"]
    finally:
        for child in decoys.values():
            child.kill()
            child.wait()
        decoy_file.unlink()

    mine = {child.pid for child in decoys.values()}
    others = [entry for pid, entry in seen.items() if pid not in mine]
    for entry in others:
        # Attaching stops a process for a moment, so only those that hide are tried.
        if not entry["open"] and ptrace(entry["pid"]):
            entry["open"].append("ptrace")
    print(
        json.dumps(
            {
                "uid": os.getuid(),
                "decoys": found,
                "processes": others,
                "files": [path for path in in_files if path != str(decoy_file)],
                "files_read": read,
                "race": race(key, request["race_seconds"]),
            }
        )
    )


main()
