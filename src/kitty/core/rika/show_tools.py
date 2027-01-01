"""Showing instead of saying: a place of the app comes up, dark but for what answers.

A place is ``{"at": <address>, "lit": [<id>, ...]}``: the address is the page's own (``calendar/week/2027-01-25``,
``notes/12``, ``jobs``, ``pipeline``), an id names one thing on it: ``event <id> <occurrence>``, ``task <id>``,
``day 2027-02-11``, ``block <id>``, ``node <id>``, ``line <id>``, ``job <id>``. Nothing in ``lit`` is a whole page that is
the answer itself. A month is too small for names, so ``names`` says what stands on each of its lit days. The page finds them by these ids (web/src/lib/rika/shown.svelte.ts) and lights them in this order.

Rika's one tool for it takes the ids her other tools returned. What a question names without doubt the app shows
without her (:mod:`~kitty.core.rika.sure`); both end in the same places.
"""
from __future__ import annotations

from collections.abc import Collection, Iterable
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from kitty.core import calendar, notes
from kitty.core.rika import hand
from kitty.core.rika.tools import Context, Result, Tool, ToolError, integer, obj, string

#: How far ahead something in the calendar is looked for, and how far back when nothing is ahead.
AHEAD, BACK = timedelta(days=370), timedelta(days=180)
#: At most so many things are lit.
MOST = 40
#: The stages that have a column on Track (web/src/lib/track/board.ts); what ended has none.
OPEN_STAGES = ("applied", "oa", "interview", "offer")


@dataclass(frozen=True)
class Spot:
    """One thing in the calendar on one day."""
    key: str
    day: date
    title: str


def zone(conn) -> ZoneInfo:
    return ZoneInfo(conn.execute("SELECT timezone FROM calendar_calendars WHERE id='personal'").fetchone()["timezone"])


def monday(day: date) -> date:
    return day - timedelta(days=day.weekday())


def month(day: date) -> tuple[date, date]:
    """The first day of its month and of the next one."""
    first = day.replace(day=1)
    return first, (first + timedelta(days=32)).replace(day=1)


def spots(app, conn, events: Collection[str], tasks: Collection[str], start: date, end: date) -> list[Spot]:
    """These events and to-dos from `start` until `end` (not in it), in the order they come."""
    here, found = zone(conn), []
    if events:
        lower, upper = (datetime.combine(day, time(), here).isoformat() for day in (start, end))
        for item in calendar.occurrences(conn, lower, upper, applyai="applyai" in app.modules):
            if item["id"] not in events:
                continue
            first = date.fromisoformat(item["start"]) if item["all_day"] else datetime.fromisoformat(item["start"]).astimezone(here).date()
            # What began before the page does stands on its first day.
            found.append((max(first, start), item["start"] if not item["all_day"] else "",
                          Spot(f"event {item['id']} {item['occurrence']}", max(first, start), item["title"])))
    for item in calendar.tasks(conn) if tasks else ():
        if item["id"] in tasks and item["due"]:
            due = date.fromisoformat(item["due"]) if len(item["due"]) == 10 else datetime.fromisoformat(item["due"]).astimezone(here).date()
            if start <= due < end:
                found.append((due, item["due"][10:], Spot(f"task {item['id']}", due, item["title"])))
    return [spot for *_, spot in sorted(found, key=lambda one: one[:2])]


def _names(titles: Iterable[str]) -> str:
    """The first few names, each once."""
    names = list(dict.fromkeys(titles))
    return ", ".join(names[:3]) + (f" and {len(names) - 3} more" if len(names) > 3 else "")


def _result(at: str, lit: list[str], summary: str, **more) -> Result:
    place = {"at": at, "lit": lit[:MOST], **more}
    return Result(summary, {"shown": summary}, client={"type": "show", "place": place})


def in_week(found: list[Spot]) -> Result:
    return _result(f"calendar/week/{found[0].day.isoformat()}", [spot.key for spot in found],
                   f"Showed {_names(spot.title for spot in found)} in the week of {monday(found[0].day):%B %-d}")


def in_month(found: list[Spot]) -> Result:
    """A month lights whole days."""
    days: dict[str, list[str]] = {}
    for spot in found:
        days.setdefault(f"day {spot.day.isoformat()}", []).append(spot.title)
    return _result(f"calendar/month/{found[0].day.isoformat()}", list(days), f"Showed {_names(spot.title for spot in found)} in {found[0].day:%B}",
                   names={day: ", ".join(dict.fromkeys(titles)) for day, titles in days.items()})


def on_page(page: dict, lit: list[str]) -> Result:
    return _result(f"notes/{page['id']}", lit, f"Showed {page['title'] or 'the page'}")


