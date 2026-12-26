"""The Resumes page (docs/resume-module-design.md).

GET  /api/resume                       the folder, its resumes, and what the page offers
GET  /api/resume/open?id               one resume: its sections, lines, facts and suggestions
GET  /api/resume/page?id               its drawing (a quarter of a second; never inside a change)
GET  /api/resume/status|checks|reads?id   how full it is; what is wrong with it; what a form reads
GET  /api/resume/asks?id&role          one recruiter's list, when the person has the lists
GET  /api/resume/match?id&job, /demand?id&track, /jobs?q     against a saved job; a track's postings; jobs to choose from
GET  /api/resume/history
GET  /api/resume/pdf?id, /paper/<font>, /heatmap.js          files
POST /api/resume/start                 the first resume, from a file or empty
POST /api/resume/do|undo|redo|confirm|answer|restore|copy|remove|tailor|save|use|match|folder|rika|heat

A change is told to every window over the live channel as ``{"type": "resume", "files", "window"}``, also one that
another program made to the files; the window that made it ignores its own.
"""
from __future__ import annotations

import base64
import binascii
import threading
import time
from pathlib import Path

from kitty.core import jobs, resumes
from kitty.core.resume import build, heat, library, start as beginning, studio
from kitty.core.resume.model import ResumeError
from kitty.dates import now_iso

PREFIX = "/api/resume"
MAX_FILE = 8 * 1024 * 1024
_LOOK, _QUIET = 0.7, 1800.0  # seconds between looks at the files; and without a request before that stops
_CHOICES = 30


def _error(status: int, message: str):
    from kitty.web_server import APIError
    return APIError(status, message)


class Room:
    """The studio this process has open, and the watch over its files."""

    def __init__(self, app):
        self.app = app
        self._studio: studio.Studio | None = None
        self._lock = threading.Lock()
        self._asked, self._closed = 0.0, threading.Event()
        self._watch: threading.Thread | None = None
        self.asked_for: dict[str, tuple[float, dict]] = {}  # track -> when it was counted, and what its postings ask for

    def studio(self, conn) -> studio.Studio | None:
        """The resumes, or None while the folder has none."""
        folder = library.home(conn, self.app.settings)
        with self._lock:
            if self._studio is None or self._studio.folder != folder.resolve() or not self._studio.desk.versions:
                made = studio.Studio(folder, self.app.settings.data_dir / studio.LISTS) if folder.is_dir() else None
                self._studio = made if made and made.desk.versions else None
            self._asked = time.monotonic()
            if self._studio and (self._watch is None or not self._watch.is_alive()):
                self._watch = threading.Thread(target=self._look, daemon=True, name="kitty-resumes")
                self._watch.start()
            return self._studio

    def tell(self, files: list[str], window: str = "") -> None:
        self.app.live.broadcast({"type": "resume", "files": files, "window": window})

    def _look(self) -> None:
        while not self._closed.wait(_LOOK) and time.monotonic() - self._asked < _QUIET:
            with self._lock:
                desk = self._studio
            try:
                changed = desk.news() if desk else None
            except OSError:
                continue  # a file is being replaced; the next look finds it
            if changed is not None:
                self.tell(changed)

    def close(self) -> None:
        self._closed.set()
        if self._watch:
            self._watch.join()


def start(app) -> None:
    app.resume = Room(app)


def stop(app) -> None:
    app.resume.close()


# ---- requests -------------------------------------------------------------------------------------------

def _given(given: dict, *wanted: str, **kinds: type | tuple) -> list:
    """The named values, each of its type (text unless said otherwise); anything missing, wrong or unknown is refused."""
    if unknown := set(given) - set(wanted):
        raise _error(400, f"Unknown field: {sorted(unknown)[0]}")
    for name in wanted:
        kind = kinds.get(name, str)
        if name not in given:
            raise _error(400, f"Missing field: {name}")
        if not isinstance(given[name], kind) or isinstance(given[name], bool) and kind is not bool:
            raise _error(400, f"Invalid field: {name}")
    return [given[name] for name in wanted]


def _number(text: str) -> int:
    if not text.isascii() or not text.isdigit() or len(text) > 15:
        raise _error(400, "Invalid job")
    return int(text)


def _desk(app, conn) -> studio.Studio:
    desk = app.resume.studio(conn)
    if desk is None:
        raise _error(409, "There is no resume yet")
    return desk


