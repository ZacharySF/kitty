"""Trace a résumé to the fact bank: figures, names, verbs of ownership, titles, dates, places, status and skills.

A rewrite that reads better by saying more than the facts do is the most common failure of generated résumés, and a
reader cannot see it. This check can, because the bank holds only what the person confirmed. It compares words and
figures, so it cannot tell whether a true figure hangs on the right thing or whether an ordinary word is fair.
"""
from __future__ import annotations

import re
from collections.abc import Iterable, Iterator

from . import terms
from .amounts import Amount, amounts, firmer, unbacked
from .bank import ROLES, Bank, Fact, Record, Wish
from .check import MOMENT
from .finding import Finding
from .model import Entry, Layout, Line, Resume, dates_agree, plain, read_date, shows_dates, spelling, texts
from .terms import backed, mentions, nameless, proven, strangers

# What each verb says about the person's share of the work. tools.md prints this table; a test keeps the two equal.
VERBS = {
    "assisted": "assist aid help support shadow",
    "contributed": "contribute collaborate participate co-author co-develop co-design partner join",
    "implemented": "implement build write develop create make code program produce construct fabricate assemble deliver ship launch rewrite rebuild",
    "designed": "design architect devise invent conceive engineer",
    "owned": "own found co-found establish pioneer originate",
    "led": "lead co-lead direct head supervise chair captain",
    "owned or led": "manage oversee spearhead orchestrate champion",
}
_BACKED_BY = {kind: set(ROLES[ROLES.index(kind):]) for kind in ROLES[:4]} | {"owned": {"owned"}, "led": {"led"}, "owned or led": {"owned", "led"}}
_IRREGULAR = {"build": "built", "write": "wrote", "make": "made", "lead": "led", "co-lead": "co-led", "oversee": "oversaw", "rewrite": "rewrote",
              "rebuild": "rebuilt", "program": "programmed", "ship": "shipped"}
_PAST = {_IRREGULAR.get(verb) or verb + ("d" if verb.endswith("e") else "ed"): (kind, verb) for kind, verbs in VERBS.items() for verb in verbs.split()}
# "Found 7 bugs" is the past of "find", so the bare form of "found" claims nothing.
_PRESENT = {form: (kind, verb) for kind, verbs in VERBS.items() for verb in verbs.split() if verb != "found"
            for form in (verb, verb + ("es" if verb.endswith(("sh", "ch")) else "s"))}
# Also nouns or adjectives ("Lead time fell", "Direct care for 12 residents"), so they count as verbs only before an object.
_NOUNS = set("aid help support shadow partner design code program produce engineer architect ship launch own lead direct head chair captain champion pioneer build".split())
_OBJECT = re.compile(r"\s+(?:the|a|an|all|every|each|its|their|daily|weekly|monthly|\d+)\b", re.I)
_OPENING = re.compile(r"(?:[\w-]+ly,? )?([A-Za-z-]+)")
_LATER = re.compile(r"(?:[,&]|\b(?:and|then|who|also|I|has|have))\s+(?:[\w-]+ly )?([a-z-]+)(?! by\b)")

