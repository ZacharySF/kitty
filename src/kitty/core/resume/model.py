"""The résumé source file: what the document says, independent of how any template draws it."""
from __future__ import annotations

import difflib
import functools
import re
from collections.abc import Iterator
from dataclasses import dataclass, replace
from pathlib import Path

import yaml

MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
TEMPLATES = ("classic", "house", "office", "modern", "ledger", "compact", "academic", "executive", "signature", "plain")

_INLINE = re.compile(
    r"\*\*(?P<bold>\S(?:.*?\S)?)\*\*(?!\*)"
    r"|(?<![\w*])\*(?P<italic>[^\s*](?:[^*]*[^\s*])?)\*(?![\w*])"
    r"|\[(?P<label>[^\]]+)\]\((?P<url>(?:[^()\s]|\([^()\s]*\))+)\)")
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
_BARE_URL = re.compile(r"(?:https?://)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:/\S*)?", re.I)
_DATE = re.compile(r"(\d{4})(?:-(0[1-9]|1[0-2]))?")
_NAMED_MONTH = re.compile(r"([a-z]{3,9})\.? (\d{4})", re.I)
_NUMBERED_MONTH = re.compile(r"(0?[1-9]|1[0-2])/(\d{4})")
_MONTH_NAMES = "january february march april may june july august september october november december".split()
_TERMS = {"spring": (1, 5), "summer": (5, 8), "fall": (8, 12), "autumn": (8, 12), "winter": (1, 12)}  # winter opens one year at one school and closes it at another
_TERM = re.compile(rf"({'|'.join(_TERMS)}) (\d{{4}})", re.I)


class ResumeError(ValueError):
    """The source file is wrong; the message says where and how to fix it."""


@dataclass(frozen=True)
class Run:
    text: str
    bold: bool = False
    italic: bool = False
    url: str | None = None


@dataclass(frozen=True)
class Line:
    """One bullet or list item, and the bank facts it was written from."""
    text: str
    facts: tuple[str, ...] = ()

    @property
    def runs(self) -> list[Run]:
        return runs(self.text)

    @property
    def plain(self) -> str:
        return plain(self.text)


@dataclass(frozen=True)
class Contact:
    text: str
    url: str | None


@dataclass(frozen=True)
class Entry:
    title: str
    org: str = ""
    location: str = ""
    dates: str = ""
    start: str = ""
    end: str = ""
    tags: tuple[str, ...] = ()
    url: str | None = None
    note: str = ""
    bullets: tuple[Line, ...] = ()
    roles: tuple[Entry, ...] = ()


@dataclass(frozen=True)
class Group:
    label: str
    items: tuple[str, ...]


@dataclass(frozen=True)
class Section:
    title: str
    text: str = ""
    entries: tuple[Entry, ...] = ()
    groups: tuple[Group, ...] = ()
    items: tuple[Line, ...] = ()
    lead: str = ""
    newpage: bool = False


@dataclass(frozen=True)
class Layout:
    template: str = "classic"
    page: str = "letter"
    pages: int = 1
    dates: str = ""
    lead: str = ""
    accent: str = ""
    spacing: float | None = None  # 0 tight … 1 roomy; None lets the builder fit it


@dataclass(frozen=True)
class Resume:
    name: str
    contact: tuple[Contact, ...]
    sections: tuple[Section, ...]
    headline: str = ""
    lang: str = "en-US"
    layout: Layout = Layout()
    bank: str = ""
    posting: str = ""
    about: str = ""  # what this version is for; never printed
    save_as: str = ""  # where the finished file goes, relative to the source and without an ending; {version} is the source's name


def texts(resume: Resume) -> Iterator[tuple[str, str]]:
    """Everything a finished document prints, each with the place it came from."""
    yield "name", resume.name
    yield "headline", resume.headline
    yield from (("contact", item.text) for item in resume.contact)
    for section in resume.sections:
        yield section.title, section.title
        yield section.title, plain(section.text)
        for entry in section.entries:
            for part in (entry, *entry.roles):
                where = f"{section.title} › {plain(part.title) or part.org}"
                shown = (plain(part.title), part.org, plain(part.note), address(part.url or ""), *part.tags, *(line.plain for line in part.bullets))
                yield from ((where, text) for text in shown)
                yield f"{where} › location", part.location
                yield f"{where} › dates", part.dates
        for group in section.groups:
            yield from ((section.title, text) for text in (group.label, *group.items))
        yield from ((section.title, line.plain) for line in section.items)


