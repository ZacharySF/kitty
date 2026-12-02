"""`kitty apply learn`: fill applications; when one stops, an agent teaches the filler, then it retries.

A developer tool: lessons are commits to the kitty git checkout this code runs from, merged into
its current branch only through the full test suite. It never submits an application.

Each attempt runs in a fresh process (`python -m kitty.core.apply.learn attempt ...`) so code a
lesson changed is the code that runs. An attempt writes `attempt.json`: the fill report, the typed
cause, a trace of every page snapshot and the live page at the stop.

When an attempt is not ready, the teacher (config/apply.yaml `learn.teacher`, `omp -p` with Claude
by default) gets that evidence, and its job is to change kitty so this stop never happens again: a
narrow, tested, committed fix (rules in teacher.md). A stop on a site too few open jobs use for a
lesson to pay off (`learn.reach_to_teach`) is finished by hand in its window instead, with no code.

Several jobs run at once, up to `agents` (hard cap MAX_AGENTS). In shared-browser mode each fill
has a window of its own, so fills and teachers run side by side; kitty's dedicated Firefox allows
one fill at a time. Each job's teacher works in its own git worktree (branch learn/<job>), with
your workspace reached through KITTY_HOME. A lesson reaches the checkout's branch one at a time:
rebased, through the whole suite, then fast-forwarded. A lesson that conflicts with another job's,
or breaks the suite, is dropped alone.

A job ends when its form is ready for your Submit, on a stop only you can handle, when a retry
makes no progress, or after `max_lessons` lessons.
"""
from __future__ import annotations

import json
import os
import shlex
import sqlite3
import subprocess
import sys
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, wait
from contextlib import closing
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import TYPE_CHECKING, Protocol
from urllib.parse import urlsplit

from kitty.config import Config, LearnSettings
from kitty.settings import Settings

if TYPE_CHECKING:
    from kitty.core.apply.bidi import Bidi

MAX_LESSONS = 8
DEFAULT_AGENTS = 3
#: Hard cap on jobs (so teachers) at once, whatever `agents` asks for.
MAX_AGENTS = 6
TEACHER_RULES = Path(__file__).with_name("teacher.md")
#: The kitty checkout this code runs from; lessons are commits to it.
CHECKOUT = Path(__file__).resolve().parents[4]
#: The loop's own rules and their tests: a lesson that edits them is dropped (only you change them).
PROTECTED = ("src/kitty/core/apply/learn.py", "src/kitty/core/apply/teacher.md", "tests/test_learn.py")
#: Causes only you can act on: teaching cannot change them (approving a site for accounts is
#: your decision, never the teacher's).
HUMAN_CAUSES = frozenset({
    "closed", "captcha", "owner_took_over", "keyring_locked", "account_cap", "login_rejected",
    "account_problem", "credentials", "restart_firefox", "approval_changed", "login_not_authorized",
    "consent_application",
})
VERDICTS = ("retry", "needs_user", "human_boundary", "done_except_human", "cannot_fix")
#: Backed up before each lesson (runtime files git cannot restore); put back after a dropped lesson
#: only when no other job is running (another teacher may have edited them).
CONFIG_FILES = ("answers.yaml", "apply.yaml", "profile.yaml")
#: Stops whose fix is a fact you give (answers.yaml serves every job): taught whatever the reach.
FACT_CAUSES = frozenset({"missing_answer", "profile_records"})
_OPEN_JOBS = """SELECT COALESCE(j.fill_url, j.apply_url, j.url) FROM jobs j
  WHERE j.is_active = 1 AND j.closed_at IS NULL AND j.tier IN ('A', 'B')
    AND COALESCE(j.eligibility, '') != 'ineligible'
    AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.job_id = j.id)"""
