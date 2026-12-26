from datetime import date

import pytest

from kitty.core.resume import lint, model
from test_resume_build import EXAMPLES

TODAY = date(2026, 12, 22)


def one(bullet, **entry):
    return model.parse({"name": "Jordan Lee", "contact": ["j@example.com"], "sections": [
        {"title": "Experience", "entries": [{"title": "Technician", "org": "Acme", "start": "2024-01", "end": "2025-01", "bullets": [bullet], **entry}]}]})


def rules(resume):
    return {f.rule for f in lint.findings(lint.from_resume(resume), TODAY) if f.level != "info"}


@pytest.mark.parametrize("bullet, rule", [
    ("Responsible for the test bench", "weak-opener"),
    ("Worked on verification of a chip", "weak-opener"),
    ("Worked with Python and SQL on several tools", "weak-opener"),
    ("Worked with the robotics club", "weak-opener"),
    ("Leveraged Python to parse 40 logs", "inflated"),
    ("Spearheaded a lab move for 12 benches", "inflated"),
    ("Results-driven technician with a proven track record", "cliche"),
    ("Rebuilt the test bench, ensuring seamless operation", "tail-clause"),
    ("Improved test throughput by 40%", "bare-percent"),
    ("Cut setup time by X% for the bench", "placeholder"),
    ("Cut setup time to [number] minutes", "placeholder"),
    ("Hold AWS D1.1 for plate; current status to be confirmed", "placeholder"),
    ("I rebuilt the test bench", "pronoun"),
    ("Rebuilt our test bench", "pronoun"),
    ("Creating fixtures for 12 benches", "gerund-opener"),
    ("Manage 12 test benches", "tense"),
    ("Lead a team of 4 technicians", "tense"),
    ("Rebuilt the the test bench", "double-word"),
    ("Rebuilt the test bench and recieved new probes", "spelling"),
    ("Wrote javascript for the bench display", "casing"),
    ("Rebuilt the bench. " * 14, "length"),
    ("Rated ★★★★☆ in soldering", "symbols"),
])
def test_each_weakness_is_named(bullet, rule):
    assert rule in rules(one(bullet))


# Strong lines from the research (references/bullets.md); a linter that flags these is wrong.
STRONG = """Closed tills and trained 3 new cashiers
Served a 6-table section; assigned large parties from month four
Picked 115–120 order lines per hour for six months against a target of 100
Cared for 10 residents per shift; reported leg swelling that was diagnosed as a blood clot
Moved 4 attorneys to one shared calendar, making weekly double bookings rare
Cut search API p95 latency from 1.8 s to 600 ms by adding an index and caching
Redesigned race-car pedal box using CAD and FEA, cutting mass from 1.9 kg to 1.4 kg
Coded 60 interview transcripts with a second coder and revised the codebook
Built a dashboard used weekly by 15 managers, replacing a 5-hour Excel report
Worked with nine others to turn payload limits into scoring rules for a drone contest
Taught math to 56 students; passes on the same test rose from 31 to 44 after adding small groups
Managed 6 staff, hiring 2 and conducting reviews; annual departures fell from 5 to 2
Closed $350K against a $250K Q3 quota; finished the year at 102%
Built a UVM environment for an AXI4-Lite register block; reached 96% functional coverage and found 7 RTL bugs, 2 in reset sequencing
Designed a UDP parser in SystemVerilog on an Artix-7; closed post-route timing at 156.25 MHz with 0.21 ns WNS and 9% LUT use
Traced intermittent CAN dropouts to a missing termination resistor by scope; logged zero error frames over a 12-hour bench run
Quantified thermocouple bias of 1.3 ± 0.2 °C over 30 trials; the lab adopted the correction in its test procedure""".splitlines()


@pytest.mark.parametrize("bullet", STRONG)
def test_strong_lines_come_back_clean(bullet):
    assert rules(one(bullet)) == set()


def test_present_tense_is_right_for_a_current_job():
    assert "tense" not in rules(one("Manage 12 test benches", end="present"))


def test_mixed_end_punctuation_and_repeated_openers():
    entry = {"title": "Technician", "start": "2024-01", "end": "2025-01",
             "bullets": ["Built rig A for 2 labs.", "Built rig B for 3 labs", "Built rig C for 4 labs", "Built rig D for 5 labs"]}
    found = {f.rule for f in lint.findings(lint.from_resume(model.parse({"name": "J", "sections": [{"title": "Experience", "entries": [entry]}]})), TODAY)}
    assert {"end-punctuation", "repeat-verb"} <= found


