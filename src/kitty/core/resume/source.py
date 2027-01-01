"""Edit a résumé's source files and leave every character that did not change as its author typed it."""
from __future__ import annotations

import io
import os
import re
import tempfile
from pathlib import Path

from ruamel.yaml import YAML
from ruamel.yaml.comments import CommentedMap, CommentedSeq
from ruamel.yaml.error import YAMLError
from ruamel.yaml.scalarstring import DoubleQuotedScalarString, SingleQuotedScalarString
from ruamel.yaml.util import load_yaml_guess_indent

from . import model
from .model import ResumeError

FIELDS = ("title", "org", "location", "start", "end", "expected", "tags", "url", "note")
_KEPT = 200  # steps that can be undone


def stem(title: str) -> str:
    """The file name for a résumé of this title, without its ending."""
    made = "_".join(re.findall(r"[^\W_]+", title))
    if not made:
        raise ResumeError("give the résumé a name with letters in it")
    return made


class Conflict(ResumeError):
    """A file changed on disk since it was read; nothing was written, and the newer text has been read."""


def _reader(text: str) -> YAML:
    made = YAML()
    made.preserve_quotes, made.width, made.brace_single_entry_mapping_in_flow_sequence = True, 10**9, True
    try:
        _, indent, offset = load_yaml_guess_indent(text)
    except YAMLError:
        indent, offset = None, None
    made.indent(mapping=2, sequence=indent or 4, offset=2 if offset is None else offset)
    return made


def _like(old, new):
    """A new value in the clothes of the one it replaces: its quotes, its brackets."""
    if isinstance(new, dict):
        made = CommentedMap({key: _like(old.get(key) if isinstance(old, dict) else None, value) for key, value in new.items()})
        made.fa.set_flow_style()
        return made
    if isinstance(new, list):
        made = CommentedSeq([_like(old[i] if isinstance(old, list) and i < len(old) else "", value) for i, value in enumerate(new)])
        if not isinstance(old, CommentedSeq) or old.fa.flow_style() is not False:
            made.fa.set_flow_style()
        return made
    text = " ".join(str(new).split())
    if isinstance(old, (DoubleQuotedScalarString, SingleQuotedScalarString)):
        return type(old)(text)
    return DoubleQuotedScalarString(text) if old is None and not re.fullmatch(r"[A-Za-z_][\w.-]*", text) else text  # names stay plain


def _apply(tree, step: dict) -> None:
    """One change, at an address of keys and positions: set, move, insert or remove."""
    *way, last = step["at"][1:]
    node = tree
    for key in way:
        if key == "layout" and key not in node:
            node[key] = CommentedMap()
        node = node[key]
    if step["do"] == "set":
        node[last] = _like(node.get(last) if isinstance(node, dict) else node[last], step["value"])
    elif step["do"] == "remove":
        del node[last]
    elif step["do"] == "insert":
        if isinstance(node, dict) and last not in node:
            node[last] = CommentedSeq()
        if isinstance(node[last], dict):  # shared lines have names instead of positions
            node[last][step["index"]] = _like(None, step["value"])
        else:
            node[last].insert(step["index"], _like(None, step["value"]))
    elif step["do"] == "move":
        row, start, to = node[last], step["from"], step["to"]
        comment, item = row.ca.items.get(start), row[start]
        del row[start]
        row.insert(to, item)
        if comment:
            row.ca.items[to] = comment
    else:
        raise ResumeError(f"no such change: {step['do']}")


def _replace(path: Path, text: str) -> None:
    """All of the new file or all of the old one, never half."""
    handle, draft = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with open(handle, "w", encoding="utf-8") as file:
            file.write(text)
        os.chmod(draft, path.stat().st_mode if path.exists() else 0o644)
        os.replace(draft, path)
    except BaseException:
        Path(draft).unlink(missing_ok=True)
        raise


def add_fact(bank: Path, entry: str, text: str, role: str, source: str) -> str:
    """Record something the person confirmed under one entry of the fact bank; returns the new fact's name."""
    said = model.read_text(bank)
    reader = _reader(said)
    tree = reader.load(said)
    if entry not in tree["entries"]:
        raise ResumeError(f"your facts have no entry for this heading ('{entry}'), so there is nothing to add it to")
    record = tree["entries"][entry]
    if not record.get("facts"):
        record["facts"] = CommentedMap()
    name = next(name for name in (f"said_{n}" for n in range(1, 1000)) if name not in record["facts"])
    fact = CommentedMap({"fact": DoubleQuotedScalarString(text), "role": role, "source": DoubleQuotedScalarString(source)})
    fact.fa.set_flow_style()
    record["facts"][name] = fact
    out = io.StringIO()
    reader.dump(tree, out)
    _replace(bank, out.getvalue())
    return name


