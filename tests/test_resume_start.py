"""The first résumé in an empty folder: from a file the person has, or from nothing."""
from __future__ import annotations

import pytest

from kitty.core.resume import build, model, start, studio
from test_resume_build import EXAMPLES
from test_resume_extract import word

LETTER = """Devon Lee
Chicago, IL | (312) 555-0162 | devon@example.com | github.com/devonlee

Education
Example State University — B.S. in Computer Science | Expected May 2028

Experience
Lab Assistant, Example State University
Jan 2026 – Present
• Repaired 24 benches before weekly labs
• Trained four new assistants
Corner Coffee
Barista
Chicago, IL
Jun 2024 – Dec 2025
• Opened the shop five days a week

Projects
Tide Gauge | C, STM32
• Built a pressure sensor board that logs every ten minutes

Skills
Languages: C, Python, SQL
Tools: Git, KiCad
Oscilloscope, soldering

Awards
Dean's list, 2025
"""


def opened(folder, version):
    return model.load(folder / version)


def named(resume, title):
    return next(section for section in resume.sections if section.title == title)


def test_a_file_becomes_sections_entries_and_lines(tmp_path):
    version = start.imported(tmp_path, "devon.txt", LETTER.encode(), "Software")
    assert version == "Software.yaml" and sorted(path.name for path in tmp_path.iterdir()) == ["Software.yaml", "common.yaml"]
    resume = opened(tmp_path, version)
    assert resume.name == "Devon Lee" and [item.text for item in resume.contact] == ["Chicago, IL", "(312) 555-0162", "devon@example.com", "github.com/devonlee"]
    assert [section.title for section in resume.sections] == ["Education", "Experience", "Projects", "Skills", "Awards"]
    school, = named(resume, "Education").entries
    assert (school.org, school.title, school.dates) == ("Example State University", "B.S. in Computer Science", "Expected May 2028")
    lab, coffee = named(resume, "Experience").entries
    assert (lab.title, lab.org, lab.start, lab.end, len(lab.bullets)) == ("Lab Assistant", "Example State University", "2026-01", "present", 2)
    assert (coffee.title, coffee.org, coffee.location, coffee.dates) == ("Barista", "Corner Coffee", "Chicago, IL", "Jun 2024 – Dec 2025")
    gauge, = named(resume, "Projects").entries
    assert (gauge.title, gauge.org, gauge.tags) == ("Tide Gauge", "", ("C", "STM32"))
    assert [(group.label, group.items) for group in named(resume, "Skills").groups] == [("Languages", ("C", "Python", "SQL")), ("Tools", ("Git", "KiCad")), ("Other", ("Oscilloscope", "soldering"))]
    assert [item.text for item in named(resume, "Awards").items] == ["Dean's list, 2025"]


def test_the_person_may_write_anything_and_a_suggestion_only_what_the_resume_says(tmp_path):
    version = start.imported(tmp_path, "devon.txt", LETTER.encode(), "Software")
    desk = studio.Studio(tmp_path)
    assert not [one for one in desk.checks(version)["found"] if one["level"] == "error"]
    line = next(line for section in desk.open(version)["doc"]["sections"] for entry in section["entries"] for line in entry["lines"] if line["text"].startswith("Repaired"))
    with pytest.raises(model.ResumeError, match="240"):
        desk.suggest(version, line["key"], "Repaired 240 benches before weekly labs")
    with pytest.raises(model.ResumeError, match="Kubernetes"):
        desk.suggest(version, line["key"], "Repaired 24 benches with Kubernetes before weekly labs")
    assert desk.suggest(version, line["key"], "Tested and repaired 24 lab benches before each weekly lab")
    desk.do(version, {"do": "set", "at": line["at"], "value": "Repaired 240 benches before weekly labs"})
    assert not [one for one in desk.checks(version)["found"] if one["level"] == "error"]


