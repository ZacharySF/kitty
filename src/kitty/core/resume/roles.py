"""What one recruiter's requirement panels ask for, by role.

The lists are the person's own file, `recruiter-roles.json`; rika! ships none. `videos` says how often the recruiter repeated a line, which
is one man's habit and not a hiring outcome. Use it to see what a page leaves unanswered, never to add what is not true.
"""
from __future__ import annotations

import json
import re
from collections.abc import Sequence
from dataclasses import dataclass
from difflib import get_close_matches
from functools import cache
from pathlib import Path

DEGREE, INDUSTRY, LANGUAGE = "Degree", "Industry and product", "Programming language"


@dataclass(frozen=True)
class Panel:
    """The newest list he showed for a role."""
    title: str
    url: str
    date: str
    asks: tuple[str, ...]


@dataclass(frozen=True)
class Role:
    role: str
    aliases: tuple[str, ...]
    intern: bool
    videos: int
    latest: Panel
    repeated: tuple[tuple[str, int], ...]  # a line and the number of videos that showed it


@dataclass(frozen=True)
class Ask:
    text: str
    terms: tuple[str, ...]
    kind: str
    videos: int


def read(path: Path) -> tuple[Role, ...]:
    """The lists in one file, interns first and then by how often they were shown; none when it is missing or not of this kind."""
    try:
        rows = json.loads(path.read_text(encoding="utf-8"))["roles"]
        found = [Role(r["role"], tuple(r["aliases"]), r["intern"], r["videos"], Panel(**{**r["latest"], "asks": tuple(r["latest"]["asks"])}), tuple((line["asks"], line["videos"]) for line in r["repeated"])) for r in rows]
    except (OSError, ValueError, KeyError, TypeError):
        return ()
    return tuple(sorted(found, key=lambda role: (not role.intern, -role.videos)))


# ---- finding a role ----------------------------------------------------------------------------------------------------

_INTERN = re.compile(r"\b(?:intern(?:s|ships?)?|co-?op|trainee)\b", re.I)
_SAME = [(re.compile(rf"\b(?:{pattern})\b"), name) for pattern, name in (
    ("swe|sde", "software engineer"), ("ml", "machine learning"), (r"quants?|quantitative", "quantitative"), (r"front[- ]?end", "frontend"), (r"back[- ]?end", "backend"), (r"full[- ]?stack", "fullstack"),
    ("devs?|developers?|programmer|engineering|engineers", "engineer"), (r"help[- ]desk", "helpdesk"), (r"(?:cyber[- ]?)?security", "cybersecurity"), ("firmware", "embedded"), ("trader|trading", "quantitative"), ("spring|summer|fall|autumn|winter|of|the|and|for|in|general", " "))]
_COMMON = frozenset({"software", "engineer", "design", "designer", "analyst", "manager", "specialist"})  # in too many titles to decide anything


@cache
def _words(name: str) -> frozenset[str]:
    text = _INTERN.sub(" ", name).lower()
    for pattern, same in _SAME:
        text = pattern.sub(same, text)
    return frozenset(word for word in re.findall(r"[a-z0-9+#.]*[a-z][a-z0-9+#]*", text))


def _fit(asked: frozenset[str], name: str) -> float:
    """How well a title answers the words asked for: 0 when it misses most of the telling ones, 1 when it is the same title."""
    has, telling = _words(name), asked - _COMMON
    if len(telling & has) * 2 < len(telling) or not telling and asked != has:
        return 0
    weight = lambda words: sum(.25 if word in _COMMON else 1 for word in words)
    return 2 * weight(asked & has) / weight([*asked, *has])


def find(name: str, known: Sequence[Role], intern: bool | None = None) -> Role | None:
    """The role somebody means among the lists there are. Without a panel for the internship it is the full-time role, so look at `.intern`."""
    wanted = bool(_INTERN.search(name)) if intern is None else intern
    vocabulary = {word for role in known for title in (role.role, *role.aliases) for word in _words(title)}
    asked = frozenset(next(iter(get_close_matches(word, vocabulary, 1, .84)), word) if len(word) > 4 and word not in vocabulary else word for word in _words(name))
    fits = {role: max(_fit(asked, title) for title in (role.role, *role.aliases)) for role in known} if asked else {}
    best = max(fits, key=lambda role: (fits[role] > 0, role.intern == wanted, fits[role], role.videos), default=None)
    return best if best and fits[best] else None


# ---- reading a line ----------------------------------------------------------------------------------------------------

