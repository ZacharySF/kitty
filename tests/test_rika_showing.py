"""What the app shows by itself and what it leaves to Rika, her tool for showing, and the state the bar reads."""
from __future__ import annotations

import json
import threading
from datetime import date, datetime, timedelta
from types import SimpleNamespace

import pytest

from kitty.core import calendar, note_blocks, notes
from kitty.core.jobs import upsert_job
from kitty.core.rika import presence, show_tools, sure, tools
from kitty.core.rika.tools import Context, ToolError, validate

SHOW = tools.registry()["show"]
#: A Monday well away from a change of the clocks; the exams are all in the February after it.
TODAY = date(2027, 1, 25)


@pytest.fixture
def desk(workspace, monkeypatch):
    """A made-up term: classes, exams, a to-do, three pages and a few jobs."""
    conn = workspace.conn

    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime(2027, 1, 25, 7, 0, tzinfo=tz)

    for module in (sure, show_tools):
        monkeypatch.setattr(module, "datetime", Clock)
    for title, start, minutes, rule in (
        ("PHYS 206 lecture", "2027-01-18T09:10", 50, "FREQ=WEEKLY;BYDAY=MO,WE,FR;COUNT=45"),
        ("MATH 152", "2027-01-19T11:10", 75, "FREQ=WEEKLY;BYDAY=TU,TH;COUNT=30"),
        ("PHIL 330 Ethics", "2027-01-18T13:30", 50, "FREQ=WEEKLY;BYDAY=MO,WE;COUNT=30"),
        ("PHYS 206 exam", "2027-02-11T19:00", 90, ""),
        ("MATH 152 exam", "2027-02-09T18:00", 90, ""),
        ("ANTH 205 exam", "2027-02-16T09:35", 75, ""),
        ("PHIL 330 quiz", "2027-02-24T13:30", 30, ""),
        ("Dentist", "2027-02-03T15:00", 30, ""),
    ):
        begins = datetime.fromisoformat(start + ":00-06:00")
        calendar.create_event(conn, {"title": title, "start": begins.isoformat(), "end": (begins + timedelta(minutes=minutes)).isoformat(),
                                     "timezone": "America/Chicago", "rrule": rule})
    calendar.save_task(conn, {"title": "Lab report", "due": "2027-01-28"})
    conn.execute("UPDATE calendar_calendars SET timezone='America/Chicago' WHERE id='personal'")
    book = notes.create_notebook(conn, "Notes")["id"]
    pages = {title: notes.create_page(conn, book, title) for title in ("Momentum", "PHIL 330 reading", "CHEM 107 titration")}
    page = pages["Momentum"]
    note_blocks.save_blocks(conn, page["id"], page["revision"], [
        {"id": "00000000-0000-4000-8000-00000000000%d" % n, "parent_id": None, "ordering": n, "text": text, "collapsed": False}
        for n, text in enumerate(("Impulse is force over time", "The rocket equation: dv = u ln(m0/m)", "Two carts that stick together"), 1)])
    jobs = {}
    for company, title in (("Tidewater Trading", "Quant research intern"), ("Tidewater Trading", "Software intern"),
                           ("Mesa Robotics", "Firmware intern"), ("Harbor Analytics", "Data intern")):
        jobs[title], _ = upsert_job(conn, company=company, title=title, url=f"https://example.com/{title.replace(' ', '-')}")
    conn.commit()
    app = SimpleNamespace(settings=workspace.settings, modules=("workspace", "applyai"), mutation_lock=threading.Lock())
    return SimpleNamespace(app=app, conn=conn, pages=pages, jobs={title: getattr(job, "id", job) for title, job in jobs.items()})


def place(desk, text):
    result = sure.answer(desk.app, desk.conn, text)
    return result and result.client["place"]


def days(shown):
    """The days of the lit events, by their occurrence."""
    return [ident.split(" ")[2][:10] for ident in shown["lit"]]


@pytest.mark.parametrize("text", [
    "when do i have physics", "When do I have physics?", "whens physics", "when is phys", "hey rika when's my physics class",
    "wehn do i have physcis", "when is phys 206 this week", "what time is physics lecture", "what days do i have phys206",
])
def test_a_class_lights_its_hours_of_the_week(desk, text):
    shown = place(desk, text)
    assert shown["at"] == "calendar/week/2027-01-25", text
    assert days(shown) == ["2027-01-25", "2027-01-27", "2027-01-29"], text


