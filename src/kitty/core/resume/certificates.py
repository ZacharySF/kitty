"""The certificates a text names, held against proof.

An employer can look a certificate up, and a yes in a chat can be a mistake; a link cannot. So each one that a résumé names
needs a fact of its owner's that names the same one and whose `source` holds a link: the badge, or the page that verifies it.
A link proves that certificate and no other. One still worked on ("in progress") claims nothing yet.
"""
from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable
from itertools import takewhile

from .bank import Bank
from .check import heading_kind
from .extract import BULLET, rejoin
from .finding import Finding
from .model import Resume, plain

_ROW = re.compile(r"^\W*(?:[\w&,/ ]{0,40}\b)?certifi(?:cates?|cations?)\s*:\s*(.*)$", re.I)
#: The next row of a skills list ("Languages: C, Python").
_LABEL = re.compile(r"^\W*[A-Z][\w&/+. -]{0,40}:\s")
_HELD = re.compile(r"\bcertifi(?:ed|cates?|cations?)\b", re.I)
_CLAIMS = re.compile(r"\b(?:earned|hold(?:s|ing)?|ha(?:ve|s)|got|received|completed|passed|obtained|achieved|am|as an?|my)\b|\bI['’](?:m|ve)\b", re.I)
_UNDER_WAY = re.compile(r"\b(?:in progress|expected|planned|preparing|studying|scheduled|working (?:on|towards?))\b", re.I)
_LINK = re.compile(r"https?://\S")
#: Words that name no certificate.
_SMALL = frozenset("a an and also as at both by for from in my of on or the to with certificate certificates certification certifications certified".split())

#: The words of a certificate's name, those of the whole fact, and whether the fact has a link.
Known = tuple[set[str], set[str], bool]


def _names(row: str) -> list[str]:
    listed = (name.strip(" .") for name in re.split(r"[,;•|](?![^()]*\))", row))
    return [name for name in listed if name and not _UNDER_WAY.search(name)]


def listed(page: str) -> list[str]:
    """Each certificate a page lists, in a row of that name or a section of its own."""
    lines, names = page.splitlines(), []
    for at, line in enumerate(lines):
        if row := _ROW.match(line):
            text = row[1]
            for below in lines[at + 1:]:
                if not text.endswith(",") and (_LABEL.match(below) or BULLET.match(below) or below.isupper() or heading_kind(below)):
                    break
                text = rejoin(text, below)
            names += _names(text)
        elif heading_kind(line) == "certifications":
            names += [name for below in takewhile(lambda below: heading_kind(below) is None, lines[at + 1:]) for name in _names(below)]
    return names


def claimed(text: str) -> list[str]:
    """The certificates a text says its writer has, each in the text's own words."""
    found = listed(text)
    for sentence in re.split(r"(?<=[.!?])\s+|\n+", text):
        claim = _CLAIMS.search(sentence)
        if claim is None or _ROW.match(sentence) or _UNDER_WAY.search(sentence):
            continue
        at = claim.end()
        for word in _HELD.finditer(sentence, at):
            before = re.split(r"[,;]", _CLAIMS.split(sentence[at:word.start()])[-1])[-1]
            # "Certified Cloud Practitioner", "certificate in generative AI"
            after = re.match(r"(?:[ -]+[A-Z][\w&+#-]*)+" if word[0].lower() == "certified" else r"\s+(?:in|for|on)\s+[^,.;]+", sentence[word.end():])
            at = word.end()
            for name in re.split(r"(?<=\S)\s+(?:and|&)\s+", f"{before}{word[0]}{after[0] if after else ''}".strip()):
                if _words(name):
                    found.append(re.sub(r"^(?:(?:and|also|an?|the)\s+)+", "", " ".join(name.split())))
    return found


def _words(name: str) -> set[str]:
    plain = "".join(letter for letter in unicodedata.normalize("NFKD", name) if not unicodedata.combining(letter))
    return {word.removesuffix("s") for word in re.findall(r"[a-z0-9]+(?:\+\+|#)?", plain.casefold()) if word not in _SMALL} - {""}   # "Acme's" is "acme s"


def named(text: str) -> bool:
    """Whether a fact is about a certificate."""
    return bool(_HELD.search(text))


def among(facts: Iterable[tuple[str, str]]) -> list[Known]:
    """The certificates among facts, each given as its text and its source."""
    return [(_words(re.sub(r"\([^)]*\)", " ", text)), _words(text), bool(_LINK.search(source))) for text, source in facts if named(text)]


def _proven(name: str, known: list[Known]) -> bool:
    """Whether every certificate a name can mean has a link. "A CUDA certificate" is one whose name says CUDA; what a fact
    adds in brackets counts only when no name says it."""
    words = _words(name)
    meant = [linked for title, _, linked in known if words <= title] or [linked for _, whole, linked in known if words <= whole]
    return bool(meant) and all(meant)


def unproven(names: Iterable[str], known: list[Known]) -> list[str]:
    """Those of these certificates that no fact has a link for, each once."""
    return [name for name in dict.fromkeys(names) if not _proven(name, known)]


def check(resume: Resume, bank: Bank) -> list[Finding]:
    """The certificates a résumé names, in a row, a section or a line, that no link proves."""
    known, found = among((f"{record.what} {fact.text}", fact.source) for record in bank.entries.values() for fact in record.facts.values()), []
    for section in resume.sections:
        own = heading_kind(section.title) == "certifications"  # everything in it is one
        rows = [(f"{section.title} › {group.label}", f"{group.label}: {', '.join(map(plain, group.items))}") for group in section.groups]
        rows += [(f"{section.title} › item {i}", f"Certifications: {item.plain}" if own else item.plain) for i, item in enumerate(section.items, 1)]
        for part in (part for entry in section.entries for part in (entry, *entry.roles)):
            where = f"{section.title} › {plain(part.title) or part.org}"
            rows += [(where, f"Certifications: {plain(part.title)}")] if own else []
            rows += [(f"{where} › bullet {i}", line.plain) for i, line in enumerate(part.bullets, 1)]
        found += [Finding("certificate", "error", where, f"your facts have no link that proves '{name}'. Add the badge's address to the fact, or take it off")
                  for where, text in rows for name in unproven(claimed(text), known)]
    return found
