"""Claims against the bank. Two failures matter equally: an invented line that passes, and an honest line that is refused."""
from pathlib import Path

import pytest

from kitty.core.resume import bank, claims, model

EXAMPLES = Path(__file__).with_name("fixtures") / "resume"
BANK = {"person": "Jordan Lee", "entries": {
    "pack": {"what": "Battery Pack Monitor", "start": "2026-03", "end": "2026-10", "tools": ["STM32", "C", "KiCad"],
             "facts": {"sleep": {"fact": "Sleep current went from 410 µA to 38 µA", "role": "implemented", "source": "repo"},
                       "test": {"fact": "Ran about 40 bench tests on a prototype", "role": "contributed", "source": "said", "exact": "estimate"}}},
    "mesh": {"what": "Mesh Network", "start": "2026-01", "end": "present", "status": "planned", "tools": ["Python"],
             "facts": {"goal": {"fact": "Plan to support 12 nodes", "source": "said"}}}}}


def found(source: dict, record: dict) -> list[tuple[str, str]]:
    return [(f.rule, f.level) for f in claims.check(model.parse({"name": "Jordan Lee", **source}), bank.parse(record))]


def resume(*bullets, entry=None, skills=None):
    entry = {"title": "Battery Pack Monitor", "start": "2026-03", "end": "2026-10", "tags": ["C"], "bullets": list(bullets), **(entry or {})}
    sections = [{"title": "Projects", "entries": [entry]}]
    if skills:
        sections.append({"title": "Skills", "groups": [{"label": "Tools", "items": skills}]})
    return {"contact": ["j@example.com"], "sections": sections}


def rules(*args, **kwargs):
    return found(resume(*args, **kwargs), BANK)


def test_a_faithful_bullet_raises_nothing():
    assert rules({"text": "Cut sleep current from 410 µA to 38 µA", "from": ["pack.sleep"]}) == []


@pytest.mark.parametrize("text", [
    "Cut sleep current from 410 µA to 30 µA",
    "Cut sleep current by 91%, from 410 µA to 38 µA",
    "Cut sleep current from 410 µA to 38 µA across three boards",
    "Cut sleep current from 410 mA to 38 mA",
])
def test_a_number_the_facts_do_not_contain_is_an_error(text):
    assert ("number", "error") in rules({"text": text, "from": ["pack.sleep"]})


def test_the_message_names_the_number_and_the_fact():
    first = claims.check(model.parse({"name": "J", **resume({"text": "Cut sleep current to 30 µA", "from": ["pack.sleep"]})}), bank.parse(BANK))[0]
    assert "30 µA" in first.message and "pack.sleep" in first.message
    assert first.where == "Projects › Battery Pack Monitor › bullet 1"


def test_a_tool_the_entry_never_used_is_an_error_even_when_another_entry_used_it():
    assert ("tool", "error") in rules({"text": "Cut sleep current from 410 µA to 38 µA with Python", "from": ["pack.sleep"]})


def test_a_verb_above_the_recorded_role_is_an_error():
    assert ("ownership", "error") in rules({"text": "Led about 40 bench tests on a prototype", "from": ["pack.test"]})
    assert rules({"text": "Contributed to about 40 bench tests on a prototype", "from": ["pack.test"]}) == []


def test_a_dropped_qualifier_is_caught():
    dropped = rules({"text": "Contributed to 40 bench tests on a board", "from": ["pack.test"]})
    assert dropped.count(("qualifier", "warn")) == 2


def test_planned_work_cannot_be_written_as_done():
    planned = {"title": "Mesh Network", "start": "2026-01", "end": "present", "tags": []}
    assert ("status", "error") in rules({"text": "Built a mesh supporting 12 nodes", "from": ["mesh.goal"]}, entry=planned)
    assert ("status", "error") in rules({"text": "Design stage: a mesh meant to support 12 nodes", "from": ["mesh.goal"]}, entry=planned)
    assert rules({"text": "Planned a mesh meant to support 12 nodes", "from": ["mesh.goal"]}, entry={**planned, "title": "Mesh Network (planned)"}) == []


def test_a_bullet_without_a_source_and_a_source_that_does_not_exist():
    assert ("untraced", "error") in rules("Cut sleep current")
    assert ("missing-fact", "error") in rules({"text": "Cut sleep current", "from": ["pack.slep"]})


def test_dates_that_differ_from_the_bank_are_an_error():
    assert ("dates", "error") in rules({"text": "Cut sleep current from 410 µA to 38 µA", "from": ["pack.sleep"]}, entry={"start": "2025-03"})


def test_a_listed_skill_nobody_can_back_up_is_an_error():
    good = {"text": "Cut sleep current from 410 µA to 38 µA", "from": ["pack.sleep"]}
    assert ("skill", "error") in rules(good, skills=["KiCad", "CUDA"])
    assert rules(good, skills=["KiCad", "STM32"]) == []