_BONUS = re.compile(r"^(?:bonus(?: points)?(?: for)?|(?:rare but )?nice to have|extra credit|rare)\b\s*:?\s*", re.I)
_LABEL = re.compile(r"^(?:(?:and )?one of(?: the following| these)?(?: \w+)?|basic (?:swe|ai)|both|(?:basic )?knowledge of(?: tech stack)?|basic knowledge of (?:the )?(?:tech stack|industry|cybersecurity/it support)|basic industry knowledge)\s*(?::|(?=\()|$)\s*", re.I)
_DEGREE = re.compile(r"^(?:degree|education|bachelor|master|ph\.?d|b\.?[as]\b|m\.?s\b(?! ?(?:office|excel|project|word|power|suite|sol))|(?:associates|high ?school|ged|diploma)\b)", re.I)
_TRAITS = {label: re.compile(pattern, re.I) for label, pattern in {
    "Working with others": r"with others|team ?work|working together|on a team|collaborat",
    "Taking direction and criticism": r"direction|criticism|feedback",
    "Explaining technical work to non-technical people": r"non-? ?tech|(?:explain|communicat|speak|present)\w* .*(?:topics|concepts|details|clearly|stakeholders|audience|levels|simple)",
    "Cross-functional work": r"cross-? ?function|matrixed",
    "Several tasks and deadlines": r"multi-? ?task|deadline|multiple (?:active )?projects",
}.items()}
_SOFTER = {label: re.compile(pattern, re.I) for label, pattern in {  # counted only when nothing above fits
    "Working with stakeholders": r"stakeholder|influenc", "Leadership": r"\blead(?:ership)?\b", "Solving problems": r"\bsolv|problem", "Attention to detail": r"attention to detail|organi[sz]ational", "Clear communication": r"communicat"}.items()}
_LABELS = frozenset({*_TRAITS, *_SOFTER})
_JOINED = re.compile(r"\b(?:C/C\+\+|CI/CD|TCP/IP|UI/UX|UX/UI|A/B|AI/ML|HW/SW|LAN/WAN|SI/PI|PL/SQL)", re.I)
_LEADING = re.compile(r"^(?:(?:and|or|using|including|such as|i\.e\.?|e\.g\.?|its|any|the|if|knowledge of|other|basic|experience (?:with|in))\s+)+", re.I)
_EMPTY = re.compile(r"^(?:|etc\.?|(?:its )?(?:key)?words|cert|any|i\.e\.?|e\.g\.?|preferred|i can't .*|sometimes|similar|one of these|tools|advanced|normal|very nice to have|not brag|start up only|with .*|\W+)$", re.I)
_NAMES = {"restful api": "REST API", "restful apis": "REST API", "rest apis": "REST API", "rest": "REST API", "restful": "REST API", "react.js": "React", "react js": "React", "vue.js": "Vue", "llms": "LLM", "nodejs": "Node.js", "node": "Node.js",
          "nextjs": "Next.js", "ml": "Machine Learning", "real time operating system": "RTOS", "oop": "Object-oriented programming", "object-oriented programming": "Object-oriented programming", "iac": "Infrastructure as Code",
          "language": LANGUAGE, "languages": LANGUAGE, "coding language": LANGUAGE, "apis": "API", "springboot": "Spring Boot", "fast api": "FastAPI", "langraph": "LangGraph"}


def _part(text: str) -> list[str]:
    """The things named between two commas, brackets or colons."""
    text = text.strip().rstrip(".")
    if _DEGREE.match(text) and " and " not in text:
        return [DEGREE]
    if found := [label for label, pattern in _TRAITS.items() if pattern.search(text)] or [label for label, pattern in _SOFTER.items() if pattern.search(text)][:1]:
        return found
    if re.search(r"\bindustry\b", text, re.I):
        return [INDUSTRY]
    pieces = re.split(r"/|\s+(?:and/or|or|and)\s+", _JOINED.sub(lambda m: m[0].replace("/", "\0"), text), flags=re.I)
    pieces = [_LEADING.sub("", piece.replace("\0", "/").strip().rstrip(".")).strip() for piece in pieces]
    return [DEGREE if _DEGREE.match(piece) else _NAMES.get(piece.lower(), piece) for piece in pieces if not _EMPTY.match(piece)]


def _terms(text: str) -> tuple[str, ...]:
    text = re.sub(r"^(degree)\s*\([^)]*\)", r"\1", _LABEL.sub("", _BONUS.sub("", text)), flags=re.I)
    return tuple({term.lower(): term for part in re.split(r"[,;:()]", text)[::-1] for term in _part(part)[::-1]}.values())[::-1] or (text,)


def _ask(text: str, videos: int) -> Ask:
    terms = _terms(text)
    kind = "bonus" if _BONUS.match(text) else "degree" if set(terms) == {DEGREE} else "trait" if set(terms) <= _LABELS else "skill"
    return Ask(text, terms, kind, videos)


def asks(role: Role) -> list[Ask]:
    """The newest panel in its own order, then older lines that at least a fifth of the role's videos showed and that name something new."""
    counts = dict(role.repeated)
    found = [_ask(text, counts.get(text, 1)) for text in role.latest.asks]
    seen = {term.lower() for ask in found for term in ask.terms} | {LANGUAGE.lower(), INDUSTRY.lower(), "library", "tech stack"}
    for text, videos in role.repeated:
        ask = _ask(text, videos)
        if text not in role.latest.asks and videos >= max(2, role.videos / 5) and not {term.lower() for term in ask.terms} <= seen:
            found.append(ask)
            seen |= {term.lower() for term in ask.terms}
    return found
