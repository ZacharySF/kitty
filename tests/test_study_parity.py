"""The study routes answered by rika-server (server/src/study) against `kitty.core.study`:
one scenario run through the front and through the Python core on two copies of the same
workspace, at the same clock readings. Every answer, the rows left behind and the content
events recorded must be the same (random ids aside)."""
from __future__ import annotations

import json
import re
import shutil
from contextlib import closing
from datetime import datetime, timedelta, timezone

from terminal_support import front_site

from kitty.core import record_events, study
from kitty.db import connect

UTC = timezone.utc
BASE = datetime(2026, 10, 14, 9, 0, tzinfo=UTC)
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
TABLES = ("study_timer", "study_sessions", "study_requests", "study_subjects")


class Masked:
    """Random ids by order of first appearance, so two runs compare."""

    def __init__(self):
        self.seen: dict[str, str] = {}

    def __call__(self, value):
        if isinstance(value, dict):
            return {key: self(item) for key, item in value.items()}
        if isinstance(value, list):
            return [self(item) for item in value]
        if isinstance(value, str):
            return UUID.sub(lambda found: self.seen.setdefault(found[0], f"uuid-{len(self.seen)}"), value)
        return value


def rows(db_path, mask):
    with closing(connect(db_path)) as conn:
        dump = {table: [dict(row) for row in conn.execute(f"SELECT * FROM {table} ORDER BY 1")] for table in TABLES}
        for request in dump["study_requests"]:
            request["response_json"] = json.loads(request["response_json"])
        for row in dump["study_sessions"] + dump["study_timer"]:
            row["segments_json"] = json.loads(row["segments_json"])
        events = [tuple(row) for row in conn.execute("SELECT section,entity,entity_id,action,route FROM record_events ORDER BY seq")]
    return mask(json.loads(json.dumps(dump))), events


class Front:
    """The front on one workspace, restarted when the clock reading changes."""

    def __init__(self, settings):
        self.settings, self.now, self.context, self.site = settings, None, None, None

    def __call__(self, path, body, now):
        if now != self.now:
            self.close()
            self.context = front_site(self.settings, {"KITTY_TEST_NOW": now.isoformat()})
            self.site, self.now = self.context.__enter__(), now
        return self.site.request(path, body)

    def close(self):
        if self.context is not None:
            self.context.__exit__(None, None, None)
            self.context = None


class Reference:
    """The same routes on `kitty.core.study`, and the events `WebApplication.mutate` recorded."""

    def __init__(self, db_path):
        self.conn = connect(db_path)
        self.events = []

    def __call__(self, path, body, now):
        conn = self.conn
        try:
            if body is None:
                answer = {"subjects": study.subjects(conn)} if path.endswith("/subjects") else study.timer_state(conn, now=now)
            else:
                answer = study.save_subject(conn, body) if path.endswith("/subjects") else study.timer_command(conn, body, now=now)
                event = record_events.classify(path, body, answer, conn)
                if event is not None:
                    self.events.append((*event, path))
        except study.StudyConflict as refused:
            return 409, {"error": str(refused)}
        except ValueError as refused:
            return 400, {"error": str(refused)}
        return 200, json.loads(json.dumps(answer))


SUBJECTS, TIMER = "/api/study/subjects", "/api/study/timer"


