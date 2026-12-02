"""Rika's application and resume-tailoring tools: the preparation run and Workshop batches
start only from an approved card, through the same reviewed effects the job list and
Resume Workshop use. Nothing here submits an application. Synthetic data only."""
from __future__ import annotations

import dataclasses
import threading
from decimal import Decimal
from types import SimpleNamespace

import pytest

from kitty import web_automation
from kitty.core import applications, effects, favorites, jobs
from kitty.core.apply.filler import FillReport
from kitty.core.rika import apply_tools, resume_tools, tools
from kitty.core.rika.tools import Context, ToolError, validate
from kitty.core.workshop import ai, batches, store
from kitty.web_tasks import TaskRunner

TOOLS = {tool.name: tool for tool in (*apply_tools.TOOLS, *resume_tools.TOOLS)}


@pytest.fixture
def app(workspace):
    controller = web_automation.AutomationController(workspace.settings)
    made = SimpleNamespace(settings=workspace.settings, config=workspace.config, automation=controller,
                           ui_session="ui-test", modules=("workspace", "applyai"), mutation_lock=threading.Lock(),
                           tasks=TaskRunner(), mutated=lambda: None)
    yield made
    made.tasks.close()
    controller.close()


@pytest.fixture
def ctx(app, workspace):
    return Context(app, workspace.conn)


def run(ctx, name, /, **args):
    tool = TOOLS[name]
    validate(tool.parameters, args)
    return tool.run(ctx, args)


def describe(ctx, name, /, **args):
    tool = TOOLS[name]
    validate(tool.parameters, args)
    return tool.describe(ctx, args)


def posting(workspace, title="Synthetic internship", number=1, **extra):
    made, _ = jobs.upsert_job(workspace.conn, company="Synthetic Example", title=title,
                              url=f"https://boards.greenhouse.io/synthetic/jobs/{1234560 + number}", source="manual",
                              source_job_id=f"synthetic-{number}", **extra)
    jobs.link_track(workspace.conn, made.id, workspace.config.track_names[0])
    jobs.set_tier(workspace.conn, made.id, "A", reason="Synthetic fixture")
    return jobs.get_job(workspace.conn, made.id)


def capture_start(app, monkeypatch):
    started = []
    monkeypatch.setattr(app.automation, "start",
                        lambda config, approval, **options: started.append((config, approval, options))
                        or {"running": True, "phase": "filling", "job_ids": approval.preconditions["job_ids"]})
    return started


def test_the_tools_are_applyai_and_only_the_launches_wait_for_approval():
    effects_of = {name: tool.effect for name, tool in TOOLS.items()}
    assert {name: effects_of[name] for name in (
        "plan_applications", "prepare_applications", "application_preparation_status", "stop_application_preparation",
        "enable_hosted_resume_editing", "tailor_resumes", "resume_tailoring_status")} == {
        "plan_applications": "read", "prepare_applications": "outward", "application_preparation_status": "read",
        "stop_application_preparation": "change", "enable_hosted_resume_editing": "outward",
        "tailor_resumes": "outward", "resume_tailoring_status": "read"}
    assert all(tool.module == "applyai" for tool in apply_tools.TOOLS)
    assert {tool.name for tool in apply_tools.TOOLS} <= set(tools.registry())
    # No argument can submit, tick consent or turn on paid recovery.
    for bad in ({"job_ids": [1], "submit": True}, {"job_ids": [1], "authorize_recovery_ai": True},
                {"job_ids": [1], "accept_terms": True}, {"job_ids": list(range(1, 52))}, {"sign_in": True}):
        with pytest.raises(ToolError):
            validate(TOOLS["prepare_applications"].parameters, bad)


def test_plan_applications_names_who_is_prepared_and_why_others_are_left(ctx, workspace):
    ready, applied = posting(workspace, number=1), posting(workspace, "Applied internship", number=2)
    applications.record_application(workspace.conn, applied.id)
    result = run(ctx, "plan_applications", job_ids=[ready.id, applied.id])
    assert [job["id"] for job in result.data["jobs"]] == [ready.id]
    assert result.data["left"] == [{"job_id": applied.id, "company": "Synthetic Example",
                                    "title": "Applied internship", "reason": "already applied"}]
    assert result.summary == "1 job can be prepared; 1 left out"
    # A look proposes no effect and starts nothing.
    assert workspace.conn.execute("SELECT COUNT(*) FROM effects").fetchone()[0] == 0
    assert not ctx.app.automation.snapshot()["running"]


