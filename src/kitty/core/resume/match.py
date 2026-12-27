"""Compare a posting with a résumé and the facts, requirement by requirement.

The answer is a checklist to act on. It has no score: vendors' match percentages disagree
with each other, employers never see them, and chasing one rewards adding things that are not true. Every line of the
posting's requirements is printed, because the one a tool drops can be the one that rejects the applicant.
"""
from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass, field

from . import terms
from .bank import Bank
from .lint import Content, from_resume
from .model import Resume

# A heading is a whole line made of these phrases; a requirement that merely contains one of the words is not.
_NOUN = r"(?:qualifications?|requirements?|skills?|experience|criteria|competenc(?:y|ies)|knowledge|abilities|education|background|training)"
_HEADINGS = {
    "preferred": rf"(?:(?:preferred|desired|desirable|additional|bonus|nice[- ]to[- ]have|ideal|optional|helpful) ?)+(?:{_NOUN}|points?|attributes?|and|but not required| )*|nice[- ]to[- ]haves?"
                 r"|bonus points?(?: .*)?|ways to stand out.*|(?:a )?(?:big )?plus(?:es)?(?: if.*)?|(?:it's |it is |it'd be |even )(?:a )?(?:better|plus|bonus|nice).*"
                 r"|(?:what|things that) (?:will |would |can )?(?:set|make) you (?:apart|stand out).*|stand out.*|extra credit|good to have",
    "must": rf"(?:(?:basic|minimum|required|additional|key|core|essential|must[- ]have|your|our|the|job|position|technical|general|specific|physical|other) )*{_NOUN}(?:(?:,? and|,| or|/) ?{_NOUN})*"
            r"(?: (?:required|needed|you(?:'ll)? need|we(?:'re| are) looking for))?|what (?:we need|you(?:'ll| will)? (?:need|bring|have)|we(?:'re| are) looking for|it takes)(?: .*)?"
            r"|who (?:you are|we(?:'re| are) looking for)|about you|you (?:have|bring|are|must have|should have)|must[- ]haves?|required",
    "other": r"what you(?:'ll| will)? (?:do|be doing|work on|get|learn|own|gain)(?: .*)?|(?:(?:key|your|core|main|primary|job|essential) )*(?:responsibilit(?:y|ies)|duties|functions)(?: and (?:responsibilities|duties))?"
             r"|about(?: .*)?|(?:the|our) (?:role|team|job|opportunity|position|company|culture|mission|values|story|offer)|(?:(?:our|employee|company|total) )*(?:benefits|perks|compensation|pay|salary)"
             r"(?:(?: and|,) (?:benefits|perks|compensation|pay|salary))*(?: (?:range|package))?|who we are|equal (?:employment )?opportunity.*|eeo.*|how to apply|(?:the )?(?:application|interview|hiring) process"
             r"|job (?:description|summary|overview)|day[- ]to[- ]day|a day in the life.*|overview|summary|schedule|location|why (?:join|work).*|what we offer|(?:your|the) impact.*|next steps",
}
_SENTENCE = re.compile(r"(?<=[^A-Z][.!?])(?<!e\.g\.)(?<!i\.e\.)\s+(?=[A-Z\d])")  # not after B.S. or U.S.
_SOFTER = re.compile(r"\bpreferred\b|\ba (?:big |huge |strong |definite )?plus\b|\bnice to have\b|\bbonus\b|\bdesired\b|\bideally\b|\bhelpful\b", re.I)
_FIRMER = re.compile(r"\b(?:required|must)\b(?! not)", re.I)
_PAPERS = r"(?:resume|résumé|cv|cover letter|application)"
# Pay, how to apply and equal-opportunity text, which often follows the last list without a heading of its own.
_ASIDE = re.compile(rf"(?:please )?(?:send|submit|e-?mail|attach|upload|forward)\b.*\b{_PAPERS}\b|(?:please )?apply (?:online|at|by|now|today|via|through|here)\b|(?:how )?to apply\b"
                    r"|(?:pay|salary|compensation|wages?|hourly rate)\b[^a-z]*(?:\$|range|rate|is\b|from|up to|:)|\$\s?\d|(?:we are )?an? equal\b|equal (?:employment )?opportunity|benefits (?:include|:)", re.I)
