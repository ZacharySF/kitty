"""Teaching kitty from the web: synthetic jobs and attempts; learn_many is a fake (no teacher, no browser)."""
from __future__ import annotations

import threading
import time
from types import SimpleNamespace

import pytest

from kitty import web_automation, web_learn
from kitty.core import applications, jobs
from kitty.core.apply import learn
from kitty.core.apply.filler import FillReport
from kitty.db import connect
from kitty.web_server import APIError


def _job(conn, n: int) -> int:
    job, _ = jobs.upsert_job(conn, company=f"Synthetic {n}", title="Synthetic internship",
                             url=f"https://boards.greenhouse.io/synthetic/jobs/{n}", source="manual",
                             source_job_id=f"synthetic-learn-{n}")
    return job.id


def _attempt(conn, job_id: int, outcome: str, cause: str) -> None:
    conn.execute(
        "INSERT INTO apply_attempts (job_id, ats_family, started_at, ended_at, duration_ms, stage, outcome, cause,"
        " hide_automation) VALUES (?, 'greenhouse', '2026-11-29T00:00:00Z', '2026-11-29T00:01:00Z', 60000, 'page',"
        " ?, ?, 0)", (job_id, outcome, cause))
    conn.commit()


@pytest.fixture
def app(workspace, monkeypatch):
    monkeypatch.setattr(learn, "check_checkout", lambda: None)
    automation = web_automation.AutomationController(workspace.settings)
    result = SimpleNamespace(settings=workspace.settings, config=workspace.config, automation=automation)
    web_learn.start(result)
    yield result
    web_learn.stop(result)
    automation.close()


@pytest.fixture
def fake_learning(monkeypatch):
    """learn_many that records its call and returns when the test releases it."""
    calls, release = [], threading.Event()

    def learn_many(settings, options, job_ids, *, agents, ask_fact, say, stopping):
        calls.append({"job_ids": job_ids, "agents": agents})
        for job_id in job_ids:
            say(f"[{job_id}] attempt 1: filling")
            say(f"[{job_id}] lesson 1: the teacher is teaching kitty about this stop")
        release.wait(5)
        return {job_id: learn.Outcome(True, "ready for your review and Submit") for job_id in job_ids}

    monkeypatch.setattr(learn, "learn_many", learn_many)
    return calls, release


def _wait(controller):
    controller._thread.join(timeout=5)
    assert not controller._thread.is_alive()


def test_only_stops_a_lesson_can_fix_are_offered(app, workspace):
    conn = workspace.conn
    custom, captcha, now_ready, applied, closed = (_job(conn, n) for n in range(1, 6))
    _attempt(conn, custom, "unsupported", "custom_controls")
    _attempt(conn, captcha, "needs_owner", "captcha")                     # yours, not kitty's
    _attempt(conn, now_ready, "unsupported", "custom_controls")
    _attempt(conn, now_ready, "ready", "ready")                           # a later fill got there
    _attempt(conn, applied, "unsupported", "validation_errors")
    applications.record_application(conn, applied)
    _attempt(conn, closed, "failed", "unknown")
    jobs.close_job(conn, closed)
    conn.commit()

    status = web_learn.get(app, conn, "/api/learn/status", {})

    assert status["stops"] == {str(custom): {"cause": "custom_controls", "label": "Unsupported custom controls"}}
    assert status["running"] is False and status["auto"] is False


def test_teaching_runs_learn_and_reports_each_job(app, workspace, fake_learning):
    calls, release = fake_learning
    job_id = _job(workspace.conn, 1)
    _attempt(workspace.conn, job_id, "unsupported", "custom_controls")

    started = web_learn.post(app, workspace.conn, "/api/learn/start", {"job_ids": [job_id], "confirmed": True})
    assert started["running"] is True and started["jobs"][0]["company"] == "Synthetic 1"
    for _ in range(50):
        if app.learning.snapshot()["jobs"][0]["state"] == "teaching":
            break
        time.sleep(0.05)
    assert app.learning.snapshot()["jobs"][0]["lessons"] == 1
    release.set()
    _wait(app.learning)

    done = app.learning.snapshot()
    assert done["phase"] == "finished" and done["jobs"][0]["state"] == "ready"
    assert calls == [{"job_ids": [job_id], "agents": 1}]                 # dedicated Firefox: one at a time


@pytest.mark.parametrize("body, status", [
    ({"job_ids": [1]}, 400),                                             # no confirmation
    ({"job_ids": [], "confirmed": True}, 400),
    ({"job_ids": ["1"], "confirmed": True}, 400),
])
def test_start_needs_confirmation_and_job_ids(app, workspace, body, status):
    with pytest.raises(APIError) as caught:
        web_learn.post(app, workspace.conn, "/api/learn/start", body)
    assert caught.value.status == status


def test_a_job_without_a_teachable_stop_is_refused(app, workspace):
    job_id = _job(workspace.conn, 1)
    _attempt(workspace.conn, job_id, "needs_owner", "captcha")
    with pytest.raises(APIError) as caught:
        web_learn.post(app, workspace.conn, "/api/learn/start", {"job_ids": [job_id], "confirmed": True})
    assert caught.value.status == 409


