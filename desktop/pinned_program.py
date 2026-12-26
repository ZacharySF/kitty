"""Stage one program from its pinned release: what fetch_herdr.py and fetch_typst.py share."""
from __future__ import annotations

import argparse
import hashlib
import os
import subprocess
import tempfile
import urllib.request
from collections.abc import Callable
from pathlib import Path


def download(url: str) -> bytes:
    with urllib.request.urlopen(url, timeout=120) as response:
        return response.read()


def matches(target: Path, digest: str) -> bool:
    """Whether `target` is already the pinned program."""
    return target.is_file() and hashlib.sha256(target.read_bytes()).hexdigest() == digest


def verify(name: str, data: bytes, digest: str) -> bytes:
    if hashlib.sha256(data).hexdigest() != digest:
        raise SystemExit(f"{name} does not match its pinned SHA-256; refusing to pack it")
    return data


def stage(data: bytes, target: Path) -> Path:
    """Write the verified program to `target`, executable, in one step."""
    target.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temporary = tempfile.mkstemp(prefix=f".{target.name}.", dir=target.parent)
    try:
        with os.fdopen(descriptor, "wb") as handle:
            handle.write(data)
        os.chmod(temporary, 0o755)
        os.replace(temporary, target)
    except BaseException:
        Path(temporary).unlink(missing_ok=True)
        raise
    return target


def run(description: str, name: str, install: Callable[[str, Path, Callable[[str], bytes]], Path]) -> None:
    """The command line: stage this machine's `name` in desktop/.build/<name>/."""
    parser = argparse.ArgumentParser(description=description, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--from", dest="source", type=Path, help="Verify and stage this downloaded release asset")
    args = parser.parse_args()
    host = subprocess.check_output(["rustc", "-vV"], text=True)
    triple = next(line.removeprefix("host: ") for line in host.splitlines() if line.startswith("host: "))
    fetch = (lambda _url: args.source.read_bytes()) if args.source else download
    print(f"Staged pinned {name}: {install(triple, Path(__file__).resolve().parent / '.build' / name, fetch)}")