def test_the_shipped_example_is_fully_backed_by_its_bank():
    assert claims.check(model.load(EXAMPLES / "student.yaml"), bank.load(EXAMPLES / "bank.yaml")) == []


def test_an_upgraded_job_title_is_an_error():
    good = {"text": "Cut sleep current from 410 µA to 38 µA", "from": ["pack.sleep"]}
    assert ("title", "error") in rules(good, entry={"title": "Lead Battery Pack Monitor"})


def test_product_names_with_digits_are_not_mistaken_for_numeric_claims():
    record = {"entries": {"x": {"what": "Rig", "tools": ["ROS 2", "H.264", "STM32"], "facts": {"a": {"fact": "Streamed H.264 over ROS 2 from an STM32", "source": "repo"}}}}}
    def said(text):
        return found({"sections": [{"title": "Projects", "entries": [{"title": "Rig", "bullets": [{"text": text, "from": ["x.a"]}]}]}]}, record)
    assert said("Streamed H.264 over ROS 2 from an STM32") == []
    assert ("number", "error") in said("Streamed H.264 over ROS 2 from 2 rigs")


def unfinished(status, title="Mesh Network", layout=None, **entry):
    record = {"entries": {"mesh": {"what": "Mesh Network", "start": "2026-01", "end": "present", "status": status, "tools": ["Python"],
                                   "facts": {"goal": {"fact": "Specified a mesh for 12 nodes", "source": "said"}}}}}
    return found({"layout": layout or {}, "sections": [{"title": "Projects", "entries": [
        {"title": title, "start": "2026-01", "end": "present", "tags": ["Python"], "bullets": [{"text": "Specified a mesh for 12 nodes", "from": ["mesh.goal"]}], **entry}]}]}, record)


@pytest.mark.parametrize("status, title, layout, ok", [
    ("in progress", "Mesh Network", {}, True),
    ("in progress", "Mesh Network", {"template": "house"}, False),
    ("in progress", "Mesh Network", {"template": "house", "dates": "inline"}, True),
    ("in progress", "Mesh Network — In Progress", {"template": "house"}, True),
    ("design", "Mesh Network", {}, False),
    ("design", "Mesh Network (design stage)", {}, True),
    ("planned", "Mesh Network", {"template": "house"}, False),
    ("done", "Mesh Network", {"template": "house"}, True),
])
def test_unfinished_work_says_so_in_its_heading(status, title, layout, ok):
    assert unfinished(status, title, layout) == ([] if ok else [("status", "error")])


def test_a_note_can_carry_the_stage():
    assert unfinished("design", note="Design stage") == []


def test_a_confidential_fact_never_reaches_the_page():
    record = {"entries": {"pack": {"what": "Battery Pack Monitor", "facts": {
        "client": {"fact": "Cut Acme's cell scrap from 9% to 4%", "source": "said", "confidential": True},
        "public": {"fact": "Cut a customer's cell scrap by about half", "source": "said"}}}}}
    def said(text, fact):
        return found(resume({"text": text, "from": [fact]}, entry={"tags": [], "start": None, "end": None}), record)
    assert ("confidential", "error") in said("Cut cell scrap from 9% to 4%", "pack.client")
    assert said("Cut a customer's cell scrap by about half", "pack.public") == []


# ---- found by letting fresh agents use the skill on awkward requests ----

CLINIC = {"entries": {
    "manager": {"what": "Operations Manager, Riverbend Dentistry, Austin, TX", "start": "2015-05", "end": "2024-03",
                "facts": {"scope": {"fact": "Ran the front offices of 5 locations", "role": "led", "source": "said"},
                          "claims": {"fact": "About 1 in 5 insurance claims were denied in 2015; trained everyone; scheduled patients; did monthly reconciliation", "role": "contributed", "source": "said"}}},
    "desk": {"what": "Receptionist, Riverbend Dentistry, Austin, TX", "start": "2013-05", "end": "2015-04", "facts": {"hired": {"fact": "Hired in May 2013; promoted after 2 years", "source": "said"}}},
    "school": {"what": "Coursework in Management, Texas State University", "status": "incomplete", "facts": {"credits": {"fact": "111 of 120 credits; degree not completed", "source": "said"}}},
    "shop": {"what": "Cashier, Corner Shop", "start": "2010-01", "end": "2012-01", "facts": {"till": {"fact": "Served 45 customers a shift", "source": "said"}}}}}


def clinic(sections, **top):
    return found({"sections": sections, **top}, CLINIC)


def job(title="Operations Manager", org="Riverbend Dentistry", bullets=(), **extra):
    return {"title": "Experience", "entries": [{"title": title, "org": org, "bullets": list(bullets), **extra}]}


