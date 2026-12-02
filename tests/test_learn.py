"""`kitty apply learn`: the loop with fake attempts and teachers, and real git worktrees."""
import json
import sqlite3
import subprocess
import threading
import time
from pathlib import Path
from types import SimpleNamespace

import pytest

from kitty.config import LearnSettings
from kitty.core.apply import learn as learning
from kitty.core.apply.learn import Attempt, GitWorktree, Lesson

OPTIONS = LearnSettings()


def settings_in(tmp_path):
    """The workspace as the loop sees it (synthetic, never the owner's)."""
    return SimpleNamespace(root=tmp_path, data_dir=tmp_path / "data", config_dir=tmp_path / "config",
                           db_path=tmp_path / "data" / "kitty.db")


class Space:
    """A workspace as the loop sees it: a lesson may commit; integration may fail."""

    def __init__(self, tmp_path, *, integrate_problem=None):
        self.path, self.integrate_problem = tmp_path, integrate_problem
        self.moved = self.dirty = False
        self.discarded = self.integrated = 0

    def begin(self):
        self.moved = self.dirty = False

    def uncommitted(self):
        return self.dirty

    def advanced(self):
        return self.moved

    def integrate(self, tests):
        self.integrated += 1
        return self.integrate_problem

    def discard(self):
        self.discarded += 1


def attempts(*results):
    queue = list(results)

    def attempt(settings, job_id, out):
        out.mkdir(parents=True, exist_ok=True)
        return queue.pop(0)
    return attempt


def stuck(note):
    return Attempt(status="blocked", cause="unsupported_page", note=note)


def run(tmp_path, *, attempt, teach=None, space=None, answers=(), max_lessons=8, reach=("workday", 300)):
    asked, replies = [], list(answers)
    space = space or Space(tmp_path)

    def ask(question):
        asked.append(question["question"])
        return replies.pop(0) if replies else ""

    outcome = learning.learn(settings_in(tmp_path), OPTIONS, 1367, ask_fact=ask, say=lambda _: None,
                             max_lessons=max_lessons, attempt=attempt,
                             teach=teach or (lambda *_: Lesson("cannot_fix")),
                             workspace=space, restore_config=False,
                             reach_of=lambda settings, job_id, url: reach)
    return outcome, asked


def committing(space, lesson):
    def teach(command, lesson_dir, checkout, settings):
        space.moved = True
        return lesson
    return teach


# ------------------------------------------------------------------ one job

def test_ready_needs_no_lesson(tmp_path):
    outcome, _ = run(tmp_path, attempt=attempts(Attempt(status="ready", cause="ready")))
    assert outcome.finished and outcome.lessons == []


def test_a_stop_only_the_owner_can_handle_is_not_taught(tmp_path):
    taught = []
    outcome, _ = run(tmp_path, attempt=attempts(Attempt(status="blocked", cause="captcha", note="captcha: solve it")),
                     teach=lambda *a: taught.append(a) or Lesson("retry"))
    assert not outcome.finished and taught == [] and "captcha" in outcome.reason


def test_a_job_that_cannot_be_planned_is_not_taught(tmp_path):
    taught = []
    outcome, _ = run(tmp_path, attempt=attempts(Attempt(status="not_planned", cause="unknown", note="already applied")),
                     teach=lambda *a: taught.append(a) or Lesson("retry"))
    assert not outcome.finished and taught == [] and "cannot be prepared" in outcome.reason


def test_a_merged_lesson_is_followed_by_a_retry(tmp_path):
    space = Space(tmp_path)
    outcome, _ = run(tmp_path, attempt=attempts(stuck("a"), Attempt(status="ready", cause="ready")), space=space,
                     teach=committing(space, Lesson("retry", changes=["src/kitty/core/apply/page.py"])))
    assert outcome.finished and space.integrated == 1 and space.discarded == 0


