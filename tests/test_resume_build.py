import re
import dataclasses
import subprocess
from pathlib import Path

import pymupdf
import pytest
import pypdf

from kitty.core.resume import build, model

EXAMPLES = Path(__file__).with_name("fixtures") / "resume"


def squash(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace("’", "'").replace("\u00a0", " ")).strip()


def strings(resume: model.Resume) -> list[str]:
    """Everything the reader must be able to find, in document order."""
    out = [resume.name, resume.headline, *(c.text for c in resume.contact)]
    for section in resume.sections:
        out += [section.title, section.text]
        for entry in section.entries:
            for part in (entry, *entry.roles):
                out += [part.title, part.org, part.note, (part.url or "").removeprefix("https://"), *part.tags, *(b.plain for b in part.bullets)]
        for group in section.groups:
            out += [group.label, *group.items]
        out += [item.plain for item in section.items]
    return [squash(s) for s in out if s]


@pytest.fixture(scope="module")
def student():
    return model.load(EXAMPLES / "student.yaml")


@pytest.mark.parametrize("template", model.TEMPLATES)
def test_every_string_survives_into_independent_pdf_readers(student, template, tmp_path):
    path = tmp_path / "r.pdf"
    path.write_bytes(build.pdf(student, template=template).data)
    with pymupdf.open(path) as doc:
        assert len(doc) == 1
        mupdf = "\n".join(page.get_text() for page in doc)
    pypdf_text = "\n".join(page.extract_text() for page in pypdf.PdfReader(path).pages)
    for name, text in (("pymupdf", squash(mupdf).lower()), ("pypdf", squash(pypdf_text).lower())):
        lost = [s for s in strings(student) if s.lower() not in text]
        assert not lost, f"{name} lost {lost}"
        titles = [text.index(s.title.lower()) for s in student.sections]
        assert titles == sorted(titles), f"{name} reads sections out of order"
        assert text.index(student.name.lower()) < 3, f"{name} does not read the name first"


def test_the_pdf_is_tagged_titled_and_linked(student):
    with pymupdf.open(stream=build.pdf(student).data) as doc:
        assert doc.metadata["title"] == "Jordan Avery Lee – Résumé"
        assert doc.metadata["author"] == "Jordan Avery Lee"
        assert "pdfuaid" in doc.get_xml_metadata()
        assert doc.xref_get_key(doc.pdf_catalog(), "MarkInfo")[1] != "null"
        assert doc.xref_get_key(doc.pdf_catalog(), "Lang")[1].lower().startswith("en")
        assert {link["uri"] for link in doc[0].get_links()} >= {
            "mailto:jordan.lee@example.com", "https://github.com/jordanalee"}


def long(resume, copies):
    from dataclasses import replace
    section = resume.sections[2]
    return replace(resume, sections=(*resume.sections[:2], replace(section, entries=section.entries * copies)))


def test_spacing_adapts_to_the_page_target_and_reports_what_it_used(student):
    roomy, tight = build.pdf(student), build.pdf(long(student, 3))
    assert roomy.pages == tight.pages == 1
    assert roomy.density > tight.density
    assert 0 < roomy.fill <= 1


def test_content_that_cannot_fit_is_reported_in_lines_to_cut_not_shrunk(student):
    result = build.pdf(long(student, 9))
    assert result.density == 0
    assert result.pages > 1
    assert result.lines_over > 5


@pytest.mark.parametrize("look", ["house", "classic"])
def test_only_lines_of_content_count_as_over(look):
    made = build.pdf(model.parse({"name": "Jordan Lee", "contact": ["a@example.com"], "layout": {"template": look}, "sections": [{"title": "Skills", "items": [f"Skill number {n}" for n in range(64)]}]}))
    with pymupdf.open(stream=made.data, filetype="pdf") as doc:
        spilled = "".join(page.get_text() for page in list(doc)[1:])
    assert made.pages == 2 and "2" in spilled.replace("Skill number", "") and made.lines_over == spilled.count("Skill number")