# What the end of a posting is made of, wherever it stands: the law, the pay, the perks, and the job board's own fields.
_FOOTER = re.compile(r"equal (?:employment )?opportunit|\bEEO\b|affirmative action|reasonable accommodation|\bdisabilit|protected veteran|veteran status|sexual orientation|gender identity|national origin"
                     r"|criminal (?:record|histor|background)|fair chance|e-?verify|privacy (?:notice|policy|statement)|unsolicited|staffing agenc|(?:medical|dental|vision)(?:,|\s+and\b)"
                     r"|\b401\s?\(?k|paid (?:time off|holidays?|vacation|parental)|parental leave|health insurance|tuition reimbursement|employee assistance|spending accounts?"
                     r"|\b(?:pay|salary|compensation|hourly) (?:range|rate|transparency|frequency|details|statement)|\bbase (?:pay|salary)|housing (?:allowance|stipend)|relocation (?:assistance|allowance)"
                     r"|https?://|\bwww\.|@[\w-]+\.\w{2,}|click here|\breq(?:uisition)?\.? ?(?:id|type|number|#)|\bjob (?:id|type|profile|req|category|family|code)\b|post(?:ed|ing) (?:date|end)"
                     r"|best (?:workplaces|companies|places to work)|fortune (?:\d+|best)|homeland security|equal pay|takes? into (?:account|consideration)|drug[- ]free|#?\bLI-[A-Z0-9]{2}", re.I)
# What a line says when it asks for something. Without a heading over it, only such a line is a requirement of a long posting.
_ASKING = re.compile(r"\b(?:experience|knowledge|familiar\w*|proficien\w*|skill(?:s|ed)|abilit(?:y|ies)|able to|understanding of|expertise|fluen\w+|certif\w+|licen[cs]\w+|coursework|exposure to|comfortable"
                     r"|hands[- ]on|background in|trained in|degree|pursuing|major(?:ing)?|enrolled|required|must|preferred|a plus)\b", re.I)
_NAMING = re.compile(r"\b(?:tools?|frameworks?|languages?|e\.g\.|such as|like)(?!\w)", re.I)  # what comes before a list of products
_LONG = 1200  # characters; a shorter posting without headings is a list somebody pasted
# Words a posting writes with a capital that name nothing to know.
_GENERIC = set("company companies inc llc ltd corp corporation group team teams department division office intern interns internship co-op coop cooperative engineer engineers manager managers"
               " candidate candidates applicant applicants employee employees recruiter recruiters student students university college school location date time summary statement notice information"
               " info details note purpose profile overview benefits rewards travel environment commitment working work job jobs role position title program programs life us usa u.s united states america"
               " american north south east west city street remote hybrid onsite fair law act federal state if we our you your i pm am id n/a na yes no"
               " knowledge experience skill skills ability abilities requirement requirements qualification qualifications education degree bachelor bachelors master masters foundational basic additional"
               " use uses required preferred minimum must plus except the not on than others level strong good nice top proficient proficiency demonstrated familiarity understanding awareness exposure"
               " fundamentals background interest attention detail responsibilities duties careers opportunities licenses certificates registrations applicable freshman freshmen sophomore sophomores junior"
               " juniors senior seniors graduate graduates semester veteran veterans reservist reservists frequent constant occasional monthly hour day hands haves industry market bureau directorate"
               " al ak az ar ca co ct de fl ga hi ia il in ks ky la ma md me mi mn mo ms mt nc nd ne nh nj nm nv ny oh ok or pa ri sc sd tn tx ut va vt wa wi wv wy dc uk eu"
               " california texas york jersey washington massachusetts boston chicago seattle austin francisco angeles san los new".split())
