"""The studio behind the page: what it shows, what it writes, what it refuses, and that typing never waits for a drawing."""
from __future__ import annotations

import json
import threading

import pytest

from kitty.core.resume import build, model, studio, written
from test_resume_source import COMMON, FIRST, SECOND

BANK = '''person: Jordan Avery Lee
entries:
  lab:
    what: Lab Assistant, Example State University
    start: 2026-01
    end: present
    facts:
      benches: {fact: "Prepares 24 benches before weekly labs", role: owned, source: roster}
      log: {fact: "Keeps the repair log", role: owned, source: roster}
  shop:
    what: Cashier, Corner Store
    start: 2025
    end: 2026
    facts: {}
  gauge:   # the good one
    what: Tide Gauge
    start: 2026-05
    end: 2026-08
    tools: [C, STM32]
    facts:
      sensor: {fact: "Built a pressure sensor board", role: implemented, source: photos}
      radio: {fact: "Sent readings over LoRa every ten minutes", role: implemented, source: log}
      drift: {fact: "Cut drift from 9 mm to 2 mm", role: implemented, source: log}
      limits: {fact: "The case was a friend's work", source: said 2026-12-01}
  clock:
    what: Paper Clock
    tools: [Python]
    facts:
      sleep: {fact: "Slept 59 seconds a minute", source: log}
'''
PANEL = {"title": "t", "url": "https://example.org", "date": "2026-01-01", "asks": ["C, Rust", "Ability to work with others", "Degree"]}


@pytest.fixture
def folder(tmp_path):
    home = tmp_path / "build"
    home.mkdir()
    shared = COMMON.replace("layout:", 'bank: ../bank.yaml\nsave_as: "../Jordan_Lee_{version}_Resume"\nlayout:')
    for name, text in (("common.yaml", shared), ("first.yaml", FIRST), ("second.yaml", SECOND)):
        (home / name).write_text(text, encoding="utf-8")
    (tmp_path / "bank.yaml").write_text(BANK, encoding="utf-8")
    return home


@pytest.fixture
def desk(folder):
    return studio.Studio(folder)


def lines(answer):
    return {line["text"]: line for section in answer["doc"]["sections"] for entry in section["entries"] for line in entry["lines"]}


def rewrite(desk, old, new, version="first.yaml"):
    return desk.do(version, {"do": "set", "at": lines(desk.open(version))[old]["at"], "value": new})


# ---- drawing ------------------------------------------------------------------------------------------

def test_a_change_is_answered_without_drawing(desk, monkeypatch):
    monkeypatch.setattr(build, "pdf", lambda *_: pytest.fail("a change drew the page"))
    before = desk.open("first.yaml")
    after = rewrite(desk, "Built a pressure sensor board", "Designed a pressure sensor board")
    assert "Designed a pressure sensor board" in lines(after) and after["mark"] != before["mark"] and after["undo"]
    assert after["reached"] == ["second.yaml"]  # it prints that line too


def test_typing_does_not_wait_for_a_drawing(desk, monkeypatch):
    begun, go, real = threading.Event(), threading.Event(), build.pdf

    def slow(resume):
        begun.set()
        assert go.wait(20)
        return real(resume)

    monkeypatch.setattr(build, "pdf", slow)
    drawing = threading.Thread(target=desk.page, args=("first.yaml",))
    drawing.start()
    try:
        assert begun.wait(20)
        typed = threading.Thread(target=rewrite, args=(desk, "Built a pressure sensor board", "Made a pressure sensor board"))
        typed.start()
        typed.join(10)
        assert not typed.is_alive()
    finally:
        go.set()
        drawing.join(20)


def test_a_page_is_drawn_once_and_says_where_each_line_landed(desk, monkeypatch):
    page = desk.page("first.yaml")
    assert page["mark"] == desk.open("first.yaml")["mark"] and page["fits"] and page["room"] > 5
    assert page["pages"] == 1 and page["size"] == [612, 792] and desk.drawing("first.yaml").pictures()[0].lstrip().startswith("<svg")
    line = lines(desk.open("first.yaml"))["Built a pressure sensor board"]
    place = page["places"][line["key"]]
    assert place["page"] == 0 and 0 < place["top"] < place["bottom"] < 1 and place["rows"] == 1
    monkeypatch.setattr(build, "pdf", lambda *_: pytest.fail("the same page was drawn again"))
    assert desk.page("first.yaml") is page


@pytest.mark.parametrize("look", model.TEMPLATES)
def test_every_look_can_be_pointed_at(desk, look):
    desk.do("first.yaml", {"do": "set", "at": ["common.yaml", "layout", "template"], "value": look})
    page, opened = desk.page("first.yaml"), desk.open("first.yaml")
    keys = {line["key"] for line in lines(opened).values() if line["on"]}
    assert keys <= page["places"].keys() and {*page["hand"], *(file for file in page["faces"].values() if file)} <= studio.PAPERS
    assert look == "academic" or all(page["faces"].values()), "the page shows itself in the letters it prints; only Typst has Libertinus"