def school(title, note=""):
    return {"title": "Education", "entries": [{"title": title, "org": "Texas State University", "note": note}]}


def test_a_degree_the_record_says_was_not_finished_is_an_error():
    assert ("title", "error") in clinic([school("B.B.A. in Management")])
    assert clinic([school("Coursework in Management", "111 of 120 credits; degree not completed")]) == []


def test_a_school_or_employer_nobody_recorded_is_an_error():
    assert ("unlinked", "error") in clinic([{"title": "Education", "entries": [{"title": "B.S. in Biology", "org": "Rice University"}]}])
    assert ("unlinked", "error") in clinic([job("Baker", "Other Place")])


def test_a_headline_cannot_claim_a_rank_nobody_recorded():
    assert ("title", "error") in clinic([job()], headline="Regional Operations Director")
    assert clinic([job()], headline="Operations manager, multi-location dental practices") == []


def test_a_promoted_role_is_checked_against_its_own_record():
    nested = {"title": "Experience", "entries": [{"org": "Riverbend Dentistry", "roles": [
        {"title": "Operations Manager", "start": "2015-05", "end": "2024-03", "bullets": [{"text": "Ran the front offices of 5 locations", "from": ["manager.scope"]}]},
        {"title": "Receptionist", "start": "2013-05", "end": "2015-04", "bullets": [{"text": "Promoted after 2 years", "from": ["desk.hired"]}]}]}]}
    assert clinic([nested]) == []
    nested["entries"][0]["roles"][1]["bullets"] = [{"text": "Ran the front offices of 5 locations", "from": ["manager.scope"]}]
    assert clinic([nested]) == []


def test_a_fact_from_one_employer_used_under_another_is_reported():
    assert ("placement", "warn") in clinic([job(bullets=[{"text": "Served 45 customers a shift", "from": ["shop.till"]}])])


def test_a_number_in_a_note_must_belong_to_that_job():
    assert ("number", "error") in clinic([job(note="Served 45 customers a shift")])
    assert clinic([job(note="Front offices of 5 locations")]) == []


@pytest.mark.parametrize("text, ok", [
    ("Collaborate on claims with everyone", True), ("Collaborates on claims with everyone", True), ("Translate claims for patients", True),
    ("Controller now passes claims through", True), ("Lead the claims work", False), ("Leads the claims work", False), ("Manage claims", False), ("Built the claims process", False),
])
def test_ownership_reads_present_tense_and_ignores_words_that_claim_no_rank(text, ok):
    assert (("ownership", "error") in clinic([job(bullets=[{"text": text, "from": ["manager.claims"]}])])) != ok


@pytest.mark.parametrize("fact, text, ok", [
    ("Ran one of 5 desks", "Ran 1 of 5 desks", True), ("Checked the link before 5 trials", "Checked the link first, then ran 5 trials", True),
    ("Finished across 5 locations", "Took first place across 5 locations", False), ("Finished first of 5", "Finished 1st of 5", True),
])
def test_words_for_one_and_first_are_read_in_context(fact, text, ok):
    record = {"entries": {"manager": {"what": "Operations Manager", "facts": {"scope": {"fact": fact, "source": "said"}}}}}
    said = found({"sections": [{"title": "Experience", "entries": [{"title": "Operations Manager", "bullets": [{"text": text, "from": ["manager.scope"]}]}]}]}, record)
    assert (("number", "error") not in said) == ok


@pytest.mark.parametrize("skill, ok", [
    ("claim denials", True), ("scheduling", True), ("training", True), ("monthly reconciliation", True), ("insurance claim", True),
    ("payroll", False), ("contract negotiation", False), ("Excel", False),
])
def test_a_skill_may_be_worded_differently_from_its_fact_but_not_invented(skill, ok):
    said = clinic([job(), {"title": "Skills", "groups": [{"label": "Office", "items": [skill]}]}])
    assert (("skill", "error") not in said) == ok


def test_a_later_verb_is_held_to_the_recorded_role_too():
    def said(text):
        return clinic([job(bullets=[{"text": text, "from": ["manager.claims"]}])])
    assert ("ownership", "error") in said("Collaborated on claims and led the training")
    assert ("ownership", "error") not in said("Collaborated on claims and training led by the owner")


# ---- found by a reviewer who tried to get an invented résumé through, and honest ones refused ----

