"""The discover pipeline end to end, with fake adapters instead of the network."""

import sqlite3

import pytest

from kitty.config import WatchlistCompany
from kitty.core import jobs as jobs_core
from kitty.core import sources as sources_core
from kitty.core.discovery import pipeline
from kitty.core.discovery.base import AdapterResult, NormalizedJob
from kitty.core.discovery.pipeline import CompanyResolver, run_discover
from kitty.core.discovery.report import build_report
from kitty.db import connect


def _job(source, sid, title="Software Engineer Intern", **extra):
    fields = dict(source=source, source_job_id=sid, company="Acme", title=title,
                  url=f"https://acme.example/jobs/{sid}", location="Austin, TX")
    fields.update(extra)
    return NormalizedJob(**fields)


def _adapter(name, result):
    """An adapter class that returns a fixed result (or raises it)."""
    class Fixed:
        def __init__(self, ctx):
            pass

        def fetch(self, since):
            if isinstance(result, Exception):
                raise result
            return result
    Fixed.name = name
    return Fixed


def _run(workspace, adapters):
    return run_discover(workspace.settings, workspace.config, adapters=adapters,
                        only=list(adapters), http_factory=lambda name: None)


def _another_program(workspace):
    """A second connection that saves something, giving up at once when the database is held."""
    other = sqlite3.connect(workspace.settings.db_path, isolation_level=None, timeout=0)
    other.execute("CREATE TABLE another_program (saved INTEGER)")

    def save():
        try:
            other.execute("INSERT INTO another_program VALUES (1)")
        except sqlite3.OperationalError:
            return False
        return True
    return save


def _want_another_term(workspace):
    """From now on every track wants a term that no stored job is for."""
    workspace.conn.execute("UPDATE jobs SET season = 'Summer 2027'")
    for track in workspace.config.tracks.tracks:
        track.eligibility_rules.seasons = ["Fall 2030"]


def test_a_save_from_another_program_does_not_stop_the_run(workspace, monkeypatch):
    # The run read, someone else saved, the run wanted to write: SQLite refuses that at once,
    # whatever the timeout, unless the run had asked for the right to write before reading.
    save, read = _another_program(workspace), pipeline._known_job_id

    def read_then_someone_saves(*args):
        found = read(*args)
        save()
        return found

    monkeypatch.setattr(pipeline, "_known_job_id", read_then_someone_saves)
    result = _run(workspace, {"greenhouse": _adapter("greenhouse", AdapterResult(
        [_job("greenhouse", str(n), title=f"Software Engineer Intern {n}") for n in range(3)], "ok"))})
    assert result.sources["greenhouse"].new == 3


def test_other_programs_can_save_while_a_long_list_is_stored(workspace, monkeypatch):
    save, saved = _another_program(workspace), []
    monkeypatch.setattr(pipeline, "SAVE_SECONDS", 0)
    monkeypatch.setattr(pipeline.time, "sleep", lambda seconds: saved.append(save()))
    result = _run(workspace, {"greenhouse": _adapter("greenhouse", AdapterResult(
        [_job("greenhouse", str(n), title=f"Software Engineer Intern {n}") for n in range(4)], "ok"))})
    assert result.sources["greenhouse"].new == 4 and saved == [True] * 3


def test_a_posting_stored_by_another_program_meanwhile_is_not_stored_twice(workspace, monkeypatch):
    url = "https://jobs.lever.co/acme/2"

    def someone_adds_the_second_posting(seconds):
        other = connect(workspace.settings.db_path)
        jobs_core.upsert_job(other, company="Acme Inc. Careers", title="SWE Intern", url=url, location=None, source="manual")
        other.close()

    monkeypatch.setattr(pipeline, "SAVE_SECONDS", 0)
    monkeypatch.setattr(pipeline.time, "sleep", someone_adds_the_second_posting)
    result = _run(workspace, {"greenhouse": _adapter("greenhouse", AdapterResult(
        [_job("greenhouse", "1"), _job("greenhouse", "2", title="Backend Engineer Intern", url=url)], "ok"))})
    assert (result.sources["greenhouse"].new, result.sources["greenhouse"].merged) == (1, 1)


