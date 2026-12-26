"""How the résumés meet the rest of rika!: where their files are, the PDFs ApplyAI sends, and the jobs they fit."""
from __future__ import annotations

import contextlib
import hashlib
import os
import re
import sqlite3
from collections import Counter
from collections.abc import Collection, Iterable, Sequence
from datetime import date
from pathlib import Path
from urllib.parse import quote

from kitty.config import Config, ResumeTermsFile
from kitty.core import jobs, resume_coach, resumes
from kitty.core.resume_versions import default_resume
from kitty.dates import now_iso
from kitty.db.connection import transaction
from kitty.models import Job
from kitty.settings import Settings

from . import model, written
from .bank import Bank
from .model import ResumeError
from .source import Desk
from .studio import LISTS, Studio, titled

#: Statuses that show somebody read it.
_ANSWERED = ("oa", "interview", "offer")
_COMMON = 0.05  # a term that a smaller share of postings asks for is not worth a row
#: Postings counted for one track. Reading one takes 8 ms, and a few hundred say what thousands do.
NEWEST = 300
#: Set for the window with only the résumés (desktop/src/resumes.rs): the workspace whose résumés it shows until it is given a folder of its own.
OF = "KITTY_RESUMES_OF"


# ---- where they are ------------------------------------------------------------------------------------

def home(conn: sqlite3.Connection, settings: Settings) -> Path:
    """The folder with the résumé files: the one the person named, else resumes/sources in the workspace."""
    named = conn.execute("SELECT folder FROM resume_module WHERE id=1").fetchone()[0]
    if named:
        return Path(named)
    return _theirs(Path(other)) if (other := os.environ.get(OF)) else settings.resumes_dir / "sources"


def _theirs(root: Path) -> Path:
    """The folder another workspace uses, without a chance to change anything there."""
    try:
        with contextlib.closing(sqlite3.connect(f"file:{quote(str(root / 'data' / 'apply.db'))}?mode=ro", uri=True)) as conn:
            named = conn.execute("SELECT folder FROM resume_module WHERE id=1").fetchone()
    except sqlite3.Error:  # none yet, or an older rika! that has no résumés page
        named = None
    return Path(named[0]) if named and named[0] else root / "resumes" / "sources"


def lists(settings: Settings) -> Path:
    """The recruiter lists the person keeps with rika!'s data; the window with only the résumés reads the same ones."""
    return (Path(other) / "data" if (other := os.environ.get(OF)) else settings.data_dir) / LISTS


def move(conn: sqlite3.Connection, named: str) -> Path | None:
    """Work in another folder from now on, or in the workspace's own when nothing is named."""
    folder = Path(named).expanduser() if named.strip() else None
    if folder is not None:
        if not folder.is_absolute():
            raise ResumeError("give the whole path of the folder")
        if not folder.is_dir():
            raise ResumeError(f"{folder}: no such folder")
        if not Desk(folder).versions and any(folder.iterdir()):
            raise ResumeError(f"{folder}: there are no resumes in it (.yaml files with 'sections:'), and it is not empty")
    conn.execute("UPDATE resume_module SET folder=? WHERE id=1", (str(folder or ""),))
    return folder


def shown_to_rika(conn: sqlite3.Connection) -> bool:
    return bool(conn.execute("SELECT rika FROM resume_module WHERE id=1").fetchone()[0])


def show_to_rika(conn: sqlite3.Connection, on: bool) -> None:
    conn.execute("UPDATE resume_module SET rika=? WHERE id=1", (int(on),))


def rescue(conn: sqlite3.Connection, settings: Settings) -> list[Path]:
    """Write what was edited in the Resume Workshop, which this module replaced, to files; once."""
    folder, made = settings.resumes_dir / "old-workshop", []
    if folder.exists():
        return []
    for row in conn.execute("SELECT title, entrypoint, source FROM workshop_docs WHERE revision > 1 AND archived = 0 ORDER BY created_at"):
        path = folder / (" ".join(re.findall(r"[\w.-]+", row["title"])) or "resume") / Path(row["entrypoint"]).name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(row["source"], encoding="utf-8")
        made.append(path)
    return made