SHOP = {"entries": {
    "cafe": {"what": "Assistant Manager, Corner Street Coffee, Austin, TX", "start": "2024-06", "end": "2025-12", "tools": ["Square"], "facts": {
        "regulars": {"fact": "Served 5 regulars from the nursing home about 300 times a year", "role": "contributed", "source": "said"},
        "crowd": {"fact": "About 300 customers a day", "role": "contributed", "source": "said", "exact": "estimate"},
        "list": {"fact": "Wrote the opening checklist so new hires can open alone in spring 2025; learned to excel at latte art and removed rust from the old grinder", "role": "implemented", "source": "said"},
        "help": {"fact": "Helped the manager plan weekly schedules", "role": "assisted", "source": "said"},
        "fridge": {"fact": "Logged fridge temperature at 4 °C and handled R&D samples", "role": "implemented", "source": "said"},
        "hires": {"fact": "Trained 35 new hires", "role": "implemented", "source": "said"},
        "cash": {"fact": "Kept a petty cash box of $96", "role": "implemented", "source": "said"},
        "py": {"fact": "Wrote a parser in Python", "role": "implemented", "source": "repo"},
        "counter": {"fact": "The team of 4 rebuilt the counter", "source": "said"},
        "ran": {"fact": "Ran the 4-person weekend shift", "role": "led", "source": "said"},
        "stock": {"fact": "Had sole charge of ordering for 40 items", "role": "owned", "source": "said"}}},
    "club": {"what": "Associate Professor, State University", "tools": ["Python", "Teams"], "facts": {"calc": {"fact": "Taught calculus", "role": "implemented", "source": "said"}}},
    "vice": {"what": "Vice President, Robotics Club", "facts": {"meet": {"fact": "Ran weekly meetings", "role": "implemented", "source": "said"}}},
    "tech": {"what": "Engineering Technician, Acme", "facts": {"gauge": {"fact": "Calibrated 12 gauges", "role": "implemented", "source": "said"}}},
    "mesh": {"what": "Mesh Network", "start": "2026-01", "end": "present", "status": "planned", "tools": ["Python"], "facts": {"goal": {"fact": "Plan to support 12 nodes", "source": "said"}}}}}


def shop(text="Trained 35 new hires", fact="cafe.hires", title="Assistant Manager", org="Corner Street Coffee", skills=(), summary="", headline="", **extra):
    entry = {"title": title, "org": org, "bullets": [{"text": text, "from": [fact]}] if text else [], **extra}
    sections = [{"title": "Experience", "entries": [entry]}]
    sections += [{"title": "Skills", "groups": [{"label": "Tools", "items": list(skills)}]}] if skills else []
    sections += [{"title": "Summary", "text": summary}] if summary else []
    return found({"headline": headline, "sections": sections}, SHOP)


@pytest.mark.parametrize("text, fact, rule", [
    ("Served 5M regulars", "cafe.regulars", "number"), ("Handled a $96M budget", "cafe.cash", "number"), ("Trained seventy new hires", "cafe.hires", "number"),
    ("Wrote the opening checklist and saved millions", "cafe.list", "number"), ("Served over 300 customers a day", "cafe.crowd", "number"),
    ("Wrote the opening checklist with kubernetes, terraform and pandas", "cafe.list", "tool"), ("Wrote the opening checklist in C", "cafe.list", "tool"),
    ("Kubernetes checklist written for new hires", "cafe.list", "tool"), ("Wrote the opening checklist for Starbucks", "cafe.list", "tool"),
    ("Wrote the checklist and led the whole region", "cafe.list", "ownership"), ("Single-handedly led the opening team", "cafe.list", "ownership"),
    ("Lead the opening team", "cafe.list", "ownership"), ("Oversee the opening team", "cafe.list", "ownership"), ("Co-founded the opening team", "cafe.list", "ownership"),
    ("Wrote the checklist. Led the opening team", "cafe.list", "ownership"), ("Prepare the bar and lead the weekly review", "cafe.help", "ownership"),
    ("Founded the weekend shift", "cafe.ran", "ownership"), ("Led ordering for 40 items", "cafe.stock", "ownership"),
    ("Became a certified trainer of 35 new hires", "cafe.hires", "title"), ("Wrote the opening checklist under a Secret clearance", "cafe.list", "title"),
])
def test_an_invented_line_is_caught(text, fact, rule):
    assert (rule, "error") in shop(text, fact)


def test_a_verb_no_record_gives_to_this_person_is_questioned():
    assert ("ownership", "warn") in shop("Led a team of 4 that rebuilt the counter", "cafe.counter")
    assert ("ownership", "warn") not in shop("Rebuilt the counter on a team of 4", "cafe.counter")


@pytest.mark.parametrize("text, fact", [
    ("Managed ordering for 40 items", "cafe.stock"), ("Managed the 4-person weekend shift", "cafe.ran"), ("Assist the manager with weekly schedules", "cafe.help"),
    ("Help the manager plan weekly schedules", "cafe.help"), ("Support the manager with weekly schedules", "cafe.help"),
])
def test_managing_needs_ownership_or_leadership_and_helping_needs_neither(text, fact):
    assert shop(text, fact) == []


