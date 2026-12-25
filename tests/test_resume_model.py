import pytest

from kitty.core.resume import model
from kitty.core.resume.model import ResumeError, date_range, parse, runs


def minimal(**extra):
    return {"name": "Jordan Lee", "contact": ["jordan@example.com"],
            "sections": [{"title": "Honors", "items": ["Dean's list"]}], **extra}


def entry(**fields):
    return minimal(sections=[{"title": "Experience", "entries": [{"title": "Intern", **fields}]}])


def test_inline_markup_becomes_runs_and_leaves_ordinary_asterisks_alone():
    assert [(r.text, r.bold, r.italic, r.url) for r in runs("**Built** a [mesh](https://x.org/a_b) in *C++*")] == [
        ("Built", True, False, None), (" a ", False, False, None), ("mesh", False, False, "https://x.org/a_b"),
        (" in ", False, False, None), ("C++", False, True, None)]
    assert "".join(r.text for r in runs("a 4 * 4 grid and 2*3")) == "a 4 * 4 grid and 2*3"


@pytest.mark.parametrize("fields, shown", [
    ({"start": "2026-05", "end": "2026-08"}, "May 2026 – Aug 2026"),
    ({"start": "2025-09", "end": "present"}, "Sep 2025 – Present"),
    ({"start": 2024, "end": 2026}, "2024 – 2026"),
    ({"end": "2030-05", "expected": True}, "Expected May 2030"),
    ({"start": "2026-08", "end": "2030-05", "expected": True}, "Aug 2026 – May 2030 (expected)"),
    ({"start": "2026-05", "end": "2026-05"}, "May 2026"),
    ({"dates": "Summer 2026"}, "Summer 2026"),
    ({}, ""),
])
def test_dates_are_written_one_way(fields, shown):
    assert date_range(fields) == shown


@pytest.mark.parametrize("bad", ["2026/05", "2026-13", "26-05", "May"])
def test_a_date_nobody_can_place_is_refused_with_its_location(bad):
    with pytest.raises(ResumeError, match=r"sections\[0\]\.entries\[0\]\.start"):
        parse(entry(start=bad))


def test_end_before_start_is_refused():
    with pytest.raises(ResumeError, match="ends before it starts"):
        parse(entry(start="2026-05", end="2025-05"))


def test_a_misspelled_key_is_an_error_because_its_content_would_vanish():
    with pytest.raises(ResumeError, match=r"unknown key 'bullet'.*bullets"):
        parse(entry(bullet=["Built a rig"]))


def test_an_unquoted_colon_that_yaml_turned_into_a_mapping_is_explained():
    with pytest.raises(ResumeError, match="quote the whole line"):
        parse(entry(bullets=[{"Stack": "C++ and Python"}]))


def test_a_section_needs_exactly_one_kind_of_content():
    with pytest.raises(ResumeError, match="exactly one of"):
        parse(minimal(sections=[{"title": "Skills"}]))
    with pytest.raises(ResumeError, match="exactly one of"):
        parse(minimal(sections=[{"title": "Skills", "text": "a", "items": ["b"]}]))


def test_contact_items_become_working_links_with_readable_text():
    resume = parse(minimal(contact=["Austin, TX", "(512) 555-0142", "jordan@example.com", "github.com/jordanlee",
                                    {"text": "Portfolio", "url": "https://jordan.dev"}]))
    assert [(c.text, c.url) for c in resume.contact] == [
        ("Austin, TX", None), ("(512) 555-0142", None), ("jordan@example.com", "mailto:jordan@example.com"),
        ("github.com/jordanlee", "https://github.com/jordanlee"), ("Portfolio", "https://jordan.dev")]


def test_bullets_keep_their_link_to_the_facts_behind_them():
    resume = parse(entry(bullets=[{"text": "Ran 45 trials", "from": ["mesh.trials"]}, "Wrote docs"]))
    bullets = resume.sections[0].entries[0].bullets
    assert [(b.text, b.facts) for b in bullets] == [("Ran 45 trials", ("mesh.trials",)), ("Wrote docs", ())]


def test_a_city_split_from_its_state_by_an_unquoted_comma_is_explained():
    with pytest.raises(ResumeError, match=r"contact\[1\].*quote 'Columbus, OH'"):
        parse(minimal(contact=["Columbus", "OH", "j@example.com"]))