def test_a_copy_shares_its_projects_and_jobs_with_the_first(tmp_path):
    version = start.imported(tmp_path, "devon.txt", LETTER.encode(), "Software")
    desk = studio.Studio(tmp_path)
    copy = desk.copy(version, "Embedded")
    line = next(line for section in desk.open(copy)["doc"]["sections"] for entry in section["entries"] for line in entry["lines"] if line["text"].startswith("Built"))
    assert line["also"] == [version]
    names = {desk.finished(one).name for one in (version, copy)}
    assert names == {"Devon_Lee_Software_Resume.pdf", "Devon_Lee_Embedded_Resume.pdf"}


@pytest.mark.parametrize("look", ["classic", "house", "modern", "plain", "compact"])
def test_a_finished_pdf_comes_back_as_it_was(tmp_path, look):
    source = model.load(EXAMPLES / "student.yaml")
    version = start.imported(tmp_path, "jordan.pdf", build.pdf(source, look, tidy=False).data, "Embedded")
    resume = opened(tmp_path, version)
    assert resume.name == source.name
    before, after = ([(bullet.plain.replace("’", "'"), plain(entry.title)) for section in one.sections for entry in section.entries for bullet in entry.bullets]
                     for plain in (model.plain,) for one in (source, resume))
    assert [text for text, _ in after] == [text for text, _ in before]
    assert {section.title.lower() for section in resume.sections} == {section.title.lower() for section in source.sections}


def test_a_word_file_is_read_too(tmp_path):
    text = lambda said: f"<w:r><w:t>{said}</w:t></w:r>"
    heading, listed = '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>', '<w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr>'
    data = word(text("Devon Lee"), text("devon@example.com"), heading + text("Experience"), text("Lab Assistant, Example State University"), text("Jan 2026 – Present"), listed + text("Repaired 24 benches"))
    entry, = named(opened(tmp_path, start.imported(tmp_path, "devon.docx", data, "First")), "Experience").entries
    assert (entry.title, entry.org, entry.start) == ("Lab Assistant", "Example State University", "2026-01") and entry.bullets[0].text == "Repaired 24 benches"


def test_an_empty_page_has_something_to_click(tmp_path):
    version = start.blank(tmp_path, "Devon Lee", "Software")
    desk = studio.Studio(tmp_path)
    doc = desk.open(version)["doc"]
    assert doc["name"] == "Devon Lee" and [section["title"] for section in doc["sections"]] == ["Education", "Experience", "Projects", "Skills"]
    assert desk.page(version)["fits"]


@pytest.mark.parametrize("data, message", [(b"", "nothing"), (b"Devon Lee\ndevon@example.com", "no section")])
def test_a_file_without_a_resume_in_it_writes_nothing(tmp_path, data, message):
    with pytest.raises(model.ResumeError, match=message):
        start.imported(tmp_path, "devon.txt", data, "Software")
    assert not list(tmp_path.iterdir())


def test_a_folder_that_has_resumes_is_never_written_over(tmp_path):
    start.blank(tmp_path, "Devon Lee", "Software")
    before = (tmp_path / "common.yaml").read_text()
    for again in (lambda: start.blank(tmp_path, "Someone", "Other"), lambda: start.imported(tmp_path, "devon.txt", LETTER.encode(), "Other")):
        with pytest.raises(model.ResumeError, match="already"):
            again()
    assert (tmp_path / "common.yaml").read_text() == before


@pytest.mark.parametrize("printed, start_, end", [("Oct – Dec 2025", "2025-10", "2025-12"), ("06/2024 - 12/2025", "2024-06", "2025-12"), ("2025", "", "2025"), ("Summer 2025", "", "Summer 2025"), ("Sept 2025 – Present", "2025-09", "present")])
def test_dates_are_read_however_they_are_written(tmp_path, printed, start_, end):
    text = f"Devon Lee\ndevon@example.com\nExperience\nLab Assistant, Example State University\n{printed}\n• Repaired 24 benches\n"
    entry, = named(opened(tmp_path, start.imported(tmp_path, "devon.txt", text.encode(), "First")), "Experience").entries
    assert (entry.start, entry.end, entry.title) == (start_, end, "Lab Assistant")
