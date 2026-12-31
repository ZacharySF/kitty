"""Notes routes that stay on the worker: registering references, importing portable pages, and slides.

POST /api/notes/attachments {data, name}       decode an image or PDF locally (Pillow,
                                                PyMuPDF) and register normalized PNGs: {"task"}
POST /api/notes/import      {notebook_id, page} restore a portable page with its references: {"task"}
POST /api/notes/slides      {data, name}       keep a PDF to lie under a page: {"file", "pages": [[w, h], ...]}
GET  /api/notes/slides/<file>                  the PDF, for a page file
GET  /api/notes/slides/<file>/<page>?width=&dark=1&left=&top=
                                                that page `width` pixels wide, or the part that begins there: a PNG
GET  /api/notes/slides/class?course=&since=[&attachment=]
                                                the slides of a class's meeting, new since `since`, as far as they are
                                                found: {"file", "pages"} that can be drawn, or {} (kitty.core.class_slides)
POST /api/notes/slides/keep {file}             keeps those for good
POST /api/notes/slides/export {paper, pages}   the page as a PDF, its slides with their ink: {"task"}, whose result
GET  /api/notes/slides/export/<id>              is this download, once
POST /api/notes/clean-copy {title, size, sheets} a drawing page as print on letter paper (kitty.core.clean_copy): {"task"},
                                                fetched as an export of slides is

The tasks run on the worker's runner. Every other Notes route is answered by rika-server
(server/src/notes/).
"""
from __future__ import annotations

import re
import uuid
from contextlib import closing
from datetime import datetime

from kitty.core import class_slides, clean_copy, note_slides, notes
from kitty.db import connect


def _error(exc: notes.NotesError):
    from kitty.web_server import APIError
    return APIError(exc.status, str(exc))


def _local_import(app, kind, operation):
    def work():
        try:
            with app.mutation_lock, closing(connect(app.settings.db_path)) as conn:
                return operation(conn)
        except notes.NotesError as exc:
            raise _error(exc) from None
    return {"task": app.tasks.start(kind, work)}


#: The last export, until it is fetched: a PDF of a lecture is too large for a task's record.
_exported: dict[str, bytes] = {}


def _export(app, kind, make):
    def work():
        try:
            data = make()
        except notes.NotesError as exc:
            raise _error(exc) from None
        _exported.clear()
        _exported[ticket := uuid.uuid4().hex] = data
        return {"id": ticket}
    return {"task": app.tasks.start(kind, work)}


def download(app, conn, path, query):
    """A slide's picture, or a finished export."""
    try:
        if match := re.fullmatch(r"/api/notes/slides/export/([a-f0-9]{32})", path):
            notes.keys(query, set())
            data = _exported.pop(match[1], None)
            if data is None:
                raise notes.NotesError("Export this page again", 404)
            return data, "application/pdf", None
        if match := re.fullmatch(r"/api/notes/slides/([a-f0-9]{32})", path):
            notes.keys(query, set())
            return note_slides.path_of(conn, app.settings.data_dir, match[1]).read_bytes(), "application/pdf", None
        if match := re.fullmatch(r"/api/notes/slides/([a-f0-9]{32})/([1-9][0-9]{0,4})", path):
            notes.keys(query, {"width", "dark", "left", "top"}, {"width"})
            if any(not re.fullmatch(r"[0-9]{1,5}", value) for value in query.values()) or ("left" in query) != ("top" in query):
                raise notes.NotesError("Unexpected or missing canvas fields")
            width = notes.integer(int(query["width"]), 1, note_slides.MAX_WIDTH)
            part = (int(query["left"]), int(query["top"])) if "left" in query else None
            return note_slides.draw(conn, app.settings.data_dir, match[1], int(match[2]), width, query.get("dark") == "1", part), "image/png", None
        return None
    except notes.NotesError as exc:
        raise _error(exc) from None


def get(app, conn, path, query):
    """The front answers every other Notes read."""
    if path != "/api/notes/slides/class":
        return None
    try:
        notes.keys(query, {"course", "since", "attachment"}, {"course", "since"})
        course = notes.text(query["course"], 200, "Course")
        since = datetime.fromisoformat(query["since"])
        if since.tzinfo is None or not course.strip():
            raise ValueError
    except notes.NotesError as exc:
        raise _error(exc) from None
    except ValueError:
        raise _error(notes.NotesError("Expected a course and an instant")) from None
    return class_slides.find(app.settings, course, since.timestamp(), notes.text(query.get("attachment", ""), 4096, "Link"))


def post(app, conn, path, body):
    try:
        if path == "/api/notes/attachments":
            notes.keys(body, {"data", "name"}, {"data", "name"})
            return _local_import(app, "notes-reference-import", lambda local: {"attachments": notes.register(local, app.settings.data_dir, body["data"], body["name"])})
        if path == "/api/notes/import":
            notes.keys(body, {"notebook_id", "page"}, {"notebook_id", "page"})
            return _local_import(app, "notes-page-restore", lambda local: notes.restore(local, app.settings.data_dir, body["notebook_id"], body["page"]))
        if path == "/api/notes/slides":
            notes.keys(body, {"data", "name"}, {"data", "name"})
            return note_slides.register(conn, app.settings.data_dir, body["data"], body["name"])
        if path == "/api/notes/slides/keep":
            notes.keys(body, {"file"}, {"file"})
            return note_slides.keep(conn, app.settings.data_dir, body["file"])
        if path == "/api/notes/slides/export":
            notes.keys(body, {"paper", "pages"}, {"paper", "pages"})
            if not isinstance(body["paper"], str) or not notes.COLOR.fullmatch(body["paper"]):
                raise notes.NotesError("Use six-digit hex colors or no fill")
            sources, pages = note_slides.sheets(conn, app.settings.data_dir, body["pages"])
            return _export(app, "notes-slides-export", lambda: note_slides.export(sources, body["paper"], pages))
        if path == "/api/notes/clean-copy":
            copy = clean_copy.checked(body)
            return _export(app, "notes-clean-copy", lambda: clean_copy.pdf(copy))
        return None
    except notes.NotesError as exc:
        raise _error(exc) from None
