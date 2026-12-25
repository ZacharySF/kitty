"""Content checks on what the résumé says. 

A finding asks for a better line, not a swapped word: replacing 'leveraged' with 'used' only helps if the rest of
the bullet says what happened.
"""
from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import date
from difflib import SequenceMatcher, get_close_matches

from .finding import Finding
from .model import Resume, plain
from .terms import backed, mentions


@dataclass(frozen=True)
class Statement:
    where: str
    text: str
    kind: str  # bullet, item, note, summary
    past: bool = False


@dataclass
class Content:
    statements: list[Statement] = field(default_factory=list)
    skills: list[tuple[str, str]] = field(default_factory=list)
    shown: str = ""  # text that can prove a skill: bullets, tags, notes, titles
    groups: list[list[str]] = field(default_factory=list)  # bullets per job
    projects: int = 0
    lang: str = "en-US"


ASSISTED = r"assisted(?: with| in)?(?= (?:the|a|an|with|in|various|professor|team)\b)"
WEAK_OPENERS = {
    r"responsible for|in charge of|tasked with|duties (?:included|include)|charged with": "say what you did, not what you were assigned",
    r"worked on|worked with(?! (?:[\w-]+ ){1,6}to \w)|helped with|helped|involved in|participated in|dealt with|handled": "name the piece that was yours",
    ASSISTED: "an honest verb; if you know which piece was yours, name it",
    r"utili[sz]ed|used": "start with what you made or changed; the tool goes at the end",
}
# The bracket after a word lists the trades where it is a term, not a boast: foster care, leveraged buyouts, robust regression.
INFLATED = {
    r"leverag(?:e[sd]?|ing)(?! (?:buyouts?|financ\w+|loans?|leases?|ratios?))": "used + the tool",
    r"utili[sz](?:e[sd]?|ing)": "used",
    r"spearhead(?:s|ed|ing)?": "led, or started; helped if that is true",
    r"orchestrat(?:e[sd]?|ing)": "ran, scheduled or coordinated, with a count",
    r"facilitat(?:e[sd]?|ing)": "ran, set up or taught",
    r"foster(?:s|ed|ing)?(?! (?:care|child\w*|parents?|homes?|famil\w+|youth))": "built, ran or helped",
    r"championed|championing": "say what you did",
    r"pioneered|pioneering": "say what was new",
    r"seamless(?:ly)?(?! (?:tub\w+|pip\w+|gutters?|steel))": "delete",
    r"robust(?:ly)?(?! (?:control|statistic\w*|regression|estimat\w+|optimi[sz]ation|standard errors))": "name the property: uptime, coverage, load",
    r"comprehensive(?:ly)?(?! (?:exam\w*|metabolic|schools?|geriatric))": "list what it covered",
    r"cutting-edge|state-of-the-art": "name the technology",
    r"synerg(?:y|ies|istic)|holistic(?:ally)?": "delete",
    r"elevat(?:e[sd]?|ing)(?! (?:work|platforms?|temperatures?|levels?|blood|risks?|privileges?|structures?|tanks?|decks?))": "name the change",
    r"bolster(?:s|ed|ing)?": "name the change",
    r"empower(?:s|ed|ing)?": "say what they could do afterwards",
    r"groundbreaking": "say what was new",
    r"best-in-class|world-class": "give the comparison",
    r"stakeholders?": "name them: tenants, nurses, the finance team",
    r"cross-functional(?:ly)?": "name the teams",
}
# Verbs that only lack their result; with a figure beside them they are fine.
VAGUE_GAIN = {r"enhanc(?:e[sd]?|ing)|streamlin(?:e[sd]?|ing)|optimi[sz](?:e[sd]?|ing)": "say what changed, from what to what"}
CLICHES = ("results-driven", "results-oriented", "detail-oriented", "proven track record", "track record of success", "team player", "hard-working",
           "hardworking", "self-starter", "self-motivated", "go-getter", "highly motivated", "passionate about", "passionate", "think outside the box",
           "excellent communication skills", "strong communication skills", "strong work ethic", "fast-paced environment", "fast learner", "quick learner",
           "seasoned professional", "innovative", "thought leader", "value-add", "wide range of", "demonstrated ability",
           "attention to detail", "people person", "committed to delivering", "extensive experience")
