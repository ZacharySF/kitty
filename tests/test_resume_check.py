from dataclasses import replace
from datetime import date

import pymupdf
import pytest

from kitty.core.resume import build, check, extract, model
from kitty.core.resume.extract import Extracted, TextLine
from test_resume_build import EXAMPLES

TODAY = date(2026, 12, 22)
GOOD = """Jordan Lee
Austin, TX | (512) 555-0142 | jordan@example.com | linkedin.com/in/jordan
Education
B.S. in Electrical Engineering, Example State University
Expected May 2029
Experience
Lab Assistant, Example State University
Jan 2026 – Present
• Repaired 24 benches before weekly labs
Barista, Corner Coffee
Jun 2024 – Dec 2025
• Trained seven new hires
Skills
Languages: C, Python"""


def doc(text=GOOD, **extra):
    lines = [TextLine(line, bold=line in ("Education", "Experience", "Projects", "Skills", "My Journey", "References")) for line in text.splitlines()]
    return Extracted("pdf", lines, language="en", links=["https://linkedin.com/in/jordan"], **extra)


def rules(extracted):
    return {(f.rule, f.level) for f in check.findings(extracted, TODAY)}


def test_a_clean_resume_has_no_findings():
    assert check.findings(doc(), TODAY) == []


@pytest.mark.parametrize("change, expected", [
    (("jordan@example.com | ", ""), ("email-missing", "error")),
    (("(512) 555-0142 | ", ""), ("phone-missing", "warn")),
    (("Jordan Lee\n", ""), ("name-first", "error")),
    (("Experience", "My Journey"), ("section-missing", "error")),
    (("Experience", "My Journey"), ("heading-unknown", "warn")),
    (("Skills\nLanguages: C, Python", "Skills"), ("section-empty", "error")),
    (("Jan 2026 – Present\n", ""), ("job-undated", "error")),
    (("Jan 2026 – Present", "January 2026 – Present"), ("date-style", "warn")),
    (("Jan 2026 – Present", "Jan 2026\n– Present"), ("date-stacked", "error")),
    (("Jun 2024 – Dec 2025", "2024 – 2025"), ("date-year-only", "warn")),
    (("Expected May 2029", "May 2029"), ("date-future", "error")),
    (("Austin, TX", "12 Oak Street, Austin, TX"), ("street-address", "warn")),
    (("Languages: C, Python", "Languages: C, Python\nReferences\nAvailable on request"), ("references", "warn")),
    (("Skills", "Marital status: single\nSkills"), ("personal-data", "error")),
    (("jordan@example.com", "jordan@example.com, j@other.com"), ("email-several", "warn")),
])
def test_each_documented_parser_problem_is_named(change, expected):
    assert expected in rules(doc(GOOD.replace(*change, 1)))


def test_june_and_july_fit_an_abbreviated_style():
    assert ("date-style", "warn") not in rules(doc(GOOD.replace("Jun 2024", "June 2024")))


def test_months_inside_citations_and_licences_are_not_part_of_the_date_style():
    extra = GOOD + "\nPublications\nLee, J. (2026). A rig. Submitted to Test Letters, October 2026."
    assert ("date-style", "warn") not in rules(doc(extra))


def test_jobs_out_of_order_are_reported():
    swapped = GOOD.replace("Jan 2026 – Present", "X").replace("Jun 2024 – Dec 2025", "Jan 2026 – Present").replace("X", "Jun 2024 – Dec 2025")
    assert ("date-order", "warn") in rules(doc(swapped))


def test_a_link_whose_address_is_only_in_the_annotation_is_reported():
    hidden = replace(doc(GOOD.replace("linkedin.com/in/jordan", "LinkedIn")), links=["https://www.linkedin.com/in/jordan/"])
    assert ("link-hidden", "warn") in rules(hidden)
    assert ("link-hidden", "warn") not in rules(doc())


@pytest.mark.parametrize("template", model.TEMPLATES)
def test_every_look_reads_as_it_should(template):
    found = [f for f in check.findings(extract.read_pdf(build.pdf(model.load(EXAMPLES / "student.yaml"), template=template).data), TODAY) if f.level != "info"]
    assert found == []