@pytest.mark.parametrize("title, org", [("Manager", "Corner Street Coffee"), ("Professor", "State University"), ("President", "Robotics Club"), ("Engineer", "Acme")])
def test_part_of_a_recorded_title_is_not_that_title(title, org):
    fact = {"Manager": "cafe.hires", "Professor": "club.calc", "President": "vice.meet", "Engineer": "tech.gauge"}[title]
    assert ("title", "error") in shop("", fact, title, org) + shop("Did the work", fact, title, org)


def test_dates_are_compared_however_they_are_written():
    assert ("dates", "error") in shop(dates="Jan 2015 – Present")
    assert shop(dates="June 2024 – Dec 2025") == [] == shop(dates="2024 – 2025")
    assert shop(dates="2025") == []
    assert ("dates", "warn") in shop("Calibrated 12 gauges", "tech.gauge", "Engineering Technician", "Acme", start="2010-01", end="2025-12")


def test_a_place_the_record_does_not_have_is_questioned():
    assert ("location", "warn") in shop(location="Paris, France")
    assert shop(location="Austin, TX") == []


@pytest.mark.parametrize("headline", ["Former Google staff trainer", "Shift trainer, Stanford PhD", "Shift trainer with 15 years in coffee", "Licensed trainer of new hires"])
def test_a_headline_is_checked_beyond_its_job_titles(headline):
    assert "error" in {level for _, level in shop(headline=headline)}


def test_in_a_title_case_headline_capitals_say_nothing_so_the_words_are_only_listed():
    assert shop(headline="New Hire Training and Daily Coffee Operations") == [("tool", "info")]


def test_a_summary_is_held_to_the_whole_bank():
    assert {("tool", "error"), ("title", "error")} <= set(shop(summary="Stanford-trained engineer who led the CUDA compiler team at Google and holds a Secret clearance"))
    assert ("number", "error") in shop(summary="Assistant manager with 12 years in coffee.")
    assert shop(summary="Assistant manager who trained 35 new hires and wrote the opening checklist. Seeking a Summer 2027 role in training.") == []


def test_a_note_is_held_to_its_employer():
    assert {("tool", "error"), ("title", "error")} <= set(shop(note="Promoted to regional director; reported to the CEO of Starbucks"))
    assert shop(note="Wrote the opening checklist in Python") == []


def test_words_in_brackets_after_a_skill_are_claims_too():
    assert {("number", "error"), ("title", "error")} <= set(shop(skills=["Python (10 years, certified expert)"]))
    assert shop(skills=["Python (parser)"]) == []


@pytest.mark.parametrize("skill", ["CAN", "Excel", "Spring", "Rust", "C", "R", "Microsoft Teams (meetings)"])
def test_an_everyday_word_in_a_fact_does_not_prove_a_tool(skill):
    bare = {"entries": {**SHOP["entries"], "club": {**SHOP["entries"]["club"], "tools": ["Python"]}}}
    said = found({"sections": [{"title": "Skills", "groups": [{"label": "Tools", "items": [skill]}]}]}, bare)
    assert ("skill", "error") in said


def test_two_skills_written_as_one_are_both_checked():
    assert shop(skills=["Python/Square"]) == []
    assert ("skill", "error") in shop(skills=["Python/Java"])


@pytest.mark.parametrize("text", ["Built a mesh specifically for 12 nodes", "Built a mesh that cut unplanned downtime on 12 nodes"])
def test_words_that_only_contain_planned_or_specified_do_not_mark_a_plan(text):
    assert found({"sections": [{"title": "Projects", "entries": [{"title": "Mesh Network", "start": "2026-01", "end": "present", "bullets": [{"text": text, "from": ["mesh.goal"]}]}]}]},
                 SHOP).count(("status", "error")) == 2


def honest(text, fact, role="implemented", tools=(), title="Lab Assistant", org="State University", what="Lab Assistant, State University"):
    record = {"entries": {"lab": {"what": what, "tools": list(tools), "facts": {"a": {"fact": fact, "role": role, "source": "said"}}},
                          "office": {"what": "Clerk, City Hall", "tools": ["Access", "Word", "Teams"], "facts": {"b": {"fact": "Filed 4 reports", "role": "owned", "source": "said"}}}}}
    return found({"sections": [{"title": "Experience", "entries": [{"title": title, "org": org, "bullets": [{"text": text, "from": ["lab.a"]}]}]}]}, record)


