"""Rika's worker agents and shell commands against a synthetic herdr: approval before start,
the task brief, the roster and Open. Never a real herdr or agent."""
from __future__ import annotations

import shlex
import shutil
import time
from contextlib import closing

import pytest

from terminal_support import FakeHerdr, make_root, site

from kitty.core.rika import store
from kitty.db import connect

SESSION = "kitty-rika-test"


@pytest.fixture
def herdr(tmp_path, monkeypatch):
    (tmp_path / "herdr").mkdir()
    herdr = FakeHerdr(tmp_path / "herdr")
    monkeypatch.setenv("HOME", str(herdr.home))
    monkeypatch.setenv("XDG_CONFIG_HOME", str(herdr.home / ".config"))
    monkeypatch.setenv("KITTY_HERDR", str(herdr.binary))
    monkeypatch.setenv("KITTY_HERDR_SESSION", SESSION)
    try:
        yield herdr
    finally:
        herdr.cleanup(SESSION)
        shutil.rmtree(herdr.home, ignore_errors=True)


def wait_for(check, timeout=10.0):
    deadline = time.monotonic() + timeout
    while not (found := check()):
        assert time.monotonic() < deadline, "timed out"
        time.sleep(0.05)
    return found


def latest(running, kind):
    # `GET /api/rika/history` is rika-server's (tests/test_rika_data_parity.py); this site is the worker alone.
    with closing(connect(running.app.settings.db_path)) as conn:
        items = store.history(conn)["items"]
    return [item for item in items if item["kind"] == kind]


def test_a_worker_starts_only_after_approval_gets_its_brief_and_opens_in_herdr(tmp_path, herdr):
    settings = make_root(tmp_path, ("workspace", "terminal"))
    with site(settings) as running:
        assert running.request("/api/rika/agents") == (200, {"agents": []})
        running.request("/api/rika/messages", {"text": "start claude to fix the parser"})
        approval = wait_for(lambda: latest(running, "approval"))[0]
        assert approval["status"] == "pending" and approval["tool"] == "start_worker"
        assert str(settings.root) in approval["detail"] and "fix the parser" in approval["detail"]
        assert herdr.invocations() == []  # nothing starts before the tap
        running.request(f"/api/rika/approvals/{approval['id']}", {"decision": "approve"})
        action = wait_for(lambda: latest(running, "action"))[0]
        assert action["status"] == "done", action
        calls = [item["argv"][2:] for item in herdr.invocations()]
        assert calls[0] == ["server"]
        assert ["workspace", "create", "--cwd", str(settings.root), "--label", "Rika", "--focus"] in calls
        start = next(call for call in calls if call[:2] == ["agent", "start"])
        assert start[3:5] == ["--kind", "claude"]
        prompt = next(call for call in calls if call[:2] == ["agent", "prompt"])
        assert prompt[2] == start[6] and prompt[3].startswith("Task from Rika, the rika! agent: fix the parser")

        [agent] = running.request("/api/rika/agents")[1]["agents"]
        assert agent["where"] == {"herdr_pane": prompt[2]} and agent["kind"] == "claude"
        assert agent["status"] == "idle" and agent["task"] == "fix the parser"
        # The fake herdr never runs the launcher shim: no exchange, so the card is not mediated.
        assert agent["guarantee"] == "none"

        # Open focuses its pane and names the page that shows it.
        assert running.request(f"/api/rika/agents/{agent['id']}/open", {}) == (200, {"ok": True, "view": "herdr"})
        assert ["agent", "focus", prompt[2]] in [item["argv"][2:] for item in herdr.invocations()]
        assert running.request("/api/rika/agents/herdr:w9:p9/open", {})[0] == 404
    # Quit stops the headless session Rika started.
    assert not herdr.listening(SESSION)


def test_an_approved_command_runs_in_a_herdr_tab_of_its_own(tmp_path, herdr):
    settings = make_root(tmp_path, ("workspace", "terminal"))
    with site(settings) as running:
        running.request("/api/rika/messages", {"text": "run `echo it's done; ls`"})
        approval = wait_for(lambda: latest(running, "approval"))[0]
        assert approval["tool"] == "run_command" and "$ echo it's done; ls" in approval["detail"]
        assert herdr.invocations() == []  # nothing runs before the tap
        running.request(f"/api/rika/approvals/{approval['id']}", {"decision": "approve"})
        action = wait_for(lambda: latest(running, "action"))[0]
        assert action["status"] == "done" and action["summary"] == "Started the command in a herdr tab", action
        calls = [item["argv"][2:] for item in herdr.invocations()]
        [tab] = [call for call in calls if call[:2] == ["tab", "create"]]
        assert tab[tab.index("--cwd") + 1] == str(settings.root)
        # Typed as one quoted sh command, so its own quotes and line breaks reach sh, not the tab's shell.
        [typed] = [call for call in calls if call[:2] == ["pane", "run"]]
        assert shlex.split(typed[3]) == ["sh", "-c", "echo it's done; ls"]


def test_a_rejected_worker_never_touches_herdr(tmp_path, herdr):
    settings = make_root(tmp_path, ("workspace", "terminal"))
    with site(settings) as running:
        running.request("/api/rika/messages", {"text": "start omp"})
        approval = wait_for(lambda: latest(running, "approval"))[0]
        running.request(f"/api/rika/approvals/{approval['id']}", {"decision": "reject"})
        reply = wait_for(lambda: [item for item in latest(running, "message") if item["role"] == "rika"
                                  and item["status"] == "done"])[0]
        assert reply["text"].startswith("Not done: Start omp")
    assert herdr.invocations() == []


def test_worker_tools_are_absent_without_the_terminal_module(tmp_path, herdr):
    settings = make_root(tmp_path, ("workspace",))
    with site(settings) as running:
        assert running.request("/api/rika/agents") == (200, {"agents": []})
        running.request("/api/rika/messages", {"text": "start omp to tidy up"})
        reply = wait_for(lambda: [item for item in latest(running, "message") if item["role"] == "rika"
                                  and item["status"] != "pending"])[0]
        assert latest(running, "approval") == []
        assert "OpenRouter API key" in reply["text"]
    assert herdr.invocations() == []