def test_a_computer_without_typst_is_told_where_to_get_it(desk, monkeypatch):
    monkeypatch.setenv("PATH", "")
    monkeypatch.delenv("KITTY_TYPST", raising=False)
    with pytest.raises(build.BuildError, match="Settings > Modules"):
        desk.page("first.yaml")


# ---- reading ------------------------------------------------------------------------------------------

def test_lines_carry_their_facts_and_their_problems(desk):
    opened = lines(desk.open("first.yaml"))
    assert [fact["text"] for fact in opened["Cut drift from 9 mm to 2 mm"]["facts"]] == ["Cut drift from 9 mm to 2 mm"]
    rewrite(desk, "Cut drift from 9 mm to 2 mm", "Cut drift from 9 mm to 1 mm")
    wrong = lines(desk.open("first.yaml"))["Cut drift from 9 mm to 1 mm"]
    found = [one for one in desk.checks("first.yaml")["found"] if one["key"] == wrong["key"]]
    assert [(one["rule"], one["level"]) for one in found] == [("number", "error")]


def test_facts_no_line_uses_are_offered_and_limits_are_a_warning(desk):
    entry = desk.open("first.yaml")["doc"]["sections"][0]["entries"][0]
    desk.do("first.yaml", {"do": "remove", "at": ["common.yaml", "shared", "gauge", "lines", "radio"]})
    entry = desk.open("first.yaml")["doc"]["sections"][0]["entries"][0]
    assert [fact["id"] for fact in entry["spare"]] == ["gauge.radio"] and entry["careful"] == "The case was a friend's work"


def test_a_posting_is_a_checklist(desk):
    found = desk.match("first.yaml", "Requirements\n- Python and Rust\n- Must be a U.S. citizen")
    states = {term["name"]: term["state"] for line in found["lines"] for term in line["terms"]}
    assert states["Python"] == "shown" and states["Rust"] == "gap" and found["eligibility"] == ["Must be a U.S. citizen"]


def test_each_line_of_a_posting_says_how_much_it_is_wanted(desk):
    found = desk.match("first.yaml", "Requirements\n- Python\nNice to have\n- Rust\nWhat you'll do\n- Write firmware in C")
    assert {line["text"]: line["want"] for line in found["lines"]} == {"Python": "must", "Rust": "preferred", "Write firmware in C": "other"}


def test_the_facts_the_score_counts_are_true_now_and_may_be_printed(desk, folder):
    more = """      drift: {fact: "Cut drift from 9 mm to 2 mm", role: implemented, source: log}
      solar: {fact: "Will add a solar panel", status: planned, source: plan}
      buyer: {fact: "Sold to Example Harbor", confidential: true, source: invoice}
"""
    glider = """  certificates:
    what: Certifications
    facts:
      cloud: {fact: "Example Cloud certificate, storage and Python", source: "https://example.com/badge"}
  glider:
    what: Glider
    status: design
    tools: [Rust]
    facts:
      wing: {fact: "Has a carbon wing", source: plan}
"""
    (folder.parent / "bank.yaml").write_text(BANK.replace('      drift: {fact: "Cut drift from 9 mm to 2 mm", role: implemented, source: log}\n', more) + glider, encoding="utf-8")
    listed = desk.facts("first.yaml")["facts"]
    found = {fact["id"]: (fact["about"], fact["text"]) for fact in listed}
    assert found["gauge.drift"] == ("Tide Gauge", "Cut drift from 9 mm to 2 mm")
    assert [(fact["about"], fact["text"]) for fact in listed if "." not in fact["id"]] == [("Tide Gauge", "C"), ("Tide Gauge", "STM32"), ("Paper Clock", "Python")]
    assert not {"gauge.solar", "gauge.buyer", "gauge.limits", "glider.wing"} & found.keys()
    assert "certificates.cloud" not in found, "a certificate is no work that a line could show"


def test_what_a_form_reads(desk):
    read = desk.reads("first.yaml")
    assert read["fields"]["name"] == "Jordan Avery Lee" and read["fields"]["email"] == "jordan.lee@example.com" and "PROJECTS" in read["fields"]["sections"]
    assert "phone-missing" in {one["rule"] for one in read["found"]} and "Built a pressure sensor board" in read["text"]