_QUALIFIERS = {
    "a prototype or draft": r"prototyp\w*|(?<!private )pilot(?! (?:licen|certificate|in training))|beta(?!-? ?blocker)|draft|proof of concept|mock-?up|propos(?:al|ed)",
    "a simulation": r"simulat\w*|emulat\w*|synthetic|backtest\w*|paper[- ]trad\w*",
    "a projection": r"project(?:ed|ions?)|forecast(?:ed)?|calculated|theoretical\w*|on paper",
}
_RANK = r"chief|c[eftio]o|president|vp|director|head|senior|principal|manager|supervisor|architect|attorney|physician|nurse|engineer|founder|executive|scientist|professor"
_RANKS = re.compile(rf"\b(?:(assistant|associate|deputy|vice|junior)[\s-]+)?({_RANK})\b", re.I)
# A claim of standing, and what in the record would show it.
_CREDENTIALS = {re.compile(claim, re.I): re.compile(proof, re.I) for claim, proof in {
    r"\bcertif\w+": r"\bcertif\w+",
    r"\blicen[sc]ed\b|\blicen[sc]ure\b": r"\blicen[sc]\w+",
    r"\bregistered\b": r"\bregist\w+",
    r"\bclearance\b": r"\bclearance\b",
    r"\bexpert(?:s|ise)?\b": r"\bexpert\w*",
    r"\bdoctora(?:te|l)\b|\bdoctor of\b": r"\bdoctora\w+|\bdoctor of\b|(?-i:\bPh\.?D)",
    r"\bmaster[’']?s\b|\bmaster of\b": r"\bmaster[’']?s\b|\bmaster of\b|(?-i:\bM\.?(?:S|A|BA|Eng)\b)",
    r"\bbachelor[’']?s\b|\bbachelor of\b": r"\bbachelor|(?-i:\bB\.?(?:S|A|BA|Eng)\b)",
    r"\bfluent\w*|\bbilingual\b|\bnative speaker\b": r"\bfluen\w+|\bbilingual\b|\bnative\b",
    r"\baward[- ]winning\b": r"\baward|\bprize|\bwon\b|\bmedal",
    r"\bpatent\w*": r"\bpatent\w*",
}.items()}
_HOPING = re.compile(r"\b(?:student|candidate|aspiring|seeking|looking for|available|future|intern|trainee|(?:new|recent) graduate|graduating)\b|^graduate\b", re.I)
_NOT_DONE = re.compile(r"\b(?:design[- ]stage|plann?(?:ed|ing|s to)|proposed|specif(?:ied|ying|ication)|spec|in progress|ongoing|in design|under way|designing|intended)\b", re.I)
_DROPPED = re.compile(r"\d credits|not completed|incomplete|unfinished|withdrew", re.I)
_STUDY = re.compile(r"(?:coursework|studies|study|credits) (?:toward|towards|in) (?:an? )?", re.I)
_LIMIT = re.compile(r"\b(?:intended|pending|acting|interim|honorary|not completed|incomplete|unfinished|planned|design stage|in progress)\b", re.I)
_LABEL = re.compile(r"\s*(?:\(|[—–-]\s*)(?:design stage|in design|(?:work )?in progress|planned|proposed|ongoing|intended|part[- ]time|full[- ]time|contract|temporary|seasonal|"
                    r"volunteer|freelance|remote)\)?$", re.I)

# ---- what a text claims ----------------------------------------------------------------------

def _claimed(text: str) -> list[tuple[str, str, str]]:
    """Each verb that claims a share of the work, as (kind, verb, word used): one that opens a clause in any form, a later one in the past tense."""
    found = []
    for clause in re.split(r"(?<=[.;:!?])\s+", text):
        first = _OPENING.match(clause)
        opener = first[1].lower() if first else ""
        if opener in _PAST:
            found.append((*_PAST[opener], first[1]))
        elif opener in _PRESENT and (_PRESENT[opener][1] not in _NOUNS or re.match(r"\s+(?:and|or)\b", clause[first.end():]) or _OBJECT.match(clause, first.end())):
            found.append((*_PRESENT[opener], first[1]))
        helping = (_PRESENT.get(opener) or _PAST.get(opener) or ("", ""))[0] == "assisted"
        for later in _LATER.finditer(clause):
            word = later[1]
            if word in _PAST:
                found.append((*_PAST[word], word))
            elif word in _PRESENT and "led" in _BACKED_BY[_PRESENT[word][0]] and _PRESENT[word][0] not in ROLES[:4] and not helping and _OBJECT.match(clause, later.end()):
                found.append((*_PRESENT[word], word))
    return found


def _unrecorded(text: str, said: list[str], elsewhere: Iterable[str] = ()) -> list[str]:
    """Known tools, tools of other entries, and proper names in the text that the record does not show."""
    found = [name for name in terms.tools(text) if not any(terms.shown(name, statement) for statement in said)]
    found += [tool for tool in elsewhere if not terms.called(tool) and re.search(rf"(?<![\w+#]){re.escape(tool)}(?![\w+#])", text) and not proven(tool, said)]
    return list(dict.fromkeys([*found, *strangers(text, said)]))


# ---- the claims of one text against one part of the record -------------------------------------