@pytest.mark.parametrize("entry, message", [
    ({"org": "Acme", "bullets": ["Ran 2 lines"], "roles": [{"title": "Lead"}]}, r"entries\[0\].*bullets.*inside a role"),
    ({"org": "Acme", "tags": ["Excel"], "roles": [{"title": "Lead"}]}, r"entries\[0\].*tags.*inside a role"),
    ({"org": "Acme", "title": "Lead", "roles": [{"title": "Lead"}]}, r"entries\[0\].*title.*inside a role"),
    ({"org": "Acme", "roles": [{"title": "Lead", "org": "Acme West"}]}, r"roles\[0\]: unknown key 'org'"),
    ({"org": "Acme", "roles": [{"title": "Lead", "roles": [{"title": "x"}]}]}, r"roles\[0\]: unknown key 'roles'"),
    ({"roles": [{"title": "Lead"}]}, r"entries\[0\].*needs an org"),
])
def test_fields_no_layout_draws_under_nested_roles_are_refused(entry, message):
    with pytest.raises(ResumeError, match=message):
        parse(minimal(sections=[{"title": "Experience", "entries": [entry]}]))


def test_a_term_can_stand_in_for_months_nobody_remembers():
    entry = lambda **dates: parse(minimal(sections=[{"title": "Projects", "entries": [{"title": "Robot", **dates}]}])).sections[0].entries[0]
    assert entry(start="fall 2025", end="present").dates == "Fall 2025 – Present"
    assert entry(start="Fall 2025", end="Spring 2026").dates == "Fall 2025 – Spring 2026"
    assert entry(start="fall 2025", end="fall 2025").dates == "Fall 2025"
    with pytest.raises(ResumeError, match="ends before it starts"):
        entry(start="Fall 2025", end="Spring 2025")
    with pytest.raises(ResumeError, match="YYYY-MM, YYYY or 'Fall 2025'"):
        entry(start="autumnish 2025")


@pytest.mark.parametrize("shown, record, same", [
    ("Fall 2025", "2025-09", True), ("Fall 2025", "Fall 2025", True), ("2025", "2025-09", True), ("2025", "Fall 2025", True),
    ("Fall 2025", "2025-02", False), ("Fall 2025", "2024-09", False), ("2025-09", "2025-10", False), ("present", "present", True), ("Fall 2025", "2025", False), ("2025-09", "Fall 2025", False), ("present", "2025-09", False),
])
def test_dates_agree_when_one_is_only_coarser(shown, record, same):
    assert model.dates_agree(shown, record) is same


# ---- found by a reviewer who tried to break the tool ----

def written(tmp_path, body: str) -> model.Resume:
    path = tmp_path / "me.yaml"
    path.write_text("name: Jordan Lee\n" + body, encoding="utf-8")
    return model.load(path)


SKILLS = "sections:\n  - {title: Skills, text: C}\n"


@pytest.mark.parametrize("typed", ["07700123456", "+15125550142", "0123", "12:30", "3.10", "1_000", "Yes", "NULL ISLAND"])
def test_yaml_never_changes_what_the_person_typed(tmp_path, typed):
    assert written(tmp_path, f"contact:\n  - {typed}\n{SKILLS}").contact[0].text == typed


@pytest.mark.parametrize("state", ["ON", "NO", "TX"])
def test_a_province_yaml_would_read_as_a_yes_or_no_is_still_a_split_city(tmp_path, state):
    with pytest.raises(ResumeError, match=f"quote 'Toronto, {state}'"):
        written(tmp_path, f"contact: [Toronto, {state}, a@example.com]\n{SKILLS}")


def test_text_yaml_would_drop_as_a_comment_is_refused(tmp_path):
    with pytest.raises(ResumeError, match=r"line 6.*'#1 of 40 reps'.*quote"):
        written(tmp_path, "sections:\n  - title: Experience\n    entries:\n      - title: Rep\n        note: Ranked #1 of 40 reps\n")
    assert written(tmp_path, f"headline: Rep  # a real comment\n{SKILLS}").headline == "Rep"


def test_a_key_typed_twice_is_refused_because_one_copy_would_vanish(tmp_path):
    with pytest.raises(ResumeError, match="line 7.*'bullets'.*twice"):
        written(tmp_path, "sections:\n  - title: Experience\n    entries:\n      - title: Rep\n        bullets: [First]\n        bullets: [Second]\n")