#: Stops a lesson cannot fix, beyond HUMAN_CAUSES: your own steps (sign-in, consent, email
#: verification), flows kitty hands to you on purpose, hidden traps it must never fill, and
#: transient stops a plain retry answers. Teaching starts only on the other stops.
NOT_TEACHABLE = HUMAN_CAUSES | frozenset({
    "ready", "verification", "login_manual", "consent", "consent_account", "account_exists",
    "unsupported_flow", "hidden_target_refused", "stopped", "tab_closed", "site_error",
    "browser_connection", "evidence_save", "upload_deferred",
})
_LATEST_STOPS = """SELECT a.job_id, a.cause FROM apply_attempts a JOIN jobs j ON j.id = a.job_id
  WHERE a.id = (SELECT MAX(b.id) FROM apply_attempts b WHERE b.job_id = a.job_id)
    AND a.outcome IN ('needs_owner', 'unsupported', 'failed')
    AND j.is_active = 1 AND j.closed_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM applications p WHERE p.job_id = j.id)"""


def stops(conn: sqlite3.Connection) -> dict[int, str]:
    """Open, unapplied jobs whose latest fill stopped where a lesson can help: job id -> cause.

    Learning is for these only. A job that fills to ready never reaches the teacher, and a lesson is
    code, so the next job on a site kitty has learned fills without one."""
    return {job_id: cause for job_id, cause in conn.execute(_LATEST_STOPS) if cause not in NOT_TEACHABLE}


class LearnError(RuntimeError):
    """`kitty apply learn` cannot start (no git checkout, uncommitted code)."""


@dataclass
class Attempt:
    status: str
    cause: str
    note: str = ""
    error: str = ""
    filled: list[str] = field(default_factory=list)
    unanswered: list[str] = field(default_factory=list)
    url: str = ""
    trace: list[dict] = field(default_factory=list)

    @property
    def signature(self) -> tuple:
        """What a retry must change to count as progress."""
        last = self.trace[-1] if self.trace else {}
        return (self.status, self.cause, self.note, tuple(self.unanswered),
                last.get("step"), last.get("blocker"), len(self.filled))


@dataclass
class Lesson:
    verdict: str
    summary: str = ""
    cause: str = ""
    changes: list[str] = field(default_factory=list)
    questions: list[dict] = field(default_factory=list)


def code_env(checkout: Path, settings: Settings | None = None) -> dict[str, str]:
    """Run Python against `checkout`'s code; with `settings`, in that workspace (KITTY_HOME).
    The test suite never gets KITTY_HOME: tests use only synthetic workspaces."""
    env = {key: value for key, value in os.environ.items() if key != "KITTY_HOME"}
    env["PYTHONPATH"] = os.pathsep.join(filter(None, [str(checkout / "src"), env.get("PYTHONPATH", "")]))
    if settings is not None:
        env["KITTY_HOME"] = str(settings.root)
    return env


# ------------------------------------------------------------------ one attempt

def run_attempt(settings: Settings, job_id: int, out: Path) -> Attempt:
    """Fill once in a fresh process running the checkout's current code; read back `out/attempt.json`."""
    out.mkdir(parents=True, exist_ok=True)
    subprocess.run([sys.executable, "-m", "kitty.core.apply.learn", "attempt", str(job_id), str(out)],
                   cwd=CHECKOUT, env=code_env(CHECKOUT, settings), check=False)
    path = out / "attempt.json"
    if not path.exists():
        return Attempt(status="error", cause="unknown", note="the attempt process wrote no report")
    data = json.loads(path.read_text())
    return Attempt(**{key: data[key] for key in Attempt.__dataclass_fields__ if key in data})


