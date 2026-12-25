"""Editing source files: only what changed changes, nothing invalid is written, and every step can be undone."""
import difflib
from pathlib import Path

import pytest

from kitty.core.resume import model
from kitty.core.resume.source import Conflict, Desk

COMMON = '''# what every version shares
name: Jordan Avery Lee
contact:
  - "Austin, TX"
  - jordan.lee@example.com
layout: {template: house, spacing: 0.3}   # one look for all
shared:
  experience:
    title: Experience
    entries: [{use: lab}, {use: shop, lines: [till]}]
  lab:
    title: Lab Assistant
    org: Example State University
    start: 2026-01
    end: present
    lines:
      benches: {text: "Prepare **24 benches** before weekly labs", from: [lab.benches]}
      log: {text: "Keep the repair log", from: [lab.log]}
  shop:
    title: Cashier
    org: Corner Store
    start: 2025
    end: 2026
    lines:
      till: Balanced the till every night
  # ---- projects ----
  gauge:
    title: Tide Gauge
    start: 2026-05
    end: 2026-08
    tags: [C, STM32]
    lines:
      sensor: {text: "Built a pressure sensor board", from: [gauge.sensor]}
      radio: {text: "Sent readings over LoRa every ten minutes", from: [gauge.radio]}
      drift: {text: "Cut drift from 9 mm to 2 mm", from: [gauge.drift]}
'''
FIRST = '''# Embedded roles
base: common.yaml
about: Boats and buoys
sections:
  - title: Projects
    lead: title
    entries:
      - {use: gauge, lines: [sensor, drift]}   # the strongest
      - title: Paper Clock
        tags: [Python]
        bullets:
          - "Drew the time on e-paper"
          - {text: "Slept 59 seconds a minute", from: [clock.sleep]}
  - use: experience
  - title: Skills
    groups:
      - {label: Languages, items: [C, Python]}
'''
SECOND = '''base: common.yaml
sections:
  - title: Projects
    entries:
      - {use: gauge}
  - use: experience
'''


@pytest.fixture
def folder(tmp_path):
    for name, text in (("common.yaml", COMMON), ("first.yaml", FIRST), ("second.yaml", SECOND), ("bank.yaml", "person: Jordan\nentries: {}\n")):
        (tmp_path / name).write_text(text, encoding="utf-8")
    return tmp_path


def changed(before: str, after: str) -> list[str]:
    return [line for line in difflib.unified_diff(before.splitlines(), after.splitlines(), lineterm="", n=0) if line[:1] in "+-" and line[:3] not in ("---", "+++")]


def line(desk, version, text):
    """The view's line whose text starts with `text`."""
    return next(found for section in desk.view(version)["sections"] for entry in section["entries"] for found in entry["lines"] if found["text"].startswith(text))


def bullets(folder, name):
    return [bullet.text for section in model.load(folder / name).sections for entry in section.entries for bullet in entry.bullets]


def test_only_résumés_are_versions(folder):
    assert Desk(folder).versions == ["first.yaml", "second.yaml"]


def test_a_change_of_wording_touches_that_line_and_no_other(folder):
    desk = Desk(folder)
    desk.do({"do": "set", "at": line(desk, "first.yaml", "Built a pressure")["at"], "value": "Built a **pressure** board: 3 layers"})
    assert changed(COMMON, (folder / "common.yaml").read_text()) == [
        '-      sensor: {text: "Built a pressure sensor board", from: [gauge.sensor]}',
        '+      sensor: {text: "Built a **pressure** board: 3 layers", from: [gauge.sensor]}']
    assert (folder / "first.yaml").read_text() == FIRST


@pytest.mark.parametrize("text", ['Said "hello" twice', "10% off: now #1", "- not a list", "NO", "3.10", "{braces}, [brackets]", "naïve café — 東京", "it's 5 o'clock", "back\\slash", "a # b", "yes", "null", "~", "* star", "& co", "50 mA, 3.3 V"])
@pytest.mark.parametrize("start", ["Built a pressure", "Balanced the till", "Drew the time", "Slept 59"])
def test_any_text_comes_back_as_typed(folder, text, start):
    desk = Desk(folder)
    desk.do({"do": "set", "at": line(desk, "first.yaml", start)["at"], "value": text})
    assert text in bullets(folder, "first.yaml")