def _figures(where: str, claim: str, record: str, source: str) -> list[Finding]:
    found = []
    for amount, wording in unbacked(claim, record):
        if wording:
            word = {"over": "over ", "least": "at least "}.get(amount.hedge, "")
            message = f"'{word}{amount.shown}' says more than {source}, which has '{wording}'"
        else:
            message = f"'{amount.shown}' is not in {source}. If you worked it out from them, add the working there"
        found.append(Finding("number", "error", where, message))
    return found


def _ownership(where: str, text: str, facts: list[Fact], source: str) -> list[Finding]:
    """The first verb that claims more than the roles recorded for these facts."""
    recorded = {fact.role for fact in facts if fact.role}
    held = recorded | {role for fact in facts if fact.role in ("owned", "led") for kind, _, _ in _claimed(fact.text) if kind not in ROLES[:4] for role in _BACKED_BY[kind]}
    spoken = {verb for fact in facts if not fact.role for word in re.findall(r"[a-z-]+", fact.text.lower()) for _, verb in [_PAST.get(word) or _PRESENT.get(word) or ("", "")]}
    for kind, verb, word in _claimed(text):
        if kind == "assisted" or _BACKED_BY[kind] & held or verb in spoken:
            continue
        if recorded:
            return [Finding("ownership", "error", where, f"'{word}' needs the role {kind}; {source} records '{max(recorded, key=ROLES.index)}'")]
        return [Finding("ownership", "warn", where, f"'{word}' is not how {source} puts it, and no role is recorded; ask whose work it was")]
    return []


def _standing(where: str, text: str, record: str, ranks: bool) -> list[Finding]:
    """Degrees, licences, clearances and ranks that nothing in the record shows."""
    claims = [match[0] for claim, proof in _CREDENTIALS.items() if (match := claim.search(text)) and not proof.search(record)]
    for sentence in re.split(r"(?<=[.;!?])\s+|\s[|•]\s", text) if ranks else ():
        if _HOPING.search(sentence):
            continue
        full = _RANKS.sub(lambda m: " " if m[1] else m[0], record)  # 'Assistant Manager' does not show 'manager'
        claims += [match[0] for match in _RANKS.finditer(sentence) if not mentions(match[2], full) and not (match[1] and mentions(match[0], record))]
    return [Finding("title", "error", where, f"no recorded title or fact shows '{claim}'") for claim in dict.fromkeys(claims)]


def _prose(where: str, text: str, said: list[str], facts: list[Fact], tools: Iterable[str], source: str) -> list[Finding]:
    """A headline, summary, note or bracket: text that cites no fact, held to everything recorded in its scope."""
    text = plain(text)
    if not text:
        return []
    bare, record = nameless(text, tools), " / ".join(said)
    found = []
    for sentence in re.split(r"(?<=[.;!?])\s+", bare):
        hoping = _HOPING.search(sentence)
        found += [f for f in _figures(where, sentence, record, source) if not (hoping and re.search(r"'(?:19|20)\d\d'", f.message))]
    names = _unrecorded(text, said)
    unsure = [name for name in names if not terms.called(name) and not terms.coined(name)] if where == "headline" and terms.title_case(text) else []
    found += [Finding("tool", "error", where, f"'{name}' is not recorded in {source}") for name in names if name not in unsure]
    if unsure:
        found.append(Finding("tool", "info", where, f"words {source} does not have: {', '.join(unsure)}. Make sure none is an employer, school or product"))
    return found + _ownership(where, text, facts, source) + _standing(where, text, " \n ".join(said), ranks=True)


def _flattened(text: str, facts: list[Fact]) -> set[Amount]:
    """Figures stated flatly although every cited fact that holds them calls them an estimate."""
    hedged: set[Amount] = set()
    firm: set[Amount] = set()
    for fact in facts:
        soft = set(firmer(text, fact.text, fact.estimate))
        hedged |= soft
        firm |= set(amounts(text)) - soft - {amount for amount, _ in unbacked(text, fact.text)}
    return hedged - firm


