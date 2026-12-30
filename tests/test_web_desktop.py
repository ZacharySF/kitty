"""Settings → Advanced: fixed commands forwarded to the desktop shell's owner pipe."""
from __future__ import annotations

import http.client
import json
import threading
from types import SimpleNamespace

import pytest

from kitty import web_auth
from kitty.web_desktop import COMMANDS, DesktopOwner
from kitty.web_server import LocalHTTPServer, WebApplication


class FakeShell:
    """Records owner-pipe lines; optionally answers keep-running like the real shell."""

    def __init__(self, *, tray: bool = True, keep_running: bool = False, answers: bool = True):
        self.lines: list[str] = []
        self.tray = tray
        self.keep_running = keep_running
        self.autostart = False
        self.systemd = True
        self.answers = answers
        self.owner: DesktopOwner | None = None

    def send(self, line: str) -> None:
        self.lines.append(line)
        command = json.loads(line)["command"]
        if self.answers and command in {"keep-running-on", "keep-running-off", "autostart-on", "autostart-off"}:
            if self.tray and command.startswith("keep-running"):
                self.keep_running = command == "keep-running-on"
            if self.tray and self.systemd and command.startswith("autostart"):
                self.autostart = command == "autostart-on"
            # The real shell answers from its own reader thread.
            threading.Thread(target=self.report).start()

    def report(self) -> None:
        self.owner.report(json.dumps({"keep_running": self.keep_running, "keep_running_available": self.tray,
                                      "autostart": self.autostart, "autostart_available": self.tray and self.systemd}))


def serve(workspace, tmp_path, desktop):
    static = tmp_path / "dist"
    static.mkdir(exist_ok=True)
    (static / "index.html").write_text("<!doctype html><title>Synthetic website</title>")
    app = WebApplication(workspace.settings, workspace.config, static, ui_session="ui-test", desktop=desktop)
    server = LocalHTTPServer(app, 0)
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()

    def request(path, body=None, *, headers=None):
        method = "GET" if body is None else "POST"
        defaults = {"Host": server.authority, "Origin": server.origin, web_auth.HEADER: server.ui_auth.secret}
        payload = None
        if method == "POST":
            defaults.update({"Content-Type": "application/json", "X-Kitty-Request": "1"})
            payload = json.dumps(body).encode()
        for key, value in (headers or {}).items():
            if value is None:
                defaults.pop(key, None)
            else:
                defaults[key] = value
        client = http.client.HTTPConnection("127.0.0.1", server.server_address[1], timeout=10)
        try:
            client.putrequest(method, path, skip_host=True)
            for key, value in defaults.items():
                client.putheader(key, value)
            if payload is not None:
                client.putheader("Content-Length", str(len(payload)))
            client.endheaders(payload)
            response = client.getresponse()
            return response.status, json.loads(response.read() or b"null")
        finally:
            client.close()

    def close():
        server.shutdown()
        server.server_close()
        worker.join(timeout=5)

    return request, close


@pytest.fixture
def desktop(workspace, tmp_path):
    shell = FakeShell()
    shell.owner = DesktopOwner(shell.send, timeout=2)
    shell.report()
    request, close = serve(workspace, tmp_path, shell.owner)
    yield SimpleNamespace(request=request, shell=shell)
    close()


@pytest.fixture
def website(workspace, tmp_path):
    request, close = serve(workspace, tmp_path, None)
    yield request
    close()


def test_plain_website_has_no_desktop_controls(website):
    assert website("/api/desktop") == (200, {"available": False})
    status, data = website("/api/desktop/command", {"command": "quit"})
    assert status == 409 and "desktop app" in data["error"]


def test_state_reflects_the_shells_last_report(desktop):
    assert desktop.request("/api/desktop") == (200, {
        "available": True, "keep_running": False, "keep_running_available": True, "autostart": False, "autostart_available": True})
    desktop.shell.keep_running = True
    desktop.shell.report()
    assert desktop.request("/api/desktop")[1]["keep_running"] is True


@pytest.mark.parametrize("command", ["check-updates", "new-quick-note", "fullscreen-on", "fullscreen-off", "sight", "wall-on", "wall-off", "quit", "restart"])
def test_fixed_commands_reach_the_owner_pipe_verbatim(desktop, command):
    assert desktop.request("/api/desktop/command", {"command": command}) == (200, {"ok": True})
    assert desktop.shell.lines == [json.dumps({"command": command})]


def test_keep_running_waits_for_the_shell_to_confirm(desktop):
    status, data = desktop.request("/api/desktop/command", {"command": "keep-running-on"})
    assert status == 200 and data == {"available": True, "keep_running": True, "keep_running_available": True, "autostart": False, "autostart_available": True}
    status, data = desktop.request("/api/desktop/command", {"command": "keep-running-off"})
    assert status == 200 and data["keep_running"] is False
    assert [json.loads(line)["command"] for line in desktop.shell.lines] == ["keep-running-on", "keep-running-off"]


def test_keep_running_is_refused_without_a_tray(desktop):
    desktop.shell.tray = False
    desktop.shell.report()
    status, data = desktop.request("/api/desktop/command", {"command": "keep-running-on"})
    assert status == 409 and "tray" in data["error"]
    assert desktop.shell.lines == []


def test_unconfirmed_keep_running_is_an_error_not_a_success(desktop):
    desktop.shell.answers = False
    status, data = desktop.request("/api/desktop/command", {"command": "keep-running-on"})
    assert status == 504 and "did not confirm" in data["error"]