def test_a_recruiters_list_is_there_only_when_the_person_has_one(desk, folder, tmp_path):
    assert desk.start()["roles"] == []
    with pytest.raises(model.ResumeError, match="no list"):
        desk.asks("first.yaml", "Embedded Intern")
    elsewhere = tmp_path / "lists.json"
    elsewhere.write_text(json.dumps({"roles": [{"role": "Embedded Intern", "aliases": [], "intern": True, "videos": 9, "latest": PANEL, "repeated": []}]}))
    desk = studio.Studio(folder, elsewhere)
    assert desk.start()["roles"] == ["Embedded Intern"]
    states = {term["name"]: term["state"] for line in desk.asks("first.yaml", "embedded intern")["lines"] for term in line["terms"]}
    assert states == {"C": "shown", "Rust": "gap", "Working with others": "unsaid", "Degree": "gap"}


def test_a_file_with_a_mistake_is_named_and_the_others_still_open(desk, folder):
    (folder / "second.yaml").write_text("base: common.yaml\nsections:\n  - title: Projects\n    entrys: []\n")
    cards = {card["id"]: card for card in desk.start()["versions"]}
    assert "entrys" in cards["second.yaml"]["problem"] and not cards["first.yaml"]["problem"]
    with pytest.raises(model.ResumeError):
        desk.open("second.yaml")
    assert desk.open("first.yaml")["doc"]["name"] == "Jordan Avery Lee"


# ---- what other programs change -------------------------------------------------------------------------

def test_changes_from_outside_are_told_once(desk, folder):
    assert desk.news() is None
    (folder / "first.yaml").write_text(FIRST.replace("Boats and buoys", "Buoys"))
    assert desk.news() == ["first.yaml"] and desk.news() is None
    bank = folder.parent / "bank.yaml"
    bank.write_text(BANK.replace("Slept 59", "Slept 58"))
    assert desk.news() == [] and desk.news() is None  # no source changed, and still something to show


def test_its_own_changes_are_not_news(desk):
    rewrite(desk, "Built a pressure sensor board", "Made a pressure sensor board")
    line = lines(desk.open("first.yaml"))["Drew the time on e-paper"]
    desk.confirm("first.yaml", line["key"], "implemented")
    desk.suggest("first.yaml", line["key"], "Drew the time on an e-paper screen")
    assert desk.news() is None


# ---- facts and suggestions ------------------------------------------------------------------------------

def test_a_true_line_can_be_added_to_the_facts(desk, folder):
    line = lines(desk.open("first.yaml"))["Drew the time on e-paper"]
    assert any(one["key"] == line["key"] and one["rule"] == "untraced" for one in desk.checks("first.yaml")["found"])
    after = desk.confirm("first.yaml", line["key"], "implemented")
    assert [fact["text"] for fact in lines(after)["Drew the time on e-paper"]["facts"]] == ["Drew the time on e-paper"]
    assert not any(one["key"] == line["key"] for one in desk.checks("first.yaml")["found"] if one["level"] == "error")
    assert "said_1" in (folder.parent / "bank.yaml").read_text() and "# the good one" in (folder.parent / "bank.yaml").read_text()


def test_suggestions_wait_for_a_yes(desk):
    line = lines(desk.open("first.yaml"))["Built a pressure sensor board"]
    first = desk.suggest("first.yaml", line["key"], "Built a pressure  sensor board in C", "names the language")
    assert first["text"] == "Built a pressure sensor board in C"
    waiting = lines(desk.open("first.yaml"))["Built a pressure sensor board"]["ideas"]
    assert [(idea["text"], idea["why"]) for idea in waiting] == [("Built a pressure sensor board in C", "names the language")]
    said, after = desk.answer("first.yaml", first["id"], True)
    assert said["why"] == "names the language" and "Built a pressure sensor board in C" in lines(after) and after["undo"]
    second = desk.suggest("first.yaml", line["key"], "Built a board that senses pressure")
    _, after = desk.answer("first.yaml", second["id"], False)
    assert "Built a pressure sensor board in C" in lines(after) and not lines(after)["Built a pressure sensor board in C"]["ideas"]
    with pytest.raises(model.ResumeError, match="gone"):
        desk.answer("first.yaml", second["id"], True)


@pytest.mark.parametrize("text, wrong", [("Cut drift from 9 mm to 1 mm", "1 mm"), ("Cut drift from 9 mm to 2 mm with Kubernetes", "Kubernetes")])
def test_a_suggestion_that_claims_more_than_the_facts_is_refused(desk, folder, text, wrong):
    line = lines(desk.open("first.yaml"))["Cut drift from 9 mm to 2 mm"]
    before = {path.name: path.read_text() for path in folder.glob("*.yaml")}
    with pytest.raises(model.ResumeError, match="no fact supports") as refused:
        desk.suggest("first.yaml", line["key"], text)
    assert wrong in str(refused.value)
    assert not (folder / ".suggestions.json").exists() and before == {path.name: path.read_text() for path in folder.glob("*.yaml")}