def _attempt_main(job_id: int, out: Path) -> None:
    """The child process: fill once (config/apply.yaml decides authentication), keep the evidence."""
    from kitty.core import jobs as jobs_core
    from kitty.core.apply import attempts, filler
    from kitty.core.apply.bidi import Tab
    from kitty.core.apply.preflight import Preflight
    from kitty.core.workspace import open_workspace

    out.mkdir(parents=True, exist_ok=True)
    trace: list[dict] = []
    started = time.monotonic()
    wait_for_page = filler.wait_for_page

    def traced(page: Tab, *, previous: str | None = None, seconds: float = 12) -> Preflight:   # the evidence trace
        snapshot = wait_for_page(page, previous=previous, seconds=seconds)
        trace.append({"t": round(time.monotonic() - started, 1), "url": snapshot.url, "blocker": snapshot.blocker,
                      "entry": snapshot.entry, "step": snapshot.step, "review": snapshot.review,
                      "boundary": snapshot.boundary, "safe_next": snapshot.safe_next,
                      "has_fields": snapshot.has_fields, "errors": snapshot.errors,
                      "unsupported_required": snapshot.unsupported_required})
        return snapshot

    filler.wait_for_page = traced

    def write(result: dict) -> None:
        (out / "attempt.json").write_text(json.dumps({**result, "trace": trace}, indent=1, default=str))

    try:
        workspace = open_workspace()
        try:
            job = jobs_core.get_job(workspace.conn, job_id)
            settings, config = workspace.settings, workspace.config
        finally:
            workspace.close()
        if job is None or job.application_id is not None:
            write({"status": "not_planned", "cause": "unknown",
                   "note": "no such job" if job is None else "already applied"})
            return
        reports = filler.fill_jobs(settings, config, [job_id])
        report = next((r for r in reports if r.job_id == job_id), None)
        if report is None:
            write({"status": "error", "cause": "unknown", "error": "no fill report"})
            return
        if report.cause in ("unavailable", "ineligible"):     # closed or excluded: nothing to teach
            write({"status": "not_planned", "cause": report.cause, "note": report.note or ""})
            return
        cause = attempts.classify(report.status, report.note, report.error, report.cause)
        result = {"status": report.status, "cause": cause, "note": report.note or "", "error": report.error or "",
                  "filled": report.filled, "unanswered": report.unanswered, "url": report.url}
        if report.status != "ready":
            result["page"] = page_snapshot(settings, config, report.url)
        write(result)
    except Exception as exc:  # the parent decides; the evidence is the point
        write({"status": "error", "cause": "unknown", "error": f"{type(exc).__name__}: {exc}"})


#: Shown messages and headings: what a person reading the stopped page would notice first.
_MESSAGES_JS = r"""() => {
  const shown = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
  const text = e => (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const ids = e => [e.getAttribute('aria-errormessage'), e.getAttribute('aria-describedby')].filter(Boolean).join(' ').split(/\s+/);
  const errors = [...document.querySelectorAll('[aria-invalid=true]')].filter(shown).map(e =>
    ids(e).map(id => document.getElementById(id)).filter(n => n && shown(n)).map(text).join(' | ')).filter(Boolean);
  return {
    headings: [...document.querySelectorAll('h1, h2, h3, [role=heading]')].filter(shown).map(text).filter(Boolean).slice(0, 15),
    alerts: [...document.querySelectorAll('[role=alert], [aria-live=assertive], [class*=error i]')].filter(shown).map(text).filter(Boolean).slice(0, 15),
    field_errors: [...new Set(errors)].slice(0, 20),
    buttons: [...document.querySelectorAll('button, [role=button], input[type=submit]')].filter(shown)
      .map(e => text(e) || e.getAttribute('aria-label') || '').filter(Boolean).slice(0, 25),
  };
}"""


def browser_session(settings: Settings | None = None, config: Config | None = None) -> Bidi:
    """A session to the browser the filler uses (config/apply.yaml `browser`): your own through
    foxpaw's broker in shared mode, else kitty's Firefox. For the attempt's page snapshot and the
    teacher's probes; close it soon (kitty's Firefox allows one session at a time)."""
    from kitty.core.apply import shared_browser
    from kitty.core.apply.bidi import open_session

    if settings is None or config is None:
        from kitty.core.workspace import open_workspace

        workspace = open_workspace()
        settings, config = workspace.settings, workspace.config
        workspace.close()
    shared = shared_browser.from_config(config)
    return shared_browser.connect(shared) if shared else open_session(settings.browser_port)


