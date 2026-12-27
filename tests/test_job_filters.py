"""The filters of Jobs over HTTP: which jobs pass, and how many each option would show (server/src/jobs/facts.rs).

The front answers them from the facts kitty.core.job_facts reads, so both run here."""
from __future__ import annotations

from datetime import timedelta

import pytest

from kitty.core import job_facts, jobs
from kitty.dates import now
from kitty.web_server import APIError
from test_web_jobs import app  # noqa: F401 — the front over this workspace

SOON = (now() + timedelta(days=5)).strftime("%B %d, %Y").replace(" 0", " ")
POSTINGS = {
    "chip": ("Chip Design Intern, Summer 2027", "Austin, TX", "Nvidia", f"Verilog and Python. Pay: $40 to $55 per hour. Open to juniors and seniors pursuing a degree. Must be a U.S. citizen. Apply by {SOON}."),
    "web": ("Web Developer Intern, Fall 2027", "Remote", "Example Web", "JavaScript and Python. Pay: $25 per hour. For college sophomores. This is a 12 week internship. We are unable to sponsor visas."),
    "plain": ("Data Intern", "Seattle, WA", "Example Data", "SQL. Pursuing a bachelor's degree. Minimum GPA of 3.5. This is a part-time role."),
    "silent": ("Quiet Intern", "Dallas, TX", "Example Quiet", "Great team."),
}


@pytest.fixture
def ids(workspace):
    made = {}
    for name, (title, place, company, text) in POSTINGS.items():
        job, _ = jobs.upsert_job(workspace.conn, company=company, title=title, url=f"https://example.invalid/{name}", source="manual", source_job_id=name, location=place, jd_text=text)
        made[name] = job.id
    assert job_facts.read(workspace.conn) == len(made)
    return made


def shown(app, ids, **wanted):  # noqa: F811
    found = app.get_json(None, "/api/jobs", {"view": "jobs", "order": "company", **wanted})
    assert found["total"] == len(found["jobs"])
    return {name for name, ident in ids.items() if ident in {job["id"] for job in found["jobs"]}}


@pytest.mark.parametrize("wanted, names", [
    ({}, "chip web plain silent"),
    ({"pay": "30"}, "chip"), ({"pay": "25"}, "chip web"), ({"paid": "1"}, "chip web"),
    ({"season": "Summer 2027"}, "chip"), ({"season": "Summer 2027|Fall 2027"}, "chip web"),
    ({"place": "remote"}, "web"), ({"in": "TX"}, "chip silent"), ({"in": "TX", "paid": "1"}, "chip"),
    ({"skill": "Python"}, "chip web"), ({"skill": "SQL|Verilog/SystemVerilog"}, "chip plain"),
    # A posting that names no year may still want you, unless only those that do are asked for.
    ({"year": "Sophomore"}, "web plain silent"), ({"year": "Senior"}, "chip plain silent"), ({"year": "Senior", "named": "1"}, "chip"),
    ({"due": "week"}, "chip"), ({"due": "has"}, "chip"), ({"due": "rolling"}, ""),
    ({"rule": "citizen"}, "web plain silent"), ({"rule": "visa"}, "chip plain silent"), ({"rule": "citizen|visa"}, "plain silent"), ({"gpa": "3.2"}, "chip web silent"), ({"gpa": "3.6"}, "chip web plain silent"),
    ({"extra": "part"}, "plain"), ({"extra": "part|short"}, "web plain"),
    ({"field": "Software"}, "web"), ({"at": "Nvidia"}, "chip"), ({"at": "Nvidia|Example Data", "search": "data"}, "plain"),
])
def test_a_filter_shows_the_postings_that_say_so(app, ids, wanted, names):  # noqa: F811
    assert shown(app, ids, **wanted) == set(names.split())


@pytest.mark.parametrize("search, names", [
    ("intern verilog", "chip"), ("nvidia summer", "chip"), ("intern -python", "plain silent learning york"), ('"design intern"', "chip"), ("dev intern", "web"), ("swe", ""), ("js", ""), ("tx", "chip silent"),
    ("nyc", "york"), ("ml", "learning"), ("data -\"data intern\"", ""), ("100%", ""), ("(intern)", "chip web plain silent learning york"), ("-", "chip web plain silent learning york"),
])
def test_a_search_finds_every_word_anywhere_and_leaves_out_what_has_a_minus(app, ids, workspace, search, names):  # noqa: F811
    for name, title, place in (("learning", "Machine Learning Intern", "Boston, MA"), ("york", "Html Intern", "New York, NY")):
        made, _ = jobs.upsert_job(workspace.conn, company="Example", title=title, url=f"https://example.invalid/{name}", source="manual", source_job_id=name, location=place)
        ids[name] = made.id
    assert shown(app, ids, search=search) == set(names.split())
    assert {job.id for job in jobs.list_jobs(workspace.conn, jobs.JobFilter(text=search))} == {ids[name] for name in names.split()}, "the commands search the same way"