def test_dedicated_firefox_never_teaches_and_prepares_at_once(app, workspace, fake_learning):
    _, release = fake_learning
    job_id = _job(workspace.conn, 1)
    _attempt(workspace.conn, job_id, "unsupported", "custom_controls")
    app.automation._state["running"] = True
    with pytest.raises(APIError) as caught:
        web_learn.post(app, workspace.conn, "/api/learn/start", {"job_ids": [job_id], "confirmed": True})
    assert caught.value.status == 409 and "Stop preparation first" in str(caught.value)
    app.automation._state["running"] = False

    web_learn.post(app, workspace.conn, "/api/learn/start", {"job_ids": [job_id], "confirmed": True})
    with pytest.raises(APIError) as caught:
        web_automation.post(app, workspace.conn, "/api/automation/start", {"confirmed": True})
    assert caught.value.status == 409 and "Stop teaching first" in str(caught.value)
    release.set()
    _wait(app.learning)


def test_a_teacher_question_waits_for_your_answer(app):
    answer = {}
    asking = threading.Thread(target=lambda: answer.setdefault("text", app.learning._ask(
        {"job": 7, "question": "Your graduation month?", "why": "the form requires it", "options": ["May", "Dec"]})))
    asking.start()
    for _ in range(50):
        if app.learning.snapshot()["questions"]:
            break
        time.sleep(0.05)
    question = app.learning.snapshot()["questions"][0]
    assert question["job_id"] == 7 and question["options"] == ["May", "Dec"]

    web_learn.post(app, None, "/api/learn/answer", {"id": question["id"], "answer": " May "})
    asking.join(timeout=5)
    assert answer["text"] == "May" and app.learning.snapshot()["questions"] == []


def test_stop_releases_an_open_question_with_no_answer(app):
    answer = {}
    asking = threading.Thread(target=lambda: answer.setdefault("text", app.learning._ask({"job": 7, "question": "?"})))
    asking.start()
    for _ in range(50):
        if app.learning.snapshot()["questions"]:
            break
        time.sleep(0.05)
    web_learn.post(app, None, "/api/learn/stop", {})
    asking.join(timeout=5)
    assert answer["text"] == ""


def _report(job_id: int, status: str = "partial") -> FillReport:
    return FillReport(job_id, "Synthetic", "Synthetic internship", "https://example.invalid/form",
                      "greenhouse", None, [], [], status)


def test_auto_waits_for_dedicated_preparation_to_end(app, workspace, monkeypatch):
    started = []
    monkeypatch.setattr(app.learning, "start", lambda ids, labels: started.append(ids))
    stopped, ready = _job(workspace.conn, 1), _job(workspace.conn, 2)
    _attempt(workspace.conn, stopped, "unsupported", "custom_controls")
    _attempt(workspace.conn, ready, "ready", "ready")

    app.automation.on_filled([_report(stopped), _report(ready, "ready")])
    assert started == []                                                 # learn.auto is off by default

    object.__setattr__(app.config.apply.learn, "auto", True)
    app.automation.on_filled([_report(stopped), _report(ready, "ready")])
    assert started == []                                                 # dedicated: the run still holds Firefox
    app.automation.on_finished()
    assert started == [[stopped]]


def test_auto_starts_at_once_in_your_own_browser(app, workspace, monkeypatch):
    started = []
    monkeypatch.setattr(app.learning, "start", lambda ids, labels: started.append(ids))
    object.__setattr__(app.config.apply.learn, "auto", True)
    object.__setattr__(app.config.apply.browser, "mode", "shared")
    job_id = _job(workspace.conn, 1)
    _attempt(workspace.conn, job_id, "unsupported", "custom_controls")

    app.automation.on_filled([_report(job_id)])
    assert started == [[job_id]]


def test_the_demo_never_teaches(app, workspace):
    object.__setattr__(app.settings, "demo", True)
    with pytest.raises(APIError) as caught:
        web_learn.post(app, workspace.conn, "/api/learn/start", {"job_ids": [1], "confirmed": True})
    assert caught.value.status == 403


def test_learn_many_stops_when_the_caller_says_so(workspace):
    stopping = threading.Event()
    stopping.set()
    outcomes = learn.learn_many(workspace.settings, workspace.config.apply.learn, [1, 2], agents=2,
                                ask_fact=lambda q: "", say=lambda m: None, stopping=stopping,
                                learn_one=lambda *a, **k: pytest.fail("no job starts after a stop"))
    assert all(not outcome.finished for outcome in outcomes.values())
    connect(workspace.settings.db_path).close()


def test_progress_reads_as_cause_labels_not_raw_ids(app, workspace, fake_learning):
    _, release = fake_learning
    job_id = _job(workspace.conn, 1)
    _attempt(workspace.conn, job_id, "unsupported", "custom_controls")
    web_learn.post(app, workspace.conn, "/api/learn/start", {"job_ids": [job_id], "confirmed": True})
    app.learning._say(f"[{job_id}]   unsupported · custom_controls · Availability date")
    assert app.learning.snapshot()["jobs"][0]["line"] == "Unsupported custom controls: Availability date"
    app.learning._say(f"[{job_id}] attempt 2: filling")              # the state shows it; the result stays
    job = app.learning.snapshot()["jobs"][0]
    assert job["state"] == "filling" and job["line"] == "Unsupported custom controls: Availability date"
    release.set()
    _wait(app.learning)
