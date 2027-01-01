"""What each posting says, for the filters in Jobs: pay, deadline, season, place, who may apply, skills.

The reading is that of kalebtkim/internships (kitty.vendor.internships.extract): fixed rules over the posting's own words,
no model. What a posting does not say stays empty. `read` goes over the open postings that are new or changed, newest
first; the front filters and counts by the table (server/src/jobs/facts.rs).
"""
from __future__ import annotations

import hashlib
import json
import re
import sqlite3
import time
from collections import defaultdict
from collections.abc import Callable, Iterable

from kitty.dates import now, parse
from kitty.db.connection import transaction
from kitty.vendor.internships import extract

#: Another number reads every posting again: for a change here or in extract.py.
VERSION = 2
AT_ONCE = 40

_LISTS = ("seasons", "states", "years", "skills", "majors", "flags")
_COLUMNS = ("job_id", "read_from", "pay", "pay_low", "pay_high", "deadline", "seasons", "place", "states", "years", "undergrad", "who", "field", "skills", "majors", "gpa",
            "weeks", "flags")
_SEASON = re.compile(r"(?:Winter|Spring|Summer|Fall) 20\d\d")
_YEAR = re.compile(r"\b20\d\d\b")
#: The month a season ends in. A winter may begin in January or in December.
_ENDS = {"Spring": 5, "Summer": 8, "Fall": 12, "Winter": 12}
_US = re.compile(r"\s*(?:us|usa|united states(?: of america)?)\s*", re.I)
_A = {"hour": "an hour", "day": "a day", "week": "a week", "month": "a month", "year": "a year"}


def _read_from(job: sqlite3.Row) -> str:
    return hashlib.blake2b(json.dumps([VERSION, job["title"], job["location"], job["is_remote"], job["country"], job["jd_hash"]]).encode(), digest_size=12).hexdigest()


def _reported(raws: Iterable[str]) -> dict:
    """The pay a source keeps beside the posting: the `salary` cell of a list, or hiring.cafe's hourly `comp`."""
    for raw in raws:
        try:
            found = json.loads(raw)
        except ValueError:
            continue
        salary, comp = (found.get("salary"), found.get("comp")) if isinstance(found, dict) else (None, None)
        if isinstance(salary, str) and salary.strip():
            return {"salary_summary": salary}
        rates = [rate for rate in (comp.get("hourly_min"), comp.get("hourly_max")) if type(rate) in (int, float) and rate > 0] if isinstance(comp, dict) else []
        if rates:
            return {"salary_min": min(rates), "salary_max": max(rates), "salary_period": "hour"}
    return {}


def _money(amount: float) -> str:
    """Cents only where they count: in a rate by the hour."""
    return f"${amount:,.0f}" if amount == int(amount) or amount >= 250 else f"${amount:,.2f}"


def _seasons(title: str, text: str) -> list[str]:
    """The terms a posting names that are not over: its title's, else the first three of its text.

    Not `extract.terms`: that takes only Winter and Fall of the running year, so on New Year it drops the coming summer."""
    today = now()
    season, year = extract.SEASON.search(title), _YEAR.search(title)
    for words in (title, f"{season[0]} {year[0]}" if season and year else "", text):
        named = [((found[1] or found[4]).capitalize().replace("Autumn", "Fall"), 2000 + int(found[2] or found[3])) for found in extract.TERM.finditer(words)]
        coming = dict.fromkeys(f"{name} {of}" for name, of in named if (of, _ENDS[name]) >= (today.year, today.month))
        if coming:
            return list(coming)[:3]
    return []