@pytest.mark.parametrize("body", [
    {"command": "open-url"}, {"command": "quit\n{\"command\":\"check-updates\"}"},
    {"command": ["quit"]}, {"command": None}, {}, {"command": "quit", "url": "https://example.invalid"},
    {"command": "QUIT"}, {"command": " quit"},
])
def test_only_the_fixed_allowlist_passes(desktop, body):
    status, data = desktop.request("/api/desktop/command", body)
    assert status == 400 and "error" in data
    assert desktop.shell.lines == []


@pytest.mark.parametrize("headers", [
    {"Host": "attacker.invalid"}, {"Host": "127.0.0.1:1"},
    {"Host": None}, {"Origin": None},
    {"Origin": "https://attacker.invalid"}, {"Origin": "null"},
    {"Sec-Fetch-Site": "cross-site"}, {"Sec-Fetch-Site": "same-site"},
    {"X-Kitty-Request": None}, {"X-Kitty-Request": "0"},
])
def test_commands_require_the_same_local_request_checks(desktop, headers):
    for command in COMMANDS:
        status, data = desktop.request("/api/desktop/command", {"command": command}, headers=headers)
        assert status == 403 and "error" in data
    assert desktop.shell.lines == []


def test_commands_require_json_content_type(desktop):
    status, _ = desktop.request("/api/desktop/command", {"command": "quit"}, headers={"Content-Type": "text/plain"})
    assert status == 415 and desktop.shell.lines == []


@pytest.mark.parametrize("headers", [
    {"Host": "evil.invalid"}, {"Origin": "https://evil.invalid"}, {"Sec-Fetch-Site": "cross-site"},
])
def test_state_read_validates_origin_and_host(desktop, headers):
    assert desktop.request("/api/desktop", headers=headers)[0] == 403


def test_query_parameters_are_rejected(desktop):
    assert desktop.request("/api/desktop?x=1")[0] == 400


@pytest.mark.parametrize("line", [
    "", "not json", "[]", '{"keep_running": true}', '{"keep_running": true, "keep_running_available": true}',
    '{"keep_running": 1, "keep_running_available": true, "autostart": false, "autostart_available": true}',
    '{"keep_running": true, "keep_running_available": true, "autostart": false, "autostart_available": true, "extra": 1}', '{"command": "quit"}',
])
def test_malformed_shell_reports_are_ignored(line):
    owner = DesktopOwner(lambda _line: None)
    assert owner.report(line) is False
    assert owner.state() == {"available": True, "keep_running": None, "keep_running_available": False, "autostart": None, "autostart_available": False}


def test_a_notice_reaches_the_shell_as_one_fixed_line(desktop):
    notice = {"key": "calendar:12:2026-11-14T09:00", "title": "Standup in 10 minutes", "body": "Room 4\nBring notes", "actions": True}
    assert desktop.request("/api/desktop/notify", notice) == (200, {"ok": True})
    assert desktop.request("/api/desktop/notify/close", {"keys": [notice["key"], "rika:7"]}) == (200, {"ok": True})
    assert [json.loads(line) for line in desktop.shell.lines] == [
        {"command": "notify", **notice}, {"command": "notify-close", "keys": [notice["key"], "rika:7"]}]


@pytest.mark.parametrize("change", [
    {"key": ""}, {"key": "k" * 201}, {"key": "line\nbreak"}, {"key": 7},
    {"title": ""}, {"title": "  "}, {"title": "t" * 121}, {"title": "two\nlines"}, {"title": None},
    {"body": "b" * 401}, {"body": "nul\x00"}, {"body": 3},
    {"actions": "yes"}, {"actions": 1}, {"extra": True},
])
def test_a_malformed_notice_never_reaches_the_shell(desktop, change):
    notice = {"key": "rika:1", "title": "A match for your goal", "body": "", "actions": False, **change}
    status, data = desktop.request("/api/desktop/notify", notice)
    assert status == 400 and "title" in data["error"]
    assert desktop.shell.lines == []


@pytest.mark.parametrize("body", [{}, {"keys": []}, {"keys": "rika:1"}, {"keys": ["ok", ""]}, {"keys": ["k"] * 51}, {"keys": ["a"], "all": True}])
def test_closing_takes_only_a_short_list_of_keys(desktop, body):
    assert desktop.request("/api/desktop/notify/close", body)[0] == 400
    assert desktop.shell.lines == []


def test_a_plain_website_sends_no_system_notices_through_rika(website):
    for path, body in [("/api/desktop/notify", {"key": "a", "title": "b", "body": "", "actions": False}), ("/api/desktop/notify/close", {"keys": ["a"]})]:
        status, data = website(path, body)
        assert status == 409 and "desktop app" in data["error"]


def test_start_at_login_waits_for_the_shell_and_needs_a_systemd_session(desktop):
    status, data = desktop.request("/api/desktop/command", {"command": "autostart-on"})
    assert status == 200 and data["autostart"] is True and data["keep_running"] is False
    assert desktop.request("/api/desktop/command", {"command": "autostart-off"})[1]["autostart"] is False
    desktop.shell.systemd = False
    desktop.shell.report()
    status, data = desktop.request("/api/desktop/command", {"command": "autostart-on"})
    assert status == 409 and "systemd" in data["error"]
    assert [json.loads(line)["command"] for line in desktop.shell.lines] == ["autostart-on", "autostart-off"]