def shows_dates(layout: Layout, entry: Entry) -> bool:
    """The house look prints an entry's tools where its dates would go, unless the source asks for dates."""
    return layout.template != "house" or layout.dates in ("right", "inline") or not entry.tags


def runs(text: str) -> list[Run]:
    """Split `**bold**`, `*italic*` and `[label](url)`, nested or not; everything else is literal."""
    found, at = [], 0
    for match in _INLINE.finditer(text):
        if match.start() > at:
            found.append(Run(text[at:match.start()]))
        inside, style = ((match["bold"], {"bold": True}) if match["bold"] else (match["italic"], {"italic": True}) if match["italic"]
                         else (match["label"], {"url": _url(match["url"])}))
        found += [replace(run, **style) for run in runs(inside)]
        at = match.end()
    if at < len(text):
        found.append(Run(text[at:]))
    return found


def plain(text: str) -> str:
    """The text as read, without its markup."""
    return "".join(run.text for run in runs(text))


def read_date(value) -> str | None:
    """Any usual way to write a date in one spelling: `2025-09`, `2025`, `Fall 2025` or `present`; None when it is not a date."""
    text = str(value).strip()
    if _TERM.fullmatch(text):
        return text.capitalize()
    if text.lower() in ("present", "current", "now", "today", "ongoing"):
        return "present"
    if named := _NAMED_MONTH.fullmatch(text):
        month = next((i for i, name in enumerate(_MONTH_NAMES, 1) if name.startswith(named[1].lower())), 0)
        return f"{named[2]}-{month:02}" if month else None
    if numbered := _NUMBERED_MONTH.fullmatch(text):
        return f"{numbered[2]}-{int(numbered[1]):02}"
    text = re.sub(r"(?<=^\d{4}-\d\d)-\d\d$", "", text)  # a full date keeps its month
    return text if _DATE.fullmatch(text) else None


def _span(date: str) -> tuple[tuple[int, int], tuple[int, int]]:
    """The first and last month a written date can mean."""
    if term := _TERM.fullmatch(date):
        first, last = _TERMS[term[1].lower()]
        return (int(term[2]), first), (int(term[2]), last)
    year, month = _DATE.fullmatch(date).groups()
    return (int(year), int(month or 1)), (int(year), int(month or 12))


def dates_agree(shown: str, record: str) -> bool:
    """True when `shown` says the same as the record or less; a month the record does not have is not agreement."""
    if "present" in (shown, record):
        return shown == record
    (first, last), (start, end) = _span(shown), _span(record)
    if shown.startswith("Winter") and start == end and 3 < start[1] < 12:
        return False
    return first <= start and end <= last


def _month(value: str) -> str:
    if value == "present":
        return "Present"
    if _TERM.fullmatch(value):
        return value
    year, month = _DATE.fullmatch(value).groups()
    return f"{MONTHS[int(month) - 1]} {year}" if month else year


def date_range(fields: dict) -> str:
    """The one spelling of a date range used everywhere: `May 2026 – Aug 2026`."""
    if fields.get("dates"):
        return str(fields["dates"])
    start, end = str(fields.get("start") or ""), str(fields.get("end") or "")
    if fields.get("expected") and end:
        return f"{_month(start)} – {_month(end)} (expected)" if start else f"Expected {_month(end)}"
    if start and end and start != end:
        return f"{_month(start)} – {_month(end)}"
    return _month(start or end) if start or end else ""


_SHORT = {"as": "associate of science", "aas": "associate of applied science", "bs": "bachelor of science", "bsc": "bachelor of science", "ba": "bachelor of arts",
          "bba": "bachelor of business administration", "beng": "bachelor of engineering", "ms": "master of science", "msc": "master of science", "ma": "master of arts",
          "mba": "master of business administration", "meng": "master of engineering", "phd": "doctor of philosophy"}