def test_the_parser_view_files_content_under_the_right_heading():
    view = check.view(doc())
    assert view.name == "Jordan Lee" and view.email == "jordan@example.com" and view.phone == "(512) 555-0142"
    assert [(s.kind, s.title) for s in view.sections] == [("education", "Education"), ("experience", "Experience"), ("skills", "Skills")]
    assert view.sections[1].dates == ["Jan 2026 – Present", "Jun 2024 – Dec 2025"]


def test_wrapped_bullets_are_not_mistaken_for_undated_jobs():
    pdf = pymupdf.open()
    page = pdf.new_page(width=612, height=792)
    y = 60
    for x, size, text in [(72, 20, "Jordan Lee"), (72, 10, "Austin, TX | (512) 555-0142 | jordan@example.com"), (72, 13, "EXPERIENCE"),
                          (72, 10, "Lab Assistant, Example State University, Jan 2026 - Present"), (76, 10, "\u2022 Repaired benches and wrote the checklist"),
                          (85, 10, "used in every section"), (72, 10, "Barista, Corner Coffee"), (76, 10, "\u2022 Trained seven new hires")]:
        page.insert_text((x, y), text, fontsize=size, fontname="helv")
        y += size * 1.3
    undated = [f.where for f in check.findings(extract.read_pdf(pdf.tobytes()), TODAY) if f.rule == "job-undated"]
    assert undated == ["EXPERIENCE \u203a Barista, Corner Coffee"]


def linked(shown, target):
    pdf = pymupdf.open()
    page = pdf.new_page(width=612, height=792)
    page.insert_text((72, 60), "Jordan Lee", fontsize=20)
    page.insert_text((72, 80), shown, fontsize=10)
    page.insert_text((72, 100), "Experience and other words so that the file has enough text to read", fontsize=10)
    page.insert_link({"kind": pymupdf.LINK_URI, "from": pymupdf.Rect(70, 70, 300, 84), "uri": target})
    return rules(extract.read_pdf(pdf.tobytes()))


def test_a_link_that_goes_somewhere_else_than_it_says_is_an_error():
    assert ("link-mismatch", "error") in linked("jordan@example.com", "mailto:x@x.com")
    placeholder = linked("linkedin.com/in/jordan", "https://linkedin.com/in/...")
    assert ("link-mismatch", "error") in placeholder and ("link-hidden", "warn") not in placeholder
    assert ("link-mismatch", "error") not in linked("jordan@example.com", "mailto:jordan@example.com")
    assert ("link-mismatch", "error") not in linked("github.com/jordan", "https://www.github.com/jordan/")


@pytest.mark.parametrize("spaced, joined", [
    ("E X P E R I E N C E", "EXPERIENCE"), ("E D U C AT I ON", "EDUCATION"), ("T E C HN IC A L S K I L LS", "TECHNICAL SKILLS"),
    ("S K I L L S & C E R T I F I C A T I O N S", "SKILLS AND CERTIFICATIONS"), ("M Y J O U R N E Y", "MYJOURNEY"),
    ("C, C++, R, Go", "C, C++, R, Go"), ("B.S. in EE at A & M", "B.S. in EE at A & M"), ("U S A", "U S A"), ("I led a team of 4", "I led a team of 4"),
])
def test_spaced_out_headings_are_rejoined_for_the_wording_check(spaced, joined):
    assert check._rejoin(spaced) == joined


@pytest.fixture
def browser_pdf():
    """What résumé websites export: letter-spaced headings and bullets drawn as shapes, not text."""
    with pymupdf.open() as doc:
        page = doc.new_page(width=612, height=792)
        rows = [(72, "Devon Lee", 20), (72, "Chicago, IL | (312) 555-0162 | devon@example.com", 10), (72, "E X P E R I E N C E", 11), (72, "Data Analyst, Lake Co", 10),
                (72, "June 2019 - 12/2021", 10), (84, "Responsible for the weekly reports that the operations team reads on Monday and sends to each", 10),
                (84, "of the managers", 10), (84, "Improved efficiency by 40%", 10), (72, "E D U C A T I O N", 11), (72, "B.A. Sociology, Lake University", 10)]
        for i, (x, text, size) in enumerate(rows):
            page.insert_text((x, 60 + 16 * i), text, fontsize=size, fontname="hebo" if size > 10 else "helv")
        return extract.read_pdf(doc.tobytes())


