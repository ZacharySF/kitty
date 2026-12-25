"""What a résumé parser takes from a finished page.

Rules follow published parser documentation (Textkernel Tx, RChilli, Greenhouse, DaXtra, HireAbility). Nothing here is a
score or a prediction: employers' systems differ, and a clean report means low risk, not a pass.
"""
from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field, replace
from datetime import date

from .extract import BULLET, Extracted, TextLine, rejoin
from .finding import Finding
from .model import MONTHS

HEADINGS = {
    "experience": "experience, work, work experience, professional experience, relevant experience, employment, employment history, work history, "
                  "career history, professional background, engineering experience, technical experience, industry experience, internships, "
                  "internship experience, teaching experience, clinical experience, research experience, additional experience, other experience, "
                  "early career, earlier experience, selected experience, field experience, legal experience, sea service, performance experience",
    "education": "education, academic background, education and training, academic history, education and honors, education and coursework, study abroad",
    "skills": "skills, technical skills, core skills, key skills, core competencies, skills and tools, technical proficiencies, technologies, "
              "tools, skills and interests, technical expertise, areas of expertise, laboratory skills, language skills, computer skills",
    "projects": "projects, personal projects, selected projects, academic projects, technical projects, engineering projects, research projects, "
                "class projects, project experience, projects and competitions",
    "summary": "summary, professional summary, executive summary, profile, professional profile, career summary, qualifications, "
               "summary of qualifications, highlights, selected highlights, career highlights, about",
    "objective": "objective, career objective",
    "certifications": "certifications, certificates, licenses, licenses and certifications, certifications and licenses, licensure, credentials, "
                      "professional certifications, bar admissions, licensure and certification",
    "awards": "awards, honors, honors and awards, awards and honors, honors and activities, achievements, fellowships, grants, fellowships and awards, "
              "scholarships, awards and recognition, grants and fellowships",
    "leadership": "leadership, activities, leadership and activities, extracurricular activities, campus involvement, involvement, "
                  "leadership experience, activities and leadership, community involvement, student organizations, campus involvements",
    "volunteer": "volunteer experience, volunteering, volunteer work, community service, volunteer and community service, service",
    "research": "research, research interests", "publications": "publications, selected publications, papers, preprints, publications and presentations, manuscripts under review, "
                    "manuscripts in preparation, working papers, works in progress, under review",
    "presentations": "presentations, talks, conference presentations, invited talks", "patents": "patents", "languages": "languages",
    "interests": "interests, hobbies, hobbies and interests, personal interests",
    "coursework": "coursework, relevant coursework, selected coursework",
    "training": "training, professional development, courses", "teaching": "teaching",
    "affiliations": "affiliations, professional affiliations, memberships, professional memberships, board service",
    "military": "military experience, military service, military history", "clearance": "security clearance, clearance, clearances",
    "references": "references", "availability": "availability", "portfolio": "portfolio, selected work, selected works",
}
_KIND = {name.strip(): kind for kind, names in HEADINGS.items() for name in names.split(",")}
_CORE = {"experience", "education", "skills", "projects"}

_STATES = ("A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY]")
_MONTH = r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?"
_TOKEN = (rf"(?:{_MONTH}\s+(?:19|20)\d\d|(?:spring|summer|fall|autumn|winter)\s+(?:19|20)\d\d|(?:0?[1-9]|1[0-2])/(?:19|20)\d\d|(?:19|20)\d\d-(?:0[1-9]|1[0-2])"
          r"|(?:19|20)\d\d[-–/](?!0[1-9]|1[0-2])\d\d(?!\d)|(?:19|20)\d\d)")  # the last but one is an academic year: 2024-25
_NOW = r"(?:present|current|now|ongoing|today)"
DATE = re.compile(rf"(?<![\w$/.-]){_TOKEN}(?![\w/%-])", re.I)
RANGE = re.compile(rf"(?<![\w$/.-])({_TOKEN})\s*(?:–|—|-|to)\s*({_TOKEN}|{_NOW})(?!\w)", re.I)
MOMENT = re.compile(rf"(?<![\w$/.-])(?:{_TOKEN}|{_NOW})(?![\w/%-])", re.I)
_EXPECTED = re.compile(r"expected|anticipated|expires?|valid|through|until|available|candidate|projected|planned|graduating|intended|starting|incoming|class of|seek(?:s|ing)|looking for", re.I)