@pytest.mark.parametrize("look", ["house", "classic", "modern"])
def test_a_skills_row_that_spills_counts_once(look):
    groups = [{"label": f"Row {n}", "items": ["static timing analysis", "C", "Node.js", "TCP/IP"]} for n in range(70)]
    made = build.pdf(model.parse({"name": "Jordan Lee", "contact": ["a@example.com"], "layout": {"template": look}, "sections": [{"title": "Skills", "groups": groups}]}))
    with pymupdf.open(stream=made.data, filetype="pdf") as doc:
        spilled = "".join(page.get_text() for page in list(doc)[1:])
    assert made.pages == 2 and made.lines_over == spilled.count("Row ")


@pytest.mark.parametrize("look", model.TEMPLATES)
def test_a_name_in_a_skills_row_is_never_split_between_rows(look):
    names = ["NVIDIA DLI Modern CUDA C++", "AMD ROCm Certified Associate", "NVIDIA-Certified Associate: Generative AI LLMs", "AWS Certified Solutions Architect – Associate"]
    made = build.pdf(model.parse({"name": "Jordan Lee", "contact": ["a@example.com"], "layout": {"template": look}, "sections": [{"title": "Skills", "groups": [{"label": "Certifications", "items": names}]}]}))
    with pymupdf.open(stream=made.data, filetype="pdf") as doc:
        rows = [" ".join(row.split()) for row in doc[0].get_text().splitlines()]
    assert [name for name in names if not any(name in row for row in rows)] == []


AWKWARD = {"name": "R&D #1_{x}", "contact": ["a_b@example.com"], "sections": [
    {"title": "Skills & Tools", "items": ["C# at 50% of $9, 5 < 6 ~ ^ \\ path", "**Bold** and [link](https://x.org/a_b?c=d&e=f)"]}]}


def page_lines(data: bytes) -> list[str]:
    with pymupdf.open(stream=data) as doc:
        return [squash("".join(s["text"] for s in line["spans"]))
                for page in doc for block in page.get_text("dict")["blocks"] for line in block.get("lines", [])]


@pytest.mark.parametrize("template", model.TEMPLATES)
def test_a_contact_line_that_wraps_never_ends_on_a_separator(student, template):
    from dataclasses import replace
    crowded = replace(student, contact=(*student.contact, model.Contact("jordan-avery-lee.example.com", "https://jordan-avery-lee.example.com")))
    first = page_lines(build.pdf(crowded, template=template).data)[:4]
    assert not [line for line in first if line.endswith(("|", "·")) or line.startswith(("|", "·"))], first


@pytest.mark.parametrize("template", ["ledger", "academic"])
def test_date_column_is_wide_enough_for_a_full_range(student, template):
    assert "Jun 2024 – Dec 2025" in page_lines(build.pdf(student, template=template).data)


def test_short_last_lines_are_counted_and_the_spacing_choice_never_adds_them(student):
    pairs = [(build.pdf(student, look, tidy=False), build.pdf(student, look)) for look in model.TEMPLATES]
    assert all(len(tidied.runts) <= len(roomiest.runts) for roomiest, tidied in pairs)
    assert any(len(tidied.runts) < len(roomiest.runts) for roomiest, tidied in pairs)
    assert all(len(runt.split()) <= 2 for roomiest, _ in pairs for runt in roomiest.runts)


# Limits from references/layout.md: x-height floor, line length, name size, letter-spacing safe for extraction.
X_HEIGHT = {"SourceSerif4": 0.475, "SourceSans3": 0.478, "TeXGyreTermes": 0.450, "LibertinusSerif": 0.429, "Carlito": 0.478}


@pytest.mark.parametrize("copies", [1, 3])
@pytest.mark.parametrize("template", model.TEMPLATES)
def test_every_look_stays_inside_the_measured_limits_at_any_density(student, template, copies):
    built = build.pdf(long(student, copies), template=template, tidy=False)
    with pymupdf.open(stream=built.data) as doc:
        page = doc[0]
        lines = [line for block in page.get_text("dict")["blocks"] for line in block.get("lines", [])]
        spans = [span for line in lines for span in line["spans"] if span["text"].strip()]
        body = max({round(s["size"], 1) for s in spans}, key=lambda size: sum(len(s["text"]) for s in spans if round(s["size"], 1) == size))
        font = max({s["font"] for s in spans}, key=lambda name: sum(len(s["text"]) for s in spans if s["font"] == name)).split("+")[-1].split("-")[0]
        assert body >= 10 and body * X_HEIGHT[font] >= 4.5
        assert min(s["size"] for s in spans if len(s["text"].strip()) > 1) >= 9
        assert max(s["size"] for s in spans) <= 28
        reading = [text for line in lines if "@" not in (text := " ".join("".join(s["text"] for s in line["spans"]).split()))]  # not the contact line
        longest, margin = (125, 0.5) if template == "house" else (110, 0.75)  # house is the dense one
        assert max(len(text) for text in reading) <= longest
        left, right = min(line["bbox"][0] for line in lines), page.rect.width - max(line["bbox"][2] for line in lines)
        assert min(left, right) >= margin * 72 - 0.5


