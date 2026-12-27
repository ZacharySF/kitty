"""The Resumes page (docs/resume-module-design.md).

GET  /api/resume                       the folder, its resumes, and what the page offers
GET  /api/resume/open?id               one resume: its sections, lines, facts and suggestions
GET  /api/resume/page?id               its drawing (a quarter of a second; never inside a change)
GET  /api/resume/status|checks|reads|facts?id   how full it is; what is wrong with it; what a form reads; what it may rest on
GET  /api/resume/asks?id&role          one recruiter's list, when the person has the lists
GET  /api/resume/match?id&job, /demand?id&track, /jobs?q     against a saved job; a track's postings; jobs to choose from
GET  /api/resume/history
GET  /api/resume/pdf?id, /paper/<font>          files
POST /api/resume/start                 the first resume, from a file or empty
POST /api/resume/feedback              what the page says about a resume, as a PDF
POST /api/resume/do|undo|redo|confirm|answer|restore|copy|remove|tailor|save|use|match|folder|rika

A change is told to every window over the live channel as ``{"type": "resume", "files", "window"}``, also one that
another program made to the files; the window that made it ignores its own.
"""
from __future__ import annotations

import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from kitty.core import jobs, resumes
from kitty.core.resume import library, requests, studio
from kitty.core.resume.model import ResumeError
from kitty.core.resume.requests import Refused, given
from kitty.dates import now_iso

PREFIX = "/api/resume"
_LOOK, _QUIET = 0.7, 1800.0  # seconds between looks at the files; and without a request before that stops
_CHOICES = 30


@contextmanager
def _answering() -> Iterator[None]:
    """A refusal as the server sends it."""
    from kitty.web_server import APIError
    try:
        with requests.refusing():
            yield
    except Refused as refused:
        raise APIError(refused.status, str(refused)) from None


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
                made = studio.Studio(folder, library.lists(self.app.settings)) if folder.is_dir() else None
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

def _number(text: str) -> int:
    if not text.isascii() or not text.isdigit() or len(text) > 15:
        raise Refused(400, "Invalid job")
    return int(text)


def _desk(app, conn) -> studio.Studio:
    desk = app.resume.studio(conn)
    if desk is None:
        raise Refused(409, "There is no resume yet")
    return desk


def _applyai(app) -> bool:
    return "applyai" in app.modules


def _start(app, conn) -> dict:
    desk = app.resume.studio(conn)
    began = desk.start() if desk else {"folder": str(library.home(conn, app.settings)), "versions": [], "looks": [], "roles": []}
    began["rika"] = library.shown_to_rika(conn)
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


@_answering()
def get(app, conn, path, query):
    if path != PREFIX and not path.startswith(PREFIX + "/"):
        return None
    name = path.removeprefix(PREFIX).lstrip("/")
    if not name:
        given(query)
        return _start(app, conn)
    desk = _desk(app, conn)
    if (answer := requests.get(desk, name, query)) is not None:
        return answer
    if name == "match":
        version, job = given(query, "id", "job")
        wanted = library.posting(conn, _number(job))
        return desk.match(version, wanted.pop("text"), wanted["company"]) | {"job": wanted}
    if name == "demand":
        version, track = given(query, "id", "track")
        asked = _demand(app, conn, track)
        return {"track": track, "postings": asked["postings"], "terms": library.stands(desk, version, app.config.resume_terms, asked)}
    if name == "jobs":
        return {"jobs": _choices(conn, *given(query, "q"))}
    raise Refused(404, "API route not found")


@_answering()
def download(app, conn, path, query):
    if not path.startswith(PREFIX + "/"):
        return None
    found = requests.file(_desk(app, conn), path.removeprefix(PREFIX + "/"), query)
    return (*found, None) if found else None


@_answering()
def post(app, conn, path, body):
    if not path.startswith(PREFIX + "/"):
        return None
    name = path.removeprefix(PREFIX + "/")
    if name == "start":
        made = requests.begin(library.home(conn, app.settings), body)
        app.resume.tell([made])
        return {"id": made}
    if name == "folder":
        library.move(conn, *given(body, "path"))
        return _start(app, conn)
    if name == "rika":
        library.show_to_rika(conn, *given(body, "on", on=bool))
        return {"rika": library.shown_to_rika(conn)}
    desk = _desk(app, conn)
    if name == "use":
        pdf, track = given(body, "resume", "track", resume=int)
        library.use_for(conn, app.config, track, pdf)
        return {"tracks": library.tracks(conn, app.config)}
    if name == "tailor":
        window, before = body.pop("window", ""), desk.desk.texts
        answer = _tailor(app, conn, desk, body)
        if files := requests.changed(before, desk):
            app.resume.tell(files, window)
        return answer
    if (done := requests.change(desk, name, body)) is None:
        raise Refused(404, "API route not found")
    if done.noted:
        conn.execute("INSERT INTO resume_answers(why, used, created_at) VALUES(?,?,?)", (done.noted[0], int(done.noted[1]), now_iso()))
    for one in done.answer["saved"] if name == "save" and _applyai(app) else ():
        written = Path(one["path"])
        library.file(conn, app.settings, one["id"], written.name, written.read_bytes())
    if done.files or done.told:
        app.resume.tell(done.files, done.window)
    return done.answer


def _tailor(app, conn, desk: studio.Studio, body: dict) -> dict:
    """The resume to work on for a job: its own copy when there is one or `id` says what to copy, else the one that fits best."""
    if "id" in body:
        job, version = given(body, "job", "id", job=int)
        return {"id": library.copy_for(conn, desk, job, version), "copy": True}
    job, = given(body, "job", job=int)
    if made := library.copies(conn, desk).get(job):
        return {"id": made, "copy": True}
    library.posting(conn, job)
    return {"id": library.fit(conn, desk, app.config.resume_terms, [job])[0]["resume"]["id"], "copy": False}
