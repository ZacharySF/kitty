"""Worker agents Rika conducts (design Q11 and Q19): omp, Claude Code and Codex in
rika!'s herdr session.

An agent is ``{id, kind, name, status: working|blocked|idle|done, task, line, since,
where: {herdr_pane}, now, usage, guarantee}``; ``id`` is ``herdr:<pane>`` and ``since``
is epoch ms its status began. ``now`` is what it is using now
(kitty.web_agent_skills: ``{skill, tool, intent, via, label}``), or None while
"Show agent skills and activity" is off for its kind. ``guarantee`` is the mediation
guarantee of the newest launch in its pane (kitty.core.agent_sessions.pane_guarantees:
full, attribution or none), as /api/terminal/activity names it. ``usage`` is its session's
usage summary (kitty.web_usage), or None while usage is off for its kind.

Starting one (after the user approved it) runs herdr headless when no page has
attached it (the herdr dock is gone), starts the agent through
``HerdrRuntime.start_agent`` and hands it the task brief with ``herdr agent prompt``.
Opening one focuses its pane, and the page opens the herdr view.

The demo has a scripted roster instead: no process ever starts there.
"""
from __future__ import annotations

import shlex
import threading
import time
from contextlib import closing
from pathlib import Path
from typing import Any

from kitty.core.terminal import CODING_AGENTS

STATUSES = ("working", "blocked", "idle", "done")
BRIEF_MAX = 8000


class AgentError(RuntimeError):
    """An agent could not be started or opened; the message is safe to show."""


def _now_ms() -> int:
    return int(time.time() * 1000)


def brief(task: str, cwd: Path) -> str:
    """The task brief Rika hands a worker agent."""
    return (f"Task from Rika, the rika! agent: {task.strip()}\n\n"
            f"Work in {cwd}. Ask if a decision has real stakes. When you finish, "
            "summarise what you changed and anything left undone.")[:BRIEF_MAX]


def skill_line(kind: str, name: str, path: Path) -> str:
    """What to type into a running agent so it loads a saved skill, in that agent's own terms."""
    if kind == "omp":
        return f"Load the {name} skill (read skill://{name}) and use it for the rest of this session."
    if kind == "claude":
        return f"Use the {name} skill for the rest of this session."
    return f"Read {path} and follow it as a skill for the rest of this session."


def _demo_roster() -> list[dict[str, Any]]:
    start = _now_ms()
    rows = [
        ("omp", "omp · parser", "working", "Refactor the PDF parser", "Running tests 14/32", {"herdr_pane": "demo:w1:p2"}, 4, "full"),
        ("claude", "claude · essay", "blocked", "Outline the history essay", "Keep the three-part structure? (y/n)",
         {"herdr_pane": "demo:w1:p3"}, 11, "full"),
        ("codex", "codex · flashcards", "idle", "Import the biology deck", "Waiting for input", {"herdr_pane": "demo:w1:p5"}, 26,
         "attribution"),
        ("omp", "omp · calendar", "done", "Sync the exam dates", "Added 4 events; all tests pass", {"herdr_pane": "demo:w1:p4"}, 48,
         "full"),
        ("claude", "claude · notes", "working", "Summarise lecture 7", "Reading notes/lecture-7.md", {"herdr_pane": "demo:w1:p6"}, 2, "none"),
    ]
    return [{"id": f"herdr:{where['herdr_pane']}", "kind": kind,
             "name": name, "status": status, "task": task, "line": line, "since": start - minutes * 60_000,
             "where": where, "guarantee": guarantee} for kind, name, status, task, line, where, minutes, guarantee in rows]