def page_snapshot(settings: Settings, config: Config, url: str) -> dict:
    """The stopped page as the filler sees it (labels and states, never field values), so the
    teacher starts from the evidence instead of probing for it."""
    from kitty.core.apply import preflight
    from kitty.core.apply.bidi import Tab
    from kitty.core.apply.page import form_frames, read_fields

    host = urlsplit(url).hostname
    try:
        bidi = browser_session(settings, config)
    except Exception as exc:
        return {"error": f"could not attach to the browser: {type(exc).__name__}: {exc}"}
    try:
        tabs = [n for n in bidi.command("browsingContext.getTree", {"maxDepth": 0})["contexts"]
                if host and urlsplit(n.get("url", "")).hostname == host]
        if not tabs:
            return {"error": f"no open tab on {host}"}
        tab = Tab(bidi, tabs[-1]["context"])
        check = preflight.inspect_page(tab)
        fields = [{"label": f.label, "kind": f.kind, "required": f.required, "blank": f.blank,
                   "invalid": f.invalid, "refused": f.refused, "options": list(f.options[:12])}
                  for f in read_fields(form_frames(tab))]
        return {"url": tabs[-1].get("url", ""), "check": {
                    "blocker": check.blocker, "step": check.step, "entry": check.entry, "review": check.review,
                    "boundary": check.boundary, "safe_next": check.safe_next, "errors": check.errors,
                    "unsupported_required": check.unsupported_required},
                "fields": fields, **tab.main.call(_MESSAGES_JS, page_realm=True)}
    except Exception as exc:
        return {"error": f"{type(exc).__name__}: {exc}"}
    finally:
        bidi.close()


# ------------------------------------------------------------------ one lesson

def reach(settings: Settings, job_id: int, url: str) -> tuple[str, int]:
    """What the stopped page's code serves: its ATS family or, when the family is unknown, its site
    (the base domain, so every employer's tenant of a hosted ATS kitty doesn't know, like
    `<employer>.bamboohr.com`, counts together), and how many open, eligible, unapplied A/B jobs
    share it, this one included."""
    from kitty.core.apply import urls

    with closing(sqlite3.connect(f"file:{settings.db_path}?mode=ro", uri=True)) as db:
        if not url:
            row = db.execute("SELECT COALESCE(fill_url, apply_url, url) FROM jobs WHERE id = ?", (job_id,)).fetchone()
            url = row[0] if row and row[0] else ""
        rows = [u for (u,) in db.execute(_OPEN_JOBS) if u]
    family = urls.detect_ats(url) if url else "other"
    if family != "other":
        return family, sum(urls.detect_ats(u) == family for u in rows)

    def site(address: str) -> str:
        return ".".join((urlsplit(address).hostname or "").split(".")[-2:])
    here = site(url)
    return here or "an unknown page", sum(site(u) == here for u in rows) if here else 0


def teacher_command(options: LearnSettings, prompt: str, checkout: Path, session_dir: Path | None = None, *,
                    resume: bool = False) -> list[str]:
    """The teacher in `checkout`. One session per run (`session_dir`): later lessons continue it,
    so the teacher keeps the code it read and the probes it wrote instead of starting cold."""
    session = ["--session-dir", str(session_dir), *(["--continue"] if resume else [])] if session_dir else []
    return [*shlex.split(options.teacher), "-p", "--cwd", str(checkout), "--model", options.model,
            "--max-time", f"{options.max_minutes}m", "--no-title", *session,
            "--append-system-prompt", str(TEACHER_RULES), prompt]