def _facts(job: sqlite3.Row, raws: Iterable[str]) -> dict:
    title, location, text = job["title"], job["location"] or "", extract.plain(job["jd_text"])[:20000]
    country = job["country"]
    iso = None if not country else "US" if _US.fullmatch(country) else "CA" if country.strip().lower() in ("ca", "canada") else "other"
    # Its own words first: a list can give every job of a company the same average.
    pay = extract.pay({"country_iso": iso}, text) or extract.pay({**_reported(raws), "country_iso": iso}, "")
    who = extract.eligibility(title, text)
    posted = parse(job["posted_at"]) or parse(job["first_seen_at"])
    deadline = extract.deadline(None, posted.date() if posted else None, text)
    season = _SEASON.fullmatch(job["season"] or "")
    rate = extract.TO_HOUR[pay["per"]] if pay else 1
    found = {
        "pay": (f"{_money(pay['lo'])}{'' if pay['hi'] == pay['lo'] else f' to {_money(pay['hi'])}'} {_A[pay['per']]}{'' if pay['cur'] == 'USD' else f' ({pay['cur']})'}") if pay else "",
        "pay_low": round(pay["lo"] / rate, 2) if pay else None, "pay_high": round(pay["hi"] / rate, 2) if pay else None,
        "deadline": deadline.isoformat() if deadline else None,
        "seasons": [season[0]] if season else _seasons(title, text),
        "place": extract.workplace({"is_remote": job["is_remote"], "location": location}, title, text), "states": extract.states(location),
        "years": [name for at, name in enumerate(extract.LEVELS) if who["lv"] >> at & 1], "undergrad": int(who["any_ug"]), "who": who["why"],
        "field": extract.category(title, None),
        "skills": [name for name, pattern in extract.SKILLS if pattern.search(text) or pattern.search(title)],
        "majors": [name for name, pattern in extract.MAJORS if pattern.search(text)],
        "gpa": extract.gpa(text), "weeks": extract.duration_weeks(text), "flags": sorted(extract.flags(title, text, bool(pay), who["assoc"])),
    }
    return found | {name: f"|{'|'.join(found[name])}|" if found[name] else "" for name in _LISTS} | {"job_id": job["id"], "read_from": _read_from(job)}


def read(conn: sqlite3.Connection, job_ids: Iterable[int] | None = None, *, stop: Callable[[], bool] = lambda: False, rest: float = 0.0) -> int:
    """Read the open postings (or those of `job_ids`) whose facts are missing or old, a few at a time, with `rest` seconds between; how many were read."""
    known = dict(conn.execute("SELECT job_id, read_from FROM job_facts"))
    stale = [job["id"] for job in conn.execute(
        "SELECT id, title, location, is_remote, country, jd_hash FROM jobs WHERE is_active = 1 AND (?1 IS NULL OR id IN (SELECT value FROM json_each(?1))) "
        "ORDER BY COALESCE(posted_at, first_seen_at) DESC, id DESC", (None if job_ids is None else json.dumps(list(job_ids)),),
    ) if known.get(job["id"]) != _read_from(job)]
    done = 0
    for at in range(0, len(stale), AT_ONCE):
        if stop():
            break
        ids = json.dumps(stale[at:at + AT_ONCE])
        raws = defaultdict(list)
        for row in conn.execute("SELECT job_id, raw_json FROM job_sources WHERE job_id IN (SELECT value FROM json_each(?)) AND raw_json IS NOT NULL "
                                "ORDER BY last_seen_at DESC, id DESC", (ids,)):
            raws[row["job_id"]].append(row["raw_json"])
        found = [_facts(job, raws[job["id"]]) for job in conn.execute("SELECT * FROM jobs WHERE id IN (SELECT value FROM json_each(?))", (ids,)).fetchall()]
        with transaction(conn, immediate=True):
            there = {row[0] for row in conn.execute("SELECT id FROM jobs WHERE id IN (SELECT value FROM json_each(?))", (ids,))}
            conn.executemany(f"INSERT OR REPLACE INTO job_facts({', '.join(_COLUMNS)}) VALUES ({', '.join(f':{name}' for name in _COLUMNS)})",
                             [one for one in found if one["job_id"] in there])
        done += len(found)
        if rest:
            time.sleep(rest)
    return done


def listed(conn: sqlite3.Connection, job_ids: Iterable[int]) -> dict[int, dict]:
    """The facts of these jobs, by job; without one that was not read yet."""
    rows = conn.execute("SELECT * FROM job_facts WHERE job_id IN (SELECT value FROM json_each(?))", (json.dumps(list(job_ids)),))
    return {row["job_id"]: {name: [part for part in row[name].split("|") if part] if name in _LISTS else bool(row[name]) if name == "undergrad" else row[name]
                            for name in _COLUMNS[2:]} for row in rows}
