"""Questions the app answers by itself, by showing (:mod:`~kitty.core.rika.show_tools`): no model, no waiting, no cost.

"When", "where" or "find", and then nothing but the name of something that is in the calendar, in the notes or among the
jobs, with a stretch of time if one likes: "when do i have physics", "when are my exams in feb", "find the page with the
rocket equation". Every word has to be understood. One that is not, two things it may mean, an answer that would not fit
on one page: then there is doubt, :func:`answer` is None and the question goes to Rika.
"""
from __future__ import annotations

import re
import sqlite3
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from kitty.core import notes
from kitty.core.rika import hand, show_tools
from kitty.core.rika.show_tools import Spot, monday, month
from kitty.core.rika.tools import Result

#: A question is short; a longer one says more than a name.
MAX_WORDS = 16
#: At most so many jobs of one company are shown, and lines of one page.
JOBS, LINES = 8, 6

_TOKEN = re.compile(r"[^\W\d_]+|\d+")
WHEN = {"when", "whens", "wehn", "whne", "hwen"}
WHERE = {"where", "wheres", "wher", "whre", "hwere"}
FIND = {"find", "fnd", "fidn"}
#: Said before the question, and adds nothing to it.
HELLO = {"hey", "hi", "ok", "okay", "rika", "please", "pls", "so", "um", "uh", "can", "could", "you"}
#: Words that hold a question together and say nothing about what is looked for.
GLUE = set("""do does is are r am i im ill we my our me the have got has be at of with about for on in to go again please pls
 called named that which has s where""".split())
#: Said of a thing that is not known yet, or of more than one: nothing to point at.
DOUBT = {"a", "an", "some", "any", "new", "and", "or", "not", "no", "was", "were", "did", "had", "last", "next", "first", "before",
         "after", "between", "until", "without", "free", "over", "end", "ends"}
STARTS = {"start", "starts", "begin", "begins"}
#: What kind of thing is meant.
PAGE = {"page", "pages", "note", "notes"}
JOB = {"job", "jobs", "posting", "role", "internship", "position"}
SENT = {"application", "applications", "applied"}
#: A name for anything that stands in the calendar.
MEETING = {"class", "classes", "lecture", "lectures", "lesson", "lessons", "course", "event", "appointment", "appointments", "meeting", "meetings"}
TEST = {"exam", "test", "midterm", "final", "quiz"}
DUE = {"due", "deadline"}
MONTHS = ("january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december")
DAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
TOMORROW = {"tomorrow", "tmrw", "tmr", "tomorow", "tommorow", "tommorrow"}
#: How a class's code is said in full.
CODES = {
    "acct": ("accounting",), "anth": ("anthropology",), "astr": ("astronomy",), "biol": ("biology", "bio"), "chem": ("chemistry",),
    "comm": ("communication",), "csce": ("computer", "science", "cs"), "econ": ("economics",), "engl": ("english",),
    "engr": ("engineering",), "finc": ("finance",), "geog": ("geography",), "geol": ("geology",), "hist": ("history",),
    "math": ("mathematics", "maths"), "mgmt": ("management",), "musc": ("music",), "phil": ("philosophy",), "phys": ("physics",),
    "pols": ("political", "politics"), "psyc": ("psychology", "psych"), "soci": ("sociology",), "span": ("spanish",), "stat": ("statistics", "stats"),
}


#: Words that end in s and are still one thing.
ONE = {*CODES, *(word for full in CODES.values() for word in full)}


class Doubt(Exception):
    """Something of that name is there, but not one answer."""


def words(text: str) -> list[str]:
    return _TOKEN.findall(re.sub(r"['’]s\b|['’]", "", text.casefold()))


def _single(word: str) -> str:
    """The word for one of them: exams, quizzes, studies."""
    if word.endswith("zzes"):
        return word[:-3]
    if len(word) > 4 and word.endswith("ies"):
        return word[:-3] + "y"
    return word[:-1] if len(word) > 3 and word.endswith("s") and not word.endswith("ss") else word