def teach_prompt(job_id: int, run_dir: Path, lesson_dir: Path, number: int, maximum: int,
                 finish: tuple[str, int] | None = None) -> str:
    if finish is not None:
        scope, count = finish
        return (
            f"Lesson {number} of at most {maximum} for job {job_id}, in FINISH MODE: only {count} open job(s) use "
            f"{scope}, so a code lesson would not pay off. Finish this application by hand in its window as "
            f"teacher.md's 'Finish mode' says (your rules are appended to your system prompt); change no code. "
            f"Evidence: {lesson_dir / 'attempt.json'} (its `page` is the live page at the stop). Facts: "
            f"{run_dir / 'facts.json'}. Write your answer to {lesson_dir / 'lesson.json'}."
        )
    if number > 1:                      # a continued session already has the rules and the method
        return (
            f"Lesson {number} of at most {maximum} for job {job_id}: kitty retried with your last lesson and "
            f"stopped again. New evidence: {lesson_dir / 'attempt.json'} (its `page` is the live page at the "
            f"stop). Facts: {run_dir / 'facts.json'}. Same rules. Write your answer to {lesson_dir / 'lesson.json'}."
        )
    return (
        f"Lesson {number} of at most {maximum} for job {job_id}. Teach kitty's filler so this stop never happens "
        f"again; do not complete the application yourself. Your rules are appended to your system prompt "
        f"(teacher.md). Evidence: {lesson_dir / 'attempt.json'} (this attempt; its `page` is the live page at the "
        f"stop, read it before probing), {run_dir} (earlier attempts and lessons of this run), "
        f"{run_dir / 'facts.json'} (facts the owner gave in this run, the only new facts you may use). "
        f"Write your answer to {lesson_dir / 'lesson.json'}."
    )


def run_teacher(command: list[str], lesson_dir: Path, checkout: Path, settings: Settings) -> Lesson:
    lesson_dir.mkdir(parents=True, exist_ok=True)
    log = lesson_dir / "teacher.log"
    with log.open("w") as handle:
        subprocess.run(command, cwd=checkout, env=code_env(checkout, settings), stdout=handle,
                       stderr=subprocess.STDOUT, check=False)
    path = lesson_dir / "lesson.json"
    if not path.exists():
        return Lesson(verdict="cannot_fix", summary=f"the teacher wrote no lesson.json (see {log})")
    try:
        data = json.loads(path.read_text())
    except json.JSONDecodeError:
        return Lesson(verdict="cannot_fix", summary=f"lesson.json is not valid JSON (see {log})")
    verdict = data.get("verdict") if data.get("verdict") in VERDICTS else "cannot_fix"
    return Lesson(verdict=verdict, summary=str(data.get("summary", "")), cause=str(data.get("cause", "")),
                  changes=[str(c) for c in data.get("changes", [])],
                  questions=[q for q in data.get("questions", []) if isinstance(q, dict) and q.get("question")])


def git(*args: str, cwd: Path = CHECKOUT) -> subprocess.CompletedProcess:
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, check=False)


def tracked_changes(cwd: Path = CHECKOUT) -> str:
    """Uncommitted changes to tracked files (runtime config and data are gitignored)."""
    return git("status", "--porcelain", "--untracked-files=no", cwd=cwd).stdout.strip()


def safety_tests(checkout: Path) -> tuple[bool, str]:
    """The whole suite on `checkout`'s code, in synthetic workspaces only (no KITTY_HOME)."""
    result = subprocess.run([sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "-n", "6", "-x"],
                            cwd=checkout, env=code_env(checkout), capture_output=True, text=True, check=False)
    lines = result.stdout.strip().splitlines() or result.stderr.strip().splitlines()   # stdout ends with the result
    return result.returncode == 0, lines[-1] if lines else ""


class Workspace(Protocol):
    """Where one job's teacher edits kitty, and how its lessons reach the checkout's branch."""

    path: Path

    def begin(self) -> None: ...
    def uncommitted(self) -> bool: ...
    def advanced(self) -> bool: ...
    def integrate(self, tests: Callable[[Path], tuple[bool, str]]) -> str | None: ...
    def discard(self) -> None: ...


#: One lesson at a time is rebased, tested and fast-forwarded.
_INTEGRATION = threading.Lock()


