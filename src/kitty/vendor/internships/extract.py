"""Turn a raw posting (title, description, a few structured fields) into filterable facts.

Everything here is a pure function of the posting text. When the text does not say, the
field stays empty: the site shows "not stated" rather than a guess.
"""

import datetime as dt
import html
import re

TODAY = dt.date.today()
# Academic year that is running now, named by the spring it ends in: Dec 2026 -> 2027.
AY_END = TODAY.year + 1 if TODAY.month >= 8 else TODAY.year

LEVELS = ["High school", "Freshman", "Sophomore", "Junior", "Senior", "Master's", "PhD", "MBA", "Law", "Health professions"]
HS, FR, SO, JR, SR, MS, PHD, MBA, LAW, HEALTH = (1 << i for i in range(10))
UNDERGRAD = FR | SO | JR | SR

# ---------------------------------------------------------------- text

_TAG = re.compile(r"<[^>]{1,400}>")
_BLOCK = re.compile(r"</?(?:p|div|li|ul|ol|br|h[1-6]|tr|table)\b[^>]{0,400}>", re.I)


def plain(text):
    if not text:
        return ""
    if "&lt;" in text or "&amp;" in text or "&#" in text or "&nbsp;" in text:
        text = html.unescape(text)
    if "<" in text:
        text = _TAG.sub(" ", _BLOCK.sub("\n", text))
        text = html.unescape(text)
    text = text.replace("\u00a0", " ").replace("\u2019", "'").replace("\u2018", "'").replace("\u200b", "")
    text = re.sub(r"\\([-.*_+#&()!\[\]])", r"\1", text)
    text = re.sub(r"\*\*|__|^#+ ", "", text, flags=re.M)
    text = re.sub(r"[ \t]+", " ", text)
    return re.sub(r"\s*\n\s*", "\n", text).strip()


def sentence_at(text, start, end, limit=230):
    """The sentence or bullet around a match, for showing the evidence."""
    a = max(text.rfind("\n", 0, start), text.rfind(". ", 0, start) + 1, start - 160, 0)
    b_candidates = [p for p in (text.find("\n", end), text.find(". ", end)) if p != -1]
    b = min(b_candidates + [end + 140, len(text)])
    out = re.sub(r"\s+", " ", text[a:b]).strip(" -•*·\n")
    return out[:limit]


# ---------------------------------------------------------------- is it an internship?

IS_INTERN = re.compile(r"\b(interns?|internships?|co-?ops?|co op|summer (?:analyst|associate|scholar|fellow)|student (?:engineer|researcher|trainee)|externs?|externships?|(?:part-time|college) student(?=\s*(?:[-–—(]|$)))\b", re.I)
NOT_INTERN = re.compile(
    r"\bintern(?:ship)?s?\s*(?:&|and|/)?\s*(?:program|programme|recruit\w*|early careers?|talent)?\s*(?:manager|coordinator|director|recruiter|supervisor|specialist|advisor|lead|instructor|preceptor)\b|"
    r"\b(?:manager|director|coordinator|supervisor|head|recruiter|faculty|professor|instructor|lecturer|advisor)\b\s*(?:of|for|,)\s*(?:\w+\s){0,2}(?:interns|internships|intern(?:ship)? program\w*|co-?op program\w*)\b|"
    r"\binternal\b(?!.*\bintern\b)|\b(?:co-?op|cooperative)\s+(?:store|market|grocer\w*|food|bank)|\bfood co-?op\b|\bno.?intern\b",
    re.I)
STUDENTISH = re.compile(r"\b(student|college|universit\w+|undergrad\w*|degree|semester|academic|intern(?:ship)?s?|enrolled|gradua\w+)\b", re.I)


def is_internship(title, desc, flagged=False):
    if NOT_INTERN.search(title):
        return False
    m = IS_INTERN.search(title)
    if m:
        # "Co-op" is also a shop. Without the word intern, ask the text for a student.
        if re.fullmatch(r"co-?ops?|co op", m.group(0).strip(), re.I):
            return bool(re.search(r"\bintern|engineer|student|summer|fall|spring|winter|20\d\d", title, re.I) or STUDENTISH.search(desc or ""))
        return True
    if not flagged:
        return False
    if re.search(r"\b(senior|sr\.?|staff|principal|lead|manager|director|head|nurse|driver|technician ii)\b", title, re.I):
        return False
    return bool(re.search(r"\bintern(?:ship)?s?\b", desc or "", re.I))


# ---------------------------------------------------------------- who can apply

_LV = {"freshman": 0, "freshmen": 0, "first year": 0, "1st year": 0, "sophomore": 1, "second year": 1, "2nd year": 1,
       "junior": 2, "third year": 2, "3rd year": 2, "penultimate year": 2, "senior": 3, "fourth year": 3, "4th year": 3, "final year": 3}
_LEVEL = r"(?:freshm[ae]n|sophomore|junior|senior|(?:first|1st|second|2nd|third|3rd|fourth|4th|final|penultimate)[ -]year)"
_PRE = r"(?:(?:a|an|the|either|current|currently|college|university|undergraduate|rising|incoming|upcoming|entering)\s+){0,3}"
_JOB_WORD = (r"(?!\s*[-/]?\s*(?:level\s+)?(?:engineer|staff|leader|team|manage|developer|analyst|associate|colleague|member|professional|executive|"
             r"employee|scientist|consultant|designer|officer|director|recruiter|people|living|care|citizen|high|leadership|stakeholder|technician|"
             r"vice|partner|role|position|resident|buyer|planner|account|project|product|advisor|personnel|counsel|attorney|nurse|center|communit|housing))")
RANGE = re.compile(rf"\b({_PRE})({_LEVEL})s?\b((?:\s*(?:,|/|&|\bor\b|\band\b|-|–|to\b|through\b|thru\b)+\s*{_PRE}{_LEVEL}s?\b)+){_JOB_WORD}", re.I)
SINGLE = re.compile(
    rf"\b(rising|incoming|entering|upcoming)\s+(?:college\s+|undergraduate\s+|their\s+|your\s+|the\s+)*({_LEVEL})s?\b{_JOB_WORD}|"
    rf"\b(current(?:ly)?|college|university|undergraduate|be a|as a|minimum|at least)\s+(?:a\s+|in\s+(?:your|their)\s+)?({_LEVEL})s?\b{_JOB_WORD}|"
    rf"\b({_LEVEL})(?:-|\s)?(?:year|standing|status|class standing|undergrad\w*|(?:college |university )?students?|in college|level student)\b|"
    rf"\b(sophomore|freshm[ae]n)s?\b", re.I)
ABOVE = re.compile(r"^\W{0,3}(?:(?:year|standing|status|level|students?|class)\W{0,2}){0,2}\W{0,2}(?:\(?\s*(?:or|and|&)\s+(?:above|higher|greater|beyond|later|older|up|more advanced|upper)|\+)", re.I)
AT_LEAST = re.compile(r"(?:at least|minimum(?: of)?|no less than|not less than)\s+(?:an?\s+)?(?:\w+\s+){0,2}$", re.I)
COMPLETED = re.compile(
    r"\b(?:completed?|completing|completion of|finish(?:ed|ing))\s+(?:at least\s+|a minimum of\s+|minimum\s+|your\s+|their\s+|the\s+|his/her\s+)*"
    r"(one|two|three|1|2|3|first|second|third|freshman|sophomore|junior)\s*(?:\(\d\)\s*)?(?:full\s+|academic\s+)?(?:years?|semesters?)\b(.{0,60})", re.I)