_CLICHE = re.compile(r"(?<!\w)(?:" + "|".join([
    *map(re.escape, CLICHES), r"dedicated(?! (?:servers?|hosting|gpus?|lanes?|lines?|spaces?|rooms?|hardware|time|hours?|channels?|machines?|instances?|nodes?|budgets?))",
    r"dynamic(?! (?:programming|load\w*|analys[ei]s|simulations?|models?|modell?ing|range|memory|allocation|link\w*|systems?|pricing|routing|content|typing|types?|testing|response|"
    r"balancing|positioning|scaling|tables?|arrays?|viscosity|pressure|friction|stability|web\w*|sites?))"]) + r")(?!\w)", re.I)
_TAIL = re.compile(r",\s(?:thereby |thus |ultimately |effectively )?(resulting in|leading to|ensuring|enabling|allowing|driving|fostering|promoting|improving|enhancing|"
                   r"demonstrating|showcasing|highlighting|contributing to|facilitating|strengthening|maximizing|optimizing|supporting|boosting)\b([^.;]*)$", re.I)
# Brackets that ask for something ("[number]", "[X]"), not a citation's "[3]" or "[in press]".
_PLACEHOLDER = re.compile(r"\[(?:[^\]]*\b(?:your|name|company|employer|city|state|date|number|metric|insert|role|title|university|school|phone|email|e\.g|amount|result|tool|skill|percent\w*)\b"
                          r"[^\]]*|[XYZN?#_%.…\s]+)\]|\{\{.*?\}\}|(?<!\w)(?:X{1,3}|#)(?:%|\+|k\b)|(?-i:\b(?:TODO|TBD|FIXME|XXX)\b)|lorem ipsum|\bto be (?:confirmed|determined|verified)\b|\b(?:Your|Company) Name\b", re.I)
_PERCENT = re.compile(r"\d(?:[\d.,]*\d)?\s?(?:%|percent\b)", re.I)
_BASELINE = re.compile(r"\bfrom\b|\bto\b\s*\$?\d|\bagainst\b|\bversus\b|\bvs\.?\b|\bcompared\b|\bof\b\s+(?:\w+\s)?\d|\btarget\b|\bbaseline\b|\bquota\b", re.I)
_PRONOUN = re.compile(r"(?<![\w.&/-])(?:my|our|we|(?-i:me)|I'm|I've|I'd|we're)(?![\w&/-])|(?<![\w&/-] )(?<![\w&/])\bI (?=(?!and\b|or\b|to\b|in\b|at\b|for\b|with\b|by\b)[a-z])", re.I)
_VAGUE = re.compile(r"\b(?:various|numerous|several|countless|a variety of|a number of|many|multiple|diverse)\b", re.I)
_BASE_VERBS = set("achieve administer analyze answer assemble assist audit automate build calculate clean close coach code collaborate collect complete conduct "
                  "configure control coordinate create debug define deliver deploy design develop direct document draft edit ensure enter evaluate execute "
                  "facilitate file fix handle help hire identify implement improve inspect install integrate launch lead leverage maintain make manage measure "
                  "mentor migrate model monitor operate order organize oversee perform plan prepare present process produce program prototype provide "
                  "recommend reconcile reduce repair report research resolve review run schedule sell serve ship solder solve staff supervise support teach "
                  "test track train translate troubleshoot tutor update use utilize verify work write".split())
_GERUND_NOUNS = set("engineering marketing training teaching programming accounting manufacturing building nursing consulting banking boeing during spring "
                    "string morning evening weekend outstanding".split())
_NUMBER_WORDS = re.compile(r"\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|fifty)\b", re.I)
_CASING = {word.lower(): word for word in """JavaScript TypeScript GitHub GitLab LinkedIn PostgreSQL MySQL MongoDB GraphQL PyTorch TensorFlow NumPy pandas
    SciPy scikit-learn Node.js React Kubernetes Docker AWS Azure Linux macOS iOS LaTeX MATLAB Simulink SolidWorks AutoCAD KiCad Altium Verilog
    SystemVerilog VHDL FPGA ASIC UVM CUDA OpenCL FreeRTOS STM32 ESP32 PowerPoint Excel Tableau Salesforce QuickBooks HTML CSS SQL REST API CI/CD ROS
    OpenCV LTspice Vivado Quartus Jira Jupyter VMware Cisco TCP/IP""".split() if word not in ("Excel", "REST", "React", "ROS", "Cisco", "pandas")}
