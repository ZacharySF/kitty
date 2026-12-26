"""Reading a résumé that somebody already has: a PDF, a Word file or plain text."""
import io
import zipfile

import pymupdf
import pytest

from kitty.core.resume import build, extract, model
from kitty.core.resume.extract import TextLine
from test_resume_build import EXAMPLES


def drawn(draw) -> extract.Extracted:
    with pymupdf.open() as doc:
        draw(doc.new_page(width=612, height=792))
        return extract.read_pdf(doc.tobytes())


def word(*paragraphs: str) -> bytes:
    """A Word file with these paragraphs, each given as the XML inside `<w:p>`."""
    body = "".join(f"<w:p>{paragraph}</w:p>" for paragraph in paragraphs)
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as parts:
        parts.writestr("word/document.xml", f'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{body}</w:body></w:document>')
    return out.getvalue()


def bullets(got: extract.Extracted) -> list[str]:
    return [text for text, _ in got.bullet_lines]


def test_lines_keep_order_size_and_page():
    def draw(page):
        page.insert_text((72, 72), "Jordan Lee", fontsize=22)
        page.insert_text((72, 100), "Built a test rig", fontsize=10)
    got = drawn(draw)
    assert [(line.text, round(line.size), line.page) for line in got.lines] == [("Jordan Lee", 22, 0), ("Built a test rig", 10, 0)]


def test_bullets_are_rejoined_across_wrapped_lines():
    found = bullets(extract.read_pdf(build.pdf(model.load(EXAMPLES / "student.yaml"), tidy=False).data))
    assert len(found) == 8
    assert found[0].endswith("for about 140 students")
    assert found[-1].startswith("Logged every run") and found[-1].endswith("from 41 s to 29 s")


def test_a_word_file_gives_its_paragraphs_lists_and_tabs():
    text = lambda *said: "".join(f"<w:r><w:t>{part}</w:t></w:r>" for part in said)
    got = extract.read("me.docx", word(text("Jordan ", "Lee"), '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>' + text("Experience"), "",
                                       text("Lab Assistant") + "<w:r><w:tab/><w:t>Jan 2024 – Present</w:t></w:r>",
                                       '<w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr>' + text("Repaired 24 benches"), '<w:pPr><w:pStyle w:val="ListBullet"/></w:pPr>' + text("Trained four people")))
    assert [line.text for line in got.lines] == ["Jordan Lee", "Experience", "Lab Assistant Jan 2024 – Present", "• Repaired 24 benches", "• Trained four people"]
    assert got.lines[1].bold and not got.lines[0].bold


def test_an_unsupported_file_says_what_is_supported():
    with pytest.raises(model.ResumeError, match="PDF, a Word file"):
        extract.read("r.pages", b"x")


@pytest.mark.parametrize("glyph", ["•", "●", "\uf0b7", "\uf0a7", "o", "–"])
def test_a_bullet_glyph_set_apart_from_its_text_is_joined_to_it(glyph):
    row = lambda text, x0, x1, y0, size=11.0: TextLine(text, 0, size, False, x0, y0, x1, y0 + 12)
    lines = [row("Accounting Intern", 36, 147, 246), row(glyph, 54, 62, 272.5), row("Conducted audits of timesheets", 72, 497, 272.7), row("and payroll reports", 72, 180, 286),
             row(glyph, 54, 62, 299), row("Reviewed records", 72, 200, 299.2)]
    got = extract.Extracted("pdf", extract._with_glyphs(lines))
    assert bullets(got) == ["Conducted audits of timesheets and payroll reports", "Reviewed records"]
    assert got.lines[0].text == "Accounting Intern"


def test_a_line_ends_where_its_ink_ends():
    assert drawn(lambda page: page.insert_text((72, 72), "Jordan Lee" + " " * 160, fontsize=11)).lines[0].x1 < 140


def test_invisible_joiners_are_not_part_of_a_word():
    got = extract.read("r.txt", "Jordan Lee\nRELEVANT\u200b EXPERIENCE\nco\u00adoperated".encode())
    assert [line.text for line in got.lines] == ["Jordan Lee", "RELEVANT EXPERIENCE", "cooperated"]


@pytest.mark.parametrize("name, content", [
    ("damaged.pdf", b"%PDF-1.7\ngarbage"), ("empty.pdf", b""), ("page.pdf", b"<html><body>Jordan Lee</body></html>"), ("old.docx", b"\xd0\xcf\x11\xe0" + b"\0" * 600), ("empty.docx", b""),
])
def test_a_file_that_is_not_what_its_name_says_is_one_readable_error(name, content):
    with pytest.raises(model.ResumeError, match=name):
        extract.read(name, content)


def test_text_files_in_older_encodings_are_read():
    assert extract.read("r.txt", "José García\nExperience".encode("cp1252")).lines[0].text == "José García"


@pytest.mark.parametrize("above, below, whole", [
    ("gave maintenance a fixed four-", "hour window", "gave maintenance a fixed four-hour window"), ("scored pre-", "and post-tests", "scored pre- and post-tests"),
    ("open 2020 -", "2021", "open 2020 - 2021"), ("cut cost", "per unit", "cut cost per unit"),
])
def test_a_word_that_breaks_at_its_own_hyphen_is_read_whole(above, below, whole):
    lines = [TextLine(f"• {above}", size=10, x0=72, x1=500, y0=100, y1=110), TextLine(below, size=10, x0=82, x1=200, y0=112, y1=122)]
    assert bullets(extract.Extracted("pdf", lines)) == [whole]