def test_what_came_in_since_a_moment_can_be_asked_for(app, ids, workspace):  # noqa: F811
    workspace.conn.execute("UPDATE jobs SET first_seen_at = '2026-01-02T00:00:00Z' WHERE id = ?", (ids["chip"],))
    workspace.conn.execute("UPDATE jobs SET first_seen_at = '2026-01-01T00:00:00Z' WHERE id != ?", (ids["chip"],))
    workspace.conn.commit()
    since = lambda moment, **more: app.get_json(None, "/api/jobs/facets", {"view": "jobs", "since": moment, **more})["total"]
    assert (since("2026-01-01T00:00:00Z"), since("2025-12-31T00:00:00Z"), since("2026-01-02T00:00:00Z"), since("2025-12-31T00:00:00Z", skill="Python")) == (1, 4, 0, 2)
    with pytest.raises(APIError):
        since("yesterday")


def test_every_option_says_how_many_it_would_show(app, ids):  # noqa: F811
    counts = app.get_json(None, "/api/jobs/facets", {"view": "jobs"})
    assert counts["total"] == 4
    assert dict(counts["season"]) == {"Summer 2027": 1, "Fall 2027": 1} and dict(counts["in"]) == {"TX": 2, "WA": 1} and counts["skill"][0] == ["Python", 2]
    assert dict(counts["extra"]) == {"part": 1, "short": 1} and dict(counts["at"])["Nvidia"] == 1 and dict(counts["place"]) == {"remote": 1}
    # With a season chosen, the other seasons still say what they would add, everything else only what is left.
    narrowed = app.get_json(None, "/api/jobs/facets", {"view": "jobs", "season": "Summer 2027"})
    assert narrowed["total"] == 1 and dict(narrowed["season"]) == {"Summer 2027": 1, "Fall 2027": 1}
    assert dict(narrowed["in"]) == {"TX": 1} and dict(narrowed["skill"]) == {"Python": 1, "Verilog/SystemVerilog": 1}


def test_a_job_says_its_facts_in_the_list_and_when_opened(app, ids, workspace):  # noqa: F811
    listed, = app.get_json(None, "/api/jobs", {"view": "jobs", "season": "Summer 2027"})["jobs"]
    assert listed["facts"]["pay"] == "$40 to $55 an hour" and listed["facts"]["seasons"] == ["Summer 2027"] and listed["facts"]["flags"] == ["citizen"]
    opened = app.get_json(None, f"/api/jobs/{ids['chip']}", {})
    assert opened["facts"] == job_facts.listed(workspace.conn, [ids["chip"]])[ids["chip"]]
    assert opened["last_seen_at"] == workspace.conn.execute("SELECT last_seen_at FROM jobs WHERE id = ?", (ids["chip"],)).fetchone()[0]
    late, _ = jobs.upsert_job(workspace.conn, company="Late", title="Late Intern", url="https://example.invalid/late", source="manual", source_job_id="late")
    assert app.get_json(None, f"/api/jobs/{late.id}", {})["facts"] is None, "not read yet"
    assert late.id in {job["id"] for job in app.get_json(None, "/api/jobs", {"view": "jobs"})["jobs"]}


def test_the_best_paid_and_the_first_to_close_come_first(app, ids):  # noqa: F811
    order = lambda name: [job["id"] for job in app.get_json(None, "/api/jobs", {"view": "jobs", "order": name})["jobs"]]
    assert order("pay")[:2] == [ids["chip"], ids["web"]] and order("deadline")[0] == ids["chip"]


def test_a_selection_is_what_the_filters_show(app, ids):  # noqa: F811
    assert app.get_json(None, "/api/jobs/selection", {"view": "jobs", "pay": "30"}) == {"ids": [ids["chip"]], "total": 1}


@pytest.mark.parametrize("wanted", [{"place": "moon"}, {"rule": "nice"}, {"extra": "x"}, {"due": "soon"}, {"pay": "much"}, {"year": "Fifth"}, {"gpa": "9"}, {"paid": "yes"}, {"season": "|".join(["a"] * 60)}])
def test_what_no_filter_knows_is_refused(app, ids, wanted):  # noqa: F811
    with pytest.raises(APIError) as refused:
        app.get_json(None, "/api/jobs", {"view": "jobs", **wanted})
    assert refused.value.status == 400