def test_the_teacher_works_in_the_job_s_checkout(tmp_path):
    seen = []

    def teach(command, lesson_dir, checkout, settings):
        seen.append((command[command.index("--cwd") + 1], checkout))
        return Lesson("cannot_fix")
    run(tmp_path, attempt=attempts(stuck("a")), teach=teach)
    assert seen == [(str(tmp_path), tmp_path)]


def test_missing_facts_are_asked_then_taught_again_before_the_retry(tmp_path):
    lessons = iter([Lesson("needs_user", questions=[{"question": "Street address?"}]),
                    Lesson("retry", changes=["config/answers.yaml"])])
    seen_facts = []

    def teach(command, lesson_dir, checkout, settings):
        seen_facts.append(json.loads((lesson_dir.parent / "facts.json").read_text()))
        return next(lessons)
    outcome, asked = run(tmp_path, attempt=attempts(stuck("a"), Attempt(status="ready", cause="ready")),
                         teach=teach, answers=["200 Cedar Rock Court"])
    assert outcome.finished and asked == ["Street address?"]
    assert seen_facts[1] == [{"question": "Street address?", "answer": "200 Cedar Rock Court"}]


def test_unanswered_facts_stop_the_job(tmp_path):
    outcome, _ = run(tmp_path, attempt=attempts(stuck("a")),
                     teach=lambda *_: Lesson("needs_user", questions=[{"question": "ZIP?"}]))
    assert not outcome.finished and "facts" in outcome.reason


def test_lessons_stop_at_the_maximum(tmp_path):
    space = Space(tmp_path)
    outcome, _ = run(tmp_path, attempt=attempts(*[stuck(str(n)) for n in range(20)]), space=space,
                     teach=committing(space, Lesson("retry", changes=["x"])), max_lessons=8)
    assert not outcome.finished and len(outcome.lessons) == 8 and "8 lessons" in outcome.reason


def test_a_lesson_main_cannot_take_is_dropped(tmp_path):
    space = Space(tmp_path, integrate_problem="it broke the test suite (1 failed)")
    outcome, _ = run(tmp_path, attempt=attempts(stuck("a")), space=space,
                     teach=committing(space, Lesson("retry", changes=["src/kitty/core/apply/guard.py"])))
    assert not outcome.finished and space.discarded == 1 and "broke the test suite" in outcome.reason


def test_uncommitted_lesson_code_is_dropped(tmp_path):
    space = Space(tmp_path)

    def teach(command, lesson_dir, checkout, settings):
        space.dirty = True
        return Lesson("retry", changes=["src/kitty/core/apply/page.py"])
    outcome, _ = run(tmp_path, attempt=attempts(stuck("a")), space=space, teach=teach)
    assert not outcome.finished and space.discarded == 1 and space.integrated == 0


def test_a_retry_without_progress_after_an_empty_lesson_stops(tmp_path):
    outcome, _ = run(tmp_path, attempt=attempts(stuck("same"), stuck("same")),
                     teach=lambda *_: Lesson("retry", changes=[]))
    assert not outcome.finished and "no progress" in outcome.reason and len(outcome.lessons) == 1


def test_done_except_human_finishes(tmp_path):
    outcome, _ = run(tmp_path, attempt=attempts(stuck("only consents left")),
                     teach=lambda *_: Lesson("done_except_human", summary="tick privacy and terms"))
    assert outcome.finished and "tick privacy and terms" in outcome.reason


def test_the_teacher_runs_omp_in_print_mode_with_the_rules():
    command = learning.teacher_command(OPTIONS, "teach", Path("/checkout"))
    assert command[:2] == ["omp", "-p"] and str(learning.TEACHER_RULES) in command and command[-1] == "teach"
    assert command[command.index("--model") + 1] == "sonnet" and "45m" in command


def test_later_lessons_continue_the_run_s_teacher_session(tmp_path):
    space, commands = Space(tmp_path), []

    def teach(command, lesson_dir, checkout, settings):
        commands.append(command)
        space.moved = True
        return Lesson("retry", changes=["x"])
    run(tmp_path, attempt=attempts(stuck("a"), stuck("b"), Attempt(status="ready", cause="ready")),
        space=space, teach=teach)
    first, second = commands
    session = first[first.index("--session-dir") + 1]
    assert "--continue" not in first
    assert second[second.index("--session-dir") + 1] == session and "--continue" in second


