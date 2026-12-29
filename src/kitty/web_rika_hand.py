"""Settings → Rika → Handwriting, and the reading of a page's lines (kitty.core.rika.hand).

GET  /api/rika/hand                   ->  {handwriting: bool}
POST /api/rika/hand {handwriting: bool}  ->  the same; ``kitty rika handwriting on`` does it too
POST /api/rika/hand/read {picture: <base64 PNG>, lines: [{n, formula}], quiet: bool}  ->  {task}
    The task's result is {lines: [{n, text, readings: [<LaTeX>, …]}]}. One runs at a time, and beside it a `quiet` one, for an
    old page; another is refused with 409, and the page asks again later. 403 while the switch is off; the demo sends nothing (409).
"""
from __future__ import annotations

import base64
import binascii
import logging
from contextlib import closing

from kitty.core.rika import hand, pictures
from kitty.db import connect

log = logging.getLogger(__name__)
PREFIX = "/api/rika/hand"


def _error(status: int, message: str):
    from kitty.web_server import APIError
    return APIError(status, message)


def _state(app) -> dict:
    return {"handwriting": hand.allowed(app.settings)}


def get(app, conn, path, query):
    if path != PREFIX:
        return None
    app._no_query(query)
    return _state(app)


def _lines(given) -> list[dict]:
    if (not isinstance(given, list) or not 1 <= len(given) <= hand.MOST
            or any(not isinstance(line, dict) or set(line) != {"n", "formula"} or type(line["n"]) is not int or not 1 <= line["n"] <= 999
                   or type(line["formula"]) is not bool for line in given)):
        raise _error(400, f"Expected at most {hand.MOST} lines, each its number and whether it looks like a formula")
    return given


def post(app, conn, path, body):
    if path == PREFIX:
        if set(body) != {"handwriting"} or type(body["handwriting"]) is not bool:
            raise _error(400, "Expected {handwriting: true|false}")
        hand.allow(app.settings, body["handwriting"])
        return _state(app)
    if path != PREFIX + "/read":
        return None
    if set(body) != {"picture", "lines", "quiet"} or not isinstance(body["picture"], str) or type(body["quiet"]) is not bool:
        raise _error(400, "Expected a picture and its lines")
    if app.settings.demo:
        raise _error(409, "The demo never calls a model")
    if not hand.allowed(app.settings):
        raise _error(403, "Settings → Rika → Handwriting is off")
    lines = _lines(body["lines"])
    try:
        picture = base64.b64decode(body["picture"], validate=True)
        pictures.content_part(picture)
    except (ValueError, binascii.Error):
        raise _error(400, "Expected a PNG") from None

    def work():
        with closing(connect(app.settings.db_path)) as own:
            try:
                return {"lines": hand.read(app, own, picture, lines)}
            except hand.NotRead as exc:
                log.info("Handwriting was not read: %s", exc)
                raise _error(503, "Handwriting was not read") from None

    return {"task": app.tasks.start("handwriting-quiet" if body["quiet"] else "handwriting", work)}