def _applyai(app) -> bool:
    return "applyai" in app.modules


def _start(app, conn) -> dict:
    desk = app.resume.studio(conn)
    began = desk.start() if desk else {"folder": str(library.home(conn, app.settings)), "versions": [], "looks": [], "roles": []}
    began |= {"rika": library.shown_to_rika(conn), "heat": heat.ready() if heat.possible() else None}
    if not _applyai(app):
        return began | {"tracks": None, "pdfs": [], "filed": {}, "outcomes": {}, "copies": {}}
    if desk:
        library.collect(conn, app.settings, desk)
    return began | {"tracks": library.tracks(conn, app.config), "pdfs": [{"id": one.id, "label": one.label} for one in resumes.list_resumes(conn)],
                    "filed": library.filed(conn), "outcomes": library.outcomes(conn),
                    "copies": {version: _named(conn, job) for job, version in library.copies(conn, desk).items()} if desk else {}}


def _named(conn, job_id: int) -> dict:
    return {key: value for key, value in library.posting(conn, job_id).items() if key != "text"}


def _choices(conn, text: str) -> list[dict]:
    """Jobs to hold a resume against: what was typed, else the saved and queued ones."""
    if text.strip():
        found = jobs.list_jobs(conn, jobs.JobFilter(text=text.strip()[:100], order="best", limit=2 * _CHOICES))
    else:
        found = [*jobs.list_jobs(conn, jobs.JobFilter(favorites_only=True, limit=_CHOICES)), *jobs.list_jobs(conn, jobs.JobFilter(queue_states=["queued"], limit=_CHOICES))]
    told = {job.id: {"id": job.id, "company": job.company_name, "title": job.title} for job in found if (job.jd_text or "").strip()}
    return list(told.values())[:_CHOICES]


def _demand(app, conn, track: str) -> dict:
    """A track's counted postings, kept for ten minutes: reading them takes seconds."""
    if app.config.track(track) is None:
        raise ResumeError(f"there is no track '{track}'")
    counted, found = app.resume.asked_for.get(track, (0.0, {}))
    if not found or time.monotonic() - counted > 600:
        found = library.demand(conn, app.config.resume_terms, track)
        app.resume.asked_for[track] = time.monotonic(), found
    return found


def get(app, conn, path, query):
    if path != PREFIX and not path.startswith(PREFIX + "/"):
        return None
    name = path.removeprefix(PREFIX).lstrip("/")
    try:
        if not name:
            _given(query)
            return _start(app, conn)
        desk = _desk(app, conn)
        if name in ("open", "page", "status", "checks", "reads"):
            return getattr(desk, name)(*_given(query, "id"))
        if name == "history":
            _given(query)
            return desk.history()
        if name == "asks":
            return desk.asks(*_given(query, "id", "role"))
        if name == "match":
            version, job = _given(query, "id", "job")
            wanted = library.posting(conn, _number(job))
            return desk.match(version, wanted.pop("text"), wanted["company"]) | {"job": wanted}
        if name == "demand":
            version, track = _given(query, "id", "track")
            asked = _demand(app, conn, track)
            return {"track": track, "postings": asked["postings"], "terms": library.stands(desk, version, app.config.resume_terms, asked)}
        if name == "jobs":
            return {"jobs": _choices(conn, *_given(query, "q"))}
    except ResumeError as error:
        raise _error(422, str(error)) from None
    except build.BuildError as error:
        raise _error(409, str(error)) from None
    raise _error(404, "API route not found")


def download(app, conn, path, query):
    if not path.startswith(PREFIX + "/"):
        return None
    name = path.removeprefix(PREFIX + "/")
    if name == "heatmap.js":
        if not heat.ready():
            raise _error(404, "Not fetched yet")
        return heat.script().read_bytes(), "text/javascript; charset=utf-8", None
    if name.startswith("paper/"):
        font = name.removeprefix("paper/")
        if font not in studio.PAPERS:
            raise _error(404, "Not found")
        return (build.FONTS / font).read_bytes(), "font/ttf" if font.endswith(".ttf") else "font/otf", None
    if name == "pdf":
        try:
            finished = _desk(app, conn).finished(*_given(query, "id"))
        except ResumeError as error:
            raise _error(422, str(error)) from None
        if not finished.is_file():
            raise _error(404, "Export it first")
        return finished.read_bytes(), "application/pdf", None
    return None