def test_a_quick_run_judges_only_its_own_jobs_again(workspace):
    _run(workspace, {name: _adapter(name, AdapterResult([_job(name, f"{name}-1", title=f"{name} Software Engineer Intern")], "ok"))
                     for name in ("greenhouse", "lever")})
    _want_another_term(workspace)
    lever = {"lever": _adapter("lever", AdapterResult([], "error", "down"))}
    quick = run_discover(workspace.settings, workspace.config, adapters=lever, only=["lever"], quick=True, http_factory=lambda name: None)
    assert quick.rejudged == 1
    assert _run(workspace, lever).rejudged == 1                          # any other run judges every stored job


def _titles(workspace):
    return sorted(job.title for job in jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter()))


_ASHBY = "https://jobs.ashbyhq.com/acme/43855947-3a85-4d1c-8b8e-e0c0ddcaf183"
_LEVER = "https://jobs.lever.co/acme/8f06f221-8777-4a4d-b035-0b93db5f4a01"
_WORKDAY = "https://acme.wd5.myworkdayjobs.com/External/job/Austin/Intern_R1"


@pytest.mark.parametrize("one, other", [
    (f"{_ASHBY}/application?embed=true", f"{_ASHBY}/application"),
    (f"{_ASHBY}/application?embed=true", _ASHBY),
    (f"{_LEVER}/apply", _LEVER),
    ("https://acme.wd5.myworkdayjobs.com/en-US/External/job/Austin/Intern_R1", _WORKDAY),
    ("https://acme.wd5.myworkdayjobs.com/external/job/Austin/Intern_R1", _WORKDAY),
    ("https://jobs.smartrecruiters.com/Acme/744000100000001-software-intern", "https://jobs.smartrecruiters.com/acme/744000100000001"),
    ("https://job-boards.greenhouse.io/acme/jobs/7000001", "https://boards.greenhouse.io/acme/jobs/7000001?gh_jid=7000001"),
    ("https://www.acme.example/jobs/9", "http://acme.example/jobs/9"),
])
def test_one_posting_has_many_addresses(workspace, one, other):
    # Another title and place, so that only the address can tell that they are the same.
    for first, second in ((one, other), (other, one)):
        jobs = {"nuft2027": AdapterResult([_job("nuft2027", first, url=first)], "ok"),
                "derec4": AdapterResult([_job("derec4", second, url=second, title="Backend Engineer Intern", location="Dallas, TX")], "ok")}
        _run(workspace, {name: _adapter(name, result) for name, result in jobs.items()})
        assert len(_titles(workspace)) == 1
        workspace.conn.execute("DELETE FROM jobs")
        workspace.conn.commit()


@pytest.mark.parametrize("one, other", [
    (f"{_ASHBY}/application?embed=true", "https://jobs.ashbyhq.com/acme/0c8f7a52-1111-4d1c-8b8e-e0c0ddcaf183/application?embed=true"),
    ("https://careers.example/jobs?gh_jid=1", "https://careers.example/jobs?gh_jid=2"),        # one page for every posting
])
def test_two_postings_have_two_addresses(workspace, one, other):
    _run(workspace, {
        "nuft2027": _adapter("nuft2027", AdapterResult([_job("nuft2027", "1", url=one)], "ok")),
        "derec4": _adapter("derec4", AdapterResult([_job("derec4", "2", url=other, title="Backend Engineer Intern", location="Dallas, TX")], "ok"))})
    assert len(_titles(workspace)) == 2


def test_one_opening_on_two_lists_is_one_job(workspace):
    # Indeed's copy and the employer's page: another address, the place in other words.
    _run(workspace, {
        "jobspy": _adapter("jobspy", AdapterResult([_job(
            "jobspy", "i1", url="https://www.indeed.com/viewjob?jk=1", location="Eden Prairie, MN, US")], "ok")),
        "simplify2027": _adapter("simplify2027", AdapterResult([_job(
            "simplify2027", "s1", location="USA, Eden Prairie, Minnesota, 55344")], "ok")),
    })
    [job] = jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter())
    assert {source.source for source in job.sources} == {"jobspy", "simplify2027"}


