"""Study's routes to Cram (kitty.cram_runtime)::

    GET  /api/cram          -> {state: "running" | "stopped" | "missing", url}; url is the door its page frames
    POST /api/cram/start {} -> the same, once it answers; 503 with the reason when it does not
    GET  /api/cram/courses  -> {state, courses: [{id, title, subject, exam: {label, at} | null, left, next}]}
"""
from __future__ import annotations

from kitty.cram_runtime import CramRuntime

PATH = "/api/cram"


def start(app):
    app.cram = CramRuntime(demo=app.settings.demo)


def stop(app):
    app.cram.close()


def _state(app) -> dict:
    door = app.cram.door
    return {"state": app.cram.state(), "url": f"http://127.0.0.1:{door}" if door else None}


def get(app, conn, path, query):
    if path not in (PATH, f"{PATH}/courses"):
        return None
    app._no_query(query)
    if path == PATH:
        return _state(app)
    courses = app.cram.courses()
    return {"state": app.cram.state() if courses is None else "running", "courses": courses or []}


def post(app, conn, path, body):
    from kitty.web_server import APIError

    if path != f"{PATH}/start":
        return None
    if body:
        raise APIError(400, "Start takes no settings")
    try:
        app.cram.open()
    except RuntimeError as error:
        raise APIError(503, str(error)) from None
    return _state(app)
