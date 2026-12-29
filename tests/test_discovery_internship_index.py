"""kaleb_index (kalebtkim/internships) against a small made-up copy of its files."""

import copy
import json
import os
import time

import httpx
import pytest

from kitty.core import jobs as jobs_core
from kitty.core.discovery import internship_index
from kitty.core.discovery.context import DiscoverContext
from kitty.core.discovery.http import PoliteHttp, RateLimited
from kitty.core.discovery.internship_index import InternshipIndexAdapter
from kitty.core.discovery.pipeline import run_discover
from fakes import FakeHttp

BASE = "https://list.example.invalid/"
META = {
    "stamp": "6b30ccd1",
    "levels": ["High school", "Freshman", "Sophomore", "Junior", "Senior", "Master's", "PhD", "MBA", "Law", "Health professions"],
    "cats": ["Hardware & electrical", "Software"],
    "vocab": {"co": ["Example Chips", "Example Apps"], "src": ["workday", "coawp"], "term": ["Summer 2027", "Fall 2027"]},
    "sets": {"us": {"file": "us-6b30ccd1.json", "rows": 3}},
}
FRESHMAN, SOPHOMORE, JUNIOR, SENIOR = 2, 4, 8, 16
ROWS = [
    # id, co, t, loc, wp, hr, post, dl, lv, ug, cat, term, gpa, src, url
    ("a1", 0, "Software Engineer Intern", "Austin, TX", 1, [31.5, 40.0], 1797811200, "2027-01-26", SOPHOMORE | JUNIOR, 0, 1, [0], 3.0, 0,
     "https://example.wd1.myworkdayjobs.com/Careers/job/Austin/Intern_R1"),
    ("b2", 1, "Backend Engineer Intern", "US | BR | AR", 3, 0, 0, 0, JUNIOR | SENIOR, 0, 1, [], 0, 1, "https://apps.example.invalid/jobs/7"),
    ("c3", 1, "Backend Engineer Intern - Platform", "Dallas, TX", 0, [28.0, 28.0], 0, 0, JUNIOR, 1, 1, [1, 0], 0, 1, "https://apps.example.invalid/jobs/8"),
]
NAMES = ("id", "co", "t", "loc", "wp", "hr", "post", "dl", "lv", "ug", "cat", "term", "gpa", "src", "url")


def _columns(rows=ROWS):
    return {name: [row[at] for row in rows] for at, name in enumerate(NAMES)}


def _http(columns=None):
    return FakeHttp({BASE + "meta.json": copy.deepcopy(META),
                     BASE + "us-6b30ccd1.json": _columns() if columns is None else columns})


def _fetch(workspace, http):
    return InternshipIndexAdapter(DiscoverContext(workspace.config, lambda name: http, {})).fetch(None)


@pytest.fixture(autouse=True)
def options(monkeypatch, workspace):
    monkeypatch.setattr(internship_index, "FEWEST_ROWS", 3)
    options = workspace.config.sources.sources["kaleb_index"].options
    options["address"] = BASE
    return options


def test_the_list_is_read_where_sources_yaml_says_it_is(workspace, options):
    options["address"] = BASE.rstrip("/")
    assert _fetch(workspace, _http()).status == "ok"

    del options["address"]
    http = _http()
    unknown = _fetch(workspace, http)
    assert unknown.status == "error" and "kaleb_index.options.address" in unknown.error and not http.calls


def test_every_row_becomes_a_posting_with_what_the_index_knows(workspace):
    result = _fetch(workspace, _http())

    assert result.status == "ok" and result.stats["rows"] == 3 and result.stats["stamp"] == "6b30ccd1"
    chips, apps, platform = result.jobs
    assert (chips.source, chips.source_job_id, chips.company, chips.title) == ("kaleb_index", "a1", "Example Chips", "Software Engineer Intern")
    assert chips.url == "https://example.wd1.myworkdayjobs.com/Careers/job/Austin/Intern_R1" and chips.location == "Austin, TX"
    assert chips.is_remote is False and chips.season == "Summer 2027" and chips.country == "United States"
    assert chips.posted_at == "2026-12-21T00:00:00Z" and chips.deadline_at == "2027-01-26T00:00:00Z"
    assert chips.raw["salary"] == "$31.50 - $40/hr" and chips.raw["gpa"] == 3.0 and chips.raw["found_on"] == "workday"
    assert chips.raw["years"] == ["Sophomore", "Junior"] and "eligibility_note" not in chips.raw

    # What the index does not know is left out, not guessed.
    assert apps.is_remote is True and apps.posted_at is None and apps.deadline_at is None and apps.season is None
    assert "salary" not in apps.raw and "gpa" not in apps.raw
    assert platform.is_remote is None and platform.raw["salary"] == "$28/hr"
    assert platform.season is None, "two terms name no single season"


