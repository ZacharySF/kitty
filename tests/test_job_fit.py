"""The Find table's fit cell and the job detail's Fit tab over HTTP: what each posting asks for against the resumes, and its pay.

Which resume is named and what covers a skill is ``kitty.core.resume.library.fit`` (tests/test_resume_library.py).
"""
from __future__ import annotations

import dataclasses
import json
from types import SimpleNamespace

import pytest

from kitty import web_jobs, web_resume
from kitty.core import jobs, pay
from kitty.core.resume import library
from test_resume_library import VOCABULARY
from test_resume_studio import folder  # noqa: F401 — two resumes and a fact file


def job(conn, title, company="Example Robotics", **extra):
    made, _ = jobs.upsert_job(conn, company=company, title=title, url=f"https://example.invalid/{title.replace(' ', '-')}",
                              source="manual", source_job_id=title, **extra)
    return made


@pytest.fixture
def app(workspace):
    made = SimpleNamespace(settings=workspace.settings, config=dataclasses.replace(workspace.config, resume_terms=VOCABULARY),
                           modules=("applyai", "resume"), live=SimpleNamespace(broadcast=lambda event: None))
    web_resume.start(made)
    yield made
    web_resume.stop(made)


def fit(app, conn, *ids):
    return web_jobs.get(app, conn, "/api/jobs/fit", {"ids": ",".join(map(str, ids))})["jobs"]


def test_listed_pay_reads_the_source_payload_then_the_posting_text(workspace):
    conn = workspace.conn
    listed = job(conn, "Repo Intern", raw_json=json.dumps({"salary": "$45/hr"}))
    cafe = job(conn, "Cafe Intern", raw_json=json.dumps({"comp": {"hourly_min": 20, "hourly_max": 24.5}}))
    hourly = job(conn, "Store Associate", jd_text="Pay: $15.25 - $17.31 per hour, weekends.")
    yearly = job(conn, "Analyst", jd_text="The salary range is $70,000 - $85,000 per year plus benefits.")
    unknown = job(conn, "Quiet Intern", jd_text="Great team.")
    found = pay.listed(conn, [listed.id, cafe.id, hourly.id, yearly.id, unknown.id])
    assert found[listed.id] == {"text": "$45/hr", "hourly": 45.0}
    assert found[cafe.id] == {"text": "$20–$24.50 / hr", "hourly": 24.5}
    assert found[hourly.id] == {"text": "$15.25 - $17.31 per hour", "hourly": 17.31}
    assert found[yearly.id]["text"] == "$70,000 - $85,000 per year"
    assert found[yearly.id]["hourly"] == pytest.approx(85000 / 2080)
    assert found[unknown.id] is None


def test_fit_answers_a_page_of_ids_in_one_request_with_the_pay(app, workspace, folder):  # noqa: F811
    conn = workspace.conn
    library.move(conn, str(folder))
    made, other = job(conn, "Data Intern", jd_text="SQL and Python. $22/hr."), job(conn, "Other Intern", jd_text="Python.")
    first, second = fit(app, conn, made.id, other.id, 99999)
    assert (first["job_id"], second["job_id"]) == (made.id, other.id)  # a missing job is left out
    assert first["skills"] == [{"term": "Python", "covered": "resume"}, {"term": "SQL", "covered": None}]
    assert (first["covered"], first["total"], first["resume"]) == (1, 2, {"id": "first.yaml", "title": "first"})
    assert first["pay"] == {"text": "$22/hr", "hourly": 22.0} and second["pay"] is None
    assert not library.shown_to_rika(conn)  # your own page needs no permission to show your own data


def test_without_the_resumes_module_or_a_resume_fit_lists_what_is_asked(app, workspace):
    made = job(workspace.conn, "Data Intern", jd_text="SQL and Python.")
    no_resume, = fit(app, workspace.conn, made.id)
    off = SimpleNamespace(settings=app.settings, config=app.config, modules=("applyai",))
    assert fit(off, workspace.conn, made.id) == [no_resume]
    assert no_resume["resume"] is None and (no_resume["covered"], no_resume["total"]) == (0, 2)


@pytest.mark.parametrize("query", [{}, {"ids": ""}, {"ids": "1,x"}, {"ids": "0"}, {"ids": ",".join(str(n) for n in range(1, 102))},
                                   {"ids": "1", "extra": "1"}])
def test_fit_refuses_anything_but_a_page_of_ids(app, workspace, query):
    from kitty.web_server import APIError
    with pytest.raises(APIError) as caught:
        web_jobs.get(app, workspace.conn, "/api/jobs/fit", query)
    assert caught.value.status == 400
