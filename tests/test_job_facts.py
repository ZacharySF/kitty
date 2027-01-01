"""What the filters in Jobs go by: read from each posting's own words (kitty.core.job_facts)."""
from __future__ import annotations

import json
from datetime import datetime

import pytest

from kitty.core import job_facts, jobs

POSTING = """Firmware Engineering Intern

Requirements
- Currently a sophomore or junior pursuing a bachelor's degree in Computer Engineering
- C++ and Python, minimum GPA of 3.2
- Must be a U.S. citizen and able to obtain a security clearance

This is a 12 week hybrid internship. Pay: $28.50 to $40 per hour, paid every two weeks. Housing stipend provided.
We are unable to sponsor visas. Apply by March 1, 2027.
"""


def job(conn, number=1, title="Firmware Intern, Summer 2027", **extra):
    made, _ = jobs.upsert_job(conn, company="Example Robotics", title=title, url=f"https://example.invalid/{number}", source="manual",
                              source_job_id=str(number), **{"location": "Austin, TX", "posted_at": "2026-12-01T12:00:00Z", **extra})
    return made


def facts(conn, made):
    return job_facts.listed(conn, [made.id]).get(made.id)


def test_a_posting_says_what_the_filters_need(workspace):
    made = job(workspace.conn, jd_text=POSTING)
    assert job_facts.read(workspace.conn) == 1
    assert facts(workspace.conn, made) == {
        "pay": "$28.50 to $40 an hour", "pay_low": 28.5, "pay_high": 40.0, "deadline": "2027-03-01", "seasons": ["Summer 2027"], "place": "hybrid", "states": ["TX"],
        "years": ["Sophomore", "Junior"], "undergrad": False, "who": "Currently a sophomore or junior pursuing a bachelor's degree in Computer Engineering",
        "field": "Hardware & electrical", "skills": ["Python", "C++"], "majors": ["Computer engineering"], "gpa": 3.2, "weeks": 12,
        "flags": ["citizen", "clearance", "housing", "visa_no"],
    }


@pytest.mark.parametrize("today, title, text, wanted", [
    ("2026-12-31", "Firmware Intern, Summer 2027", "", ["Summer 2027"]),
    ("2027-01-01", "Firmware Intern, Summer 2027", "", ["Summer 2027"]),
    ("2027-08-31", "Firmware Intern, Summer 2027", "", ["Summer 2027"]),
    ("2027-09-01", "Firmware Intern, Summer 2027", "", []),
    ("2027-01-01", "2027 Firmware Intern (Spring)", "", ["Spring 2027"]),
    ("2027-06-01", "2027 Firmware Intern (Spring)", "", []),
    ("2027-01-01", "Firmware Intern, Fall 2026", "", []),
    ("2027-12-01", "Firmware Intern, Autumn 2027", "", ["Fall 2027"]),
    # A title whose own term is over: the text may name the next one.
    ("2027-01-01", "Firmware Intern, Summer 2026", "Now hiring for Summer 2027, Fall 2027 and Summer 2027.", ["Summer 2027", "Fall 2027"]),
])
def test_a_season_counts_until_it_is_over(workspace, monkeypatch, today, title, text, wanted):
    monkeypatch.setattr(job_facts, "now", lambda: datetime.fromisoformat(f"{today}T12:00:00+00:00"))
    made = job(workspace.conn, title=title, jd_text=text)
    job_facts.read(workspace.conn)
    assert facts(workspace.conn, made)["seasons"] == wanted


def test_what_a_posting_does_not_say_stays_empty(workspace):
    made = job(workspace.conn, title="Quiet Intern", jd_text="Great team.", location=None)
    job_facts.read(workspace.conn)
    found = facts(workspace.conn, made)
    assert {name for name, value in found.items() if value} == {"field"} and found["field"] == "General / rotational"


