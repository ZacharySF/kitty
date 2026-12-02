"""linkedin against synthetic guest-page snapshots; no browser, no network."""

from contextlib import contextmanager
from datetime import datetime, timezone
from urllib.parse import parse_qs, urlsplit

import pytest

from kitty.config import EligibilityRules, LocationRules, NearRule, Track
from kitty.core.discovery import linkedin
from kitty.core.discovery.context import DiscoverContext
from kitty.core.discovery.http import HttpError, RateLimited
from kitty.core.discovery.linkedin import (
    DETAIL_URL, BotCheck, LinkedInAdapter, Search, parse_cards, plan_searches, posted_at, search_url,
)
from kitty.core.discovery.pipeline import run_discover

OBSERVED = datetime(2026, 11, 20, 18, 0, tzinfo=timezone.utc)


def _card(n: int, *, title="Software Engineer Intern", company="Example Co", ago="4 minutes ago", **extra) -> dict:
    return {"urn": f"urn:li:jobPosting:{n}", "title": f"  {title} ", "company": company,
            "location": "Austin, TX", "salary": None, "date": "2026-11-20", "ago": ago} | extra


def _page(*cards) -> dict:
    return {"url": "https://www.linkedin.com/jobs-guest/x", "ready": "complete", "challenge": False,
            "text": "cards" if cards else "", "cards": list(cards), "detail": None}


def _detail(*, description="<p>Build things.</p><ul><li>Python</li></ul>", topcard="Example Co Austin, TX",
            offsite=True) -> dict:
    return {"url": "https://www.linkedin.com/jobs-guest/y", "ready": "complete", "challenge": False,
            "text": "posting", "cards": [], "detail": {
                "description_html": description, "offsite": offsite, "topcard": topcard,
                "criteria": [["Seniority level", "Internship"], ["Employment type", "Internship"]]}}


def _ctx(workspace, terms: dict[str, list[str]] | None = None, options: dict | None = None, **track_extra):
    config = workspace.config
    if terms is not None:
        tracks = [Track(name=name, search_terms=found, sources=["linkedin"], **track_extra)
                  for name, found in terms.items()]
        object.__setattr__(config.tracks, "tracks", tracks)
    if options is not None:
        object.__setattr__(config.sources.sources["linkedin"], "options", options)
    return DiscoverContext(config, lambda name: None, {}, workspace.settings)


def _url(term: str, start: int = 0, window: int = 10800, location: str = "United States") -> str:
    return search_url(Search(term, location), window_seconds=window, start=start)


def _adapter(ctx, answers: dict):
    """An adapter whose pages answer url -> snapshot (an Exception value is raised; else HTTP 404)."""
    calls: list[str] = []
    sleeps: list[float] = []

    @contextmanager
    def session():
        def load(url):
            calls.append(url)
            answer = answers.get(url, HttpError(f"HTTP 404 from {url}"))
            if isinstance(answer, Exception):
                raise answer
            return answer
        yield load

    adapter = LinkedInAdapter(ctx, pages=session, sleep=sleeps.append, clock=lambda: OBSERVED)
    return adapter, calls, sleeps


# ------------------------------------------------------------------ parsing


def test_cards_map_onto_jobs_with_exact_recent_post_times():
    search = Search("software engineer intern", "United States")
    paid = _card(2, ago="2 hours ago", salary="$30.00/hr - $40.00/hr")
    jobs, stats = parse_cards([_card(1), paid, _card(3, ago="Just now")], search, OBSERVED)

    assert stats == {"cards": 3, "kept": 3, "bad_cards": 0, "not_intern": 0}
    job = jobs[0]
    assert (job.source, job.source_job_id, job.title, job.company, job.location) == (
        "linkedin", "1", "Software Engineer Intern", "Example Co", "Austin, TX")
    assert job.url == "https://www.linkedin.com/jobs/view/1"
    assert job.posted_at == "2026-11-20T17:56:00Z"
    assert jobs[1].posted_at == "2026-11-20T16:00:00Z"
    assert jobs[1].description == "Pay (listed on LinkedIn): $30.00/hr - $40.00/hr"
    assert jobs[2].posted_at == "2026-11-20T18:00:00Z"
    assert all(j.observed_at == "2026-11-20T18:00:00Z" for j in jobs)


def test_day_old_posts_use_the_listed_date_and_bad_or_non_intern_cards_are_counted():
    assert posted_at("3 days ago", "2026-11-17", OBSERVED) == "2026-11-17T00:00:00Z"
    assert posted_at("1 week ago", None, OBSERVED) == "2026-11-13T18:00:00Z"
    assert posted_at(None, None, OBSERVED) is None

    search = Search("firmware intern", "Texas")
    cards = [_card(1, title="Senior Firmware Engineer"), {"urn": "urn:li:company:5", "title": "x", "company": "y"},
             _card(3, company=""), "junk", _card(4, title="Firmware Intern")]
    jobs, stats = parse_cards(cards, search, OBSERVED)
    assert [j.source_job_id for j in jobs] == ["4"]
    assert stats == {"cards": 5, "kept": 1, "bad_cards": 3, "not_intern": 1}


