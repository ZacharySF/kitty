"""The vocabulary postings and résumés share: which words name a tool or a practice, and which prove which."""
from __future__ import annotations

import re
from collections.abc import Collection, Iterable, Iterator
from functools import cache, lru_cache
from pathlib import Path

import yaml

# Where a tool whose name is an everyday word can stand: "Python, R", "in R and", "a Go service", but not "Go to market" or "Plan R".
_BEFORE = r"(?:^|(?<=[,/(|])|(?<=[,/(|] )|(?<=\band )|(?<=\bor )|(?<=\bin )|(?<=\bwith )|(?<=\busing )|(?<=\ba )|(?<=\bthe ))"
_AFTER = (r"(?=\s*(?:[,/)|:;.]|$)|\s+(?:and|or|programming|scripts?|code|languages?|development|developers?|engineers?|services?|servers?|apps?|modules?|packages?|"
          r"experience|skills?|backends?|documents?|databases?|macros?|to (?:build|automate|query|model|analy[sz]e))\b)")


@cache
def _file() -> dict:
    return yaml.safe_load((Path(__file__).parent / "terms.yaml").read_text(encoding="utf-8"))


def _pattern(spellings: list[str]) -> re.Pattern:
    parts = []
    for spelling in spellings:
        if spelling.startswith("/"):
            parts.append(spelling[1:-1])
        elif spelling.startswith("=="):
            parts.append(f"{_BEFORE}{re.escape(spelling[2:])}{_AFTER}")
        elif spelling.startswith("="):
            parts.append(rf"(?<![\w+#.]){re.escape(spelling[1:])}(?![\w+#])")
        else:
            parts.append(rf"(?i:(?<![\w+#.]){re.escape(spelling)}(?:s|es)?(?![\w+#]))")
    return re.compile("|".join(parts))


def _spellings(name: str, others: list[str]) -> list[str]:
    """The name in any case, unless one of the marked spellings already says how the name itself is written."""
    marked = any(other.lstrip("=") == name for other in others if other[0] == "=") or any(name in other for other in others if other[0] == "/")
    return others if marked else [name, *others]


@cache
def vocabulary() -> dict[str, re.Pattern]:
    return {name: _pattern(_spellings(name, others)) for kind in ("names", "practices") for group in _file()[kind].values() for name, others in group.items()}


@cache
def narrower() -> dict[str, re.Pattern]:
    return {name: _pattern(proofs) for name, proofs in _file()["shown_by"].items()}


@cache
def _tool_names() -> frozenset[str]:
    return frozenset(name for group in _file()["names"].values() for name in group)


@cache
def credentials() -> frozenset[str]:
    """Cards and certificates, which can lapse."""
    return frozenset(_file()["names"]["credentials"])


@lru_cache(maxsize=4096)
def asked(text: str) -> tuple[str, ...]:
    """Every known term a posting line names. The same few lines are asked about hundreds of times in one match."""
    return tuple(name for name, pattern in vocabulary().items() if pattern.search(text))


def tools(text: str) -> list[str]:
    """The terms in a sentence that name a product, language, standard or instrument, not a kind of work."""
    return [name for name in asked(text) if name in _tool_names()]


@cache
def called(item: str) -> str | None:
    """The term a skills-list item names, when it is that term and nothing else."""
    return item if item in vocabulary() else next((name for name, pattern in vocabulary().items() if pattern.fullmatch(item)), None)


def shown(name: str, text: str) -> bool:
    """True when the text names the term, or a narrower thing that proves it."""
    return called(text) == name or bool(vocabulary()[name].search(text)) or (name in narrower() and bool(narrower()[name].search(text)))


def mentions(term: str, text: str) -> bool:
    """Whole-term match in any case; one- and two-letter names (C, R, Go) must match case."""
    pattern = rf"(?<![\w+#]){re.escape(term)}s?(?![\w+#])"
    return re.search(pattern, text, 0 if len(term) <= 2 else re.I) is not None


def spelled(name: str, texts: Iterable[str]) -> list[str]:
    """How these texts write a term, or a narrower thing that proves it: each spelling once."""
    patterns = [found[name] for found in (vocabulary(), narrower()) if name in found] or [re.compile(rf"(?<![\w+#]){re.escape(name)}s?(?![\w+#])", 0 if len(name) <= 2 else re.I)]
    return list(dict.fromkeys(said for text in texts for pattern in patterns for found in pattern.finditer(text) if (said := found[0].strip())))


def _stem(word: str) -> str:
    """Enough of a word to match its other forms: denials/denied, scheduling/scheduled, reconciliation/reconcile."""
    word = word.lower()
    if word.endswith("s") and not word.endswith("ss"):
        word = word[:-1]
    for ending in ("iation", "iated", "iating", "iate", "ation", "ated", "ating", "ate", "ition", "ment", "ing", "ed", "er", "or", "al", "ion"):
        if word.endswith(ending) and len(word) - len(ending) >= 4:
            word = word[:-len(ending)]
            break
    if len(word) > 4 and word[-1] in "eiy":
        word = word[:-1]
    return word[:-1] if len(word) > 4 and word[-1] == word[-2] else word