_FILE_TYPE = re.compile(r"\b(?:in|as) (?:an? )?(?:(?:MS|Microsoft) )?(?:Word|PDF|\.?docx?)\b(?:\s*(?:,|or|/|and)\s*(?:(?:MS|Microsoft) )?(?:Word|PDF|\.?docx?)\b)*", re.I)
# A card, licence or certificate asked for as current, and how a page says that it is, is not, or might not be.
_FRESH = re.compile(r"\b(?:current|active|valid|unexpired|up[- ]to[- ]date|good standing)\b", re.I)
_CARD = re.compile(r"\b(?:certif\w+|qualif\w+|licen[cs]\w+|cards?|clearance|registration|credentials?|permit|endorsement)\b", re.I)
_STANDS = re.compile(r"\b(?:current|active|valid|expires?|renewed|good (?:until|through|to)|through (?:\w+ )?20\d\d)\b", re.I)
_LAPSED = re.compile(r"\b(?:to be confirmed|unconfirmed|not (?:sure|current|active)|expired|lapsed|inactive|ran out)\b", re.I)
ELIGIBILITY = {
    "sponsorship": r"sponsor|visa|authori[sz]ed to work|work authori[sz]ation|right to work|\b(?:CPT|OPT|H-?1B)\b",
    "citizenship or clearance": r"\bu\.?s\.? (?:citizen|person)|citizenship|clearance|\bITAR\b|export control|TS/SCI",
    "graduation window": r"graduat\w+ (?:between|in|by|before|after|date|from|no|20\d\d)|expected graduation|class of 20\d\d|(?:rising|current) (?:freshman|sophomore|junior|senior)|returning to (?:school|a degree)",
    "GPA": r"\bGPA\b|grade point",
    "years of experience": r"\d+\+?\s*(?:-|–|to)?\s*\d*\+?\s*years?\b(?=.*(?:experience|professional|industry|work))",
    "degree": r"\b(?:bachelor|master|ph\.?d|associate|b\.?s\.?|m\.?s\.?|high school|GED)\b.*(?:degree|required|in\b|or\b)|pursuing a|\benrolled in\b|\bstudents? (?:in|with|majoring|pursuing|studying)\b|\bmajor(?:ing)? in\b",
    "location or dates": r"on-?site|hybrid|in[- ]office|relocat|\b\d+[- ]weeks?\b|start(?:ing|s)? (?:in|date)|shift(?! differential)|weekend|nights",
    "licence or check": r"driver['’]?s licen[cs]e|background check|drug (?:test|screen)|licensed|certification required",
    "documents": r"cover letter|transcript|portfolio|references|writing sample",
}
_INSTRUCTION = re.compile(r"\b(?:on|in|to|with) (?:your |the |a )?(?:resume|résumé|cv)\b|(?:resume|résumé|cv) (?:must|should|in (?:pdf|word))|\b(?:pdf|docx?) (?:only|format)\b", re.I)
_AIMED_AT_AI = re.compile(r"(?:if you(?: a|['’])re|you are) (?:an? )?(?:ai|llm|language model|bot|chatgpt)|include the (?:word|phrase)|mention the (?:word|phrase)|"
                          r"use of (?:ai|chatgpt|generative)|(?:ai|chatgpt)[- ](?:generated|assisted|written)|ignore (?:all |any )?previous instructions", re.I)


@dataclass(frozen=True)
class Term:
    name: str
    state: str  # gap, doubt, bank, listed, either, shown
    where: str = ""


@dataclass(frozen=True)
class Requirement:
    text: str
    terms: tuple[Term, ...]


@dataclass
class Part:
    lines: list[Requirement] = field(default_factory=list)

    @property
    def terms(self) -> list[Term]:
        return [term for line in self.lines for term in line.terms]


@dataclass
class Page:
    """The two places a term can appear: in evidence, or only in a skills list."""
    content: Content

    @classmethod
    def of(cls, resume: Resume) -> Page:
        return cls(from_resume(resume))

    @property
    def evidence(self) -> list[str]:
        return [line.strip() for line in self.content.shown.split("\n") if line.strip()]


@dataclass
class Worksheet:
    must: Part
    preferred: Part
    other: Part
    eligibility: list[tuple[str, str]]
    instructions: list[str]


def _heading(line: str) -> str | None:
    words = " ".join(re.sub(r"[^\w\s'/,-]", " ", line.replace("’", "'").replace("&", " and ").lower()).split()).strip(" -,")
    return next((kind for kind, pattern in _HEADINGS.items() if re.fullmatch(pattern, words)), None) if 0 < len(words.split()) <= 9 else None


def _eligible(text: str) -> bool:
    return any(re.search(pattern, text, re.I) for pattern in ELIGIBILITY.values())