_SOFT = set("communication teamwork leadership collaboration problem-solving adaptability creativity organization punctuality reliability interpersonal "
            "multitasking flexibility professionalism".split()) | {"problem solving", "time management", "critical thinking", "work ethic", "team player",
                                                                  "people skills", "communication skills", "attention to detail", "fast learner"}
_SYMBOLS = re.compile(r"[★☆✓✔✦●○◆■]{2,}|[\U0001F300-\U0001FAFF\u2600-\u27bf]")


# Endings and words that differ, British first.
_BRITISH = ((r"is(e[srd]?|ers|ing|ations?)$", r"iz\1"), (r"ys(e[srd]?|ers|ing)$", r"yz\1"), (r"our(s|ed|ing|ful|able|ite|ites)?$", r"or\1"), (r"ll(ed|ing|er|ers)$", r"l\1"),
            (r"tre(s|d)?$", r"ter\1"), (r"ogue(s|d)?$", r"og\1"), (r"ence(s)?$", r"ense\1"), (r"amme(s)?$", r"am\1"), (r"^(mou)ld", "mold"), (r"^plough", "plow"), (r"ium$", "um"),
            (r"^cheque", "check"), (r"^grey", "gray"), (r"^storey", "story"), (r"^tyre", "tire"), (r"^kerb", "curb"), (r"bre(s)?$", r"ber\1"), (r"ae", "e"), (r"oe", "e"), (r"ement(s)?$", r"ment\1"))
_TRADE_WORDS = """todo flexbox frontend backend fullstack dataset datasets middleware codebase workflow workflows onboarding firmware microcontroller runtime refactored
    refactoring containerized asynchronous async namespace namespaces toolchain bitrate timestamp timestamps config configs repo repos webhook webhooks microservice
    microservices chatbot preprocessing hackathon capstone makerspace coursework waveform waveforms testbench testbenches multimeter breadboard breadboards footprint
    reflow telemetry quadcopter gimbal actuator actuators latency jitter upsold upsell barista preceptor preceptorship telemetry caseload copay triage triaged
    subcontractor subcontractors drywall formwork rebar bilge mooring ballast bathymetry sonar hydrofoil dashboards onboarded rollout upskilled mentee mentees
    multi neuro profiler profilers thermocouple thermocouples potentiometer upskill rework kitting palletized palletizing picklist planogram planograms
    preprint codebook biosketch qualitatively scalable deduplicated parametrized parameterized serverless walkthrough screenshots usability wireframes""".split()


def from_resume(resume: Resume) -> Content:
    content, proof = Content(lang=resume.lang), []
    for section in resume.sections:
        if section.text:
            content.statements.append(Statement(section.title, plain(section.text), "summary"))
        if re.search(r"\bprojects?\b", section.title, re.I):
            content.projects += len(section.entries)
        for entry in section.entries:
            for part in (entry, *entry.roles):
                at, over = f"{section.title} › {part.title or part.org}", bool(part.end) and part.end != "present"
                proof += [plain(part.title), *part.tags, part.note]
                if part.note:
                    content.statements.append(Statement(f"{at} › note", part.note, "note", over))
                content.statements += [Statement(f"{at} › bullet {i}", b.plain, "bullet", over) for i, b in enumerate(part.bullets, 1)]
                if part.bullets:
                    content.groups.append([b.plain for b in part.bullets])
        content.statements += [Statement(f"{section.title} › item {i}", item.plain, "item") for i, item in enumerate(section.items, 1)]
        content.skills += [(f"{section.title} › {group.label}", item) for group in section.groups for item in group.items]
    content.shown = " \n ".join([*proof, *(s.text for s in content.statements)])
    return content


_TITLE_WORDS = ("assistant manager management engineer engineering analyst technician coordinator specialist director supervisor associate representative developer "
                "administrator administrative consultant professional certificate certification university college bachelor science research experience").split()
# Real words that a dictionary accepts and a résumé almost never means.
_CONFUSED = {"manger": "manager", "mangers": "managers", "manged": "managed", "pubic": "public", "asses": "assess", "costumer": "customer",
             "costumers": "customers", "posses": "possess", "loosing": "losing"}
_PREFIX = re.compile(r"^(?:un|re|pre|co|non|sub|de|over|under|inter|semi|anti|multi|micro|macro|bio|geo|hydro|neuro|electro|photo|thermo|tele)(?=\w{4})")