def post(app, conn, path, body):
    if not path.startswith(PREFIX + "/"):
        return None
    name = path.removeprefix(PREFIX + "/")
    try:
        if name == "start":
            return _begin(app, conn, body)
        if name == "folder":
            library.move(conn, *_given(body, "path"))
            return _start(app, conn)
        if name == "rika":
            library.show_to_rika(conn, *_given(body, "on", on=bool))
            return {"rika": library.shown_to_rika(conn)}
        if name == "heat":
            _given(body)
            return {"task": app.tasks.start("resume-heat", _fetched)}
        return _change(app, conn, _desk(app, conn), name, body)
    except ResumeError as error:
        raise _error(422, str(error)) from None
    except build.BuildError as error:
        raise _error(409, str(error)) from None


def _fetched() -> dict:
    try:
        return heat.install()
    except ResumeError as error:  # a task shows only the message of an API error
        raise _error(502, str(error)) from None


def _begin(app, conn, body) -> dict:
    """The first resume: from an uploaded file, or an empty page with the person's name on it."""
    folder = library.home(conn, app.settings)
    if "data" in body:
        title, name, data = _given(body, "title", "name", "data")
        try:
            content = base64.b64decode(data, validate=True)
        except (ValueError, binascii.Error):
            raise _error(400, "Invalid file") from None
        if len(content) > MAX_FILE:
            raise _error(400, "Choose a file of at most 8 MB")
        made = beginning.imported(folder, Path(name).name, content, title)
    else:
        title, person = _given(body, "title", "person")
        made = beginning.blank(folder, person, title)
    app.resume.tell([made])
    return {"id": made}


def _change(app, conn, desk: studio.Studio, name: str, body: dict) -> dict:
    if name == "match":
        return desk.match(*_given(body, "id", "posting"))
    if name == "use":
        pdf, track = _given(body, "resume", "track", resume=int)
        library.use_for(conn, app.config, track, pdf)
        return {"tracks": library.tracks(conn, app.config)}
    before, window = desk.desk.texts, body.pop("window", "")
    if not isinstance(window, str) or len(window) > 40:
        raise _error(400, "Invalid field: window")
    if name == "do":
        answer = desk.do(*_given(body, "id", "step", step=(dict, list)))
    elif name in ("undo", "redo"):
        answer = getattr(desk, name)(*_given(body, "id"))
    elif name == "confirm":
        answer = desk.confirm(*_given(body, "id", "key", "role"))
    elif name == "restore":
        answer = desk.restore(*_given(body, "id", "moment"))
    elif name == "answer":
        said, answer = desk.answer(*_given(body, "id", "idea", "yes", yes=bool))
        if said["why"].strip():
            conn.execute("INSERT INTO resume_answers(why, used, created_at) VALUES(?,?,?)", (said["why"], int(body["yes"]), now_iso()))
    elif name == "copy":
        answer = {"id": desk.copy(*_given(body, "id", "title"))}
    elif name == "remove":
        desk.remove(*_given(body, "id"))
        answer = desk.start()
    elif name == "tailor":
        answer = _tailor(app, conn, desk, body)
    elif name == "save":
        ids, = _given(body, "ids", ids=list)
        answer = {"saved": desk.save(ids)}
        for one in answer["saved"] if _applyai(app) else ():
            written = Path(one["path"])
            library.file(conn, app.settings, one["id"], written.name, written.read_bytes())
    else:
        raise _error(404, "API route not found")
    after = desk.desk.texts
    changed = sorted(file for file in before.keys() | after.keys() if before.get(file) != after.get(file))
    if changed or name in ("answer", "confirm", "save"):  # suggestions, facts and finished files stand beside the sources
        app.resume.tell(changed, window)
    return answer


def _tailor(app, conn, desk: studio.Studio, body: dict) -> dict:
    """The resume to work on for a job: its own copy when there is one or `id` says what to copy, else the one that fits best."""
    if "id" in body:
        job, version = _given(body, "job", "id", job=int)
        return {"id": library.copy_for(conn, desk, job, version), "copy": True}
    job, = _given(body, "job", job=int)
    if made := library.copies(conn, desk).get(job):
        return {"id": made, "copy": True}
    library.posting(conn, job)
    return {"id": library.fit(conn, desk, app.config.resume_terms, [job])[0]["resume"]["id"], "copy": False}
