"""Resumes and ApplyAI: exported PDFs, the resume that fits a job, and what the saved postings ask for."""
from __future__ import annotations

import contextlib
import dataclasses
import sqlite3
from pathlib import Path

import pytest
import yaml

from kitty.config import ResumeTermsFile
from kitty.core import applications, jobs, resumes
from kitty.core.resume import library, model, studio
from test_resume_studio import folder  # noqa: F401 — two resumes and a fact file

ROOT = Path(__file__).resolve().parents[1]
VOCABULARY = ResumeTermsFile.model_validate(yaml.safe_load((ROOT / "config" / "resume_terms.yaml.example").read_text(encoding="utf-8")))


@pytest.fixture
def desk(folder):  # noqa: F811
    return studio.Studio(folder)


def job(conn, title, company="Example Robotics", text="", **extra):
    made, _ = jobs.upsert_job(conn, company=company, title=title, url=f"https://example.invalid/{title.replace(' ', '-')}", source="manual", source_job_id=title, jd_text=text, **extra)
    return made


def filed(space, version="first.yaml", data=b"%PDF-1.7 one", name="Jordan_Lee_first_Resume.pdf"):
    return library.file(space.conn, space.settings, version, name, data)


# ---- where they are ---------------------------------------------------------------------------------

def test_the_folder_is_in_the_workspace_until_the_person_names_another(workspace, folder):  # noqa: F811
    assert library.home(workspace.conn, workspace.settings) == workspace.settings.root / "resumes" / "sources"
    assert library.move(workspace.conn, str(folder)) == folder
    assert library.home(workspace.conn, workspace.settings) == folder
    assert library.move(workspace.conn, "") is None
    assert library.home(workspace.conn, workspace.settings) == workspace.settings.root / "resumes" / "sources"


@pytest.mark.parametrize("named, message", [("relative/place", "whole path"), ("/nowhere/at/all", "no such folder"), ("{other}", "no resumes")])
def test_a_folder_without_resumes_is_refused(workspace, tmp_path, named, message):
    (tmp_path / "other").mkdir()
    (tmp_path / "other" / "photo.jpg").touch()
    with pytest.raises(model.ResumeError, match=message):
        library.move(workspace.conn, named.format(other=tmp_path / "other"))


def test_an_empty_folder_is_a_place_to_start(workspace, tmp_path):
    (tmp_path / "new").mkdir()
    assert library.move(workspace.conn, str(tmp_path / "new")) == tmp_path / "new"


def test_the_window_with_only_the_resumes_shows_those_of_the_workspace_it_is_told(workspace, tmp_path, folder, monkeypatch):  # noqa: F811
    rika = tmp_path / "rika's own"
    (rika / "data").mkdir(parents=True)
    monkeypatch.setenv(library.OF, str(rika))
    with contextlib.closing(sqlite3.connect(rika / "data" / "apply.db", isolation_level=None)) as theirs:
        theirs.executescript("PRAGMA journal_mode=WAL; CREATE TABLE resume_module(id INTEGER PRIMARY KEY, folder TEXT NOT NULL DEFAULT ''); INSERT INTO resume_module(id) VALUES(1);")
        assert library.home(workspace.conn, workspace.settings) == rika / "resumes" / "sources"
        library.move(theirs, str(folder))
        assert library.home(workspace.conn, workspace.settings) == folder
    assert library.home(workspace.conn, workspace.settings) == folder, "rika! is closed"
    (tmp_path / "mine").mkdir()
    library.move(workspace.conn, str(tmp_path / "mine"))
    assert library.home(workspace.conn, workspace.settings) == tmp_path / "mine"


@pytest.mark.parametrize("database", [None, b"not a database", b""])
def test_a_workspace_that_cannot_be_read_still_has_a_folder(workspace, tmp_path, monkeypatch, database):
    (tmp_path / "old" / "data").mkdir(parents=True)
    if database is not None:
        (tmp_path / "old" / "data" / "apply.db").write_bytes(database)
    monkeypatch.setenv(library.OF, str(tmp_path / "old"))
    assert library.home(workspace.conn, workspace.settings) == tmp_path / "old" / "resumes" / "sources"


def test_rika_may_not_read_them_until_told(workspace):
    assert library.shown_to_rika(workspace.conn) is False
    library.show_to_rika(workspace.conn, True)
    assert library.shown_to_rika(workspace.conn) is True


# ---- exported PDFs ------------------------------------------------------------------------------------