def test_wording_is_still_checked_when_a_website_broke_the_text_layer(browser_pdf):
    assert not browser_pdf.bullet_lines
    meant = check.readable(browser_pdf)
    assert [section.kind for section in check.view(meant).sections] == ["experience", "education"]
    assert [text for text, _ in meant.bullet_lines] == ["Responsible for the weekly reports that the operations team reads on Monday and sends to each of the managers", "Improved efficiency by 40%"]


def test_a_sound_file_is_left_alone():
    sound = doc(GOOD)
    assert check.readable(sound).lines == sound.lines


def test_mixed_dates_are_quoted_from_the_file():
    found = check.findings(doc(GOOD.replace("Jun 2024 – Dec 2025", "June 2024 – 12/2025")), TODAY)
    message = next(f.message for f in found if f.rule == "date-style")
    assert "'12/2025'" in message and "01/2026" not in message


def test_a_city_without_its_comma_gets_the_comma_not_a_missing_city():
    found = check.findings(doc(GOOD.replace("Austin, TX", "Austin TX")), TODAY)
    assert "'Austin, TX'" in next(f.message for f in found if f.rule == "location-missing")


def test_an_odd_heading_is_still_named_and_its_dates_still_read():
    odd = doc(GOOD.replace("Experience\n", "My Journey\n").replace("Jun 2024 – Dec 2025", "2024 – 2025"))
    found = {(f.rule, f.where) for f in check.findings(odd, TODAY)}
    assert ("heading-unknown", "My Journey") in found and ("date-year-only", "My Journey") in found


# ---- honest content that used to block READY ----

@pytest.mark.parametrize("change, wrong", [
    (("Repaired 24 benches", "Built a 2048 clone that 40 classmates play"), "date-future"),
    (("Repaired 24 benches", "Rotated 40 certificates from RSA 2048 keys, following the net-zero 2050 plan,"), "date-future"),
    (("Education\n", "Objective\nStudent seeking a summer 2027 internship in embedded systems\nEducation\n"), "date-future"),
    (("Repaired 24 benches", "Led the records move from 2019 to 2021"), "date-year-only"),
    (("Repaired 24 benches", "Rewrote the system prompt for a support chatbot"), "injection"),
    (("Repaired 24 benches", "Verified name and date of birth for 90 pickups a day"), "personal-data"),
    (("Repaired 24 benches", "Redacted Social Security numbers and passport numbers"), "personal-data"),
    (("Jan 2026 – Present", "Winter 2025 – Spring 2025"), "date-reversed"),
    (("Jan 2026 – Present", "2024-25"), "job-undated"),
    (("Jan 2026 – Present", "2023–24"), "job-undated"),
    (("Jordan Lee\n", "Jordan Lee (she/her)\n"), "name-first"),
    (("Jordan Lee\n", "Suharto\n"), "name-first"),
    (("Jordan Lee\n", "Maria Clara de Oliveira Santos da Silva\n"), "name-first"),
    (("(512) 555-0142", "+1 512 555 2019"), "phone-missing"),
    (("Experience\n", "Nursing Experience\n"), "section-missing"),
    (("Experience\n", "Work\n"), "section-missing"),
    (("Skills\n", "Clinical Skills\n"), "heading-unknown"),
])
def test_honest_content_is_not_an_error(change, wrong):
    text = GOOD.replace(*change, 1)
    lines = [TextLine(line, bold=line in ("Education", "Experience", "Skills", "Nursing Experience", "Work", "Clinical Skills")) for line in text.splitlines()]
    assert wrong not in {rule for rule, _ in rules(replace(doc(text), lines=lines))}