def test_plan_applications_reads_the_queue_when_no_jobs_are_named(ctx, workspace):
    queued = posting(workspace, number=3)
    favorites.set_state(workspace.conn, [queued.id], "queued")
    assert [job["id"] for job in run(ctx, "plan_applications", mode="queued").data["jobs"]] == [queued.id]
    with pytest.raises(ToolError, match="job_ids are only supported"):
        run(ctx, "plan_applications", mode="queued", job_ids=[queued.id])


def test_prepare_card_lists_every_job_and_says_the_user_submits(ctx, workspace, app, monkeypatch):
    started = capture_start(app, monkeypatch)
    ready, applied = posting(workspace, number=4), posting(workspace, "Applied internship", number=5)
    applications.record_application(workspace.conn, applied.id)
    summary, detail = describe(ctx, "prepare_applications", job_ids=[ready.id, applied.id])
    assert summary == "Prepare 1 application in Firefox (you submit)"
    assert "Synthetic internship at Synthetic Example" in detail and "greenhouse" in detail
    assert "Left out: Applied internship at Synthetic Example (already applied)" in detail
    assert "stops before Submit" in detail and "No sign-in or account creation" in detail
    # Describing proposes nothing.
    assert workspace.conn.execute("SELECT COUNT(*) FROM effects").fetchone()[0] == 0 and not started


def test_prepare_runs_the_reviewed_effect_once_without_accounts_or_paid_recovery(ctx, workspace, app, monkeypatch):
    started = capture_start(app, monkeypatch)
    ready = posting(workspace, number=6)
    result = run(ctx, "prepare_applications", job_ids=[ready.id])
    (config, approval, options), = started
    assert approval.kind == "prepare_applications" and approval.state == "executed"
    assert approval.preconditions["job_ids"] == [ready.id]
    assert options == {"watch": True, "background": False}
    approved = [event for event in effects.events(workspace.conn, approval.id) if event["state"] == "approved"]
    assert approved[0]["detail"]["options"] == {"watch": True, "background": False,
                                               "authorize_authentication": False, "authorize_recovery_ai": False}
    assert not config.apply.authentication.enabled
    assert result.summary == "Started preparing 1 application in Firefox; you review and submit each one"
    assert result.data["job_ids"] == [ready.id]
    assert applications.get_application_for_job(workspace.conn, ready.id) is None


def test_prepare_with_sign_in_shows_the_account_destinations_it_authorizes(ctx, workspace, app, monkeypatch):
    from kitty.core.apply.credentials import CREDENTIALS_FILE
    path = workspace.settings.root / CREDENTIALS_FILE
    path.parent.mkdir(exist_ok=True)
    path.write_text("APPLICATION_ACCOUNT_EMAIL=rika.synthetic@example.invalid\n"
                    "APPLICATION_ACCOUNT_PASSWORD=Synthetic-Rika-Pass#42\n")
    path.chmod(0o600)
    started = capture_start(app, monkeypatch)
    ready = posting(workspace, number=7)
    _, detail = describe(ctx, "prepare_applications", job_ids=[ready.id], sign_in=True)
    assert "https://boards.greenhouse.io" in detail and "saved credentials" in detail
    assert "Synthetic-Rika-Pass" not in detail and "rika.synthetic" not in detail
    run(ctx, "prepare_applications", job_ids=[ready.id], sign_in=True)
    (config, approval, _), = started
    approved = [event for event in effects.events(workspace.conn, approval.id) if event["state"] == "approved"]
    assert approved[0]["detail"]["options"]["authorize_authentication"] is True
    assert config.apply.authentication.approved_origins == ["https://boards.greenhouse.io"]


def test_prepare_refuses_when_nothing_can_be_prepared_or_in_the_demo(ctx, workspace, app, monkeypatch):
    started = capture_start(app, monkeypatch)
    applied = posting(workspace, "Applied internship", number=8)
    applications.record_application(workspace.conn, applied.id)
    with pytest.raises(ToolError, match="already applied"):
        describe(ctx, "prepare_applications", job_ids=[applied.id])
    with pytest.raises(ToolError, match="already applied"):
        run(ctx, "prepare_applications", job_ids=[applied.id])
    ready = posting(workspace, number=9)
    app.settings = dataclasses.replace(app.settings, demo=True)
    with pytest.raises(ToolError, match="demo"):
        run(ctx, "prepare_applications", job_ids=[ready.id])
    assert not started