def test_a_skill_nothing_on_the_page_demonstrates_is_listed_by_name():
    resume = model.parse({"name": "J", "sections": [
        {"title": "Projects", "entries": [{"title": "Rig", "tags": ["KiCad"], "bullets": ["Wrote drivers in C for 3 boards"]}]},
        {"title": "Skills", "groups": [{"label": "Tools", "items": ["C", "KiCad", "CUDA", "teamwork"]}]}]})
    found = {f.rule: f.message for f in lint.findings(lint.from_resume(resume), TODAY)}
    assert "CUDA" in found["skill-unproven"] and "KiCad" not in found["skill-unproven"]
    assert "teamwork" in found["soft-skill"]


def test_a_gpa_needs_its_scale():
    note = {"title": "Education", "entries": [{"title": "B.S.", "org": "State", "end": "2025-05", "note": "GPA 3.7"}]}
    assert "gpa-scale" in rules(model.parse({"name": "J", "sections": [note]}))


def test_the_shipped_example_is_clean():
    assert rules(model.load(EXAMPLES / "student.yaml")) == set()


@pytest.mark.parametrize("bullet, wrong", [
    ("Recertified 12 multistate licences and logged neuro checks", []), ("Built a multi-site rig with 2 profilers", []),
    ("Recieved 12 shipments and seperated them", ["recieved", "seperated"]), ("Manged 12 shipments", ["manged"]),
])
def test_spelling_knows_prefixes_and_trade_words_but_catches_real_errors(bullet, wrong):
    found = [f.message for f in lint.findings(lint.from_resume(one(bullet)), TODAY) if f.rule == "spelling"]
    assert [word for word in ("recertified", "multistate", "neuro", "multi", "profilers", "recieved", "seperated", "manged") if any(word in m for m in found)] == wrong


def test_star_ratings_in_a_skills_list_are_reported_once_and_not_as_part_of_the_name():
    rated = model.parse({"name": "J", "sections": [
        {"title": "Projects", "entries": [{"title": "Rig", "bullets": ["Queried 3 tables with SQL"]}]},
        {"title": "Skills", "groups": [{"label": "Tools", "items": ["SQL ★★★★☆", "Excel ★★★★★"]}]}]})
    found = lint.findings(lint.from_resume(rated), TODAY)
    assert [f.level for f in found if f.rule == "symbols"] == ["warn"]
    assert next(f.message for f in found if f.rule == "skill-unproven").endswith(": Excel")


@pytest.mark.parametrize("title, bullet, wrong", [
    ("Reporting Asistant", "Filed 40 records a day", "asistant"), ("Shift Manger", "Ran 4-person shifts", "manger"),
    ("Clerk", "Answered costumer calls about 30 orders a day", "costumer"), ("Enginering Intern", "Drew 12 parts", "enginering"),
])
def test_misspelled_titles_and_real_word_slips_are_caught(title, bullet, wrong):
    source = model.parse({"name": "J", "sections": [{"title": "Experience", "entries": [{"title": title, "org": "Oakmere Dabrowski LLC", "bullets": [bullet]}]}]})
    message = next(f.message for f in lint.findings(lint.from_resume(source), TODAY) if f.rule == "spelling")
    assert wrong in message.lower() and "oakmere" not in message.lower()


def test_ordinary_titles_and_names_are_not_flagged_as_misspelled():
    titles = ["Engineering Technician", "Managers' Assistant", "Certified Specialists Lead", "Director of Research", "University Relations Associate"]
    source = model.parse({"name": "J", "sections": [{"title": "Experience", "entries": [{"title": t, "org": "Technova Universal", "bullets": ["Ran 4 labs"]} for t in titles]}]})
    assert not [f for f in lint.findings(lint.from_resume(source), TODAY) if f.rule == "spelling"]


@pytest.mark.parametrize("text, flagged", [("GPA 3.42/4.0", False), ("GPA 3.4/4.0", False), ("GPA 3.42", True), ("GPR: 3.425 of 4.0", False)])
def test_the_gpa_scale_is_recognised_at_any_precision(text, flagged):
    source = model.parse({"name": "J", "sections": [{"title": "Education", "entries": [{"title": "B.S. in Physics", "note": text}]}]})
    assert any(f.rule == "gpa-scale" for f in lint.findings(lint.from_resume(source), TODAY)) == flagged


def test_code_names_are_not_offered_silly_corrections():
    assert not [f for f in lint.findings(lint.from_resume(one("Wrote a PID 1 program that calls getpid and pause directly")), TODAY) if f.rule == "spelling"]


def test_a_skill_shown_in_another_form_counts_as_shown():
    source = model.parse({"name": "J", "sections": [
        {"title": "Experience", "entries": [{"title": "Clerk", "bullets": ["Scheduled 40 patients a day", "Reconcile the books monthly"]}]},
        {"title": "Skills", "groups": [{"label": "Office", "items": ["scheduling", "monthly reconciliation", "payroll"]}]}]})
    assert next(f.message for f in lint.findings(lint.from_resume(source), TODAY) if f.rule == "skill-unproven").endswith(": payroll")