class GitWorktree:
    """A worktree on branch learn/<job>, reset to the checkout's branch before every lesson."""

    def __init__(self, job_id: int, home: Path, *, root: Path = CHECKOUT):
        self.root, self.branch, self.path = root, f"learn/{job_id}", home / str(job_id)
        self.main = git("rev-parse", "--abbrev-ref", "HEAD", cwd=root).stdout.strip() or "main"
        self.base = ""

    def open(self) -> None:
        if not (self.path / ".git").exists():
            git("worktree", "prune", cwd=self.root)
            self.path.parent.mkdir(parents=True, exist_ok=True)
            done = git("worktree", "add", "-B", self.branch, str(self.path), self.main, cwd=self.root)
            if done.returncode:
                raise LearnError(f"git worktree add failed: {done.stderr.strip()}")
        venv, link = self.root / ".venv", self.path / ".venv"
        if venv.exists() and not link.exists() and not link.is_symlink():
            link.symlink_to(venv)              # the teacher runs `.venv/bin/python` like you would
        # A symlink escapes .gitignore's `.venv/` rule: without this, a teacher's `git add -A` would
        # commit it and the branch could not take the lesson.
        exclude = self.root / git("rev-parse", "--git-common-dir", cwd=self.root).stdout.strip() / "info" / "exclude"
        if "/.venv" not in (exclude.read_text().splitlines() if exclude.exists() else []):
            exclude.parent.mkdir(parents=True, exist_ok=True)
            with exclude.open("a") as out:
                out.write("\n# kitty apply learn: worktrees link the checkout's .venv\n/.venv\n")

    def begin(self) -> None:
        self.discard()                         # also clears a rebase an interrupted run left behind
        self.base = git("rev-parse", "HEAD", cwd=self.path).stdout.strip()

    def uncommitted(self) -> bool:
        return bool(tracked_changes(self.path))

    def advanced(self) -> bool:
        return git("rev-parse", "HEAD", cwd=self.path).stdout.strip() != self.base

    def discard(self) -> None:
        git("rebase", "--abort", cwd=self.path)
        git("reset", "--hard", self.main, cwd=self.path)

    def integrate(self, tests: Callable[[Path], tuple[bool, str]]) -> str | None:
        """None once the lesson is on the checkout's branch; else why it was dropped."""
        changed = git("diff", "--name-only", f"{self.base}..HEAD", cwd=self.path).stdout.split()
        if touched := sorted(set(changed) & set(PROTECTED)):
            self.discard()
            return f"it edits the loop's own rules ({', '.join(touched)}); only you change those"
        with _INTEGRATION:
            if git("rebase", self.main, cwd=self.path).returncode:
                self.discard()
                return "it conflicts with another job's lesson"
            passed, summary = tests(self.path)
            if not passed:
                self.discard()
                return f"it broke the test suite ({summary})"
            merged = git("merge", "--ff-only", self.branch, cwd=self.root)
            if merged.returncode:
                self.discard()
                return f"the branch could not take it ({merged.stderr.strip()[:200]})"
        return None


# ------------------------------------------------------------------ one job

@dataclass
class Outcome:
    finished: bool
    reason: str
    lessons: list[Lesson] = field(default_factory=list)
    run_dir: Path | None = None


