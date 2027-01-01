"""What the review says about one résumé, as a PDF to keep or to send. The page works it out (web/src/lib/resume/feedback.ts)."""
from __future__ import annotations

import json
import shutil
import tempfile
from datetime import date
from pathlib import Path

from . import build

_NEAR = 0.028  # numbers closer than this share of the page's height would touch
_STEP = 0.042  # and stand this share of its width apart


def _number(todo: list[dict], view: dict) -> list[dict]:
    """Give each part of the page that something is said about one number, also in the rows that say it; the pages with their numbers."""
    numbers: dict[str, int] = {}
    for row in (row for part in todo for row in part["rows"]):
        row["number"] = numbers.setdefault(row["key"], len(numbers) + 1) if row["key"] in view["places"] else None
    pages = [{"file": f"page{at}.svg", "said": f"Page {at + 1} of the resume, with the numbers of what is said about it", "marks": []} for at in range(view["pages"])]
    for key, number in sorted(numbers.items(), key=lambda one: view["places"][one[0]]["top"]):
        place = view["places"][key]
        marks = pages[place["page"]]["marks"]
        taken = {mark["x"] for mark in marks if place["top"] - mark["y"] < _NEAR}
        column = next(x for x in (view["right"] + 0.012 + _STEP * at for at in range(len(taken) + 1)) if x not in taken)
        marks.append({"x": column, "y": place["top"], "number": number})
    return pages


def pdf(title: str, drawing, told: dict, heat: list[bytes]) -> bytes:
    """`drawing` is what it is about (`Studio.drawing`); `heat` where recruiters look on each of its pages, a PNG to lay over it."""
    today, view = date.today(), drawing.view
    todo = [part for part in told["todo"] if part["rows"]]
    data = told | {"title": title, "date": f"{today:%B} {today.day}, {today.year}", "todo": todo, "pages": _number(todo, view), "ratio": view["ratio"],
                   "heat": [f"heat{at}.png" for at in range(min(len(heat), view["pages"]))]}
    with tempfile.TemporaryDirectory() as made:
        folder = Path(made)
        shutil.copy(build.ASSETS / "feedback.typ", folder)
        for page, svg in zip(data["pages"], drawing.pictures()):
            (folder / page["file"]).write_text(svg, encoding="utf-8")
        for name, picture in zip(data["heat"], heat):
            (folder / name).write_bytes(picture)
        (folder / "data.json").write_text(json.dumps(data), encoding="utf-8")
        done = build.typst(folder / "feedback.typ", borrow=True)
    if done.returncode:
        raise build.BuildError(done.stderr.decode(errors="replace").strip())
    return done.stdout