_DEGREE = re.compile(r"\b((?:associate|bachelor|master|doctor) of (?:applied science|science|arts|business administration|engineering|philosophy))(?:,| in)? (?=\w)")


def spelling(name: str) -> str:
    """One spelling for differences that change nothing: quotes, dashes, B.S. and BS and Bachelor of Science, & and 'and'."""
    name = re.sub(r"[‘’]", "'", re.sub(r"[–—]", "-", name)).replace("&", " and ").casefold()
    name = re.sub(r"\ba\.s\.", "associate of science", name).replace(".", "")
    name = re.sub(r"\b(?:%s)\b(?= )" % "|".join(key for key in _SHORT if key != "as"), lambda m: _SHORT[m[0]], " ".join(name.split()))
    return _DEGREE.sub(r"\1, ", name)


def _keys(data, allowed: str, where: str) -> None:
    if not isinstance(data, dict):
        raise ResumeError(f"{where}: expected fields, found {data!r}")
    names = allowed.split()
    for key in data:
        if key not in names:
            if key == "use":
                raise ResumeError(f"{where}: 'use' takes a block from another file; name that file at the top with 'base: common.yaml'")
            close = difflib.get_close_matches(str(key), names, 1)
            hint = f"; did you mean '{close[0]}'?" if close else f"; use one of: {', '.join(names)}"
            raise ResumeError(f"{where}: unknown key '{key}'{hint}")


def _text(value, where: str) -> str:
    if isinstance(value, dict):
        raise ResumeError(f"{where}: YAML read this line as a mapping because it contains ': '; quote the whole line")
    if value is None:
        return ""
    if isinstance(value, list):
        raise ResumeError(f"{where}: expected one line of text, found a list")
    return " ".join(str(value).split())


def _list(value, where: str) -> list:
    if value is None:
        return []
    if not isinstance(value, list):
        raise ResumeError(f"{where}: expected a list")
    return value


def _line(value, where: str) -> Line:
    if isinstance(value, dict) and "text" in value:
        _keys(value, "text from", where)
        facts = value.get("from") or []
        return Line(_text(value["text"], where), tuple([facts] if isinstance(facts, str) else map(str, facts)))
    return Line(_text(value, where))


def _flag(data: dict, key: str, where: str) -> bool:
    value = str(data.get(key) or "false").lower()
    if value not in ("true", "false", "yes", "no"):
        raise ResumeError(f"{where}.{key}: write true or false, not {data[key]!r}")
    return value in ("true", "yes")


def _date(data: dict, key: str, where: str) -> str:
    value = data.get(key)
    if value in (None, ""):
        return ""
    date = read_date(value)
    if date is None or date == "present" and key == "start":
        raise ResumeError(f"{where}.{key}: write dates as YYYY-MM, YYYY or 'Fall 2025'{', or present' if key == 'end' else ''}, not {str(value)!r}")
    return date


_ENTRY = "title org location start end expected dates tags url note bullets roles"
_ROLE = "title start end expected dates note bullets"


def _entry(data, where: str, allowed: str = _ENTRY) -> Entry:
    _keys(data, allowed, where)
    start, end = _date(data, "start", where), _date(data, "end", where)
    if start and end and end != "present" and _span(end)[1] < _span(start)[0]:
        raise ResumeError(f"{where}: ends before it starts ({start} to {end})")
    expected = _flag(data, "expected", where)
    if expected and end in ("", "present"):
        raise ResumeError(f"{where}.expected: needs an end date still to come, such as end: 2029-05")
    roles = tuple(_entry(role, f"{where}.roles[{i}]", _ROLE) for i, role in enumerate(_list(data.get("roles"), f"{where}.roles")))
    if roles:
        if misplaced := [key for key in ("title", "tags", "url", "bullets") if data.get(key)]:
            raise ResumeError(f"{where}: {', '.join(misplaced)} belong inside a role when roles are listed")
        if not data.get("org"):
            raise ResumeError(f"{where}: needs an org above its roles")
    title = _text(data.get("title"), f"{where}.title")
    if not title and not roles:
        raise ResumeError(f"{where}: needs a title")
    return Entry(
        title=title, org=_text(data.get("org"), f"{where}.org"),
        location=_text(data.get("location"), f"{where}.location"),
        dates=_text(data.get("dates"), f"{where}.dates") or date_range({"start": start, "end": end, "expected": expected}), start=start, end=end,
        tags=tuple(filter(None, (_text(tag, f"{where}.tags[{i}]") for i, tag in enumerate(_list(data.get("tags"), f"{where}.tags"))))),
        url=_url(_text(data["url"], f"{where}.url")) if data.get("url") else None, note=_text(data.get("note"), f"{where}.note"),
        bullets=_lines(data, "bullets", where), roles=roles)


