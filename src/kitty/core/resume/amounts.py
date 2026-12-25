"""Figures in a sentence: what each one means, and whether a record backs it.

Two spellings of one figure agree (1.8 s and 1800 ms, thirty-five and 35, halved and 8 kg to 4 kg). A different size, unit
or direction does not (410 µA and 410 mA, 5 and 5M, about 300 and over 300).
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass, replace

_PREFIX = {"": 1, "p": 1e-12, "n": 1e-9, "u": 1e-6, "µ": 1e-6, "μ": 1e-6, "m": 1e-3, "c": 1e-2, "k": 1e3, "K": 1e3, "M": 1e6, "G": 1e9, "T": 1e12}
_SYMBOL = r"[pnuµμmkKMGT]?(?:Hz|bps|Wh|Ah|eV|Pa|ohms?|Ω|A|V|W|J|N|g|s)|[pnuµμmck]?m|[mµμ]?L|ml|[pnuµμm][FH]|[KkMGT][Bb]"
_DAY = 86400
_WORD_UNITS = {
    r"%|percent": ("%", 1), r"milliseconds?": ("s", 1e-3), r"microseconds?": ("s", 1e-6), r"seconds?|secs?": ("s", 1), r"minutes?|mins?": ("s", 60),
    r"hours?|hrs?|h": ("s", 3600), r"days?": ("s", _DAY), r"weeks?|wks?": ("s", 7 * _DAY), r"months?": ("s", 365.25 / 12 * _DAY), r"years?|yrs?": ("s", 365.25 * _DAY),
    r"°\s?C|degrees? C(?:elsius)?": ("°C", 1), r"°\s?F|degrees? F(?:ahrenheit)?": ("°F", 1), r"met(?:er|re)s?": ("m", 1), r"feet|foot|ft": ("ft", 1), r"miles?|mi": ("mi", 1),
    r"volts?": ("V", 1), r"millivolts?": ("V", 1e-3), r"amps?": ("A", 1), r"milliamps?": ("A", 1e-3), r"microamps?": ("A", 1e-6), r"watts?": ("W", 1), r"kilowatts?": ("W", 1e3),
    r"hertz": ("Hz", 1), r"kilohertz": ("Hz", 1e3), r"megahertz": ("Hz", 1e6), r"gigahertz": ("Hz", 1e9), r"dollars?|USD|euros?": ("$", 1),
    r"lbs?|pounds?": ("lb", 1), r"kilograms?|kilos?": ("g", 1e3), r"mph": ("mph", 1), r"rpm": ("rpm", 1), r"psi": ("psi", 1), r"dBm?": ("dB", 1),
}
_WORD_UNIT = "|".join(_WORD_UNITS)
_SCALE = {"k": 1e3, "mm": 1e6, "m": 1e6, "b": 1e9, "bn": 1e9, "hundred": 100, "thousand": 1e3, "million": 1e6, "billion": 1e9, "trillion": 1e12}
_FRACTION = {"½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3}
_NUMBER = re.compile(
    r"(?<![\w.])(?<![A-Z]-)(?P<money>[$€£¥]\s?)?(?P<digits>\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)?(?P<fraction>[½¼¾⅓⅔])?(?(digits)|(?(fraction)|(?!)))"
    r"(?:(?P<place>st|nd|rd|th)(?!\w)|(?P<scale>[kK]|MM?|B|bn)(?![\w/])|[\s-]?(?P<scale_word>hundred|thousand|million|billion|trillion)\b)?(?P<plus>\+)?"
    rf"(?:(?P<gap>[\s\u00a0\u202f-]?)(?:(?P<symbol>{_SYMBOL})|(?i:(?P<unit>{_WORD_UNIT})))(?![\w]))?(?!(?<=\d)[\dA-Za-rt-wyz])")

_WORDS = {word: value for value, word in enumerate(
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split())}
_WORDS |= {word: 10 * value for value, word in enumerate("twenty thirty forty fifty sixty seventy eighty ninety".split(), 2)} | {"dozen": 12, "twice": 2}
_ANY_WORD = "|".join([*_WORDS, "hundred", "thousand", "million", "billion"])
_SPELLED = re.compile(rf"(?<![\w-])(?:{_ANY_WORD})(?:(?:[\s-]|\s+and\s+)(?:{_ANY_WORD}))*(?!\w)(?:[\s-](?P<unit>{_WORD_UNIT})\b)?", re.I)
_ORDINALS = {word: value for value, word in enumerate("first second third fourth fifth sixth seventh eighth ninth tenth".split(), 1)}
_PLACE = re.compile(rf"\b({'|'.join(_ORDINALS)})(?=[ -](?:place|prize|of \d|out of|runner|overall|in class))", re.I)
_FOLD = re.compile(r"\b(two|three|four|five|six|seven|eight|nine|ten)[- ]?fold\b", re.I)
_RATIOS = {r"halv(?:ed|ing|es)\b|\bhalf\b(?![- ](?:marathon|time|hour|day))": 0.5, r"doubl(?:ed|ing)\b": 2, r"tripl(?:ed|ing)\b": 3, r"quadrupl(?:ed|ing)\b": 4,
           r"two[- ]thirds\b": 2 / 3, r"(?:by a|by one|one)[- ]third\b": 1 / 3, r"three[- ]quarters\b": 0.75, r"(?:by a|by one|one)[- ]quarter\b": 0.25}
_MANY = {r"dozens": 24, r"(?<!of )hundreds(?! of thousands)": 200, r"(?<!of )thousands": 2e3, r"tens of thousands": 2e4, r"hundreds of thousands": 2e5, r"millions": 2e6, r"billions": 2e9}

_ABOUT = r"about|approximately|approx\.?|around|roughly|nearly|almost|circa|~|≈|(?:an )?estimated|estimate|or so|on average"
_BEFORE = re.compile(rf"(?:(?P<about>{_ABOUT}|some)|(?P<least>at least|no fewer than|no less than|a minimum of|≥)|(?P<over>over|more than|above|exceeding|upwards? of|>)"
                     r"|(?P<under>up to|under|below|fewer than|less than|at most|no more than|a maximum of|≤|<))\s*$", re.I)
_SAID = {"": "exactly", "about": "about", "under": "at most", "over": "over", "least": "at least"}
_YEAR = re.compile(r"(?:19|20)\d\d")
_ISO = re.compile(r"\b((?:19|20)\d\d)-(\d\d)(?:-(\d\d))?\b")


@dataclass(frozen=True)
class Amount:
    shown: str
    value: float  # as written: 38 for 38 µA, 2400000 for 2.4M
    size: float  # in the base unit: 0.000038 for 38 µA
    unit: str = ""
    hedge: str = ""  # about, least, over or under
    kind: str = "number"  # or place (3rd), ratio (halved), many (thousands)


def _spelled(words: list[str]) -> float:
    total = current = 0.0
    for word in words:
        if word == "and":
            continue
        if word in ("thousand", "million", "billion"):
            total, current = total + max(current, 1) * _SCALE[word], 0
        elif word == "hundred":
            current = max(current, 1) * 100
        else:
            current = current * 12 if word == "dozen" and current else current + _WORDS[word]
    return total + current


def _unit(symbol: str | None, word: str | None, gap: str) -> tuple[str, float]:
    if word:
        return next(known for pattern, known in _WORD_UNITS.items() if re.fullmatch(pattern, word, re.I))
    if not symbol or symbol == "pm" or symbol == "s" and not gap:  # 9 pm is a time, 1990s a decade
        return "", 1
    base = re.search(r"(?:Hz|bps|Wh|Ah|eV|Pa|ohms?|Ω|[AVWJNgsmFHBbL]|(?<=m)l)$", symbol)[0]
    return {"ohm": "Ω", "ohms": "Ω", "l": "L"}.get(base, base), _PREFIX[symbol[:-len(base)]]


def amounts(text: str) -> list[Amount]:
    """Every figure in the text, in order: digits, spelled-out numbers, places, ratios and vague magnitudes."""
    text = _ISO.sub(lambda m: f"{m[1]}, {int(m[3])}" if m[3] else m[1], text)
    found: list[tuple[int, int, Amount]] = []  # start, end, figure

    def hedge(start: int, end: int, plus: str | None = None) -> str:
        if before := _BEFORE.search(text[max(0, start - 24):start]):
            return before.lastgroup
        if plus or re.match(r"\s+or more\b", text[end:]):
            return "least"
        year = _YEAR.fullmatch(text[start:end])
        ranged = re.match(r"\s?[–-]\s?\d", text[end:]) or re.search(r"\d\s?[–-]\s?$", text[:start])
        return "about" if re.match(r"\s+or so\b", text[end:]) or ranged and not year else ""

    for m in _NUMBER.finditer(text):
        value = float((m["digits"] or "0").replace(",", "")) + _FRACTION.get(m["fraction"], 0)
        symbol, scale = m["symbol"], (m["scale"] or m["scale_word"] or "").lower()
        if m["money"] and symbol == "m":  # $5m
            symbol, scale = None, "m"
        value *= _SCALE.get(scale, 1)
        unit, factor = _unit(symbol, m["unit"], m["gap"] or "")
        shown = m[0].strip() if unit else text[m.start():m.start("symbol") if m["symbol"] and symbol else m.end()].strip()
        end = m.end("digits") if m["digits"] else m.end("fraction")
        found.append((*m.span(), Amount(shown, value, value * factor, unit or ("$" if m["money"] else ""), hedge(m.start(), max(end, m.end("plus")), m["plus"]),
                                        "place" if m["place"] else "number")))
    taken = [span for *span, _ in found]
    for m in _SPELLED.finditer(text):
        words = re.findall(r"[a-z]+", m[0].lower().removesuffix((m["unit"] or "").lower()))
        if any(start <= m.start() < end for start, end in taken) or not set(words) & {*_WORDS, "hundred"} or re.match(r"[- ]?fold\b|[- ]thirds?\b|[- ]quarters?\b", text[m.end():]):
            continue
        unit, factor = _unit(None, m["unit"], " ")
        value = _spelled(words)
        found.append((*m.span(), Amount(m[0], value, value * factor, unit, hedge(m.start(), m.end()), "one" if words == ["one"] else "number")))
    for m in _PLACE.finditer(text):
        found.append((*m.span(), Amount(m[1], _ORDINALS[m[1].lower()], _ORDINALS[m[1].lower()], kind="place")))
    for m in _FOLD.finditer(text):
        found.append((*m.span(), Amount(m[0], _WORDS[m[1].lower()], _WORDS[m[1].lower()], kind="ratio")))
    for kind, table in (("ratio", _RATIOS), ("many", _MANY)):
        for pattern, value in table.items():
            found += [(*m.span(), Amount(m[0].strip(), value, value, kind=kind)) for m in re.finditer(rf"\b(?:{pattern})", text, re.I)]
    found.sort(key=lambda item: item[0])
    for i in range(len(found) - 1, 0, -1):  # "from 9 to 4 days": the first figure is in days too
        (start, end, first), (after, _, second) = found[i - 1], found[i]
        if second.unit and not first.unit and first.kind == second.kind == "number" and re.fullmatch(r"\s*(?:to|and|or|[–-])\s*", text[end:after]):
            found[i - 1] = start, end, replace(first, unit=second.unit, size=first.value * (second.size / second.value if second.value else 1))
    return [amount for *_, amount in found]


def _sizes(a: Amount, b: Amount) -> tuple[float, float] | None:
    """The two figures on one scale, or None when their units cannot be compared: 12 years are not 12 gauges."""
    if a.unit and b.unit:
        return (a.size, b.size) if a.unit == b.unit else None
    if {a.unit, b.unit} & {"s", "%", "$"}:
        return None
    return a.value, b.value


def _equal(a: Amount, b: Amount) -> bool:
    sizes = _sizes(a, b)
    return sizes is not None and math.isclose(*sizes, rel_tol=1e-6)


def _within(claim: Amount, record: Amount, low: float, high: float) -> bool:
    sizes = _sizes(claim, record)
    return sizes is not None and sizes[0] * low <= sizes[1] <= sizes[0] * high


def _ratio_backed(claim: Amount, known: list[Amount]) -> bool:
    ratio, plain = claim.value, [r for r in known if r.kind in ("number", "one")]
    percents = {100 * ratio, 100 * abs(1 - ratio)}
    return any(r.kind == "ratio" and math.isclose(r.value, ratio) or r.unit == "%" and any(math.isclose(r.value, p, rel_tol=0.05) for p in percents) for r in known) or any(
        (sizes := _sizes(a, b)) and sizes[0] and math.isclose(sizes[1] / sizes[0], ratio, rel_tol=0.05) for i, a in enumerate(plain) for b in plain[i + 1:])


def _backed(claim: Amount, known: list[Amount], record: str) -> bool:
    if claim.kind == "one":
        return True
    if claim.kind == "ratio":
        return _ratio_backed(claim, known)
    known = known if claim.kind == "number" and not claim.hedge else [r for r in known if not _YEAR.fullmatch(r.shown)]  # 2025 is no "over 2,000"
    if claim.kind == "many":
        return any(r.kind in ("many", "number") and r.value >= claim.value for r in known)
    if claim.value == 0 and re.search(r"\b(?:no|none|never|without|nothing)\b", record, re.I):
        return True
    figures = [r for r in known if r.kind in ("number", "one", "place")]
    if claim.kind == "place":
        return any(_equal(claim, r) and (r.kind == "place" or claim.value > 3) for r in figures)
    same = [r for r in figures if _equal(claim, r)]
    if claim.value == 2 and any(r.kind == "ratio" and r.value == 2 for r in known):
        return True
    if claim.hedge == "over":
        return any(r.hedge in ("over", "least") for r in same) or any(_within(claim, r, 1.000001, 1.25) for r in figures)
    if claim.hedge == "least":
        return any(r.hedge in ("", "over", "least") for r in same) or any(_within(claim, r, 1.000001, 1.25) for r in figures)
    if claim.hedge == "under":
        return bool(same) or any(_within(claim, r, 0.75, 1) for r in figures)
    if claim.hedge == "about":
        return bool(same) or any(_within(claim, r, 0.95, 1.0527) for r in figures)
    return bool(same)


def unbacked(claim: str, record: str) -> list[tuple[Amount, str]]:
    """Each figure in `claim` that `record` does not support, with the record's own wording when only the direction differs."""
    known, found = amounts(record), []
    for amount in amounts(claim):
        if not _backed(amount, known, record):
            near = next((r for r in known if r.kind == "number" and _equal(amount, r)), None) if amount.kind == "number" else None
            found.append((amount, f"{_SAID[near.hedge]} {near.shown}" if near else ""))
    return found


def firmer(claim: str, record: str, estimated: bool = False) -> list[Amount]:
    """Figures the claim states flatly although the record hedges them; "over 40" said as 40 only understates."""
    if re.search(rf"(?<!\w)(?:{_ABOUT}|up to)(?!\w)", claim, re.I):
        return []
    known = [r for r in amounts(record) if r.kind == "number"]
    found = []
    for amount in amounts(claim):
        same = [r for r in known if _equal(amount, r)] if amount.kind == "number" and not amount.hedge else []
        if same and all(r.hedge in ("about", "under") or estimated and not r.hedge for r in same):
            found.append(amount)
    return found