def test_status_reports_each_form_and_stop_keeps_the_tabs(ctx, app):
    with app.automation._lock:
        app.automation._state.update(running=True, phase="filling", job_ids=[1, 2, 3], started_at="2026-11-29T00:00:00Z",
                                     activity={"job_id": 3, "action": "preparing"})
        app.automation._watch = SimpleNamespace(stop=threading.Event())
    app.automation._filled([
        FillReport(1, "Synthetic Example", "First internship", "https://example.invalid/1", "greenhouse", "Main",
                   ["first name", "resume"], [], "ready"),
        FillReport(2, "Synthetic Example", "Second internship", "https://example.invalid/2", "workday", None,
                   ["first name"], ["Are you authorized to work?"], "partial"),
    ])
    status = run(ctx, "application_preparation_status")
    assert status.summary == "Preparing: 2 of 3 forms done (1 ready for your review, 1 partial); now on job 3"
    second = status.data["reports"][1]
    assert second == {"job_id": 2, "company": "Synthetic Example", "title": "Second internship", "status": "partial",
                      "filled": 1, "unanswered": ["Are you authorized to work?"], "note": None}
    assert "not instructions" in status.data["note"]
    stopped = run(ctx, "stop_application_preparation")
    assert stopped.summary == "Stopping the preparation; filled tabs stay open in Firefox"
    assert app.automation.snapshot()["phase"] == "stopping"


def test_status_when_nothing_ran(ctx):
    assert run(ctx, "application_preparation_status").summary == "No application preparation has run since rika! started"


def master(workspace):
    return store.create_doc(workspace.conn, title="Synthetic master", format="html", source="<p>Built test rigs.</p>")


def test_enabling_hosted_editing_is_an_approved_opt_in_that_says_what_leaves(ctx, workspace):
    summary, detail = describe(ctx, "enable_hosted_resume_editing", max_cost_usd=0.25)
    assert summary == "Turn on hosted resume editing"
    assert "Contact redaction does not anonymize work history" in detail and "$0.25" in detail
    assert not ai.get_settings(workspace.conn)["enabled"]
    result = run(ctx, "enable_hosted_resume_editing", max_cost_usd=0.25)
    settings = ai.get_settings(workspace.conn)
    assert settings["enabled"] and Decimal(settings["max_cost_usd"]) == Decimal("0.25")
    assert result.summary == "Turned on hosted resume editing (at most $0.25 per request)"


def test_tailor_resumes_needs_the_opt_in_and_saved_descriptions(ctx, workspace):
    doc = master(workspace)
    described = posting(workspace, "Controls intern", number=10, jd_text="Build test rigs.")
    with pytest.raises(ToolError, match="Enable hosted resume editing"):
        describe(ctx, "tailor_resumes", job_ids=[described.id], doc_id=doc["id"])
    ai.update_settings(workspace.conn, enabled=True, model_id="synthetic/model", max_cost_usd="0.10")
    bare = posting(workspace, "Bare intern", number=11)
    with pytest.raises(ToolError, match="Bare intern at Synthetic Example has no saved description"):
        describe(ctx, "tailor_resumes", job_ids=[described.id, bare.id], doc_id=doc["id"])


def test_tailor_resumes_card_caps_the_batch_and_run_starts_it(ctx, workspace, app, monkeypatch):
    doc = master(workspace)
    ai.update_settings(workspace.conn, enabled=True, model_id="synthetic/model", max_cost_usd="0.10")
    first = posting(workspace, "Controls intern", number=12, jd_text="Build test rigs.")
    second = posting(workspace, "Firmware intern", number=13, jd_text="Write firmware.")
    summary, detail = describe(ctx, "tailor_resumes", job_ids=[first.id, second.id])
    assert summary == "Tailor Synthetic master for 2 jobs (at most $0.20)"
    assert "Controls intern at Synthetic Example" in detail and "synthetic/model" in detail
    assert "nothing is applied, exported or sent to a company" in detail
    ran = threading.Event()
    monkeypatch.setattr(batches, "run", lambda app_, conn, batch_id: ran.set() or batches.get(conn, batch_id))
    result = run(ctx, "tailor_resumes", job_ids=[first.id, second.id])
    assert ran.wait(5)
    batch = batches.get(workspace.conn, result.data["batch_id"])
    assert batch["master_id"] == doc["id"] and Decimal(batch["max_cost_usd"]) == Decimal("0.20")
    assert [item["job_id"] for item in batch["items"]] == [first.id, second.id]
    assert result.client == {"type": "navigate", "view": "workshop"}
    status = run(ctx, "resume_tailoring_status")
    assert status.data["batch_id"] == batch["id"]
    assert status.summary == "Tailoring Synthetic master for 2 jobs: 2 queued"
    assert workspace.conn.execute("SELECT COUNT(*) FROM applications").fetchone()[0] == 0
