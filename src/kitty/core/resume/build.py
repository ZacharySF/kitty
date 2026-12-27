"""Draw one résumé as a PDF with Typst, and say where each part of it landed."""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import subprocess
import tempfile
from dataclasses import asdict, dataclass, fields, is_dataclass, replace
from pathlib import Path
from statistics import median

import pymupdf

from .model import Entry, Resume, Section, plain, runs
from .typst import find as find_typst

ASSETS = Path(__file__).with_name("assets")
TYPST, FONTS = ASSETS / "resume.typ", ASSETS / "fonts"
# The house look prints each entry's tools where dates usually sit; every other look prints dates on the right.
_DEFAULTS = {"house": {"dates": "none", "lead": "org"}, "academic": {"lead": "title"}}


class BuildError(RuntimeError):
    pass


class UndrawnError(BuildError):
    """Letters no available font has."""

    def __init__(self, letters: tuple[str, ...]):
        super().__init__(f"no font here can draw {' '.join(letters)}. Write a Latin spelling")
        self.letters = letters


@dataclass(frozen=True)
class Built:
    data: bytes
    pages: int
    density: float
    fill: float
    lines_over: int
    room: int  # text lines that would still fit on the last allowed page
    runts: tuple[str, ...]
    borrowed: tuple[str, ...] = ()  # letters drawn with a font from this computer


# ---- PDF ------------------------------------------------------------------------------------

def _runs(text: str) -> list[dict]:
    return [{"text": r.text, "bold": r.bold, "italic": r.italic, "url": r.url} for r in runs(text)]


def typeset(value):
    """Straight quotes become typographic ones everywhere a reader sees them; feet, inches and addresses keep theirs."""
    if isinstance(value, str):
        value = re.sub(r"(?<![\w\"])\"(?=\S)([^\"]*[^\s\d\"])\"(?!\w)", r"“\1”", value)
        return re.sub(r"(?<=[^\W\d_])'", "’", value)
    if isinstance(value, tuple):
        return tuple(map(typeset, value))
    if is_dataclass(value):
        kept = ("url", "facts", "layout", "lang", "lead", "bank", "posting", "start", "end")
        return replace(value, **{f.name: typeset(getattr(value, f.name)) for f in fields(value) if f.name not in kept})
    return value


def _entry(entry: Entry) -> dict:
    return {"title": _runs(entry.title), "org": entry.org, "location": entry.location, "dates": entry.dates,
            "tags": list(entry.tags), "url": entry.url, "note": _runs(entry.note),
            "bullets": [_runs(b.text) for b in entry.bullets], "roles": [_entry(role) for role in entry.roles]}


def _section(section: Section) -> dict:
    kind = next(k for k in ("text", "entries", "groups", "items") if getattr(section, k))
    return {"title": section.title, "kind": kind, "newpage": section.newpage, "lead": section.lead,
            "school": "education" in section.title.lower(), "text": _runs(section.text),
            "entries": [_entry(e) for e in section.entries],
            "groups": [{"label": g.label, "items": list(g.items)} for g in section.groups],
            "items": [_runs(item.text) for item in section.items]}


def _document(resume: Resume, template: str) -> dict:
    lang, _, region = resume.lang.partition("-")
    return {"name": resume.name, "headline": resume.headline, "lang": lang, "region": region or None,
            "kind": "Curriculum Vitae" if template == "academic" else "Résumé",
            "contact": [{"text": c.text, "url": c.url} for c in resume.contact],
            "sections": [_section(s) for s in resume.sections]}


def _inputs(resume: Resume, template: str, density: float) -> dict[str, str]:
    layout, defaults = resume.layout, _DEFAULTS.get(template, {})
    return {"template": template, "density": f"{density:.4f}", "page": layout.page, "accent": layout.accent,
            "dates": layout.dates or defaults.get("dates", "right"), "lead": layout.lead or defaults.get("lead", "title")}


_UNDRAWN = re.compile(r'the text `"(.+?)"` could not be displayed')


def program() -> str:
    """The Typst that draws the pages."""
    if not (found := find_typst()):
        raise BuildError("Typst isn't installed: download it in Settings > Modules, then restart rika!")
    return found


