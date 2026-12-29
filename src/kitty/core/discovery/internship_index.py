"""kalebtkim/internships: an index of US internships that undergraduates can apply to.

It reads employers' own job boards and many lists, drops what is abroad,
graduate-only or closed, and republishes the rest every few minutes. Where, its
owner says: `options.address` in sources.yaml. meta.json there names the current
us-<stamp>.json and the vocabularies; that file holds one list per column, as
emit() in the project's pipeline/build.py writes it. Two older builds stay up, so
the named file is there.

The index has no posting text, only facts read from it (class years, pay, GPA,
deadline, term) and a link, usually to the employer. Text comes from the
employer's own page later (`kitty refresh --missing-text`).

A changed layout or a file far too short is an error, so it closes nothing.
"""

from __future__ import annotations

import re
from datetime import datetime

from kitty.core.discovery.base import AdapterResult, NormalizedJob
from kitty.core.discovery.context import DiscoverContext
from kitty.core.discovery.http import HttpError, RateLimited
from kitty.core.discovery.text import season_from, unix_to_iso
from kitty.dates import parse, to_iso

COLUMNS = ("id", "co", "t", "loc", "wp", "hr", "post", "dl", "lv", "ug", "cat", "term", "gpa", "src", "url")
#: The project refuses to publish fewer postings, so a shorter file is a broken one.
FEWEST_ROWS = 3000
#: Its workplace codes: 1 on-site, 2 hybrid, 3 remote; 0 is not stated.
_REMOTE = {1: False, 2: False, 3: True}
#: Where the index found a posting that is a copy: its link is not the employer's own page.
_COPIES = {"acm", "builtin", "efinancial", "glassdoor", "hiringcafe", "hn", "ieee", "indeed", "linkedin",
           "swe", "wellfound", "weworkremotely", "ycombinator"}
#: Y Combinator's postings link to a login page that names the public one.
_YC_LOGIN = re.compile(r"^https://account\.ycombinator\.com/.*signup_job_id%3D(\d+)")
_UNDERCLASS = {"Freshman", "Sophomore"}
_UPPERCLASS = ("Junior", "Senior")


def _pay(hourly: list[float] | int) -> str | None:
    """'$31.50 - $40/hr' from the index's [low, high] dollars an hour; 0 is not stated."""
    if not hourly:
        return None
    low, high = (f"${value:g}" if value == int(value) else f"${value:.2f}" for value in hourly)
    return f"{low}/hr" if low == high else f"{low} - {high}/hr"


def parse_index(meta: dict, columns: dict) -> tuple[list[NormalizedJob], dict]:
    """The index's files to NormalizedJobs, plus stats. ValueError when they are not what we know."""
    if not isinstance(columns, dict) or not isinstance(meta.get("vocab"), dict):
        raise ValueError("unknown layout")
    missing = [name for name in COLUMNS if name not in columns]
    if missing:
        raise ValueError(f"columns missing: {', '.join(missing)}")
    size = len(columns["id"])
    uneven = [name for name in COLUMNS if len(columns[name]) != size]
    if uneven:
        raise ValueError(f"columns of another length: {', '.join(uneven)}")
    if size < FEWEST_ROWS:
        raise ValueError(f"only {size} postings, far too few")

    companies, found_on, terms = (meta["vocab"][name] for name in ("co", "src", "term"))
    levels, categories = meta["levels"], meta["cats"]
    jobs = []
    for row in zip(*(columns[name] for name in COLUMNS)):
        ident, co, title, location, wp, hourly, posted, deadline, lv, any_year, cat, term, gpa, src, url = row
        years = [name for bit, name in enumerate(levels) if lv >> bit & 1]
        raw = {"id": ident, "category": categories[cat], "found_on": found_on[src]}
        if years:
            raw["years"] = years
        if pay := _pay(hourly):
            raw["salary"] = pay
        if gpa:
            raw["gpa"] = gpa
        upper = [f"{name.lower()}s" for name in _UPPERCLASS if name in years]
        if upper and not any_year and not _UNDERCLASS & set(years):
            raw["eligibility_note"] = f"The index says it is for {' or '.join(upper)}."
        closes = parse(deadline) if deadline else None
        if startup := _YC_LOGIN.match(url):
            url = f"https://www.workatastartup.com/jobs/{startup.group(1)}"
        jobs.append(NormalizedJob(
            source="kaleb_index",
            source_job_id=ident,
            company=companies[co],
            title=title,
            url=url,
            apply_url=None if found_on[src] in _COPIES else url,
            location=location or None,
            is_remote=_REMOTE.get(wp),
            country="United States",                   # it holds nothing else, also where the place reads "US | BR"
            posted_at=unix_to_iso(posted),
            deadline_at=to_iso(closes) if closes else None,
            season=season_from(terms[term[0]]) if len(term) == 1 else season_from(title),
            raw=raw,
        ))
    return jobs, {"rows": size, "stamp": meta.get("stamp")}


class InternshipIndexAdapter:
    name = "kaleb_index"

    def __init__(self, ctx: DiscoverContext) -> None:
        self.ctx = ctx

    def fetch(self, since: datetime | None) -> AdapterResult:
        source = self.ctx.config.sources.sources.get(self.name)
        address = source.options.get("address") if source else None
        if not address:
            return AdapterResult([], "error", "no address in sources.yaml kaleb_index.options.address")
        base, http = f"{address.rstrip('/')}/", self.ctx.http_for(self.name)
        try:
            meta = http.get_json(base + "meta.json")
            jobs, stats = parse_index(meta, http.get_json(base + meta["sets"]["us"]["file"]))
        except RateLimited as exc:
            return AdapterResult([], "rate_limited", str(exc))
        except (HttpError, ValueError, LookupError, TypeError) as exc:
            return AdapterResult([], "error", f"{type(exc).__name__}: {exc}")
        for job in jobs:
            job.observed_at = getattr(http, "retrieved_at", None)
        return AdapterResult(jobs, "ok", stats=stats)