# ---- words that mean one thing on a résumé and another in a trade ----

@pytest.mark.parametrize("bullet", [
    "Built a todo app in React used by 12 classmates", "Placed 14 children in foster care", "Modelled 3 leveraged buyouts", "Inspected 12 elevated work platforms", "Graded ME 340 homework for 60 students",
    "Coached the regional champion robotics team of 8", "Ran 3 workshops at Walla Walla Community College", "Optimized the report query, taking it from 12 s to 300 ms", "Set up 4 dedicated servers",
    "Ran CSS Grid and flexbox workshops for 20 students",
])
def test_trade_terms_and_place_names_are_not_faults(bullet):
    assert rules(one(bullet)) == set()


@pytest.mark.parametrize("bullet, rule", [
    ("Enhanced the onboarding process", "inflated"), ("Optimized the workflow", "inflated"), ("Wrote comprehensive reports for 4 teams", "inflated"), ("Presented to 12 stakeholders", "inflated"),
    ("Ran 3 cross-functional projects", "inflated"), ("Championed 2 safety programs", "inflated"), ("Fostered teamwork across 3 shifts", "inflated"), ("Dedicated nurse with 4 years on nights", "cliche"),
    ("Asked them to call ME about 3 rigs", None), ("Told me about 3 rigs", "pronoun"), ("Cut setup time to [X] minutes", "placeholder"), ("Cut cost by [insert metric]", "placeholder"),
    ("TODO: add the metric for 3 rigs", "placeholder"), ("Cut time by XX% on 3 rigs", "placeholder"),
])
def test_overused_words_are_named_wherever_the_guidance_lists_them(bullet, rule):
    assert rule is None and "pronoun" not in rules(one(bullet)) or rule in rules(one(bullet))


def test_brackets_that_belong_to_a_citation_are_not_leftovers():
    items = ['[J1] J. Lee and A. Roe, "A rig," Test Letters, 2025', "Lee, J. A rig. Test Letters [in press]", "[3] Roe, A. Another rig. Test Letters, 2024", "Lee, J. A third rig [preprint]"]
    source = model.parse({"name": "J", "sections": [{"title": "Publications", "items": items}]})
    assert "placeholder" not in rules(source)


@pytest.mark.parametrize("lang, flagged", [("en-GB", False), ("en-AU", False), ("en-US", True)])
def test_british_spelling_is_right_in_a_british_document_and_a_slip_in_an_american_one(lang, flagged):
    source = one("Organised 4 programmes and analysed the colour data in the centre while travelling")
    import dataclasses
    assert ("spelling" in rules(dataclasses.replace(source, lang=lang))) is flagged
    assert "spelling" in rules(dataclasses.replace(one("Recieved 4 shipments"), lang=lang))


@pytest.mark.parametrize("skill, bullet, shown", [
    ("aluminum MIG (GMAW)", "Weld aluminum with MIG (GMAW) on 3 crane jobs", True),
    ("stick (SMAW)", "Welded 40 platforms in FCAW and SMAW", True),
    ("Python (pandas)", "Cleaned 40 survey files with pandas", True),
    ("aluminum TIG", "Weld aluminum with MIG on 3 crane jobs", False),
    ("Verilog (VHDL)", "Wrote 4 modules in VHDL", False),
    ("MATLAB (basic)", "Welded 40 platforms", False),
])
def test_a_skill_is_shown_by_its_words_apart_or_by_the_name_in_its_brackets(skill, bullet, shown):
    source = {"name": "J", "sections": [{"title": "Experience", "entries": [{"title": "Welder", "start": "2024-01", "end": "2025-01", "bullets": [bullet]}]},
                                        {"title": "Skills", "groups": [{"label": "Tools", "items": [skill]}]}]}
    unproven = [f.message for f in lint.findings(lint.from_resume(model.parse(source)), TODAY) if f.rule == "skill-unproven"]
    assert not any(skill in message for message in unproven) is shown


def test_assisted_is_an_honest_verb_and_only_worth_a_look():
    found = [f for f in lint.findings(lint.from_resume(one("Assisted the team with 3 client interviews")), TODAY) if f.rule == "weak-opener"]
    assert [f.level for f in found] == ["info"]


@pytest.mark.parametrize("title, count, said", [("Projects", 5, False), ("Projects", 6, True), ("Selected Projects", 7, True), ("Experience", 6, False)])
def test_more_projects_than_a_quick_read_reaches_are_named(title, count, said):
    entries = [{"title": f"Bench {n}", "start": "2024-01", "end": "2024-02", "bullets": [f"Rebuilt bench {n} for 12 boards"]} for n in range(count)]
    resume = model.parse({"name": "Jordan Lee", "contact": ["j@example.com"], "sections": [{"title": title, "entries": entries}]})
    assert ("project-count" in rules(resume)) is said
