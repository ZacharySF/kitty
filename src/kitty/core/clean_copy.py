"""A drawing page as print on letter paper (web/src/lib/ink/copy.ts): the page says where each line and each drawing stands, and
Typst sets it, on this computer. Nothing is added to it or left out here, and no model is asked."""
from __future__ import annotations

import json
import tempfile
from pathlib import Path
from typing import Any

from kitty.core import notes
from kitty.core.notes import NotesError

TEMPLATE = Path(__file__).with_name("clean-copy.typ")
#: The sides of a letter page in points; sheets, and lines on one.
WIDE, HIGH = 612, 792
MAX_SHEETS, MAX_LINES, MAX_INK, DEEP = 60, 400, 16 * 1024 * 1024, 24
#: What a node of a formula holds: text, or rows of nodes.
_TEXTS, _ROWS = {"s", "as", "up", "mark", "open", "close"}, {"base", "sub", "sup", "top", "bottom", "root", "index", "body"}
_NODES = ({"s"}, {"s", "as"}, {"up"}, {"base", "sub", "sup"}, {"top", "bottom"}, {"root", "index"}, {"mark", "body"}, {"rows"}, {"open", "close", "body"})


def _formula(nodes: Any, deep: int = 0) -> None:
    if not isinstance(nodes, list) or len(nodes) > 500 or deep > DEEP:
        raise NotesError("Expected a formula")
    for node in nodes:
        if not isinstance(node, dict) or set(node) not in _NODES:
            raise NotesError("Expected a formula")
        for key, value in node.items():
            if key in _TEXTS:
                notes.text(value, 40, "A sign")
            elif key in _ROWS:
                _formula(value, deep + 1)
            else:
                if not isinstance(value, list) or not all(isinstance(row, list) for row in value):
                    raise NotesError("Expected a formula")
                for cell in (cell for row in value for cell in row):
                    _formula(cell, deep + 1)
        if node.get("s") == "" or node.get("as", "bb") not in ("bb", "cal", "frak"):
            raise NotesError("Expected a formula")


def _line(line: Any) -> dict:
    notes.keys(line, {"x", "y", "w", "foot", "words", "math"}, {"x", "y", "w", "foot", "words", "math"})
    if type(line["foot"]) is not bool:
        raise NotesError("A line stands on its foot or about its middle")
    if line["math"] is not None:
        _formula(line["math"])
    return line | {"x": notes.number(line["x"], 0, WIDE), "y": notes.number(line["y"], 0, HIGH), "w": notes.number(line["w"], 1, 4 * WIDE), "words": notes.text(line["words"], 4000, "A line")}


def checked(value: Any) -> dict:
    """``{title, size, sheets: [{lines: [{x, y, w, foot, words, math}], drawn: {x, y, w, h, ink} | null}]}``, in points."""
    notes.keys(value, {"title", "size", "sheets"}, {"title", "size", "sheets"})
    if not isinstance(value["sheets"], list) or not 1 <= len(value["sheets"]) <= MAX_SHEETS:
        raise NotesError("There is nothing on this page to copy" if value["sheets"] == [] else f"A clean copy can have up to {MAX_SHEETS} pages")
    sheets = []
    for sheet in value["sheets"]:
        notes.keys(sheet, {"lines", "drawn"}, {"lines", "drawn"})
        if not isinstance(sheet["lines"], list) or len(sheet["lines"]) > MAX_LINES:
            raise NotesError("Expected the lines of a page")
        drawn = sheet["drawn"]
        if drawn is not None:
            notes.keys(drawn, {"x", "y", "w", "h", "ink"}, {"x", "y", "w", "h", "ink"})
            drawn = {key: notes.number(drawn[key], 0, HIGH) for key in ("x", "y", "w", "h")} | {"ink": notes.text(drawn["ink"], MAX_INK, "Ink")}
        sheets.append({"lines": [_line(line) for line in sheet["lines"]], "drawn": drawn})
    return {"title": notes.text(value["title"], 200, "Title") or "Notes", "size": notes.number(value["size"], 4, 40), "sheets": sheets}


def pdf(copy: dict) -> bytes:
    from kitty.core.resume import build

    with tempfile.TemporaryDirectory() as made:
        folder, sheets = Path(made), []
        (folder / TEMPLATE.name).write_bytes(TEMPLATE.read_bytes())
        for at, sheet in enumerate(copy["sheets"]):
            drawn = sheet["drawn"]
            if drawn:
                (folder / f"drawn{at}.svg").write_text(drawn["ink"], encoding="utf-8")
                drawn = {key: drawn[key] for key in ("x", "y", "w", "h")} | {"file": f"drawn{at}.svg"}
            sheets.append({"lines": sheet["lines"], "drawn": drawn})
        (folder / "data.json").write_text(json.dumps(copy | {"sheets": sheets}), encoding="utf-8")
        try:
            # A name in letters the print does not have is set in this computer's.
            done = build.typst(folder / TEMPLATE.name, borrow=True)
        except build.BuildError as exc:
            raise NotesError(str(exc), 503) from None
    if done.returncode:
        raise NotesError("The page could not be set as print")
    return done.stdout
