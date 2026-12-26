"""The first résumé of an empty folder: read out of a file the person has, or an empty page to fill in.

Projects and jobs become shared blocks in `common.yaml`, so a copy for another field prints the same lines and a change
reaches both. Which words are a title, an employer or a place is a guess from their form; the person sees the result at once.
"""
from __future__ import annotations

import json
import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import Path

from . import check, extract, terms, written
from .check import DATE, RANGE
from .extract import BULLET, TextLine
from .model import Contact, Resume, ResumeError, load, read_date
from .source import Desk, stem

_TOLD = {"experience", "education", "projects", "leadership", "volunteer", "research", "teaching", "military", "training", "affiliations"}
_LISTED = {"skills", "languages"}
_WHOLE = {"summary", "objective"}
_BAR = re.compile(r"\s*(?:\||·|•)\s*|\s+[—–]\s+")
_PLACE = re.compile(r"(?:[A-Z][\w.'’-]*(?: [\w.'’-]+){0,3}, (?:[A-Z]{2}|[A-Z][a-z]+)(?: \d{5})?|Remote)")
_ADDRESS = re.compile(r"(?:https?://)?(?:www\.)?[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?:/\S*)?", re.I)
_MONTH = r"(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?"
_ONE_YEAR = re.compile(rf"\b({_MONTH})\s*(?:–|—|-|to)\s*({_MONTH}) (\d{{4}})\b", re.I)  # "Oct – Dec 2025"
_EXPECTED = re.compile(r"(?:\(?(?:expected|anticipated)\b:?\s*(?:graduation\b:?\s*)?)", re.I)
_DEGREE = re.compile(r"\b(?:bachelor|master|associate|doctor|diploma|certificate|minor)\b|\b(?:[BM]\.?(?:S|A|BA|Eng|Sc)|A\.?A\.?S?|Ph\.?D)\b", re.I)
_POST = re.compile(r"\b(?:engineer|intern|assistant|manager|developer|analyst|technician|tutor|teacher|mentor|lead|president|officer|member|barista|cashier|clerk|associate|specialist|coordinator"
                   r"|director|instructor|researcher|fellow|volunteer|designer|architect|consultant|nurse|driver|operator|server|captain|treasurer|secretary|host|crew|aide|worker|representative)s?\b", re.I)


@dataclass
class _Entry:
    title: str = ""
    org: str = ""
    location: str = ""
    start: str = ""
    end: str = ""
    expected: bool = False
    tags: list[str] = field(default_factory=list)
    url: str = ""
    note: str = ""
    bullets: list[str] = field(default_factory=list)


def _said(line: TextLine) -> str:
    return BULLET.sub("", line.text).strip()


def _dated(entry: _Entry, text: str) -> str:
    """Take the dates out of a heading; returns what is left of it."""
    text = _ONE_YEAR.sub(r"\1 \3 – \2 \3", text)
    if found := RANGE.search(text):
        entry.start, entry.end = read_date(found[1]) or "", read_date(found[2]) or ""
    elif found := DATE.search(text):
        entry.end = read_date(found[0]) or ""
    if not found or not (entry.start or entry.end):
        return text
    before = text[:found.start()]
    if hoped := _EXPECTED.search(before):
        entry.expected, before = True, before[:hoped.start()]
    elif re.match(r"\s*\((?:expected|anticipated)\)", text[found.end():], re.I):
        entry.expected = True
    return f"{before} | {re.sub(r'^\s*\)|\((?:expected|anticipated)\)', '', text[found.end():], flags=re.I)}"