# ---- the PDFs ApplyAI sends ------------------------------------------------------------------------------

def _sent(conn: sqlite3.Connection, resume_id: int) -> bool:
    return any(conn.execute(query, (resume_id,)).fetchone() for query in ("SELECT 1 FROM applications WHERE resume_id=? LIMIT 1", "SELECT 1 FROM resume_artifacts WHERE resume_id=?"))


def file(conn: sqlite3.Connection, settings: Settings, version: str, name: str, data: bytes) -> int:
    """File an exported PDF in ApplyAI's library under the résumé's title, which always names the newest one.

    Jobs and tracks that chose it follow. What an application was sent with keeps its bytes, under a dated title.
    """
    label, digest, stamp = titled(version), hashlib.sha256(data).hexdigest(), now_iso()
    path = settings.data_dir / "approved_resumes" / digest[:16] / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    with transaction(conn, immediate=True):
        old = resumes.get_resume_by_label(conn, label)
        ours = old is not None and conn.execute("SELECT 1 FROM resume_exports WHERE resume_id=?", (old.id,)).fetchone() is not None
        if old is not None and ours and (old.file_hash == digest or not _sent(conn, old.id)):
            conn.execute("UPDATE resumes SET file_path=?, file_hash=?, active=1, updated_at=? WHERE id=?", (str(path), digest, stamp, old.id))
            return old.id
        if old is not None:
            until = f"{label} · until {date.today():%b} {date.today().day}, {date.today().year}"
            taken = conn.execute("SELECT count(*) FROM resumes WHERE label=? OR label LIKE ?", (until, f"{until} (%")).fetchone()[0]
            conn.execute("UPDATE resumes SET label=?, active=0, updated_at=? WHERE id=?", (f"{until} ({taken + 1})" if taken else until, stamp, old.id))
        made = conn.execute("INSERT INTO resumes(label, file_path, file_hash, active, created_at, updated_at) VALUES(?,?,?,1,?,?)", (label, str(path), digest, stamp, stamp)).lastrowid
        conn.execute("INSERT INTO resume_exports(resume_id, version, created_at) VALUES(?,?,?)", (made, version, stamp))
        if ours:
            conn.execute("UPDATE jobs SET resume_id=?, updated_at=? WHERE resume_id=? AND id NOT IN (SELECT job_id FROM applications)", (made, stamp, old.id))
            conn.execute("UPDATE resume_default_overrides SET resume_id=? WHERE resume_id=?", (made, old.id))
        return made


def collect(conn: sqlite3.Connection, settings: Settings, desk: Studio) -> None:
    """File what was exported without ApplyAI: in the window with only the résumés, by an agent, or before both modules were on."""
    known = {row["version"]: row["file_hash"] for row in conn.execute(
        "SELECT e.version, r.file_hash FROM resume_exports e JOIN resumes r ON r.id = e.resume_id WHERE r.active = 1 ORDER BY e.resume_id")}
    for version in desk.desk.versions:
        try:
            path = desk.finished(version)
        except ResumeError:
            continue  # its source has a mistake; what was filed before stays
        if written.made_from(path) and hashlib.sha256(data := path.read_bytes()).hexdigest() != known.get(version):
            file(conn, settings, version, path.name, data)


def filed(conn: sqlite3.Connection) -> dict[str, int]:
    """The newest registered PDF of each résumé."""
    return {row["version"]: row["resume_id"] for row in conn.execute(
        "SELECT e.version, e.resume_id FROM resume_exports e JOIN resumes r ON r.id = e.resume_id WHERE r.active = 1 ORDER BY e.resume_id")}


def tracks(conn: sqlite3.Connection, config: Config) -> list[dict]:
    """The PDF each kind of job is sent unless one is chosen for the job itself."""
    return [{"name": track.name, "resume": chosen.id if (chosen := default_resume(conn, config, track.name)) else None} for track in config.tracks.tracks]