def _slip(one: str, other: str) -> bool:
    """Whether they differ by one slip of the finger: a letter too many, missing, wrong, or two that changed places."""
    if min(len(one), len(other)) < 5 or abs(len(one) - len(other)) > 1 or one[0] != other[0] and sorted(one) != sorted(other):
        return False
    at = next((n for n, (a, b) in enumerate(zip(one, other, strict=False)) if a != b), min(len(one), len(other)))
    a, b = one[at:], other[at:]
    return a[1:] == b[1:] or a[1:] == b or a == b[1:] or (a[:2] == b[:2][::-1] and a[2:] == b[2:])


def _fit(said: str, own: str) -> int | None:
    """How well one word names another: 0 it is that word, 1 its beginning, 2 a slip of the finger from it."""
    full = CODES.get(own, ())
    if said == own or _single(said) == _single(own) or said in full or (_single(said) in ("exam", "test") and _single(own) in TEST):
        return 0
    if said.isdigit() or own.isdigit():
        return None
    if len(said) >= 3 and any(one.startswith(said) for one in (own, *full)):
        return 1
    return 2 if any(_slip(said, one) for one in (own, *full)) else None


def _named(name: list[str], things: Iterable[tuple[object, set[str]]]) -> list:
    """The things whose words hold every word of `name`, only the best fit; none when a slip may mean two words."""
    best, found, slips = 2, [], {}
    for thing, own in things:
        worst, meant = 0, {}
        for said in name:
            fits = [(fit, one) for one in own if (fit := _fit(said, one)) is not None]
            if not fits:
                break
            fit, meant[said] = min(fits)
            worst = max(worst, fit)
        else:
            if worst < best:
                best, found, slips = worst, [], {}
            if worst == best:
                found.append(thing)
                for said, one in meant.items():
                    slips.setdefault(said, set()).add(one)
    return [] if best == 2 and any(len(one) > 1 for one in slips.values()) else found


# What is asked ----------------------------------------------------------------

@dataclass(frozen=True)
class Question:
    asks: str  # when, where or find
    name: tuple[str, ...]
    #: page, job, sent (an application) or event, when it was said.
    kind: str | None
    #: Until when, and the days that count; None for the next time.
    days: tuple[date, date] | None
    month: bool
    #: More than one is asked for: all of them have to be shown.
    several: bool
    have: bool
    due: bool
    starts: bool


def _month(word: str) -> int | None:
    found = [n for n, name in enumerate(MONTHS, 1) if word == name or word == name[:3] or word == "sept" and n == 9 or _slip(word, name)]
    return found[0] if len(found) == 1 else None


def read(text: str, today: date) -> Question | None:
    """What a text asks for, or None when it is no such question."""
    said = words(text)
    while said and said[0] in HELLO:
        said = said[1:]
    if not 2 <= len(said) <= MAX_WORDS:
        return None
    head, rest = said[0], said[1:]
    if head in ("what", "which") and rest[0] in ("time", "day", "days"):
        asks, rest = "when", rest[1:]
    elif head in ("what", "which") and rest[0] in PAGE:
        asks = "find"
    else:
        asks = "when" if head in WHEN else "where" if head in WHERE else "find" if head in FIND else ""
    if not asks or DOUBT.intersection(rest) - {"next"}:
        return None
    days, whole, left = None, False, []
    at = 0
    while at < len(rest):
        word, following = rest[at], rest[at + 1] if at + 1 < len(rest) else ""
        span: tuple[date, date] | None = None
        taken = 1
        if word in ("this", "next") and following in ("week", "month"):
            taken = 2
            if following == "week":
                first = monday(today) + timedelta(days=7 * (word == "next"))
                span = first, first + timedelta(days=7)
            else:
                span = month(today if word == "this" else month(today)[1])
                whole = True
        elif word in ("in", "this") and (number := _month(following)):
            taken, whole = 2, True
            span = month(date(today.year + (number < today.month), number, 1))
        elif word == "today" or word in TOMORROW:
            day = today + timedelta(days=word != "today")
            span = day, day + timedelta(days=1)
        elif word in DAYS:
            day = today + timedelta(days=(DAYS.index(word) - today.weekday()) % 7)
            span = day, day + timedelta(days=1)
        if span:
            if days:
                return None
            days = span
        elif word == "next":  # the next one only: she says which
            return None
        else:
            left.append(word)
        at += taken
    # "page" and "job" say where to look; what is said after them is the name.
    kinds = [("page", PAGE), ("job", JOB), ("sent", SENT)]
    kind = next((name for word in left for name, names in kinds if word in names), None)
    if kind:
        drop = {"page": PAGE, "job": JOB | SENT, "sent": JOB | SENT}[kind]
        left = [word for word in left if word not in drop]
    name = tuple(word for word in left if word not in GLUE | STARTS | DUE)
    return Question(asks, name, kind, days, whole, "is" not in left and head != "whens" and any(_single(word) != word and word not in ONE for word in name),
                    "have" in left, bool(DUE.intersection(left)), bool(STARTS.intersection(left))) if name else None