def test_the_page_count_is_a_ceiling_so_a_nearly_empty_last_page_is_pulled_back(student):
    three = long(student, 3)
    assert build.pdf(three, pages=1).pages == 1
    assert build.pdf(three, pages=2).pages == 1
    assert build.pdf(long(student, 6), pages=2).pages == 2


def test_a_short_role_is_never_split_across_pages():
    data = build.pdf(model.load(EXAMPLES / "executive.yaml")).data
    with pymupdf.open(stream=data) as doc:
        first, second = (squash(page.get_text()) for page in doc)
    for page in (first, second):
        if "Plant Manager" in page:
            assert "Harlan Foods" in page and "Led a 130-person plant" in page and "Brought recordable injuries" in page


ALL = ["student", "executive", "academic", "first-job", "trades", "nurse", "federal"]


def test_a_number_never_parts_from_its_unit(student):
    def padded(n: int) -> model.Resume:
        entry = dataclasses.replace(student.sections[2].entries[0], bullets=(model.Line("Held the " + "x" * n + " oven rail that the fixture feeds steady from 0 to 45 °C until 2 p.m. on every one of 12 days"),))
        return dataclasses.replace(student, sections=(dataclasses.replace(student.sections[2], entries=(entry,)),))

    for n in range(1, 40, 2):
        with pymupdf.open(stream=build.pdf(padded(n), tidy=False).data) as doc:
            text = doc[0].get_text()
        assert not re.search(r"\n(°C|p\.m\.)", text), n
        assert "45 °C" in text and "2 p.m." in text


def laid_out(resume: model.Resume, **changes) -> model.Resume:
    return dataclasses.replace(resume, layout=dataclasses.replace(resume.layout, **changes))


@pytest.mark.parametrize("template", model.TEMPLATES)
def test_no_look_starts_or_ends_a_line_on_a_separator(template):
    for name in ALL:
        with pymupdf.open(stream=build.pdf(model.load(EXAMPLES / f"{name}.yaml"), template, tidy=False).data) as doc:
            lines = [line for page in doc for line in page.get_text().splitlines()]
        assert not [line for line in lines if re.search(r"[|·]\s*$|^\s*[|·]", line)], name


# ---- found by a reviewer who tried names, symbols and lengths that real people have ----

def rig(*bullets, name="Jordan Lee", **entry) -> model.Resume:
    return model.parse({"name": name, "contact": ["a@example.com"], "sections": [{"title": "Projects", "entries": [{"title": "Rig", "bullets": list(bullets), **entry}]}]})


def test_a_single_long_contact_item_is_drawn_in_every_look(student):
    alone = dataclasses.replace(student, contact=(model.Contact("Austin, TX (relocating to Seattle in June 2027) and reachable by phone at (512) 555-0142 or by mail at jordan.lee@example.com", None),))
    for look in model.TEMPLATES:
        assert build.pdf(alone, look, tidy=False).pages == 1


@pytest.mark.parametrize("template", model.TEMPLATES)
def test_a_crowded_contact_line_never_breaks_on_a_separator(student, template):
    many = ["Austin, TX (relocating to Seattle, June 2027)", "+1 (512) 555-0142", "jordan.avery.lee.engineering@example.com", "linkedin.com/in/jordan-avery-lee-engineering", "github.com/jordanaverylee",
            "jordanaverylee-portfolio.example.com", "orcid.org/0000-0000-0000-0000", "scholar.google.com/citations?user=ABCDEFGHIJK", "U.S. citizen"]
    crowded = dataclasses.replace(student, contact=tuple(model.Contact(item, None) for item in many))
    lines = page_lines(build.pdf(crowded, template, tidy=False).data)[:6]
    assert not [line for line in lines if re.search(r"[|·]\s*$|^\s*[|·]", line)], lines