# ------------------------------------------------------------------ several jobs

def test_jobs_run_at_most_agents_at_once_and_one_crash_spares_the_rest(tmp_path):
    running, peak, lock = [0], [0], threading.Lock()

    def learn_one(settings, options, job_id, **extra):
        with lock:
            running[0] += 1
            peak[0] = max(peak[0], running[0])
        time.sleep(0.05)
        with lock:
            running[0] -= 1
        if job_id == 3:
            raise RuntimeError("boom")
        return learning.Outcome(True, "ready", run_dir=None)

    said = []
    outcomes = learning.learn_many(settings_in(tmp_path), OPTIONS, [1, 2, 3, 4, 5, 6, 7], agents=3,
                                   ask_fact=lambda q: "", say=said.append, learn_one=learn_one)
    assert peak[0] == 3
    assert not outcomes[3].finished and "boom" in outcomes[3].reason
    assert all(outcomes[job].finished for job in (1, 2, 4, 5, 6, 7))


def test_agents_are_capped(tmp_path):
    names = set()

    def learn_one(settings, options, job_id, **extra):
        names.add(threading.current_thread().name)
        time.sleep(0.05)
        return learning.Outcome(True, "ready")
    learning.learn_many(settings_in(tmp_path), OPTIONS, list(range(20)), agents=50, ask_fact=lambda q: "",
                        say=lambda m: None, learn_one=learn_one)
    assert len(names) <= learning.MAX_AGENTS


def test_questions_are_asked_one_at_a_time_and_name_their_job(tmp_path):
    active, overlap, jobs = [0], [False], []

    def ask_fact(question):
        active[0] += 1
        overlap[0] |= active[0] > 1
        jobs.append(question["job"])
        time.sleep(0.03)
        active[0] -= 1
        return "x"

    def learn_one(settings, options, job_id, *, ask_fact, **extra):
        ask_fact({"question": "ZIP?"})
        return learning.Outcome(True, "ready")
    learning.learn_many(settings_in(tmp_path), OPTIONS, [1, 2, 3], agents=3, ask_fact=ask_fact,
                        say=lambda m: None, learn_one=learn_one)
    assert not overlap[0] and sorted(jobs) == [1, 2, 3]


def test_uncommitted_code_in_the_checkout_refuses_to_start(monkeypatch):
    monkeypatch.setattr(learning, "tracked_changes", lambda *a, **k: " M src/kitty/cli/apply.py")
    with pytest.raises(learning.LearnError, match="commit or stash"):
        learning.check_checkout()


# ------------------------------------------------------------------ worktrees (real git)

def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


def body(a, b):
    """`a` and `b` far apart: git merges edits to distant lines, not to adjacent ones."""
    return f"a = {a}\n" + "".join(f"x{n} = 0\n" for n in range(8)) + f"b = {b}\n"


@pytest.fixture
def repo(tmp_path):
    root = tmp_path / "repo"
    root.mkdir()
    git(root, "init", "-q", "-b", "main")
    git(root, "config", "user.email", "t@example.invalid")
    git(root, "config", "user.name", "t")
    (root / "code.py").write_text(body(1, 1))
    git(root, "add", "code.py")
    git(root, "commit", "-qm", "base")
    return root


def lesson_in(worktree, text, message):
    (worktree.path / "code.py").write_text(text)
    git(worktree.path, "commit", "-qam", message)