def test_plan_is_round_robin_capped_and_uses_near_rules():
    near = LocationRules(near=NearRule(city="Hewitt", state="TX", radius_miles=10, terms=["barista"]))
    tracks = [
        Track(name="a", search_terms=["software engineer intern", "SRE intern"], sources=["linkedin"]),
        Track(name="b", search_terms=["Software  Engineer Intern", "FPGA intern"], sources=["linkedin"]),
        Track(name="c", search_terms=["cashier"], sources=["linkedin"], location_rules=near),
        Track(name="d", search_terms=["ignored"], sources=["jobspy"]),
    ]
    plan = plan_searches(tracks, ["United States", "Remote"], 40)
    assert [s.name for s in plan] == [
        "software engineer intern | United States", "barista | Hewitt, TX",
        "software engineer intern | Remote", "SRE intern | United States", "FPGA intern | United States",
        "SRE intern | Remote", "FPGA intern | Remote",
    ]
    assert plan[1].distance == 10
    assert len(plan_searches(tracks, ["United States", "Remote"], 3)) == 3


def test_search_url_carries_the_freshness_window_newest_first():
    query = parse_qs(urlsplit(search_url(Search("barista", "Hewitt, TX", 10), window_seconds=600, start=20)).query)
    assert query == {"keywords": ["barista"], "location": ["Hewitt, TX"], "f_TPR": ["r600"],
                     "sortBy": ["DD"], "distance": ["10"], "start": ["20"]}


# ------------------------------------------------------------------ fetching


def test_pages_until_a_short_page_then_reads_details(workspace):
    ctx = _ctx(workspace, {"software": ["software engineer intern", "SRE intern"]},
               {"max_pages": 3, "max_details": 2})
    first = [_card(n) for n in range(1, 11)]
    adapter, calls, sleeps = _adapter(ctx, {
        _url("software engineer intern"): _page(*first),
        _url("software engineer intern", 10): _page(_card(11), _card(1)),       # 1 repeats across pages
        _url("SRE intern"): _page(_card(11, title="SRE Intern"), _card(12, title="SRE Intern")),
        DETAIL_URL + "1": _detail(),
        DETAIL_URL + "2": _detail(topcard="Example Co No longer accepting applications", offsite=False),
    })
    result = adapter.fetch(None)

    assert result.status == "ok" and result.error is None
    assert calls == [_url("software engineer intern"), _url("software engineer intern", 10), _url("SRE intern"),
                     DETAIL_URL + "1", DETAIL_URL + "2"]
    assert sorted(int(j.source_job_id) for j in result.jobs) == list(range(1, 13))
    assert result.stats["duplicates"] == 2 and result.stats["capped"] == 0
    assert result.stats["complete_snapshot"] is False
    jobs = {j.source_job_id: j for j in result.jobs}
    assert jobs["1"].description == "Build things.\n\nPython"
    assert jobs["1"].raw["employment_type"] == "Internship" and jobs["1"].raw["apply"] == "offsite"
    assert jobs["2"].closed is True and jobs["2"].raw["apply"] == "linkedin"
    assert jobs["3"].description is None                                         # past max_details
    assert len(sleeps) == 4 and all(0 < s <= 8 for s in sleeps)                  # every load after the first paced


def test_full_pages_up_to_max_pages_are_reported_as_capped(workspace):
    ctx = _ctx(workspace, {"software": ["software engineer"]}, {"max_pages": 1, "max_details": 0})
    adapter, _, _ = _adapter(ctx, {_url("software engineer"): _page(*[_card(n, title="Engineer") for n in range(10)])})
    result = adapter.fetch(None)
    assert result.status == "ok" and len(result.jobs) == 10 and result.stats["capped"] == 1


def test_a_block_stops_the_run_and_keeps_what_was_read(workspace):
    ctx = _ctx(workspace, {"software": ["software engineer intern", "SRE intern", "FPGA intern"]})
    adapter, calls, _ = _adapter(ctx, {
        _url("software engineer intern"): _page(_card(1)),
        _url("SRE intern"): BotCheck("LinkedIn sent the browser to /authwall"),
    })
    result = adapter.fetch(None)
    assert result.status == "partial" and [j.source_job_id for j in result.jobs] == ["1"]
    assert "authwall" in result.error and "1 of 3 searches not tried" in result.error
    assert calls == [_url("software engineer intern"), _url("SRE intern")]       # no details after a block

    adapter, _, _ = _adapter(ctx, {_url("software engineer intern"): RateLimited("429 check did not clear")})
    assert adapter.fetch(None).status == "rate_limited"


def test_empty_pages_are_healthy_but_changed_pages_are_not(workspace):
    ctx = _ctx(workspace, {"software": ["software engineer intern", "SRE intern"]}, {"max_details": 0})
    changed = _page() | {"text": "Something unfamiliar"}
    adapter, _, _ = _adapter(ctx, {_url("software engineer intern"): _page(), _url("SRE intern"): changed})
    result = adapter.fetch(None)
    assert result.status == "partial" and not result.jobs
    assert "layout changed" in result.error and result.boards[0].status == "ok"

    adapter, _, _ = _adapter(ctx, {_url("software engineer intern"): _page(_card(1, urn="bad"))})
    result = adapter.fetch(None)
    assert result.status == "error" and "malformed job cards" in result.error


