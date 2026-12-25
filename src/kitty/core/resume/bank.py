"""The fact bank: everything true about one person, read strictly, because a fact nobody read is a claim nobody checked."""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

from .model import ResumeError, _choice, _flag, _keys, _list, _text, read_date, read_yaml

ROLES = ("assisted", "contributed", "implemented", "designed", "owned", "led")
STATUSES = ("done", "in progress", "design", "planned", "incomplete", "unknown")


@dataclass(frozen=True)
class Fact:
    text: str
    role: str = ""
    source: str = ""
    status: str = ""
    estimate: bool = False
    confidential: bool = False


@dataclass(frozen=True)
class Record:
    """One job, project, school or award."""
    what: str
    start: str = ""
    end: str = ""
    status: str = ""
    estimate: bool = False  # its dates
    tools: tuple[str, ...] = ()
    facts: dict[str, Fact] = field(default_factory=dict)

    @property
    def said(self) -> list[str]:
        """Everything recorded here that may be printed, one statement at a time."""
        return [self.what, *self.tools, *(fact.text for fact in self.facts.values() if not fact.confidential)]


@dataclass(frozen=True)
class Wish:
    """Words the person asked never to see on a page, or always to see one of, and why; one ending in * stands for every word that starts with it."""
    words: tuple[str, ...]
    why: str


@dataclass(frozen=True)
class Bank:
    entries: dict[str, Record]
    gaps: tuple[str, ...] = ()
    avoid: tuple[Wish, ...] = ()
    always: tuple[Wish, ...] = ()

    @property
    def said(self) -> list[str]:
        return [statement for record in self.entries.values() for statement in record.said]


def _word(data: dict, key: str, allowed: tuple[str, ...], where: str) -> str:
    return _choice({key: _text(data.get(key), f"{where}.{key}").lower()}, key, allowed, where)


def _estimate(data: dict, where: str) -> bool:
    return _word(data, "exact", ("estimate", "exact"), where) == "estimate"


def _date(data: dict, key: str, where: str) -> str:
    written = _text(data.get(key), f"{where}.{key}")
    date = read_date(written) if written else ""
    if date is None:
        raise ResumeError(f"{where}.{key}: write dates as YYYY-MM, YYYY, 'Fall 2025' or present, not {written!r}")
    return date


def _fact(data, where: str) -> Fact:
    if not isinstance(data, dict):
        raise ResumeError(f"{where}: write each fact as {{fact: what happened, source: who said it or which record shows it}}")
    _keys(data, "fact role source exact confidential status", where)
    text = _text(data.get("fact"), where)
    if not text:
        raise ResumeError(f"{where}: needs a 'fact' line")
    return Fact(text, role=_word(data, "role", ROLES, where), source=_text(data.get("source"), f"{where}.source"), status=_word(data, "status", STATUSES, where),
                estimate=_estimate(data, where), confidential=_flag(data, "confidential", where))


def _record(data, where: str) -> Record:
    if isinstance(data, dict):
        _keys(data, "what start end exact status tools facts", where)
    what = _text(data.get("what"), f"{where}.what") if isinstance(data, dict) else ""
    if not what:
        raise ResumeError(f"{where}: needs a 'what' line: the title and employer, school or project exactly as on record")
    facts = data.get("facts") or {}
    if not isinstance(facts, dict):
        raise ResumeError(f"{where}.facts: name each fact, for example 'benches: {{fact: …, source: …}}'")
    tools = [_text(tool, f"{where}.tools[{i}]") for i, tool in enumerate(_list(data.get("tools"), f"{where}.tools"))]
    return Record(what, _date(data, "start", where), _date(data, "end", where), _word(data, "status", STATUSES, where), _estimate(data, where), tuple(filter(None, tools)),
                  {str(name): _fact(fact, f"{where}.{name}") for name, fact in facts.items()})


def _wish(data, where: str) -> Wish:
    _keys(data, "words why", where)
    words, why = tuple(filter(None, (_text(word, where) for word in _list(data.get("words"), f"{where}.words")))), _text(data.get("why"), f"{where}.why")
    if not words or not why:
        raise ResumeError(f"{where}: needs 'words' and 'why', the reason in the person's own terms")
    return Wish(words, why)


def parse(data) -> Bank:
    if not isinstance(data, dict) or not isinstance(data.get("entries"), dict):
        raise ResumeError("a bank needs an 'entries' mapping")
    _keys(data, "person updated entries gaps avoid always", "bank")
    return Bank({str(key): _record(entry, str(key)) for key, entry in data["entries"].items()},
                tuple(_text(gap, f"gaps[{i}]") for i, gap in enumerate(_list(data.get("gaps"), "gaps"))),
                *(tuple(_wish(rule, f"{kind}[{i}]") for i, rule in enumerate(_list(data.get(kind), kind))) for kind in ("avoid", "always")))


def load(path: str | Path) -> Bank:
    data = read_yaml(path)
    try:
        return parse(data)
    except ResumeError as error:
        raise ResumeError(f"{path}, {error}") from None