def _american(word: str) -> str:
    for british, american in _BRITISH:
        word = re.sub(british, american, word)
    return word


def _misspelled(text: str, shown: str, known: str, lang: str) -> list[str]:
    from spellchecker import SpellChecker

    checker = SpellChecker()
    checker.word_frequency.load_words(_TRADE_WORDS)

    def fine(word: str) -> bool:
        forms = {word, word.removesuffix("s"), _PREFIX.sub("", word)} | (set() if lang == "en-US" else {_american(word), _american(word.removesuffix("s"))})
        return bool(checker.known(forms)) or mentions(word, known)

    words = sorted(set(re.findall(r"(?<![\w./@&+#-])[a-z]{4,}(?![\w/@&+#]|\.\w)", text)))
    found = [f"{word} ({guess})" for word in words if not fine(word) and (guess := checker.correction(word)) and guess != word
             and SequenceMatcher(None, word, guess).ratio() > 0.78]
    for word in sorted(set(re.findall(r"\b[A-Za-z]{5,}\b", f"{shown} {text}"))):
        low = word.lower()
        if meant := _CONFUSED.get(low):
            found.append(f"{word} ({meant})")
        elif word[0].isupper() and not fine(low) and (close := get_close_matches(low, _TITLE_WORDS, 1, 0.88)):
            found.append(f"{word} ({close[0]})")
    return list(dict.fromkeys(found))


def _statement(s: Statement) -> list[Finding]:
    found, text = [], s.text

    def add(rule, level, message):
        found.append(Finding(rule, level, s.where, message))

    if match := _PLACEHOLDER.search(text):
        add("placeholder", "error", f"'{match[0]}' was left in; put the real value there or cut the line")
    for match in re.finditer(r"\b([a-z]+) (\1)\b", text, re.I):
        if match[1].lower() not in ("had", "that") and not (match[1][0].isupper() and match[2][0].isupper()):  # Walla Walla
            add("double-word", "error", f"'{match[0]}'")
    if s.kind == "bullet":
        for pattern, advice in WEAK_OPENERS.items():
            if match := re.match(rf"(?:{pattern})\b", text, re.I):
                add("weak-opener", "info" if pattern == ASSISTED else "warn", f"opens with '{match[0]}': {advice}")
                break
        first = re.match(r"[A-Za-z]+", text)
        word = first[0].lower() if first else ""
        if word.endswith("ing") and word not in _GERUND_NOUNS:
            add("gerund-opener", "warn", f"opens with '{first[0]}'; use a verb form: present for current work, past for finished work")
        elif s.past and (word in _BASE_VERBS or word.removesuffix("s") in _BASE_VERBS):
            add("tense", "warn", f"'{first[0]}' is present tense, but this role has ended")
        if len(text.split()) > 36 or len(text) > 240:
            add("length", "warn", f"{len(text.split())} words; two lines (about 30 words) is the limit, one idea each")
    for pattern, better in (INFLATED if re.search(r"\d", text) else INFLATED | VAGUE_GAIN).items():
        if match := re.search(rf"(?<![\w-])(?:{pattern})(?![\w-])", text, re.I):
            add("inflated", "warn", f"'{match[0]}': {better}")
    if match := _CLICHE.search(text):
        add("cliche", "warn", f"'{match[0]}' is a claim about yourself; delete it or show the evidence")
    if (match := _TAIL.search(text)) and not re.search(r"\d", match[2]):
        add("tail-clause", "warn", f"', {match[1]}{match[2][:40]}' asserts a result without evidence; state the result with its measure or end the line sooner")
    if _PERCENT.search(text) and not _BASELINE.search(text) and len(re.findall(r"\d[\d.,]*", text)) < 2:
        add("bare-percent", "warn", f"'{_PERCENT.search(text)[0]}' has no starting point; write from what to what, or give the scale")
    if match := _PRONOUN.search(text):
        add("pronoun", "warn", f"'{match[0].strip()}': résumé lines drop the pronoun")
    if match := _VAGUE.search(text):
        add("vague-count", "info", f"'{match[0]}': give the number or name them")
    if match := _SYMBOLS.search(text):
        add("symbols", "warn", f"'{match[0]}': ratings and emoji carry no evidence and extract badly")
    for word in re.findall(r"[A-Za-z][\w.+#/-]*[\w+#]", text):
        proper = _CASING.get(word.lower())
        if proper and word != proper and not (word.isupper() and len(word) < 6 and proper.isupper()):
            add("casing", "warn", f"'{word}' is written '{proper}'")
    return found