def test_only_the_employers_own_page_counts_as_the_place_to_apply(workspace, monkeypatch):
    monkeypatch.setitem(META["vocab"], "src", ["workday", "coawp", "indeed", "ycombinator"])
    login = ("https://account.ycombinator.com/authenticate?continue=https%3A%2F%2Fwww.workatastartup.com%2Fapplication"
             "%3Fsignup_job_id%3D71363&defaults%5BsignUpActive%5D=true")
    rows = [ROWS[0], ROWS[1][:13] + (2, "https://www.indeed.com/viewjob?jk=1"), ROWS[2][:13] + (3, login)]
    employer, indeed, startup = _fetch(workspace, _http(_columns(rows))).jobs
    assert employer.apply_url == employer.url
    assert indeed.apply_url is None and indeed.url == "https://www.indeed.com/viewjob?jk=1"
    # The index links these to a login page; the posting itself is public.
    assert startup.url == "https://www.workatastartup.com/jobs/71363" and startup.apply_url is None


def test_a_job_known_from_indeed_learns_where_to_apply(workspace):
    jobs_core.upsert_job(
        workspace.conn, company="Example Chips", title="Software Engineer Intern - Summer 2027", location="Austin, Texas, US",
        url="https://www.indeed.com/viewjob?jk=1", source="jobspy", source_job_id="1")
    run_discover(workspace.settings, workspace.config, only=["kaleb_index"], http_factory=lambda name: _http())
    [job] = [job for job in jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter()) if job.company_name == "Example Chips"]
    assert job.apply_url == ROWS[0][-1]


def test_postings_for_upper_years_only_carry_a_note(workspace):
    _, apps, platform = _fetch(workspace, _http()).jobs
    assert "juniors or seniors" in apps.raw["eligibility_note"]
    assert "eligibility_note" not in platform.raw, "open to any undergraduate, although it also names juniors"


def test_a_posting_abroad_and_in_the_us_is_a_us_posting(workspace):
    run_discover(workspace.settings, workspace.config, only=["kaleb_index"], http_factory=lambda name: _http())
    stored = {job.title: job for job in jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter(include_closed=True))}
    assert stored["Backend Engineer Intern"].eligibility == "ambiguous"        # "US | BR | AR", juniors or seniors
    assert "juniors or seniors" in stored["Backend Engineer Intern"].eligibility_reason
    assert stored["Software Engineer Intern"].tracks == ["software"]


@pytest.mark.parametrize("broken, said", [
    ({name: values for name, values in _columns().items() if name != "url"}, "url"),
    (_columns() | {"loc": ["Austin, TX"]}, "loc"),
    (_columns(ROWS[:2]), "2 postings"),
    ([], "layout"),
])
def test_a_changed_or_shrunken_file_is_an_error(workspace, broken, said):
    result = _fetch(workspace, _http(broken))
    assert result.status == "error" and result.jobs == [] and said in result.error


def test_an_unreadable_index_closes_nothing_and_says_so(workspace):
    def run(http):
        return run_discover(workspace.settings, workspace.config, only=["kaleb_index"], http_factory=lambda name: http)

    run(_http())
    for _ in range(workspace.config.sources.close_after_missed_runs + 1):
        broken = run(_http(_columns(ROWS[:2])))
    assert broken.sources["kaleb_index"].status == "error"
    assert len(jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter())) == 3

    limited = _fetch(workspace, FakeHttp({BASE + "meta.json": RateLimited("429 from github.com")}))
    assert limited.status == "rate_limited" and "429" in limited.error
    gone = _fetch(workspace, FakeHttp({}))
    assert gone.status == "error" and "404" in gone.error


def test_old_editions_do_not_pile_up_in_the_cache(workspace, tmp_path):
    # Every edition has an address of its own, so nothing would ever write over the last one.
    cache = tmp_path / "cache"

    def run(stamp):
        name = f"us-{stamp}.json"
        meta = META | {"stamp": stamp, "sets": {"us": {"file": name, "rows": 3}}}
        files = {BASE + "meta.json": meta, BASE + name: _columns()}
        client = httpx.Client(transport=httpx.MockTransport(lambda request: httpx.Response(200, text=json.dumps(files[str(request.url)]))))
        run_discover(workspace.settings, workspace.config, only=["kaleb_index"], http_factory=lambda source: PoliteHttp(
            cache, min_interval=0, cache_ttl_minutes=10, client=client))
        return {path for path in cache.rglob("*") if path.is_file()}

    first = run("aaa")
    for path in first:
        os.utime(path, (time.time() - 3600,) * 2)
    assert len(first) == 2 and len(run("bbb")) == 2


def test_a_posting_that_left_the_index_closes_after_the_usual_runs(workspace, monkeypatch):
    monkeypatch.setattr(internship_index, "FEWEST_ROWS", 2)
    run_discover(workspace.settings, workspace.config, only=["kaleb_index"], http_factory=lambda name: _http())
    for _ in range(workspace.config.sources.close_after_missed_runs):
        run_discover(workspace.settings, workspace.config, only=["kaleb_index"], http_factory=lambda name: _http(_columns(ROWS[:2])))
    assert {job.title for job in jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter())} == {"Software Engineer Intern", "Backend Engineer Intern"}
