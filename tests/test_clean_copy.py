"""A drawing page as print on letter paper (kitty.core.clean_copy): what stands where, and that nothing else is on it."""
from __future__ import annotations

import pymupdf
import pytest

from kitty.core import clean_copy
from kitty.core.notes import NotesError

SQUARE = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50" viewBox="0 0 100 50"><rect x="5" y="5" width="90" height="40" fill="none" stroke="#000" stroke-width="3"/></svg>'


def line(words="late credit", x=60, y=100, w=300, foot=True, math=None):
    return {"x": x, "y": y, "w": w, "foot": foot, "words": words, "math": math}


def sheet(*lines, drawn=None):
    return {"lines": list(lines), "drawn": drawn}


def copy(*sheets, size=12):
    return clean_copy.checked({"title": "Monday", "size": size, "sheets": list(sheets)})


def signs(**more):
    return [{"s": "∫"}] if not more else [more]


FORMULA = [{"base": [{"s": "∫"}], "sub": [{"s": "0"}], "sup": [{"s": "∞"}]}, {"top": [{"up": "sin"}, {"open": "(", "close": ")", "body": [{"s": "x"}]}], "bottom": [{"s": "x"}]}, {"s": "d"}, {"s": "x"},
           {"s": "="}, {"root": [{"s": "2"}], "index": []}, {"root": [{"s": "2"}], "index": [{"s": "3"}]}, {"mark": "\\dot", "body": [{"s": "m"}]}, {"mark": "\\overline", "body": [{"s": "a"}, {"s": "b"}]},
           {"s": "R", "as": "bb"}, {"rows": [[[{"s": "1"}], [{"s": "0"}]], [[{"s": "0"}], [{"s": "1"}]]]}, {"base": [{"up": "lim"}], "sub": [{"s": "x"}], "sup": []}, {"up": "d"}, {"base": [{"s": "f"}], "sub": [], "sup": [{"s": "′"}]}]


def test_every_line_stands_at_its_place_on_letter_paper_and_nothing_else_is_there():
    data = clean_copy.pdf(copy(sheet(line(y=100), line("a formula", y=300, foot=False, math=FORMULA)), sheet(line("the second sheet", x=200, y=70))))
    with pymupdf.open(stream=data, filetype="pdf") as pdf:
        assert [(round(page.rect.width), round(page.rect.height)) for page in pdf] == [(612, 792)] * 2 and (pdf.metadata["title"], pdf.metadata["keywords"]) == ("Monday", "rika!")
        spans = [span for block in pdf[0].get_text("dict")["blocks"] for one in block.get("lines", []) for span in one["spans"]]
        first = next(span for span in spans if "late" in span["text"])
        assert abs(first["origin"][0] - 60) < 1 and abs(first["origin"][1] - 100) < 0.6 and round(first["size"]) == 12
        rest = [span["bbox"] for span in spans if span["bbox"][1] > 150]
        middle = (min(box[1] for box in rest) + max(box[3] for box in rest)) / 2
        assert abs(middle - 300) < 12, middle
        assert pdf[1].get_text().split() == ["the", "second", "sheet"]
        assert "Monday" not in pdf[0].get_text() + pdf[1].get_text(), "only what stands on his page"


def test_a_line_that_would_run_off_is_set_smaller_and_a_drawing_stays_as_it_is():
    data = clean_copy.pdf(copy(sheet(line("word " * 40, w=400), drawn={"x": 100, "y": 400, "w": 200, "h": 100, "ink": SQUARE})))
    with pymupdf.open(stream=data, filetype="pdf") as pdf:
        spans = [span for block in pdf[0].get_text("dict")["blocks"] for one in block.get("lines", []) for span in one["spans"]]
        assert max(span["bbox"][2] for span in spans) < 465
        [box] = [drawing["rect"] for drawing in pdf[0].get_drawings()]
        assert abs(box.x0 - 110) < 4 and abs(box.x1 - 290) < 4 and abs(box.y0 - 410) < 4


@pytest.mark.parametrize("change", [{"sheets": []}, {"sheets": [{"lines": []}]}, {"size": 0}, {"more": 1}, {"sheets": [sheet(line(x=-5))]}, {"sheets": [sheet(line(math=[{"s": "x", "eval": "1"}]))]},
                                    {"sheets": [sheet(line(math=[{"s": ""}]))]}, {"sheets": [sheet(line(foot=1))]}, {"sheets": [sheet(line(math=[{"s": "x", "as": "sys"}]))]}])
def test_only_what_it_knows_is_set(change):
    with pytest.raises(NotesError):
        clean_copy.checked({"title": "Monday", "size": 12, "sheets": [sheet(line())]} | change)


def test_without_typst_it_says_what_to_do(monkeypatch):
    from kitty.core.resume import build

    monkeypatch.setattr(build, "find_typst", lambda: None)
    with pytest.raises(NotesError) as said:
        clean_copy.pdf(copy(sheet(line())))
    assert said.value.status == 503 and "Settings" in str(said.value)