_HOPED = re.compile(rf"\b(?:expected|anticipated|projected|graduating)\b[^.;•\d]{{0,24}}?({_TOKEN})(?![\w/%-])|(?<![\w$/.-])({_TOKEN})\s*\((?:expected|anticipated|projected)\)", re.I)

EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
PHONE = re.compile(r"(?<![\w/.-])\+?\(?\d[\d \u00a0().-]{8,17}\d(?![\w/-])")
_PLACE = re.compile(r"[A-Z][\w.'’-]*(?: [\w.'’-]+){0,3}, (?:[A-Z]{2}|[A-Z][a-z]+)(?: \d{5})?")
_STREET = re.compile(r"\b\d{1,5}\s+(?:[A-Z][\w.]*\s+){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Boulevard|Blvd|Court|Ct|Way|Place|Pl)\b\.?")
_SCHOOL_MAIL = re.compile(r"@[\w.-]+\.(?:edu|ac\.[a-z]{2})$", re.I)
_NO_PROFILE = re.compile(r"(?<![\w.-])(?:www\.)?(?:linkedin\.com(?:/in)?|git(?:hub|lab)\.com)/?(?=[\s|,;·•]|$)", re.I)
_SHORT_DEGREE = r"(?:[BM]\.?(?:S|A|BA|Eng|Sc)|A\.?A\.?S?|Ph\.?D)\b"
_DEGREE = re.compile(rf"\b(?:bachelor|master|associate|doctor)\b|(?-i:(?<!, )\b{_SHORT_DEGREE}|\b{_SHORT_DEGREE}\.? in\b)", re.I)  # "Moss Point, MS" is a place
# Each needs its value: "verified date of birth" is a duty, "Date of birth: 4 May 1990" is the applicant's.
_PERSONAL = {"date of birth": rf"(?:date of birth|\bd\.?o\.?b\b\.?)\s*(?:[:–-]\s*\S|\d|{_MONTH} \d)|\bborn (?:on|in) (?:\w+ ){{0,2}}\d", "marital status": r"marital status\s*:|\b(?:single|married), (?:no|\d) child",
             "social security number": r"\b\d{3}-\d{2}-\d{4}\b", "passport number": r"passport (?:no\.?|number|#)\s*:?\s*[A-Z]{0,2}\d",
             "driving licence number": r"(?:driver['’]?s?|driving) licen[cs]e (?:no\.?|number|#)\s*:?\s*[A-Z]{0,3}\d"}


@dataclass
class SectionView:
    title: str
    kind: str
    lines: list[TextLine] = field(default_factory=list)

    @property
    def dates(self) -> list[str]:
        return [match[0] for line in self.lines for match in RANGE.finditer(line.text)]


@dataclass
class View:
    """What a parser files where."""
    name: str
    email: str
    phone: str
    links: list[str]
    sections: list[SectionView]
    unknown: list[str]
    preface: list[TextLine] = field(default_factory=list)


def heading_kind(text: str) -> str | None:
    words = " ".join(re.sub(r"\s*[&+/]\s*", " and ", text.strip().rstrip(":").lower()).split())
    if not words or len(words.split()) > 6:
        return None
    named = re.fullmatch(r"(?:[\w-]+ ){1,5}(experience|skills|projects|certifications|awards|publications|activities)", words)  # Nursing Experience, Additional Work and Leadership Experience
    return _KIND.get(words) or _KIND.get(re.split(r" and |, ", words)[0]) or (_KIND[named[1]] if named else None)


def _style(line: TextLine) -> tuple:
    return line.font.split("+")[-1], round(line.size), line.bold, line.text.isupper()


def _name_like(text: str) -> bool:
    bare = re.sub(r"\([^)]*\)", "", text).strip()  # pronouns, a second script
    return (0 < len(bare.split()) <= 8 and not re.search(r"[\d@|:/•]", bare) and heading_kind(bare) is None
            and not re.fullmatch(r"(?:my )?(?:résumé|resume|cv|c\.v\.|curriculum vitae)", bare, re.I))