def scenario(call):
    """Every study route, with the refusals between: returns each (status, answer) in order."""
    answers = []

    def do(path, body=None, now=BASE, expect=200):
        status, answer = call(path, body, now)
        assert status == expect, (path, body, answer)
        answers.append((path, status, answer))
        return answer

    chem = do(SUBJECTS, {"name": "  Chemistry ", "color": "#aAbBcC"})["item"]
    art = do(SUBJECTS, {"name": "Art \u00e9\u4e16"})["item"]
    chem = do(SUBJECTS, {"id": chem["id"], "revision": chem["revision"], "color": "#010203"})["item"]
    do(SUBJECTS, {"id": chem["id"], "revision": 1, "name": "stale"}, expect=409)
    for body in ({"name": ""}, {"name": "x", "color": "red"}, {"name": "x", "extra": 1}, {"id": 999, "revision": 1, "name": "x"},
                 {"action": "delete"}, {"action": "archive", "name": "x"}, {"name": 7}, {"id": True, "name": "x"}):
        do(SUBJECTS, body, expect=400)
    do(SUBJECTS)

    # The timer: a focus with a pause, the break, and what a late window observes.
    revision = do(TIMER)["timer"]["revision"]
    do(TIMER, {"action": "dance", "revision": revision, "request_id": "bad-3"}, expect=400)
    do(TIMER, {"action": "stop", "revision": revision + 1, "request_id": "bad-4"}, expect=409)
    start = {"action": "start", "revision": revision, "request_id": "start-1", "subject_id": chem["id"], "timezone": "America/New_York",
             "notes": " focus \u00e9 "}
    for wrong in ({"subject_id": 999}, {"timezone": "Mars/Base"}, {"guide": {}}, {"notes": 7}, {"request_id": ""}):
        do(TIMER, {**start, "request_id": f"bad-{sorted(wrong)}", **wrong}, expect=400)
    started = do(TIMER, start)["timer"]
    do(TIMER, start, now=BASE + timedelta(seconds=40))  # the same request again: the first answer
    do(TIMER, {**start, "notes": "other"}, now=BASE + timedelta(seconds=40), expect=409)
    do(TIMER, {"action": "start", "revision": started["revision"], "request_id": "start-2"}, now=BASE + timedelta(seconds=40), expect=409)
    seen = BASE + timedelta(seconds=305, milliseconds=250)
    focus = do(TIMER, now=seen)["timer"]
    paused_at = seen + timedelta(seconds=600, milliseconds=100)
    paused = do(TIMER, {"action": "pause", "revision": focus["revision"], "request_id": "pause-1"}, now=paused_at)["timer"]
    do(TIMER, {"action": "pause", "revision": paused["revision"], "request_id": "pause-2"}, now=paused_at, expect=409)
    resumed_at = paused_at + timedelta(minutes=3)
    do(TIMER, {"action": "resume", "revision": paused["revision"], "request_id": "resume-1"}, now=resumed_at)
    later = resumed_at + timedelta(minutes=20)
    observed = do(TIMER, now=later)  # the focus ended unobserved: one session, the break begins now
    skipped = do(TIMER, {"action": "skip_break", "revision": observed["timer"]["revision"], "request_id": "skip-1"}, now=later)["timer"]
    stopped = do(TIMER, {"action": "stop", "revision": skipped["revision"], "request_id": "stop-1"}, now=later)["timer"]
    do(TIMER, {"action": "skip_break", "revision": stopped["revision"], "request_id": "skip-2"}, now=later, expect=409)
    do(TIMER, {"action": "start", "revision": stopped["revision"], "request_id": "start-3", "subject_id": None}, now=later)
    do(SUBJECTS, {"id": art["id"], "revision": art["revision"], "action": "delete"}, now=later)
    do(SUBJECTS, now=later)
    return answers


def test_the_front_answers_study_as_the_python_core_does(workspace, tmp_path):
    workspace.conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    workspace.conn.close()
    copy = tmp_path / "reference.db"
    shutil.copy(workspace.settings.db_path, copy)

    reference, front = Reference(copy), Front(workspace.settings)
    try:
        expected = scenario(reference)
        answered = scenario(front)
    finally:
        front.close()
        reference.conn.close()
    left, right = Masked(), Masked()
    assert len(answered) == len(expected)
    for (path, status, answer), (_, wanted_status, wanted) in zip(answered, expected, strict=True):
        assert (status, left(answer)) == (wanted_status, right(wanted)), path
    stored, events = rows(workspace.settings.db_path, left)
    reference_rows, _ = rows(copy, right)
    assert stored == reference_rows
    assert [session["duration_seconds"] for session in stored["study_sessions"]] == [1500]
    assert left([list(event) for event in events]) == right([list(event) for event in reference.events])
    assert ("study", "subject", "1", "create", "/api/study/subjects") in events


def test_a_request_python_answered_replays_through_the_front(workspace):
    """The request fingerprint is the same in both, so an upgrade does not turn a retry into a conflict."""
    conn = workspace.conn
    revision = study.timer_state(conn, now=BASE)["timer"]["revision"]
    body = {"action": "start", "revision": revision, "request_id": "before-upgrade", "notes": "caf\u00e9 \u4e16 \"quoted\"", "timezone": "UTC"}
    first = json.loads(json.dumps(study.timer_command(conn, body, now=BASE)))
    conn.close()
    with front_site(workspace.settings, {"KITTY_TEST_NOW": (BASE + timedelta(minutes=1)).isoformat()}) as site:
        assert site.request("/api/study/timer", body) == (200, first)
        assert site.request("/api/study/timer", {**body, "notes": "changed"})[0] == 409
        # Settings stay with the worker, behind the front.
        status, state = site.request("/api/study/timer")
        status, saved = site.request("/api/study/settings", {"revision": state["settings"]["revision"], "focus_seconds": 600})
        assert status == 200 and saved["settings"]["focus_seconds"] == 600
        assert site.request("/api/study/subjects?subject=1")[0] == 400
        # What to study is Cram's: the pages, plans and records Study had of its own are gone.
        for gone in ("projects", "targets", "tasks", "exams", "plan", "generate-plan", "guide", "returns", "sessions"):
            assert site.request(f"/api/study/{gone}", {"title": "x"})[0] == 404, gone
        assert site.request("/api/study")[0] == 404
