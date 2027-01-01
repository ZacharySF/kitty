"""The résumés of one folder, open for work: everything the page and Rika can ask for. Answers are plain data.

Reading and changing files happens under one lock and is quick. Drawing a page takes a quarter of a second, so
`page` and what builds on it read the files under the lock and run Typst outside it: typing never waits for a drawing.
"""
from __future__ import annotations

import json
import re
import secrets
import threading
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from statistics import median

import pymupdf

from . import bank as facts
from . import build, certificates, check, claims, extract, lint, match, model, roles, terms, written
from .finding import Finding, order
from .model import ResumeError, plain
from .source import Desk, add_fact

LISTS = "recruiter-roles.json"
_TIMES, _OFFICE, _SANS, _SERIF = (("texgyretermes-regular.otf", "texgyretermes-bold.otf", "texgyretermes-italic.otf"), ("word/Carlito-Regular.ttf", "word/Carlito-Bold.ttf", "word/Carlito-Italic.ttf"),
                                  ("SourceSans3-Regular.otf", "SourceSans3-Bold.otf", "SourceSans3-It.otf"), ("SourceSerif4-Regular.otf", "SourceSerif4-Bold.otf", "SourceSerif4-It.otf"))
_HAND = {"house": _TIMES, "office": _OFFICE, **dict.fromkeys(("modern", "executive", "plain"), _SANS)}  # plain, bold and italic, to write with on the page
_FACES = {re.sub(r"[^a-z0-9]", "", path.stem.lower()): path.relative_to(build.FONTS).as_posix() for path in sorted(build.FONTS.rglob("*.?tf"))}
PAPERS = frozenset(_FACES.values())  # what the pages are set in
_IDEAS, _PAST, _SNAPSHOTS = ".suggestions.json", ".history", 80
_SCENES = {  # what on a page answers a trait that recruiters ask interns for
    "Working with others": re.compile(r"\b(?:work(?:ed|ing)?|met|pair(?:ed)?) (?:\w+ )?with\b|\b(?:taught|coached|helped|mentored) |\bothers\b|\bteam", re.I),
    "Taking direction and criticism": re.compile(
        r"\bfeedback\b|\bcritici[sz]|\breviewed (?:my|by)\b|\bwho (?:checked|reviewed|corrected)\b|\bmet (?:weekly|daily|every)\b|\bcode review", re.I),
}


@dataclass(frozen=True)
class Drawing:
    mark: str
    data: bytes
    view: dict

    def pictures(self) -> list[str]:
        """Each page as an SVG."""
        with pymupdf.open(stream=self.data, filetype="pdf") as doc:
            return [sheet.get_svg_image(text_as_path=True) for sheet in doc]


def titled(version: str) -> str:
    return Path(version).stem.replace("_", " ")


def _lines(view: dict) -> Iterator[dict]:
    for section in view["sections"]:
        yield from section["items"]
        for entry in section["entries"]:
            for part in (entry, *entry["roles"]):
                yield from part["lines"]


def _number(view: dict) -> None:
    """Give every printed part the key its place on the page is known by."""
    for i, section in enumerate(view["sections"]):
        section["key"] = f"s{i}"
        for item in section["items"]:
            item["key"] = None
        for j, item in enumerate(item for item in section["items"] if item["text"].strip()):  # an empty one is not printed
            item["key"] = f"s{i}.i{j}"
        for j, group in enumerate(section["groups"]):
            group["key"] = f"s{i}.g{j}"
        for j, entry in enumerate(section["entries"]):
            for key, part in ((f"s{i}.e{j}", entry), *((f"s{i}.e{j}.r{r}", role) for r, role in enumerate(entry["roles"]))):
                part["key"], at = key, 0
                for line in part["lines"]:
                    line["key"] = f"{key}.b{at}" if line["on"] and line["text"].strip() else None
                    at += line["key"] is not None


def _dates(view: dict, resume: model.Resume) -> None:
    """Say of every project, job and school how its dates read on the page."""
    for section, printed in zip(view["sections"], resume.sections):
        for entry, whole in zip(section["entries"], printed.entries):
            entry["dates"] = whole.dates
            for role, one in zip(entry["roles"], whole.roles):
                role["dates"] = one.dates