def view(doc: Extracted) -> View:
    lines = doc.logical
    known = [(i, kind) for i, line in enumerate(lines) if i > 0 and (kind := heading_kind(line.text)) and not BULLET.match(line.text)]
    styles = Counter(_style(lines[i]) for i, kind in known if kind in _CORE) or Counter(_style(lines[i]) for i, _ in known)
    style = styles.most_common(1)[0][0] if styles else None
    starts = {i: kind for i, kind in known if _style(lines[i]) == style or kind in _CORE and lines[i].text.strip(" :").lower() in _KIND}
    sections: list[SectionView] = []
    unknown: list[str] = []
    preface: list[TextLine] = []
    for i, line in enumerate(lines):
        if i in starts:
            sections.append(SectionView(line.text, starts[i]))
        elif style and i > 0 and (style[2] or style[3] or style[1]) and _style(line) == style and len(line.text.split()) <= 5 and not re.search(r"[\d,|@:•]", line.text):
            unknown.append(line.text)
            sections.append(SectionView(line.text, "unknown"))
        else:
            (sections[-1].lines if sections else preface).append(line)
    text = doc.text
    email, phone = EMAIL.search(text), next((m for m in PHONE.finditer(text) if 10 <= sum(c.isdigit() for c in m[0]) <= 15 and len(DATE.findall(m[0])) < 2), None)
    first = lines[0].text if lines else ""
    return View(first if _name_like(first) else "", email[0] if email else "", phone[0].strip() if phone else "",
                re.findall(r"(?:https?://)?(?:www\.)?(?:linkedin\.com|github\.com|gitlab\.com)/[^\s|,;)]+", text), sections, unknown, preface)


def _rejoin(text: str) -> str:
    """'E D U C AT I ON' → 'EDUCATION'; text that is not a spaced-out capital heading comes back unchanged."""
    parts = text.split()
    if len(parts) < 2 or not all(part.isalpha() and part.isupper() or part == "&" for part in parts) or heading_kind(text):
        return text
    joined, known = "".join(parts).replace("&", "AND"), {kind.replace(" ", "").upper(): kind.upper() for kind in _KIND}
    if joined in known:
        return known[joined]
    if len(parts) < 4 or sum(len(part) <= 2 for part in parts) < 0.7 * len(parts):
        return text
    first, _, rest = joined.partition("AND")
    return f"{known[first]} AND {rest}" if first in known and rest else joined


def _drawn_bullets(lines: list[TextLine]) -> list[TextLine]:
    """Mark indented lines as bullets where the glyph was drawn as a shape, joining each wrapped line onto its bullet."""
    out: list[TextLine] = []
    edge = right = 0.0
    for line in lines:
        last = out[-1] if out else None
        if last and line.page == last.page and line.x0 > last.x1 and abs(line.y0 - last.y0) < 0.5 * line.size:
            out.append(line)  # a date at the right edge of the line before
        elif last is None or line.page != last.page or not 5 < line.x0 - edge < 40:
            edge = line.x0
            right = max(other.x1 for other in lines if other.page == line.page and 0 <= other.x0 - edge < 40)
            out.append(line)
        elif BULLET.match(last.text) and abs(last.x0 - line.x0) < 1 and last.x1 > right - 0.15 * (right - edge) and line.y0 - last.y0 < 1.9 * line.size:
            out[-1] = replace(line, text=rejoin(last.text, line.text))
        else:
            out.append(replace(line, text=f"• {line.text}"))
    return out


def readable(doc: Extracted) -> Extracted:
    """The document as its author meant it, so wording can be reviewed even when a parser would see garbage."""
    lines = [replace(line, text=_rejoin(line.text)) for line in doc.lines]
    if doc.kind == "pdf" and not any(BULLET.match(line.text) for line in lines):
        lines = _drawn_bullets(lines)
    return replace(doc, lines=lines)