def typst(source: Path, inputs: dict[str, str] | None = None, borrow: bool = False) -> subprocess.CompletedProcess:
    """Set a source as a PDF that screen readers can follow, in the letters that come with rika!, or also this computer's (`borrow`)."""
    return subprocess.run(
        [program(), "compile", "--root", str(source.parent), "--font-path", str(FONTS), *([] if borrow else ["--ignore-system-fonts"]), "--pdf-standard", "ua-1",
         *(arg for key, value in (inputs or {}).items() for arg in ("--input", f"{key}={value}")), str(source), "-", "--format", "pdf"], capture_output=True)


def _compile(folder: Path, resume: Resume, template: str, density: float, borrow: bool = False) -> bytes:
    done = typst(folder / "resume.typ", _inputs(resume, template, density), borrow)
    if done.returncode or b"warning" in done.stderr:
        message = done.stderr.decode(errors="replace").strip()
        if letters := dict.fromkeys(_UNDRAWN.findall(message)):
            raise UndrawnError(tuple(letters))
        raise BuildError(message)
    return done.stdout


def _typst_files(resume: Resume, folder: Path, template: str, look: dict[str, str]) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    shutil.copy(TYPST, folder / "resume.typ")
    document = _document(resume, template) | {"look": look}
    (folder / "data.json").write_text(json.dumps(document, ensure_ascii=False, indent=1), encoding="utf-8")


def _running_text(resume: Resume) -> list[str]:
    parts = [part for s in resume.sections for e in s.entries for part in (e, *e.roles)]
    texts = [s.text for s in resume.sections] + [p.note for p in parts]
    items = [b for p in parts for b in p.bullets] + [i for s in resume.sections for i in s.items]
    return [plain(t) for t in texts if t] + [item.plain for item in items]


def _runts(doc, paragraphs: list[str]) -> tuple[str, ...]:
    """Last lines of one or two words: each costs a whole line and is cheap to edit away."""
    found = []
    for page in doc:
        lines = [" ".join("".join(s["text"] for s in line["spans"]).split())
                 for block in page.get_text("dict")["blocks"] for line in block.get("lines", [])]
        for above, line in zip(lines, lines[1:]):
            joined = f"{above.lstrip('• ')} {line}"
            if line and len(line.split()) <= 2 and any(p.endswith(joined) for p in paragraphs):
                found.append(line)
    return tuple(found)


def _measure(data: bytes, target: int, paragraphs: list[str]) -> tuple[int, float, int, int, tuple[str, ...]]:
    """Pages, how much of the last allowed page is used, text lines past the target, lines still free, and short last lines."""
    with pymupdf.open(stream=data, filetype="pdf") as doc:
        def lines(page):
            return [line["bbox"] for block in page.get_text("dict")["blocks"] for line in block.get("lines", [])]
        first = lines(doc[0])
        top = min(box[1] for box in first)
        page = doc[min(target, len(doc)) - 1]
        body, foot = page.rect.height - 2 * top, page.rect.height - top * 0.9  # below it stands only the page number
        bottom = max((box[3] for box in lines(page) if box[3] <= foot), default=top)
        over = sum(len({round(box[3]) for box in lines(doc[i]) if box[3] <= foot}) for i in range(target, len(doc)))
        ends = sorted({round(box[3]) for box in lines(page)})
        pitch = median(b - a for a, b in zip(ends, ends[1:])) if len(ends) > 1 else body
        return len(doc), min(1.0, (bottom - top) / body), over, max(0, int((top + body - bottom) / pitch)), _runts(doc, paragraphs)


