"""LinkedIn's public (signed-out) job search, newest first, in a separate headless Firefox.

Opt-in exception, off by default. LinkedIn's robots.txt disallows all automated
access (`User-agent: *` / `Disallow: /`) and its user agreement forbids scraping.
Every other kitty source respects robots.txt; this one exists only because the
owner turned it on knowingly (2026-11-20) for their own job search, and it stays
as small as it can be:

  * never signed in: the guest endpoints only, in a headless Firefox with a
    profile of its own (data/linkedin-firefox), never the form filler's profile
    or the owner's everyday browser, so no account is ever at risk;
  * no hidden automation flag, changed user agent or solved challenge. Plain
    HTTP gets a 429 page whose script sets a cookie and reloads; a real browser
    clears it by itself. One that does not clear within CHALLENGE_WAIT, or a
    redirect to a sign-in wall, stops the run with an error, never a 0;
  * a capped plan: `max_searches` (track term x location) searches,
    `max_pages` pages of 10 each, `max_details` posting pages, all at least
    `min_interval_seconds` apart; postings stay in the local database.

The freshness trick is LinkedIn's `f_TPR=r<seconds>` filter: r86400 is the
last day, r3600 the last hour. `posted_within_seconds` sets it and results come
sorted newest first (`sortBy=DD`). LinkedIn matches keywords loosely, so an
internship term keeps only internship titles.

Search pages are ranked samples, so a posting missing from one never closes a
job (complete_snapshot is False). Signed-out pages do not show an off-site
apply link, so `apply_url` stays empty; the detail page says whether LinkedIn
sends applicants off-site, and gives the description and job criteria.
"""

from __future__ import annotations

import re
import time
from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager, contextmanager
from dataclasses import dataclass
from datetime import datetime, timedelta
from urllib.parse import urlencode, urlsplit

from kitty.config import Track
from kitty.core.apply.bidi import BidiError, ConnectionLost, open_tab
from kitty.core.apply.browser import BrowserError, headless_firefox
from kitty.core.discovery.base import AdapterResult, BoardOutcome, NormalizedJob, summarize_boards
from kitty.core.discovery.context import DiscoverContext
from kitty.core.discovery.http import HttpError, RateLimited
from kitty.core.discovery.text import html_to_text, is_internship_title, season_from
from kitty.dates import now, parse, to_iso
from kitty.settings import Settings

SEARCH_URL = "https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search"
DETAIL_URL = "https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/"
VIEW_URL = "https://www.linkedin.com/jobs/view/"
#: Postings on one guest search page; a shorter page is the last one.
PAGE_SIZE = 10
#: Seconds between page loads, at least (sources.yaml may ask for more).
MIN_INTERVAL = 5.0
#: Seconds a page may sit on LinkedIn's 429 browser check before the run gives up.
CHALLENGE_WAIT = 30.0
#: The browser profile, under data/: separate from the form filler's data/firefox.
PROFILE_DIR = "linkedin-firefox"
DEFAULT_LOCATIONS = ["United States"]
#: option -> (default, lowest, highest)
LIMITS = {
    "posted_within_seconds": (10800, 60, 30 * 86400),
    "max_searches": (6, 1, 40),
    "max_pages": (3, 1, 10),
    "max_details": (20, 0, 100),
}

#: A function that loads one guest page and returns the browser's snapshot of it.
PageLoader = Callable[[str], dict]
#: Opens a browser (or a test double) for one run and yields its PageLoader.
PageSession = Callable[[], AbstractContextManager[PageLoader]]


class BotCheck(HttpError):
    """LinkedIn sent the browser away from the guest pages (sign-in wall, block)."""


@dataclass(frozen=True)
class Search:
    """One keyword search in one place; `distance` (miles) for a track's `near` rule."""

    term: str
    location: str
    distance: int | None = None

    @property
    def name(self) -> str:
        return f"{self.term} | {self.location}"


# --------------------------------------------------------------------- plan