@pytest.mark.parametrize("other", [
    {"location": "Dallas, TX"},
    {"title": "Software Engineer Intern (Mobile)"},
    {"company": "Example Chips"},
    {"season": "Fall 2027"},
])
def test_another_opening_stays_its_own_job(workspace, other):
    mine = {"location": "Austin, Texas, USA 78701", "season": "Summer 2027"}
    _run(workspace, {
        "jobspy": _adapter("jobspy", AdapterResult([_job("jobspy", "1", season="Summer 2027")], "ok")),
        "simplify2027": _adapter("simplify2027", AdapterResult([_job("simplify2027", "2", **mine | other)], "ok")),
    })
    assert len(_titles(workspace)) == 2


def test_two_openings_on_one_list_stay_two_jobs(workspace):
    _run(workspace, {"simplify2027": _adapter("simplify2027", AdapterResult([
        _job("simplify2027", "1", location="Austin, TX"), _job("simplify2027", "2", location="Austin, TX; Dallas, TX")], "ok"))})
    assert len(_titles(workspace)) == 2


def _quick(workspace, name, result):
    return run_discover(workspace.settings, workspace.config, adapters={name: _adapter(name, result)}, only=[name], quick=True,
                        http_factory=lambda source: None)


def test_quick_runs_close_nothing(workspace):
    # Three runs without a posting are three days of full runs, but only three hours of quick ones.
    _run(workspace, {"greenhouse": _adapter("greenhouse", AdapterResult([_job("greenhouse", "1")], "ok"))})
    for _ in range(workspace.config.sources.close_after_missed_runs + 1):
        _quick(workspace, "greenhouse", AdapterResult([], "ok"))
    assert len(jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter())) == 1


def test_quick_runs_do_not_hide_how_many_postings_a_board_had(workspace):
    # A board that had postings in the last full run and suddenly has none is not believed.
    _run(workspace, {"lever": _adapter("lever", AdapterResult([], "ok", stats={"board_counts": {"acme": 12}}))})
    for _ in range(25):
        _quick(workspace, "greenhouse", AdapterResult([], "ok"))
    assert pipeline._previous_board_counts(workspace.conn) == {"lever": {"acme": 12}}


def test_judging_stored_jobs_again_leaves_the_database_free(workspace, monkeypatch):
    _run(workspace, {"greenhouse": _adapter("greenhouse", AdapterResult(
        [_job("greenhouse", str(n), title=f"Software Engineer Intern {n}") for n in range(3)], "ok"))})
    _want_another_term(workspace)
    save, saved = _another_program(workspace), []
    for name in ("route", "evaluate"):
        real = getattr(pipeline, name)
        monkeypatch.setattr(pipeline, name, lambda *args, real=real, **kwargs: (saved.append(save()), real(*args, **kwargs))[1])
    result = _run(workspace, {"greenhouse": _adapter("greenhouse", AdapterResult([], "error", "down"))})
    assert result.rejudged == 3 and len(saved) == 6 and all(saved)


def test_a_choice_made_while_jobs_are_judged_again_stays(workspace, monkeypatch):
    adapters = {"greenhouse": _adapter("greenhouse", AdapterResult([_job("greenhouse", "1")], "ok"))}
    _run(workspace, adapters)
    job = jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter())[0]
    _want_another_term(workspace)
    real = pipeline.evaluate

    def judge_while_it_is_queued_by_hand(**kwargs):
        jobs_core.set_queue_state(workspace.conn, job.id, "queued")
        return real(**kwargs)

    monkeypatch.setattr(pipeline, "evaluate", judge_while_it_is_queued_by_hand)
    _run(workspace, {"greenhouse": _adapter("greenhouse", AdapterResult([], "error", "down"))})
    assert jobs_core.get_job(workspace.conn, job.id).queue_state == "queued"


def test_a_track_limited_to_some_cities_only_keeps_postings_there(workspace):
    # The track with allow_cities (part-time near home) must drop postings elsewhere.
    track = next(t for t in workspace.config.tracks.tracks if t.location_rules.allow_cities)
    source, title = track.sources[0], track.search_terms[0].title()
    near, far = track.location_rules.allow_cities[0], "Somewhere Else, ZZ"
    result = _run(workspace, {source: _adapter(source, AdapterResult([
        _job(source, "near", title=title, location=f"{near}, TX"),
        _job(source, "far", title=title, location=far),
    ], "ok"))})

    kept = jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter(tracks=[track.name]))
    assert [job.location for job in kept] == [f"{near}, TX"]
    assert result.sources[source].unrouted == 1