SCHOOLISH = re.compile(r"college|universit|undergrad|stud(?:y|ies|ent)|academic|bachelor|degree|school|coursework|program", re.I)

_MON = {m: i + 1 for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split())}
_MONTH = r"(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|spring|summer|fall|autumn|winter)"
GRAD = re.compile(r"\b(?:graduat(?:e|es|ing|ion)|class(?:es)? of|degree (?:conferral|completion)|completion date)\b", re.I)
GRAD_DATE = re.compile(rf"(?:{_MONTH}\.?(?:\s+\d{{1,2}},)?\s*(?:of\s+)?,?\s*(?:/\s*\w+\s+)?)?\b(20[2-3]\d)\b|\b(\d{{1,2}})/(?:\d{{1,2}}/)?(20[2-3]\d)\b", re.I)


def _lv(word):
    return _LV[re.sub(r"[ -]+", " ", word.lower())]


def _grad_class(month, year):
    """Class year a graduation date belongs to: Dec 2027 walks with the class of 2028."""
    if month in ("fall", "autumn", "winter"):
        return year + 1
    if month in ("spring", "summer"):
        return year
    n = _MON.get((month or "")[:3])
    return year + 1 if n and n >= 9 else year


def class_years(text):
    """(bitmask over FR..SR, evidence sentence). Years are the student's year right now."""
    bits, evidence = 0, ""

    def add(lo, hi, m):
        nonlocal bits, evidence
        lo, hi = max(lo, -1), min(hi, 3)
        for i in range(lo, hi + 1):
            bits |= HS if i < 0 else FR << i
        evidence = evidence or sentence_at(text, m.start(), m.end())

    for m in GRAD.finditer(text):
        window = text[m.end():m.end() + 130]
        window = re.split(r"\n|\. (?=[A-Z])", window)[0]
        dates = []
        for d in GRAD_DATE.finditer(window):
            if dates and d.start() - dates[-1][1] > 45:
                break
            y = int(d.group(2) or d.group(4))
            mon = d.group(1) or (list(_MON)[int(d.group(3)) - 1] if d.group(3) and 1 <= int(d.group(3)) <= 12 else None)
            dates.append((_grad_class(mon and mon.lower(), y), d.end()))
        dates = [d for d in dates if AY_END - 1 <= d[0] <= AY_END + 6]
        if not dates:
            continue
        first = window[:60].lower()
        lo, hi = min(d[0] for d in dates), max(d[0] for d in dates)
        tail = window[dates[-1][1]:dates[-1][1] + 25].lower()
        if re.search(r"or (?:later|after|beyond)|and (?:later|beyond)|onwards?", tail) or re.search(r"\b(?:after|no earlier than|not before|on or after|later than)\b", first) and len(dates) == 1 and "no later" not in first:
            hi = AY_END + 3
        elif len(dates) == 1 and re.search(r"\b(?:by|before|no later than|on or before|prior to)\b", first):
            lo = AY_END
        elif re.search(r"or (?:earlier|sooner|before)", tail):
            lo = AY_END
        if hi < AY_END:
            continue
        # class of AY_END is a senior today, AY_END+3 a freshman
        add(3 - (min(hi, AY_END + 3) - AY_END), 3 - (max(lo, AY_END) - AY_END), m)
        if bits:
            break
    if bits:
        return bits, evidence

    for m in RANGE.finditer(text):
        words = [_lv(w) for w in re.findall(_LEVEL, m.group(0), re.I)]
        if not words:
            continue
        shift = 1 if re.search(r"\brising|incoming|entering|upcoming\b", m.group(0), re.I) else 0
        lo, hi = min(words), max(words)
        if set(words) == {2, 3} and not shift and not re.search(r"year|standing|student|college|undergrad|enrolled|universit|pursuing|major|degree", sentence_at(text, m.start(), m.end()), re.I):
            continue
        if ABOVE.search(text[m.end():m.end() + 40]):
            hi = 3 + shift
        add(lo - shift, hi - shift, m)
    if bits:
        return bits, evidence

    for m in COMPLETED.finditer(text):
        if "semester" in m.group(0).lower() or not SCHOOLISH.search(m.group(0) + text[max(0, m.start() - 40):m.start()]):
            continue
        n = {"one": 0, "1": 0, "first": 0, "freshman": 0, "two": 1, "2": 1, "second": 1, "sophomore": 1, "three": 2, "3": 2, "third": 2, "junior": 2}[m.group(1).lower()]
        add(n, 3, m)
        return bits, evidence

    for m in SINGLE.finditer(text):
        word = next((g for g in m.groups() if g and re.fullmatch(_LEVEL, g, re.I)), None)
        if not word:
            continue
        ctx = sentence_at(text, m.start(), m.end())
        if re.search(r"high school\s*$", text[max(0, m.start() - 14):m.start() + 1], re.I) or re.match(r"\s*(?:in|of) high school", text[m.end():m.end() + 20], re.I):
            bits |= HS
            evidence = evidence or ctx
            continue
        shift = 1 if (m.group(1) or "").lower() in ("rising", "incoming", "entering", "upcoming") else 0
        lo = _lv(word)
        above = ABOVE.search(text[m.end():m.end() + 45]) or AT_LEAST.search(text[max(0, m.start() - 40):m.start() + (len(m.group(3) or "") + 1 if m.group(3) else 0)]) or (m.group(3) or "").lower() in ("at least", "minimum")
        add(lo - shift, 3 if above else lo - shift, m)
    return bits, evidence


_DEG = [
    (PHD, re.compile(r"\bph\.?\s?d\.?\b|\bdoctora(?:l|te)\b|\bpost-?doc", re.I)),
    (MBA, re.compile(r"\bMBAs?\b(?=\s*(?:/|,|\)|\.|student|candidate|degree|program|intern|level|or\b|and\b|graduate|$))(?<!\bthe MBA)|\b(?:pursuing|enrolled|toward)\b[^.\n]{0,60}\bM\.?B\.?A\b|\bM\.B\.A\.")),
    (LAW, re.compile(r"\bJ\.?D\.?\b(?! Power| Edwards)|\blaw (?:student|school|clerk)|\bjuris doctor|\b[12]L\b")),
    (HEALTH, re.compile(r"\bpharm\.?\s?d\b|\bpharmacy (?:student|school|intern)|\b(?:nursing|medical|dental|veterinary) (?:student|school)\b|\bBSN\b|\bnurs(?:e|ing) (?:intern|extern)|\bAPPE\b", re.I)),
    (MS, re.compile(r"\bmaster(?:'?s|s')?(?: of| degree| program| student|\b(?=[,/ ]+(?:or|and|ph|student|candidate|level)))|\bmaster's\b|\bM\.S\.|\bMS (?:degree|in\b|student|or ph|and ph)|\bB\.?S\.?\s?[/,&]\s?M\.?S\b|\bMS\s?/\s?ph\.?d|\bgraduate (?:student|degree|program|level|studies)|\b(?:M\.?Eng|MSc|MSEE|MSCS)\b|\badvanced degree\b", re.I)),
]
_BACH = re.compile(r"\bbachelor|\bundergrad|\bB\.?\s?S\.?(?:c|E|N)?\.?\b(?=[ /,.)]|$)|\bB\.?A\.?\b(?=[ /,)])|\bB\.?Eng\b|\b(?:four|4)[- ]year (?:college|degree|university|accredited|program)|\bcollege (?:student|degree|junior|senior)|\b(?:enrolled|pursuing|studying)\b.{0,60}\b(?:degree|college|university)", re.I)
_ASSOC = re.compile(r"\bassociate(?:'?s|s')? degree|\bcommunity college|\b(?:two|2)[- ]year (?:college|degree)|\btechnical (?:college|school)", re.I)
_HSCH = re.compile(r"\bhigh[- ]school (?:student|junior|senior|intern|sophomore|age)|\b(?:current|rising) high[- ]school|\benrolled in high school", re.I)