def when(token: str, ending: bool) -> tuple[int, int]:
    """(year, month) a parser would compute; a missing end month counts as December, and winter opens or closes a year."""
    if re.fullmatch(_NOW, token, re.I):
        return 9999, 12
    year = int(re.search(r"(?:19|20)\d\d", token)[0])
    if named := re.match(r"[a-z]{3}", token, re.I):
        seasons = {"spr": 5, "sum": 8, "fal": 12, "aut": 12, "win": 12 if ending else 1}
        short = named[0].lower()
        return year, seasons.get(short) or [m.lower() for m in MONTHS].index(short) + 1
    if numeric := re.match(r"(\d{1,2})/|\d{4}-(\d\d)", token):
        return year, int(numeric[1] or numeric[2])
    return year, 12 if ending else 1


def _date_style(token: str) -> str | None:
    if re.match(r"(?:may|june?|july?)\s", token, re.I):  # spelled the same in both styles, or conventionally not abbreviated
        return "May"
    if named := re.match(rf"({_MONTH})\s", token, re.I):
        word = named[1]
        return "Jan." if word.endswith(".") else "Jan" if len(word) <= 4 else "January"
    return "01/2026" if re.match(r"\d{1,2}/", token) else "2026-01" if re.fullmatch(r"\d{4}-(?:0[1-9]|1[0-2])", token) else None


def _dates(doc: Extracted, seen: View, today: date) -> list[Finding]:
    found, lines = [], doc.lines
    ranged = [token for line in lines for m in RANGE.finditer(line.text) for token in (m[1], m[2])]
    lone = [m[1] for line in lines if (m := re.fullmatch(rf"(?:Expected |Anticipated )?({_TOKEN})", line.text.strip(), re.I))]
    styles: dict[str, str] = {}
    for token in (*ranged, *lone):
        if DATE.fullmatch(token) and (style := _date_style(token)):
            styles.setdefault(style, token)
    if styles.keys() & {"Jan", "Jan.", "January"}:
        styles.pop("May", None)
    if len(styles) > 1:
        found.append(Finding("date-style", "warn", "dates", f"mixed styles ({', '.join(repr(token) for token in styles.values())}); write every date the same way, e.g. 'Jan 2026'"))
    for line, following in zip(lines, lines[1:]):
        upper, lower = line.text.strip(), following.text.strip()
        if MOMENT.fullmatch(upper.rstrip(" –—-")) and re.fullmatch(rf"[–—-]?\s*(?:{_TOKEN}|{_NOW})", lower, re.I) and (upper[-1] in "–—-" or lower[0] in "–—-"):
            found.append(Finding("date-stacked", "error", f"'{upper}' / '{lower}'", "a date range split over two lines breaks job parsing; keep it on one line"))
    whole = doc.logical
    for i, line in enumerate(whole):
        near = " ".join(other.text for other in whole[max(0, i - 1):i + 2])
        late = [m[0] for m in DATE.finditer(line.text) if (today.year, today.month) < when(m[0], False) < (9999, 0)
                and not (BULLET.match(line.text) and m[0].isdigit())]  # "a 2048 clone", "the net-zero 2050 plan"
        if (hoped := _HOPED.search(line.text)) and not BULLET.match(line.text) and when(hoped[1] or hoped[2], True) < (today.year, today.month):
            found.append(Finding("expected-past", "error", line.text[:80], f"'{hoped[0]}' has passed, so the page reads as out of date. Print the date it was finished, a new expected date, or 'Coursework in …'"))
        if late and not _EXPECTED.search(near):
            under_way = (span := RANGE.search(line.text)) and when(span[1], False) <= (today.year, today.month)
            found.append(Finding("date-future", "warn" if under_way else "error", line.text, f"'{late[0]}' is in the future; write 'Expected {late[0]}' or fix it"))
    moments = [(when(m[0], True), m[0]) for line in whole if not BULLET.match(line.text) for m in MOMENT.finditer(line.text)]
    if moments and (silent := (today.year - max(moments)[0][0]) * 12 + today.month - max(moments)[0][1]) > 12:
        found.append(Finding("newest-date", "info", "dates", f"nothing on the page is newer than {max(moments)[1]}, {silent // 12} year(s) ago; a reader will wonder what came since. Add anything true; a gap needs no excuse"))
    for section in seen.sections:
        if section.kind not in ("experience", "unknown"):
            continue
        ranges = [(m[0], when(m[1], False), when(m[2], True)) for line in section.lines if not BULLET.match(line.text) for m in RANGE.finditer(line.text)]
        found += [Finding("date-year-only", "warn", section.title, f"'{shown}' has no months; parsers assume January to December") for shown, _, _ in ranges
                  if re.fullmatch(r"\d{4}\D+(?:\d{4}|\w+)", shown)]
        found += [Finding("date-reversed", "error", section.title, f"'{shown}' ends before it starts") for shown, start, end in ranges if end < start]
        if section.kind == "unknown":
            continue
        ends = [end for _, _, end in ranges]
        if ends != sorted(ends, reverse=True):
            found.append(Finding("date-order", "warn", section.title, "jobs are not newest first; recruiters and parsers both expect reverse order"))
        header: list[str] = []
        for line in section.lines:
            if not BULLET.match(line.text):
                header.append(line.text)
            elif header:
                block = " ".join(header)
                if not DATE.search(block):
                    found.append(Finding("job-undated", "error", f"{section.title} › {header[0]}", "no dates; parsers cannot place the job or count its experience"))
                header = []
    return found