def test_line_breaks_and_runs_of_spaces_become_one_space(folder):
    desk = Desk(folder)
    desk.do({"do": "set", "at": line(desk, "first.yaml", "Drew")["at"], "value": " Drew\n the   time "})
    assert "Drew the time" in bullets(folder, "first.yaml")


def test_choosing_and_ordering_shared_lines(folder):
    desk = Desk(folder)
    entry = desk.view("first.yaml")["sections"][0]["entries"][0]
    assert [(found["name"], found["on"]) for found in entry["lines"]] == [("sensor", True), ("drift", True), ("radio", False)]
    desk.do({"do": "set", "at": entry["chosen"], "value": ["radio", "sensor", "drift"]})
    old, new = changed(FIRST, (folder / "first.yaml").read_text())
    assert old == "-      - {use: gauge, lines: [sensor, drift]}   # the strongest"
    assert new.split() == "+ - {use: gauge, lines: [radio, sensor, drift]} # the strongest".split()
    assert bullets(folder, "second.yaml")[:3] == ["Built a pressure sensor board", "Sent readings over LoRa every ten minutes", "Cut drift from 9 mm to 2 mm"]


def test_a_block_that_printed_every_line_can_leave_one_out(folder):
    desk = Desk(folder)
    entry = desk.view("second.yaml")["sections"][0]["entries"][0]
    assert all(found["on"] for found in entry["lines"])
    desk.do({"do": "set", "at": entry["chosen"], "value": ["sensor", "radio"]})
    assert "{use: gauge, lines: [sensor, radio]}" in (folder / "second.yaml").read_text()


def test_moving_adding_and_removing(folder):
    desk = Desk(folder)
    entries = desk.view("first.yaml")["sections"][0]["at"] + ["entries"]
    desk.do({"do": "move", "at": entries, "from": 1, "to": 0})
    assert [entry["title"] for entry in desk.view("first.yaml")["sections"][0]["entries"]] == ["Paper Clock", "Tide Gauge"]
    assert "# the strongest" in (folder / "first.yaml").read_text()
    clock = desk.view("first.yaml")["sections"][0]["entries"][0]
    desk.do({"do": "insert", "at": clock["bullets"], "index": 2, "value": {"text": "Ran 40 days: one charge", "from": []}})
    desk.do({"do": "remove", "at": clock["lines"][0]["whole"]})
    assert bullets(folder, "first.yaml")[:2] == ["Slept 59 seconds a minute", "Ran 40 days: one charge"]
    desk.do({"do": "insert", "at": ["common.yaml", "shared", "gauge", "lines"], "index": "case", "value": {"text": "Printed a case", "from": []}})
    assert line(desk, "first.yaml", "Printed a case")["on"] is False and "Printed a case" in bullets(folder, "second.yaml")


def test_fields_are_written_where_they_stand(folder):
    desk = Desk(folder)
    gauge = desk.view("first.yaml")["sections"][0]["entries"][0]
    desk.do({"do": "set", "at": gauge["fields"]["tags"], "value": ["C", "STM32", "LoRa"]})
    desk.do({"do": "set", "at": desk.view("first.yaml")["sections"][2]["groups"][0]["at"] + ["items"], "value": ["C", "Python", "C++"]})
    assert "tags: [C, STM32, LoRa]" in (folder / "common.yaml").read_text()
    assert "{label: Languages, items: [C, Python, C++]}" in (folder / "first.yaml").read_text()


