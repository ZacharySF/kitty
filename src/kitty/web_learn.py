"""Teach kitty from the web app: `kitty apply learn` on the stops a lesson can fix.

A fill that stops where a lesson can help (kitty.core.apply.learn.stops) gets a "Teach kitty"
button; with `apply.yaml learn.auto` a preparation run's stops start learning by themselves. A
learning run fills each job again in a fresh process and calls the teacher only if that fill stops
too, so a site kitty has already learned costs nothing. Lessons are commits to the kitty checkout
the server runs from, merged only through the full test suite; nothing is ever submitted.

The teacher's questions (facts only you have) wait here for your answer; a blank answer, or none
within QUESTION_WAIT, skips it. Kitty's dedicated Firefox takes one session at a time, so in that
mode learning and preparation never run together, and an automatic start waits for the run to end.

    GET  /api/learn/status -> {running, phase, jobs, questions, stops, auto, browser_mode, teacher, error}
    POST /api/learn/start  {job_ids, confirmed: true} -> status
    POST /api/learn/answer {id, answer} -> status
    POST /api/learn/stop   {} -> status
"""
from __future__ import annotations

import copy
import logging
import re
import threading
import uuid
from datetime import datetime, timezone
from typing import Any

from kitty.core.apply import attempts, learn
from kitty.db import connect

log = logging.getLogger(__name__)
#: Seconds a teacher's question waits for your answer before it is skipped.
QUESTION_WAIT = 30 * 60
MAX_ANSWER = 2000
_TAGGED = re.compile(r"\[(\d+)\] (.*)", re.S)
_LESSON = re.compile(r"lesson (\d+): the teacher is (finishing|teaching)")
#: learn's attempt result line: "<status> · <cause>[ · <detail>]".
_RESULT = re.compile(r"(\w+) · (\w+)(?: · (.*))?", re.S)


def _error(status: int, message: str):
    from kitty.web_server import APIError
    return APIError(status, message)


def _keys(values: dict, allowed: set[str]) -> None:
    if set(values) - allowed:
        raise _error(400, "Unknown parameter")


def _stamp() -> str:
    return datetime.now(timezone.utc).isoformat()