def eligibility(title, text):
    """-> dict(lv=bitmask, any_ug=bool, assoc=bool, why=str)"""
    bits, why = class_years(text)
    t_bits, _ = class_years(title)
    degs = 0
    title_degs = 0
    for bit, rx in _DEG:
        if rx.search(title):
            title_degs |= bit
        m = rx.search(text)
        if m:
            degs |= bit
            if not why and bit != MS:
                why = sentence_at(text, m.start(), m.end())
    if re.search(r"\bgraduate intern|\bgrad intern|\bgraduate (?:student|co-?op)", title, re.I) and not re.search("undergrad", title, re.I):
        title_degs |= MS | PHD
    bach = _BACH.search(text)
    title_bach = re.search(r"\bundergrad|\bbachelor|\bBS\b|\bB\.S", title, re.I)
    if _HSCH.search(title) or _HSCH.search(text):
        bits |= HS
        if not why:
            m = _HSCH.search(text)
            why = sentence_at(text, m.start(), m.end()) if m else why

    if t_bits:
        bits = t_bits
    if (title_degs | degs) & HEALTH and re.search(r"\bpharm|\bnurs|\bmedical|\bdental|\bveterin|\bdvm\b", title, re.I):
        # A PharmD is a doctorate and a "graduate intern" here is a pharmacy graduate: neither is a PhD role
        return {"lv": HEALTH, "any_ug": False, "assoc": False, "why": why}
    if title_degs and not title_bach:
        # "PhD Intern" means PhD, whatever else the boilerplate mentions
        return {"lv": title_degs, "any_ug": False, "assoc": False, "why": why}
    any_ug = False
    if bach or title_bach or bits & UNDERGRAD:
        if title_bach and not title_degs:
            degs &= ~(PHD | MS | MBA | LAW)
        if not bits & UNDERGRAD:
            any_ug = True
            if not why and bach:
                why = sentence_at(text, bach.start(), bach.end())
    # Pay-grid and "what our team has" mentions of PhD/MBA do not make a posting PhD-only
    elif degs and not bits:
        pass
    return {"lv": bits | degs, "any_ug": any_ug, "assoc": bool(_ASSOC.search(text)), "why": why}


# ---------------------------------------------------------------- pay

_NUM = r"(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s?([kK])?\b"
_TO = r"--?|–|—|to|and|through"
MONEY = re.compile(rf"(?:US)?\$\s?{_NUM}(?:\s*(?:USD|(?:/|per|an)\s?(hr|hour|month|week|year|yr))?\s*({_TO})\s*(?:max(?:imum)?:?\s*)?(?:US)?\$?\s?{_NUM})?", re.I)
# Dollars without a $: "20 USD - 71 USD", "30.74 - 30.74 USD", "USD 35.00 - 46.00". _dollars writes it in front, where MONEY looks for it.
USD = re.compile(rf"\bUSD\s?\$?\s?(?=\d)|(?<![\d.,$])(?:(\d[\d,.]*\s?k?)(\s*(?:{_TO})\s*))?(\d[\d,.]*\s?k?)\s?USD\b", re.I)
SPLIT = re.compile(r"(?<=\$)\s?\d(?: ?\d)* \.(?=\d\d\b)")  # "$2 1 .00": the page's tags cut the number
PERIOD_AFTER = re.compile(r"^[\s.,)*USDusd]{0,8}(?:gross\s+)?(?:(?:/|per|an?|each|-)\s*)?(hour|hr|month|mo\b|week|wk|year|yr|annum|annual|day|pay period|semester|summer|term|bi-?week)", re.I)
PERIOD_NEAR = [("hour", re.compile(r"hourly|per hour|/ ?h(?:ou)?r|an hour", re.I)), ("month", re.compile(r"monthly|per month|/ ?mo(?:nth)?\b", re.I)),
               ("biweek", re.compile(r"\bbi-?weekly (?:base |gross )?(?:pay|salary|rate|range|wage|compensation|stipend)", re.I)), ("week", re.compile(r"(?<!bi)(?<!bi-)weekly|per week|/ ?w(?:ee)?k", re.I)), ("year", re.compile(r"annual|per year|yearly|/ ?y(?:ea)?r|per annum|salary", re.I))]
PAY_WORD = re.compile(r"\b(pay|paid|compensation|salary|wage|rate|hourly|earn|range|stipend)\b", re.I)
NOT_PAY = re.compile(r"^\s*\+?\s*(?:million|billion|trillion|[MB]\b|bn\b|MM\b)|^(?:(?!\bplus\b)[^+,;(\n]){0,25}\b(?:revenue|in sales|assets|portfolio|budget|deductible|referral|sign|scholarship|gift|reimburse|toward|401|relocation|housing|bonus|discount|tuition|meals?\b|commut)", re.I)
REPAID = re.compile(r"\breimburs\w+[^.;:$]{0,30}$", re.I)
UNPAID = re.compile(r"\b(?:this (?:is an?|internship is|position is|role is)|an|is)\s+unpaid\b|\bunpaid (?:internship|position|intern\b|role|opportunity|volunteer)|\b(?:for|academic|school|course) credit only|\bnot a paid\b|\bno (?:monetary )?compensation\b|\bnon-?paid\b", re.I)
BOUNDS = {"hour": (7, 220), "day": (56, 1600), "week": (250, 9000), "biweek": (500, 18000), "month": (900, 30000), "year": (15000, 400000)}
TO_HOUR = {"hour": 1, "day": 8, "week": 40, "month": 173.33, "year": 2080}


def _f(num, k):
    v = float(num.replace(",", ""))
    return v * 1000 if k else v


def _period_for(lo, hint=None):
    order = [hint] if hint else ["hour", "month", "year"]
    for p in order:
        if p and BOUNDS[p][0] <= lo <= BOUNDS[p][1]:
            return p
    return None


def _dollars(m):
    low, to, high = m.groups()
    return "$" if not high else "$" + low + to + "$" + high if low else "$" + high


def pay_from_text(text):
    text = USD.sub(_dollars, SPLIT.sub(lambda m: m[0].replace(" ", ""), text))
    for m in MONEY.finditer(text):
        low, low_k, between, to, high, high_k = m.groups()
        after = text[m.end():m.end() + 45]
        before = text[max(0, m.start() - 110):m.start()]
        if NOT_PAY.search(after) and not between or REPAID.search(before):
            continue
        lo = _f(low, low_k or (high_k if high and float(low.replace(",", "")) < 1000 else None))
        hi = _f(high, high_k) if high else lo
        p = PERIOD_AFTER.search(after)
        stated = p.group(1) if p else between
        if between and not p and to.lower() == "and":
            hi = lo  # "$18 per hour and $100 for ...": two sums, not a range
        period = None
        if stated:
            w = stated.lower()
            if w in ("semester", "summer", "term", "pay period"):
                continue
            period = {"h": "hour", "m": "month", "w": "week", "y": "year", "a": "year", "d": "day", "b": "biweek"}[w[0]]
        elif PAY_WORD.search(before) or PAY_WORD.search(after) or high and re.match(r"\s*USD\b", after):
            near = before[-80:] + " " + after
            hint = next((n for n, rx in PERIOD_NEAR if rx.search(near) and BOUNDS[n][0] <= lo <= BOUNDS[n][1]), None)
            period = hint or (_period_for(lo) if high else None)
        if not period:
            continue
        if period == "year" and high and hi <= BOUNDS["hour"][1] and PAY_WORD.search(before):
            period = "hour"  # "Salary Range: $21.00 - $21.00 /Yr", an hour's pay with the wrong unit
        least, most = BOUNDS[period]
        if hi < lo or hi > most:
            hi = lo
        # Pay before tips starts lower: "$5 - $7 per hour" is known by its upper end
        if not least <= lo <= most and not (stated and period == "hour" and 1 <= lo < least <= hi):
            continue
        return (lo / 2, hi / 2, "week") if period == "biweek" else (lo, hi, period)
    return None


