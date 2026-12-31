"""Settings → Rika → Handwriting, and the reading of a page's lines (kitty.core.rika.hand).

GET  /api/rika/hand                   ->  {handwriting: bool}
POST /api/rika/hand {handwriting: bool}  ->  the same; ``kitty rika handwriting on`` does it too
POST /api/rika/hand/read {picture: <base64 PNG>, lines: [{n, formula}], quiet: bool}  ->  {task}
    The task's result is {lines: [{n, text, readings: [<LaTeX>, …]}]}. One runs at a time, and beside it a `quiet` one, for an
    old page; another is refused with 409, and the page asks again later. 403 while the switch is off; the demo sends nothing (409).
POST /api/rika/hand/ask {page: <number>, spot: <hash of its ink>, picture: <base64 PNG>, reading: <what was read of it>}
    ->  {answer: {result: <LaTeX>, says}} where it was asked before, else {task}, whose result is {answer}: what Rika says
    about one spot (kitty.core.rika.hand_ask). Its error is the line to show instead. 403 and 409 as above.
POST /api/rika/hand/problem {page, spot, picture, lines: [{n, text, latex}], turn}  ->  {task}
    The task's result is {problem}: one he solved on this part of the page, with other numbers (kitty.core.rika.hand_solve),
    or null. Its error is the line to show instead. 403 as above; in the demo a stand-in answers for the model.
"""
from __future__ import annotations

import base64
import binascii
import logging
import re
from contextlib import closing

from kitty.core.rika import hand, hand_ask, hand_solve, pictures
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


def _may(app) -> None:
    if app.settings.demo:
        raise _error(409, "The demo never calls a model")
    if not hand.allowed(app.settings):
        raise _error(403, "Settings → Rika → Handwriting is off")


def _picture(given: str) -> bytes:
    try:
        picture = base64.b64decode(given, validate=True)
        pictures.content_part(picture)
    except (ValueError, binascii.Error):
        raise _error(400, "Expected a PNG") from None
    return picture


def _ask(app, conn, body):
    if (set(body) != {"page", "spot", "picture", "reading"} or type(body["page"]) is not int or not 1 <= body["page"] < 2**53
            or not all(isinstance(body[key], str) for key in ("spot", "picture", "reading"))
            or not re.fullmatch(r"[0-9a-f]{16}", body["spot"]) or len(body["reading"]) > 20_000):
        raise _error(400, "Expected a page, a spot on it, its picture and what was read there")
    _may(app)
    page, spot, reading, picture = body["page"], body["spot"], body["reading"], _picture(body["picture"])
    if answer := hand_ask.known(conn, page, spot):
        return {"answer": answer}

    def work():
        with closing(connect(app.settings.db_path)) as own:
            try:
                return {"answer": hand_ask.ask(app, own, page, spot, picture, reading)}
            except hand_ask.NoAnswer as exc:
                raise _error(503, str(exc)) from None

    # Each spot is a question of its own: a new one does not wait for one he let go of.
    return {"task": app.tasks.start(f"handwriting-ask-{page}-{spot}", work)}


def _problem(app, body):
    lines = body.get("lines")
    if (set(body) != {"page", "spot", "picture", "lines", "turn"} or type(body["page"]) is not int or not 1 <= body["page"] < 2**53
            or type(body["turn"]) is not int or not 0 <= body["turn"] < 2**31 or not isinstance(body["picture"], str)
            or not isinstance(body["spot"], str) or not re.fullmatch(r"[0-9a-f]{16}", body["spot"])
            or not isinstance(lines, list) or not 1 <= len(lines) <= hand_solve.MOST_LINES
            or any(not isinstance(line, dict) or set(line) != {"n", "text", "latex"} or type(line["n"]) is not int
                   or not isinstance(line["text"], str) or not (line["latex"] is None or isinstance(line["latex"], str))
                   or len(line["text"]) + len(line["latex"] or "") > 8_000 for line in lines)):
        raise _error(400, "Expected a page, a part of it, its picture and what was read there")
    if not hand.allowed(app.settings):
        raise _error(403, "Settings → Rika → Handwriting is off")
    picture = _picture(body["picture"])

    def work():
        with closing(connect(app.settings.db_path)) as own:
            try:
                return {"problem": hand_solve.solve(app, own, body["page"], body["spot"], picture, lines, body["turn"])}
            except hand_solve.NoAnswer as exc:
                raise _error(503, str(exc)) from None

    return {"task": app.tasks.start(f"handwriting-problem-{body['page']}-{body['spot']}", work)}


def post(app, conn, path, body):
    if path == PREFIX:
        if set(body) != {"handwriting"} or type(body["handwriting"]) is not bool:
            raise _error(400, "Expected {handwriting: true|false}")
        hand.allow(app.settings, body["handwriting"])
        return _state(app)
    if path == PREFIX + "/ask":
        return _ask(app, conn, body)
    if path == PREFIX + "/problem":
        return _problem(app, body)
    if path != PREFIX + "/read":
        return None
    if set(body) != {"picture", "lines", "quiet"} or not isinstance(body["picture"], str) or type(body["quiet"]) is not bool:
        raise _error(400, "Expected a picture and its lines")
    _may(app)
    lines, picture = _lines(body["lines"]), _picture(body["picture"])

    def work():
        with closing(connect(app.settings.db_path)) as own:
            try:
                return {"lines": hand.read(app, own, picture, lines)}
            except hand.NotRead as exc:
                log.info("Handwriting was not read: %s", exc)
                raise _error(503, "Handwriting was not read") from None

    return {"task": app.tasks.start("handwriting-quiet" if body["quiet"] else "handwriting", work)}