def test_an_employer_limited_city_keeps_only_those_employers(workspace):
    track = next(t for t in workspace.config.tracks.tracks if t.location_rules.allow_cities)
    city, employers = "Additional Town", ["Coffee Chain"]
    track.location_rules.allow_city_employers = {city: employers}
    source, title = track.sources[0], track.search_terms[0].title()
    _run(workspace, {source: _adapter(source, AdapterResult([
        _job(source, "chain", title=title, location=f"{city}, TX", company=f"{employers[0]} #1234"),
        _job(source, "other", title=title, location=f"{city}, TX", company="Some Local Shop"),
    ], "ok"))})

    kept = jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter(tracks=[track.name]))
    assert [job.url for job in kept] == ["https://acme.example/jobs/chain"]


def test_a_crashing_source_is_recorded_and_the_run_goes_on(workspace):
    result = _run(workspace, {
        "greenhouse": _adapter("greenhouse", RuntimeError("boom")),
        "lever": _adapter("lever", AdapterResult([_job("lever", "1")], "ok")),
        "ashby": _adapter("ashby", AdapterResult([], "rate_limited", "429 from api.ashbyhq.com")),
    })
    assert result.sources["lever"].new == 1

    health = {s.name: s for s in sources_core.list_sources(workspace.conn)}
    assert health["greenhouse"].last_status == "error" and "boom" in health["greenhouse"].last_error
    # Rate limited is never "0 jobs": the count stays empty and the status says why.
    assert health["ashby"].last_status == "rate_limited" and health["ashby"].last_count is None
    assert health["lever"].last_status == "ok" and health["lever"].last_count == 1


def test_postings_route_filter_and_store(workspace):
    _run(workspace, {"greenhouse": _adapter("greenhouse", AdapterResult([
        _job("greenhouse", "ok", description="Pursuing a bachelor's degree."),
        _job("greenhouse", "far", location="London, UK"),
        _job("greenhouse", "misc", title="Office Coordinator Intern"),
    ], "ok"))})

    stored = {job.title + "|" + (job.location or ""): job
              for job in jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter(include_closed=True))}
    assert len(stored) == 2                                  # the unrouted one is not stored
    kept = stored["Software Engineer Intern|Austin, TX"]
    assert kept.tracks == ["software"] and kept.eligibility == "eligible"
    far = stored["Software Engineer Intern|London, UK"]
    assert far.eligibility == "ineligible" and far.queue_state == "not_eligible"


def test_discover_gives_every_kept_job_a_free_tier_and_keeps_mine(workspace):
    adapter = {"greenhouse": _adapter("greenhouse", AdapterResult([
        _job("greenhouse", "ok", description="Open to freshmen and sophomores."),
        _job("greenhouse", "far", location="London, UK"),
        _job("greenhouse", "mine", title="Backend Engineer Intern"),
    ], "ok"))}
    _run(workspace, adapter)
    jobs = {job.title + "|" + (job.location or ""): job
            for job in jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter(include_closed=True))}
    assert jobs["Software Engineer Intern|Austin, TX"].tier == "A"            # freshman-friendly
    assert jobs["Software Engineer Intern|London, UK"].tier == "C"           # filtered, with reason
    assert "outside the US" in jobs["Software Engineer Intern|London, UK"].tier_reason
    mine = jobs["Backend Engineer Intern|Austin, TX"]
    assert mine.tier == "B" and mine.tier_source == "rules"

    jobs_core.set_tier(workspace.conn, mine.id, "C", reason="not for me", tier_source="manual")
    workspace.conn.commit()
    _run(workspace, adapter)
    assert jobs_core.get_job(workspace.conn, mine.id).tier == "C"            # my tier stays