def pay(job, text):
    """-> dict(lo, hi: dollars per hour; raw amounts; period; cur) or {}"""
    lo, hi = job.get("salary_min"), job.get("salary_max")
    cur = (job.get("salary_currency") or "").upper()
    period = (job.get("salary_period") or "").lower() or None
    if lo or hi:
        lo, hi = lo or hi, hi or lo
        period = period if period in BOUNDS else _period_for(lo)
        if period and cur in ("", "USD") and not BOUNDS[period][0] <= lo <= BOUNDS[period][1]:
            period = _period_for(lo)
        if period:
            return {"lo": lo, "hi": max(lo, hi), "per": period, "cur": cur or "USD"}
    if job.get("salary_summary"):
        got = pay_from_text("pay " + job["salary_summary"])
        if got:
            return {"lo": got[0], "hi": got[1], "per": got[2], "cur": cur or "USD"}
    if job.get("country_iso") in ("US", None, "CA"):
        got = pay_from_text(text)
        if got:
            return {"lo": got[0], "hi": got[1], "per": got[2], "cur": "CAD" if job.get("country_iso") == "CA" else "USD"}
    return {}


# ---------------------------------------------------------------- dates

_MD = r"(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
DATE = re.compile(rf"\b{_MD}\.?\s+(\d{{1,2}})(?:st|nd|rd|th)?(?:,?\s+(20\d\d))?\b|\b(\d{{1,2}})(?:st|nd|rd|th)?\s+{_MD}\.?,?\s+(20\d\d)\b|\b(\d{{1,2}})/(\d{{1,2}})/((?:20)?\d\d)\b|\b(20\d\d)-(\d\d)-(\d\d)\b", re.I)
DEADLINE = re.compile(
    r"\b(?:application (?:deadline|due date|window|period|close)|deadline(?: to apply| for applications?| date)?|apply (?:by|before|no later than|prior to)|"
    r"applications? (?:must|should|will|are|is|period|window)?\s?(?:be )?(?:received|submitted|accepted|due|closes?|closing|open)|clos(?:es|ing) (?:date|on)|close date|"
    r"(?:job |posting |position |role |requisition )+(?:will )?(?:be )?(?:clos(?:e|es|ing)|end|expire|unpost|remain open|open)(?: date)?|accepting applications (?:until|through)|unposting date|"
    r"submit (?:your |an )?application.{0,30}(?:by|before))\b", re.I)


def _mkdate(g, ref):
    try:
        if g[0]:
            mon, day, year = _MON[g[0][:3].lower()], int(g[1]), g[2]
        elif g[3]:
            mon, day, year = _MON[g[4][:3].lower()], int(g[3]), g[5]
        elif g[6]:
            mon, day, year = int(g[6]), int(g[7]), g[8]
        else:
            return dt.date(int(g[9]), int(g[10]), int(g[11]))
        if year:
            y = int(year)
            return dt.date(y + 2000 if y < 100 else y, mon, day)
        d = dt.date(ref.year, mon, day)
        return d if d >= ref - dt.timedelta(days=3) else dt.date(ref.year + 1, mon, day)
    except (ValueError, KeyError):
        return None


def deadline(structured, posted, text):
    ref = posted or TODAY
    if structured:
        m = re.match(r"(\d{4})-(\d\d)-(\d\d)", str(structured))
        if m:
            try:
                d = dt.date(*map(int, m.groups()))
                # Far-off "deadlines" are ATS defaults, not dates anyone set
                if d <= ref + dt.timedelta(days=400):
                    return d
            except ValueError:
                pass
    for m in DEADLINE.finditer(text):
        seg = re.split(r"\n\n", text[m.end():m.end() + 110])[0]
        found = [_mkdate(d.groups(), ref) for d in DATE.finditer(seg)]
        found = [d for d in found if d and ref - dt.timedelta(days=3) <= d <= ref + dt.timedelta(days=400)]
        if found:
            # "open from Dec 1 to Jan 15" -> the later one
            return max(found[:2])
    return None


TERM = re.compile(r"\b(summer|fall|autumn|spring|winter)\b(?:\s+(?:term|semester|season|internship|intern|co-?op|program|of|session|quarter))*[\s,/-]*(?:'|20)?(2[5-9])\b|\b20(2[5-9])\s*[-–:]?\s*(?:u\.?s\.?\s+|global\s+)?(summer|fall|autumn|spring|winter)\b", re.I)
SEASON = re.compile(r"\b(summer|fall|autumn|spring|winter)\b", re.I)


def terms(title, text):
    out = []

    def scan(s):
        for m in TERM.finditer(s):
            season = (m.group(1) or m.group(4)).capitalize().replace("Autumn", "Fall")
            y = 2000 + int(m.group(2) or m.group(3))
            if y >= TODAY.year and (y > TODAY.year or season in ("Winter", "Fall")):
                t = f"{season} {y}"
                if t not in out:
                    out.append(t)
    scan(title)
    if not out:
        s = SEASON.search(title)
        y = re.search(r"\b(20(?:2[6-9]))\b", title)
        if s and y and int(y.group(1)) > TODAY.year:
            out.append(f"{s.group(1).capitalize().replace('Autumn', 'Fall')} {y.group(1)}")
    if not out:
        scan(text)
        out[:] = out[:3]
    return out


DUR = re.compile(r"\b(\d{1,2})(?:\s*(?:-|–|to)\s*(\d{1,2}))?[\s-]*(week|month)s?\b(?=.{0,40}\b(?:intern|program|co-?op|assignment|placement|summer|long|duration|period|rotation|paid))|\b(?:duration|length|lasts?|for|run(?:s|ning)?)\b.{0,25}?\b(\d{1,2})(?:\s*(?:-|–|to)\s*(\d{1,2}))?[\s-]*(week|month)s?\b", re.I)


def duration_weeks(text):
    for m in DUR.finditer(text[:9000]):
        a, b, unit = (m.group(1), m.group(2), m.group(3)) if m.group(1) else (m.group(4), m.group(5), m.group(6))
        n = int(b or a) * (4.345 if unit.lower() == "month" else 1)
        if 3 <= n <= 60:
            return round(n)
    return None


# ---------------------------------------------------------------- restrictions and perks