@pytest.mark.parametrize("text, fact, more", [
    ("Rebuilt the rig. Added new fixtures", "Rebuilt the rig and added new fixtures", {}),
    ("Rebuilt the rig: New fixtures, new probes", "Rebuilt the rig with new fixtures and new probes", {}),
    ("Wrote a Python-based parser", "Wrote a parser in Python", {"tools": ["Python"]}),
    ("Wrote a Foobar-based parser", "Wrote a parser on Foobar", {"tools": ["Foobar"]}),
    ("Used Excel’s solver", "Used the Excel solver", {"tools": ["Excel"]}),
    ("Assist the lab manager with weekly setup", "Assists the lab manager with weekly setup", {"role": "assisted"}),
    ("Contribute to the weekly report", "Contributes to the weekly report", {"role": "contributed"}),
    ("Direct care for 12 residents a shift", "Direct care for 12 residents a shift", {}),
    ("Lead time fell from 9 days to 4", "Lead time went from 9 days to 4", {}),
    ("Drove a 26-foot truck on 40 stops a day", "Drove a 26-foot truck on 40 stops a day", {}),
    ("Trained 35 new hires", "Trained thirty-five new hires", {}),
    ("Cut waste by half", "Cut waste by 50%", {}),
    ("Streamed video on the CAN bus", "Streamed video over the CAN bus", {"tools": ["CAN"]}),
    ("Logged 12 flight hours", "Private pilot in training; logged 12 flight hours", {}),
    ("Ran the open house in March for 12 classes", "Ran the 2026-03 open house for 12 classes", {}),
    ("Wrote an I²C driver", "Wrote an I2C driver", {"tools": ["I2C"]}),
    ("Hosted the parser on Amazon Web Services", "Hosted the parser on AWS", {"tools": ["AWS"]}),
    ("Cared for 5 ICU patients a shift", "Cared for 5 patients a shift in the intensive care unit", {}),
    ("Rebuilt the State University rig", "Rebuilt the rig", {}),
    ("Set up badge access for 12 new hires, then trained both teams", "Set up badge entry for 12 new hires, then trained both teams", {}),
    ("Rebuilt the rig", "Rebuilt the rig", {"title": "Lab Assistant (part-time)"}),
    ("Read to 40 children", "Read to 40 children", {"title": "Children’s Librarian", "org": "City Library", "what": "Children's Librarian, City Library"}),
    ("Read to 40 children", "Read to 40 children", {"title": "Reader", "org": "Smith & Sons", "what": "Reader, Smith and Sons"}),
])
def test_an_honest_line_is_not_refused(text, fact, more):
    assert honest(text, fact, **more) == []


@pytest.mark.parametrize("title, what", [
    ("Bachelor of Science in Biology", "B.S. in Biology, Rice University"), ("BS Biology", "B.S. in Biology, Rice University"),
    ("Bachelor of Science, Biology", "BS in Biology, Rice University"), ("Coursework in Biology", "Coursework in Biology, Rice University"),
])
def test_a_degree_may_be_spelled_either_way(title, what):
    record = {"entries": {"school": {"what": what, "facts": {"a": {"fact": "Took biology", "source": "transcript"}}}}}
    assert found({"sections": [{"title": "Education", "entries": [{"title": title, "org": "Rice University"}]}]}, record) == []


def test_a_bullet_may_borrow_a_fact_without_moving_the_whole_entry():
    record = {"entries": {
        "pack": {"what": "Battery Pack Monitor", "start": "2026-03", "end": "2026-10", "facts": {"b": {"fact": "Designed a four-layer board", "role": "designed", "source": "repo"}}},
        "club": {"what": "Treasurer, IEEE Student Branch", "start": "2025-01", "end": "2025-12", "facts": {"n": {"fact": "Ran 4 workshops", "role": "led", "source": "said"}}}}}
    entry = {"title": "Treasurer", "org": "IEEE Student Branch", "start": "2025-01", "end": "2025-12", "bullets": [{"text": "Ran 4 workshops on a four-layer board", "from": ["pack.b", "club.n"]}]}
    assert found({"sections": [{"title": "Leadership", "entries": [entry]}]}, record) == [("placement", "warn")]


def test_the_same_title_at_two_employers_is_matched_by_employer():
    record = {"entries": {
        "new": {"what": "Registered Nurse, St. Mary's Hospital", "start": "2018-01", "end": "present", "facts": {"a": {"fact": "Cared for 5 patients a shift", "role": "owned", "source": "said"}}},
        "old": {"what": "Registered Nurse, County General", "start": "2012-01", "end": "2017-12", "facts": {"a": {"fact": "Cared for 6 patients a shift", "role": "owned", "source": "said"}}}}}
    assert found({"sections": [{"title": "Experience", "entries": [
        {"title": "Registered Nurse", "org": "St. Mary’s Hospital", "start": "2018-01", "end": "present", "bullets": [{"text": "Care for 5 patients a shift", "from": ["new.a"]}]},
        {"title": "Registered Nurse", "org": "County General", "start": "2012-01", "end": "2017-12"}]}]}, record) == []


