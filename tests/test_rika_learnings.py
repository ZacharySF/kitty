"""Rika's career memory (kitty.core.rika.learnings): synthetic postings, facts and answers only."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from kitty.config import ResumeTerm, ResumeTermGroup, ResumeTermsFile
from kitty.core.resume import studio
from kitty.core.rika import learnings
from test_resume_studio import folder  # noqa: F401 — two resumes and a fact file

VOCABULARY = ResumeTermsFile(groups=[ResumeTermGroup(name="software", terms=[
    ResumeTerm(term="Python", aliases=["python"]),
    ResumeTerm(term="Kubernetes", aliases=["kubernetes", "k8s"]),
    ResumeTerm(term="SQL", aliases=["sql"]),
    ResumeTerm(term="Rust", aliases=["rust"]),
])])


def _stamp(days_ago: float = 0) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=days_ago)).isoformat(timespec="seconds")


def _company(conn, name="Synthetic Labs"):
    norm = name.lower().replace(" ", "")
    conn.execute("INSERT OR IGNORE INTO companies(norm_name,display_name,created_at,updated_at) VALUES(?,?,'t','t')",
                 (norm, name))
    return conn.execute("SELECT id FROM companies WHERE norm_name=?", (norm,)).fetchone()[0]


def _job(conn, key, jd, *, state="new", favorite=False, applied=None, season=None, remote=None, title="Engineer",
         company="Synthetic Labs", days_ago=1):
    when = _stamp(days_ago)
    conn.execute(
        "INSERT INTO jobs(company_id,title,url,dedupe_key,jd_text,queue_state,favorited_at,season,is_remote,"
        "first_seen_at,last_seen_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (_company(conn, company), title, f"https://example.test/{key}", key, jd, state, when if favorite else None,
         season, remote, when, when, when, when))
    job_id = conn.execute("SELECT id FROM jobs WHERE dedupe_key=?", (key,)).fetchone()[0]
    if applied:
        conn.execute("INSERT INTO applications(job_id,status,applied_at,last_activity_at,created_at,updated_at)"
                     " VALUES(?,?,?,?,?,?)", (job_id, applied, when, when, when, when))
    return job_id


def _by_key(conn, kind):
    return {item["key"]: item for item in learnings.learnings(conn) if item["kind"] == kind}


@pytest.fixture
def jobs(workspace):
    c = workspace.conn
    return {
        "applied": _job(c, "a", "We use Python and SQL daily.", state="applied", applied="interview",
                        season="Summer 2027", remote=1),
        "queued": _job(c, "b", "Python services on Kubernetes.", state="queued", season="Summer 2027", remote=1),
        "favorite": _job(c, "c", "Python scripting.", favorite=True),
        "skipped": _job(c, "d", "Rust and SQL systems.", state="skipped"),
        "unseen": _job(c, "e", "Rust firmware.", title="Firmware intern"),
    }


@pytest.fixture
def desk(folder):  # noqa: F811
    return studio.Studio(folder)


def test_refresh_weights_skills_by_what_the_user_did(workspace, jobs, desk):
    c, bank = workspace.conn, desk.folder.parent / "bank.yaml"
    bank.write_text(bank.read_text().replace("source: photos", "source: SQL dump").replace(
        "  clock:", "  ledger: {what: Ledger, facts: {n: {fact: Ran SQL reports, source: said, confidential: true}}}\n  clock:"))
    assert learnings.refresh(c, VOCABULARY, desk) is True
    skills = _by_key(c, "posting_skill")
    assert list(skills)[0] == "Python"
    assert skills["Python"]["detail"]["postings"] == 3
    assert set(skills["Python"]["evidence"]) == {jobs["applied"], jobs["queued"], jobs["favorite"]}
    assert skills["Python"]["detail"]["fact"] is True
    assert skills["Kubernetes"]["detail"] == {**skills["Kubernetes"]["detail"], "postings": 1, "fact": False}
    # Applied (with an interview) outweighs one skipped posting; a confidential fact backs nothing.
    assert skills["SQL"]["detail"]["against"] == 1 and skills["SQL"]["detail"]["fact"] is False
    assert skills["Python"]["weight"] > skills["SQL"]["weight"] > 0
    # Rust is only in a skipped posting and one never acted on.
    assert "Rust" not in skills
    patterns = _by_key(c, "posting_pattern")
    assert patterns["season:summer 2027"]["detail"]["postings"] == 2
    assert "remote" in patterns


def test_refresh_is_signature_gated_and_follows_job_state(workspace, jobs):
    c = workspace.conn
    assert learnings.refresh(c, VOCABULARY) is True
    assert learnings.refresh(c, VOCABULARY) is False
    c.execute("UPDATE jobs SET favorited_at=? WHERE id=?", (_stamp(), jobs["unseen"]))
    assert learnings.refresh(c, VOCABULARY) is True
    assert "Rust" in _by_key(c, "posting_skill")


def test_forgotten_learnings_never_come_back(workspace, jobs):
    c = workspace.conn
    learnings.refresh(c, VOCABULARY)
    python = _by_key(c, "posting_skill")["Python"]
    assert learnings.forget(c, python["id"]) == python["id"]
    assert "Python" not in _by_key(c, "posting_skill")
    _job(c, "f", "More Python.", state="applied", applied="applied")
    assert learnings.refresh(c, VOCABULARY) is True
    assert "Python" not in _by_key(c, "posting_skill")
    assert "Python" not in learnings.summary_for_prompt(c, vocabulary=VOCABULARY)
    with pytest.raises(LookupError):
        learnings.forget(c, python["id"])
    with pytest.raises(LookupError):
        learnings.pin(c, python["id"], True)


def test_pins_survive_their_evidence_and_lead_the_summary(workspace, jobs):
    c = workspace.conn
    learnings.refresh(c, VOCABULARY)
    kubernetes = _by_key(c, "posting_skill")["Kubernetes"]
    assert learnings.pin(c, kubernetes["id"], True)["pinned"] is True
    with pytest.raises(ValueError):
        learnings.pin(c, kubernetes["id"], "yes")
    assert learnings.learnings(c)[0]["key"] == "Kubernetes"
    c.execute("UPDATE jobs SET queue_state='new' WHERE id=?", (jobs["queued"],))
    learnings.refresh(c, VOCABULARY)
    assert "Kubernetes" in _by_key(c, "posting_skill")
    summary = learnings.summary_for_prompt(c, vocabulary=VOCABULARY)
    assert summary.index("Kubernetes") < summary.index("Python")
    learnings.pin(c, kubernetes["id"], False)
    learnings.refresh(c, VOCABULARY)
    assert "Kubernetes" in _by_key(c, "posting_skill")  # unchanged inputs: no refresh ran
    c.execute("UPDATE jobs SET updated_at=? WHERE id=?", (_stamp(), jobs["applied"]))
    learnings.refresh(c, VOCABULARY)
    assert "Kubernetes" not in _by_key(c, "posting_skill")


def test_notes_are_validated_capped_and_forgetting_one_deletes_it(workspace):
    c = workspace.conn
    note = learnings.add_note(c, "  Prefer   roles near Austin ")
    assert note["kind"] == "note" and note["text"] == "Prefer roles near Austin"
    for bad in ("", "   ", "x" * (learnings.NOTE_MAX + 1), "a\x00b", 7, None):
        with pytest.raises(ValueError):
            learnings.add_note(c, bad)
    with pytest.raises(ValueError):
        learnings.add_note(c, "prefer roles near austin")
    assert "Prefer roles near Austin" in learnings.summary_for_prompt(c)
    learnings.forget(c, note["id"])
    assert c.execute("SELECT count(*) FROM rika_learnings").fetchone()[0] == 0
    for index in range(learnings.NOTES_MAX):
        learnings.add_note(c, f"Note {index}")
    with pytest.raises(ValueError):
        learnings.add_note(c, "One too many")


def test_summary_for_a_job_names_what_it_asks_for(workspace, jobs, desk):
    c = workspace.conn
    target = _job(c, "g", "Kubernetes and Python required.")
    learnings.refresh(c, VOCABULARY, desk)
    summary = learnings.summary_for_prompt(c, job_id=target, vocabulary=VOCABULARY)
    assert "not applicant facts" in summary
    line = next(line for line in summary.splitlines() if line.startswith("- This posting"))
    assert "Kubernetes" in line and "Python" in line and "SQL" not in line
    assert "Python (3 postings; confirmed fact)" in summary and "Kubernetes (no confirmed fact)" in line
    private = learnings.summary_for_prompt(c, job_id=target, vocabulary=VOCABULARY, facts=False)
    assert "Python (3 postings)" in private and "confirmed fact)" not in private
    assert len(summary) <= learnings.SUMMARY_CHARS
    assert learnings.summary_for_prompt(workspace.conn, job_id=10**9, vocabulary=VOCABULARY)  # unknown job: general


def test_empty_memory_summarises_to_nothing(workspace):
    learnings.refresh(workspace.conn, VOCABULARY)
    assert learnings.summary_for_prompt(workspace.conn) == ""


def test_inactive_applyai_leaves_posting_memory_alone(workspace, jobs):
    assert learnings.refresh(workspace.conn, VOCABULARY, modules=("workspace",)) is False
    assert learnings.learnings(workspace.conn) == []


# Resume edits and facts -------------------------------------------------------------------

def _answered(conn, why, used):
    return conn.execute("INSERT INTO resume_answers(why,used,created_at) VALUES(?,?,'t')", (why, int(used))).lastrowid


def test_what_was_done_with_suggestions_becomes_edit_habits_by_reason(workspace):
    c = workspace.conn
    answers = [_answered(c, why, used) for why, used in (
        ("Lead with the result", True), ("Drop the article", False), ("lead with  the result", True), ("Lead with the result", False))]
    assert learnings.refresh(c, VOCABULARY) is True
    edits = _by_key(c, "resume_edit")
    lead, article = edits[learnings.edit_key("Lead with the result")], edits[learnings.edit_key("Drop the article")]
    assert (lead["text"], lead["detail"], lead["evidence"]) == ("Lead with the result", {"accepted": 2, "rejected": 1}, [answers[3], answers[2], answers[0]])
    assert (article["detail"], article["evidence"]) == ({"accepted": 0, "rejected": 1}, [answers[1]])
    summary = learnings.summary_for_prompt(c)
    assert "accepts: “Lead with the result” (2 accepted, 1 rejected)" in summary and "rejects: “Drop the article”" in summary


def test_a_forgotten_reason_stays_forgotten_when_it_is_answered_again(workspace):
    c = workspace.conn
    _answered(c, "Drop the article", False)
    learnings.refresh(c, VOCABULARY)
    learnings.forget(c, _by_key(c, "resume_edit")[learnings.edit_key("Drop the article")]["id"])
    _answered(c, "drop the article", True)
    assert learnings.refresh(c, VOCABULARY) is True and _by_key(c, "resume_edit") == {}


def test_a_new_fact_counts_at_the_next_refresh_and_nothing_else_does(workspace, jobs, desk):
    c, bank = workspace.conn, desk.folder.parent / "bank.yaml"
    learnings.refresh(c, VOCABULARY, desk)
    assert _by_key(c, "posting_skill")["Kubernetes"]["detail"]["fact"] is False
    desk.suggest("first.yaml", "s0.e0.b0", "Built the pressure sensor board", "Shorter")
    assert learnings.refresh(c, VOCABULARY, desk) is False  # a suggestion is not a fact
    bank.write_text(bank.read_text().replace("Slept 59 seconds a minute", "Ran it on Kubernetes"))
    assert learnings.refresh(c, VOCABULARY, desk) is True
    assert _by_key(c, "posting_skill")["Kubernetes"]["detail"]["fact"] is True


@pytest.mark.parametrize("named", ["bank: ../bank.yaml", 'bank: "../bank.yaml"  # mine', "bank: ../missing.yaml", "bank: ../broken.yaml", ""])
def test_the_fact_file_may_be_quoted_missing_broken_or_not_named(workspace, jobs, folder, named):  # noqa: F811
    (folder.parent / "broken.yaml").write_text("entries: [")
    common = folder / "common.yaml"
    common.write_text(common.read_text().replace("bank: ../bank.yaml", named))
    learnings.refresh(workspace.conn, VOCABULARY, studio.Studio(folder))
    assert _by_key(workspace.conn, "posting_skill")["Python"]["detail"]["fact"] is ("/bank.yaml" in named)


def test_refreshing_again_reads_no_resume(workspace, jobs, desk, monkeypatch):
    from kitty.core.resume import model
    learnings.refresh(workspace.conn, VOCABULARY, desk)
    monkeypatch.setattr(model, "read_yaml", lambda *_: pytest.fail("parsed a file to find that nothing changed"))
    monkeypatch.setattr(model, "load", lambda *_: pytest.fail("parsed a resume to find that nothing changed"))
    assert learnings.refresh(workspace.conn, VOCABULARY, desk) is False