def test_months_may_be_written_out():
    made = parse(entry(start="May 2026", end="August 2026")).sections[0].entries[0]
    assert (made.start, made.end, made.dates) == ("2026-05", "2026-08", "May 2026 – Aug 2026")


@pytest.mark.parametrize("fields, message", [
    ({"expected": "2029-05"}, "expected: write true or false"),
    ({"start": "2025-08", "expected": True}, "expected.*needs an end date"),
    ({"end": "present", "expected": True}, "expected.*needs an end date"),
    ({"url": ["a.com", "b.com"]}, "url.*found a list"),
])
def test_fields_that_used_to_crash_say_what_they_need(fields, message):
    with pytest.raises(ResumeError, match=message):
        parse(entry(**fields))


@pytest.mark.parametrize("changes, message", [
    ({"lang": "english"}, "lang.*en-US"),
    ({"lang": "zh-Hans"}, "lang.*en-US"),
    ({"sections": [{"text": "C"}]}, r"sections\[0\].*needs a title"),
    ({"sections": [{"title": "Skills", "groups": [{"items": ["C"]}]}]}, r"groups\[0\].*needs a label"),
    ({"sections": [{"title": "Skills", "groups": [{"label": "Tools", "items": []}]}]}, r"groups\[0\].*items"),
    ({"layout": {"dates": "none"}}, "dates.*house"),
    ({"layout": {"accent": "#ffd700"}}, "accent.*too pale"),
])
def test_values_a_template_cannot_draw_are_refused_with_the_reason(changes, message):
    with pytest.raises(ResumeError, match=message):
        parse(minimal(**changes))


def test_a_dark_accent_and_the_house_layout_are_fine():
    assert parse(minimal(layout={"accent": "#1f4e79"})).layout.accent == "#1f4e79"
    assert parse(minimal(layout={"template": "house", "dates": "none"})).layout.dates == "none"


def test_a_contact_line_typed_as_one_string_is_split_and_blanks_are_dropped():
    made = parse(minimal(contact=["Austin, TX | (512) 555-0142 | a@example.com", "", {"url": "github.com/jordan"}]))
    assert [(c.text, c.url) for c in made.contact] == [("Austin, TX", None), ("(512) 555-0142", None), ("a@example.com", "mailto:a@example.com"),
                                                      ("github.com/jordan", "https://github.com/jordan")]


def test_blank_bullets_are_dropped():
    assert [b.text for b in parse(entry(bullets=["", "Built 4 rigs"])).sections[0].entries[0].bullets] == ["Built 4 rigs"]


@pytest.mark.parametrize("text, expected", [
    ("**[Mesh](https://x.org/m)** router", [("Mesh", True, False, "https://x.org/m"), (" router", False, False, None)]),
    ("[**Mesh**](x.org/m)", [("Mesh", True, False, "https://x.org/m")]),
    ("***Both***", [("Both", True, True, None)]),
    ("[wiki](https://en.wikipedia.org/wiki/Foo_(bar)) now", [("wiki", False, False, "https://en.wikipedia.org/wiki/Foo_(bar)"), (" now", False, False, None)]),
    ("[demo](demo.example.com)", [("demo", False, False, "https://demo.example.com")]),
    ("Uses **kwargs and *args", [("Uses **kwargs and *args", False, False, None)]),
])
def test_markup_inside_markup_and_short_addresses_work(text, expected):
    assert [(r.text, r.bold, r.italic, r.url) for r in runs(text)] == expected


@pytest.mark.parametrize("encoding", ["utf-8-sig", "utf-16", "cp1252"])
def test_files_saved_by_other_editors_are_read(tmp_path, encoding):
    (tmp_path / "me.yaml").write_text(f"name: José García\n{SKILLS}", encoding=encoding)
    assert model.load(tmp_path / "me.yaml").name == "José García"


def test_winter_may_open_or_close_a_year():
    made = lambda **dates: parse(entry(**dates)).sections[0].entries[0].dates
    assert made(start="Winter 2025", end="Spring 2025") == "Winter 2025 – Spring 2025"
    assert made(start="Fall 2025", end="Winter 2025") == "Fall 2025 – Winter 2025"
    assert model.dates_agree("Winter 2025", "2025-01") and model.dates_agree("Winter 2025", "2025-12") and not model.dates_agree("Winter 2025", "2025-07")