@pytest.mark.parametrize(("text", "at", "lit"), [
    ("when are my exams in february", "calendar/month/2027-02-09", ["day 2027-02-09", "day 2027-02-11", "day 2027-02-16", "day 2027-02-24"]),
    ("when r my exams", "calendar/month/2027-02-09", ["day 2027-02-09", "day 2027-02-11", "day 2027-02-16", "day 2027-02-24"]),
    ("whens the math exam in feburary", "calendar/month/2027-02-09", ["day 2027-02-09"]),
    ("when do i have math tomorrow", "calendar/week/2027-01-26", 1),
    ("when is my math exam", "calendar/week/2027-02-09", 1),
    ("when is the dentist", "calendar/week/2027-02-03", 1),
    ("find my dentist appointment", "calendar/week/2027-02-03", 1),
    ("when is the lab report due", "calendar/week/2027-01-28", 1),
])
def test_other_days_it_finds_by_itself(desk, text, at, lit):
    shown = place(desk, text)
    assert shown and shown["at"] == at, text
    assert shown["lit"] == lit if isinstance(lit, list) else len(shown["lit"]) == lit, text


@pytest.mark.parametrize("text", [
    "find the page with the rocket equation", "where is the rocket equation", "find rocket equaton", "which page has the rocket equation",
    "find my momentum note with the rocket equation",
])
def test_a_line_on_a_page_is_lit(desk, text):
    assert place(desk, text) == {"at": f"notes/{desk.pages['Momentum']['id']}", "lit": ["block 00000000-0000-4000-8000-000000000002"]}, text


def test_a_page_by_its_name_is_the_whole_page(desk):
    assert place(desk, "find my chem notes") == {"at": f"notes/{desk.pages['CHEM 107 titration']['id']}", "lit": []}


def test_jobs_come_up_among_the_jobs_and_companies_on_track(desk):
    both = [f"job {desk.jobs[title]}" for title in ("Quant research intern", "Software intern")]
    shown = place(desk, "find the tidewater jobs")
    assert shown["at"] == "jobs" and sorted(shown["lit"]) == sorted(both)
    assert place(desk, "find mesa robotics") == {"at": "jobs", "lit": [f"job {desk.jobs['Firmware intern']}"]}
    desk.conn.execute("INSERT INTO applications(job_id,status,applied_at,last_activity_at,created_at,updated_at) VALUES(?,'interview','2027-01-02','2027-01-02','2027-01-02','2027-01-02')",
                      (desk.jobs["Firmware intern"],))
    assert place(desk, "where is my application to mesa robotics") == {"at": "pipeline", "lit": [f"job {desk.jobs['Firmware intern']}"]}


@pytest.mark.parametrize("text", [
    "when is my next exam",              # the next one is a thing she says
    "when was the dentist",              # the past
    "when do i have physics or math",    # two things
    "when is chemistry",                 # not in the calendar
    "when are my exams in march",        # nothing there
    "when am i free on friday",          # has to be worked out
    "when should i study for physics",   # a question of advice
    "when is physics over",              # the end of something
    "when does the titanic sink",        # not his
    "where is physics",                  # a room
    "find a job in chicago",             # one he does not know yet
    "find intern jobs",                  # several companies
    "find the page",                     # no name
    "find the note about photosynthesis",
    "why do i have physics",
    "how many exams do i have",
    "move physics to friday",
    "find me three sources on tides and add them to my notes",
    "physics",
    "when",
])
def test_what_is_in_doubt_goes_to_her(desk, text):
    assert place(desk, text) is None, text


def test_what_the_calendar_hides_or_a_switched_off_module_owns_is_not_shown(desk):
    desk.app.modules = ("applyai",)
    assert place(desk, "when do i have physics") is None
    desk.app.modules = ("workspace",)
    assert place(desk, "find mesa robotics") is None
    desk.conn.execute("UPDATE calendar_calendars SET visible=0")
    assert place(desk, "when do i have physics") is None


# The tool ---------------------------------------------------------------------

def show(desk, **args):
    validate(SHOW.parameters, args)
    return SHOW.run(Context(desk.app, desk.conn), args)


def event(desk, title):
    return desk.conn.execute("SELECT id FROM calendar_events WHERE title=?", (title,)).fetchone()["id"]


def test_her_tool_shows_by_the_ids_the_others_return(desk):
    physics, exams = event(desk, "PHYS 206 lecture"), [event(desk, f"{name} exam") for name in ("PHYS 206", "MATH 152")]
    week = show(desk, events=[physics]).client
    assert week["type"] == "show" and week["place"]["at"] == "calendar/week/2027-01-25" and len(week["place"]["lit"]) == 3
    assert show(desk, events=exams).client["place"]["at"] == "calendar/week/2027-02-09"
    assert show(desk, events=exams, span="month").client["place"] == {
        "at": "calendar/month/2027-02-09", "lit": ["day 2027-02-09", "day 2027-02-11"],
        "names": {"day 2027-02-09": "MATH 152 exam", "day 2027-02-11": "PHYS 206 exam"}}
    assert len(show(desk, events=[physics], day="2027-02-10", span="month").client["place"]["lit"]) == 12
    page = desk.pages["Momentum"]["id"]
    line = show(desk, page_id=page, lines=["00000000-0000-4000-8000-000000000001"])
    assert line.client["place"] == {"at": f"notes/{page}", "lit": ["block 00000000-0000-4000-8000-000000000001"]}
    assert line.summary == "Showed Momentum"