@pytest.mark.parametrize("step, message", [
    ({"do": "set", "at": ["common.yaml", "shared", "gauge", "title"], "value": ""}, "needs a title"),
    ({"do": "set", "at": ["first.yaml", "sections", 0, "entries", 0, "lines"], "value": ["nosuch"]}, "no line 'nosuch'"),
    ({"do": "set", "at": ["common.yaml", "layout", "spacing"], "value": "7"}, "layout.spacing"),
    ({"do": "set", "at": ["bank.yaml", "person"], "value": "Me"}, "bank.yaml"),
    ({"do": "set", "at": ["../first.yaml", "name"], "value": "Me"}, "../first.yaml"),
    ({"do": "set", "at": ["first.yaml", "sections", 9, "title"], "value": "Me"}, "no longer there"),
    ({"do": "explode", "at": ["first.yaml", "about"]}, "explode"),
])
def test_what_the_reader_would_refuse_is_not_written(folder, step, message):
    desk, before = Desk(folder), {path.name: path.read_bytes() for path in folder.iterdir()}
    with pytest.raises(model.ResumeError, match=message.replace(".", r"\.")):
        desk.do(step)
    assert {path.name: path.read_bytes() for path in folder.iterdir()} == before
    assert not desk.can_undo and desk.view("first.yaml")["sections"][0]["entries"][0]["title"] == "Tide Gauge"


def test_undo_and_redo_bring_back_the_exact_file(folder):
    desk = Desk(folder)
    at = line(desk, "first.yaml", "Built a pressure")["at"]
    for typed in ("Built a p", "Built a pump"):  # typing in one line is one step
        desk.do({"do": "set", "at": at, "value": typed, "typed": 1})
    after = (folder / "common.yaml").read_text()
    desk.do({"do": "set", "at": ["first.yaml", "about"], "value": "Pumps"})
    desk.undo(), desk.undo()
    assert ((folder / "common.yaml").read_text(), (folder / "first.yaml").read_text()) == (COMMON, FIRST)
    assert not desk.can_undo
    desk.redo()
    assert (folder / "common.yaml").read_text() == after and desk.can_redo
    desk.do({"do": "set", "at": ["first.yaml", "about"], "value": "Winches"})
    assert not desk.can_redo


def test_a_file_someone_else_changed_is_never_overwritten(folder):
    desk = Desk(folder)
    at = line(desk, "first.yaml", "Built a pressure")["at"]
    theirs = COMMON.replace("Keep the repair log", "Keep and audit the repair log")
    (folder / "common.yaml").write_text(theirs)
    with pytest.raises(Conflict, match="common.yaml"):
        desk.do({"do": "set", "at": at, "value": "Mine"})
    assert (folder / "common.yaml").read_text() == theirs
    desk.do({"do": "set", "at": at, "value": "Mine"})  # the desk has read their version, so the change now lands on top of it
    assert "Keep and audit" in (folder / "common.yaml").read_text() and "Mine" in (folder / "common.yaml").read_text()


def test_changes_from_outside_are_noticed_once(folder):
    desk = Desk(folder)
    assert desk.reload() == set()
    (folder / "first.yaml").write_text(FIRST.replace("Paper Clock", "Wall Clock"))
    (folder / "third.yaml").write_text(SECOND)
    assert desk.reload() == {"first.yaml", "third.yaml"} and desk.reload() == set()
    assert "third.yaml" in desk.versions and desk.view("first.yaml")["sections"][0]["entries"][1]["title"] == "Wall Clock"
    (folder / "first.yaml").write_text("sections: [")
    assert desk.reload() == {"first.yaml"}
    with pytest.raises(model.ResumeError, match="first.yaml"):
        desk.view("first.yaml")
    assert desk.view("second.yaml")


def test_where_else_a_line_is_printed(folder):
    desk = Desk(folder)
    assert line(desk, "first.yaml", "Built a pressure")["also"] == ["second.yaml"]
    assert line(desk, "first.yaml", "Sent readings")["also"] == ["second.yaml"]
    assert line(desk, "first.yaml", "Drew")["also"] == []
    assert desk.affected("common.yaml") == ["first.yaml", "second.yaml"] and desk.affected("first.yaml") == ["first.yaml"]


def test_a_new_version_starts_as_a_copy(folder):
    desk = Desk(folder)
    assert desk.copy("first.yaml", "Buoy Maker, Inc.") == "Buoy_Maker_Inc.yaml"
    assert (folder / "Buoy_Maker_Inc.yaml").read_text() == FIRST and "Buoy_Maker_Inc.yaml" in desk.versions
    for name in ("Buoy Maker, Inc.", "common", "!!!"):
        with pytest.raises(model.ResumeError):
            desk.copy("first.yaml", name)


