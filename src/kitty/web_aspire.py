"""Workspace Aspire routes (kitty.core.aspire): the node map, one-line captures and edits.

GET  /api/aspire                 ->  {page, nodes, links}
POST /api/aspire {text}          ->  {id, page: {id, number}, seq}  (a new aspiration)
POST /api/aspire/<block id> {text}  ->  {id, seq}  (that aspiration's new text)
"""
from __future__ import annotations

from kitty.core import aspire
from kitty.core.blocks import BlockError

PREFIX = "/api/aspire/"


def _call(function, *args):
    from kitty.web_server import APIError

    try:
        return function(*args)
    except BlockError as exc:
        raise APIError(exc.status, str(exc)) from None


def _text(body: dict) -> str:
    if set(body) != {"text"}:
        from kitty.web_server import APIError

        raise APIError(400, "An aspiration takes only its text")
    return body["text"]


def get(app, conn, path, query):
    if path == "/api/aspire":
        app._no_query(query)
        return _call(aspire.graph, conn)
    return None


def post(app, conn, path, body):
    if path == "/api/aspire":
        return _call(aspire.capture, conn, _text(body))
    if path.startswith(PREFIX) and "/" not in path[len(PREFIX):]:
        return _call(aspire.edit, conn, path[len(PREFIX):], _text(body))
    return None