class Desk:
    """The résumés of one folder and the files they share, open for editing.

    Every step is tried in memory first, written at once when each résumé it reaches still reads well, and kept for undo.
    """

    def __init__(self, folder: str | Path):
        self.folder = Path(folder).resolve()
        self.texts: dict[str, str] = {}  # file name → its text as last read or written here
        self._trees: dict[str, tuple[str, object, YAML]] = {}
        self._past: list[tuple[dict[str, str], tuple | None]] = []  # the texts before a step, and where it was typed
        self._future: list[dict[str, str]] = []
        self.reload()

    # ---- files --------------------------------------------------------------------------------------

    def _on_disk(self) -> dict[str, str]:
        """Every source file. One that is empty now is still being written by another program, so its last text stands."""
        return {path.name: model.read_text(path) or self.texts.get(path.name, "") for path in sorted(self.folder.glob("*.yaml"))}

    def reload(self) -> set[str]:
        """Take in what changed on disk; returns the names of those files."""
        now = self._on_disk()
        changed = {name for name in now.keys() | self.texts.keys() if now.get(name) != self.texts.get(name)}
        if changed:
            self.texts, self._past, self._future = now, [], []
        return changed

    def _tree(self, name: str):
        text = self.texts[name]
        if name not in self._trees or self._trees[name][0] != text:
            reader = _reader(text)
            try:
                self._trees[name] = (text, reader.load(text), reader)
            except YAMLError as error:
                raise ResumeError(f"{name}: {getattr(error, 'problem', None) or 'not valid YAML'}") from None
        return self._trees[name][1]

    def _is_version(self, name: str) -> bool:
        return bool(re.search(r"^sections:", self.texts[name], re.M))

    @property
    def versions(self) -> list[str]:
        return [name for name in self.texts if self._is_version(name)]

    def base(self, version: str) -> str:
        return (named := re.search(r"^base:\s*(\S+)", self.texts[version], re.M)) and named[1] or ""

    def affected(self, name: str) -> list[str]:
        """The versions that read this file."""
        return [version for version in self.versions if name in (version, self.base(version))]

    def load(self, version: str, texts: dict[str, str] | None = None) -> model.Resume:
        if version not in self.texts:
            raise ResumeError(f"{version}: no longer there")
        try:
            return model.load(self.folder / version, {self.folder / name: text for name, text in (texts or self.texts).items()})
        except ResumeError as error:
            raise ResumeError(str(error).replace(f"{self.folder}{os.sep}", "")) from None  # these files are known by their names

    # ---- changes ------------------------------------------------------------------------------------

    def _carried_out(self, steps: list[dict]) -> tuple[dict[str, str], dict]:
        """The files as they would read after these steps, and the trees they were written from."""
        names = list(dict.fromkeys(one["at"][0] for one in steps))
        for name in names:
            if name not in self.texts or not self.affected(name):
                raise ResumeError(f"{name}: not a file of these résumés")
        open_ = {name: (self._tree(name), self._trees.pop(name)[2]) for name in names}  # these trees are about to change, so they no longer stand for the texts
        for one in steps:
            try:
                _apply(open_[one["at"][0]][0], one)
            except (KeyError, IndexError, TypeError, AttributeError):
                raise ResumeError(f"{one['at'][0]}: that part is no longer there; the page shows the newest text") from None
        new = {}
        for name, (tree, reader) in open_.items():
            out = io.StringIO()
            reader.dump(tree, out)
            new[name] = out.getvalue()
        return new, open_

    def do(self, step: dict | list[dict]) -> list[str]:
        """Carry out one step, or several that belong together, and return the versions they may have changed."""
        new, open_ = self._carried_out(step if isinstance(step, list) else [step])
        self._write(new, step if isinstance(step, dict) else {"do": "several", "at": [one["at"] for one in step], "typed": step[0].get("typed")})
        self._trees |= {name: (self.texts[name], tree, reader) for name, (tree, reader) in open_.items()}
        return list(dict.fromkeys(version for name in new for version in self.affected(name)))

    def tried(self, step: dict, version: str) -> model.Resume:
        """A version as it would be after one step; nothing is written."""
        return self.load(version, self.texts | self._carried_out([step])[0])

    def _write(self, new: dict[str, str], step: dict | None) -> None:
        """Write these texts, or nothing at all; an empty one takes its file away."""
        trial = {name: text for name, text in sorted((self.texts | new).items()) if text}
        for version in dict.fromkeys(version for name in new for version in self.affected(name)):
            if version in trial:
                self.load(version, trial)
        disk = self._on_disk()
        if theirs := [name for name in new if disk.get(name, "") != self.texts.get(name, "")]:
            self.reload()
            raise Conflict(f"{', '.join(theirs)} changed outside this window. Your last change was not saved; the page now shows the newer text")
        before = {name: self.texts.get(name, "") for name in new}
        for name, text in new.items():
            if text:
                _replace(self.folder / name, text)
            else:
                (self.folder / name).unlink(missing_ok=True)
        self.texts = trial
        if step is not None:
            typed = (step["at"], step["typed"]) if step.get("typed") else None
            if not (self._past and typed and self._past[-1][1] == typed):  # typing in one place in one go is one step
                self._past = [*self._past, (before, typed)][-_KEPT:]
            self._future = []

    @property
    def can_undo(self) -> bool:
        return bool(self._past)

    @property
    def can_redo(self) -> bool:
        return bool(self._future)

    def undo(self) -> list[str]:
        if not self._past:
            return []
        before, _ = self._past[-1]
        now = {name: self.texts.get(name, "") for name in before}
        self._write(before, None)
        self._past, self._future = self._past[:-1], [*self._future, now]
        return [version for name in before for version in self.affected(name)]

    def redo(self) -> list[str]:
        if not self._future:
            return []
        after = self._future[-1]
        now = {name: self.texts.get(name, "") for name in after}
        self._write(after, None)
        self._past, self._future = [*self._past, (now, None)], self._future[:-1]
        return [version for name in after for version in self.affected(name)]

    def restore(self, texts: dict[str, str]) -> list[str]:
        """Put earlier texts back as one step."""
        changed = {name: text for name, text in texts.items() if self.texts.get(name) != text}
        if changed:
            self._write(changed, {"do": "restore", "at": []})
        return [version for name in changed for version in self.affected(name)]

    def copy(self, version: str, title: str) -> str:
        """A new version that starts as a copy of another."""
        name = f"{stem(title)}.yaml"
        if any(name.casefold() == other.casefold() for other in self._on_disk()):
            raise ResumeError(f"{name} is already there; choose another name")
        _replace(self.folder / name, self.texts[version])
        self.texts = dict(sorted((self.texts | {name: self.texts[version]}).items()))
        return name

    def remove(self, version: str) -> None:
        """Take a version away; undo brings it back."""
        if version not in self.versions:
            raise ResumeError(f"{version}: no such resume")
        if len(self.versions) == 1:
            raise ResumeError("this is your only resume; make another one first")
        self._write({version: ""}, {"do": "remove", "at": [version]})

    # ---- what a version is made of --------------------------------------------------------------------

    def _block(self, base: str, node, at: list):
        """The shared block a node takes with `use`, and where it is written; (None, []) for a node that stands alone."""
        if not base or not isinstance(node, dict) or "use" not in node:
            return None, []
        return self._tree(base)["shared"][node["use"]], [base, "shared", node["use"]]

    def stands(self) -> dict[str, str]:
        """Shared block → the title of a section it stands in: whether it is a project or a job."""
        found: dict[str, str] = {}
        for version in self.versions:
            try:
                sections = self._sections(version)
            except (ResumeError, KeyError, TypeError, AttributeError):
                continue
            for section in sections:
                for entry in section["entries"]:
                    found.setdefault(entry["block"], section["title"])
        return found

    def _printed(self) -> dict[tuple[str, str], list[str]]:
        """(block, line) → the versions that print it."""
        found: dict[tuple[str, str], list[str]] = {}
        for version in self.versions:
            try:
                entries = [entry for section in self._sections(version) for entry in section["entries"]]
            except (ResumeError, KeyError, TypeError, AttributeError):
                continue
            for entry in entries:
                for line in entry["lines"]:
                    if line["name"] and line["on"]:
                        found.setdefault((entry["block"], line["name"]), []).append(version)
        return found

    def view(self, version: str) -> dict:
        """Everything a version prints, or could print from its shared blocks, each part with the address it is written at."""
        self.load(version)
        printed, sections = self._printed(), self._sections(version)
        for entry in (entry for section in sections for entry in section["entries"]):
            for line in entry["lines"]:
                line["also"] = [other for other in printed.get((entry["block"], line["name"]), []) if other != version]
        home = self.base(version)
        tree, base = self._tree(version), self._tree(home) if home else {}
        top = {key: [version if key in tree or not home else home, key] for key in ("name", "contact", "layout", "about", "headline")}
        return {"id": version, "base": home, "top": top, "sections": sections, "layout": dict(tree.get("layout") or base.get("layout") or {}), "contact": [self._contact(item, [*top["contact"], i]) for i, item in enumerate(tree.get("contact") or base.get("contact") or [])]}

    @staticmethod
    def _contact(item, at: list) -> dict:
        key = next((key for key in ("text", "url") if item.get(key)), "text") if isinstance(item, dict) else None
        return {"at": [*at, key], "text": str(item.get(key, ""))} if key else {"at": at, "text": str(item)}

    def _sections(self, version: str) -> list[dict]:
        base, found = self.base(version), []
        for i, node in enumerate(self._tree(version).get("sections") or []):
            at = [version, "sections", i]
            block, home = self._block(base, node, at)
            where = {key: at if block is None or key in node else home for key in ("title", "entries", "groups", "items", "text")}
            whole = (block or {}) | dict(node) if block is not None else node
            section = {"at": at, "title": str(whole.get("title") or ""), "title_at": [*where["title"], "title"], "shared": block is not None,
                       "entries_at": [*where["entries"], "entries"], "entries": [], "groups": [], "items": [], "text": None}
            for j, entry in enumerate(whole.get("entries") or []):
                section["entries"].append(self._entry(base, entry, [*where["entries"], "entries", j]))
            for j, group in enumerate(whole.get("groups") or []):
                section["groups"].append({"at": [*where["groups"], "groups", j], "label": str(group["label"]), "items": [str(item) for item in group["items"]]})
            for j, item in enumerate(whole.get("items") or []):
                section["items"].append(self._line(item, [*where["items"], "items", j]))
            if whole.get("text"):
                section["text"] = {"at": [*where["text"], "text"], "value": str(whole["text"])}
            found.append(section)
        return found

    def _entry(self, base: str, node, at: list) -> dict:
        block, home = self._block(base, node, at)
        whole = (block or {}) | dict(node) if block is not None else node
        fields = {key: [*(home if block is not None and key not in node else at), key] for key in FIELDS}
        entry = {"at": at, "block": node["use"] if block is not None else "", "title": str(whole.get("title") or whole.get("org") or ""), "fields": fields,
                 "values": {key: [str(tag) for tag in whole.get(key) or []] if key == "tags" else str(whole.get(key) or "") for key in FIELDS},
                 "dates_at": [*(home if block is not None and "dates" not in node else at), "dates"] if whole.get("dates") else None, "chosen": [*at, "lines"], "bullets": [*at, "bullets"], "lines": [], "roles": []}
        if block is not None and "lines" in block:
            chosen = list(node.get("lines") or block["lines"])
            entry["lines"] = [self._line(block["lines"][name], [*home, "lines", name], name, name in chosen) for name in [*chosen, *(name for name in block["lines"] if name not in chosen)]]
        elif block is None:
            entry["lines"] = [self._line(item, [*at, "bullets", k]) for k, item in enumerate(node.get("bullets") or [])]
            entry["roles"] = [self._entry("", role, [*at, "roles", k]) for k, role in enumerate(node.get("roles") or [])]
        return entry

    @staticmethod
    def _line(item, at: list, name: str = "", on: bool = True) -> dict:
        facts = item.get("from") or [] if isinstance(item, dict) else []
        return {"whole": at, "at": [*at, "text"] if isinstance(item, dict) else at, "name": name, "on": on, "also": [],
                "text": str(item["text"] if isinstance(item, dict) else item), "from": [facts] if isinstance(facts, str) else [str(fact) for fact in facts]}
