#!/usr/bin/env python3
"""Edit your resumes in the browser with the reviewer's score beside them. Everything stays on this computer.

    python3 packages/resume-editor/edit.py             your resumes, in ~/Documents/Resumes
    python3 packages/resume-editor/edit.py <folder>    the ones in another folder
    python3 packages/resume-editor/edit.py --sample    an invented person's, to look around

The first start fetches what it needs into this folder: the packages in requirements.txt, and Typst, which draws the pages.
Each file is checked against the checksum written here before it is used.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import io
import os
import platform
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
import venv
from pathlib import Path

HERE = Path(__file__).resolve().parent
NEEDS = ("pymupdf", "yaml", "ruamel.yaml", "spellchecker")
TYPST = "0.15.1"
#: This computer -> the release's file for it, and the SHA-256 GitHub publishes for that file.
ASSETS: dict[tuple[str, str], tuple[str, str]] = {
    ("Linux", "x86_64"): ("typst-x86_64-unknown-linux-musl.tar.xz", "a6d077d0a95eed5a2eba715b2dae06be954f624ccbf85758a03f389ded33118c"),
    ("Linux", "aarch64"): ("typst-aarch64-unknown-linux-musl.tar.xz", "5aa8d74a3d906e60ea12a66ac2f37f8eef1b14cbad7182a745e393a10c23dcee"),
    ("Darwin", "arm64"): ("typst-aarch64-apple-darwin.tar.xz", "48f62ed034aa3a7978309579ac6ca00045e2ef0da73114e8af27cfd8e74dc05a"),
    ("Darwin", "x86_64"): ("typst-x86_64-apple-darwin.tar.xz", "7f9fdd9584866245de9a79e0add8f9236fae6f40a8a45e2c4771ccc14db4e0fa"),
}


def packages() -> None:
    """Start again with the packages in a folder of their own when this Python does not have them."""
    if all(importlib.util.find_spec(name.split(".")[0]) for name in NEEDS):
        return
    folder = HERE / ".venv"
    python = folder / "bin/python"
    if Path(sys.prefix) == folder:
        sys.exit(f"Some packages are missing. Delete {folder} and start again.")
    if not (folder / "ready").exists():
        print("Fetching the packages, once…", flush=True)
        shutil.rmtree(folder, ignore_errors=True)
        venv.create(folder, with_pip=True)
        done = subprocess.run([python, "-m", "pip", "install", "--quiet", "--disable-pip-version-check", "--require-hashes", "-r", HERE / "requirements.txt"])
        if done.returncode:
            shutil.rmtree(folder, ignore_errors=True)
            sys.exit("The packages could not be fetched.")
        (folder / "ready").touch()
    os.execv(python, [str(python), *sys.argv])


def typst() -> None:
    """Fetch the program that draws the pages when this computer has none that can."""
    from engine import typst as program

    own = HERE / ".typst/typst"
    if own.exists():
        os.environ.setdefault(program.NAMED, str(own))
    if program.find():
        return
    if (found := ASSETS.get((platform.system(), platform.machine()))) is None:
        sys.exit(f"Install Typst {'.'.join(map(str, program.FROM))} or newer and start again: https://github.com/typst/typst#installation")
    print("Fetching Typst, once…", flush=True)
    asset, digest = found
    with urllib.request.urlopen(f"https://github.com/typst/typst/releases/download/v{TYPST}/{asset}", timeout=120) as answer:
        data = answer.read()
    if hashlib.sha256(data).hexdigest() != digest:
        sys.exit(f"{asset} is not the file it should be. Nothing was installed.")
    own.parent.mkdir(exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:xz") as archive, tempfile.NamedTemporaryFile(dir=own.parent, delete=False) as made:
        shutil.copyfileobj(archive.extractfile(f"{asset.removesuffix('.tar.xz')}/typst"), made)
    os.chmod(made.name, 0o755)
    os.replace(made.name, own)
    os.environ[program.NAMED] = str(own)


def main() -> None:
    asked = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    asked.add_argument("folder", nargs="?", type=Path, default=Path("~/Documents/Resumes"), help="where the resumes are, or where the first one goes")
    asked.add_argument("--sample", action="store_true", help="open an invented person's resumes in a folder that goes away again")
    asked.add_argument("--port", type=int, default=0, help="a fixed port; otherwise any free one")
    asked.add_argument("--no-browser", action="store_true", help="only print the address")
    given = asked.parse_args()
    sys.dont_write_bytecode = True  # this folder belongs to a repository
    packages()
    typst()

    from serve import serve

    with tempfile.TemporaryDirectory(prefix="resumes-") as spare:
        folder = given.folder.expanduser()
        if given.sample:
            shutil.copytree(HERE / "engine/assets/demo", Path(spare) / "sample")
            folder = Path(spare) / "sample/sources"
        folder.mkdir(parents=True, exist_ok=True)
        serve(folder, HERE.parents[1], given.port, browser=not given.no_browser)


if __name__ == "__main__":
    if sys.version_info < (3, 12):
        sys.exit("This needs Python 3.12 or newer.")
    main()