def use_for(conn: sqlite3.Connection, config: Config, track: str, resume_id: int) -> None:
    """Send this PDF to jobs of one kind from now on."""
    if config.track(track) is None:
        raise ResumeError(f"there is no track '{track}'")
    if not conn.execute("SELECT 1 FROM resumes WHERE id = ? AND active = 1", (resume_id,)).fetchone():
        raise ResumeError("there is no such PDF")
    before = default_resume(conn, config, track)
    with transaction(conn, immediate=True):
        past = conn.execute("SELECT history_id FROM resume_default_overrides WHERE track=?", (track,)).fetchone()
        event = conn.execute("INSERT INTO resume_version_history(track, action, from_resume_id, to_resume_id, previous_history_id, created_at) VALUES(?,'promote',?,?,?,?)",
                             (track, before.id if before else None, resume_id, past[0] if past else None, now_iso())).lastrowid
        conn.execute("INSERT INTO resume_default_overrides(track, resume_id, history_id) VALUES(?,?,?) ON CONFLICT(track) DO UPDATE SET resume_id=excluded.resume_id, history_id=excluded.history_id",
                     (track, resume_id, event))


def outcomes(conn: sqlite3.Connection) -> dict[str, dict[str, int]]:
    """How often each résumé was sent, and how often somebody answered with a next step; counts, not a judgement."""
    marks = ",".join("?" * len(_ANSWERED))
    return {row["version"]: {"sent": row["sent"], "answered": row["answered"]} for row in conn.execute(
        f"SELECT e.version, count(*) AS sent, sum(a.status IN ({marks})) AS answered FROM resume_exports e JOIN applications a ON a.resume_id = e.resume_id GROUP BY e.version", _ANSWERED)}


# ---- jobs ------------------------------------------------------------------------------------------------

def posting(conn: sqlite3.Connection, job_id: int) -> dict:
    job = jobs.get_job(conn, job_id)
    if job is None:
        raise ResumeError("that job is no longer there")
    return {"id": job.id, "company": job.company_name, "title": job.title, "text": job.jd_text or ""}


def copies(conn: sqlite3.Connection, desk: Studio) -> dict[int, str]:
    """The résumé made for each job, where there still is one."""
    there = set(desk.desk.versions)
    return {row["job_id"]: row["version"] for row in conn.execute("SELECT job_id, version FROM resume_copies") if row["version"] in there}


def copy_for(conn: sqlite3.Connection, desk: Studio, job_id: int, version: str) -> str:
    """A copy of a résumé for one job; the same one when it was made before."""
    if made := copies(conn, desk).get(job_id):
        return made
    job = posting(conn, job_id)
    made = desk.copy(version, f"{job['company']} {job['title']}"[:80], about=f"{job['company']}, {job['title']}")
    conn.execute("INSERT OR REPLACE INTO resume_copies(version, job_id, created_at) VALUES(?,?,?)", (made, job_id, now_iso()))
    return made


def _told(resume: model.Resume) -> str:
    """What the page shows in its entries and lines, with every list as a list: one-letter names count only inside one."""
    rows = []
    for section in resume.sections:
        rows += [model.plain(section.text), *(item.plain for item in section.items)]
        for entry in section.entries:
            for part in (entry, *entry.roles):
                rows += [model.plain(part.title), part.org, model.plain(part.note), f"with {', '.join(part.tags)}", *(line.plain for line in part.bullets)]
    return "\n".join(rows)


def _listed(resume: model.Resume) -> str:
    return "\n".join(f"{group.label}: {', '.join(group.items)}" for section in resume.sections for group in section.groups)


def _known(bank: Bank | None) -> str:
    return "\n".join([*(record.what for record in bank.entries.values()), *(f"with {', '.join(record.tools)}" for record in bank.entries.values() if record.tools), *bank.said]) if bank else ""


def _words(text: str) -> frozenset[str]:
    return frozenset(re.findall(r"[a-z]{3,}", text.lower()))