@pytest.mark.parametrize("name", ["student.yaml", "trades.yaml", "executive.yaml", "academic.yaml", "federal.yaml", "nurse.yaml", "first-job.yaml"])
def test_the_examples_keep_their_form(tmp_path, name):
    source = Path(__file__).with_name("fixtures") / "resume" / name
    (tmp_path / name).write_text(source.read_text())
    desk = Desk(tmp_path)
    view = desk.view(name)
    first = next(found for section in view["sections"] for entry in section["entries"] for part in (entry, *entry["roles"]) for found in part["lines"])
    desk.do({"do": "set", "at": first["at"], "value": "Changed"})
    assert len(changed(source.read_text(), (tmp_path / name).read_text())) == 2


def test_several_changes_can_be_one_step(folder):
    desk = Desk(folder)
    entry = desk.view("first.yaml")["sections"][0]["entries"][0]
    desk.do([{"do": "insert", "at": ["common.yaml", "shared", "gauge", "lines"], "index": "case", "value": {"text": "Printed a case", "from": []}},
             {"do": "set", "at": entry["chosen"], "value": ["sensor", "drift", "case"]}])
    assert bullets(folder, "first.yaml")[2] == "Printed a case"
    desk.undo()
    assert ((folder / "common.yaml").read_text(), (folder / "first.yaml").read_text()) == (COMMON, FIRST) and not desk.can_undo


def test_a_layout_can_be_set_where_there_was_none(tmp_path):
    (tmp_path / "me.yaml").write_text("name: Jo Lee\nsections:\n  - {title: Summary, text: Welder}\n")
    desk = Desk(tmp_path)
    desk.do({"do": "set", "at": [*desk.view("me.yaml")["top"]["layout"], "spacing"], "value": "0.2"})
    assert desk.load("me.yaml").layout.spacing == 0.2


def test_only_typing_in_one_go_is_one_step(folder):
    desk, at = Desk(folder), ["first.yaml", "sections", 0, "entries", 0, "lines"]
    for names in (["sensor"], ["sensor", "radio"], ["radio", "sensor"]):
        desk.do({"do": "set", "at": at, "value": names})
    desk.undo()
    assert "lines: [sensor, radio]}" in desk.texts["first.yaml"]
    line = ["common.yaml", "shared", "gauge", "lines", "radio", "text"]
    for value, typed in (("S", 1), ("Se", 1), ("Sen", 1), ("Senx", 2)):
        desk.do({"do": "set", "at": line, "value": value, "typed": typed})
    desk.undo()
    assert '"Sen"' in desk.texts["common.yaml"]
    desk.undo()
    assert "Sent readings over LoRa" in desk.texts["common.yaml"]


def test_names_are_written_plain_and_sentences_in_quotes(folder):
    desk = Desk(folder)
    desk.do({"do": "insert", "at": ["first.yaml", "sections", 0, "entries"], "index": 2, "value": {"use": "gauge", "lines": ["radio", "drift"]}})
    desk.do({"do": "insert", "at": ["first.yaml", "sections", 0, "entries"], "index": 3, "value": {"title": "Old Clock", "bullets": ["Ran: slow", "2026"]}})
    assert "- {use: gauge, lines: [radio, drift]}\n" in desk.texts["first.yaml"]
    assert '- {title: "Old Clock", ' in desk.texts["first.yaml"]
    assert desk.load("first.yaml").sections[0].entries[3].bullets[1].text == "2026"


def test_a_file_that_is_just_being_written_is_not_taken_for_an_empty_one(folder):
    desk = Desk(folder)
    (folder / "first.yaml").write_text("")  # another program has opened it for writing
    assert desk.reload() == set() and "first.yaml" in desk.versions
    (folder / "first.yaml").write_text(FIRST.replace("Boats", "Ships"))
    assert desk.reload() == {"first.yaml"} and desk.load("first.yaml").about == "Ships and buoys"