VISA_NO = re.compile(r"\b(?:not|unable to|cannot|can't|won't|no|without|nor|neither)\b[^.\n]{0,90}\b(?:sponsor\w*|visa)\b|\bsponsorship\b[^.\n]{0,40}\b(?:not|unavailable)\b|\bwithout (?:the need for |requiring |employer |visa |company )*sponsorship", re.I)
VISA_YES = re.compile(r"\b(?:visa )?sponsorship (?:is |may be |will be )?(?:available|offered|provided|considered)|\b(?:will|do|can|able to|happy to|we) (?:consider )?sponsor\w* (?:\w+ ){0,3}(?:visa|h-?1b|international|candidates)|\b(?:CPT|OPT)\b[^.\n]{0,60}\b(?:accept\w*|eligible|welcome|support\w*|considered)|\bE-?Verify\b[^.\n]{0,40}\bSTEM OPT", re.I)
CITIZEN = re.compile(r"\b(?:must be|be|requires?|required|only|need to be)\b[^.\n]{0,40}\b(?:U\.?S\.?|United States|American)\s+citizen(?!s? (?:or|and|/|,)[^.\n]{0,40}(?:permanent|resident|green|national|person))|\b(?:U\.?S\.?|United States)\s+citizenship\b(?![^.\n]{0,30}\b(?:or|not)\b)|\bU\.?S\.? citizens? only", re.I)
USPERSON = re.compile(r"\bU\.?S\.?\s+persons?\b|\bITAR\b|\bexport[- ]control|\b(?:citizen|national)s?\b[^.\n]{0,60}\b(?:lawful |legal )?permanent resident|\bExport Administration Regulations\b", re.I)
CLEARANCE = re.compile(r"\b(?:security|secret|sci|ts/sci|active|dod|doe|government|q|l) clearance|\bclearance (?:required|eligib)|\bobtain (?:and maintain )?an?\b[^.\n]{0,40}\bclearance|\bTS/SCI\b", re.I)
HOUSING = re.compile(r"\b(?:housing|relocation|lodging)\s+(?:is |will be )?(?:stipend|assistance|provided|allowance|support|package|available|included|offered|benefit)|\b(?:corporate|company|free|subsidi[sz]ed|provided|intern) housing", re.I)
NO_HOUSING = re.compile(r"\b(?:no|not|without)\b[^.\n]{0,35}\b(?:housing|relocation)|\b(?:housing|relocation)[^.\n]{0,40}\b(?:not|unavailable|is not)\b", re.I)
ROLLING = re.compile(r"\brolling (?:basis|review|admission)|\bopen until filled|\buntil (?:the )?(?:position|role)s? (?:is|are) filled", re.I)
PART = re.compile(r"\bpart[- ]time\b", re.I)
FULLT = re.compile(r"\bfull[- ]time\b|\b40 hours", re.I)
RETURN = re.compile(r"\breturn offer|\bconver(?:t|sion) to (?:a )?full[- ]time|\bpotential (?:for|to)[^.\n]{0,30}full[- ]time|\bfull[- ]time (?:offer|conversion|opportunit)", re.I)
GPA1 = re.compile(r"\bGPA\b[^.\n]{0,45}?\b([2-4]\.\d{1,2})\b", re.I)
GPA2 = re.compile(r"\b([2-4]\.\d{1,2})\b(?:\s*(?:\+|/\s*4(?:\.0+)?|or (?:higher|above|better|greater)|on a 4\.0 scale|cumulative|minimum|overall|out of 4\.0|and above))*\s*(?:\w+\s){0,2}\bGPA\b", re.I)


def gpa(text):
    for rx in (GPA2, GPA1):
        for m in rx.finditer(text):
            v = float(m.group(1))
            if 2.0 <= v < 4.0:
                return v
    return None


FLAGS = ["unpaid", "visa_no", "visa_yes", "citizen", "us_person", "clearance", "housing", "rolling", "part_time", "full_time", "return_offer", "community_college"]


def flags(title, text, has_pay, assoc):
    f = set()
    if not has_pay and (UNPAID.search(text) or re.search(r"\bunpaid\b", title, re.I)):
        f.add("unpaid")
    if VISA_NO.search(text):
        f.add("visa_no")
    elif VISA_YES.search(text):
        f.add("visa_yes")
    if CITIZEN.search(text):
        f.add("citizen")
    elif USPERSON.search(text):
        f.add("us_person")
    if CLEARANCE.search(text):
        f.add("clearance")
    if HOUSING.search(text) and not NO_HOUSING.search(text):
        f.add("housing")
    if ROLLING.search(text):
        f.add("rolling")
    if PART.search(title) or (PART.search(text) and not FULLT.search(text)):
        f.add("part_time")
    elif FULLT.search(title) or FULLT.search(text):
        f.add("full_time")
    if RETURN.search(text):
        f.add("return_offer")
    if assoc:
        f.add("community_college")
    return f


# ---------------------------------------------------------------- vocabularies

def _vocab(pairs):
    return [(name, re.compile(rx, re.I if not cs else 0)) for name, rx, *rest in pairs for cs in [bool(rest)]]


