"""The packs a worker can use: built into this program, or installed by rika-server.

A pack (docs/rust-core-design.md, milestone 3) is one module's large payload. The Brain's is
web code the front serves; the others are what this Python worker loads:

* ``discovery``, ``math``, ``voice``: Python distributions (``PYTHON``), an extra
  ``python/`` folder on ``sys.path``;
* ``learnharness``: the LearnHarness app and its Node.js runtime (``learnharness/``);
* ``herdr``: the pinned herdr binary (``bin/herdr``), handed on as ``$KITTY_HERDR``;
* ``typst``: the pinned Typst that draws resumes (``bin/typst``), handed on as ``$KITTY_TYPST``.

A source checkout and a full build carry all of them ("built in"). The base desktop install
carries none: rika-server reads its signed installs (server/src/packs.rs) and passes the
folders of those made for this version as ``$KITTY_PACKS`` (``{"<id>": "<absolute dir>"}``).
``state()`` settles once per process, before the workspace opens: it probes what is built
in first, then adds the installed folders. The readiness line reports both, so the front
lists a built-in pack as such, and the ``missing`` packs of the active modules, so their
routes answer 409 (``require``) and their views say how to download them.
"""
from __future__ import annotations

import functools
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path

from kitty.modules import MODULE_PACKS, REGISTRY

#: Python packs: the distributions a build ships in the pack (scripts/build-packs.py adds
#: whatever they need that the base does not have), and the import that shows it is here.
PYTHON: dict[str, tuple[tuple[str, ...], str]] = {
    "discovery": (("python-jobspy",), "jobspy"),
    "math": (("sympy", "lark", "antlr4-python3-runtime"), "sympy"),
    "voice": (("faster-whisper",), "faster_whisper"),
}
#: Packs the page loads (web code, served by the front); never missing from the worker's view.
WEB = frozenset({"brain", "themes", "animations"})
PROGRAMS = frozenset({"learnharness", "herdr", "typst"})
#: The program packs that are one binary: its path in the pack, and the variable that names the one to run.
BINARIES: dict[str, tuple[str, str]] = {"herdr": ("bin/herdr", "KITTY_HERDR"), "typst": ("bin/typst", "KITTY_TYPST")}
#: Typst writes tagged PDFs, which screen readers and forms can follow, since this version.
TYPST_FROM = (0, 14)
LABELS: dict[str, str] = {pack["id"]: pack["label"] for pack in REGISTRY["packs"]}
ENVIRONMENT = "KITTY_PACKS"


class PackMissing(RuntimeError):
    """A feature whose pack this process does not have was invoked; the message is safe to show."""

    def __init__(self, pack: str) -> None:
        self.pack = pack
        super().__init__(f"{LABELS.get(pack, pack)} isn't installed: download it in Settings > Modules, then restart rika!")


@dataclass(frozen=True)
class State:
    built_in: frozenset[str]
    #: Installed pack id -> its folder.
    installed: dict[str, Path] = field(default_factory=dict)

    def loaded(self, pack: str) -> bool:
        return pack in self.built_in or pack in self.installed


def _bundle() -> Path:
    """Where this program's own payloads are: the frozen bundle, or the checkout's desktop build."""
    frozen = getattr(sys, "_MEIPASS", None)
    return Path(frozen) if frozen else Path(__file__).resolve().parents[2] / "desktop/.build"


def _executable(path: str | Path | None) -> bool:
    return bool(path) and Path(path).is_file() and os.access(path, os.X_OK)


@functools.cache
def _draws(program: str) -> bool:
    """Whether this Typst is new enough for the pages, which are tagged PDFs."""
    try:
        said = subprocess.run([program, "--version"], capture_output=True, text=True, timeout=10).stdout
    except (OSError, subprocess.SubprocessError):
        return False
    version = re.match(r"typst (\d+)\.(\d+)", said)
    return version is not None and (int(version[1]), int(version[2])) >= TYPST_FROM


def typst() -> str | None:
    """The Typst that draws resumes: the one ``$KITTY_TYPST`` names, which an installed pack sets, else this computer's own."""
    named = os.environ.get(BINARIES["typst"][1], "").strip()
    found = named if _executable(named) else shutil.which("typst")
    return found if found and _draws(found) else None


def _runnable(pack: str) -> bool:
    """Whether a ``BINARIES`` program can run now. herdr is only the one its variable names."""
    return typst() is not None if pack == "typst" else _executable(os.environ.get(BINARIES[pack][1], "").strip())


def _built_in() -> frozenset[str]:
    found = {pack for pack, (_dists, probe) in PYTHON.items() if importlib.util.find_spec(probe) is not None}
    if (_bundle() / "learnharness/server.js").is_file():
        found.add("learnharness")
    return frozenset(found | {pack for pack in BINARIES if _runnable(pack)})


def _installed() -> dict[str, Path]:
    try:
        named = json.loads(os.environ.get(ENVIRONMENT) or "{}")
    except ValueError:
        return {}
    if not isinstance(named, dict):
        return {}
    known = set(PYTHON) | PROGRAMS
    return {pack: Path(folder) for pack, folder in named.items()
            if pack in known and isinstance(folder, str) and Path(folder).is_absolute() and Path(folder).is_dir()}


@functools.cache
def state() -> State:
    """What this process has; the first call also puts the installed packs to use."""
    built_in = _built_in()
    installed = {pack: folder for pack, folder in _installed().items() if pack not in built_in}
    for pack, folder in installed.items():
        if pack in PYTHON and (folder / "python").is_dir():
            # After the bundle's own paths: the base's copy of any shared library wins.
            sys.path.append(str(folder / "python"))
        elif pack in BINARIES and _payload_present(pack, folder):
            path, variable = BINARIES[pack]
            os.environ[variable] = str(folder / path)
    importlib.invalidate_caches()
    return State(built_in, {pack: folder for pack, folder in installed.items() if _payload_present(pack, folder)})


def _payload_present(pack: str, folder: Path) -> bool:
    if pack in PYTHON:
        return importlib.util.find_spec(PYTHON[pack][1]) is not None
    if pack == "learnharness":
        return (folder / "learnharness/server.js").is_file()
    return _executable(folder / BINARIES[pack][0])


def loaded(pack: str) -> bool:
    # A binary is whatever its variable names now (Settings reads the same one); the
    # installed pack's was put there by `state`.
    if pack in BINARIES:
        state()
        return _runnable(pack)
    return state().loaded(pack)


def require(pack: str) -> None:
    """Raise ``PackMissing`` unless this process has `pack`."""
    if not loaded(pack):
        raise PackMissing(pack)


def missing(active) -> list[str]:
    """The packs the active modules need that this worker lacks (web packs are the page's to find)."""
    needed = [pack for module in active for pack in MODULE_PACKS.get(module, ()) if pack not in WEB]
    return [pack for pack in dict.fromkeys(needed) if not loaded(pack)]


def learnharness_dir() -> Path:
    """The LearnHarness payload: this program's own, else the installed pack's."""
    installed = state().installed.get("learnharness")
    return installed / "learnharness" if installed else _bundle() / "learnharness"


def built_in() -> list[str]:
    """The packs this program carries itself (the readiness line's ``packs.built_in``)."""
    return sorted(state().built_in)