def test_same_posting_from_two_sources_is_one_job(workspace):
    simplify = _job("simplify2027", "uuid-1", url="https://job-boards.greenhouse.io/acme/jobs/9?utm_source=Simplify")
    board = _job("greenhouse", "acme:9", url="https://job-boards.greenhouse.io/acme/jobs/9",
                 title="Software Engineering Intern - Summer 2027",
                 description="Must have junior standing.")
    result = _run(workspace, {
        "simplify2027": _adapter("simplify2027", AdapterResult([simplify], "ok")),
        "greenhouse": _adapter("greenhouse", AdapterResult([board], "ok")),
    })
    assert result.sources["simplify2027"].new == 1 and result.sources["greenhouse"].merged == 1

    [job] = jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter(include_closed=True))
    assert sorted(s.source for s in job.sources) == ["greenhouse", "simplify2027"]
    # Simplify had no description; the board's copy settled the verdict.
    assert job.eligibility == "ineligible" and job.queue_state == "not_eligible"


def test_simplify_inactive_closes_the_job(workspace):
    _run(workspace, {"simplify2027": _adapter("simplify2027", AdapterResult([_job("simplify2027", "u1")], "ok"))})
    result = _run(workspace, {"simplify2027": _adapter(
        "simplify2027", AdapterResult([_job("simplify2027", "u1", closed=True)], "ok"))})
    assert result.sources["simplify2027"].closed == 1
    [job] = jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter(include_closed=True))
    assert not job.is_active and job.closed_at


def test_discover_rejudges_stored_jobs_with_the_current_rules(workspace):
    text = "If you are graduating prior to May 2027 please apply to Entry Level roles. Pursuing a BS in CS."
    _run(workspace, {"greenhouse": _adapter("greenhouse", AdapterResult(
        [_job("greenhouse", "acme:1", description=text)], "ok"))})
    [job] = jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter())
    # What an older rule decided and stored.
    jobs_core.set_eligibility(workspace.conn, job.id, "ineligible", "graduation in 2027 required")
    jobs_core.set_queue_state(workspace.conn, job.id, "not_eligible")

    result = _run(workspace, {"lever": _adapter("lever", AdapterResult([], "ok"))})

    assert result.rejudged == 1
    job = jobs_core.get_job(workspace.conn, job.id)
    assert job.eligibility == "eligible" and job.queue_state == "new"


def test_a_job_closes_only_after_clean_runs_without_it(workspace):
    from kitty.core.discovery.base import BoardOutcome
    listed = AdapterResult([_job("greenhouse", "acme:1")], "ok", boards=[BoardOutcome("acme", "ok", 1)])
    empty = AdapterResult([], "ok", boards=[BoardOutcome("acme", "ok", 0)])
    failing = AdapterResult([], "error", "boom", boards=[BoardOutcome("acme", "error", error="boom")])
    close_after = workspace.config.sources.close_after_missed_runs

    _run(workspace, {"greenhouse": _adapter("greenhouse", listed)})
    for _ in range(close_after - 1):
        _run(workspace, {"greenhouse": _adapter("greenhouse", empty)})
    _run(workspace, {"greenhouse": _adapter("greenhouse", failing)})   # a failing board is not a miss
    [job] = jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter(include_closed=True))
    assert job.is_active

    result = _run(workspace, {"greenhouse": _adapter("greenhouse", empty)})
    assert result.sources["greenhouse"].closed == 1
    [job] = jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter(include_closed=True))
    assert not job.is_active and job.closed_at


def test_a_job_stays_open_while_any_source_still_lists_it(workspace):
    url = "https://job-boards.greenhouse.io/acme/jobs/9"
    both = {
        "simplify2027": _adapter("simplify2027", AdapterResult([_job("simplify2027", "u1", url=url)], "ok")),
        "greenhouse": _adapter("greenhouse", AdapterResult([_job("greenhouse", "acme:9", url=url)], "ok")),
    }
    only_simplify = {
        "simplify2027": both["simplify2027"],
        "greenhouse": _adapter("greenhouse", AdapterResult([], "ok")),
    }
    _run(workspace, both)
    for _ in range(workspace.config.sources.close_after_missed_runs + 1):
        _run(workspace, only_simplify)
    [job] = jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter(include_closed=True))
    assert job.is_active and {s.source for s in job.sources} == {"simplify2027", "greenhouse"}