def test_an_exported_pdf_is_filed_under_the_title_with_the_name_an_employer_sees(workspace):
    made = resumes.get_resume(workspace.conn, filed(workspace))
    assert (made.label, Path(made.file_path).name, Path(made.file_path).read_bytes()) == ("first", "Jordan_Lee_first_Resume.pdf", b"%PDF-1.7 one")
    assert Path(made.file_path).is_relative_to(workspace.settings.data_dir / "approved_resumes")
    assert filed(workspace) == made.id and len(resumes.list_resumes(workspace.conn)) == 1  # the same bytes again


def test_a_new_export_reaches_jobs_that_were_not_applied_to(workspace):
    first = filed(workspace)
    open_job = job(workspace.conn, "Firmware Intern")
    jobs.set_resume(workspace.conn, open_job.id, first)
    second = filed(workspace, data=b"%PDF-1.7 two")
    assert second == first and Path(resumes.get_resume(workspace.conn, second).file_path).read_bytes() == b"%PDF-1.7 two"
    assert jobs.get_job(workspace.conn, open_job.id).resume_id == second


def test_what_was_sent_stays_as_it_was(workspace):
    conn, first = workspace.conn, filed(workspace)
    sent, waiting = job(conn, "Sent"), job(conn, "Waiting")
    for one in (sent, waiting):
        jobs.set_resume(conn, one.id, first)
    applications.record_application(conn, sent.id, resume_id=first)
    library.use_for(conn, workspace.config, "embedded", first)
    second = filed(workspace, data=b"%PDF-1.7 two")
    assert second != first and resumes.get_resume_by_label(conn, "first").id == second
    kept = resumes.get_resume(conn, first)
    assert not kept.active and kept.label.startswith("first · until ") and Path(kept.file_path).read_bytes() == b"%PDF-1.7 one"
    assert applications.get_application_for_job(conn, sent.id).resume_id == first and jobs.get_job(conn, sent.id).resume_id == first
    assert jobs.get_job(conn, waiting.id).resume_id == second
    assert {one["name"]: one["resume"] for one in library.tracks(conn, workspace.config)}["embedded"] == second
    assert library.outcomes(conn) == {"first.yaml": {"sent": 1, "answered": 0}}


def test_a_file_registered_by_hand_under_the_same_name_is_not_lost(workspace, tmp_path):
    theirs = tmp_path / "mine.pdf"
    theirs.write_bytes(b"%PDF-1.4 mine")
    old = resumes.add_resume(workspace.conn, "first", theirs)
    new = filed(workspace)
    assert new != old.id and resumes.get_resume(workspace.conn, old.id).file_hash == old.file_hash and theirs.read_bytes() == b"%PDF-1.4 mine"


def test_answers_are_counted_for_every_export_of_a_resume(workspace):
    conn = workspace.conn
    for n, status in enumerate(("applied", "oa", "interview", "rejected")):
        sent = applications.record_application(conn, job(conn, f"Role {n}").id, resume_id=filed(workspace, data=b"%%PDF-1.7 %d" % n))
        if status != "applied":
            applications.set_status(conn, sent.id, status)
    assert library.outcomes(conn) == {"first.yaml": {"sent": 4, "answered": 2}}


# ---- jobs ------------------------------------------------------------------------------------------------

def test_a_job_is_held_against_every_resume_and_the_best_is_named(workspace, desk):
    conn = workspace.conn
    made = job(conn, "Firmware Intern", company="Python Robotics", text="Python Robotics wants C, Python, LoRa and an RTOS.")
    desk.do("second.yaml", {"do": "insert", "at": ["second.yaml", "sections"], "index": 2, "value": {"title": "Skills", "groups": [{"label": "All", "items": ["RTOS", "Python", "C"]}]}})
    report, = library.fit(conn, desk, VOCABULARY, [made.id, 99999])
    assert report["resume"] == {"id": "second.yaml", "title": "second"} and report["covered"] == report["total"] >= 2
    assert {skill["covered"] for skill in report["skills"]} == {"resume"}


@pytest.mark.parametrize("title, company, expected", [("Second Shift Intern", "Acme", "second.yaml"), ("Intern", "Harbor Buoys", "first.yaml"), ("First Mate", "Acme", "first.yaml")])
def test_between_equals_the_one_named_like_the_job_or_its_company_wins(workspace, desk, title, company, expected):
    made = job(workspace.conn, title, company=company, text="C and SQL.")  # both show C, neither shows SQL
    assert library.fit(workspace.conn, desk, VOCABULARY, [made.id])[0]["resume"]["id"] == expected