def _line(where: str, part: Entry | None, line: Line, bank: Bank, everywhere: list[str]) -> list[Finding]:
    """A bullet or list item against the facts it cites."""
    if not line.facts:
        return [Finding("untraced", "error", where, "rests on none of your facts")]
    cited, lost = [], []
    for reference in line.facts:
        home, _, name = reference.partition(".")
        record = bank.entries.get(home)
        if record and name in record.facts:
            cited.append((record, record.facts[name]))
        else:
            lost.append(Finding("missing-fact", "error", where, f"'{reference}' is not in your facts"))
    if lost:
        return lost
    text, facts, source = line.plain, [fact for _, fact in cited], " / ".join(fact.text for _, fact in cited)
    tools, homes = [tool for record, _ in cited for tool in record.tools], [record.what for record, _ in cited]
    label = f"{', '.join(line.facts)} (\"{source}\")"

    found = _figures(where, nameless(text, tools), nameless(" / ".join([source, *homes]), tools), label)
    if secret := [reference for reference, fact in zip(line.facts, facts) if fact.confidential]:
        found.append(Finding("confidential", "error", where, f"{', '.join(secret)} is marked confidential; cite a public or rounded version recorded as its own fact"))
    found += [Finding("tool", "error", where, f"'{name}' is not recorded for this entry in your facts")
              for name in _unrecorded(text, [*(fact.text for fact in facts), *tools, *homes], everywhere)]
    found += _ownership(where, text, facts, ", ".join(line.facts)) + _standing(where, text, " \n ".join([source, *homes, *tools]), ranks=False)
    dropped = ["an estimate"] if _flattened(text, facts) else []
    dropped += [meaning for meaning, pattern in _QUALIFIERS.items() if re.search(rf"\b(?:{pattern})\b", source, re.I) and not re.search(rf"\b(?:{pattern})\b", text, re.I)]
    found += [Finding("qualifier", "warn", where, f"the fact is {meaning}; the line drops that: \"{source}\"") for meaning in dropped]
    planned = any((fact.status or record.status) in ("planned", "design") for record, fact in cited)
    if planned and not _NOT_DONE.search(" ".join([text, part.title, part.note, part.dates] if part else [text])):
        found.append(Finding("status", "error", where, "your facts call this planned; the line reads as finished work"))
    return found


# ---- headings ----------------------------------------------------------------------------------

def _titled(title: str, what: str) -> bool:
    """The whole recorded title: 'Manager' is not what 'Assistant Manager, Corner Store' says. 'Coursework in Economics' claims less than the degree."""
    if study := _STUDY.match(title):
        return _placed(title[study.end():], what)
    title = re.escape(spelling(_enrolled(title)))
    return bool(title) and re.search(rf"(?:^|[,;:(|/]\s*|\s-\s|\bat\s){title}(?=$|\s*[,;:)(|/]|\s-\s|\sat\s)", spelling(what)) is not None


def _placed(name: str, what: str) -> bool:
    return bool(name) and re.search(rf"(?<!\w){re.escape(spelling(name))}(?!\w)", spelling(what)) is not None


def _enrolled(title: str) -> str:
    return re.sub(r"\b(?:degree )?program(?:me)? in\b", "in", title)


def _bare_title(part: Entry) -> str:
    return _LABEL.sub("", plain(part.title))


def home(part: Entry, org: str, bank: Bank) -> str | None:
    """The bank entry a heading describes: same title and employer, else the one its bullets cite, else the same employer."""
    title, cited = _bare_title(part), {reference.partition(".")[0] for bullet in part.bullets for reference in bullet.facts}
    placed = [key for key, record in bank.entries.items() if _placed(org, record.what)]
    titled = [key for key, record in bank.entries.items() if _titled(title, record.what) and (not org or key in placed)]
    for keys in ([key for key in titled if key in cited], titled, [key for key in placed if key in cited], [key for key in bank.entries if key in cited], placed):
        if keys:
            return min(keys, key=lambda key: len(_dates("", part, bank.entries[key])))  # the same job held twice is told apart by its dates
    return None