SKILLS = _vocab([
    ("Python", r"\bpython\b"), ("C++", r"\bC\+\+"), ("C", r"\bC\s?/\s?C\+\+|\bC,\s|\bembedded C\b|\bC programming", 1), ("C#", r"\bC#|\.NET\b"), ("Java", r"\bjava\b(?!\s?script)"),
    ("JavaScript", r"\bjavascript\b|\bnode\.?js\b"), ("TypeScript", r"\btypescript\b"), ("React", r"\breact(?:\.?js|\b(?= |,|/)(?! to| quick| well))"), ("Go", r"\bGolang\b|\bGo\b(?=,|/| or | and (?:Python|Java|Rust))", 1),
    ("Rust", r"\bRust\b(?!\s?belt)", 1), ("SQL", r"\bSQL\b|\bpostgres|\bmysql"), ("R", r"\bR\b(?=\s?[,/]\s?(?:Python|SQL|SAS|Stata|MATLAB))|(?:Python|SQL|SAS|Stata)\s?(?:,|/|or|and)\s?R\b", 1),
    ("MATLAB", r"\bmatlab\b|\bsimulink\b"), ("Linux", r"\blinux\b|\bunix\b"), ("Git", r"\bgit(?:hub|lab)?\b"), ("AWS", r"\bAWS\b|\bamazon web services"), ("Azure", r"\bazure\b"), ("GCP", r"\bGCP\b|\bgoogle cloud"),
    ("Docker/Kubernetes", r"\bdocker\b|\bkubernetes\b"), ("Machine learning", r"\bmachine learning\b"), ("PyTorch/TensorFlow", r"\bpytorch\b|\btensorflow\b"), ("LLMs", r"\bLLMs?\b|\blarge language model"), ("Computer vision", r"\bcomputer vision\b"),
    ("Verilog/SystemVerilog", r"\bverilog\b|\bsystemverilog\b"), ("VHDL", r"\bVHDL\b"), ("FPGA", r"\bFPGAs?\b"), ("RTL", r"\bRTL\b"), ("UVM", r"\bUVM\b"), ("ASIC", r"\bASICs?\b"),
    ("PCB design", r"\bPCBs?\b|\bprinted circuit"), ("Altium/KiCad", r"\baltium\b|\bkicad\b|\borcad\b|\ballegro\b"), ("SPICE", r"\b(?:lt|p|h)?spice\b"), ("Embedded", r"\bembedded (?:system|software|c\b|firmware|linux|development)|\bmicrocontroller"), ("RTOS", r"\bRTOS\b"),
    ("Lab equipment", r"\boscilloscope|\bspectrum analy|\blogic analy|\bmultimeter"), ("RF", r"\bRF\b", 1), ("Signal processing", r"\bDSP\b|\bsignal processing"), ("Power electronics", r"\bpower electronics\b|\bpower conver"), ("Soldering", r"\bsolder"), ("PLC", r"\bPLCs?\b"),
    ("ROS", r"\bROS\s?2?\b", 1), ("SolidWorks", r"\bsolid\s?works\b"), ("CAD", r"\bCAD\b"), ("NX/CATIA/Creo", r"\bCATIA\b|\bCreo\b|\bSiemens NX\b|\bNX\b"), ("AutoCAD", r"\bautocad\b"), ("Revit", r"\brevit\b"), ("FEA/CFD", r"\bFEA\b|\bCFD\b|\bansys\b|\bfinite element"), ("GD&T", r"\bGD&T\b"), ("3D printing", r"\b3-?D print|\badditive manufacturing"), ("CNC/machining", r"\bCNC\b|\bmachine shop"),
    ("Excel", r"\bexcel\b(?! in| at)"), ("Tableau/Power BI", r"\btableau\b|\bpower\s?bi\b"), ("SAP", r"\bSAP\b", 1), ("Salesforce", r"\bsalesforce\b"), ("Figma", r"\bfigma\b"), ("Adobe CC", r"\badobe\b|\bphotoshop\b|\bindesign\b|\billustrator\b"), ("Video editing", r"\bpremiere\b|\bvideo edit|\bfinal cut"),
    ("Social media", r"\bsocial media\b"), ("SEO", r"\bSEO\b"), ("Financial modeling", r"\bfinancial model"), ("Lab techniques", r"\bPCR\b|\bcell culture|\bchromatograph|\bHPLC\b|\bpipett"), ("GIS", r"\bGIS\b|\barcgis\b"), ("Spanish", r"\bspanish\b"), ("Driver's license", r"\bdriver'?s? licen[sc]e"),
])
MAJORS = _vocab([
    ("Computer science", r"\bcomputer science\b|\bcomp(?:uter)? sci\b|\bsoftware engineering\b(?=[^.\n]{0,60}(?:degree|major|related field|or related))"), ("Computer engineering", r"\bcomputer (?:and electrical )?engineering\b|\bECE\b"), ("Electrical engineering", r"\belectrical\b[^.\n]{0,30}\bengineering\b|\belectronics? engineering|\bEE\b(?=[ ,/)])"),
    ("Mechanical engineering", r"\bmechanical\b[^.\n]{0,40}\bengineering\b|\bmechatronic"), ("Aerospace engineering", r"\baero(?:space|nautical)\b[^.\n]{0,40}\bengineering\b"), ("Civil engineering", r"\b(?:civil|structural|environmental)\b[^.\n]{0,40}\bengineering\b"), ("Chemical engineering", r"\bchemical\b[^.\n]{0,30}\bengineering\b"),
    ("Industrial engineering", r"\bindustrial\b[^.\n]{0,30}\bengineering\b"), ("Biomedical engineering", r"\bbiomedical\b[^.\n]{0,30}\bengineering\b|\bbioengineering"), ("Materials science", r"\bmaterials? (?:science|engineering)"), ("Information systems / IT", r"\binformation (?:systems|technology)\b|\bMIS\b|\bcyber ?security\b"),
    ("Data science", r"\bdata (?:science|analytics)\b"), ("Math / statistics", r"\bmath(?:ematics)?\b|\bstatistics\b"), ("Physics", r"\bphysics\b"), ("Finance", r"\bfinance\b"), ("Accounting", r"\baccounting\b"), ("Economics", r"\beconomics\b"), ("Business", r"\bbusiness (?:administration|management|major|degree)|\bdegree in business|\bbusiness,"),
    ("Marketing", r"\bmarketing\b(?=[^.\n]{0,60}(?:degree|major|related|communications|business))"), ("Communications / journalism", r"\bcommunications\b|\bjournalism\b|\bpublic relations"), ("Supply chain", r"\bsupply chain\b|\blogistics\b"), ("Human resources", r"\bhuman resources?\b"), ("Biology / life sciences", r"\bbiology\b|\blife sciences?\b|\bbiochem|\bbiotech"),
    ("Chemistry", r"\bchemistry\b"), ("Psychology / social science", r"\bpsychology\b|\bsociology\b|\bsocial work\b"), ("Design", r"\bgraphic design\b|\bindustrial design\b|\binteraction design\b|\bHCI\b"), ("Architecture", r"\barchitecture\b(?=[^.\n]{0,40}(?:degree|student|program|school|major))"), ("Construction management", r"\bconstruction (?:management|science|engineering)"),
    ("Political science / policy", r"\bpolitical science\b|\bpublic policy\b|\binternational relations"), ("Environmental science", r"\benvironmental (?:science|studies)|\bforestry\b|\becology\b"), ("Agriculture", r"\bagricultur|\bagronomy|\bhorticultur|\banimal science"), ("Hospitality", r"\bhospitality\b|\bculinary\b"),
])