def plan_searches(tracks: list[Track], locations: list[str], limit: int) -> list[Search]:
    """Searches for the tracks that select linkedin, round-robin by term, at most `limit`.

    A track with a `near` rule searches that city within its radius (and each
    `also_near` place with its own terms); every other track searches each of
    `locations`. Round-robin so a capped run still covers every track's first terms.
    """
    per_track: list[list[Search]] = []
    for track in tracks:
        if "linkedin" not in track.sources:
            continue
        rules = track.location_rules
        terms = [" ".join(term.split()) for term in track.search_terms if term.strip()]
        if rules.near is None:
            per_track.append([Search(term, place) for term in terms for place in locations])
            continue
        per_track.append([
            Search(" ".join(term.split()), f"{near.city}, {near.state}", near.radius_miles)
            for near in (rules.near, *rules.also_near) for term in (near.terms or terms) if term.strip()
        ])
    plan: list[Search] = []
    seen: set[tuple[str, str, int | None]] = set()       # LinkedIn keywords ignore case
    for index in range(max((len(searches) for searches in per_track), default=0)):
        for searches in per_track:
            if index >= len(searches):
                continue
            search = searches[index]
            key = (search.term.lower(), search.location.lower(), search.distance)
            if key not in seen:
                seen.add(key)
                plan.append(search)
    return plan[:limit]


def search_url(search: Search, *, window_seconds: int, start: int) -> str:
    """The guest search page: newest first, posted within `window_seconds`."""
    params: dict[str, str | int] = {"keywords": search.term, "location": search.location,
                                    "f_TPR": f"r{window_seconds}", "sortBy": "DD"}
    if search.distance is not None:
        params["distance"] = search.distance
    params["start"] = start
    return f"{SEARCH_URL}?{urlencode(params)}"


# ------------------------------------------------------------------ parsing

_JOB_URN = re.compile(r"^urn:li:jobPosting:(\d+)$")
_AGO = re.compile(r"(\d+)\s+(minute|hour|day|week|month)s?\s+ago", re.I)
_UNITS = {"minute": timedelta(minutes=1), "hour": timedelta(hours=1), "day": timedelta(days=1),
          "week": timedelta(weeks=1), "month": timedelta(days=30)}
_CLOSED = re.compile(r"no longer accepting applications", re.I)


def _clean(value: object) -> str:
    return " ".join(value.split()) if isinstance(value, str) else ""


def posted_at(ago: str | None, listed: str | None, observed: datetime) -> str | None:
    """When a posting went up: "4 minutes ago" against retrieval time, else the listed date.

    Minutes and hours are exact enough to use; "3 days ago" is no better than
    the card's own date, which is used when present.
    """
    text = _clean(ago).lower()
    if text.startswith("just now"):
        return to_iso(observed)
    match = _AGO.search(text)
    if match and match.group(2).lower() in ("minute", "hour"):
        return to_iso(observed - int(match.group(1)) * _UNITS[match.group(2).lower()])
    if listed and parse(listed) is not None:
        return to_iso(parse(listed))
    if match:
        return to_iso(observed - int(match.group(1)) * _UNITS[match.group(2).lower()])
    return None


def parse_cards(cards: list, search: Search, observed: datetime) -> tuple[list[NormalizedJob], dict]:
    """Search-page cards to NormalizedJobs, plus stats.

    A card without a job id, title or company counts as bad, so a layout change
    shows up. An internship term keeps only internship titles (not_intern).
    """
    stats = {"cards": len(cards), "kept": 0, "bad_cards": 0, "not_intern": 0}
    interns_only = is_internship_title(search.term)
    jobs: list[NormalizedJob] = []
    for card in cards:
        card = card if isinstance(card, dict) else {}
        match = _JOB_URN.match(_clean(card.get("urn")))
        title, company = _clean(card.get("title")), _clean(card.get("company"))
        if not (match and title and company):
            stats["bad_cards"] += 1
            continue
        if interns_only and not is_internship_title(title):
            stats["not_intern"] += 1
            continue
        job_id = match.group(1)
        salary = _clean(card.get("salary")) or None
        jobs.append(NormalizedJob(
            source="linkedin",
            source_job_id=job_id,
            company=company,
            title=title,
            url=f"{VIEW_URL}{job_id}",
            location=_clean(card.get("location")) or None,
            posted_at=posted_at(card.get("ago"), card.get("date"), observed),
            season=season_from(title),
            description=f"Pay (listed on LinkedIn): {salary}" if salary else None,
            observed_at=to_iso(observed),
            raw={"id": job_id, "search": search.name, "listed": card.get("date"),
                 "listed_ago": _clean(card.get("ago")) or None, "salary": salary},
        ))
    stats["kept"] = len(jobs)
    return jobs, stats