def test_company_names_resolve_to_the_watchlist():
    from kitty.config import WatchlistFile

    resolver = CompanyResolver(WatchlistFile(companies=[
        WatchlistCompany(name="Akuna Capital", ats="greenhouse", slug="akunacapital"),
        WatchlistCompany(name="Susquehanna (SIG)", ats="none", notes="own site"),
        WatchlistCompany(name="Sonos", ats="workday", slug="sonos/wd1/Student_Opportunities"),
    ]))
    assert resolver.resolve("Akuna Capital University", "https://akunacapital.com/x") == "Akuna Capital"
    assert resolver.resolve("SIG", "https://careers.sig.com/1") == "Susquehanna (SIG)"
    assert resolver.resolve("Sonos Inc", "https://sonos.wd1.myworkdayjobs.com/Sonos/job/1") == "Sonos"
    assert resolver.resolve("Someone Else", "https://example.com") == "Someone Else"


def test_report_groups_filtered_reasons_and_finds_freshman_companies(workspace):
    from kitty.config import WatchlistFile

    watchlist = WatchlistFile(companies=[
        WatchlistCompany(name="Acme", ats="greenhouse", slug="acme", notes="[F] Launch program"),
    ])
    object.__setattr__(workspace.config, "watchlist", watchlist)
    result = _run(workspace, {"greenhouse": _adapter("greenhouse", AdapterResult([
        _job("greenhouse", "1", location="London, UK"),
        _job("greenhouse", "2", location="Paris, France", title="Firmware Intern"),
        _job("greenhouse", "3", description="Open to freshmen."),
    ], "ok"))})

    report = build_report(workspace.conn, result.run_id, watchlist)
    assert report.new_by_eligibility == {"ineligible": 2, "boosted": 1}
    assert report.top_filtered[0].rule == "outside the US" and report.top_filtered[0].count == 2
    [acme] = report.freshman_open
    assert acme.company == "Acme" and acme.open_postings == 3 and acme.not_filtered == 1


def test_seen_posting_gains_new_track_without_resetting_workflow(workspace):
    from dataclasses import replace

    first, second = workspace.config.tracks.tracks[:2]
    source = first.sources[0]
    first = first.model_copy(update={"search_terms": ["firmware intern"]})
    second = second.model_copy(update={
        "sources": [source], "search_terms": ["unrelated speciality intern"],
    })
    workspace.config = replace(workspace.config, tracks=workspace.config.tracks.model_copy(
        update={"tracks": [first, second]},
    ))
    adapter = {source: _adapter(source, AdapterResult([
        _job(source, "reroute", title="Firmware Intern"),
    ], "ok"))}
    _run(workspace, adapter)
    [job] = jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter())
    assert job.tracks == [first.name]
    jobs_core.set_queue_state(workspace.conn, job.id, "skipped")

    second = second.model_copy(update={"search_terms": ["firmware intern"]})
    workspace.config = replace(workspace.config, tracks=workspace.config.tracks.model_copy(
        update={"tracks": [first, second]},
    ))
    _run(workspace, adapter)
    refreshed = jobs_core.get_job(workspace.conn, job.id)
    assert set(refreshed.tracks) == {first.name, second.name}
    assert refreshed.queue_state == "skipped"


def test_bounded_search_absence_does_not_close_a_job(workspace):
    source = workspace.config.tracks.tracks[0].sources[0]
    title = workspace.config.tracks.tracks[0].search_terms[0]
    _run(workspace, {source: _adapter(source, AdapterResult([
        _job(source, "ranked", title=title),
    ], "ok", stats={"complete_snapshot": False}))})
    for _ in range(workspace.config.sources.close_after_missed_runs + 1):
        _run(workspace, {source: _adapter(source, AdapterResult(
            [], "ok", stats={"complete_snapshot": False},
        ))})
    [job] = jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter(include_closed=True))
    assert job.is_active and job.closed_at is None