@pytest.mark.parametrize("line, wrong", [
    ("Date of birth: 4 May 1990", "personal-data"), ("SSN: 123-45-6789", "personal-data"), ("Passport number: X1234567", "personal-data"), ("Resume\nJordan Lee", "name-first"),
    ("Curriculum Vitae\nJordan Lee", "name-first"),
])
def test_real_personal_data_and_a_title_above_the_name_are_still_caught(line, wrong):
    text = GOOD.replace("Jordan Lee\n", f"{line}\n", 1) if wrong == "name-first" else GOOD.replace("Skills", f"{line}\nSkills", 1)
    assert (wrong, "error") in rules(doc(text))


def test_the_name_the_source_gives_is_never_an_odd_first_line():
    assert ("name-first", "error") not in {(f.rule, f.level) for f in check.findings(doc(GOOD.replace("Jordan Lee", "李小龙")), TODAY, name="李小龙")}


def test_a_postcode_is_not_the_start_of_the_phone_number():
    assert check.view(doc(GOOD.replace("Austin, TX | (512) 555-0142", "Austin, TX 78701\n512-555-0142"))).phone == "512-555-0142"


def test_a_real_heading_counts_in_whatever_style_it_is_set():
    plain = replace(doc(), lines=[replace(line, bold=line.text in ("Education", "Skills")) for line in doc().lines])
    assert [section.kind for section in check.view(plain).sections] == ["education", "experience", "skills"]


def test_job_titles_styled_like_headings_are_a_warning_not_an_error():
    lines = [TextLine(line, bold=line in ("Education", "Experience", "Skills", "Senior Baker", "Barista")) for line in GOOD.replace("Barista, Corner Coffee", "Senior Baker\nBarista\nCorner Coffee").splitlines()]
    found = rules(replace(doc(), lines=lines))
    assert ("section-empty", "warn") in found and ("section-empty", "error") not in found


def test_a_heading_broken_in_two_is_found_and_understood():
    broken = doc(GOOD.replace("Experience\n", "EXPERIE NCE\n"))
    assert "experience" in {section.kind for section in check.view(check.readable(broken)).sections}


def test_headings_in_another_language_are_left_to_the_reader():
    german = replace(doc(GOOD.replace("Experience", "Berufserfahrung").replace("Education", "Ausbildung").replace("Skills", "Kenntnisse")), language="de-DE")
    assert not {rule for rule, _ in rules(german)} & {"section-missing", "heading-unknown"}


def test_bullets_drawn_as_shapes_are_found_under_a_right_aligned_date():
    row = lambda text, x0, x1, y0: TextLine(text, 0, 11, False, x0, y0, x1, y0 + 13)
    lines = [row("Scribe, PhysAssist, Seattle, WA", 36, 185, 224), row("Jul 2024 – Present", 487, 575, 224), row("Collaborate with providers to record patient histories at two", 72, 575, 240),
             row("hospitals", 72, 120, 255), row("Answer patient questions", 72, 300, 270), row("Undergraduate Researcher, UW", 36, 200, 300), row("Apr 2023 – Jul 2024", 468, 576, 300), row("Ran 40 assays", 72, 300, 315)]
    meant = check.readable(Extracted("pdf", lines))
    assert [text for text, _ in meant.bullet_lines] == ["Collaborate with providers to record patient histories at two hospitals", "Answer patient questions", "Ran 40 assays"]


def test_a_heading_followed_by_job_titles_in_the_same_style_is_not_called_empty():
    lines = [TextLine(line, bold=line in ("Education", "Experience", "Skills", "Lab Assistant")) for line in GOOD.replace("Lab Assistant, Example State University", "Lab Assistant\nExample State University").splitlines()]
    assert [(f.level, f.where) for f in check.findings(replace(doc(), lines=lines), TODAY) if f.rule == "section-empty"] == [("warn", "Experience")]