@pytest.mark.parametrize("args", [
    {}, {"events": ["nope"]}, {"jobs": [999]}, {"page_id": 999}, {"page_id": 1, "jobs": [1]}, {"page_id": 1, "lines": ["nope"]},
    {"events": ["PHYS 206 exam"], "day": "2027-03-10"}, {"events": ["PHYS 206 exam"], "day": "soon"}, {"events": ["PHYS 206 lecture", "PHIL 330 quiz"], "day": "2026-07-01", "span": "month"},
])
def test_it_shows_only_what_is_there(desk, args):
    if "events" in args and args["events"] != ["nope"]:
        args = {**args, "events": [event(desk, title) for title in args["events"]]}
    with pytest.raises((ToolError, notes.NotesError)):
        show(desk, **args)


# The state the bar reads ------------------------------------------------------

@pytest.fixture
def cat(tmp_path):
    now = SimpleNamespace(at=100.0)
    made = presence.Presence(tmp_path / presence.FILE, clock=lambda: now.at)

    def later(seconds):
        now.at += seconds
        made.settle()

    yield SimpleNamespace(is_=made, later=later, file=tmp_path / presence.FILE,
                          state=lambda: json.loads((tmp_path / presence.FILE).read_text())["state"] if (tmp_path / presence.FILE).exists() else "")
    made.close()


def test_she_walks_after_two_seconds_and_sits_until_he_has_seen_it(cat):
    cat.is_.begin("1")
    assert cat.state() == ""
    cat.later(1.9)
    assert cat.state() == ""
    cat.later(0.2)
    assert cat.state() == "walk"
    cat.is_.end("1")
    assert cat.state() == "sit"
    cat.is_.seen()
    assert cat.state() == "" and not cat.file.exists()


def test_a_quick_answer_he_sees_at_once_never_brings_her(cat):
    cat.is_.begin("1")
    cat.later(0.5)
    cat.is_.end("1")
    cat.is_.seen()
    cat.later(5)
    assert cat.state() == ""
    # Nobody looked: then it waits.
    cat.is_.begin("2")
    cat.is_.end("2")
    cat.later(2.1)
    assert cat.state() == "sit"


def test_she_runs_for_two_things_or_with_a_worker_out(cat):
    cat.is_.begin("1")
    cat.later(2)
    cat.is_.begin("2")
    assert cat.state() == "run"
    cat.is_.end("1")
    assert cat.state() == "walk"
    cat.is_.workers({"pane": "working"})
    assert cat.state() == "run"
    cat.is_.end("2")
    assert cat.state() == "run"
    cat.is_.workers({"pane": "done"})
    assert cat.state() == "sit"


def test_she_sits_while_a_yes_is_needed_and_walks_on_after_it(cat):
    cat.is_.begin("1")
    cat.later(3)
    cat.is_.ask("1")
    assert cat.state() == "sit"
    cat.is_.answered("1")
    assert cat.state() == "walk"


def test_the_file_goes_with_the_app_and_an_old_one_does_not_outlive_it(cat, tmp_path):
    cat.is_.begin("1")
    cat.later(3)
    assert sorted(path.name for path in tmp_path.iterdir() if path.name.startswith("rika")) == [presence.FILE]
    cat.is_.close()
    assert not cat.file.exists()
    cat.file.write_text('{"state": "walk"}')
    presence.Presence(cat.file).close()
    assert not cat.file.exists()


def test_it_comes_back_by_itself_when_two_seconds_are_over(tmp_path, monkeypatch):
    monkeypatch.setattr(presence, "AFTER", 0.05)
    made = presence.Presence(tmp_path / presence.FILE)
    made.begin("1")
    for _ in range(200):
        if made.state:
            break
        threading.Event().wait(0.01)
    made.close()
    assert made.state == "walk"


def test_only_the_desktop_app_tells_the_bar(workspace, monkeypatch, tmp_path):
    monkeypatch.setenv("XDG_RUNTIME_DIR", str(tmp_path))
    assert presence.place(SimpleNamespace(settings=workspace.settings, desktop=None)) is None
    assert presence.place(SimpleNamespace(settings=workspace.settings, desktop=object())) == tmp_path / "rika-state.json"
