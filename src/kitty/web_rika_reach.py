"""Settings → Rika → Files and omp, and the places her replies link to (kitty.core.rika.reach).

GET  /api/rika/reach              ->  {files_and_omp: bool}
POST /api/rika/reach {files_and_omp: bool}  ->  the same; ``kitty rika files-and-omp on`` does it too
POST /api/rika/reach/open {link: "file:…"}  ->  {opened: "Opened ~/notes/plan.md"}
    Opens the file on the screen with xdg-open, under the same rules her own reading has.
GET  /api/rika/reach/chat?id=omp/<id>[&subagent=<name>][&line=<n>]  ->  one part of that chat
    (kitty.core.rika.chat_tools ``chat``): blanked, with ``next_line`` while there is more.

The page asks for the last two only when a link is pressed; both answer 403 while the switch is off.
"""
from __future__ import annotations

import re

from kitty.core.rika import chat_tools, file_tools, guard, reach
from kitty.core.rika.tools import ToolError

PREFIX = "/api/rika/reach"
_ID = re.compile(r"(?:omp|claude|codex)/[A-Za-z0-9_.-]{1,120}")


def _error(status: int, message: str):
    from kitty.web_server import APIError
    return APIError(status, message)


def _state(app) -> dict:
    return {"files_and_omp": reach.allowed(app.settings)}


def _allowed(app) -> None:
    if app.settings.demo:
        raise _error(409, "The demo does not read this computer")
    if not reach.allowed(app.settings):
        raise _error(403, "Rika may not read files and agent chats: Settings → Rika → Files and omp is off")


def get(app, conn, path, query):
    if path == PREFIX:
        app._no_query(query)
        return _state(app)
    if path != PREFIX + "/chat":
        return None
    line = query.get("line", "0")
    if set(query) - {"id", "subagent", "line"} or not _ID.fullmatch(query.get("id", "")) or not re.fullmatch(r"[0-9]{1,9}", line, re.ASCII):
        raise _error(400, "Expected the id of a chat, and optionally its subagent and a line")
    _allowed(app)
    try:
        return chat_tools.chat(chat_tools.zone_of(conn), query["id"], subagent=query.get("subagent", ""), line=int(line))
    except ToolError as exc:
        raise _error(404, str(exc)) from None


def post(app, conn, path, body):
    if path == PREFIX:
        if set(body) != {"files_and_omp"} or type(body["files_and_omp"]) is not bool:
            raise _error(400, "Expected {files_and_omp: true|false}")
        reach.allow(app.settings, body["files_and_omp"])
        return _state(app)
    if path != PREFIX + "/open":
        return None
    if set(body) != {"link"} or not isinstance(body["link"], str) or not body["link"].startswith("file:") or "\x00" in body["link"]:
        raise _error(400, "Expected {link} of a file")
    _allowed(app)
    try:
        return {"opened": file_tools.open_on_screen(guard.linked_file(body["link"]), app.settings.root)}
    except ToolError as exc:
        raise _error(409, str(exc)) from None