# ---- finished files and history ---------------------------------------------------------------------------

def test_exporting_writes_the_page_as_drawn(desk, folder):
    made, = desk.save(["first.yaml"])
    path = folder.parent / "Jordan_Lee_first_Resume.pdf"
    assert made == {"id": "first.yaml", "path": str(path), "fits": True} and path.read_bytes() == desk.drawing("first.yaml").data
    assert desk.open("first.yaml")["saved"] and not desk.open("second.yaml")["saved"]
    rewrite(desk, "Built a pressure sensor board", "Made a pressure sensor board")
    assert not desk.open("first.yaml")["saved"] and not desk.status("first.yaml")["saved"]


def test_exporting_never_replaces_a_file_from_elsewhere(desk, folder):
    theirs = folder.parent / "Jordan_Lee_second_Resume.pdf"
    theirs.write_bytes(b"mine")
    with pytest.raises(model.ResumeError, match="already there"):
        desk.save(["first.yaml", "second.yaml"])
    assert theirs.read_bytes() == b"mine" and not (folder.parent / "Jordan_Lee_first_Resume.pdf").exists()


def test_history_brings_back_an_earlier_state_as_a_step_that_can_be_undone(desk, folder):
    rewrite(desk, "Built a pressure sensor board", "Made a pressure sensor board")
    desk.save(["first.yaml"])
    rewrite(desk, "Made a pressure sensor board", "Soldered a pressure sensor board")
    past = desk.history()["past"]
    assert [one["label"] for one in past] == ["Exported first", "Start of session"] and [one["lines"] for one in past] == [1, 1]
    after = desk.restore("first.yaml", past[1]["id"])
    assert "Built a pressure sensor board" in lines(after) and (folder / "common.yaml").read_text().startswith("# what every version shares")
    assert "Soldered a pressure sensor board" in lines(desk.undo("first.yaml"))
    with pytest.raises(model.ResumeError, match="no longer kept"):
        desk.restore("first.yaml", "19990101-000000-000000")


def test_a_copy_can_say_what_it_is_for(desk):
    made = desk.copy("first.yaml", "Acme Firmware Intern", about="Acme, Firmware Intern")
    assert made == "Acme_Firmware_Intern.yaml"
    opened = desk.open(made)["doc"]
    assert opened["about"] == "Acme, Firmware Intern" and opened["title"] == "Acme Firmware Intern"
    assert desk.open("first.yaml")["doc"]["about"] == "Boats and buoys"


def test_the_mark_of_a_finished_file_is_the_one_the_page_has(desk, folder):
    desk.save(["first.yaml"])
    assert written.made_from(folder.parent / "Jordan_Lee_first_Resume.pdf") == desk.page("first.yaml")["mark"]


# ---- taking one away --------------------------------------------------------------------------------

def test_a_removed_resume_is_gone_from_the_folder_and_undo_brings_it_back(desk, folder):
    text = (folder / "second.yaml").read_text()
    desk.remove("second.yaml")
    assert not (folder / "second.yaml").exists() and [card["id"] for card in desk.start()["versions"]] == ["first.yaml"]
    assert "second.yaml" in desk.undo("first.yaml")["reached"] and (folder / "second.yaml").read_text() == text
    with pytest.raises(model.ResumeError, match="no longer there"):
        desk.redo("second.yaml")
    assert not (folder / "second.yaml").exists()


def test_what_others_share_and_the_only_resume_stay(desk):
    for name in ("common.yaml", "nothing.yaml"):
        with pytest.raises(model.ResumeError, match="no such resume"):
            desk.remove(name)
    desk.remove("second.yaml")
    with pytest.raises(model.ResumeError, match="only resume"):
        desk.remove("first.yaml")


# ---- small answers ----------------------------------------------------------------------------------

def test_shared_blocks_say_in_which_kind_of_section_they_stand(desk):
    blocks = {block["name"]: block["section"] for block in desk.open("first.yaml")["doc"]["blocks"]}
    assert blocks == {"lab": "Experience", "shop": "Experience", "gauge": "Projects"}
    desk.do("first.yaml", {"do": "remove", "at": ["first.yaml", "sections", 0, "entries", 0]})
    assert {block["name"]: block["section"] for block in desk.open("first.yaml")["doc"]["blocks"]}["gauge"] == "Projects"  # another resume still prints it


def test_a_problem_names_the_file_without_the_way_to_it(desk, folder):
    (folder / "first.yaml").write_text("base: common.yaml\nsections: [")
    with pytest.raises(model.ResumeError) as said:
        desk.news(), desk.open("first.yaml")
    assert str(said.value).startswith("first.yaml") and str(folder) not in str(said.value)
    assert next(card["problem"] for card in desk.start()["versions"] if card["id"] == "first.yaml").startswith("first.yaml")
