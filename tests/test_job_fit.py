"""What each posting asks for against the resumes, over HTTP, for the job that is open in Jobs.

Which resume is named and what covers a skill is ``kitty.core.resume.library.fit`` (tests/test_resume_library.py).
"""
from __future__ import annotations

import dataclasses
import json
from types import SimpleNamespace

import pytest

from kitty import web_jobs, web_resume
from kitty.core import jobs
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


def test_fit_answers_a_page_of_ids_in_one_request(app, workspace, folder):  # noqa: F811
    conn = workspace.conn
    library.move(conn, str(folder))
    made, other = job(conn, "Data Intern", jd_text="SQL and Python. $22/hr."), job(conn, "Other Intern", jd_text="Python.")
    first, second = fit(app, conn, made.id, other.id, 99999)
    assert (first["job_id"], second["job_id"]) == (made.id, other.id)  # a missing job is left out
    assert first["skills"] == [{"term": "Python", "covered": "resume"}, {"term": "SQL", "covered": None}]
    assert (first["covered"], first["total"], first["resume"]) == (1, 2, {"id": "first.yaml", "title": "first"})
    assert "pay" not in first, "what a posting says is among its facts"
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