def learn(settings: Settings, options: LearnSettings, job_id: int, *, ask_fact: Callable[[dict], str],
          say: Callable[[str], None], max_lessons: int = MAX_LESSONS,
          attempt: Callable[[Settings, int, Path], Attempt] = run_attempt,
          teach: Callable[[list[str], Path, Path, Settings], Lesson] = run_teacher,
          tests: Callable[[Path], tuple[bool, str]] = safety_tests,
          workspace: Workspace | None = None, restore_config: bool = True,
          stopping: threading.Event | None = None,
          reach_of: Callable[[Settings, int, str], tuple[str, int]] = reach) -> Outcome:
    learn_dir = settings.data_dir / "learn"
    run_dir = learn_dir / str(job_id) / datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    run_dir.mkdir(parents=True)
    facts_path = run_dir / "facts.json"
    facts_path.write_text("[]")
    lessons: list[Lesson] = []
    previous: tuple | None = None
    attempt_number = 0

    def stop(finished: bool, reason: str) -> Outcome:
        (run_dir / "outcome.json").write_text(json.dumps(
            {"finished": finished, "reason": reason, "lessons": [asdict(lesson) for lesson in lessons]}, indent=1))
        return Outcome(finished, reason, lessons, run_dir)

    if workspace is None:
        worktree = GitWorktree(job_id, learn_dir / "worktrees")
        try:
            worktree.open()
        except LearnError as exc:
            return stop(False, str(exc))
        workspace = worktree
    space: Workspace = workspace

    def drop(backups: dict[str, bytes], lesson_dir: Path) -> None:
        space.discard()
        for name, content in backups.items():
            if restore_config:
                (settings.config_dir / name).write_bytes(content)
            else:                             # another job may have edited it since: you compare
                kept = lesson_dir / "config-before" / name
                kept.parent.mkdir(parents=True, exist_ok=True)
                kept.write_bytes(content)

    while True:
        if stopping is not None and stopping.is_set():
            return stop(False, "you stopped the run")
        attempt_number += 1
        lesson_dir = run_dir / f"{attempt_number:02d}"
        say(f"attempt {attempt_number}: filling")
        result = attempt(settings, job_id, lesson_dir)
        detail = result.note or result.error
        say(f"  {result.status} · {result.cause}" + (f" · {detail}" if detail else ""))
        if result.status == "ready" or result.cause == "ready":
            return stop(True, "ready for your review and Submit")
        if result.status == "not_planned":    # applied, closed or excluded: nothing to teach
            return stop(False, f"the job cannot be prepared: {detail}")
        if result.cause in HUMAN_CAUSES:
            return stop(False, f"only you can handle this stop ({result.cause}): {detail}")
        if lessons and previous == result.signature and not lessons[-1].changes:
            return stop(False, "the retry made no progress and the last lesson changed nothing")
        previous = result.signature
        finish: tuple[str, int] | None = None
        if result.cause not in FACT_CAUSES:
            scope, count = reach_of(settings, job_id, result.url)
            if count < options.reach_to_teach:
                finish = (scope, count)
                say(f"  {count} open job(s) on {scope}: a lesson would not pay off; the teacher finishes this one by hand")
            else:
                say(f"  {count} open job(s) on {scope}: teaching kitty")

        while True:
            if len(lessons) >= max_lessons:
                return stop(False, f"{max_lessons} lessons used; the last stop: {result.cause}")
            if stopping is not None and stopping.is_set():
                return stop(False, "you stopped the run")
            space.begin()
            backups = {name: (settings.config_dir / name).read_bytes()
                       for name in CONFIG_FILES if (settings.config_dir / name).exists()}
            number = len(lessons) + 1
            say(f"lesson {number}: the teacher is " + ("finishing this application" if finish
                                                        else "teaching kitty about this stop"))
            lesson = teach(teacher_command(options, teach_prompt(job_id, run_dir, lesson_dir, number, max_lessons,
                                                                 finish),
                                           space.path, run_dir / "teacher-session", resume=number > 1),
                           lesson_dir, space.path, settings)
            lessons.append(lesson)
            say(f"  {lesson.verdict}: {lesson.summary}")
            if space.uncommitted():           # code edits must arrive committed
                drop(backups, lesson_dir)
                return stop(False, "the lesson left uncommitted code changes and was dropped")
            if finish is not None and space.advanced():
                drop(backups, lesson_dir)
                return stop(False, "finish mode changes no code; the lesson's commit was dropped")
            if space.advanced():
                problem = space.integrate(tests)
                if problem:
                    drop(backups, lesson_dir)
                    return stop(False, f"the lesson was dropped: {problem}")
                say("  lesson merged")
            if lesson.verdict != "needs_user":
                break
            facts = json.loads(facts_path.read_text())
            answered = 0
            for question in lesson.questions:
                answer = ask_fact(question).strip()
                if answer:
                    facts.append({"question": question["question"], "answer": answer})
                    answered += 1
            facts_path.write_text(json.dumps(facts, indent=1))
            if not answered:
                return stop(False, "the teacher needs facts only you have; none were given")
            # the same stop, now with your facts: teach (or finish) again before retrying
        if finish is not None:                # finished by hand: a retry would refill over that work
            if lesson.verdict == "done_except_human":
                return stop(True, "finished by hand except steps that stay yours: " + lesson.summary)
            return stop(False, lesson.summary or lesson.verdict)
        if lesson.verdict == "done_except_human":
            return stop(True, "filled except steps that stay yours (consent, attestation): " + lesson.summary)
        if lesson.verdict in ("human_boundary", "cannot_fix"):
            return stop(False, lesson.summary or lesson.verdict)