def _stage(where: str, part: Entry, key: str, record: Record, layout: Layout) -> list[Finding]:
    """Unfinished work or a limited title that the heading passes off as whole."""
    title, shown = plain(part.title), f"{plain(part.title)} {part.note}"
    if record.status in ("incomplete", "unknown"):
        cautious = _STUDY.match(title) or _DROPPED.search(shown)
        if record.status == "incomplete":
            return [] if cautious else [Finding("status", "error", where, "your facts say 'incomplete' and nothing here does; write 'Coursework in …' or add 'degree not completed'")]
        if cautious or _enrolled(title) != title:
            return [Finding("status", "warn", where, "your facts do not say whether this was finished")]
        return [Finding("status", "error", where, "reads as finished, and your facts do not say so; write 'Coursework in …' until they do")]
    if record.status in ("in progress", "design", "planned"):
        dated = record.status == "in progress" and shows_dates(layout, part) and re.search(r"present|expected", part.dates, re.I)
        told = [record.facts.get(reference.removeprefix(f"{key}.")) for bullet in part.bullets for reference in bullet.facts if reference.startswith(f"{key}.")]
        parts_done = told and all(fact and fact.status == "done" for fact in told)  # an ongoing project, told only by what is finished
        if not dated and not parts_done and not _NOT_DONE.search(shown):
            label = "design stage" if record.status == "design" else record.status
            return [Finding("status", "error", where, f"your facts say '{record.status}' and the heading does not, so it reads as finished; add '({label})' to the title or a note, "
                                                      "or tell only the finished parts and mark those facts 'status: done'")]
    for bracket in re.findall(r"\(([^)]*)\)", record.what):
        if (limit := _LIMIT.search(bracket)) and limit[0].lower() not in shown.lower():
            return [Finding("status", "error", where, f"your facts say '({bracket})' and the heading drops it")]
    return []


def _dates(where: str, part: Entry, record: Record) -> list[Finding]:
    if not part.dates:
        return []
    if not record.start and not record.end:
        return [Finding("dates", "warn", where, "your facts have no dates for this entry, so these cannot be checked")]
    shown = [part.start, part.end] if part.start or part.end else [read_date(match[0]) or "" for match in MOMENT.finditer(part.dates)]
    if len(shown) == 1:
        agrees = any(dates_agree(shown[0], date) for date in (record.start, record.end) if date)
        return [] if agrees else [Finding("dates", "error", where, f"{shown[0]} is neither the start nor the end in your facts ({record.start or 'none'}, {record.end or 'none'})")]
    if not shown:
        return [Finding("dates", "warn", where, f"'{part.dates}' cannot be compared with your facts ({record.start} to {record.end})")]
    found = []
    for name, date, true in (("start", shown[0], record.start), ("end", shown[-1], record.end)):
        if date and not true:
            found.append(Finding("dates", "warn", where, f"your facts have no {name} date to compare {date} with"))
        elif date and not dates_agree(date, true):
            found.append(Finding("dates", "error", where, f"{name} is {date}; your facts say {true}"))
    return found


def _heading(where: str, part: Entry, org: str, key: str, bank: Bank, layout: Layout) -> list[Finding]:
    record = bank.entries[key]
    found = _stage(where, part, key, record, layout)
    for label, value, held in (("title", _bare_title(part), _titled), ("organisation", org, _placed)):
        if value and not held(value, record.what):
            found.append(Finding("title", "error", where, f"{label} '{value}' differs from your facts ({key}: {record.what})"))
    dated = _dates(where, part, record)
    if record.estimate and part.dates and not dated:
        dated = [Finding("dates", "warn", where, "your facts call these dates an estimate, and background checks compare them; look at a payslip, a W-2 or The Work Number")]
    found += dated
    found += [Finding("tool", "error", where, f"'{tag}' is not recorded for this entry in your facts") for tag in part.tags if not proven(tag, record.said)]
    for i, bullet in enumerate(part.bullets, 1):
        cited = {reference.partition(".")[0] for reference in bullet.facts} & bank.entries.keys() - {key}
        if away := [other for other in sorted(cited) if not _placed(org, bank.entries[other].what)]:
            found.append(Finding("placement", "warn", f"{where} › bullet {i}", f"uses a fact recorded under {', '.join(away)}; did it happen here?"))
    return found


