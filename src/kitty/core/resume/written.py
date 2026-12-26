"""Which files in a folder this tool wrote, so a rebuild replaces those and never a person's own work."""
from __future__ import annotations

import hashlib
import json
import re
from collections.abc import Iterable
from pathlib import Path

from .model import Resume, ResumeError

_LEDGER = ".resume-craft.json"  # file name → hash of what was written; under "made from", file name → mark of its source
_FROM = "made from"


def stem(resume: Resume) -> str:
    """First_Last_Resume, without titles, middle names, letters after the name or a second script."""
    name = re.sub(r"\([^)]*\)", "", resume.name.replace("’", "'")).split(",")[0]
    words = [word for word in name.split() if any(c.isalnum() for c in word) and not re.fullmatch(r"(?:Dr|Mr|Mrs|Ms|Mx|Prof)\.?", word)]
    shouted = bool(words) and len(words[0]) > 1 and words[0].isupper()
    while len(words) > 2 and re.fullmatch(r"(?:Jr|Sr|Esq|Ph\.?D|II|III|IV)\.?" + ("" if shouted else r"|(?:[A-Z]\.?){2,5}"), words[-1]):
        words.pop()
    return "_".join([words[0], words[-1], "Resume"] if len(words) > 1 else [*words, "Resume"])


def target(source: Path, resume: Resume) -> Path:
    """Where this source's finished files go, without an ending."""
    if resume.save_as:
        return (source.parent / resume.save_as.replace("{version}", source.stem)).resolve()
    return source.parent.resolve() / stem(resume)


def _known(folder: Path) -> dict[str, str]:
    try:
        return json.loads((folder / _LEDGER).read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return {}


def _hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def guard(folder: Path, paths: Iterable[Path]) -> None:
    """Refuse, before anything is written, to replace a file from elsewhere or one edited since it was built."""
    known = _known(folder)
    if theirs := [str(path) for path in paths if path.exists() and known.get(str(path.relative_to(folder))) != _hash(path)]:
        raise ResumeError(f"{', '.join(theirs)}: already there, and not as this tool left it. Nothing was written. Move it, choose another folder with -o, or another name with --name")


def remember(folder: Path, paths: Iterable[Path], mark: str = "") -> None:
    """Note what was written, and the mark of the source text it was made from."""
    ledger, names = _known(folder), [str(path.relative_to(folder)) for path in paths if path.exists()]
    sources = ledger.pop(_FROM, {}) | {name: mark for name in names if mark}
    known = {name: seen for name, seen in ledger.items() if (folder / name).exists()} | {name: _hash(folder / name) for name in names}
    if sources := {name: seen for name, seen in sources.items() if name in known}:
        known[_FROM] = sources
    (folder / _LEDGER).write_text(json.dumps(known, indent=1), encoding="utf-8")


def made_from(path: Path) -> str:
    """The mark of the source text a finished file was made from, or "" when the file is gone, changed or not ours."""
    known = _known(path.parent)
    return known.get(_FROM, {}).get(path.name, "") if path.exists() and known.get(path.name) == _hash(path) else ""