@pytest.mark.parametrize("printed, late", [("Expected May 2026", True), ("Expected June 2024", True), ("Aug 2022 – May 2026 (expected)", True), ("Expected Dec 2026", False), ("Expected 2026", False), ("May 2026", False)])
def test_an_expected_date_that_has_passed_is_the_first_thing_to_fix(printed, late):
    assert (("expected-past", "error") in rules(doc(GOOD.replace("Expected May 2029", printed)))) is late


@pytest.mark.parametrize("printed, broken", [("linkedin.com/in/ jordan", True), ("www.linkedin.com/in/", True), ("linkedin.com", True), ("github.com/", True), ("linkedin.com/in/jordan", False), ("jordan.github.io", False)])
def test_a_profile_address_that_breaks_off_is_an_error(printed, broken):
    assert (("link-broken", "error") in rules(doc(GOOD.replace("linkedin.com/in/jordan", printed)))) is broken


def test_a_school_address_is_questioned_once_school_is_over():
    left = GOOD.replace("jordan@example.com", "jordan@state.edu")
    assert ("email-school", "warn") in rules(doc(left.replace("Expected May 2029", "May 2024")))
    assert ("email-school", "warn") not in rules(doc(left))
    assert ("email-school", "warn") not in rules(doc(GOOD.replace("Expected May 2029", "May 2024")))


def test_a_page_whose_newest_date_is_old_says_so_without_calling_it_a_fault():
    old = GOOD.replace("Expected May 2029", "May 2023").replace("Jan 2026 – Present", "Jan 2023 – Mar 2024").replace("Jun 2024 – Dec 2025", "Jun 2021 – Dec 2022")
    assert ("newest-date", "info") in rules(doc(old))
    assert not {rule for rule, _ in rules(doc(old.replace("Mar 2024", "Present")))} & {"newest-date"}
    assert not {rule for rule, _ in rules(doc(old.replace("Mar 2024", "Mar 2026")))} & {"newest-date"}


@pytest.mark.parametrize("title, kind", [("ADDITIONAL WORK & LEADERSHIP EXPERIENCE", "experience"), ("Other Relevant Professional Experience", "experience"), ("Shop and Field Skills", "skills"), ("LEADERSHIP ACTIVITIES", "leadership"), ("Study Abroad", "education"), ("My Journey", None)])
def test_ordinary_long_headings_are_recognised(title, kind):
    assert check.heading_kind(title) == kind


def test_high_school_is_only_spare_beside_a_degree():
    both = GOOD.replace("Expected May 2029", "Expected May 2029\nDiploma, Bayview High School\nMay 2025")
    assert ("high-school", "info") in rules(doc(both))
    assert ("high-school", "info") not in rules(doc(both.replace("B.S. in Electrical Engineering, Example State University", "Coursework in Welding, Example Community College").replace("Expected May 2029\n", "One semester\n")))


@pytest.mark.parametrize("line, degree", [("High School Moss Point, MS", False), ("Diploma, Boston, MA", False), ("M.S. in Physics, State University", True), ("State University, MS in Physics", True), ("A.A.S. in Welding", True)])
def test_a_state_is_not_a_degree(line, degree):
    assert bool(check._DEGREE.search(line)) is degree


@pytest.mark.parametrize("bullets, change, expected", [
    (8, None, "half of them have 456 to 573"),
    (30, None, None),
    (45, None, None),  # full is what the person may want; crammed is seen by body-size and margins
    (8, ("Expected May 2029", "May 2024"), None),
    (8, ("Projects\n", "Volunteering\n"), None),
])
def test_a_student_page_is_compared_with_the_pages_of_students_who_were_hired(bullets, change, expected):
    lines = "\n".join(f"• Built part {n} of a sensor logger that records temperature, humidity and light every ten seconds" for n in range(bullets))
    text = GOOD.replace("Skills\n", f"Projects\nSensor Logger\n{lines}\nSkills\n", 1)
    found = [f for f in check.findings(doc(text.replace(*change) if change else text), TODAY) if f.rule == "density"]
    assert [f.level for f in found] == (["info"] if expected else [])
    assert not expected or expected in found[0].message
