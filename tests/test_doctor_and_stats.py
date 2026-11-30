"""doctor checks, resume registration and the weekly/report numbers."""

import json
import os
import stat
import sys
from pathlib import Path

import pytest

from kitty.core import applications as applications_core
from kitty.core import doctor as doctor_core
from kitty.core import jobs as jobs_core
from kitty.core import resumes as resumes_core
from kitty.core import stats as stats_core
from kitty.settings import Settings


def test_doctor_passes_on_a_fresh_workspace(workspace):
    checks = doctor_core.run_all(workspace.settings, workspace.conn)
    assert doctor_core.failures(checks) == []
    names = [check.name for check in checks]
    assert "database" in names and "config/tracks.yaml" in names


def test_doctor_fails_when_the_database_is_missing(tmp_path, workspace):
    settings = Settings.load(root=workspace.settings.root, db_path=tmp_path / "nope.db")
    failures = doctor_core.failures(doctor_core.check_database(settings))
    assert len(failures) == 1
    assert "kitty init" in failures[0].fix


def test_doctor_never_prints_a_key_value(workspace, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-secret-value")
    checks = doctor_core.check_keys(Settings.load(root=workspace.settings.root))
    line = next(check for check in checks if check.name == "key/ANTHROPIC")
    assert line.detail == "set (env)"
    assert "secret" not in str(checks)


def _triage_provider(workspace, provider):
    workspace.settings.config_path("triage.yaml").write_text(f"provider: {provider}\n", encoding="utf-8")


@pytest.mark.parametrize(("provider", "key", "other"), [("anthropic", "ANTHROPIC", "OPENROUTER"),
                                                        ("openrouter", "OPENROUTER", "ANTHROPIC")])
def test_doctor_reports_the_key_the_configured_triage_provider_needs(workspace, monkeypatch, provider, key, other):
    for name in ("ANTHROPIC_API_KEY", "OPENROUTER_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    _triage_provider(workspace, provider)
    checks = {check.name: check for check in doctor_core.check_keys(workspace.settings)}
    assert f"key/{other}" not in checks and "triage/omp" not in checks and "key/USAJOBS" in checks
    assert checks[f"key/{key}"].warning and f"provider: {provider}" in checks[f"key/{key}"].detail
    assert f"kitty keys set {key}" in checks[f"key/{key}"].fix


#: A stand-in for omp: logs its argv, answers `omp models --json` with models.json next to it.
FAKE_OMP = """\
import json, os, sys
folder = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(folder, "argv.jsonl"), "a") as log:
    log.write(json.dumps(sys.argv[1:]) + "\\n")
if sys.argv[1:] == ["models", "--json"]:
    print(open(os.path.join(folder, "models.json")).read())
"""


@pytest.fixture
def omp_on_path(tmp_path, monkeypatch):
    folder = tmp_path / "omp-bin"
    folder.mkdir()
    script = folder / "omp"
    script.write_text(f"#!{sys.executable}\n" + FAKE_OMP)
    script.chmod(script.stat().st_mode | stat.S_IXUSR)
    monkeypatch.setenv("PATH", str(folder) + os.pathsep + os.environ.get("PATH", ""))
    return folder


@pytest.mark.parametrize(("listed", "ok"), [(["anthropic/claude-haiku-5-5", "openai-codex/gpt-6"], True),
                                           (["openai-codex/gpt-6"], False)])
def test_doctor_checks_omps_claude_sign_in_without_sending_a_request(workspace, omp_on_path, listed, ok):
    (omp_on_path / "models.json").write_text(json.dumps({"models": [
        {"selector": selector, "name": selector} for selector in listed]}))
    _triage_provider(workspace, "omp")
    checks = {check.name: check for check in doctor_core.check_keys(workspace.settings)}
    assert "key/ANTHROPIC" not in checks and "key/OPENROUTER" not in checks
    check = checks["triage/omp"]
    assert check.ok and check.warning is (not ok)
    assert ("1 Claude model" in check.detail) if ok else ("sign in" in check.fix)
    argv = [json.loads(line) for line in (omp_on_path / "argv.jsonl").read_text().splitlines()]
    assert argv == [["models", "--json"]]                       # never the gateway: nothing is sent


def test_doctor_says_how_to_get_omp_when_triage_needs_it(workspace, monkeypatch, tmp_path):
    monkeypatch.setenv("PATH", str(tmp_path / "nothing"))
    _triage_provider(workspace, "omp")
    check = next(check for check in doctor_core.check_keys(workspace.settings) if check.name == "triage/omp")
    assert check.ok and check.warning and "not found" in check.detail and "install omp" in check.fix


def test_resume_registration_hashes_the_file_and_notices_edits(workspace, tmp_path):
    path = tmp_path / "quant.txt"
    path.write_text("resume v1", encoding="utf-8")
    resume = resumes_core.add_resume(
        workspace.conn, "quant", path, description="probability and C++",
        default_tracks=["quant"],
    )
    assert resume.file_hash == resumes_core.file_hash(path)
    assert resumes_core.check_files(workspace.conn) == []

    path.write_text("resume v2", encoding="utf-8")
    problems = resumes_core.check_files(workspace.conn)
    assert problems and "changed" in problems[0][1]

    Path(path).unlink()
    assert "missing" in resumes_core.check_files(workspace.conn)[0][1]


def test_doctor_warns_about_a_track_whose_resume_is_not_registered(workspace):
    warnings = doctor_core.check_tracks(workspace.conn)
    assert {check.name for check in warnings} >= {"track/quant", "track/gpu"}
    assert all(check.ok and check.warning for check in warnings)


def _applied(workspace, company, track, resume_id=None, status="applied"):
    job, _ = jobs_core.upsert_job(
        workspace.conn, company=company, title="Intern",
        url=f"https://example.invalid/{company}", location="Remote", tracks=[track],
    )
    application = applications_core.record_application(
        workspace.conn, job.id, track=track, resume_id=resume_id
    )
    if status != "applied":
        applications_core.set_status(workspace.conn, application.id, status)
    return application


def test_weekly_progress_counts_this_week_against_the_target(workspace):
    workspace.conn.execute("UPDATE tracks SET weekly_target = 5 WHERE name = 'quant'")
    _applied(workspace, "A Co", "quant")
    _applied(workspace, "B Co", "quant")
    _applied(workspace, "C Co", "gpu")

    progress = {item.track: item for item in stats_core.weekly_progress(workspace.conn)}
    assert progress["quant"].applied_this_week == 2
    assert progress["quant"].weekly_target == 5
    assert progress["quant"].remaining == 3
    assert progress["cpu"].applied_this_week == 0
    assert stats_core.weekly_total(workspace.conn) == 3


def test_response_rate_by_resume_and_track(workspace, tmp_path):
    path = tmp_path / "quant.txt"
    path.write_text("x", encoding="utf-8")
    resume = resumes_core.add_resume(workspace.conn, "quant", path)

    _applied(workspace, "A Co", "quant", resume.id, status="oa")
    _applied(workspace, "B Co", "quant", resume.id, status="rejected")
    _applied(workspace, "C Co", "quant", resume.id)

    by_resume = {row.key: row for row in stats_core.response_rate_by_resume(workspace.conn)}
    assert by_resume["quant"].applications == 3
    assert by_resume["quant"].responses == 2
    assert by_resume["quant"].advanced == 1
    assert by_resume["quant"].open_count == 2

    by_track = {row.key: row for row in stats_core.response_rate_by_track(workspace.conn)}
    assert by_track["quant"].applications == 3
    by_source = {row.key: row for row in stats_core.response_rate_by_source(workspace.conn)}
    assert by_source["manual"].applications == 3