def test_failed_details_make_the_run_partial_not_empty(workspace):
    ctx = _ctx(workspace, {"software": ["software engineer intern"]}, {"max_details": 3})
    adapter, _, _ = _adapter(ctx, {
        _url("software engineer intern"): _page(_card(1), _card(2), _card(3)),
        DETAIL_URL + "1": _detail(),
        DETAIL_URL + "2": _page(),                                               # no description
        DETAIL_URL + "3": RateLimited("429"),
    })
    result = adapter.fetch(None)
    assert result.status == "partial" and len(result.jobs) == 3
    assert result.stats["details"] == 1 and result.stats["details_failed"] == 2
    assert "2 of 3 failed" in result.error


@pytest.mark.parametrize("options", [{"posted_within_seconds": 30}, {"max_pages": 11}, {"max_details": True},
                                     {"locations": "Texas"}])
def test_bad_options_and_missing_terms_are_errors(workspace, options):
    result = _adapter(_ctx(workspace, {"software": ["software engineer intern"]}, options), {})[0].fetch(None)
    assert result.status == "error" and next(iter(options)) in result.error

    result = _adapter(_ctx(workspace, {"software": []}, {}), {})[0].fetch(None)
    assert result.status == "error" and "search_terms" in result.error


# ------------------------------------------------------- the Firefox loader


class _FakeTab:
    def __init__(self, snapshots):
        self.snapshots = list(snapshots)
        self.main = self

    def call(self, function, *args, **kwargs):
        return self.snapshots.pop(0) if len(self.snapshots) > 1 else self.snapshots[0]

    def goto(self, url, **kwargs):
        pass

    def close(self):
        pass


def _firefox(monkeypatch, workspace, *snapshots, wait=0.0):
    profiles = []

    @contextmanager
    def fake_headless(settings, *, profile_dir=None):
        profiles.append(profile_dir)
        yield object()

    monkeypatch.setattr(linkedin, "headless_firefox", fake_headless)
    monkeypatch.setattr(linkedin, "open_tab", lambda bidi, background=False: _FakeTab(snapshots))
    monkeypatch.setattr(linkedin.time, "sleep", lambda seconds: None)
    return linkedin.firefox_pages(workspace.settings, wait=wait), profiles


def test_firefox_loader_waits_out_the_check_on_its_own_profile(monkeypatch, workspace):
    challenge = _page() | {"challenge": True}
    session, profiles = _firefox(monkeypatch, workspace, challenge, _page(_card(1)), wait=30)
    with session as load:
        assert load(_url("software engineer intern"))["cards"][0]["urn"] == "urn:li:jobPosting:1"
    assert profiles == [workspace.settings.data_dir / "linkedin-firefox"]
    assert profiles[0] != workspace.settings.browser_profile_dir


@pytest.mark.parametrize(("snapshot", "error", "match"), [
    (_page() | {"challenge": True}, RateLimited, "did not clear"),
    (_page() | {"url": "https://www.linkedin.com/authwall?trk=x"}, BotCheck, "/authwall"),
    (_page() | {"ready": "loading"}, HttpError, "did not finish loading"),
])
def test_firefox_loader_reports_what_stopped_the_page(monkeypatch, workspace, snapshot, error, match):
    session, _ = _firefox(monkeypatch, workspace, snapshot)
    with session as load, pytest.raises(error, match=match):
        load(_url("software engineer intern"))


# ------------------------------------------------------------------ pipeline


def test_discover_stores_linkedin_postings_when_asked_by_name(workspace):
    ctx = _ctx(workspace, {"software": ["software engineer intern"]}, {"max_details": 1},
               eligibility_rules=EligibilityRules(drop_if_requires=["PhD"]))
    answers = {_url("software engineer intern"): _page(_card(1), _card(2, company="Other Co")),
               DETAIL_URL + "1": _detail(description="<p>Requires a PhD in physics.</p>")}
    adapters = {"linkedin": lambda c: _adapter(ctx, answers)[0]}
    assert workspace.config.sources.sources["linkedin"].enabled is False          # off unless named or enabled
    result = run_discover(workspace.settings, workspace.config, adapters=adapters,
                          only=["linkedin"], http_factory=lambda name: None)

    tally = result.sources["linkedin"]
    assert tally.status == "ok" and tally.fetched == 2 and tally.new == 2
    rows = {row["source_job_id"]: row for row in workspace.conn.execute(
        "SELECT s.source_job_id, j.url, j.eligibility FROM jobs j "
        "JOIN job_sources s ON s.job_id = j.id WHERE s.source = 'linkedin'")}
    assert rows["1"]["url"] == "https://www.linkedin.com/jobs/view/1"
    assert rows["1"]["eligibility"] == "ineligible"                               # the detail page's PhD
    assert rows["2"]["eligibility"] != "ineligible"