def test_unverified_program_requirements_remain_ambiguous_after_rejudge(workspace):
    track = workspace.config.tracks.tracks[0]
    source, title = track.sources[0], track.search_terms[0]
    note = "Research program: GPA and completed credits require verification."
    _run(workspace, {source: _adapter(source, AdapterResult([
        _job(source, "research", title=title,
             description="Open to undergraduates. Minimum GPA 3.0 and 30 completed credits.",
             deadline_at="2027-01-03T23:00:00Z",
             raw={"record_kind": "research_program", "eligibility_note": note}),
        _job(source, "foreign-research", title=title, location="London, UK",
             raw={"record_kind": "research_program", "eligibility_note": note}),
    ], "ok", stats={"complete_snapshot": False}))})
    _run(workspace, {source: _adapter(source, AdapterResult(
        [], "ok", stats={"complete_snapshot": False},
    ))})
    jobs = {job.location: job for job in jobs_core.list_jobs(
        workspace.conn, jobs_core.JobFilter(include_closed=True),
    )}
    assert jobs["Austin, TX"].eligibility == "ambiguous"
    assert jobs["Austin, TX"].eligibility_reason == note
    assert jobs["Austin, TX"].deadline_at == "2027-01-03T23:00:00Z"
    assert jobs["London, UK"].eligibility == "ineligible"


def test_research_page_rollover_keeps_cycles_distinct_and_expires_old_deadline(workspace, monkeypatch):
    from kitty.core.discovery import pipeline

    monkeypatch.setattr(pipeline, "now_iso", lambda: "2026-10-04T00:00:00Z")
    track = workspace.config.tracks.tracks[0]
    source, title = track.sources[0], track.search_terms[0]
    url = "https://university.example/research"
    jobs = [
        _job(source, "old-cycle", title=title + " Summer 2026", url=url,
             deadline_at="2026-01-03T23:00:00Z", raw={"record_kind": "research_program"}),
        _job(source, "new-cycle", title=title + " Summer 2027", url=url,
             deadline_at="2027-01-03T23:00:00Z", raw={"record_kind": "research_program"}),
    ]
    _run(workspace, {source: _adapter(source, AdapterResult(
        jobs, "ok", stats={"complete_snapshot": False},
    ))})
    rows = workspace.conn.execute("SELECT title,is_active FROM jobs ORDER BY id").fetchall()
    assert [(r["title"], r["is_active"]) for r in rows] == [
        (title + " Summer 2026", 0), (title + " Summer 2027", 1),
    ]


def test_search_absence_abstains_without_vetoing_snapshot_closure(workspace):
    track = workspace.config.tracks.tracks[0]
    snapshot, search = track.sources[:2]
    url = "https://employer.example/opening"
    _run(workspace, {
        snapshot: _adapter(snapshot, AdapterResult([_job(snapshot, "a", title=track.search_terms[0], url=url)], "ok")),
        search: _adapter(search, AdapterResult([_job(search, "b", title=track.search_terms[0], url=url)],
                                             "ok", stats={"complete_snapshot": False})),
    })
    for _ in range(workspace.config.sources.close_after_missed_runs):
        _run(workspace, {
            snapshot: _adapter(snapshot, AdapterResult([], "ok")),
            search: _adapter(search, AdapterResult([], "ok", stats={"complete_snapshot": False})),
        })
    [job] = jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter(include_closed=True))
    assert not job.is_active


def test_program_expiry_uses_updated_published_deadline_not_personal_deadline(workspace, monkeypatch):
    from kitty.core.discovery import pipeline

    clock = ["2026-10-04T00:00:00Z"]
    monkeypatch.setattr(pipeline, "now_iso", lambda: clock[0])
    track = workspace.config.tracks.tracks[0]
    source = track.sources[0]
    job = _job(source, "program", title=track.search_terms[0], deadline_at="2027-01-03T23:00:00Z",
               raw={"record_kind": "research_program"})
    adapter = _adapter(source, AdapterResult([job], "ok", stats={"complete_snapshot": False}))
    _run(workspace, {source: adapter})
    [stored] = jobs_core.list_jobs(workspace.conn)
    jobs_core.set_deadline(workspace.conn, stored.id, "2026-10-01T00:00:00Z")
    clock[0] = "2027-01-04T00:00:00Z"
    job.deadline_at = "2027-02-01T00:00:00Z"
    _run(workspace, {source: adapter})
    [stored] = jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter(include_closed=True))
    assert stored.is_active
    assert stored.deadline_at == "2026-10-01T00:00:00Z"


