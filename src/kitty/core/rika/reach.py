"""Settings → Rika → Files and omp: may Rika read this computer's files and agent chats?

Off until the person turns it on, and for this computer only: kept owner-only in
``.private/rika/reach.json``. The switch is read for every request, so turning it off closes
everything at once; her tools for it are then not offered at all (kitty.core.rika.tools
``available``). The demo never reads this computer.

:func:`ask` runs the search half, ``rika-server reach`` (server/src/reach): Python cannot look
through hundreds of thousands of files in about two seconds. What may be read is decided here,
by :mod:`~kitty.core.rika.guard`, for every answer.
"""
from __future__ import annotations

import json
import os
import subprocess

from kitty.core.rika.tools import ToolError

#: How long a search may take before it stops and says so, in milliseconds.
FILES_MS = 2000
#: One that found nothing in that time may be asked again to go on.
LONGER_MS = 15_000
CHATS_MS = 10_000


def _path(settings):
    return settings.root / ".private" / "rika" / "reach.json"


def allowed(settings) -> bool:
    try:
        return json.loads(_path(settings).read_text(encoding="utf-8")) == {"files_and_omp": True}
    except (OSError, ValueError):
        return False


def allow(settings, on: bool) -> bool:
    from kitty.core.terminal import _owner_only_directory, _write_private

    folder = _path(settings).parent
    _owner_only_directory(folder.parent)
    _owner_only_directory(folder)
    _write_private(_path(settings), json.dumps({"files_and_omp": bool(on)}) + "\n")
    return allowed(settings)


def environment() -> dict[str, str]:
    """This process's environment for a program that is not part of the packaged backend."""
    found = dict(os.environ)
    found.pop("LD_LIBRARY_PATH", None)
    if "LD_LIBRARY_PATH_ORIG" in found:
        found["LD_LIBRARY_PATH"] = found.pop("LD_LIBRARY_PATH_ORIG")
    return found


def ask(request: dict) -> dict:
    from kitty.web_server import rika_server

    program = rika_server()
    if program is None:
        raise ToolError("rika-server, which does the searching, is missing")
    try:
        done = subprocess.run([str(program), "reach"], input=json.dumps(request, default=str), capture_output=True, text=True,
                              timeout=30, check=False, env=environment())
        answer = json.loads(done.stdout)
    except subprocess.TimeoutExpired:
        raise ToolError("The search did not answer in time; a drive may not be responding") from None
    except (OSError, ValueError):
        raise ToolError("The search failed") from None
    if "error" in answer:
        raise ToolError(answer["error"][:1].upper() + answer["error"][1:])
    return answer