def apply_detail(job: NormalizedJob, detail: dict) -> None:
    """Fill in the description, job criteria, apply route and closed flag from a posting page."""
    text = html_to_text(detail.get("description_html"))
    if text:
        salary = job.raw.get("salary") if job.raw else None
        job.description = f"Pay (listed on LinkedIn): {salary}\n\n{text}" if salary else text
    criteria = {}
    for pair in detail.get("criteria") or []:
        if isinstance(pair, list) and len(pair) == 2 and _clean(pair[0]) and _clean(pair[1]):
            criteria[_clean(pair[0]).lower()] = _clean(pair[1])
    if job.raw is not None:
        job.raw.update({
            "employment_type": criteria.get("employment type"),
            "seniority": criteria.get("seniority level"),
            "job_function": criteria.get("job function"),
            "industries": criteria.get("industries"),
            "apply": "offsite" if detail.get("offsite") else "linkedin",
        })
    job.closed = bool(_CLOSED.search(_clean(detail.get("topcard"))))


# ------------------------------------------------------------------- browser

_PROBE = """() => {
  const text = (el) => el ? el.textContent.replace(/\\s+/g, ' ').trim() : null;
  const cards = [...document.querySelectorAll('[data-entity-urn^="urn:li:jobPosting:"]')].map((card) => {
    const time = card.querySelector('time');
    return {
      urn: card.getAttribute('data-entity-urn'),
      title: text(card.querySelector('.base-search-card__title')),
      company: text(card.querySelector('.base-search-card__subtitle')),
      location: text(card.querySelector('.job-search-card__location')),
      salary: text(card.querySelector('.job-search-card__salary-info')),
      date: time ? time.getAttribute('datetime') : null,
      ago: text(time),
    };
  });
  const markup = document.querySelector('.show-more-less-html__markup');
  return {
    url: location.href,
    ready: document.readyState,
    title: document.title,
    challenge: !!document.querySelector('meta[http-equiv="refresh" i]'),
    text: document.body ? document.body.innerText.slice(0, 2000) : '',
    cards,
    detail: markup ? {
      description_html: markup.innerHTML,
      criteria: [...document.querySelectorAll('.description__job-criteria-item')].map((item) => [
        text(item.querySelector('.description__job-criteria-subheader')),
        text(item.querySelector('.description__job-criteria-text')),
      ]),
      offsite: !!document.querySelector('[data-svg-class-name*="offsite-apply"]'),
      topcard: text(document.querySelector('.top-card-layout')),
    } : null,
  };
}"""


def _on_guest_pages(url: str) -> bool:
    parts = urlsplit(url)
    return parts.hostname in ("www.linkedin.com", "linkedin.com") and parts.path.startswith("/jobs-guest/")


@contextmanager
def firefox_pages(settings: Settings, *, wait: float = CHALLENGE_WAIT) -> Iterator[PageLoader]:
    """Headless Firefox on its own profile; yields a loader for one guest page at a time.

    The loader returns once the page shows job cards or a posting, or has
    finished loading without LinkedIn's 429 check (an empty or changed page,
    which the adapter judges). Leaving the guest pages is a BotCheck; a check
    still showing after `wait` seconds is RateLimited.
    """
    profile = settings.data_dir / PROFILE_DIR
    profile.mkdir(parents=True, exist_ok=True)
    with headless_firefox(settings, profile_dir=profile) as bidi:
        tab = open_tab(bidi, background=True)

        def load(url: str) -> dict:
            try:
                tab.goto(url)
            except ConnectionLost:
                raise
            except BidiError as exc:
                raise HttpError(f"Firefox could not load the page: {exc}") from None
            deadline = time.monotonic() + wait
            while True:
                try:
                    seen = tab.main.call(_PROBE) or {}
                except ConnectionLost:
                    raise
                except BidiError:
                    seen = {}                    # the check reloads mid-call; look again
                if seen.get("cards") or seen.get("detail"):
                    return seen
                if seen.get("url") and not _on_guest_pages(seen["url"]):
                    raise BotCheck(f"LinkedIn sent the browser to {urlsplit(seen['url']).path or '/'} "
                                   f"(sign-in wall or block), not the guest page")
                if seen.get("ready") == "complete" and not seen.get("challenge"):
                    return seen
                if time.monotonic() >= deadline:
                    if seen.get("challenge"):
                        raise RateLimited(f"LinkedIn answered 429 and its browser check did not clear "
                                          f"within {wait:.0f}s")
                    raise HttpError(f"the page did not finish loading within {wait:.0f}s")
                time.sleep(1.0)

        try:
            yield load
        finally:
            try:
                tab.close()
            except BidiError:
                pass