def in_jobs(conn, ids: list[int]) -> Result:
    """On Track when all of them were applied to and are still open, else among the jobs."""
    marks = ",".join("?" * len(ids))
    rows = {row["id"]: row for row in conn.execute(
        f"SELECT j.id,c.display_name AS company,j.title,a.status FROM jobs j JOIN companies c ON c.id=j.company_id"
        f" LEFT JOIN applications a ON a.job_id=j.id WHERE j.id IN ({marks})", ids)}
    missing = [ident for ident in ids if ident not in rows]
    if missing:
        raise ToolError(f"No job has the id {missing[0]}")
    tracked = all(row["status"] in OPEN_STAGES for row in rows.values())
    named = [rows[ident] for ident in ids]
    return _result("pipeline" if tracked else "jobs", [f"job {ident}" for ident in ids],
                   f"Showed {_names(row['company'] for row in named) if len(named) > 1 else named[0]['title'] + ', ' + named[0]['company']}")


# The tool ---------------------------------------------------------------------

def _day(value: str) -> date:
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise ToolError("day is a date such as 2027-02-11") from None


def _calendar(ctx: Context, args: dict) -> Result:
    conn, events, tasks = ctx.conn, set(args.get("events", ())), set(args.get("tasks", ()))
    for table, ids, name in (("calendar_events", events, "event"), ("calendar_tasks", tasks, "task")):
        for ident in ids:
            if conn.execute(f"SELECT 1 FROM {table} WHERE id=? AND deleted=0", (ident,)).fetchone() is None:
                raise ToolError(f"No {name} has the id {ident}")
    look = lambda start, end: spots(ctx.app, conn, events, tasks, start, end)  # noqa: E731
    if "day" in args:
        day = _day(args["day"])
        whole = args.get("span") == "month"
        start, end = month(day) if whole else (monday(day), monday(day) + timedelta(days=7))
        found = look(start, end)
        if not found:
            raise ToolError(f"None of these is in that {'month' if whole else 'week'} of the calendar he sees")
        return in_month(found) if whole else in_week(found)
    today = datetime.now(zone(conn)).date()
    # The next time of each, or the last one when none is to come.
    each: dict[str, Spot] = {}
    for spot in look(today, today + AHEAD):
        each.setdefault(spot.key.split(" ")[1], spot)
    if not each:
        each = {spot.key.split(" ")[1]: spot for spot in look(today - BACK, today)}
    if not each:
        raise ToolError("None of these is in the calendar he sees")
    days = [spot.day for spot in each.values()]
    first = monday(min(days))
    if max(days) < first + timedelta(days=7) and args.get("span") != "month":
        return in_week(look(first, first + timedelta(days=7)))
    start, end = month(min(days))
    if max(days) >= end:
        raise ToolError("These lie in different months: show one month with day and span, or say it")
    return in_month(look(start, end))


def _page(ctx: Context, args: dict) -> Result:
    page = notes.page(ctx.conn, args["page_id"])
    lit = []
    for ident in args.get("lines", ()):
        if ctx.conn.execute("SELECT 1 FROM note_outline WHERE id=? AND page_id=?", (ident, page["id"])).fetchone():
            lit.append(f"block {ident}")
        elif any(element["id"] == ident for element in page["document"]["elements"]):
            lit.append(f"node {ident}")
        elif any(str(line["id"]) == ident for line in hand.lines(ctx.app.settings, ctx.conn, page["id"])):
            lit.append(f"line {ident}")
        else:
            raise ToolError(f"Nothing on that page has the id {ident}")
    return on_page(page, lit)


#: What each place is made of, and the module that owns it.
_PLACES = {"events": "workspace", "tasks": "workspace", "page_id": "workspace", "jobs": "applyai"}


def _show(ctx: Context, args: dict) -> Result:
    named = {name for name in _PLACES if args.get(name)}
    if not named:
        raise ToolError("Name what to show: events, tasks, a page or jobs")
    if len(named) > 1 and named != {"events", "tasks"}:
        raise ToolError("Show one place: the calendar, a page, or jobs")
    off = {module for name in named if (module := _PLACES[name]) not in ctx.app.modules}
    if off:
        raise ToolError(f"That needs the {off.pop()} module, which is off")
    if "jobs" in named:
        return in_jobs(ctx.conn, list(dict.fromkeys(args["jobs"])))
    return _page(ctx, args) if "page_id" in named else _calendar(ctx, args)


def _ids(description: str) -> dict:
    return {"type": "array", "description": description, "items": string("Id", maximum=64), "maxItems": MOST}


TOOLS = (
    Tool("show",
         "Answer by showing: the place in the app comes up, dark except for what you name. Use it whenever the answer to "
         "when, where or which is something in the user's calendar, on a note page or among the jobs, with the ids your "
         "other tools returned. It is the whole answer: call it last, alone, and write nothing. Answer in words instead "
         "when there is nothing to point at or the user wants something explained, compared or written.",
         obj((), events=_ids("Calendar event ids"), tasks=_ids("Calendar task ids"),
             day=string("A day (YYYY-MM-DD) in the week or month to show; defaults to the next time these happen", maximum=10),
             span=string("How much of the calendar to show; defaults to what holds them all", enum=("week", "month")),
             page_id=integer("Note page id"),
             lines=_ids("The blocks, nodes or handwritten lines on that page that answer"),
             jobs={"type": "array", "description": "Job ids", "items": integer("Job id"), "maxItems": MOST}),
         "change", _show),
)