def test_it_is_read_once_and_again_when_the_posting_changes(workspace):
    conn = workspace.conn
    made = job(conn, jd_text="Pay: $20 per hour.")
    assert (job_facts.read(conn), job_facts.read(conn)) == (1, 0)
    assert facts(conn, made)["pay"] == "$20 an hour"
    job(conn, jd_text="Pay: $25 per hour. We raised it.")
    assert (job_facts.read(conn), facts(conn, made)["pay"]) == (1, "$25 an hour")
    conn.execute("UPDATE jobs SET is_active = 0")
    conn.execute("UPDATE job_facts SET read_from = 'older rules'")
    assert job_facts.read(conn) == 0, "nobody filters what is closed"


@pytest.mark.parametrize("raw, text, wanted", [
    ({"salary": "$45/hr"}, "", ("$45 an hour", 45, 45)),
    ({"comp": {"hourly_min": 20, "hourly_max": 24.5}}, "Join us.", ("$20 to $24.50 an hour", 20, 24.5)),
    # A list can give every job of a company the same average.
    ({"salary": "$62/hr"}, "The hourly rate for our interns is 20 USD - 71 USD.", ("$20 to $71 an hour", 20, 71)),
    ({"salary": "$41 - $80/hr"}, "The range for this position is $1,635.00 - $3,185.00 biweekly.", ("$818 to $1,592 a week", 20.44, 39.81)),
    ({}, "Pay: $15.25 - $17.31 per hour, weekends.", ("$15.25 to $17.31 an hour", 15.25, 17.31)),
    ({}, "The salary range is $70,000 - $85,000 per year plus benefits.", ("$70,000 to $85,000 a year", 33.65, 40.87)),
    ({}, "A $1,000 signing bonus.", ("", None, None)),
])
def test_pay_is_what_the_text_says_else_what_the_source_reports(workspace, raw, text, wanted):
    made = job(workspace.conn, jd_text=text, raw_json=json.dumps(raw))
    job_facts.read(workspace.conn)
    found = facts(workspace.conn, made)
    assert (found["pay"], found["pay_low"], found["pay_high"]) == wanted


def test_a_deadline_without_a_year_is_the_next_one_after_the_posting(workspace):
    made = job(workspace.conn, jd_text="Applications close on January 15.", posted_at="2026-12-20T00:00:00Z")
    job_facts.read(workspace.conn)
    assert facts(workspace.conn, made)["deadline"] == "2027-01-15"


def test_dollars_in_another_country_are_not_read_as_ours(workspace):
    made = job(workspace.conn, jd_text="Pay: $40 per hour.", country="Singapore", location="Singapore")
    job_facts.read(workspace.conn)
    assert facts(workspace.conn, made)["pay"] == ""


def test_many_are_read_in_turns_newest_first_and_can_be_stopped(workspace, monkeypatch):
    conn = workspace.conn
    made = [job(conn, n, title=f"Intern {n}", jd_text="Python", posted_at=f"2026-12-0{n}T00:00:00Z") for n in range(1, 6)]
    monkeypatch.setattr(job_facts, "AT_ONCE", 2)
    turns = iter([False, False, True])
    assert job_facts.read(conn, stop=lambda: next(turns)) == 4
    assert facts(conn, made[4]) and facts(conn, made[1]) and facts(conn, made[0]) is None


def test_what_comes_in_is_read_with_it(workspace, monkeypatch):
    """A search, a look at a posting's own page and a job added by hand each read what they brought."""
    from kitty import web_jobs
    from kitty.core import refresh
    conn = workspace.conn
    old = job(conn, 1, jd_text="Pay: $20 per hour.")
    added = web_jobs.post(type("App", (), {"config": workspace.config})(), conn, "/api/jobs/add", {"company": "Example", "title": "Added Intern", "url": "https://example.invalid/2", "description": "Pay: $30 per hour."})
    assert {ident: found["pay"] for ident, found in job_facts.listed(conn, [old.id, added["id"]]).items()} == {added["id"]: "$30 an hour"}, "adding one waits for no other"
    monkeypatch.setattr(refresh, "select_jobs", lambda *_, **__: [])
    refresh.refresh_jobs(conn, workspace.config, workspace.settings, pages=object())
    assert job_facts.listed(conn, [old.id])[old.id]["pay"] == "$20 an hour"