# ------------------------------------------------------------------ several jobs

def check_checkout() -> None:
    """Lessons are commits to the kitty checkout this code runs from: it must be a clean git checkout."""
    if git("rev-parse", "--is-inside-work-tree").stdout.strip() != "true":
        raise LearnError(f"kitty apply learn commits its lessons to kitty's source, and {CHECKOUT} is not a git "
                         "checkout: run kitty from a clone of its repository")
    if tracked_changes():
        raise LearnError("commit or stash your code changes first: lessons merge into this checkout's branch")


def learn_many(settings: Settings, options: LearnSettings, job_ids: list[int], *, agents: int,
               ask_fact: Callable[[dict], str], say: Callable[[str], None],
               learn_one: Callable[..., Outcome] = learn, stopping: threading.Event | None = None,
               **extra) -> dict[int, Outcome]:
    """Run jobs with at most `agents` (capped by MAX_AGENTS) at once; a job whose fill stopped
    teaches while the others fill or teach. Ctrl-C (or setting `stopping`) stops the run: running
    attempts and teachers get Ctrl-C too (same terminal), and no job starts another attempt or
    lesson. A second Ctrl-C quits."""
    job_ids = list(dict.fromkeys(job_ids))      # one worker (and worktree) per job
    workers = max(1, min(agents, MAX_AGENTS, len(job_ids)))
    printing, asking = threading.Lock(), threading.Lock()
    stopping = stopping or threading.Event()

    def one(job_id: int) -> Outcome:
        if stopping.is_set():
            return Outcome(False, "not started: you stopped the run")

        def tagged(message: str) -> None:
            with printing:
                say(f"[{job_id}] {message}")

        def ask(question: dict) -> str:
            with asking:                       # one question at a time in your terminal
                return "" if stopping.is_set() else ask_fact({**question, "job": job_id})

        try:
            return learn_one(settings, options, job_id, ask_fact=ask, say=tagged, restore_config=workers == 1,
                             stopping=stopping, **extra)
        except Exception as exc:               # one job's crash must not end the others
            return Outcome(False, f"{type(exc).__name__}: {exc}")

    pool = ThreadPoolExecutor(max_workers=workers, thread_name_prefix="learn")
    futures = {job_id: pool.submit(one, job_id) for job_id in job_ids}
    try:
        wait(futures.values())
    except KeyboardInterrupt:
        stopping.set()
        with printing:
            say("stopping: running attempts and teachers end, no new ones start (press Enter if a question "
                "is open; Ctrl-C again quits at once)")
        try:
            wait(futures.values())
        except KeyboardInterrupt:
            os._exit(130)
    pool.shutdown()
    return {job_id: future.result() for job_id, future in futures.items()}


if __name__ == "__main__":
    if sys.argv[1:2] == ["attempt"] and len(sys.argv) == 4:
        _attempt_main(int(sys.argv[2]), Path(sys.argv[3]))
    else:
        sys.exit("usage: python -m kitty.core.apply.learn attempt JOB_ID OUT_DIR")