def _lines(data: dict, key: str, where: str) -> tuple[Line, ...]:
    read = (_line(value, f"{where}.{key}[{i}]") for i, value in enumerate(_list(data.get(key), f"{where}.{key}")))
    return tuple(line for line in read if line.text)


def _section(data, where: str) -> Section:
    _keys(data, "title text entries groups items lead newpage", where)
    kinds = [kind for kind in ("text", "entries", "groups", "items") if data.get(kind)]
    if len(kinds) != 1:
        raise ResumeError(f"{where}: needs exactly one of text, entries, groups, items; found {kinds or 'none'}")
    title = _text(data.get("title"), f"{where}.title")
    if not title:
        raise ResumeError(f"{where}: needs a title")
    groups = []
    for i, group in enumerate(_list(data.get("groups"), f"{where}.groups")):
        at = f"{where}.groups[{i}]"
        _keys(group, "label items", at)
        label = _text(group.get("label"), f"{at}.label")
        items = tuple(filter(None, (_text(item, f"{at}.items[{j}]") for j, item in enumerate(_list(group.get("items"), f"{at}.items")))))
        if not label or not items:
            raise ResumeError(f"{at}: needs a label and items; for one plain line use the section's 'text'")
        groups.append(Group(label, items))
    return Section(
        title=title, text=_text(data.get("text"), f"{where}.text"),
        entries=tuple(_entry(e, f"{where}.entries[{i}]") for i, e in enumerate(_list(data.get("entries"), f"{where}.entries"))),
        groups=tuple(groups),
        items=_lines(data, "items", where),
        lead=_choice(data, "lead", ("title", "org"), where), newpage=_flag(data, "newpage", where))


def _choice(data: dict, key: str, allowed: tuple[str, ...], where: str) -> str:
    value = data.get(key)
    if value in (None, ""):
        return ""
    if value not in allowed:
        raise ResumeError(f"{where}.{key}: use one of {', '.join(allowed)}, not {value!r}")
    return value


def _url(text: str) -> str:
    if _EMAIL.fullmatch(text):
        return f"mailto:{text}"
    return text if re.match(r"[a-z]+:", text, re.I) else f"https://{text}"


def address(url: str) -> str:
    """A link as printed: extraction drops addresses hidden behind a label."""
    return re.sub(r"^(?:https?://(?:www\.)?|mailto:)|/$", "", url)


def _contact(value, where: str) -> Contact:
    if isinstance(value, dict):
        _keys(value, "text url", where)
        url = _url(_text(value["url"], f"{where}.url")) if value.get("url") else None
        return Contact(_text(value.get("text"), where) or address(url or ""), url)
    text = _text(value, where)
    linked = _EMAIL.fullmatch(text) or _BARE_URL.fullmatch(text)
    return Contact(text, _url(text) if linked else None)


def _contrast(colour: str) -> float:
    """How far a hex colour stands out from white paper: 21 is black, 7 the least that stays readable in print and small type."""
    red, green, blue = (c / 12.92 if (c := int(colour[i:i + 2], 16) / 255) <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for i in (1, 3, 5))
    return 1.05 / (0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05)