def _lowered(content: Content) -> str:
    """Prose with each bullet's first word lowercased, so opening verbs are spell-checked but names are not."""
    return " ".join(s.text[:1].lower() + s.text[1:] if s.kind == "bullet" else s.text for s in content.statements)


def findings(content: Content, today: date | None = None, known: str = "") -> list[Finding]:
    found = [finding for statement in content.statements for finding in _statement(statement)]
    bullets = [s for s in content.statements if s.kind == "bullet"]
    prose = " ".join(s.text for s in content.statements)
    if wrong := _misspelled(_lowered(content), content.shown, " ".join([known, *(item for _, item in content.skills)]), content.lang):
        found.append(Finding("spelling", "warn", "whole document", f"check: {', '.join(wrong[:12])}"))

    ended = Counter(s.text.rstrip().endswith(".") for s in bullets)
    if len(ended) > 1:
        fewer = min(ended, key=ended.get)
        found.append(Finding("end-punctuation", "warn", "bullets", f"{ended[fewer]} of {len(bullets)} {'end' if fewer else 'do not end'} with a period; pick one"))
    for verb, times in Counter(m[0].lower() for s in bullets if (m := re.match(r"[A-Za-z]+", s.text))).items():
        if times > 3 or (times == 3 and len(bullets) < 12):
            found.append(Finding("repeat-verb", "warn", "bullets", f"{times} bullets open with '{verb}'"))
    for i, a in enumerate(bullets):
        for b in bullets[i + 1:]:
            if SequenceMatcher(None, a.text.lower(), b.text.lower()).ratio() > 0.88:
                found.append(Finding("duplicate", "warn", b.where, f"nearly repeats {a.where}"))
    for group in content.groups:
        if len(group) > 6:
            found.append(Finding("bullet-count", "warn", f"'{group[0][:40]}…'", f"{len(group)} bullets on one entry; keep the 3 to 5 that answer the posting"))

    if content.projects > 5:
        found.append(Finding("project-count", "warn", "projects", f"{content.projects} projects; a quick read seldom reaches the last ones. Keep four, at most five, and give them the room"))

    skills = [re.sub(r"\s*[★☆●○◆■]{2,}", "", item) for _, item in content.skills]
    if skills != [item for _, item in content.skills]:
        found.append(Finding("symbols", "warn", "skills", "star or dot ratings carry no evidence; list the skills alone"))
    evidence = [line.strip() for line in content.shown.split("\n")]
    unproven = [item for item in skills if not backed(item, evidence) and item.lower() not in _SOFT]
    if unproven and content.shown:
        found.append(Finding("skill-unproven", "info", "skills", f"listed, but no bullet, tool line or note shows them in use: {', '.join(unproven)}"))
    if soft := [item for item in skills if item.lower() in _SOFT]:
        found.append(Finding("soft-skill", "warn", "skills", f"{', '.join(soft)}: show these in a bullet; a list entry proves nothing"))
    if len(content.skills) > 30:
        found.append(Finding("skill-count", "info", "skills", f"{len(content.skills)} skills; keep the ones the posting asks for and you can discuss"))
    summary = " ".join(s.text for s in content.statements if s.kind == "summary")
    if len(summary.split()) > 60:
        found.append(Finding("summary-length", "warn", "summary", f"{len(summary.split())} words; three lines at most"))
    if match := re.search(r"\bG\.?P\.?[AR]\.?:?\s*(\d\.\d+)(?!\d|\s*(?:/|of|out of))", f"{prose} {content.shown}", re.I):
        found.append(Finding("gpa-scale", "warn", "education", f"'{match[0]}' needs its scale, e.g. {match[1]}/4.0"))
    if sum("—" in s.text for s in content.statements) > 2:
        found.append(Finding("em-dash", "info", "whole document", "several em dashes; about a third of surveyed managers read them as AI formatting"))
    if len(_NUMBER_WORDS.findall(" ".join(s.text for s in bullets))) > 1 and re.search(r"\d", prose):
        found.append(Finding("numerals", "info", "bullets", "numbers are partly spelled out; digits are found faster"))
    return found