def pdf(resume: Resume, template: str | None = None, pages: int | None = None, tidy: bool = True) -> Built:
    """The roomiest rendering within the page ceiling; at density 0 the content itself is too long.

    A spacing set in the source is used as it is, so that several versions look the same.
    `tidy` gives up a little of that room when a nearby spacing leaves fewer one- or two-word last lines.
    A last page left mostly empty is pulled back onto the page before it when tighter spacing allows.
    """
    resume = typeset(resume)
    template, ceiling, paragraphs = template or resume.layout.template, pages or resume.layout.pages, _running_text(resume)
    with tempfile.TemporaryDirectory() as name:
        folder, borrowed = Path(name), ()
        _typst_files(resume, folder, template, {})

        def attempt(density: float, target: int) -> Built:
            nonlocal borrowed
            try:
                data = _compile(folder, resume, template, density, borrow=bool(borrowed))
            except UndrawnError as error:  # a name in another script: look among the computer's own fonts
                if borrowed:
                    raise
                borrowed = error.letters
                data = _compile(folder, resume, template, density, borrow=True)
            count, fill, over, room, runts = _measure(data, target, paragraphs)
            return Built(data, count, density, fill, over, room, runts, borrowed)

        if resume.layout.spacing is not None:
            return attempt(resume.layout.spacing, ceiling)

        def fit(target: int) -> Built:
            best = attempt(1.0, target)
            if best.pages > target:
                best = attempt(0.0, target)
                if best.pages > target:
                    return best
                low, high = 0.0, 1.0
                for _ in range(6):
                    middle = (low + high) / 2
                    tried = attempt(middle, target)
                    if tried.pages <= target:
                        best, low = tried, middle
                    else:
                        high = middle
            if tidy and best.runts:
                nearby = [attempt(best.density - step, target) for step in (0.05, 0.1, 0.15, 0.2) if best.density >= step]
                best = min([best, *(built for built in nearby if built.pages == best.pages)], key=lambda built: (len(built.runts), -built.density))
            return best

        best = fit(ceiling)
        while 1 < best.pages <= ceiling and best.fill < 0.4:
            shorter = fit(best.pages - 1)
            if shorter.pages >= best.pages:
                break
            best = shorter
        return best


def mark(resume: Resume) -> str:
    """The same for two sources exactly when they print the same page."""
    said = json.dumps([_document(typeset(resume), resume.layout.template), asdict(resume.layout)], sort_keys=True)
    return hashlib.sha256(said.encode() + TYPST.read_bytes()).hexdigest()[:20]


def _parts(resume: Resume):
    """Each printed part in reading order: its key, and the words to look for."""
    yield "name", resume.name
    if resume.contact:
        yield "contact", resume.contact[0].text
    for i, section in enumerate(resume.sections):
        yield f"s{i}", section.title
        yield f"s{i}.t", plain(section.text)
        for j, entry in enumerate(section.entries):
            for key, part in ((f"s{i}.e{j}", entry), *((f"s{i}.e{j}.r{r}", role) for r, role in enumerate(entry.roles))):
                yield key, plain(part.title) or part.org
                yield from ((f"{key}.b{k}", bullet.plain) for k, bullet in enumerate(part.bullets))
        yield from ((f"s{i}.g{j}", ", ".join(group.items)) for j, group in enumerate(section.groups))  # labels can stand in a column of their own
        yield from ((f"s{i}.i{j}", item.plain) for j, item in enumerate(section.items))


def places(resume: Resume, doc) -> dict[str, dict]:
    """Where each part landed on the pages of its PDF: edges as shares of the page, rows of print, and how the last row ends."""
    words = [(number, word) for number, page in enumerate(doc) for word in page.get_text("words")]
    owner = [at for at, (_, word) in enumerate(words) for _ in re.sub(r"\s", "", word[4])]
    text = "".join(re.sub(r"\s", "", word[4]) for _, word in words).casefold()
    right, found, start = max((word[2] for _, word in words), default=1.0), {}, 0
    for key, said in _parts(typeset(resume)):
        needle = re.sub(r"\s", "", said).casefold()  # some looks print headings in capitals
        at = text.find(needle, start) if needle else -1
        if at < 0 and needle:
            at = text.find(needle)  # a look may set headings or dates in their own column
        if at < 0:
            continue
        start = max(start, at + len(needle))
        mine = [words[k] for k in dict.fromkeys(owner[at:at + len(needle)])]
        page = mine[0][0]
        here, height = [word for number, word in mine if number == page], doc[page].rect.height
        rows: list[list] = []
        for word in sorted((word for _, word in mine), key=lambda word: (round(word[3]), word[0])):
            if rows and abs(rows[-1][0][3] - word[3]) < 3:
                rows[-1].append(word)
            else:
                rows.append([word])
        left, last = min(word[0] for word in here), rows[-1]
        chars, fill = sum(len(word[4]) + 1 for word in last) - 1, (max(word[2] for word in last) - left) / max(1.0, right - left)
        found[key] = {"page": page, "left": round(left / doc[page].rect.width, 4), "top": round(min(word[1] for word in here) / height, 4), "bottom": round(max(word[3] for word in here) / height, 4),
                      "rows": len(rows), "fill": round(min(1.0, fill), 3), "chars": chars, "free": max(0, int(chars / max(fill, 0.01) * (1 - fill)))}
    return found