def test_structured_listing_keeps_distinct_jobs_and_closure_is_per_posting(workspace):
    import json
    from kitty.core.discovery.public_pages import PublicPage, parse_job_postings

    track = workspace.config.tracks.tracks[0]
    source = track.sources[0]
    records = [{"@type": "JobPosting", "identifier": str(index),
                "title": track.search_terms[0] + " " + specialty,
                "hiringOrganization": {"name": "Example"}, "description": "Open to undergraduates."}
               for index, specialty in enumerate(("Alpha", "Beta"))]
    def postings(records):
        page = PublicPage("https://employer.example/careers",
                          '<script type="application/ld+json">' + json.dumps(records) + '</script>',
                          "2026-10-04T00:00:00Z")
        return parse_job_postings(page, source=source)

    _run(workspace, {source: _adapter(source, AdapterResult(
        postings(records), "ok", stats={"complete_snapshot": False},
    ))})
    records[0]["status"] = "closed"
    _run(workspace, {source: _adapter(source, AdapterResult(
        postings(records[:1]), "ok", stats={"complete_snapshot": False},
    ))})
    jobs = jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter(include_closed=True))
    assert {job.title: job.is_active for job in jobs} == {
        track.search_terms[0] + " Alpha": False, track.search_terms[0] + " Beta": True,
    }
    third = records[1] | {"identifier": "2", "title": track.search_terms[0] + " Gamma"}
    _run(workspace, {source: _adapter(source, AdapterResult(
        postings([third]), "ok", stats={"complete_snapshot": False},
    ))})
    jobs = jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter(include_closed=True))
    assert {job.title: job.is_active for job in jobs} == {
        track.search_terms[0] + " Alpha": False, track.search_terms[0] + " Beta": True,
        track.search_terms[0] + " Gamma": True,
    }


def test_local_routing_accepts_mainland_employers_but_not_city_names_elsewhere(workspace):
    track = next(t for t in workspace.config.tracks.tracks if t.location_rules.allow_cities)
    source = track.sources[0]
    candidates = [
        _job(source, str(i), title="Cashier", company="Local Grocery", location=f"{city}, Texas")
        for i, city in enumerate(track.location_rules.allow_cities)
    ]
    candidates.extend([
        _job(source, "houston", title="Cashier", location="Houston, TX"),
        _job(source, "wrong-state", title="Cashier", location="Lancaster, PA"),
        _job(source, "county", title="Cashier", location="Waco County, TX"),
        _job(source, "remote", title="Cashier", location="Hewitt, TX", is_remote=True),
    ])
    result = _run(workspace, {source: _adapter(source, AdapterResult(candidates, "ok"))})
    kept = jobs_core.list_jobs(workspace.conn, jobs_core.JobFilter(tracks=[track.name]))
    assert {job.location for job in kept} == {f"{city}, Texas" for city in track.location_rules.allow_cities}
    assert result.sources[source].unrouted == 4


def test_stored_rerouting_needs_no_rediscovery_and_preserves_hand_choices_and_closure(workspace):
    track = next(t for t in workspace.config.tracks.tracks if t.location_rules.allow_cities)
    source = track.sources[0]
    stored = {}
    for state in ("skipped", "later", "not_eligible", "closed"):
        job, _ = jobs_core.upsert_job(
            workspace.conn, company=f"Shop {state}", title="Cashier",
            url=f"https://shop.example/{state}", location="Hewitt, TX",
            source=source, source_job_id=state,
        )
        if state == "closed":
            jobs_core.close_job(workspace.conn, job.id, reason="source explicitly inactive")
        elif state == "not_eligible":
            jobs_core.mark_not_eligible(workspace.conn, job.id)
        else:
            jobs_core.set_queue_state(workspace.conn, job.id, state)
        workspace.conn.execute("UPDATE jobs SET favorited_at = ?, fill_state = 'attempted', "
                               "fill_attempted_at = ? WHERE id = ?",
                               ("2026-10-01T00:00:00Z", "2026-10-02T00:00:00Z", job.id))
        stored[state] = job.id
    _run(workspace, {})
    for state, ident in stored.items():
        job = jobs_core.get_job(workspace.conn, ident)
        if state == "closed":
            assert not job.is_active and job.closed_at is not None and not job.tracks
        else:
            assert job.tracks == [track.name]
            assert job.queue_state == state
        assert job.favorited_at == "2026-10-01T00:00:00Z"
        assert job.fill_state == "attempted"
        assert job.fill_attempted_at == "2026-10-02T00:00:00Z"