def _layout(data) -> Layout:
    if not data:
        return Layout()
    _keys(data, "template page pages dates lead accent spacing", "layout")
    pages = _text(data.get("pages", 1), "layout.pages")
    if not re.fullmatch(r"[1-9]\d?", pages):
        raise ResumeError(f"layout.pages: expected a page count, not {pages!r}")
    accent = _text(data.get("accent"), "layout.accent")
    if accent and not re.fullmatch(r"#[0-9a-fA-F]{6}", accent):
        raise ResumeError("layout.accent: use a hex colour such as '#1f4e79' (quoted, because # starts a YAML comment)")
    if accent and _contrast(accent) < 7:
        raise ResumeError(f"layout.accent: {accent} is too pale to read in print ({_contrast(accent):.1f}:1 against white, 7:1 needed); choose a darker one")
    spacing = _text(data.get("spacing"), "layout.spacing")
    if spacing and not re.fullmatch(r"0(?:\.\d+)?|1(?:\.0+)?", spacing):
        raise ResumeError(f"layout.spacing: a number from 0 (tight) to 1 (roomy), not {spacing!r}; leave it out and the builder fits it")
    template, dates = _choice(data, "template", TEMPLATES, "layout") or "classic", _choice(data, "dates", ("right", "inline", "none", "jobs"), "layout")
    if dates == "none" and template != "house":
        raise ResumeError("layout.dates: 'none' needs template: house, which prints tools in their place; every other look would just lose the dates")
    return Layout(template=template, page=_choice(data, "page", ("letter", "a4"), "layout") or "letter", pages=int(pages), dates=dates,
                  lead=_choice(data, "lead", ("title", "org"), "layout"), accent=accent, spacing=float(spacing) if spacing else None)


def parse(data) -> Resume:
    _keys(data, "name headline contact sections layout lang bank posting about save_as", "résumé")
    name = _text(data.get("name"), "name")
    if not name:
        raise ResumeError("name: missing")
    listed = [piece for value in _list(data.get("contact"), "contact")
              for piece in (re.split(r"\s+[|·•]\s+", value) if isinstance(value, str) else [value]) if piece]
    for i, (before, value) in enumerate(zip(listed, listed[1:]), 1):
        if isinstance(value, str) and re.fullmatch(r"[A-Z]{2}", value):
            raise ResumeError(f"contact[{i}]: '{value}' was split from its city by a comma; quote '{before}, {value}'")
    contact = tuple(_contact(c, f"contact[{i}]") for i, c in enumerate(listed))
    sections = tuple(_section(s, f"sections[{i}]") for i, s in enumerate(_list(data.get("sections"), "sections")))
    if not sections:
        raise ResumeError("sections: missing")
    lang = _text(data.get("lang"), "lang") or "en-US"
    if not re.fullmatch(r"[a-z]{2,3}(?:-[A-Z]{2})?", lang):
        raise ResumeError(f"lang: use a code such as en-US, en-GB or de-DE, not {lang!r}")
    layout = _layout(data.get("layout"))
    if layout.dates == "jobs":  # dates at the right, with none beside projects
        layout, sections = replace(layout, dates="right"), tuple(
            replace(section, entries=tuple(replace(entry, dates="", start="", end="") for entry in section.entries)) if "project" in section.title.lower() else section
            for section in sections)
    return Resume(name=name, headline=_text(data.get("headline"), "headline"), contact=contact, sections=sections,
                  lang=lang, layout=layout, bank=_text(data.get("bank"), "bank"), posting=_text(data.get("posting"), "posting"),
                  about=_text(data.get("about"), "about"), save_as=_text(data.get("save_as"), "save_as"))