def _entry(section: str, entry: Entry, bank: Bank, layout: Layout) -> list[Finding]:
    found, homes = [], []
    for part in entry.roles or (entry,):
        where = f"{section} › {plain(part.title) or part.org}"
        if key := home(part, entry.org, bank):
            homes.append(key)
            found += _heading(where, part, entry.org, key, bank, layout)
        else:
            found.append(Finding("unlinked", "error", where, "none of your facts are about this; add its title, employer and dates to them"))
    if entry.location and homes and not any(_placed(entry.location, bank.entries[key].what) for key in homes):
        found.append(Finding("location", "warn", f"{section} › {plain(entry.title) or entry.org}", f"'{entry.location}' is not in your record of this entry ({bank.entries[homes[0]].what})"))
    there = [record for key, record in bank.entries.items() if key in homes or _placed(entry.org, record.what)]
    said, facts, tools = ([item for record in there for item in items(record)] for items in (lambda r: [*r.said, r.start, r.end], lambda r: r.facts.values(), lambda r: r.tools))
    for part in (entry, *entry.roles):
        found += _prose(f"{section} › {plain(part.title) or part.org} › note", part.note, said, facts, tools, f"your facts about {', '.join(homes) or 'this entry'}")
    return found


# ---- the whole document --------------------------------------------------------------------------

def _lines(resume: Resume) -> Iterator[tuple[str, Entry | None, Line]]:
    for section in resume.sections:
        for entry in section.entries:
            for part in (entry, *entry.roles):
                for i, bullet in enumerate(part.bullets, 1):
                    yield f"{section.title} › {plain(part.title) or part.org} › bullet {i}", part, bullet
        for i, item in enumerate(section.items, 1):
            yield f"{section.title} › item {i}", None, item


def _whole(bank: Bank) -> tuple[list[str], list[Fact], list[str]]:
    """Every statement, fact and tool of the bank, for text that names no fact."""
    records = list(bank.entries.values())
    return ([*bank.said, *(date for record in records for date in (record.start, record.end))], [fact for record in records for fact in record.facts.values()],
            [tool for record in records for tool in record.tools])


def _skill(where: str, item: str, bank: Bank, lang: str) -> list[Finding]:
    skill, inside, found = re.sub(r"\s*\([^)]*\)", "", plain(item)).strip(), " ".join(re.findall(r"\(([^)]*)\)", item)), []
    if skill and not backed(plain(item), bank.said) and not (skill == "English" and lang.startswith("en")):  # the page shows that much itself
        known_gap = " (you listed it as a gap)" if any(mentions(skill, gap) for gap in bank.gaps) else "; add it there if it is true, or drop it"
        found.append(Finding("skill", "error", where, f"'{skill}' has no evidence in your facts{known_gap}"))
    return found + _prose(f"{where} › {skill}", inside, *_whole(bank), "your facts")


def _wishes(resume: Resume, bank: Bank) -> list[Finding]:
    """Anything printed that the person asked never to see, and anything missing that they always want."""
    def printed(rule: Wish) -> list[tuple[str, str]]:
        words = "|".join(re.escape(word.removesuffix("*")) + (r"\w*" if word.endswith("*") else r"(?!\w)") for word in rule.words)
        return [(where, match[0]) for where, text in texts(resume) if (match := re.search(rf"(?<!\w)(?:{words})", text, re.I))]

    return [*(Finding("avoided", "error", where, f"'{word}': {rule.why}") for rule in bank.avoid for where, word in printed(rule)),
            *(Finding("left-out", "warn", "whole page", f"none of these is on it: {', '.join(rule.words)}. {rule.why}") for rule in bank.always if not printed(rule))]


def beyond(text: str, resume: Resume) -> list[Finding]:
    """What a new wording claims that the résumé does not say anywhere, for a person who keeps no facts."""
    entries = [part for section in resume.sections for entry in section.entries for part in (entry, *entry.roles)]
    tools = [tag for entry in entries for tag in entry.tags] + [item for section in resume.sections for group in section.groups for item in group.items]
    return [found for found in _prose("line", text, [said for _, said in texts(resume) if said], [], tools, "your resume") if found.level == "error"]


def check(resume: Resume, bank: Bank) -> list[Finding]:
    said, facts, tools = _whole(bank)
    found = [*_wishes(resume, bank), *(finding for where, part, line in _lines(resume) for finding in _line(where, part, line, bank, tools))]
    for where, text in [("headline", resume.headline), *((section.title, section.text) for section in resume.sections)]:
        found += _prose(where, text, said, facts, tools, "your facts")
    for section in resume.sections:
        for entry in section.entries:
            found += _entry(section.title, entry, bank, resume.layout)
        for group in section.groups:
            for item in group.items:
                found += _skill(f"{section.title} › {group.label}", item, bank, resume.lang)
    return found