CATEGORIES = [
    ("Quant & trading", r"\bquant(?:itative)?\b(?!.*(?:marketing|ux|user research))|\btrad(?:er|ing)\b(?!.*(?:marketing|card))|\balgorithmic"),
    ("Hardware & electrical", r"\bhardware\b|\belectrical\b|\belectronic|\basic\b|\bfpga\b|\brtl\b|\bvlsi\b|\bsoc\b(?! analyst)|\bsilicon\b|\bpcb\b|\banalog\b|\bmixed[- ]signal|\brf\b|\bfirmware\b|\bembedded\b|\bphotonic|\bsemiconductor|\bchip\b|\bcircuit|\bpower (?:electronics|systems|engineer)|\bsignal integrity|\bdesign verification|\bphysical design|\bavionic|\bemc\b|\bantenna|\bcomputer engineer|\blayout\b.*(?:intern|engineer)|\boptic(?:s|al)\b|\blithograph|\bwafer|\bdata ?cent(?:er|re)"),
    ("AI, ML & data", r"\bmachine learning\b|\bml\b|\bai\b|\bartificial intelligence|\bdeep learning|\bdata\b(?! ?cent(?:er|re)| entry)|\banalytics\b|\bcomputer vision|\bnlp\b|\bllm|\bbusiness intelligence|statistic|\bresearch scientist"),
    ("Security", r"\bcyber|\binfosec|\bsecurity (?:engineer|analyst|operations|research|intern)|\bsoc analyst|\binformation security|\bpenetration"),
    ("Software", r"\bsoftware\b|\bswe\b|\bsde\b|\bdeveloper\b(?!.*business)|\bfull[- ]?stack|\bback[- ]?end|\bfront[- ]?end|\bweb (?:dev|engineer)|\bmobile (?:dev|engineer|app)|\bios\b|\bandroid|\bdevops|\bsite reliability|\bsre\b|\bcloud\b|\bplatform engineer|\bprogramm(?:er|ing)|\bcomputer science|\bqa (?:engineer|automation)|\bcompiler|\bgame (?:engineer|programmer)|\binfrastructure engineer|\btest automation|\binformatik|\bentwickl"),
    ("Robotics & automation", r"\brobot|\bautonom|\bcontrols?\b.*(?:engineer|intern|co-?op)|\bautomation\b|\bmechatronic|\bguidance|\bgnc\b"),
    ("Aerospace & defense", r"\baerospace|\bpropulsion|\baerodynam|\bflight\b|\bspacecraft|\bsatellite|\blaunch\b|\bmissile|\baircraft|\baviation"),
    ("Mechanical & manufacturing", r"\bmechanical\b|\bmanufactur|\bproduction (?:engineer|intern)|\btooling|\bmachin(?:e design|ing|ist)|\bcnc\b|\bweld|\bprocess engineer|\bindustrial engineer|\bquality (?:engineer|assurance|control|intern)|\bthermal|\bmaintenance|\bplant\b|\bmaterials?\b|\bproduct design engineer|\bautomotive|\breliability|\bcontinuous improvement|\blean\b|\bhvac"),
    ("Civil, construction & architecture", r"\bcivil\b|\bconstruct|\bstructural|\btransportation (?:engineer|plan|intern)|\bgeotech|\bsurvey|\barchitect(?:ure|ural)?\b(?!.*(?:software|solution|data|cloud))|\burban|\bland (?:development|scape)|\bestimat|\bwater resources|\bwastewater|\bbridge|\bmep\b|\bfield engineer|\bproject engineer|\broadway|\binterior design"),
    ("Energy, chemical & environmental", r"\benergy\b|\bchemical|\bpetroleum|\bnuclear|\brenewable|\bsolar|\bwind\b|\benvironment|\bsustainab|\bgeolog|\boil\b|\bgas\b|\bclimate|\bforest|\bwildlife|\bconservation|\behs\b|\bsafety\b|\bgeoscien"),
    ("Other engineering", r"\bengineer|\btechnician|\btechnical intern|\br&d\b"),
    ("Science & research", r"\bresearch\b|\bscien(?:ce|tist)|\blab(?:oratory)?\b|\bbiolog|\bchemist|\bbiotech|\bclinical\b|\bpharmacolog|\bphysics|\bgenom|\bbioinform|\btoxicolog|\bmicrobio"),
    ("Healthcare", r"\bnurs|\bpharmac|\bmedical|\bhealth|\bpatient|\bphysical therap|\bdental|\bveterinar|\bcounsel(?:or|ing)|\btherap|\bdietetic|\bradiolog|\bsocial work"),
    ("Product & project management", r"\bproduct (?:manage|owner|intern|strategy|operations|analyst)|\bapm\b|\bprogram manage|\bproject (?:manage|coordinat|control)|\btechnical program"),
    ("Design & UX", r"\bdesign(?:er)?\b|\bux\b|\bui\b|\bcreative\b|\bgraphic|\banimation|\billustrat|\b3d artist"),
    ("Finance & accounting", r"\bfinanc|\bassurance\b|\baccount(?:ing|ant)|\baudit|\btax\b|\binvestment|\bbank|\basset management|\bprivate equity|\bventure|\bcredit\b|\btreasury|\bactuar|\bunderwrit|\binsurance|\bwealth|\bequity\b|\brisk\b|\bpayroll|\bvaluation|\bcapital markets|\bprocurement finance"),
    ("Consulting & strategy", r"\bconsult|\bstrategy\b|\bstrategic|\badvisory|\btransaction|\bmanagement trainee"),
    ("Marketing & communications", r"\bmarket(?!s\b)|\bsocial media|\bcommunications?\b|\bpublic relations|\bpr\b|\bcontent\b|\bbrand|\bseo\b|\badvertis|\bcopywrit|\bevents?\b|\bgrowth\b|\bcampaign"),
    ("Media & journalism", r"\bmedia\b|\bjournalis|\beditor|\bvideo|\bphotograph|\bbroadcast|\bfilm|\bproduction assistant|\bnews|\bpublish|\bpodcast|\bmusic"),
    ("Sales & customer success", r"\bsales\b|\bbusiness development|\bcustomer|\baccount (?:manage|executive)|\bclient|\bpartnership"),
    ("People & HR", r"\bhuman resources?\b|\bhr\b|\brecruit|\btalent|\bemployee (?:benefits|relations|experience)|\bpeople (?:operations|team|&)|\blearning (?:and|&) development|\bdiversity"),
    ("Supply chain & operations", r"\bsupply chain|\blogistic|\bprocure|\bpurchas|\boperations?\b|\bwarehouse|\binventory|\bsourcing|\bbuyer|\bmerchandis|\bdistribution|\btransportation|\bfleet"),
    ("Legal & compliance", r"\blegal|\blaw\b|\bparalegal|\bcomplian|\bregulatory|\bpatent|\bcontracts?\b|\bprivacy"),
    ("Policy, government & nonprofit", r"\bpolicy|\bgovernment|\bpublic (?:affairs|service|administration|works)|\bnon-?profit|\bfundrais|\badvocacy|\bcommunity (?:engagement|outreach|relations)|\bphilanthrop|\blegislat|\bcity\b|\bcounty"),
    ("Education", r"\bteach|\btutor|\beducat|\bcurriculum|\bcamp\b|\bschool\b|\blibrar|\bmuseum|\byouth"),
    ("Hospitality, retail & sports", r"\bhospitality|\bhotel|\bculinary|\brestaurant|\bfood\b|\bretail|\bstore\b|\bsport|\bathletic|\brecreation|\bfitness|\bentertainment|\bhair|\bguest|\btourism|\bgolf|\bfashion|\bbuying"),
    ("IT & support", r"\binformation technology|\bit\b|\bhelp ?desk|\bnetwork|\bsystems? (?:admin|analyst|engineer)|\bdesktop|\bsupport\b|\berp\b|\bsalesforce|\btechnology\b"),
    ("Real estate", r"\breal estate|\bproperty|\bleasing|\bfacilit"),
    ("Agriculture & food science", r"\bagricult|\bagronom|\bfarm|\bcrop|\bhorticult|\blivestock|\bseed\b|\bgrain"),
    ("Business & administration", r"\bbusiness\b|\badministrat|\boffice\b|\bmanagement\b|\bcorporate\b|\bexecutive\b|\bcoordinator"),
]
CATEGORIES = [(n, re.compile(rx, re.I)) for n, rx in CATEGORIES]
CATEGORY_NAMES = [n for n, _ in CATEGORIES] + ["General / rotational"]


def category(title, department):
    t = re.sub(r"\b(?:intern(?:ship)?s?|co-?ops?|summer|fall|spring|winter|20\d\d|student|program)\b", " ", title, flags=re.I)
    for name, rx in CATEGORIES:
        if rx.search(t) or rx.search(title):
            return name
    if department:
        for name, rx in CATEGORIES:
            if rx.search(department):
                return name
    return "General / rotational"


# ---------------------------------------------------------------- places

STATES = {"AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas", "CA": "California", "CO": "Colorado", "CT": "Connecticut", "DE": "Delaware", "DC": "District of Columbia", "FL": "Florida", "GA": "Georgia", "HI": "Hawaii", "ID": "Idaho", "IL": "Illinois", "IN": "Indiana", "IA": "Iowa", "KS": "Kansas", "KY": "Kentucky", "LA": "Louisiana", "ME": "Maine", "MD": "Maryland", "MA": "Massachusetts", "MI": "Michigan", "MN": "Minnesota", "MS": "Mississippi", "MO": "Missouri", "MT": "Montana", "NE": "Nebraska", "NV": "Nevada", "NH": "New Hampshire", "NJ": "New Jersey", "NM": "New Mexico", "NY": "New York", "NC": "North Carolina", "ND": "North Dakota", "OH": "Ohio", "OK": "Oklahoma", "OR": "Oregon", "PA": "Pennsylvania", "PR": "Puerto Rico", "RI": "Rhode Island", "SC": "South Carolina", "SD": "South Dakota", "TN": "Tennessee", "TX": "Texas", "UT": "Utah", "VT": "Vermont", "VA": "Virginia", "WA": "Washington", "WV": "West Virginia", "WI": "Wisconsin", "WY": "Wyoming"}
_ABBR = re.compile(r"(?:^|[\s,;|/\-(])(" + "|".join(STATES) + r")(?=$|[\s,;|/\-)\d.])")
_FULL = re.compile(r"\b(" + "|".join(sorted(STATES.values(), key=len, reverse=True)) + r")\b(?! City,? (?!NY))", re.I)
_BY_NAME = {v.lower(): k for k, v in STATES.items()}
US_HINT = re.compile(r"\bUnited States\b|\bUSA?\b|\bU\.S\.")
# Big US cities that boards write without a state
US_CITY = re.compile(r"\b(?:NYC|SF|New York|San Francisco|Bay Area|Silicon Valley|Seattle|Boston|Austin|Chicago|Los Angeles|San Diego|San Jose|Atlanta|Denver|Houston|Dallas|Philadelphia|Pittsburgh|Washington,? D\.?C\.?)\b")
NO_PLACE = re.compile(r"(?:remote|virtual|hybrid|anywhere|work from home|multiple locations?|various locations?|flexible|nationwide|[\s,;/()|-])*", re.I)