# What there is ----------------------------------------------------------------

def _in_calendar(app, conn: sqlite3.Connection, ask: Question, today: date) -> Result | None:
    subjects = {row["id"]: row["name"] for row in conn.execute("SELECT id,name FROM study_subjects")}
    events = [(row, {*words(row["title"]), *words(subjects.get(row["subject"] or row["calendar_subject"], ""))}) for row in conn.execute(
        "SELECT e.id,e.title,json_extract(e.data,'$.rrule') AS rrule,json_extract(e.data,'$.all_day') AS all_day,"
        "json_extract(e.data,'$.subject_id') AS subject,c.subject_id AS calendar_subject FROM calendar_events e"
        " JOIN calendar_calendars c ON c.id=e.calendar_id WHERE e.deleted=0 AND c.deleted=0 AND c.visible=1")]
    name = list(ask.name)
    found = _named(name, events)
    if not found and len(bare := [word for word in name if word not in MEETING]) < len(name) and bare:
        found = _named(bare, events)
    tasks = [] if ask.have else _named(name, [(row, set(words(row["title"]))) for row in conn.execute(
        "SELECT id,json_extract(data,'$.title') AS title FROM calendar_tasks WHERE deleted=0"
        " AND json_extract(data,'$.status') IN ('todo','doing') AND json_extract(data,'$.due')<>''")])
    if tasks and (ask.due or not found):
        found, ids = [], {row["id"] for row in tasks}
        look = lambda start, end: show_tools.spots(app, conn, (), ids, start, end)  # noqa: E731
    elif found and not ask.due:
        if ask.starts and any(row["all_day"] for row in found):
            raise Doubt  # "when does the semester start" is not every day it is named on
        ids = {row["id"] for row in found}
        look = lambda start, end: show_tools.spots(app, conn, ids, (), start, end)  # noqa: E731
    else:
        return None
    if ask.days:
        here = look(*ask.days)
        if not here:
            raise Doubt
        return (show_tools.in_month if ask.month else show_tools.in_week)(here)
    ahead = look(today, today + show_tools.AHEAD)
    if not ahead:
        raise Doubt
    first = monday(ahead[0].day)
    if ask.several and not (any(row["rrule"] for row in found) or _repeats(ahead)):
        # All of them or none: a page that shows only some would say there are no more.
        if ahead[-1].day >= first + timedelta(days=7):
            if ahead[-1].day >= month(ahead[0].day)[1]:
                raise Doubt
            return show_tools.in_month(ahead)
    return show_tools.in_week(look(first, first + timedelta(days=7)))


def _repeats(ahead: list[Spot]) -> bool:
    """A class that came as single hours: one name, again and again."""
    titles = [spot.title for spot in ahead]
    return any(titles.count(title) >= 4 for title in set(titles))