def _split(posting: str) -> dict[str, list[str]]:
    """The posting's lines under must, preferred and other. Without a heading, everything is a requirement."""
    parts: dict[str, list[str]] = {"must": [], "preferred": [], "other": []}
    current, headed = "other", False
    posting = re.sub(r"(?<=[^A-Z][.!?])[ \t]+(?=[A-Z][\w'’ -]{2,40}:\s)", "\n", posting)  # headings inside a pasted paragraph
    for raw in posting.splitlines():
        line = re.sub(r"^\s*(?:[-*•●▪◦–](?!\*)|\d+[.)](?=\s))\s*", "", raw).strip().strip("*_#").strip()
        if not line:
            continue
        kind = _heading(line) if line == raw.strip().strip("*_#").strip() else None
        if kind:
            current, headed = kind, True
            if not terms.asked(line) and not _eligible(line):
                continue
        label, _, rest = line.partition(":")
        if not kind and rest.strip() and (inline := _heading(label)):
            line, headed = rest.strip(), True
            current = inline if inline != "other" or current == "other" else current
            parts[inline].append(line)
            continue
        here = "other" if not kind and (_ASIDE.match(line) or _FOOTER.search(line)) else current
        clauses = {clause: _firmness(clause, here) for sentence in _SENTENCE.split(line) for clause in re.split(r"(?<=;)\s+", sentence)}
        for kind in dict.fromkeys(clauses.values()):
            parts[kind].append(line if len(set(clauses.values())) == 1 else " ".join(clause for clause, own in clauses.items() if own == kind).rstrip(";"))
    if not headed:
        asks = [line for line in parts["other"] if not _ASIDE.match(line) and not _FOOTER.search(line) and (len(posting) < _LONG or _ASKING.search(line) or _eligible(line))]
        parts["must"], parts["other"] = asks + parts["must"], [line for line in parts["other"] if line not in asks]
    return parts


def _firmness(clause: str, current: str) -> str:
    """Where one clause belongs: 'Rust is a plus' is optional even under Requirements, '3 years of welding, marine preferred' is not."""
    outside = re.sub(r"\([^)]*\)", "", clause)
    if current == "must" and (softer := _SOFTER.search(outside)):
        own = outside[:softer.start()].rpartition(",")[0]
        firm = _FIRMER.search(outside) or re.search(r"\d", own) or _eligible(own) or any(len(part.split()) > 3 for part in own.split(","))
        return "must" if firm else "preferred"
    return "must" if current == "other" and _FIRMER.search(outside) and (terms.asked(clause) or _eligible(clause)) else current


def _state(name: str, holds, page: Page, bank: Bank | None, fresh: bool) -> Term:
    """Where one named thing stands; `holds(statement)` says whether a statement shows it, `fresh` that it was asked for as current."""
    said = [statement for statement in page.content.statements if holds(statement.text)]
    listed = [item for _, item in page.content.skills if holds(item)]
    printed = [s.text for s in said] + listed
    # A bullet can mention something expired; a certificate line that does is about the certificate itself.
    lapsed = [text for text in (*(s.text for s in said if s.kind != "bullet"), *listed) if _LAPSED.search(text)]
    if printed and (len(lapsed) == len(printed) or fresh and not any(_STANDS.search(text) and not _LAPSED.search(text) for text in printed)):
        return Term(name, "doubt", said[0].where if said else "skills list")
    if said:
        return Term(name, "shown", said[0].where)
    if any(map(holds, page.evidence)):
        return Term(name, "shown", "tool line or title")
    if listed:
        return Term(name, "listed")
    if name == "English" and page.content.lang.startswith("en"):
        return Term(name, "shown", "the page itself")
    for key, record in (bank.entries.items() if bank else ()):
        if held := [text for text in record.said if holds(text)]:
            return Term(name, "doubt" if all(map(_LAPSED.search, held)) else "bank", f"{key}: {record.what}")
    return Term(name, "gap")


def _named(name: str, text: str) -> list[re.Match]:
    pattern = terms.vocabulary().get(name) or re.compile(rf"(?<![\w+#]){re.escape(name)}(?![\w+#])", re.I if len(name) > 2 else 0)
    return list(pattern.finditer(text))