def _face(name: str) -> str | None:
    """The file of a typeface by what a PDF calls it, which cuts a long name short; None for one that came with Typst."""
    said = re.sub(r"[^a-z0-9]", "", name.lower())
    return _FACES.get(said) or _FACES.get(f"{said}regular") or next((file for stem, file in _FACES.items() if len(said) > 20 and stem.startswith(said)), None)


def _spans(page) -> list[list]:
    """Each word with its box and font, in points: the page is shown and its reading simulated from them."""
    found = []
    for block in page.get_text("rawdict")["blocks"]:
        for span in (span for line in block.get("lines", []) for span in line["spans"]):
            text = "".join(char["c"] for char in span["chars"])
            for word in re.finditer(r"\S+", text):
                first, last = span["chars"][word.start()], span["chars"][word.end() - 1]
                found.append([word[0], round(first["bbox"][0], 2), round(span["origin"][1] - span["size"] * 0.8, 2),
                              round(last["bbox"][2] - first["bbox"][0], 2), round(span["size"], 2), span["font"]])
    return found


def _draw(resume: model.Resume, mark: str) -> Drawing:
    made = build.pdf(resume)
    with pymupdf.open(stream=made.data, filetype="pdf") as doc:
        first, boxes = doc[0], doc[0].get_text("words")
        width, height = first.rect.width, first.rect.height
        top, end = min(word[1] for word in boxes), max(word[3] for word in boxes)
        spans, ends = [_spans(sheet) for sheet in doc], sorted({round(word[3], 1) for word in boxes})
        sizes = [span[4] for sheet in spans for span in sheet]
        view = {
            "mark": mark, "pages": len(doc), "allowed": resume.layout.pages, "size": [width, height], "ratio": width / height,
            "look": resume.layout.template, "faces": {name: _face(name) for name in sorted({span[5] for sheet in spans for span in sheet})},
            "hand": _HAND.get(resume.layout.template, _SERIF), "type": max(set(sizes), key=sizes.count),
            "margin": min(span[1] for sheet in spans for span in sheet),  # as wide at the right, where the lines end
            "rules": [[[round(edge, 2) for edge in (line["rect"].x0, line["rect"].y0, line["rect"].x1, line.get("width") or 0.5)] for line in sheet.get_drawings() if line["rect"].width > 20] for sheet in doc],
            "pitch": round(median([b - a for a, b in zip(ends, ends[1:]) if b - a > 6] or [14]), 2),
            "right": round(max(word[2] for word in boxes) / width, 4), "end": round(end / height, 4), "limit": round(1 - top / height, 4),
            "fits": made.pages <= resume.layout.pages, "over": made.lines_over, "room": made.room, "places": build.places(resume, doc), "spans": spans,
        }
    return Drawing(mark, made.data, view)