# ------------------------------------------------------------------- adapter


def read_options(options: dict) -> dict[str, int | list[str]]:
    """The validated options; ValueError names the first bad one."""
    values: dict[str, int | list[str]] = {}
    for key, (default, low, high) in LIMITS.items():
        value = options.get(key, default)
        if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
            raise ValueError(f"{key} must be an integer between {low} and {high}")
        values[key] = value
    locations = options.get("locations", DEFAULT_LOCATIONS)
    if not isinstance(locations, list) or not all(isinstance(p, str) and p.strip() for p in locations):
        raise ValueError("locations must be a list of place names")
    values["locations"] = [" ".join(place.split()) for place in locations] or DEFAULT_LOCATIONS
    return values


class LinkedInAdapter:
    name = "linkedin"

    def __init__(
        self,
        ctx: DiscoverContext,
        *,
        pages: PageSession | None = None,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], datetime] | None = None,
    ) -> None:
        self.ctx = ctx
        self.pages = pages
        self.sleep = sleep
        self.clock = clock or now

    def _firefox(self) -> AbstractContextManager[PageLoader]:
        if self.ctx.settings is None:
            raise HttpError("no workspace settings, so no browser profile directory")
        return firefox_pages(self.ctx.settings)

    def fetch(self, since: datetime | None) -> AdapterResult:
        """Each planned search's newest pages, then posting pages for the first `max_details`.

        A sign-in wall, block or uncleared 429 check ends the run; postings
        already read are kept and the run is partial. Other failures make the
        search (or the details) partial.
        """
        source = self.ctx.config.sources.sources.get(self.name)
        stats: dict = {"complete_snapshot": False, "searches": [], "duplicates": 0, "not_tried": 0,
                       "details": 0, "details_failed": 0, "capped": 0}
        try:
            options = read_options(source.options if source else {})
        except ValueError as exc:
            return AdapterResult([], "error", str(exc), stats=stats)
        plan = plan_searches(self.ctx.config.tracks.tracks, options["locations"], options["max_searches"])
        if not plan:
            return AdapterResult([], "error", "No track selects linkedin with search_terms", stats=stats)
        interval = max(MIN_INTERVAL, source.min_interval_seconds if source else MIN_INTERVAL)

        by_id: dict[str, NormalizedJob] = {}
        outcomes: list[BoardOutcome] = []
        stopped: str | None = None
        try:
            with (self.pages or self._firefox)() as load:
                last_load: float | None = None

                def paced(url: str) -> dict:
                    nonlocal last_load
                    if last_load is not None:
                        self.sleep(max(0.0, interval - (time.monotonic() - last_load)))
                    try:
                        return load(url)
                    finally:
                        last_load = time.monotonic()

                for index, search in enumerate(plan):
                    outcome, stopped = self._search(paced, search, options, by_id, stats)
                    outcomes.append(outcome)
                    if stopped:
                        stats["not_tried"] = len(plan) - index - 1
                        break
                if not stopped and options["max_details"]:
                    outcomes.append(self._details(paced, list(by_id.values())[:options["max_details"]], stats))
        except (BrowserError, BidiError, HttpError) as exc:   # no Firefox, or it died mid-run
            outcomes.append(BoardOutcome("headless Firefox", "error", error=f"{type(exc).__name__}: {exc}"))

        status, error = summarize_boards(outcomes)
        jobs = list(by_id.values())
        if jobs and status in ("error", "rate_limited"):
            status = "partial"
        if stopped and stats["not_tried"]:
            error = f"{error}; stopped with {stats['not_tried']} of {len(plan)} searches not tried"
        stats.update({"planned_searches": len(plan), "kept": len(jobs),
                      "posted_within_seconds": options["posted_within_seconds"]})
        return AdapterResult(jobs, status, error, stats=stats, boards=outcomes)

    def _search(self, load: PageLoader, search: Search, options: dict, by_id: dict[str, NormalizedJob],
                stats: dict) -> tuple[BoardOutcome, str | None]:
        """Up to `max_pages` pages of one search; (its outcome, why the run must stop or None)."""
        record = {"search": search.name, "pages": 0, "cards": 0, "kept": 0, "bad_cards": 0, "not_intern": 0}
        stats["searches"].append(record)
        kept = 0
        start = 0
        for _ in range(options["max_pages"]):
            url = search_url(search, window_seconds=options["posted_within_seconds"], start=start)
            try:
                seen = load(url)
            except (BotCheck, RateLimited) as exc:
                record["error"] = str(exc)
                status = "rate_limited" if isinstance(exc, RateLimited) else "error"
                return BoardOutcome(search.name, status, kept, error=str(exc)), str(exc)
            except (HttpError, ValueError) as exc:
                record["error"] = str(exc)
                return BoardOutcome(search.name, "partial" if kept else "error", kept,
                                    error=f"{type(exc).__name__}: {exc}"), None
            record["pages"] += 1
            cards = seen.get("cards") if isinstance(seen.get("cards"), list) else []
            if not cards:
                if _clean(seen.get("text")):
                    return BoardOutcome(search.name, "partial" if kept else "error", kept,
                                        error="page has text but no job cards (layout changed?)"), None
                break                             # an empty page: no (more) postings in the window
            found, page = parse_cards(cards, search, self.clock())
            for key in ("cards", "bad_cards", "not_intern"):
                record[key] += page[key]
            for job in found:
                if job.source_job_id in by_id:
                    stats["duplicates"] += 1
                    continue
                by_id[job.source_job_id] = job
                kept += 1
            record["kept"] = kept
            if page["bad_cards"] == len(cards):
                return BoardOutcome(search.name, "partial" if kept else "error", kept,
                                    error=f"{len(cards)} malformed job cards (layout changed?)"), None
            if len(cards) < PAGE_SIZE:
                break
            start += len(cards)
        else:
            stats["capped"] += 1                  # max_pages full pages: older postings not read
            record["capped"] = True
        if record["bad_cards"]:
            return BoardOutcome(search.name, "partial", kept,
                                error=f"{record['bad_cards']} malformed job cards"), None
        return BoardOutcome(search.name, "ok", kept), None

    def _details(self, load: PageLoader, jobs: list[NormalizedJob], stats: dict) -> BoardOutcome:
        """Posting pages for `jobs`; a block stops the rest, other failures are counted."""
        problems: list[str] = []
        for index, job in enumerate(jobs):
            try:
                seen = load(DETAIL_URL + job.source_job_id)
            except (BotCheck, RateLimited) as exc:
                stats["details_failed"] += len(jobs) - index
                problems.append(f"stopped after {index} of {len(jobs)}: {exc}")
                break
            except (HttpError, ValueError) as exc:
                stats["details_failed"] += 1
                problems.append(f"{job.source_job_id}: {exc}")
                continue
            detail = seen.get("detail")
            if not isinstance(detail, dict):
                stats["details_failed"] += 1
                problems.append(f"{job.source_job_id}: no description on the posting page (layout changed?)")
                continue
            apply_detail(job, detail)
            stats["details"] += 1
        if not problems:
            return BoardOutcome("posting details", "ok", stats["details"])
        detail = "; ".join(problems[:3])
        return BoardOutcome("posting details", "partial" if stats["details"] else "error",
                            stats["details"], error=f"{stats['details_failed']} of {len(jobs)} failed: {detail}")
