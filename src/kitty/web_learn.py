"""Teach kitty from the web app: `kitty apply learn` on the stops a lesson can fix.

A fill that stops where a lesson can help (kitty.core.apply.learn.stops) gets a "Teach kitty"
button; with `apply.yaml learn.auto` a preparation run's stops start learning by themselves. A
learning run fills each job again in a fresh process and calls the teacher only if that fill stops
too, so a site kitty has already learned costs nothing. Lessons are commits to the kitty checkout
the server runs from, merged only through the full test suite; nothing is ever submitted.

The teacher's questions (facts only you have) wait here for your answer; a blank answer, or none
within QUESTION_WAIT, skips it. Kitty's dedicated Firefox takes one session at a time, so in that
mode learning and preparation never run together, and an automatic start waits for the run to end.

    GET  /api/learn/status -> {running, phase, jobs, questions, waiting, stops, auto, browser_mode,
                               teacher, blocked, learned, history, error}
    POST /api/learn/start  {job_ids, confirmed: true} -> status
    POST /api/learn/answer {id, answer} -> status
    POST /api/learn/stop   {} -> status
    POST /api/learn/auto   {enabled} -> {auto}: apply.yaml learn.auto

`history` is what kitty has learned: the newest runs under data/learn (each job's lessons and how
it ended); `learned` counts every lesson whose code reached the checkout. `blocked` says why
teaching cannot start right now (the demo, no teacher command, not a clean git checkout).
"""
from __future__ import annotations

import copy
import json
import logging
import re
import shutil
import threading
import time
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
#: Runs shown in the history, newest first.
HISTORY = 20
#: Seconds a blocker check (git, PATH) is reused across status polls.
BLOCKER_TTL = 10.0
#: How a run ends when its last lesson never reached the checkout.
_DROPPED = ("the lesson was dropped", "the lesson left uncommitted", "finish mode changes no code")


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
        self._blocker: tuple[float, str | None] | None = None
        self._state: dict[str, Any] = {"running": False, "phase": "idle", "jobs": {}, "questions": [],
                                       "error": None, "started_at": None, "finished_at": None}

    @property
    def running(self) -> bool:
        with self._lock:
            return self._state["running"]

    def snapshot(self) -> dict:
        with self._lock:
            state = copy.deepcopy(self._state)
            state["waiting"] = list(self._waiting)
        state["jobs"] = list(state["jobs"].values())
        return state

    def blocker(self) -> str | None:
        """Why teaching cannot start right now, or None (checked at most every BLOCKER_TTL)."""
        now = time.monotonic()
        if self._blocker is not None and now - self._blocker[0] < BLOCKER_TTL:
            return self._blocker[1]
        problem = None
        teacher = (self.app.config.apply.learn.teacher.split() or [""])[0]
        if self.app.settings.demo:
            problem = "The demo never teaches"
        elif not shutil.which(teacher):
            problem = f"{teacher or 'The teacher'} isn't installed: install it or set learn.teacher in apply.yaml"
        else:
            try:
                learn.check_checkout()
            except learn.LearnError as exc:
                problem = str(exc)[:1].upper() + str(exc)[1:]
        self._blocker = (now, problem)
        return problem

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
        if not shared and automation is not None:
            automation.end_watch()
            if automation.snapshot()["running"]:
                raise _error(409, "Stop preparation first: kitty's Firefox takes one session at a time")
            with self._lock:                 # what learn.auto left for the end of that run comes along
                waiting, self._waiting = self._waiting, []
            job_ids = list(dict.fromkeys([*job_ids, *waiting]))
            labels = {**_labels(settings, waiting), **labels}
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
        if automation is not None:
            automation.drop(job_ids)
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
        if config.apply.browser.mode == "shared":
            if ids:
                self._auto_start(ids)
        else:
            done = {report.job_id for report in reports}
            with self._lock:
                self._waiting = [*(job_id for job_id in self._waiting if job_id not in done), *ids]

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


def history(settings, conn) -> tuple[list[dict], int]:
    """The newest learning runs (HISTORY) and how many lessons reached the checkout in all runs."""
    runs: list[tuple[str, int, dict]] = []
    learned = 0
    for path in (settings.data_dir / "learn").glob("*/*/outcome.json"):
        job, stamp = path.parent.parent.name, path.parent.name
        if not job.isdigit():
            continue
        try:
            outcome = json.loads(path.read_text())
        except (OSError, ValueError):
            continue
        reason = str(outcome.get("reason") or "")
        lessons = [item for item in outcome.get("lessons") or [] if isinstance(item, dict)]
        rows = []
        for index, lesson in enumerate(lessons):
            dropped = index == len(lessons) - 1 and reason.startswith(_DROPPED)
            kept = bool(lesson.get("changes")) and not dropped
            learned += kept
            rows.append({"verdict": str(lesson.get("verdict") or ""), "summary": str(lesson.get("summary") or "")[:400],
                         "learned": kept})
        runs.append((stamp, int(job), {"finished": bool(outcome.get("finished")), "reason": reason[:400],
                                       "lessons": rows}))
    runs.sort(key=lambda run: run[0], reverse=True)
    newest = runs[:HISTORY]
    labels = _labels_in(conn, sorted({job for _, job, _ in newest}))
    return [{"job_id": job, "company": labels.get(job, ("", ""))[0], "title": labels.get(job, ("", ""))[1],
             "at": _when(stamp), **entry} for stamp, job, entry in newest], learned


def _when(stamp: str) -> str | None:
    try:
        return datetime.strptime(stamp, "%Y%m%dT%H%M%S%fZ").replace(tzinfo=timezone.utc).isoformat()
    except ValueError:
        return None


def get(app, conn, path: str, query: dict) -> dict | None:
    if path != "/api/learn/status":
        return None
    _keys(query, set())
    options = app.config.apply.learn
    found = learn.stops(conn)
    names = _labels_in(conn, sorted(found))
    runs, learned = history(app.settings, conn)
    return {**app.learning.snapshot(),
            "stops": {str(job_id): {"cause": cause, "label": attempts.CAUSES.get(cause, ("", cause))[1],
                                    "company": names.get(job_id, ("", ""))[0], "title": names.get(job_id, ("", ""))[1]}
                      for job_id, cause in found.items()},
            "auto": options.auto, "browser_mode": app.config.apply.browser.mode,
            "teacher": f"{options.teacher} ({options.model})", "blocked": app.learning.blocker(),
            "learned": learned, "history": runs}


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
    if path == "/api/learn/auto":
        _keys(body, {"enabled"})
        if type(body.get("enabled")) is not bool:
            raise _error(400, "enabled must be true or false")
        if app.settings.demo:
            raise _error(403, "The demo never teaches")
        from kitty.web_profile import _document, _parse, _save
        doc = _document(app, "apply")
        data = _parse(doc["text"])
        data.setdefault("learn", {})["auto"] = body["enabled"]
        _save(app, "apply", data, doc["version"])
        return {"auto": app.config.apply.learn.auto}
    return None