def _bare(address: str) -> str:
    return re.sub(r"^(?:mailto:|https?://)?(?:www\.)?|/$", "", address.strip().lower().split("?")[0])


def _contact(doc: Extracted, seen: View, name: str, today: date) -> list[Finding]:
    found, text, top = [], doc.text, "\n".join(line.text for line in doc.lines[:8])
    if not seen.name and doc.lines[0].text != name:
        found.append(Finding("name-first", "error", "line 1", f"the first line should be the name alone; it reads '{doc.lines[0].text[:60]}'"))
    if not seen.email:
        found.append(Finding("email-missing", "error", "contact", "no email address in the body text"))
    elif seen.email not in top:
        found.append(Finding("contact-late", "error", "contact", "the email is not in the first lines, where parsers look for it"))
    if not seen.phone:
        found.append(Finding("phone-missing", "warn", "contact", "no phone number in the body text"))
    if len(set(EMAIL.findall(top))) > 1:
        found.append(Finding("email-several", "warn", "contact", "more than one email address; a parser keeps one of them"))
    if stub := _NO_PROFILE.search(top):
        found.append(Finding("link-broken", "error", "contact", f"'{stub[0]}' stops before the profile name, so it leads nowhere; print the whole address without a space"))
    school = [m[0] for section in seen.sections if section.kind == "education" for line in section.lines for m in MOMENT.finditer(line.text)]
    if _SCHOOL_MAIL.search(seen.email) and school and all(when(token, True) < (today.year, today.month) for token in school):
        found.append(Finding("email-school", "warn", "contact", f"schools close accounts after people leave; make sure mail to {seen.email} still arrives, or use a personal address"))
    if street := _STREET.search(top):
        found.append(Finding("street-address", "warn", "contact", f"'{street[0]}': city and state are enough, and safer on a public document"))
    if not re.search(r"[A-Z][\w.'’-]+(?: [A-Z][\w.'’-]+)*, ?(?:[A-Z]{2}\b|[A-Z][a-z]+)", header := "\n".join(line.text for line in seen.preface) or top):
        bare = re.search(rf"([A-Z][a-z]+(?: [A-Z][a-z]+)*) ({_STATES})\b", header)
        found.append(Finding("location-missing", "info", "contact", f"write '{bare[1]}, {bare[2]}' with its comma" if bare else "no 'City, ST'; many systems filter by location"))
    wrong: set[str] = set()
    for label, target in doc.labels:
        printed = EMAIL.search(label) or re.search(r"(?:[\w-]+\.)+[a-z]{2,}/\S+", label, re.I)
        if printed and _bare(printed[0]) != _bare(target) and _bare(printed[0]) not in _bare(target):
            found.append(Finding("link-mismatch", "error", label, f"clicking it opens '{target}'"))
            wrong.add(target)
    shown = re.sub(r"[^a-z0-9/.]", "", text.lower())
    for link in dict.fromkeys(link for link in doc.links if link not in wrong):
        bare = re.sub(r"^https?://(?:www\.)?|/$", "", link.lower())
        if link.startswith("http") and re.sub(r"[^a-z0-9/.]", "", bare) not in shown and any(host in bare for host in ("linkedin.", "github.", "gitlab.")):
            found.append(Finding("link-hidden", "warn", link, "the address sits behind a label; text extraction drops it, so print it"))
    return found