def states(location):
    if not location:
        return []
    found = []
    for m in _ABBR.finditer(location):
        if m.group(1) not in found:
            found.append(m.group(1))
    for m in _FULL.finditer(location):
        s = _BY_NAME[m.group(1).lower()]
        if s == "WA" and re.search(r"washington,?\s*(?:d\.?c|dc)", location, re.I) and "WA" not in found:
            s = "DC"
        if s not in found:
            found.append(s)
    return found


PLACED = re.compile(r"[^,;]+, [A-Z0-9]{1,3}, ([A-Z]{2})(?:, [\w -]+)?")


def place_country(loc):
    """The country of a place written the SuccessFactors way, 'Ottawa, ON, CA, K2K 3G7' or 'Muscat, MA, OM', or None. Read as states, those are California and Massachusetts."""
    m = PLACED.fullmatch(loc or "")
    return m[1] if m else None


def in_us(loc, country, text=None):
    """Is a posting in the US? The country the source gives decides. Without one, the place must show it. Nothing in the place says where it is
    (remote, unplaced): then only a text that talks about the US counts. text=None means the text is not read yet, so those might still count."""
    if country:
        return country == "US"
    if states(loc) or US_HINT.search(loc) or US_CITY.search(loc):
        return True
    return bool(NO_PLACE.fullmatch(loc.strip())) and (text is None or bool(US_HINT.search(text)))


REMOTE = re.compile(r"\bremote\b|\bwork from home\b|\bvirtual (?:internship|position)", re.I)
HYBRID = re.compile(r"\bhybrid\b", re.I)


def workplace(job, title, text):
    w = job.get("workplace_type")
    if w in ("remote", "hybrid", "onsite"):
        return w
    if w == "onsite_or_remote":
        return "hybrid"
    where = f"{title} {job.get('location') or ''}"
    if HYBRID.search(where):
        return "hybrid"
    if job.get("is_remote") or REMOTE.search(where):
        return "remote"
    if re.search(r"\b(?:this|the) (?:role|position|internship|job) is (?:a )?(?:fully |100% )?remote|\bfully remote\b|\b100% remote\b", text, re.I):
        return "remote"
    if re.search(r"\bhybrid (?:work|role|schedule|position|model|environment|internship)|\b(?:position|role|internship) is hybrid", text, re.I):
        return "hybrid"
    if re.search(r"\bon-?site\b|\bin[- ](?:person|office)\b", text, re.I):
        return "onsite"
    return ""


# ---------------------------------------------------------------- all together

BOILER = re.compile(r"^(?:about (?:us|the (?:company|team|role|job|position))|job description|description|overview|position summary|summary|job summary|the (?:role|opportunity)|company (?:description|overview))\W*$", re.I)
ROLE_START = re.compile(r"\b(?:as an? [^.\n]{0,60}intern|in this (?:role|internship|position)|this (?:internship|role|position)|you will|the intern will|interns? will|we are (?:looking|seeking)|responsibilities|what you(?:'ll| will) do|is (?:seeking|looking for|hiring))\b", re.I)


def snippet(text, limit=260):
    m = ROLE_START.search(text)
    start = 0
    if m:
        start = max(text.rfind("\n", 0, m.start()) + 1, text.rfind(". ", 0, m.start()) + 2 if ". " in text[:m.start()] else 0)
    lines = [ln for ln in text[start:start + 1200].split("\n") if ln and not BOILER.match(ln)]
    s = re.sub(r"\s+", " ", " ".join(lines))
    return s if len(s) <= limit else s[:limit].rsplit(" ", 1)[0] + "…"


def graduate_only(job):
    """A posting that reads as an internship in the US and is only for graduate students."""
    title, text = html.unescape(job.get("title") or ""), plain(job.get("description"))
    rec = facts(job, title, text)
    return bool(rec) and rec["cc"] == "US" and not keep(rec)


def extract(job):
    """Raw job dict -> record dict, or None when it is not an internship."""
    title = re.sub(r"\s+", " ", html.unescape(job.get("title") or "")).strip()
    text = plain(job.get("description"))
    if not title or not is_internship(title, text, job.get("employment_type") == "INTERN" or job.get("engagement_type") == "internship"):
        return None
    rec = facts(job, title, text)
    return rec if rec and keep(rec) else None


def facts(job, title, text):
    """What a posting says, whatever kind of job it is (jobs.py reads full-time ones with it), or None when it is not in the US."""
    text = text[:20000]
    posted = None
    if job.get("posted_at"):
        try:
            posted = dt.datetime.fromisoformat(str(job["posted_at"]).replace("Z", "+00:00"))
            posted = posted if posted.tzinfo else posted.replace(tzinfo=dt.timezone.utc)
        except ValueError:
            posted = None
    now = dt.datetime.now(dt.timezone.utc)
    if posted and posted > now:
        posted = now
    dl = deadline(job.get("application_deadline"), posted.date() if posted else None, text)
    who = eligibility(title, text)
    p = pay(job, text)
    loc = re.sub(r"\s+", " ", html.unescape(job.get("location") or "")).strip(" ,;|")
    if not in_us(loc, job.get("country_iso"), text):
        return None
    st = states(loc)
    cc = "US"
    f = flags(title, text, bool(p), who["assoc"])
    rec = {
        "k": job["key"], "co": re.sub(r"\s+", " ", html.unescape(job.get("company") or "")).strip(), "t": title[:180], "loc": loc[:240], "st": st, "cc": cc,
        "wp": workplace(job, title, text), "url": job.get("apply_url") or job.get("url"), "src": job["source"], "board": job.get("board") or "",
        "post": int(posted.timestamp()) if posted else None, "dl": dl.isoformat() if dl else None,
        "lv": who["lv"], "ug": 1 if who["any_ug"] else 0, "why": who["why"], "cat": category(title, job.get("department")), "term": terms(title, text),
        "wk": duration_weeks(text), "gpa": gpa(text), "fl": sorted(f), "snip": snippet(text),
        "sk": [n for n, rx in SKILLS if rx.search(text) or rx.search(title)], "mj": [n for n, rx in MAJORS if rx.search(text)],
    }
    if p:
        rate = TO_HOUR[p["per"]]
        rec["pay"] = [round(p["lo"], 2), round(p["hi"], 2), p["per"], p["cur"]]
        rec["hr"] = round(p["lo"] / rate, 2), round(p["hi"] / rate, 2)
    return rec


def keep(rec):
    """The index holds US internships a college undergraduate (freshman to senior) can apply to. A posting that names no level stays.
    One that names only high school or only graduate levels goes; one open to undergraduates and others stays.
    Also applied to saved records, which were built before these limits."""
    lv = rec["lv"]
    if rec["src"] == "successfactors" and place_country(rec["loc"]) not in (None, "US"):
        return False
    return rec["cc"] == "US" and (not lv or bool(lv & UNDERGRAD) or bool(rec["ug"]))