def _lists(line: str, names: list[str]) -> list[str]:
    """The line cut into the lists it is made of: "SMAW in all positions, D1.1 or ABS" is two, "Verilog, VHDL or C" is one."""
    found = []
    line = re.sub(r"\([^)]*\)", lambda bracket: bracket[0].replace(",", "\0"), line)
    for part in re.split(r"\s+and\s+(?!/?or\b)|;|\.\s", line):
        found.append("")
        for item in part.split(","):
            alone = re.search(r"\([^)]*\bor\b[^)]*\)", item) is not None  # "Python (or R), SQL": the choice ends with the bracket
            found += [""] * alone
            found[-1] += f"{item.replace(chr(0), ',')},"
            last = max((match.end() for name in names for match in _named(name, item)), default=len(item))
            if alone or len(re.findall(r"\w+", item[last:])) > 1:
                found.append("")
    return found


def _spare(line: str, found: Iterable[Term]) -> set[str]:
    """Named options the person lacks in a list where one is enough and they have another: "Verilog or SystemVerilog"."""
    states, spare = {term.name: term.state for term in found}, set()
    for part in _lists(line, list(states)):
        if re.search(r"\b(?:or|such as|like|e\.g\.)(?!\w)", part, re.I):
            names = [name for name in states if _named(name, part)]
            if any(states[name] not in ("gap", "doubt") for name in names):
                spare |= {name for name in names if states[name] == "gap"}
    return spare


def _named_after(name: str, company: str) -> bool:
    """The employer's own name, a place, or a word every posting capitalises."""
    return {word.lower() for word in re.findall(r"\w+", name)} <= _GENERIC | {word.lower() for word in re.findall(r"\w+", company)}


def _requirement(line: str, page: Page, bank: Bank | None, asked: bool, company: str = "", whole: bool = False) -> Requirement:
    """`asked`: the line stands among the requirements. Elsewhere only the tools of the work count, not the names of departments.
    `whole`: it comes from a whole posting, where a name nobody knows counts only in a line that asks for something."""
    wanted = " ".join(_FILE_TYPE.sub("", sentence) if re.search(rf"\b{_PAPERS}\b", sentence, re.I) else sentence for sentence in _SENTENCE.split(line))
    known = terms.asked(wanted) if asked else () if _FOOTER.search(line) else terms.tools(wanted)
    clauses = [clause for clause in re.split(r"[,;]", wanted) if _FRESH.search(clause) and (_CARD.search(clause) or terms.credentials() & set(terms.asked(clause)))]

    def stand(name: str, holds) -> Term:
        return _state(name, holds, page, bank, any(_named(name, clause) for clause in clauses))

    found = [stand(name, lambda text, name=name: terms.shown(name, text)) for name in known]
    if asked and not _eligible(line) and (not whole or _ASKING.search(line) or _NAMING.search(line)):
        rest = wanted
        for name in known:
            rest = terms.vocabulary()[name].sub(",", rest)
        # Names the vocabulary lacks, looked up as written or spelled out: ICU, "intensive care unit".
        found += [stand(name, lambda text, name=name: not terms.strangers(f"the {name}", [text])) for name in terms.strangers(rest, ()) if not _named_after(name, company)]
    spare = _spare(wanted, found)
    return Requirement(line, tuple(Term(term.name, "either") if term.name in spare else term for term in found))


def stands(name: str, page: Page, bank: Bank | None = None) -> Term:
    """Where one named thing stands, as `compare` would say for a posting that asks for it."""
    found = _requirement(name, page, bank, True).terms or (_state(name, lambda text: bool(_named(name, text)), page, bank, False),)
    best = min(found, key=lambda term: ("shown", "listed", "either", "bank", "doubt", "gap").index(term.state))
    return Term(name, best.state, best.where)


def compare(posting: str, page: Page, bank: Bank | None = None, company: str = "") -> Worksheet:
    lines = _split(posting)
    parts = {kind: Part([_requirement(line, page, bank, kind != "other", company, len(posting) >= _LONG) for line in lines[kind]]) for kind in lines}
    sentences = [s.strip() for kind in lines.values() for line in kind for s in _SENTENCE.split(line) if s.strip()]
    eligibility = [(kind, s) for s in sentences for kind, pattern in ELIGIBILITY.items() if re.search(pattern, s, re.I)]
    instructions = [s for s in sentences if _INSTRUCTION.search(s) or _AIMED_AT_AI.search(s)]
    return Worksheet(**parts, eligibility=eligibility, instructions=instructions)