class _AsTyped(yaml.SafeLoader):
    """YAML whose values stay the text the person typed: NO is a province, 3.10 a version, 07700900123 a phone number.

    Content that YAML would drop without a word (text after ' #', the first of two equal keys) is refused instead.
    """
    yaml_implicit_resolvers = {first: [rule for rule in rules if rule[0].endswith(":null")] for first, rules in yaml.SafeLoader.yaml_implicit_resolvers.items()}

    def construct_scalar(self, node):
        mark = node.end_mark
        if node.style is None and (dropped := re.match(r"[ \t]+(#[^\s#].*)", mark.buffer[mark.pointer:].partition("\n")[0])):
            raise ResumeError(f"line {mark.line + 1}: YAML drops '{dropped[1].strip()}' as a comment; quote the whole line, or put a space after the # if it is one")
        return super().construct_scalar(node)

    def construct_mapping(self, node, deep=False):
        seen: set[str] = set()
        for key in (key for key, _ in node.value if isinstance(key, yaml.ScalarNode)):
            if key.value in seen:
                raise ResumeError(f"line {key.start_mark.line + 1}: '{key.value}' is written twice in the same place, and only the last would count; merge them")
            seen.add(key.value)
        return super().construct_mapping(node, deep)


def read_text(path: str | Path) -> str:
    return decoded(Path(path).read_bytes())


def decoded(data: bytes) -> str:
    """Text in whatever encoding the person's editor saved it."""
    if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return data.decode("utf-16")
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("cp1252", errors="replace")


@functools.lru_cache(maxsize=64)
def _parsed(text: str):
    """The same text is read once, however many versions share it, so nobody may change what this returns."""
    return yaml.load(text, _AsTyped)


def read_yaml(path: str | Path, texts: dict[Path, str] | None = None):
    """A YAML file from disk, or its text from `texts` when an editor holds a newer one."""
    try:
        return _parsed(texts[Path(path)] if texts and Path(path) in texts else read_text(path))
    except yaml.YAMLError as error:
        mark = getattr(error, "problem_mark", None)
        raise ResumeError(f"{path}{f', line {mark.line + 1}' if mark else ''}: {getattr(error, 'problem', None) or 'not valid YAML'}. A text with ': ' in it or a symbol first needs quotes around it") from None
    except ResumeError as error:
        raise ResumeError(f"{path}, {error}") from None


def _shared(node, blocks: dict, where: str):
    """`use: name` becomes the base file's block of that name. Keys beside it win; `lines` picks from the block's lines by name, in that order."""
    if isinstance(node, list):
        return [_shared(item, blocks, f"{where}[{i}]") for i, item in enumerate(node)]
    if not isinstance(node, dict):
        return node
    if "use" not in node:
        return {key: _shared(value, blocks, f"{where}.{key}") for key, value in node.items()}
    name = node["use"]
    if name not in blocks:
        raise ResumeError(f"{where}: the base has no shared block '{name}'; it has {', '.join(blocks) or 'none'}")
    block = _shared(blocks[name], {key: value for key, value in blocks.items() if key != name}, f"shared.{name}")
    lines, wanted = block.pop("lines", None), node.get("lines")
    if lines is None and wanted:
        raise ResumeError(f"{where}: shared block '{name}' has no lines to pick from")
    if lines is not None:
        if missing := [line for line in wanted or () if line not in lines]:
            raise ResumeError(f"{where}: shared block '{name}' has no line '{missing[0]}'; it has {', '.join(lines)}")
        block["bullets"] = [lines[line] for line in wanted or lines]
    return block | {key: _shared(value, blocks, f"{where}.{key}") for key, value in node.items() if key not in ("use", "lines")}


def _with_base(data: dict, home: Path, texts: dict[Path, str] | None) -> dict:
    """A version laid over the file it shares with its siblings."""
    base = read_yaml(home, texts)
    _keys(base, "name headline contact layout lang bank save_as shared", home.name)
    blocks, base = base.get("shared") or {}, {key: value for key, value in base.items() if key != "shared"}
    if base.get("bank"):
        base["bank"] = str(home.parent.resolve() / base["bank"])
    merged = base | data | {"layout": (base.get("layout") or {}) | (data.get("layout") or {})}
    return merged | {"sections": _shared(data.get("sections"), blocks, "sections")}


def load(path: str | Path, texts: dict[Path, str] | None = None) -> Resume:
    data = read_yaml(path, texts)
    if isinstance(data, dict) and "base" in data:
        base, data = data["base"], {key: value for key, value in data.items() if key != "base"}
        data = _with_base(data, Path(path).parent / base, texts) if base else data
    return parse(data)