class _Pages:
    """What each résumé and its facts say, searched once for every term of the vocabulary."""

    def __init__(self, desk: Studio | None, matchers: Sequence[resume_coach.TermMatcher], among: Collection[str] | None):
        self.shown: dict[str, frozenset[str]] = {}
        self.known: dict[str, frozenset[str]] = {}
        self._named: dict[str, frozenset[str]] = {}

        def holds(text: str) -> frozenset[str]:
            plain = resume_coach.normalize_text(text)
            lowered = plain.lower()
            return frozenset(matcher.term for matcher in matchers if matcher.find(plain, lowered))

        for version in desk.desk.versions if desk else ():
            if among is not None and version not in among:
                continue
            try:
                resume = desk.desk.load(version)
                bank = desk.bank(resume)
            except ResumeError:
                continue  # its page says what is wrong with it
            self.shown[version], self.known[version] = holds(f"{_told(resume)}\n{_listed(resume)}"), holds(_known(bank))
            self._named[version] = _words(f"{titled(version)} {resume.about}")

    def best(self, asked: Iterable[str], job: Job) -> str | None:
        """The one that shows most; between equals, the one whose title or purpose names the role or the employer."""
        wanted, called = set(asked), _words(f"{job.title} {job.company_name}")
        return max(self.shown, key=lambda version: (len(wanted & self.shown[version]), len(called & self._named[version]), len(wanted & self.known[version])), default=None)


def fit(conn: sqlite3.Connection, desk: Studio | None, vocabulary: ResumeTermsFile, job_ids: Sequence[int], among: Collection[str] | None = None) -> list[dict]:
    """For each job that exists: what its posting asks for, and the résumé that shows most of it.

    A skill is covered by the ``resume``, only by a ``fact`` the person confirmed, or by nothing. The copy made for a job is held to it before any other.
    """
    matchers = resume_coach.compile_vocabulary(vocabulary)
    pages, made, reports = _Pages(desk, matchers, among), copies(conn, desk) if desk else {}, []
    for job_id in job_ids:
        job = jobs.get_job(conn, job_id)
        if job is None:
            continue
        report: dict = {"job_id": job_id, "skills": [], "covered": 0, "total": 0, "resume": None}
        reports.append(report)
        if not (job.jd_text or "").strip():
            report["error"] = "This job has no saved description to compare with"
            continue
        asked = [matchers[index].term for index in sorted(resume_coach._scan(job, matchers).hits)]
        chosen = made[job_id] if made.get(job_id) in pages.shown else pages.best(asked, job)
        shown, known = (pages.shown[chosen], pages.known[chosen]) if chosen else (frozenset(), frozenset())
        skills = [{"term": term, "covered": "resume" if term in shown else "fact" if term in known else None} for term in asked]
        order = {"resume": 0, "fact": 1, None: 2}
        report |= {"skills": sorted(skills, key=lambda skill: (order[skill["covered"]], skill["term"].lower())), "total": len(skills),
                   "covered": sum(skill["covered"] is not None for skill in skills), "resume": {"id": chosen, "title": titled(chosen)} if chosen else None}
        reports[-1] = report
    return reports


def demand(conn: sqlite3.Connection, vocabulary: ResumeTermsFile, track: str) -> dict:
    """What the newest saved postings of one track ask for, most common first."""
    matchers, newest = resume_coach.compile_vocabulary(vocabulary), jobs.list_jobs(conn, jobs.JobFilter(tracks=[track], order="newest", limit=2 * NEWEST))
    found = [job for job in newest if job.eligibility != "ineligible" and (job.jd_text or "").strip()][:NEWEST]
    counted: Counter[str] = Counter()
    for job in found:
        counted.update(matchers[index].term for index in resume_coach._scan(job, matchers).hits)
    return {"track": track, "postings": len(found), "terms": [{"term": term, "postings": times} for term, times in counted.most_common() if times >= _COMMON * len(found)]}


def stands(desk: Studio, version: str, vocabulary: ResumeTermsFile, asked: dict) -> list[dict]:
    """Each term of `demand` against one résumé: shown in a line, only listed, known from the facts, or nowhere."""
    with desk.lock:
        resume = desk.desk.load(version)
    by_term = {matcher.term: matcher for matcher in resume_coach.compile_vocabulary(vocabulary)}
    said = {state: resume_coach.normalize_text(text) for state, text in (("shown", _told(resume)), ("listed", _listed(resume)), ("bank", _known(desk.bank(resume))))}
    return [{"name": one["term"], "postings": one["postings"], "state": next((state for state, text in said.items() if by_term[one["term"]].find(text)), "gap")} for one in asked["terms"]]