class Agents:
    """The live roster for one web application; the demo keeps a scripted one."""

    def __init__(self, app):
        self.app = app
        self._lock = threading.Lock()
        self._demo = _demo_roster() if app.settings.demo else []
        #: herdr pane -> the brief Rika handed it, shown while herdr reports no title.
        self._briefs: dict[str, str] = {}
        #: The panes of those that are still at it, or about to begin: looked at also while no page is open.
        self.out: set[str] = set()

    @property
    def _herdr(self):
        terminal = getattr(self.app, "terminal", None)
        return terminal.runtime if terminal is not None else None

    @property
    def _skills(self):
        return getattr(self.app, "agent_skills", None)

    # Listing ------------------------------------------------------------------

    def list(self) -> list[dict[str, Any]]:
        if self.app.settings.demo:
            with self._lock:
                agents = [dict(agent) for agent in self._demo]
            return [{**agent, "now": self._now(agent, {}), "usage": self._usage(agent, {})} for agent in agents]
        return self._herdr_agents()

    def _now(self, agent: dict[str, Any], signals: dict[str, Any]) -> dict[str, Any] | None:
        skills = self._skills
        return skills.now({"id": agent["id"], "kind": agent["kind"], **signals}) if skills is not None else None

    def _usage(self, agent: dict[str, Any], signals: dict[str, Any]) -> dict[str, Any] | None:
        """The card's usage line (kitty.web_usage): None while usage is off for its kind."""
        usage = getattr(self.app, "usage", None)
        return usage.card({"id": agent["id"], "kind": agent["kind"], **signals}) if usage is not None else None

    def _guarantees(self) -> dict[str, str]:
        """Pane -> guarantee of its newest launch (the cards' badges, as /api/terminal/activity)."""
        from kitty.core.agent_sessions import pane_guarantees
        from kitty.db import connect

        with closing(connect(self.app.settings.db_path)) as conn:
            return pane_guarantees(conn, "herdr")

    def _herdr_agents(self) -> list[dict[str, Any]]:
        from kitty.core.terminal import TerminalUnavailable

        if self._herdr is None:
            return []
        try:
            activity = self._herdr.activity(signals=True)
        except TerminalUnavailable:
            return []
        found, guarantees = [], self._guarantees()
        for space in activity["workspaces"]:
            for card in space["agents"]:
                agent = {"id": f"herdr:{card['pane']}", "kind": card.get("kind") or card["name"].split("-")[0],
                         "name": card["name"], "status": card["status"] if card["status"] in STATUSES else "idle",
                         "task": card["task"] or self._briefs.get(card["pane"], "").split("\n")[0][:200],
                         "line": card["line"], "since": card["since"], "where": {"herdr_pane": card["pane"]},
                         "guarantee": guarantees.get(card["pane"], "none")}
                signals = card.get("signals") or {}
                found.append({**agent, "now": self._now(agent, signals), "usage": self._usage(agent, signals)})
        return found

    def started(self, agents: list[dict[str, Any]]) -> dict[str, str]:
        """Of a roster, how those are that Rika started since rika! did."""
        found = {agent["where"]["herdr_pane"]: agent for agent in agents if agent["where"]["herdr_pane"] in self._briefs}
        for pane in self._briefs:
            agent = found.get(pane)
            if agent is not None and agent["status"] == "working":
                self.out.add(pane)
            # One that was only just started has not begun to work yet.
            elif agent is None or _now_ms() - agent["since"] > 30_000 or agent["status"] in ("blocked", "done"):
                self.out.discard(pane)
        return {pane: agent["status"] for pane, agent in found.items()}

    # Starting -----------------------------------------------------------------

    def start(self, kind: str, task: str, cwd: Path, skills_off: tuple[str, ...] | list[str] = ()) -> dict[str, Any]:
        """Start an approved worker agent and hand it the task brief. ``skills_off`` are
        the agent skills switched off for this launch only."""
        from kitty.core.terminal import TerminalUnavailable

        if kind not in CODING_AGENTS:
            raise AgentError("Choose omp, claude or codex")
        try:
            extra = self._skills.launch(kind, list(skills_off))[0] if self._skills is not None else []
        except ValueError as exc:
            raise AgentError(str(exc)) from None
        if self.app.settings.demo:
            with self._lock:
                pane = f"demo:w1:p{len(self._demo) + 2}"
                # The demo never runs kitty-agent-launch, so its new workers are not mediated.
                agent = {"id": f"herdr:{pane}", "kind": kind, "name": f"{kind} · {task[:24]}", "status": "working",
                         "task": task[:200], "line": "Reading the brief", "since": _now_ms(), "where": {"herdr_pane": pane},
                         "guarantee": "none"}
                self._demo.append(agent)
            return {**agent, "now": self._now(agent, {}), "usage": None}
        if self._herdr is None:
            raise AgentError("Worker agents need the Terminal module")
        from kitty.core.agent_sessions import GUARANTEE_LABELS, LaunchError
        from kitty.db import connect

        try:
            self._herdr.serve(cwd)
            with closing(connect(self.app.settings.db_path)) as conn:
                launch = self.app.agent_launches.prepare(conn, host="herdr", kind=kind, cwd=cwd,
                                                         ancestor=self._herdr.pane_shell, origin=self.app.origin)
            started = self._herdr.start_agent(kind, cwd, extra, launch)
            with closing(connect(self.app.settings.db_path)) as conn:
                mediation = self.app.agent_launches.outcome(conn, launch.session)
            self._herdr.label(started["tab"], f"Agent · {GUARANTEE_LABELS[mediation['guarantee']]}")
            self._herdr.prompt(started["pane"], brief(task, cwd))
        except (TerminalUnavailable, LaunchError) as exc:
            raise AgentError(str(exc)) from None
        self._briefs[started["pane"]] = task
        self.out.add(started["pane"])
        agent = {"id": f"herdr:{started['pane']}", "kind": kind, "name": started["name"], "status": "working",
                 "task": task[:200], "line": "", "since": _now_ms(), "where": {"herdr_pane": started["pane"]},
                 "guarantee": mediation["guarantee"]}
        return {**agent, "now": self._now(agent, {"pane": started["pane"]}), "usage": None}

    # Opening ------------------------------------------------------------------

    def open(self, ident: str) -> dict[str, Any]:
        """Focus an agent's pane and show it; ``view`` asks the page to open a view instead."""
        from kitty.core.terminal import TerminalUnavailable

        if self.app.settings.demo:
            with self._lock:
                if not any(agent["id"] == ident for agent in self._demo):
                    raise LookupError("That agent is no longer running")
            return {"ok": True, "view": None}
        if self._herdr is None:
            raise LookupError("That agent is no longer running")
        try:
            self._herdr.focus_agent(ident.removeprefix("herdr:"))
        except ValueError:
            raise LookupError("That agent is no longer running") from None
        except TerminalUnavailable as exc:
            raise AgentError(str(exc)) from None
        return {"ok": True, "view": "herdr"}

    def use_skill(self, ident: str, path: str) -> dict[str, Any]:
        """Hand one of the agent's saved skills to its running session: a line asking it to load it.

        The skill must be one listed for the agent's kind (LookupError otherwise); the line
        goes through herdr the way a task brief does, so it needs an agent that is ready
        for input. Nothing is written to the agent's own configuration.
        """
        from kitty.core.terminal import TerminalUnavailable

        agent = next((item for item in self.list() if item["id"] == ident), None)
        if agent is None:
            raise LookupError("That agent is no longer running")
        skills = self._skills
        if skills is None:
            raise AgentError("Agent skills need the Terminal module")
        target = skills.skill_path(agent["kind"], path)
        name = next(skill["name"] for skill in skills.installed(agent["kind"])["skills"] if skill["path"] == path)
        line = skill_line(agent["kind"], name, target)
        if self.app.settings.demo:
            with self._lock:
                for item in self._demo:
                    if item["id"] == ident:
                        item["line"] = f"Loading the {name} skill"
            return {"ok": True, "skill": name, "sent": line}
        try:
            self._herdr.prompt(agent["where"]["herdr_pane"], line)
        except TerminalUnavailable as exc:
            raise AgentError(str(exc)) from None
        return {"ok": True, "skill": name, "sent": line}

    def run_command(self, command: str, cwd: Path) -> str:
        """An approved shell command in a new herdr tab, kept open to read; returns its pane."""
        from kitty.core.terminal import TerminalUnavailable

        if self._herdr is None:
            raise AgentError("Shell commands need the Terminal module")
        try:
            self._herdr.serve(cwd)
            # The tab's own shell may not be a POSIX one: sh reads the command, quotes and line breaks included.
            return self._herdr.run_tab(shlex.join(["sh", "-c", command]), cwd)
        except TerminalUnavailable as exc:
            raise AgentError(str(exc)) from None

