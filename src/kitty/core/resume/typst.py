"""Where the Typst that draws the pages is."""
from __future__ import annotations

import functools
import os
import re
import shutil
import subprocess

#: Names the program to use.
NAMED = "KITTY_TYPST"
#: Typst writes tagged PDFs, which screen readers and forms can follow, since this version.
FROM = (0, 14)


@functools.cache
def _draws(program: str) -> bool:
    """Whether this Typst is new enough for the pages, which are tagged PDFs."""
    try:
        said = subprocess.run([program, "--version"], capture_output=True, text=True, timeout=10).stdout
    except (OSError, subprocess.SubprocessError):
        return False
    version = re.match(r"typst (\d+)\.(\d+)", said)
    return version is not None and (int(version[1]), int(version[2])) >= FROM


def find() -> str | None:
    """The one ``$KITTY_TYPST`` names, else this computer's own; None when neither can draw."""
    named = os.environ.get(NAMED, "").strip()
    found = named if named and os.path.isfile(named) and os.access(named, os.X_OK) else shutil.which("typst")
    return found if found and _draws(found) else None