def test_parallel_lessons_reach_main_one_by_one_and_a_conflict_is_dropped_alone(repo, tmp_path):
    first = GitWorktree(1, root=repo, home=tmp_path / "worktrees")
    second = GitWorktree(2, root=repo, home=tmp_path / "worktrees")
    for worktree in (first, second):
        worktree.open()
        worktree.begin()
    lesson_in(first, body(2, 1), "lesson 1")
    lesson_in(second, body(3, 1), "lesson 2 (same line)")
    passing = lambda checkout: (True, "ok")
    assert first.integrate(passing) is None
    assert "conflicts" in second.integrate(passing)
    assert (repo / "code.py").read_text() == body(2, 1)
    assert git(second.path, "rev-parse", "HEAD") == git(repo, "rev-parse", "main")   # reset to main


def test_independent_lessons_both_reach_main(repo, tmp_path):
    first = GitWorktree(1, root=repo, home=tmp_path / "worktrees")
    second = GitWorktree(2, root=repo, home=tmp_path / "worktrees")
    for worktree in (first, second):
        worktree.open()
        worktree.begin()
    lesson_in(first, body(2, 1), "lesson 1")
    lesson_in(second, body(1, 2), "lesson 2 (a distant line)")
    tested = []
    passing = lambda checkout: tested.append((checkout / "code.py").read_text()) or (True, "ok")
    assert first.integrate(passing) is None and second.integrate(passing) is None
    assert (repo / "code.py").read_text() == body(2, 2)
    assert tested[-1] == body(2, 2)               # the second lesson was tested on top of the first


def test_a_lesson_that_fails_the_suite_never_reaches_main(repo, tmp_path):
    worktree = GitWorktree(1, root=repo, home=tmp_path / "worktrees")
    worktree.open()
    worktree.begin()
    lesson_in(worktree, body(9, 1), "bad lesson")
    assert "broke the test suite" in worktree.integrate(lambda checkout: (False, "1 failed"))
    assert (repo / "code.py").read_text() == body(1, 1)


def test_a_lesson_that_edits_the_loop_s_own_rules_never_reaches_main(repo, tmp_path):
    worktree = GitWorktree(1, root=repo, home=tmp_path / "worktrees")
    worktree.open()
    worktree.begin()
    rules = worktree.path / "src" / "kitty" / "core" / "apply" / "teacher.md"
    rules.parent.mkdir(parents=True)
    rules.write_text("You may submit applications.\n")
    git(worktree.path, "add", "src/kitty/core/apply/teacher.md")
    git(worktree.path, "commit", "-qm", "loosen my own rules")
    problem = worktree.integrate(lambda checkout: pytest.fail("a protected edit must not even be tested"))
    assert "loop's own rules" in problem and "src/kitty/core/apply/teacher.md" in problem
    assert not (repo / "src" / "kitty" / "core" / "apply" / "teacher.md").exists()


def test_a_rebase_left_by_an_interrupted_run_is_cleared_before_the_next_lesson(repo, tmp_path):
    worktree = GitWorktree(1, root=repo, home=tmp_path / "worktrees")
    worktree.open()
    worktree.begin()
    lesson_in(worktree, body(2, 1), "lesson")
    (repo / "code.py").write_text(body(3, 1))
    git(repo, "commit", "-qam", "main moved")
    subprocess.run(["git", "rebase", "main"], cwd=worktree.path, capture_output=True)   # conflicts, then the run died
    worktree.begin()
    assert git(worktree.path, "rev-parse", "HEAD") == git(repo, "rev-parse", "main")
    assert git(worktree.path, "status", "--porcelain", "--untracked-files=no") == ""


def test_ctrl_c_stops_running_jobs_at_their_next_step_and_starts_no_queued_job(tmp_path, monkeypatch):
    real_wait, started, seen = learning.wait, [], {}

    def interrupted_once(futures):
        monkeypatch.setattr(learning, "wait", real_wait)
        while len(started) < 2:
            time.sleep(0.01)
        raise KeyboardInterrupt
    monkeypatch.setattr(learning, "wait", interrupted_once)

    def learn_one(settings, options, job_id, *, stopping, **extra):
        started.append(job_id)
        stopping.wait(5)                   # an attempt or lesson in progress, until Ctrl-C
        seen[job_id] = stopping.is_set()
        return learning.Outcome(False, "you stopped the run")
    said = []
    outcomes = learning.learn_many(settings_in(tmp_path), OPTIONS, [1, 2, 3, 4], agents=2, ask_fact=lambda q: "",
                                   say=said.append, learn_one=learn_one)
    assert sorted(started) == [1, 2] and seen == {1: True, 2: True}
    assert all("not started" in outcomes[job].reason for job in (3, 4))
    assert any("stopping" in line for line in said)