def _entry(heads: list[str], bullets: list[str], kind: str) -> _Entry:
    entry, names = _Entry(bullets=bullets), []
    for head in heads:
        parts = [part.strip(" ,;–—-") for part in _BAR.split(_dated(entry, head))]
        for i, part in enumerate(filter(None, parts)):
            if _PLACE.fullmatch(part) and names:
                entry.location = entry.location or part
            elif _ADDRESS.fullmatch(part):
                entry.url = entry.url or part
            elif i and (", " in part or terms.called(part)) and not _DEGREE.search(part):
                entry.tags += [tag for tag in re.split(r",\s*", part) if tag]
            else:
                names.append(part)
    if len(names) == 1 and kind != "projects" and ", " in names[0]:
        names = [part.strip() for part in names[0].split(", ", 1)]
    mark = _DEGREE if kind == "education" else _POST
    if len(names) > 1 and kind != "projects" and mark.search(names[1]) and not mark.search(names[0]):
        names[:2] = names[1], names[0]
    entry.title, entry.org, entry.note = (names[0] if names else entry.url), (names[1] if len(names) > 1 else ""), " | ".join(names[2:])
    return entry


def _entries(lines: list[TextLine], kind: str) -> list[_Entry]:
    """Headings followed by their bullets. Where there are no bullets, a second date starts the next entry."""
    blocks: list[tuple[list[str], list[str]]] = [([], [])]
    for line in lines:
        heads, bullets = blocks[-1]
        if BULLET.match(line.text):
            bullets.append(_said(line))
        elif bullets or DATE.search(line.text) and any(DATE.search(head) for head in heads):
            blocks.append(([line.text], []))
        else:
            heads.append(line.text)
    return [_entry(heads, bullets, kind) for heads, bullets in blocks if heads]


def _groups(lines: list[TextLine]) -> list[tuple[str, list[str]]]:
    found: list[tuple[str, str]] = []
    edge, above = max((line.x1 for line in lines), default=0.0), None
    for line in lines:
        text, before = _said(line), above
        label, colon, rest = text.partition(":")
        above = line
        if colon and len(label.split()) <= 5:
            found.append((label.strip(), rest.strip()))
        elif found and before and (found[-1][1].endswith(",") or not found[-1][1] or edge and before.x1 > 0.85 * edge):
            found[-1] = found[-1][0], f"{found[-1][1]} {text}".strip()
        elif edge and "," not in text and len(text.split()) <= 4:
            found.append((text, ""))  # a label in a column of its own
        else:
            found.append(("Other" if found else "Skills", text))
    return [(label, items) for label, said in found if (items := [item for item in (part.strip(" .") for part in re.split(r",(?![^(]*\))|;|\s[•|·]\s", said)) if item])]


# ---- writing it down ----------------------------------------------------------------------------------

def _quoted(text: str) -> str:
    return json.dumps(text, ensure_ascii=False)


def _row(items: Iterable[str]) -> str:
    return f"[{', '.join(map(_quoted, items))}]"


def _fields(entry: _Entry) -> list[str]:
    rows = [f"title: {_quoted(entry.title)}"]
    rows += [f"{key}: {_quoted(value)}" for key in ("org", "location", "url", "note") if (value := getattr(entry, key))]
    rows += [f"{key}: {value}" for key in ("start", "end") if (value := getattr(entry, key))]
    return rows + ["expected: true"] * entry.expected + [f"tags: {_row(entry.tags)}"] * bool(entry.tags)