def _on_a_page(app, conn: sqlite3.Connection, ask: Question) -> Result | None:
    name = list(ask.name)
    roots = {row["id"]: row for row in conn.execute(
        "SELECT id,type,text,json_extract(properties,'$.number') AS number FROM blocks"
        " WHERE parent_id IS NULL AND deleted_at IS NULL AND type IN ('page','document','quick_note','sheet')")}
    titled = _named(name, [(row, set(words(row["text"][:200]))) for row in roots.values()])
    if len(titled) > 1:  # one that is called just that, among others that only hold it
        titled = [row for row in titled if {_single(word) for word in words(row["text"])} == {_single(word) for word in name}] or titled
    if not titled:
        # The words may be shared by the page's name and the line: "the physics page with the rocket equation".
        like = " OR ".join("b.text LIKE ?" for _ in name)
        lines = [(row["page_id"], f"{'node' if row['element'] else 'block'} {row['element'] or row['id']}", row["text"]) for row in conn.execute(
            "SELECT b.id,b.page_id,b.text,json_extract(b.properties,'$.element_id') AS element FROM blocks b JOIN blocks r ON r.id=b.page_id"
            " WHERE b.parent_id IS NOT NULL AND b.deleted_at IS NULL AND r.deleted_at IS NULL AND r.type IN ('page','document','quick_note','sheet')"
            f" AND ({like}) ORDER BY b.page_id,b.order_key", [f"%{_single(word)}%" for word in name])]
        lines += [(line["page"], f"line {line['id']}", line["text"]) for line in hand.lines(app.settings, conn)]
        hits = _named(name, [((page, ident), {*words(text), *words(roots[page]["text"][:200])}) for page, ident, text in lines if page in roots])
        pages = {page for page, _ in hits}
        if not pages:
            return None
        if len(pages) > 1 or roots[page := pages.pop()]["type"] != "page":
            raise Doubt
        return show_tools.on_page({"id": roots[page]["number"], "title": roots[page]["text"]}, [ident for _, ident in hits][:LINES])
    if len(titled) > 1 or titled[0]["type"] != "page":
        raise Doubt
    return show_tools.on_page({"id": titled[0]["number"], "title": titled[0]["text"]}, [])


def _among_jobs(conn: sqlite3.Connection, ask: Question) -> Result | None:
    jobs = conn.execute("SELECT j.id,j.title,c.display_name AS company,a.status FROM jobs j JOIN companies c ON c.id=j.company_id"
                        " LEFT JOIN applications a ON a.job_id=j.id WHERE a.id IS NOT NULL OR j.closed_at IS NULL"
                        " ORDER BY COALESCE(j.posted_at,j.first_seen_at) DESC").fetchall()
    if ask.kind == "sent":
        jobs = [row for row in jobs if row["status"] in show_tools.OPEN_STAGES]
    found = _named(list(ask.name), [(row, {*words(row["company"]), *words(row["title"])}) for row in jobs])
    if not ask.kind or len({row["company"] for row in found}) > 1:
        # Without the word "job" only a company's name is one.
        found = _named(list(ask.name), [(row, set(words(row["company"]))) for row in jobs])
    if not found:
        return None
    if len(found) > JOBS or len({row["company"] for row in found}) > 1:
        raise Doubt
    return show_tools.in_jobs(conn, [row["id"] for row in found])


def answer(app, conn: sqlite3.Connection, text: str) -> Result | None:
    """The place that answers, or None: then it is Rika's to answer."""
    today = datetime.now(show_tools.zone(conn)).date()
    ask = read(text, today)
    try:
        return _place(app, conn, ask, today) if ask else None
    except Doubt:
        return None


def _place(app, conn: sqlite3.Connection, ask: Question, today: date) -> Result | None:
    here, jobs = "workspace" in app.modules, "applyai" in app.modules
    if ask.asks == "when":
        return _in_calendar(app, conn, ask, today) if here and ask.kind is None else None
    if ask.days:
        return None
    if ask.kind == "page":
        return _on_a_page(app, conn, ask) if here else None
    if ask.kind:
        return _among_jobs(conn, ask) if jobs else None
    # Nothing says what kind of thing it is: only when it is one kind alone.
    found = [_on_a_page(app, conn, ask) if here else None, _among_jobs(conn, ask) if jobs else None,
             _in_calendar(app, conn, ask, today) if here else None]
    if sum(one is not None for one in found) != 1:
        return None
    # "Where is physics" asks for a room, which the calendar's page does not say.
    return None if ask.asks == "where" and found[2] else next(one for one in found if one)