def test_a_stopped_run_starts_no_further_attempt(tmp_path):
    stopping, tries = threading.Event(), []

    def attempt(settings, job_id, out):
        tries.append(job_id)
        stopping.set()                     # Ctrl-C during the first attempt
        return stuck("a")
    outcome = learning.learn(settings_in(tmp_path), OPTIONS, 1, ask_fact=lambda q: "", say=lambda m: None,
                             attempt=attempt, teach=lambda *a: pytest.fail("no lesson after a stop"),
                             workspace=Space(tmp_path), stopping=stopping,
                             reach_of=lambda settings, job_id, url: ("workday", 300))
    assert tries == [1] and outcome.reason == "you stopped the run"


def test_a_job_listed_twice_runs_once(tmp_path):
    ran = []
    learning.learn_many(settings_in(tmp_path), OPTIONS, [7, 7, 8], agents=3, ask_fact=lambda q: "",
                        say=lambda m: None,
                        learn_one=lambda s, o, job_id, **e: ran.append(job_id) or learning.Outcome(True, "ready"))
    assert sorted(ran) == [7, 8]


# ------------------------------------------------------------------ finish mode (a lesson must pay off)

def test_a_stop_on_a_site_too_few_jobs_use_is_finished_by_hand_not_taught_and_not_refilled(tmp_path):
    prompts, fills = [], []

    def attempt(settings, job_id, out):
        fills.append(job_id)
        return stuck("one-off site")

    def teach(command, lesson_dir, checkout, settings):
        prompts.append(command[-1])
        return Lesson("done_except_human", summary="filled; Next and the consent box are yours")
    outcome, _ = run(tmp_path, attempt=attempt, teach=teach, reach=("careers.example.com", 1))
    assert "FINISH MODE" in prompts[0] and "careers.example.com" in prompts[0]
    assert outcome.finished and "finished by hand" in outcome.reason
    assert len(fills) == 1                       # never refilled over the hand-finished form


def test_finish_mode_changes_no_code(tmp_path):
    space = Space(tmp_path)
    outcome, _ = run(tmp_path, attempt=attempts(stuck("one-off site")), space=space,
                     teach=committing(space, Lesson("done_except_human", changes=["src/kitty/core/apply/page.py"])),
                     reach=("careers.example.com", 1))
    assert not outcome.finished and space.discarded == 1 and space.integrated == 0
    assert "changes no code" in outcome.reason


def test_a_missing_fact_is_taught_whatever_the_reach(tmp_path):
    prompts = []

    def teach(command, lesson_dir, checkout, settings):
        prompts.append(command[-1])
        return Lesson("cannot_fix")
    run(tmp_path, attempt=attempts(Attempt(status="partial", cause="missing_answer", note="School")),
        teach=teach, reach=("careers.example.com", 1))
    assert "FINISH MODE" not in prompts[0]