def test_letters_no_font_can_draw_are_named_not_dumped(student, monkeypatch):
    real = build._compile
    monkeypatch.setattr(build, "_compile", lambda *args, **kwargs: real(*args, **{**kwargs, "borrow": False}))
    with pytest.raises(build.BuildError, match="李 小 龙.*Latin spelling"):
        build.pdf(dataclasses.replace(student, name="李小龙"))


@pytest.mark.skipif(not subprocess.run(["fc-list", ":lang=zh"], capture_output=True).stdout, reason="needs a Chinese font")
def test_a_name_in_another_script_borrows_a_font_from_the_computer(student):
    built = build.pdf(dataclasses.replace(student, name="Li Xiaolong (李小龙)"))
    with pymupdf.open(stream=built.data) as doc:
        assert "李小龙" in doc[0].get_text()
    assert built.borrowed == ("李", "小", "龙")


def test_the_plain_look_puts_every_date_under_its_heading(tmp_path):
    with pymupdf.open(stream=build.pdf(model.load(EXAMPLES / "executive.yaml"), "plain", pages=3).data) as doc:
        lines = [(line["bbox"][0], "".join(span["text"] for span in line["spans"]).strip()) for page in doc for block in page.get_text("dict")["blocks"] for line in block.get("lines", [])]
    edge = min(x for x, _ in lines)
    dates = [x for x, text in lines if re.fullmatch(r"(?:\w{3} )?\d{4} – (?:(?:\w{3} )?\d{4}|Present)", text)]
    assert len(dates) >= 6 and all(abs(x - edge) < 1 for x in dates), dates


def test_a_one_in_the_house_look_is_as_wide_as_a_zero(student, tmp_path):
    """The narrow figures of TeX Gyre Termes turn "11 x 11" into something read as "ll x ll"; Times has figures of one width."""
    bullet = dataclasses.replace(student.sections[1].entries[0].bullets[0], text="Solved 11 x 11 boards and 1,000 cases of 1100 steps")
    entry = dataclasses.replace(student.sections[1].entries[0], bullets=(bullet,))
    page_of = dataclasses.replace(student, sections=(student.sections[0], dataclasses.replace(student.sections[1], entries=(entry,))))
    with pymupdf.open(stream=build.pdf(page_of, "house", tidy=False).data) as doc:
        chars = [char for block in doc[0].get_text("rawdict")["blocks"] for line in block.get("lines", []) for span in line["spans"] for char in span["chars"]]
    steps = {first["c"]: round(second["origin"][0] - first["origin"][0], 1) for i, (first, second) in enumerate(zip(chars, chars[1:]))
             if "".join(char["c"] for char in chars[i - 1:i + 2]) in ("110", "100")}
    assert steps["1"] == steps["0"]


@pytest.mark.parametrize("lead, expected", [("title", "Line-Following Robot — IEEE Student Branch"), ("", "IEEE Student Branch — Line-Following Robot")])
def test_a_section_of_the_house_look_can_put_the_title_first(student, tmp_path, lead, expected):
    where = next(i for i, section in enumerate(student.sections) if section.title == "Projects")
    sections = [dataclasses.replace(section, lead=lead) if i == where else section for i, section in enumerate(student.sections)]
    asked = dataclasses.replace(student, sections=tuple(sections))
    with pymupdf.open(stream=build.pdf(asked, "house", tidy=False).data) as doc:
        assert expected in doc[0].get_text()