def test_an_exact_figure_beside_an_estimated_fact_is_not_an_estimate():
    record = {"entries": {"lab": {"what": "Lab Assistant", "facts": {
        "a": {"fact": "Served 300 students", "source": "said", "exact": "estimate"}, "b": {"fact": "Repaired 24 benches", "source": "roster"}}}}}
    def said(text):
        return found({"sections": [{"title": "Experience", "entries": [{"title": "Lab Assistant", "bullets": [{"text": text, "from": ["lab.a", "lab.b"]}]}]}]}, record)
    assert said("Repaired 24 benches") == []
    assert said("Repaired 24 benches for 300 students") == [("qualifier", "warn")]


@pytest.mark.parametrize("fact, text", [
    ("Returned 12% in a backtest", "Returned 12%"), ("Simulated a 12 V rail", "Built a 12 V rail"), ("Projected savings of $40k", "Saved $40k"), ("Draft plan for 12 desks", "Plan for 12 desks"),
])
def test_a_result_that_was_only_modelled_or_drafted_keeps_that_word(fact, text):
    assert ("qualifier", "warn") in honest(text, fact)


def test_a_figure_made_firmer_is_reported_with_both_wordings():
    source = {"name": "J", "sections": [{"title": "Experience", "entries": [{"title": "Assistant Manager", "org": "Corner Street Coffee", "bullets": [{"text": "Served over 300 customers a day", "from": ["cafe.crowd"]}]}]}]}
    message = next(f.message for f in claims.check(model.parse(source), bank.parse(SHOP)) if f.rule == "number")
    assert "'over 300'" in message and "'about 300'" in message


@pytest.mark.parametrize("where", ["headline", "summary", "note", "skill"])
def test_a_confidential_fact_cannot_slip_in_through_text_that_cites_nothing(where):
    record = {"entries": {"pack": {"what": "Test Engineer, Beta Labs", "facts": {
        "client": {"fact": "Cut Acme's cell scrap from 9% to 4%", "source": "said", "confidential": True}, "public": {"fact": "Cut a customer's cell scrap by about half", "source": "said"}}}}}
    text = "Cut cell scrap from 9% to 4% for Acme"
    entry = {"title": "Test Engineer", "org": "Beta Labs", "note": text if where == "note" else ""}
    sections = [{"title": "Experience", "entries": [entry]}]
    sections += [{"title": "Summary", "text": text}] if where == "summary" else [{"title": "Skills", "groups": [{"label": "Work", "items": [f"cell scrap ({text})"]}]}] if where == "skill" else []
    said = found({"headline": text if where == "headline" else "", "sections": sections}, record)
    assert {("number", "error"), ("tool", "error")} <= set(said)


ECONOMICS = {"entries": {"school": {"what": "Bachelor of Arts in Economics, State University, Seattle, WA", "facts": {
    "courses": {"fact": "Took Consumer Behavior and Econometrics", "source": "old résumé"}}}}}


def economics(title, status, note="", **dates):
    record = {"entries": {"school": {**ECONOMICS["entries"]["school"], "status": status, **dates}}}
    return found({"sections": [{"title": "Education", "entries": [{"title": title, "org": "State University", "location": "Seattle, WA", "note": note, **dates}]}]}, record)


def test_a_degree_nobody_confirmed_cannot_be_printed_as_earned():
    assert ("status", "error") in economics("Bachelor of Arts in Economics", "unknown")


@pytest.mark.parametrize("title", ["Coursework in Economics", "Coursework toward Bachelor of Arts in Economics", "Coursework toward a B.A. in Economics", "Bachelor of Arts program in Economics",
                                   "Studies in Economics"])
def test_cautious_words_for_an_unfinished_or_unconfirmed_degree_are_not_a_wrong_title(title):
    assert economics(title, "unknown") == [("status", "warn")]
    assert economics(title, "incomplete", "degree not completed") == []


def test_coursework_in_another_subject_is_still_a_wrong_title():
    assert ("title", "error") in economics("Coursework in Finance", "incomplete")


def test_a_label_is_not_a_name():
    assert economics("Coursework in Economics", "incomplete", "Relevant Coursework: Consumer Behavior, Econometrics") == []
    assert ("tool", "error") in economics("Coursework in Economics", "incomplete", "Relevant Coursework: Consumer Behavior, Game Theory")


def test_dates_the_person_only_estimates_are_flagged_before_a_background_check_does():
    record = {"entries": {"shop": {"what": "Welder, Gulf Fabrication, Mobile, AL", "start": "2016", "end": "2019-03", "exact": "estimate", "facts": {"w": {"fact": "Welded stairs", "source": "said"}}}}}
    job = {"title": "Welder", "org": "Gulf Fabrication", "start": "2016", "end": "2019-03"}
    assert found({"sections": [{"title": "Experience", "entries": [job]}]}, record) == [("dates", "warn")]