class LearnController:
    """One learning run at a time, in a background thread that owns no HTTP connection."""

    def __init__(self, app) -> None:
        self.app = app
        self._lock = threading.Lock()
        self._thread: threading.Thread | None = None
        self._stopping = threading.Event()
        self._answers: dict[str, tuple[threading.Event, list[str]]] = {}
        self._waiting: list[int] = []          # learn.auto in dedicated mode: after the run ends
        self._state: dict[str, Any] = {"running": False, "phase": "idle", "jobs": {}, "questions": [],
                                       "error": None, "started_at": None, "finished_at": None}

    @property
    def running(self) -> bool:
        with self._lock:
            return self._state["running"]

    def snapshot(self) -> dict:
        with self._lock:
            state = copy.deepcopy(self._state)
        state["jobs"] = list(state["jobs"].values())
        return state

    def start(self, job_ids: list[int], labels: dict[int, tuple[str, str]]) -> dict:
        settings, config = self.app.settings, copy.deepcopy(self.app.config)
        if settings.demo:
            raise _error(403, "Teaching changes kitty's code, so it is off in the demo")
        try:
            learn.check_checkout()
        except learn.LearnError as exc:
            raise _error(409, str(exc)) from None
        shared = config.apply.browser.mode == "shared"
        automation = getattr(self.app, "automation", None)
        if not shared and automation is not None and automation.snapshot()["running"]:
            raise _error(409, "Stop preparation first: kitty's Firefox takes one session at a time")
        workers = max(1, min(learn.DEFAULT_AGENTS if shared else 1, len(job_ids)))
        with self._lock:
            if self._state["running"]:
                raise _error(409, "Kitty is already learning; stop that run first")
            self._stopping = threading.Event()
            self._answers.clear()
            self._state = {
                "running": True, "phase": "learning", "questions": [], "error": None,
                "started_at": _stamp(), "finished_at": None,
                "jobs": {job_id: {"job_id": job_id, "company": labels.get(job_id, ("", ""))[0],
                                  "title": labels.get(job_id, ("", ""))[1], "state": "waiting",
                                  "line": "", "reason": None, "lessons": 0} for job_id in job_ids},
            }
            self._thread = threading.Thread(target=self._run, args=(settings, config.apply.learn, job_ids, workers),
                                            name="kitty-web-learn", daemon=True)
            self._thread.start()
        return self.snapshot()

    def _run(self, settings, options, job_ids: list[int], workers: int) -> None:
        error = None
        try:
            outcomes = learn.learn_many(settings, options, job_ids, agents=workers, ask_fact=self._ask,
                                        say=self._say, stopping=self._stopping)
            with self._lock:
                for job_id, outcome in outcomes.items():
                    job = self._state["jobs"].get(job_id)
                    if job is not None:
                        job.update(state="ready" if outcome.finished else "stopped", reason=outcome.reason,
                                   lessons=len(outcome.lessons))
        except Exception as exc:  # noqa: BLE001 - the run reports instead of dying silently
            log.exception("learning run failed")
            error = f"Learning stopped unexpectedly ({type(exc).__name__}); see the server log"
        with self._lock:
            stopped = self._stopping.is_set()
            self._state.update(running=False, error=error, questions=[], finished_at=_stamp(),
                               phase="failed" if error else "stopped" if stopped else "finished")

    def _say(self, message: str) -> None:
        tagged = _TAGGED.fullmatch(message.strip())
        if not tagged:
            return
        job_id, text = int(tagged[1]), tagged[2].strip()
        with self._lock:
            job = self._state["jobs"].get(job_id)
            if job is None:
                return
            if text.startswith("attempt "):                 # the state says it; keep the last result
                job["state"] = "filling"
            elif lesson := _LESSON.match(text):
                job["state"], job["lessons"] = lesson[2], int(lesson[1])
            elif (result := _RESULT.fullmatch(text)) and result[2] in attempts.CAUSES:
                label = attempts.CAUSES[result[2]][1]               # "partial · custom_controls · ..." reads
                job["line"] = (f"{label}: {result[3]}" if result[3] else label)[:300]   # as its label
            else:
                job["line"] = text[:300]

    def _ask(self, question: dict) -> str:
        """A teacher's question: wait for your answer here (blank, stop or timeout skips it)."""
        ident = uuid.uuid4().hex[:12]
        answered, answer = threading.Event(), [""]
        with self._lock:
            self._answers[ident] = (answered, answer)
            self._state["questions"].append({
                "id": ident, "job_id": question.get("job"), "question": str(question.get("question", ""))[:500],
                "why": str(question.get("why") or "")[:300] or None,
                "options": [str(option)[:120] for option in question.get("options") or []][:12]})
        waited = 0.0
        while not answered.wait(1.0):
            waited += 1.0
            if self._stopping.is_set() or waited >= QUESTION_WAIT:
                break
        with self._lock:
            self._answers.pop(ident, None)
            self._state["questions"] = [item for item in self._state["questions"] if item["id"] != ident]
        return answer[0]

    def answer(self, ident: str, text: str) -> dict:
        with self._lock:
            pending = self._answers.get(ident)
            if pending is None:
                raise _error(404, "That question is no longer open")
            pending[1][0] = text.strip()
            pending[0].set()
        return self.snapshot()

    def stop(self) -> dict:
        with self._lock:
            self._waiting.clear()
            if self._state["running"]:
                self._stopping.set()
                self._state["phase"] = "stopping"
            for answered, _ in self._answers.values():
                answered.set()
        return self.snapshot()

    def close(self) -> None:
        self.stop()
        thread = self._thread
        if thread is not None:
            thread.join(timeout=5)

    # ------------------------------------------------- learn.auto, from preparation

    def _teachable(self, job_ids: list[int]) -> list[int]:
        conn = connect(self.app.settings.db_path)
        try:
            found = learn.stops(conn)
        finally:
            conn.close()
        return [job_id for job_id in job_ids if job_id in found]

    def _auto_start(self, job_ids: list[int]) -> None:
        try:
            self.start(job_ids, _labels(self.app.settings, job_ids))
        except Exception as exc:  # noqa: BLE001 - shown on the next status poll
            with self._lock:
                if not self._state["running"]:
                    self._state["error"] = str(exc)

    def filled(self, reports) -> None:
        """A preparation run's fills ended: with learn.auto, teach on the stops a lesson can fix."""
        config = self.app.config
        if not config.apply.learn.auto or self.app.settings.demo:
            return
        ids = self._teachable([report.job_id for report in reports if report.status != "ready"])
        if not ids:
            return
        if config.apply.browser.mode == "shared":
            self._auto_start(ids)
        else:
            with self._lock:
                self._waiting = ids

    def finished(self) -> None:
        """The preparation run (and its watching) ended: start what learn.auto left waiting."""
        with self._lock:
            ids, self._waiting = self._waiting, []
        if ids:
            self._auto_start(ids)