@pytest.mark.parametrize("template", ["classic", "office", "modern", "compact"])
def test_a_long_heading_never_touches_its_date(student, template):
    where = next(i for i, section in enumerate(student.sections) if section.title == "Projects")
    section, gaps = student.sections[where], []
    for width in range(1, 80):
        entry = dataclasses.replace(section.entries[0], title="Meter " + "i" * width, org="Regional Collegiate Design Competition of the Southwest", tags=("Verilog",), url=None)
        changed = dataclasses.replace(student, sections=(dataclasses.replace(section, entries=(entry,)),))
        with pymupdf.open(stream=build.pdf(changed, template, tidy=False).data) as doc:
            words = doc[0].get_text("words")
        tag = next(w for w in words if w[4].startswith("Verilog"))
        gaps += [w[0] - tag[2] for w in words if abs(w[3] - tag[3]) < 2 and w[0] > tag[0] and w[4] == "Mar"] + [0 for w in words if w[4] == "VerilogMar"]
    assert gaps and min(gaps) >= 8, min(gaps)


def test_a_set_spacing_is_kept_whatever_the_page_holds(student):
    for spacing in (0.0, 0.35):
        asked = dataclasses.replace(student, layout=dataclasses.replace(student.layout, spacing=spacing))
        assert build.pdf(asked).density == spacing


def rows(data: bytes) -> list[str]:
    """The first page as rows of text, pieces on one baseline joined left to right."""
    with pymupdf.open(stream=data, filetype="pdf") as doc:
        pieces = [(round(line["bbox"][3]), line["bbox"][0], "".join(span["text"] for span in line["spans"]).strip())
                  for block in doc[0].get_text("dict")["blocks"] for line in block.get("lines", [])]
    levels = sorted({level for level, _, text in pieces if text})
    return [squash("  ".join(text for level, _, text in sorted(pieces) if level == at and text)) for at in levels]


def test_only_the_compact_look_holds_as_much_text_as_the_house_look(student):
    def held(look):
        with pymupdf.open(stream=build.pdf(laid_out(long(student, 14), template=look, spacing=0.0)).data) as doc:
            return len(doc[0].get_text().split())
    dense = held("house")
    assert all(dense > 1.3 * held(look) for look in model.TEMPLATES if look not in ("house", "compact"))


@pytest.mark.parametrize("degree, location, expected", [
    ("B.S. in Electrical Engineering", "", ["Example State University — B.S. in Electrical Engineering | GPA 3.7/4.0 Expected May 2029"]),
    ("B.S. in Electrical Engineering", "Portland, OR", ["Example State University Expected May 2029", "B.S. in Electrical Engineering | GPA 3.7/4.0 Portland, OR"]),
    ("B.S. in Electrical Engineering with a Second Major in Applied Mathematics and Statistics", "",
     ["Example State University Expected May 2029", "B.S. in Electrical Engineering with a Second Major in Applied Mathematics and Statistics | GPA 3.7/4.0"]),
])
def test_a_school_in_the_house_look_takes_one_row_when_it_fits_and_two_otherwise(student, degree, location, expected):
    school = dataclasses.replace(student.sections[0].entries[0], title=degree, note="GPA 3.7/4.0", location=location)
    asked = laid_out(dataclasses.replace(student, sections=(dataclasses.replace(student.sections[0], entries=(school,)), *student.sections[1:])), template="house", dates="right")
    page = rows(build.pdf(asked).data)
    at = page.index("EDUCATION")
    assert page[at + 1:page.index("EXPERIENCE")] == expected


def test_an_undated_project_of_the_house_look_keeps_its_address_at_the_right_edge(student):
    where = next(i for i, section in enumerate(student.sections) if section.title == "Projects")
    entry = dataclasses.replace(student.sections[where].entries[0], dates="", start="", end="")
    section = dataclasses.replace(student.sections[where], entries=(entry,), lead="title")
    asked = laid_out(dataclasses.replace(student, sections=(*student.sections[:where], section, *student.sections[where + 1:])), template="house", dates="right")
    with pymupdf.open(stream=build.pdf(asked).data) as doc:
        lines = [line["bbox"] + ("".join(span["text"] for span in line["spans"]).strip(),) for block in doc[0].get_text("dict")["blocks"] for line in block.get("lines", [])]
    edge = max(line[2] for line in lines)
    title = next(line for line in lines if line[4].startswith("Battery Pack Monitor"))
    address = next(line for line in lines if line[4].endswith("github.com/jordanalee/pack-monitor"))
    assert abs(address[2] - edge) < 1 and abs(address[3] - title[3]) < 1 and "|" not in address[4].split("github")[0][-3:]