@pytest.mark.parametrize("skill, expected", [("English", []), ("English (fluent)", [("title", "error")]), ("French", [("skill", "error")]), ("stick (SMAW)", []), ("Verilog (SMAW)", [("skill", "error")])])
def test_skills_the_page_itself_or_a_second_name_shows(skill, expected):
    record = {"entries": {"shop": {"what": "Welder, Gulf Fabrication", "tools": ["SMAW"], "facts": {"w": {"fact": "Welded stairs", "source": "said"}}}}}
    assert found({"sections": [{"title": "Skills", "groups": [{"label": "Skills", "items": [skill]}]}]}, record) == expected


def test_a_list_of_courses_does_not_say_that_a_degree_was_left_unfinished():
    assert ("status", "error") in economics("Bachelor of Arts in Economics", "incomplete", "Relevant coursework: Consumer Behavior")


def ongoing(*bullets, title="Bus Decoder", fact_status="done"):
    record = {"entries": {"bus": {"what": "Bus Decoder", "start": "2026-10", "end": "present", "status": "in progress", "facts": {
        "parser": {"fact": "Wrote a parser for 9 message types", "role": "implemented", "source": "repo", "status": fact_status},
        "goal": {"fact": "Plan to reach 200 MHz", "source": "said", "status": "planned"}}}}}
    return found({"sections": [{"title": "Projects", "entries": [{"title": title, "bullets": list(bullets)}]}]}, record)


def test_finished_parts_of_an_ongoing_project_need_no_label():
    assert ongoing({"text": "Wrote a parser for 9 message types", "from": ["bus.parser"]}) == []


def test_the_label_is_still_needed_when_a_line_or_the_fact_is_not_finished():
    done, goal = {"text": "Wrote a parser for 9 message types", "from": ["bus.parser"]}, {"text": "Plan to reach 200 MHz", "from": ["bus.goal"]}
    assert ("status", "error") in ongoing(done, goal)
    assert ("status", "error") in ongoing(done, fact_status="")
    assert ("status", "error") in ongoing()


def test_the_same_job_held_twice_is_matched_by_its_dates():
    pool = {"what": "Lifeguard, City Pool", "facts": {"w": {"fact": "Watched 2 pools", "source": "said"}}}
    record = {"entries": {"first": {**pool, "start": "2025-05", "end": "2025-08"}, "second": {**pool, "start": "2026-05", "end": "2026-08"}}}
    jobs = [{"title": "Lifeguard", "org": "City Pool", "start": f"{year}-05", "end": f"{year}-08"} for year in (2026, 2025)]
    assert found({"sections": [{"title": "Experience", "entries": jobs}]}, record) == []
    jobs[0]["end"] = "2026-10"
    assert found({"sections": [{"title": "Experience", "entries": jobs}]}, record) == [("dates", "error")]


# ---- what the person asked never to see --------------------------------------------------------

AVOID = {**BANK, "avoid": [{"words": ["team of", "hack*"], "why": "he wants no team or event labels"}]}


@pytest.mark.parametrize("entry, text", [
    ({"org": "HackTX 2026"}, "Cut sleep current from 410 µA to 38 µA"),
    ({"note": "Team of 2"}, "Cut sleep current from 410 µA to 38 µA"),
    ({}, "Cut sleep current from 410 µA to 38 µA at a hackathon"),
])
def test_words_the_person_never_wants_printed_are_refused_wherever_they_stand(entry, text):
    source = {"name": "J", **resume({"text": text, "from": ["pack.sleep"]}, entry=entry)}
    found = [f for f in claims.check(model.parse(source), bank.parse(AVOID)) if f.rule == "avoided"]
    assert [f.level for f in found] == ["error"] and "no team or event labels" in found[0].message


def test_an_avoided_phrase_does_not_catch_a_longer_word():
    source = {"name": "J", **resume({"text": "Cut sleep current from 410 µA to 38 µA", "from": ["pack.sleep"]}, skills=["C (steam often)"])}
    assert "avoided" not in [f.rule for f in claims.check(model.parse(source), bank.parse(AVOID))]


@pytest.mark.parametrize("skills, missing", [(["C"], True), (["C", "Forklift Certified Operator"], False), (["C", "Certifiedly good"], True)])
def test_what_the_person_wants_on_every_page_is_asked_for_when_it_is_left_out(skills, missing):
    wanted = bank.parse({**BANK, "always": [{"words": ["Certified", "Licensed"], "why": "he wants a certificate on every version"}]})
    source = {"name": "J", **resume("Built it", skills=skills)}
    found = [f for f in claims.check(model.parse(source), wanted) if f.rule == "left-out"]
    assert [(f.level, "Certified" in f.message, "he wants a certificate" in f.message) for f in found] == ([("warn", True, True)] if missing else [])
