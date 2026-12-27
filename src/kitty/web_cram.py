"""Study's routes to Cram (kitty.cram_runtime)::

    GET  /api/cram          -> {state: "running" | "starting" | "stopped" | "missing", url, problem}; url is the
                               door its page frames, problem why the last start came to nothing
    POST /api/cram/start {} -> the same at once, "starting": it starts in the background, and the page asks again
    GET  /api/cram/courses  -> {state, courses: [{id, title, subject, exam: {label, at} | null, left, next}]}
"""
from __future__ import annotations

from kitty.cram_runtime import CramRuntime

PATH = "/api/cram"


def start(app):
    app.cram = CramRuntime(demo=app.settings.demo)


def stop(app):
    app.cram.close()


def _answer(app, state: str) -> dict:
    door = app.cram.door
    return {"state": state, "url": f"http://127.0.0.1:{door}" if door else None, "problem": app.cram.problem}


def get(app, conn, path, query):
    if path not in (PATH, f"{PATH}/courses"):
        return None
    app._no_query(query)
    if path == PATH:
        return _answer(app, app.cram.state())
    courses = app.cram.courses()
    return {"state": app.cram.state() if courses is None else "running", "courses": courses or []}


def post(app, conn, path, body):
    from kitty.web_server import APIError

    if path != f"{PATH}/start":
        return None
    if body:
        raise APIError(400, "Start takes no settings")
    app.cram.begin()
    return _answer(app, "starting")