def test_a_skill_only_the_facts_show_counts_and_says_so(workspace, desk):
    made = job(workspace.conn, "Data Intern", text="Python for dashboards, and SQL.")
    report, = library.fit(workspace.conn, desk, VOCABULARY, [made.id])
    assert {skill["term"]: skill["covered"] for skill in report["skills"]} == {"Python": "resume", "SQL": None} and report["resume"]["id"] == "first.yaml"
    only_second = library.fit(workspace.conn, desk, VOCABULARY, [made.id], among=["second.yaml"])[0]
    assert {skill["term"]: skill["covered"] for skill in only_second["skills"]}["Python"] == "fact"  # the paper clock is not on that one


def test_the_copy_made_for_a_job_is_the_one_it_is_held_against(workspace, desk):
    made = job(workspace.conn, "Clock: Intern / 2027", company="Acme, Inc.", text="Python and C.")
    copy = library.copy_for(workspace.conn, desk, made.id, "second.yaml")
    assert copy == "Acme_Inc_Clock_Intern_2027.yaml" and desk.open(copy)["doc"]["about"] == "Acme, Inc., Clock: Intern / 2027"
    assert library.fit(workspace.conn, desk, VOCABULARY, [made.id])[0]["resume"]["id"] == copy
    assert library.copy_for(workspace.conn, desk, made.id, "first.yaml") == copy  # one copy for each job


@pytest.mark.parametrize("text", ["", "   "])
def test_a_job_without_a_description_says_so(workspace, desk, text):
    report, = library.fit(workspace.conn, desk, VOCABULARY, [job(workspace.conn, "Mystery", text=text).id])
    assert report["total"] == 0 and "description" in report["error"]


def test_without_a_resume_a_job_still_lists_what_it_asks_for(workspace):
    report, = library.fit(workspace.conn, None, VOCABULARY, [job(workspace.conn, "Data Intern", text="Python and SQL").id])
    assert report["resume"] is None and report["covered"] == 0 and report["total"] == 2


def test_what_the_saved_postings_of_a_track_ask_for(workspace, desk):
    conn = workspace.conn
    for n, text in enumerate(("Python and SQL", "Python and Linux", "Python")):
        job(conn, f"Role {n}", text=text, tracks=["software"])
    asked = library.demand(conn, VOCABULARY, "software")
    assert asked["postings"] == 3 and [(one["term"], one["postings"]) for one in asked["terms"]][:1] == [("Python", 3)]
    stands = {one["name"]: (one["state"], one["postings"]) for one in library.stands(desk, "first.yaml", VOCABULARY, asked)}
    assert stands["Python"] == ("shown", 3) and stands["SQL"] == ("gap", 1)


def test_only_the_newest_postings_are_counted(workspace, monkeypatch):
    monkeypatch.setattr(library, "NEWEST", 2)
    for n, text in enumerate(("SQL", "Python", "Python")):
        job(workspace.conn, f"Role {n}", text=text, tracks=["software"], posted_at=f"2026-0{n + 1}-01")
    job(workspace.conn, "Closed door", text="", tracks=["software"], posted_at="2026-09-01")
    assert library.demand(workspace.conn, VOCABULARY, "software") == {"track": "software", "postings": 2, "terms": [{"term": "Python", "postings": 2}]}


def test_the_old_workshops_edited_documents_become_files_once(workspace):
    conn, root = workspace.conn, workspace.settings.root
    row = "INSERT INTO workshop_docs(id,title,format,source,assets,entrypoint,engine,revision,kind,created_at,updated_at) VALUES(?,?,?,?,'{}',?,?,?,'master','2026','2026')"
    conn.execute(row, ("a", "My: resume", "latex", "\\documentclass{article}", "resume.tex", "tectonic", 3))
    conn.execute(row, ("b", "Untouched", "html", "<p>template</p>", "resume.html", "chromium", 1))
    assert [path.relative_to(root).as_posix() for path in library.rescue(conn, workspace.settings)] == ["resumes/old-workshop/My resume/resume.tex"]
    assert (root / "resumes/old-workshop/My resume/resume.tex").read_text() == "\\documentclass{article}"
    assert library.rescue(conn, workspace.settings) == []


def test_every_table_it_needs_is_there(workspace):
    assert dataclasses.is_dataclass(workspace) and workspace.conn.execute("SELECT count(*) FROM resume_copies").fetchone()[0] == 0
