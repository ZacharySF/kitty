"""Filling in your own browser (apply.yaml `browser: {mode: shared}`): a session through foxpaw's
broker, a window per fill, and no focus stolen from other fills."""
import json
import subprocess
from dataclasses import replace
from types import SimpleNamespace

import pytest

from kitty.config import _inert_config
from kitty.core.apply import shared_browser
from kitty.core.apply.bidi import BidiError, Tab, open_tab
from kitty.core.apply.browser import BrowserError


class Browser:
    """BiDi as the window code uses it. Another fill opens its own popup at the same moment."""

    def __init__(self, *, opens_window=True, own_windows=True):
        self.tabs = [{"context": "your-tab", "clientWindow": "main"}]
        self.opens_window, self.own_windows, self.activated = opens_window, own_windows, []

    def command(self, method, params, **_):
        if method == "browsingContext.create":
            self.tabs.append({"context": "opener", "clientWindow": "main"})
            return {"context": "opener"}
        if method == "script.evaluate":
            assert params["userActivation"] and "noopener" in params["expression"]
            self.tabs.append({"context": "other-fill", "clientWindow": "w2", "originalOpener": "other-opener"})
            if self.opens_window:
                self.tabs.append({"context": "fill", "clientWindow": "w1", "originalOpener": params["target"]["context"]})
        if method == "browsingContext.close":
            self.tabs = [tab for tab in self.tabs if tab["context"] != params["context"]]
        if method == "browsingContext.getTree":
            return {"contexts": list(self.tabs)}
        if method == "browsingContext.activate":
            self.activated.append(params["context"])
        return {}


def config(**browser):
    base = _inert_config(("applyai",))
    return replace(base, apply=base.apply.model_copy(update={"browser": base.apply.browser.model_copy(update=browser)}))


def test_a_fill_gets_the_window_its_own_tab_opened_and_that_tab_is_closed():
    browser = Browser()
    tab = open_tab(browser, window=True)
    assert tab.context == "fill"                       # not the other fill's, opened at the same time
    assert [t["context"] for t in browser.tabs] == ["your-tab", "other-fill", "fill"]


def test_no_window_is_an_error_not_a_tab_beside_other_fills(monkeypatch):
    clock = iter(range(0, 1000, 5))
    monkeypatch.setattr("kitty.core.apply.bidi.time.monotonic", lambda: next(clock))
    monkeypatch.setattr("kitty.core.apply.bidi.time.sleep", lambda _: None)
    browser = Browser(opens_window=False)
    with pytest.raises(BidiError, match="no window"):
        open_tab(browser, window=True)
    assert "opener" not in [t["context"] for t in browser.tabs]


def test_a_tab_alone_in_its_window_is_not_activated_on_a_shared_browser_only():
    browser = Browser()
    browser.tabs += [{"context": "fill", "clientWindow": "w1"}, {"context": "your-other-tab", "clientWindow": "main"}]
    Tab(browser, "fill").activate()                    # would focus its window and blur other fills
    Tab(browser, "your-tab").activate()                # shares your window: still brought to the front
    assert browser.activated == ["your-tab"]
    Tab(browser, "fill").activate(asked=True)          # the owner wants to see it
    assert browser.activated == ["your-tab", "fill"]
    dedicated = Browser(own_windows=False)
    dedicated.tabs.append({"context": "fill", "clientWindow": "w1"})
    Tab(dedicated, "fill").activate()                  # kitty's own Firefox: unchanged
    assert dedicated.activated == ["fill"]


def test_the_dedicated_firefox_stays_the_default():
    assert shared_browser.from_config(_inert_config(("applyai",))) is None
    shared = shared_browser.from_config(config(mode="shared", port=9222, foxpaw="bunx foxpaw"))
    assert shared == shared_browser.SharedBrowser(9222, ("bunx", "foxpaw"))


def test_connect_sends_the_brokers_token_in_a_header_and_marks_windows_own(monkeypatch):
    calls = []
    monkeypatch.setattr(shared_browser, "is_listening", lambda port: True)
    monkeypatch.setattr(shared_browser.shutil, "which", lambda name: "/usr/bin/" + name)
    monkeypatch.setattr(shared_browser.subprocess, "run", lambda *a, **k: subprocess.CompletedProcess(
        a[0], 0, json.dumps({"url": "ws://127.0.0.1:9223/session", "authorization": "Bearer t0k"}), ""))

    class Session:
        def __init__(self, url, headers=None):
            calls.append((url, headers))
            self.own_windows = False
    monkeypatch.setattr(shared_browser, "Bidi", Session)
    bidi = shared_browser.connect(shared_browser.SharedBrowser(9222, ("foxpaw",)))
    assert calls == [("ws://127.0.0.1:9223/session", {"Authorization": "Bearer t0k"})]   # never in the URL
    assert bidi.own_windows


def test_connect_explains_what_is_missing(monkeypatch):
    shared = shared_browser.SharedBrowser(9222, ("foxpaw",))
    monkeypatch.setattr(shared_browser, "is_listening", lambda port: False)
    with pytest.raises(BrowserError, match="--remote-debugging-port=9222"):
        shared_browser.connect(shared)
    monkeypatch.setattr(shared_browser, "is_listening", lambda port: True)
    monkeypatch.setattr(shared_browser.shutil, "which", lambda name: None)
    with pytest.raises(BrowserError, match="install foxpaw"):
        shared_browser.connect(shared)


def test_kitty_never_restarts_your_own_browser(monkeypatch):
    from typer.testing import CliRunner

    from kitty import cli
    from kitty.cli import common as cli_common
    from kitty.core.apply import browser

    monkeypatch.setattr(cli_common, "open_workspace", lambda _settings: SimpleNamespace(
        settings=SimpleNamespace(), config=config(mode="shared"), conn=None, close=lambda: None))
    monkeypatch.setattr(browser, "restart_own_firefox", lambda *_: pytest.fail("must not restart"))
    result = CliRunner().invoke(cli.app, ["apply", "restart-firefox"])
    assert result.exit_code == 1 and "never restarts your own browser" in " ".join(result.output.split())


def test_the_automation_check_runs_in_a_blank_tab_of_its_own_and_closes_it():
    class Leased(Browser):
        def command(self, method, params, **_):
            if method == "script.evaluate":
                assert params["target"]["context"] == "opener"      # never someone else's tab
                return {"result": {"type": "boolean", "value": False}}
            return super().command(method, params)
    browser = Leased()
    assert shared_browser.automation_hidden(browser) is True
    assert [tab["context"] for tab in browser.tabs] == ["your-tab"]