def test_a_full_date_loses_only_its_day():
    assert parse(entry(start="2026-05-01", end="2026-08-15")).sections[0].entries[0].dates == "May 2026 – Aug 2026"
    assert model.read_date("2026-13-01") is None


# ---- versions that share one base --------------------------------------------------------------

COMMON = """
name: Jordan Lee
contact: [jordan@example.com]
bank: facts/bank.yaml
layout: {template: house, spacing: 0.3}
shared:
  school:
    title: Education
    entries: [{title: B.S. in Electrical Engineering, org: Example State University}]
  pack:
    title: Battery Pack Monitor
    tags: [STM32, C]
    lines:
      sleep: {text: Cut sleep current from 410 µA to 38 µA, from: [pack.sleep]}
      board: {text: Designed a 4-layer board, from: [pack.board]}
"""


def version(folder, body: str) -> model.Resume:
    (folder / "versions").mkdir(exist_ok=True)
    (folder / "common.yaml").write_text(COMMON)
    path = folder / "versions" / "a.yaml"
    path.write_text(f"base: ../common.yaml\n{body}")
    return model.load(path)


def test_a_version_takes_what_it_shares_from_its_base(tmp_path):
    made = version(tmp_path, "sections: [{use: school}, {title: Projects, entries: [{use: pack}]}]")
    assert (made.name, made.layout.template, made.layout.spacing) == ("Jordan Lee", "house", 0.3)
    assert made.sections[0].entries[0].org == "Example State University"
    assert [line.facts for line in made.sections[1].entries[0].bullets] == [("pack.sleep",), ("pack.board",)]
    assert (tmp_path / "versions" / made.bank).resolve() == tmp_path / "facts" / "bank.yaml"


def test_a_version_picks_lines_by_name_in_its_own_order_and_changes_what_it_names(tmp_path):
    made = version(tmp_path, "layout: {spacing: 0.1}\nsections: [{title: Projects, entries: [{use: pack, tags: [KiCad], lines: [board, sleep]}]}]")
    entry = made.sections[0].entries[0]
    assert (entry.title, entry.tags, [line.facts[0] for line in entry.bullets]) == ("Battery Pack Monitor", ("KiCad",), ["pack.board", "pack.sleep"])
    assert (made.layout.template, made.layout.spacing) == ("house", 0.1)


@pytest.mark.parametrize("body, words", [
    ("sections: [{use: scool}]", "scool.*school, pack"),
    ("sections: [{title: Projects, entries: [{use: pack, lines: [slep]}]}]", "slep.*sleep, board"),
    ("sections: [{use: school, lines: [sleep]}]", "school.*no lines"),
])
def test_a_shared_name_that_does_not_exist_is_refused_with_the_names_that_do(tmp_path, body, words):
    with pytest.raises(ResumeError, match=words):
        version(tmp_path, body)


def test_shared_blocks_without_a_base_are_refused():
    with pytest.raises(ResumeError, match="use.*base"):
        parse(minimal(sections=[{"use": "school"}]))


@pytest.mark.parametrize("bad", ["2", "-1", "tight"])
def test_a_spacing_outside_its_range_is_refused(bad):
    with pytest.raises(ResumeError, match="layout.spacing.*0.*1"):
        parse(minimal(layout={"spacing": bad}))


def test_dates_can_stay_with_school_and_work_and_leave_the_projects(tmp_path):
    dated = {"start": "2026-05", "end": "2026-08"}
    source = minimal(layout={"dates": "jobs"}, sections=[
        {"title": "Education", "entries": [{"title": "B.S. in Biology", "org": "Example State", "end": "2029-05", "expected": True}]},
        {"title": "Selected Projects", "entries": [{"title": "Tide Gauge", **dated}]},
        {"title": "Experience", "entries": [{"title": "Deckhand", "org": "Harbor Co", **dated}]}])
    school, project, job = (section.entries[0] for section in parse(source).sections)
    assert (school.dates, project.dates, project.start, job.dates) == ("Expected May 2029", "", "", "May 2026 – Aug 2026")
    assert parse(source).layout.dates == "right"
    assert parse({**source, "layout": {"dates": "right"}}).sections[1].entries[0].dates == "May 2026 – Aug 2026"