def _write(folder: Path, title: str, name: str, contact: list[str], sections: list[tuple[str, str, object]]) -> str:
    """`common.yaml` with everything a copy should share, and the first version, which picks from it."""
    version = f"{stem(title)}.yaml"
    if any(folder.glob("*.yaml")):
        raise ResumeError(f"{folder} already has résumé files; duplicate one of them instead")
    shared, prints, taken = [], [], {"education", "experience"}

    def block(entry: _Entry) -> str:
        words = "_".join(re.findall(r"[a-z0-9]+", entry.title.lower())[:3]) or "entry"
        key = next(key for n in range(1, 999) if (key := words if n == 1 else f"{words}_{n}") not in taken)
        taken.add(key)
        shared.extend([f"  {key}:", *(f"    {row}" for row in _fields(entry)), "    lines:", *(f"      line_{n}: {_quoted(text)}" for n, text in enumerate(entry.bullets, 1))])
        return key

    for kind, heading, held in sections:
        if kind in _WHOLE:
            prints += [f"  - title: {_quoted(heading)}", f"    text: {_quoted(held)}"]
        elif kind in _LISTED:
            prints += [f"  - title: {_quoted(heading)}", "    groups:", *(f"      - {{label: {_quoted(label)}, items: {_row(items)}}}" for label, items in held)]
        elif held and isinstance(held[0], str):
            prints += [f"  - title: {_quoted(heading)}", "    items:", *(f"      - {_quoted(text)}" for text in held)]
        else:
            rows = [f"      - {{use: {block(entry)}}}" if entry.bullets else f"      - {{{', '.join(_fields(entry))}}}" for entry in held]
            if kind in taken and f"  {kind}:" not in shared:  # the same in every copy; projects are chosen for each
                shared += [f"  {kind}:", f"    title: {_quoted(heading)}", "    entries:", *rows]
                prints.append(f"  - use: {kind}")
            else:
                prints += [f"  - title: {_quoted(heading)}", "    entries:", *rows]
    person = written.stem(Resume(name, tuple(Contact(item, None) for item in contact), ())).removesuffix("_Resume")
    common = ["# What all resumes share: a line changed here changes in every resume that prints it.", f"name: {_quoted(name)}", f"contact: {_row(contact)}",
              f"save_as: {_quoted(f'../{person}_{{version}}_Resume')}", "layout: {template: classic}", *(["shared:", *shared] if shared else [])]
    folder.mkdir(parents=True, exist_ok=True)
    made = {"common.yaml": common, version: ["base: common.yaml", "sections:", *prints]}
    try:
        for file, rows in made.items():
            (folder / file).write_text("\n".join(rows) + "\n", encoding="utf-8")
        load(folder / version)
        Desk(folder)
    except BaseException:
        for file in made:
            (folder / file).unlink(missing_ok=True)
        raise
    return version


def imported(folder: Path, name: str, data: bytes, title: str) -> str:
    """The person's own résumé, taken apart into sections, projects, jobs and lines; returns the new version."""
    doc = check.readable(extract.read(name, data))
    if not doc.lines:
        raise ResumeError(f"{name}: has nothing to read in it; a scan has to be typed or saved as text first")
    seen, sections = check.view(doc), []
    for section in seen.sections:
        lines = section.lines
        if not lines:
            continue
        if section.kind in _WHOLE:
            held: object = " ".join(_said(line) for line in lines)
        elif section.kind in _LISTED:
            held = _groups(lines)
        elif section.kind in _TOLD or section.kind == "unknown" and any(RANGE.search(line.text) for line in lines):
            held = _entries(lines, section.kind) or [_said(line) for line in lines]
        else:
            held = [_said(line) for line in lines]
        if held:
            heading = section.title.title() if section.title.isupper() else section.title
            sections.append((section.kind, heading, held))
    if not sections:
        raise ResumeError(f"{name}: has no section I recognise, such as Education, Experience or Skills")
    contact = [part for line in seen.preface if line.text != seen.name for part in map(str.strip, _BAR.split(line.text)) if part]
    return _write(folder, title, seen.name or "Your Name", contact, sections)


def blank(folder: Path, name: str, title: str) -> str:
    """An empty page with one of everything to click on."""
    return _write(folder, title, name.strip() or "Your Name", ["[City, ST]", "[phone]", "[email]"], [
        ("education", "Education", [_Entry("[Your degree]", "[Your school]")]),
        ("experience", "Experience", [_Entry("[Your role]", "[Company]", bullets=["[What you did, with what, and what came of it]"])]),
        ("projects", "Projects", [_Entry("[Your project]", bullets=["[What it is, what was hard, and how you know it works]"])]),
        ("skills", "Skills", [("Languages", ["[skill]"]), ("Tools", ["[tool]"])])])