class Studio:
    def __init__(self, folder: str | Path, lists: Path | None = None):
        self.desk, self.lock = Desk(folder), threading.RLock()
        self.folder = self.desk.folder
        self._lists = (self.folder / LISTS, *([lists] if lists else []))
        self._drawn: dict[str, Drawing] = {}
        self._drawing = threading.Lock()  # one Typst at a time
        self._began = False  # the state before the first change is kept once
        self._seen = self._beside()

    # ---- what changed outside -----------------------------------------------------------------------

    def _beside(self) -> tuple[int, ...]:
        """When the files next to the sources last changed: the suggestions and the facts."""
        named = {found[1] for text in self.desk.texts.values() if (found := re.search(r"^bank:\s*(\S+)", text, re.M))}
        return tuple(path.stat().st_mtime_ns if path.exists() else 0 for path in (self.folder / _IDEAS, *(self.folder / name for name in sorted(named))))

    def news(self) -> list[str] | None:
        """The source files another program changed since the last look; an empty list when only the facts or suggestions did, None for nothing."""
        with self.lock:
            changed, seen = self.desk.reload(), self._beside()
            beside, self._seen = seen != self._seen, seen
            return sorted(changed) if changed or beside else None

    # ---- reading --------------------------------------------------------------------------------------

    def bank(self, resume: model.Resume) -> facts.Bank | None:
        path = self.folder / resume.bank if resume.bank else None
        return facts.load(path) if path and path.exists() else None

    def _saved(self, version: str, mark: str) -> bool:
        path = written.target(self.folder / version, self.desk.load(version))
        return written.made_from(path.with_name(path.name + ".pdf")) == mark

    def finished(self, version: str) -> Path:
        """Where this version's PDF goes."""
        with self.lock:
            path = written.target(self.folder / version, self.desk.load(version))
        return path.with_name(path.name + ".pdf")

    def card(self, version: str) -> dict:
        """What the list of résumés shows."""
        card = {"id": version, "title": titled(version), "about": "", "saved": False, "problem": ""}
        try:
            resume = self.desk.load(version)
            card["about"], card["saved"] = resume.about, self._saved(version, build.mark(resume))
        except ResumeError as error:
            card["problem"] = str(error)
        return card

    def lists(self) -> tuple[roles.Role, ...]:
        return next((found for path in self._lists if (found := roles.read(path))), ())

    def start(self) -> dict:
        with self.lock:
            self.desk.reload()
            return {"folder": str(self.folder), "versions": [self.card(version) for version in self.desk.versions], "looks": list(model.TEMPLATES),
                    "roles": [role.role for role in self.lists()]}

    def drawing(self, version: str) -> Drawing:
        with self.lock:
            resume = self.desk.load(version)
        mark = build.mark(resume)
        with self._drawing:
            drawn = self._drawn.get(version)
            if drawn is None or drawn.mark != mark:
                drawn = self._drawn[version] = _draw(resume, mark)
            return drawn

    def page(self, version: str) -> dict:
        return self.drawing(version).view

    def status(self, version: str) -> dict:
        page = self.page(version)
        with self.lock:
            return {"id": version, **{key: page[key] for key in ("room", "over", "fits")}, "saved": self._saved(version, page["mark"])}

    def open(self, version: str) -> dict:
        with self.lock:
            resume, view = self.desk.load(version), self.desk.view(version)
            _number(view)
            _dates(view, resume)
            known, ideas = self.bank(resume), self._ideas()
            entries = known.entries if known else {}
            for line in _lines(view):
                named = [(fact, *fact.partition(".")[::2]) for fact in line["from"]]
                line["facts"] = [{"id": fact, "text": entries[entry].facts[name].text, "source": entries[entry].facts[name].source}
                                 for fact, entry, name in named if entry in entries and name in entries[entry].facts]
                line["ideas"] = [idea for idea in ideas if idea["at"] == line["at"]]
            for entry in (entry for section in view["sections"] for entry in section["entries"]):
                used = {fact for line in entry["lines"] for fact in line["from"]}
                about = sorted({fact.partition(".")[0] for fact in used} & entries.keys())
                entry["spare"] = [{"id": f"{key}.{name}", "text": fact.text} for key in about for name, fact in entries[key].facts.items()
                                  if f"{key}.{name}" not in used and name != "limits" and not fact.confidential]
                entry["careful"] = " ".join(entries[key].facts["limits"].text for key in about if "limits" in entries[key].facts)
            layout, mark = resume.layout, build.mark(resume)
            doc = view | {"name": resume.name, "headline": resume.headline, "about": resume.about, "title": titled(version), "blocks": self._blocks(version),
                          "look": {"template": layout.template, "spacing": layout.spacing, "dates": str(view["layout"].get("dates") or "")}}
            return {"doc": doc, "mark": mark, "undo": self.desk.can_undo, "redo": self.desk.can_redo, "saved": self._saved(version, mark)}

    def _blocks(self, version: str) -> list[dict]:
        """Shared projects and jobs this version could take in, each with the section some version prints it in."""
        home = self.desk.base(version)
        shared = self.desk._tree(home).get("shared", {}) if home else {}
        stands = self.desk.stands()
        return [{"name": name, "title": str(block.get("title", name)), "section": stands.get(name, "")} for name, block in shared.items() if "lines" in block]

    def _found(self, resume: model.Resume) -> list[tuple[str | None, Finding]]:
        """Claims against the facts, and wording, each with the key of the part it is about."""
        known, keys = self.bank(resume), {}
        found = [*([*claims.check(resume, known), *certificates.check(resume, known)] if known else []), *lint.findings(lint.from_resume(resume), known=" ".join(known.said) if known else "")]
        for i, section in enumerate(resume.sections):
            keys[section.title] = f"s{i}"
            for j, entry in enumerate(section.entries):
                for key, part in ((f"s{i}.e{j}", entry), *((f"s{i}.e{j}.r{r}", role) for r, role in enumerate(entry.roles))):
                    named = f"{section.title} › {plain(part.title) or part.org}"
                    keys |= {named: key, f"{named} › note": key} | {f"{named} › bullet {k}": f"{key}.b{k - 1}" for k in range(1, len(part.bullets) + 1)}
            keys |= {f"{section.title} › {group.label}": f"s{i}.g{j}" for j, group in enumerate(section.groups)}
            keys |= {f"{section.title} › item {j}": f"s{i}.i{j - 1}" for j in range(1, len(section.items) + 1)}
        return [(keys.get(f.where), f) for f in order(found)]

    def checks(self, version: str) -> dict:
        with self.lock:
            resume = self.desk.load(version)
        return {"mark": build.mark(resume), "found": [{"rule": f.rule, "level": f.level, "where": f.where, "message": f.message, "key": key} for key, f in self._found(resume)]}

    def reads(self, version: str) -> dict:
        """What an application form takes from the finished page."""
        doc = extract.read_pdf(self.drawing(version).data)
        seen = check.view(doc)
        return {"fields": {"name": seen.name, "email": seen.email, "phone": seen.phone, "links": list(seen.links), "sections": [section.title for section in seen.sections]},
                "found": [{"rule": f.rule, "level": f.level, "message": f.message} for f in order(check.findings(doc))], "text": "\n".join(line.text for line in doc.lines)}

    def match(self, version: str, posting: str, company: str = "") -> dict:
        """A posting as a checklist: what the page shows, only lists, could show from the facts, or cannot show; `said` is how the page writes it."""
        with self.lock:
            resume = self.desk.load(version)
        sheet, printed = match.compare(posting, match.Page.of(resume), self.bank(resume), company), [text for _, text in model.texts(resume)]
        return {"lines": [{"text": line.text, "want": want, "terms": [{"name": term.name, "state": term.state, "where": term.where, "said": terms.spelled(term.name, printed) if term.state in ("shown", "listed", "either") else []} for term in line.terms]}
                          for want, part in (("must", sheet.must), ("preferred", sheet.preferred), ("other", sheet.other)) for line in part.lines],
                "eligibility": list(dict.fromkeys(text for _, text in sheet.eligibility))}

    def facts(self, version: str) -> dict:
        """What the person did that a line may say, each with the project, job or school it is about; a tool as its name."""
        with self.lock:
            known = self.bank(self.desk.load(version))
        found = []
        for key, record in known.entries.items() if known else ():
            true = [(f"{key}.{name}", fact.text, fact.status) for name, fact in record.facts.items() if name != "limits" and not fact.confidential]
            true += [(key, tool, "") for tool in record.tools]
            found += [{"id": name, "about": record.what, "text": text} for name, text, status in true
                      if (status or record.status) not in ("planned", "design") and not certificates.named(f"{record.what} {text}")]
        return {"facts": found}

    def asks(self, version: str, name: str) -> dict:
        """One recruiter's list for a role, held against the page."""
        role = roles.find(name, self.lists())
        if role is None:
            raise ResumeError(f"there is no list for '{name}'")
        with self.lock:
            resume = self.desk.load(version)
        page, known = match.Page.of(resume), self.bank(resume)
        said = [statement.text for statement in page.content.statements]
        schooled = any("education" in section.title.lower() for section in resume.sections)

        def term(ask: roles.Ask, name: str) -> dict:
            if name == roles.DEGREE:
                return {"name": name, "state": "shown" if schooled else "gap", "where": ""}
            if ask.kind == "trait" or name in _SCENES:
                scene = next((text for text in said if name in _SCENES and _SCENES[name].search(text)), "")
                return {"name": name, "state": "shown" if scene else "unsaid", "where": scene}
            if name in (roles.LANGUAGE, roles.INDUSTRY):
                return {"name": name, "state": "read", "where": ""}
            found = match.stands(name, page, known)
            return {"name": name, "state": found.state, "where": found.where}

        return {"role": role.role, "url": role.latest.url, "date": role.latest.date,
                "lines": [{"text": ask.text, "terms": [term(ask, name) for name in ask.terms]} for ask in roles.asks(role)]}

    # ---- changing -------------------------------------------------------------------------------------

    def _after(self, version: str, reached: list[str]) -> dict:
        return self.open(version) | {"reached": [other for other in dict.fromkeys(reached) if other != version]}

    def _begin(self) -> None:
        if not self._began:
            self._snapshot("Start of session")
            self._began = True

    def do(self, version: str, step: dict | list[dict]) -> dict:
        with self.lock:
            self._begin()
            return self._after(version, self.desk.do(step))

    def undo(self, version: str) -> dict:
        with self.lock:
            return self._after(version, self.desk.undo())

    def redo(self, version: str) -> dict:
        with self.lock:
            return self._after(version, self.desk.redo())

    def copy(self, version: str, title: str, about: str = "") -> str:
        """A new version that starts as a copy of another; returns its id."""
        with self.lock:
            made = self.desk.copy(version, title)
            if about:
                self.desk.do({"do": "set", "at": [made, "about"], "value": about})
            return made

    def remove(self, version: str) -> None:
        """Take a version away. Its PDFs stay, and undo brings it back."""
        with self.lock:
            self._begin()
            self.desk.remove(version)

    def confirm(self, version: str, key: str, role: str) -> dict:
        """The person says this line is true: record it as a fact and let the line rest on it."""
        with self.lock:
            view, resume = self.desk.view(version), self.desk.load(version)
            _number(view)
            line = next((found for found in _lines(view) if found.get("key") == key), None)
            if line is None or not resume.bank:
                raise ResumeError("there is no line here, or no fact file to add it to")
            section, part, *role_at = (int(number) for number in re.findall(r"\d+", key.rpartition(".b")[0]))
            whole = resume.sections[section].entries[part]
            entry = line["from"][0].partition(".")[0] if line["from"] else (
                claims.home(whole.roles[role_at[0]] if role_at else whole, whole.org, known) if (known := self.bank(resume)) else "")
            self._begin()
            name = add_fact(self.folder / resume.bank, entry, plain(line["text"]), role, f"said {date.today().isoformat()}, in rika!")
            if line["at"] != line["whole"]:
                self.desk.do({"do": "set", "at": [*line["whole"], "from"], "value": [*line["from"], f"{entry}.{name}"]})
            else:
                self.desk.do({"do": "set", "at": line["whole"], "value": {"text": line["text"], "from": [f"{entry}.{name}"]}})
            self._seen = self._beside()
            return self._after(version, [])

    def save(self, versions: list[str]) -> list[dict]:
        """Write the PDFs, where the source says they go. One that names a certificate without a link to prove it is not written, nor the others with it."""
        with self.lock:
            for version in versions:
                resume = self.desk.load(version)
                if (known := self.bank(resume)) and (lacks := certificates.check(resume, known)):
                    raise ResumeError(f"{titled(version)} is not exported: {lacks[0].message}")
        drawn = {version: self.drawing(version) for version in versions}
        with self.lock:
            paths = {version: self.finished(version) for version in versions}
            for path in paths.values():
                path.parent.mkdir(parents=True, exist_ok=True)
                written.guard(path.parent, [path])
            for version, path in paths.items():
                path.write_bytes(drawn[version].data)
                written.remember(path.parent, [path], drawn[version].mark)
            self._snapshot("Exported " + ", ".join(titled(version) for version in versions))
            self._began = True
        return [{"id": version, "path": str(path), "fits": drawn[version].view["fits"]} for version, path in paths.items()]

    # ---- wordings somebody proposed ---------------------------------------------------------------------

    def _ideas(self) -> list[dict]:
        try:
            return json.loads((self.folder / _IDEAS).read_text(encoding="utf-8"))
        except (FileNotFoundError, ValueError):
            return []

    def _keep_ideas(self, ideas: list[dict]) -> None:
        (self.folder / _IDEAS).write_text(json.dumps(ideas, ensure_ascii=False, indent=1), encoding="utf-8")
        self._seen = self._beside()

    def suggest(self, version: str, key: str, text: str, why: str = "") -> dict:
        """Leave a new wording beside a printed line for the person to use or dismiss. One that claims what no fact supports is refused."""
        text = " ".join(text.split())
        with self.lock:
            view = self.desk.view(version)
            _number(view)
            old = next((found for found in _lines(view) if found.get("key") == key), None)
            if old is None:
                raise ResumeError(f"{titled(version)} prints no line {key}")
            resume, tried = self.desk.load(version), self.desk.tried({"do": "set", "at": old["at"], "value": text}, version)
            before = {f.message for where, f in self._found(resume) if where == key}
            unbacked = [f.message for where, f in self._found(tried) if where == key and f.level == "error" and f.message not in before]
            if not self.bank(resume):
                unbacked += [f.message for f in claims.beyond(text, resume)]
            if unbacked:
                raise ResumeError(f"no fact supports this wording: {'; '.join(unbacked)}")
            idea = {"id": secrets.token_hex(4), "at": old["at"], "old": old["text"], "text": text, "why": why}
            self._keep_ideas([*(other for other in self._ideas() if other["at"] != idea["at"]), idea])
            return idea

    def answer(self, version: str, idea: str, yes: bool) -> tuple[dict, dict]:
        """Use a suggestion or dismiss it; returns it, and the résumé after it."""
        with self.lock:
            ideas = self._ideas()
            chosen = next((other for other in ideas if other["id"] == idea), None)
            if chosen is None:
                raise ResumeError("that suggestion is gone")
            if yes:
                self._begin()
            reached = self.desk.do({"do": "set", "at": chosen["at"], "value": chosen["text"]}) if yes else []
            self._keep_ideas([other for other in ideas if other is not chosen])
            return chosen, self._after(version, reached)

    # ---- history --------------------------------------------------------------------------------------

    def _snapshot(self, label: str) -> None:
        """Keep a copy of every source file, unless nothing changed since the last one."""
        home, kept = self.folder / _PAST, self._kept()
        texts = {name: self.desk.texts[name] for name in self.desk.texts if self.desk.affected(name)}
        if kept and json.loads(kept[0].read_text(encoding="utf-8"))["texts"] == texts:
            return
        home.mkdir(exist_ok=True)
        when = datetime.now()
        (home / f"{when:%Y%m%d-%H%M%S-%f}.json").write_text(
            json.dumps({"when": when.isoformat(timespec="seconds"), "label": label, "texts": texts}, ensure_ascii=False), encoding="utf-8")
        for old in kept[_SNAPSHOTS - 1:]:
            old.unlink()

    def _kept(self) -> list[Path]:
        return sorted((self.folder / _PAST).glob("*.json"), reverse=True)

    def history(self) -> dict:
        with self.lock:
            past = []
            for path in self._kept():
                kept = json.loads(path.read_text(encoding="utf-8"))
                lines = sum(len(set(text.splitlines()) ^ set(self.desk.texts.get(name, "").splitlines())) for name, text in kept["texts"].items())
                past.append({"id": path.stem, "when": kept["when"], "label": kept["label"], "lines": (lines + 1) // 2})
            return {"past": past}

    def restore(self, version: str, moment: str) -> dict:
        with self.lock:
            path = next((path for path in self._kept() if path.stem == moment), None)
            if path is None:
                raise ResumeError("that moment is no longer kept")
            return self._after(version, self.desk.restore(json.loads(path.read_text(encoding="utf-8"))["texts"]))