def _sections(doc: Extracted, seen: View, meant: View) -> list[Finding]:
    found, kinds = [], {section.kind for section in seen.sections}
    if not kinds and meant.sections:
        found.append(Finding("section-missing", "error", "headings", "none is recognised, because they come out as single letters; everything under them is filed nowhere"))
    elif not kinds & {"experience", "projects", "research", "military", "volunteer", "leadership", "teaching"}:
        found.append(Finding("section-missing", "error", "headings", "no recognised Experience (or Projects) heading; content after it is filed nowhere"))
    if kinds and "education" not in kinds:
        found.append(Finding("section-missing", "warn", "headings", "no recognised Education heading"))
    if kinds and "skills" not in kinds:
        found.append(Finding("section-missing", "info", "headings", "no recognised Skills heading"))
    found += [Finding("heading-unknown", "warn", title, "not a heading parsers list; use a plain name such as Experience, Projects or Skills") for title in meant.unknown]
    # Job titles styled like headings split a section up, so only a known heading with another known one after it is surely empty.
    found += [Finding("section-empty", "warn" if "unknown" in (section.kind, after and after.kind) else "error", section.title, "a heading with nothing under it")
              for section, after in zip(seen.sections, [*seen.sections[1:], None]) if not section.lines]
    found += [Finding("section-repeated", "warn", title, "the same heading appears more than once") for title, times
              in Counter(section.title.lower() for section in seen.sections).items() if times > 1]
    if "references" in kinds or re.search(r"references (?:are )?(?:available|on request|upon request)", doc.text, re.I):
        found.append(Finding("references", "warn", "references", "leave references off; send a separate sheet when asked"))
    education = [line.text for section in seen.sections if section.kind == "education" for line in section.lines]
    if any(re.search(r"high school", text, re.I) for text in education) and any(_DEGREE.search(text) and not re.search(r"coursework|not completed", text, re.I) for text in education):
        found.append(Finding("high-school", "info", "Education", "high school beside a college entry: fine in the first two years, cut it after"))
    return found


def _density(doc: Extracted, seen: View) -> list[Finding]:
    """A student's page with projects that says less than nine in ten of the 92 pages that got students hired."""
    if doc.pages != 1 or not {"education", "projects"} <= {section.kind for section in seen.sections} or not re.search(r"\b(?:expected|anticipated)\b", doc.text, re.I):
        return []
    if (words := len(doc.text.split())) >= 386:
        return []
    return [Finding("density", "info", "page 1", f"{words} words; compared with 92 one-page résumés that got students into big tech, chip and trading firms, half of them have 456 to 573. "
                                                 "Tell what each project is and what came of it, if there is more to tell")]


def _layout(doc: Extracted, seen: View) -> list[Finding]:
    found, sized = _density(doc, seen), Counter()
    for line in doc.lines:
        sized[round(line.size, 1)] += len(line.text)
    if 0 < (body := sized.most_common(1)[0][0]) < 10:
        found.append(Finding("body-size", "warn", "layout", f"body text is {body}pt; keep it at 10pt or larger and cut words instead"))
    # Longer bullets are already counted in words by the wording check.
    return found + [Finding("length", "warn", f"'{text[:40]}…'", f"runs to {lines} lines; two is the limit, one idea each") for text, lines in doc.bullet_lines
                    if lines > 2 and len(text.split()) <= 36 and len(text) <= 240]


def findings(doc: Extracted, today: date | None = None, name: str = "") -> list[Finding]:
    """Everything a parser would trip over in a page drawn here; `name` is the applicant's."""
    if not doc.lines:
        return [Finding("no-text", "error", "file", "the page is empty")]
    seen, today = view(doc), today or date.today()
    found = [*_contact(doc, seen, name, today), *_layout(doc, seen)]
    if not doc.language or doc.language.lower().startswith("en"):  # headings and dates are read in English
        found += [*_sections(doc, seen, view(readable(doc))), *_dates(doc, seen, today)]
    return found + [Finding("personal-data", "error", "text", f"{label} does not belong on a résumé") for label, pattern in _PERSONAL.items() if re.search(pattern, doc.text, re.I)]