def _labels(settings, job_ids: list[int]) -> dict[int, tuple[str, str]]:
    conn = connect(settings.db_path)
    try:
        return _labels_in(conn, job_ids)
    finally:
        conn.close()


def _labels_in(conn, job_ids: list[int]) -> dict[int, tuple[str, str]]:
    if not job_ids:
        return {}
    marks = ",".join("?" * len(job_ids))
    return {row[0]: (row[1], row[2]) for row in conn.execute(
        f"SELECT j.id, c.display_name, j.title FROM jobs j JOIN companies c ON c.id = j.company_id "
        f"WHERE j.id IN ({marks})", job_ids)}


def start(app) -> None:
    app.learning = LearnController(app)
    automation = getattr(app, "automation", None)
    if automation is not None:
        automation.on_filled = app.learning.filled
        automation.on_finished = app.learning.finished


def stop(app) -> None:
    learning = getattr(app, "learning", None)
    if learning is not None:
        learning.close()


def get(app, conn, path: str, query: dict) -> dict | None:
    if path != "/api/learn/status":
        return None
    _keys(query, set())
    options = app.config.apply.learn
    found = learn.stops(conn)
    return {**app.learning.snapshot(),
            "stops": {str(job_id): {"cause": cause, "label": attempts.CAUSES.get(cause, ("", cause))[1]}
                      for job_id, cause in found.items()},
            "auto": options.auto, "browser_mode": app.config.apply.browser.mode,
            "teacher": f"{options.teacher} ({options.model})"}


def post(app, conn, path: str, body: dict) -> dict | None:
    if path == "/api/learn/start":
        _keys(body, {"job_ids", "confirmed"})
        if app.settings.demo:
            raise _error(403, "Teaching changes kitty's code, so it is off in the demo")
        if body.get("confirmed") is not True:
            raise _error(400, "Explicit confirmation is required")
        ids = body.get("job_ids")
        if (not isinstance(ids, list) or not ids or len(ids) > 50
                or any(type(item) is not int or item < 1 for item in ids)):
            raise _error(400, "job_ids must list 1 to 50 job ids")
        ids = list(dict.fromkeys(ids))
        found = learn.stops(conn)
        if any(job_id not in found for job_id in ids):
            raise _error(409, "Teach kitty only after a fill stops where a lesson can help; fill the job first")
        return app.learning.start(ids, _labels_in(conn, ids))
    if path == "/api/learn/answer":
        _keys(body, {"id", "answer"})
        ident, text = body.get("id"), body.get("answer")
        if not isinstance(ident, str) or not isinstance(text, str) or len(text) > MAX_ANSWER:
            raise _error(400, f"Give the question id and an answer of at most {MAX_ANSWER} characters")
        return app.learning.answer(ident, text)
    if path == "/api/learn/stop":
        _keys(body, set())
        return app.learning.stop()
    return None