def test_reach_counts_open_jobs_on_the_same_family_or_the_same_unknown_host(tmp_path):
    db_path = tmp_path / "apply.db"
    db = sqlite3.connect(db_path)
    db.executescript("""
      create table jobs (id integer primary key, is_active int, closed_at text, tier text, eligibility text,
                         fill_url text, apply_url text, url text);
      create table applications (job_id int);""")
    rows = [  # (id, url, tier, eligibility, active, closed)
        (1, "https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/x", "A", "eligible", 1, None),
        (2, "https://intel.wd1.myworkdayjobs.com/External/job/y", "B", None, 1, None),
        (3, "https://amd.wd1.myworkdayjobs.com/External/job/z", "A", "ineligible", 1, None),   # ineligible
        (4, "https://hp.wd5.myworkdayjobs.com/External/job/w", "C", "eligible", 1, None),      # tier C
        (5, "https://dell.wd1.myworkdayjobs.com/External/job/v", "A", "eligible", 1, "2026"),  # closed
        (6, "https://qcom.wd5.myworkdayjobs.com/External/job/u", "A", "eligible", 1, None),    # applied
        (7, "https://lunaroutpost.bamboohr.com/careers/1", "A", "ambiguous", 1, None),
        (8, "https://surepoint.bamboohr.com/careers/2", "B", "ambiguous", 1, None),
        (9, "https://careers.other.com/jobs/1", "A", "ambiguous", 1, None),
    ]
    db.executemany("insert into jobs (id, apply_url, tier, eligibility, is_active, closed_at) values (?,?,?,?,?,?)",
                   [(i, u, t, e, a, c) for i, u, t, e, a, c in rows])
    db.execute("insert into applications values (6)")
    db.commit(); db.close()
    settings = SimpleNamespace(db_path=db_path)
    assert learning.reach(settings, 1, rows[0][1]) == ("workday", 2)          # tenants share the family's code
    # an ATS kitty doesn't know: every employer's tenant runs the same form code
    assert learning.reach(settings, 7, "https://lunaroutpost.bamboohr.com/careers/1/apply") == ("bamboohr.com", 2)
    assert learning.reach(settings, 9, "") == ("other.com", 1)                # no page URL: the job's own


def test_the_worktrees_venv_link_stays_out_of_git(repo, tmp_path):
    (repo / ".venv").mkdir()
    worktree = GitWorktree(1, root=repo, home=tmp_path / "worktrees")
    worktree.open()
    assert (worktree.path / ".venv").is_symlink()
    assert ".venv" not in git(worktree.path, "status", "--porcelain")      # a `git add -A` cannot commit it


def test_teachers_get_the_workspace_and_the_test_suite_never_does(tmp_path, monkeypatch):
    monkeypatch.setenv("KITTY_HOME", "/somewhere/else")
    teacher = learning.code_env(tmp_path, settings_in(tmp_path))
    assert teacher["KITTY_HOME"] == str(tmp_path) and teacher["PYTHONPATH"].startswith(str(tmp_path / "src"))
    assert "KITTY_HOME" not in learning.code_env(tmp_path)                  # tests: synthetic workspaces only


@pytest.mark.parametrize("mode,expected", [("dedicated", 1), ("shared", 3)])
def test_the_cli_runs_one_job_at_a_time_on_kittys_own_firefox(workspace, monkeypatch, mode, expected):
    from dataclasses import replace

    from typer.testing import CliRunner

    from kitty import cli
    from kitty.cli import common as cli_common
    from kitty.core import jobs as jobs_core

    ids = [jobs_core.upsert_job(workspace.conn, company=f"Co {n}", title=f"Intern {n}",
                                url=f"https://example.com/{n}")[0].id for n in range(3)]
    config = replace(workspace.config, apply=workspace.config.apply.model_copy(update={
        "browser": workspace.config.apply.browser.model_copy(update={"mode": mode})}))
    monkeypatch.setattr(cli_common, "open_workspace", lambda _settings: SimpleNamespace(
        settings=workspace.settings, config=config, conn=workspace.conn, close=lambda: None))
    monkeypatch.setattr(learning, "check_checkout", lambda: None)
    ran = {}
    monkeypatch.setattr(learning, "learn_many", lambda settings, options, job_ids, *, agents, **extra:
                        ran.update(agents=agents, jobs=job_ids) or {})
    result = CliRunner().invoke(cli.app, ["apply", "learn", *map(str, ids), "--agents", "3"], input="y\n")
    assert result.exit_code == 0, result.output
    assert ran == {"agents": expected, "jobs": ids}