def _same_words(phrase: str, text: str) -> bool:
    """The phrase's ordinary words in any form and its names as written, all in one statement but not always side by side."""
    words = re.findall(r"[^\s,/&-]+", phrase)
    names = [word for i, word in enumerate(words) if not re.fullmatch(r"[a-z]+" if i else r"[A-Z]?[a-z]+", word)]
    wanted, there = ({_stem(word) for word in part if len(word) > 2} for part in ((word for word in words if word not in names), re.findall(r"[A-Za-z]+", text)))
    return bool(wanted) and wanted <= there and all(mentions(name, text) for name in names)


def proven(skill: str, said: Collection[str]) -> bool:
    """True when one of the statements names the skill, a narrower tool, or for ordinary words the same words in another form."""
    name = called(skill)
    if name and any(shown(name, statement) for statement in said):
        return True
    if name in _tool_names():
        return False
    if any(mentions(skill, statement) or _same_words(skill, statement) for statement in said):
        return True
    parts = [part for part in re.split(r"\s*(?:/|,|&|\band\b)\s*", skill) if part]
    return len(parts) > 1 and all(proven(part, said) for part in parts)


def backed(item: str, said: Collection[str]) -> bool:
    """`proven` for a skills-list item as printed. A bracket can hold the same thing's other name: stick (SMAW)."""
    name = re.sub(r"\s*\([^)]*\)", "", item).strip()
    if proven(name, said):
        return True
    return called(name) not in _tool_names() and any(called(inside) in _tool_names() and proven(inside, said) for inside in re.findall(r"\(([^)]*)\)", item))


# ---- names no vocabulary can list --------------------------------------------------------------

_CALENDAR = set("january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec "
                "monday tuesday wednesday thursday friday saturday sunday spring summer fall autumn winter".split())
_UNITS = set("v mv kv a ma µa μa ua na w mw kw wh kwh hz khz mhz ghz ms us µs ns s c f k gb mb kb tb gbps mbps kbps db dbm "
             "nm mm cm m km kg g mg lb psi pa kpa mpa n usd i ph".split())
# Words that label a line of a résumé ("Relevant Coursework: …"); a capital on one names nothing.
_LABELS = set("relevant selected coursework course thesis dissertation honor honour award minor major concentration activity activitie skill tool language certification advisor adviser scope".split())


def _words(text: str) -> Iterator[tuple[int, int, str, bool]]:
    """Words of the text with their place, and whether each opens a sentence, where a capital says nothing."""
    for match in re.finditer(r"[^\s,;()\[\]/|“”\"•]+", text):
        before = text[:match.start()].rstrip()
        yield *match.span(), match[0].strip(".'’‘!?:–—-*").removesuffix("’s").removesuffix("'s"), not before or before[-1] in ".!?;:–—"


def _spelled_out(token: str, text: str) -> bool:
    """ICU stands for 'intensive care unit'. Two letters match by accident, so they do not count."""
    return len(token) > 2 and token.isalpha() and token.isupper() and re.search(r"\b" + r"\w*[\s-]+(?:(?:and|of|for|the)\s+)?".join(token) + r"\w*", text, re.I) is not None


def _undotted(text: str) -> str:
    return re.sub(r"\b(?:[A-Z]\.){2,}", lambda m: m[0].replace(".", ""), text)


def title_case(text: str) -> bool:
    """A Headline Written Like This, where a capital says nothing."""
    later = [word for _, _, word, opens in _words(text) if not opens and re.fullmatch(r"[A-Za-z][a-z]{3,}", word)]
    return len(later) > 1 and sum(word[0].isupper() for word in later) > 0.6 * len(later)


def coined(name: str) -> bool:
    """Written as no ordinary word is, so it is a name wherever it stands: PhD, STM32, NVIDIA."""
    return any(c.isupper() for word in re.split(r"[ -]", name) for c in word[1:]) or re.search(r"[A-Za-z][\d+#]", name) is not None


def nameless(text: str, others: Iterable[str] = ()) -> str:
    """The text without product names, whose digits are not figures and whose capitals are already accounted for."""
    for name in sorted(others, key=len, reverse=True):
        text = re.sub(rf"(?<![\w+#]){re.escape(name)}(?![\w+#])", ",", text)
    for name in tools(text):
        text = vocabulary()[name].sub(",", text)
    return text


def strangers(text: str, said: Collection[str]) -> list[str]:
    """Employers, products, places and people that the text names and the statements do not."""
    known, text = _undotted(" \n ".join(said)), _undotted(nameless(text))
    found, last = [], -9
    for start, end, word, opens in _words(text):
        if not word or mentions(word, known) or re.fullmatch(r"[$€£]?[\d.,]+\w{0,3}", word):
            continue
        pieces, joined = word.split("-"), False  # `joined`: the piece before was a stranger too, so both are one name, Wi-Fi
        for i, piece in enumerate(pieces):
            low, before, joined = piece.lower(), joined, False
            if not re.search(r"[^\W\d_]", piece) or {low, low.rstrip("s")} & (_UNITS | _CALENDAR | _LABELS) or _spelled_out(piece, known):
                continue
            if mentions(piece, known) or mentions(piece.rstrip("s"), known) or not (coined(piece) or piece[0].isupper() and (i or not opens)):
                continue
            if len(piece) == 1 and i + 1 < len(pieces) and pieces[i + 1].islower():
                continue  # X-ray, T-shirt
            if before or found and start - last == 1 and text[last] == " ":
                found[-1] += f"{'-' if before else ' '}{piece}"
            else:
                found.append(piece)
            joined, last = True, end
    return list(dict.fromkeys(found))
