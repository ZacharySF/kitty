"""Study is Cram: the door rika-server opens to it (server/src/cram), finding and starting it
and its courses (kitty.web_cram), against a stand-in (cram_support); no real Cram is touched."""
from __future__ import annotations

import base64
import hashlib
import http.client
import json
import os
import signal
import socket
import stat
import sys
import time
from html.parser import HTMLParser
from pathlib import Path

import pytest
from cram_support import course, plan, running_cram
from terminal_support import front_site

from kitty import web_auth
from kitty.settings import Settings

SUPPORT = Path(__file__).with_name("cram_support.py")


def workspace(tmp_path: Path, modules=("workspace",)) -> Settings:
    root = tmp_path / "root"
    (root / "config").mkdir(parents=True, exist_ok=True)
    (root / "config" / "build.json").write_text(json.dumps({"schema": 1, "modules": list(modules)}), encoding="utf-8")
    return Settings.load(root=root, db_path=root / "data" / "web.db")


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@pytest.fixture(autouse=True)
def no_real_cram(monkeypatch, tmp_path):
    """No test finds a Cram, a service or a home folder of this computer."""
    monkeypatch.setenv("HOME", str(tmp_path / "home"))
    monkeypatch.setenv("PATH", str(tmp_path / "bin"))
    (tmp_path / "bin").mkdir()


@pytest.fixture
def cram(monkeypatch):
    with running_cram() as server:
        monkeypatch.setenv("KITTY_CRAM_PORT", str(server.server_port))
        yield server


def ask(url: str, path: str, method: str = "GET", body: bytes | None = None, **headers: str):
    """One request to the door, as a page there would send it; a name's `_` is a `-`."""
    client = http.client.HTTPConnection(url.removeprefix("http://"), timeout=20)
    try:
        client.request(method, path, body=body, headers={name.replace("_", "-"): value for name, value in headers.items()})
        response = client.getresponse()
        return response.status, response.read(), response.headers
    finally:
        client.close()


def page_policy(site) -> str:
    client = http.client.HTTPConnection("127.0.0.1", site.port, timeout=20)
    try:
        client.request("GET", "/", headers={web_auth.HEADER: site.secret})
        response = client.getresponse()
        response.read()
        return response.headers["Content-Security-Policy"]
    finally:
        client.close()


def test_rikas_page_and_no_other_may_frame_cram(tmp_path, cram):
    with front_site(workspace(tmp_path)) as site:
        status, state = site.request("/api/cram")
        assert status == 200 and state["state"] == "running"
        door = state["url"]
        assert door.startswith("http://127.0.0.1:") and door != f"http://127.0.0.1:{cram.server_port}"
        # rika!'s page may show the door, and the door's pages only there.
        assert f" {door}" in page_policy(site).split("frame-src", 1)[1].split(";", 1)[0]
        status, body, headers = ask(door, "/c/math151?chat=2", Accept="text/html", If_None_Match='"synthetic"')
        assert status == 200
        assert headers.get_all("Content-Security-Policy") == [f"default-src 'self'; frame-ancestors {site.server.origin}"]
        assert "X-Frame-Options" not in headers
        # It starts with rika!'s script, which names this start's address: never kept, never asked for again.
        assert b'<head><script src="/_rika/bridge.js"></script>' in body and b'<div class="dx root">CRAM</div>' in body
        assert headers["Cache-Control"] == "no-store" and "ETag" not in headers
        assert cram.seen[-1][1] == "/c/math151?chat=2" and "if-none-match" not in cram.seen[-1][2]
        status, script, headers = ask(door, "/_rika/bridge.js")
        assert status == 200 and headers["Content-Type"].startswith("text/javascript")
        assert json.dumps(site.server.origin).encode() in script and b"APP_ORIGIN" not in script
        # Everything else comes as Cram sent it.
        status, body, headers = ask(door, "/_app/immutable/a.js")
        assert (status, body, headers["Cache-Control"]) == (200, b"export {};", "public, max-age=31536000, immutable")
        assert "Content-Security-Policy" not in headers


def test_the_door_keeps_crams_own_rules(tmp_path, cram):
    with front_site(workspace(tmp_path)) as site:
        door = site.request("/api/cram")[1]["url"]
        cram.seen.clear()
        # A name rebound to this computer, another page's request, one that does not say where it is from.
        assert ask(door, "/", Host="evil.example")[0] == 403
        assert ask(door, "/api/courses", "POST", b"{}", Origin="https://evil.example")[0] == 403
        assert ask(door, "/api/courses", "POST", b"{}", Origin=site.server.origin)[0] == 403
        assert ask(door, "/api/courses", "POST", b"{}")[0] == 403
        assert ask(door, "/api/courses", Origin="https://evil.example")[0] == 403
        assert cram.seen == []
        # Its own page's requests reach Cram as Cram's own.
        assert ask(door, "/api/courses", "POST", b"{}", Origin=door)[0] == 200
        assert ask(door, "/api/courses", "POST", b"{}", Sec_Fetch_Site="same-origin")[0] == 200
        for _method, _path, headers in cram.seen:
            assert headers["host"] == f"127.0.0.1:{cram.server_port}"
        assert cram.seen[0][2]["origin"] == f"http://127.0.0.1:{cram.server_port}"


def test_streams_uploads_and_sockets_pass_through(tmp_path, cram):
    with front_site(workspace(tmp_path)) as site:
        door = site.request("/api/cram")[1]["url"]
        # An event stream arrives as it is written, not when it ends.
        client = http.client.HTTPConnection(door.removeprefix("http://"), timeout=10)
        client.request("GET", "/api/events")
        stream = client.getresponse()
        assert stream.readline() == b": connected\n"
        cram.release.set()
        assert stream.read() == b'\ndata: {"type":"planChanged"}\n\n'
        client.close()
        # A book larger than any request rika! itself takes.
        book = os.urandom(1 << 20) * 24
        status, answer, _headers = ask(door, "/api/courses/a/sources", "POST", book, Origin=door)
        assert status == 200 and json.loads(answer) == {"bytes": len(book), "sha256": hashlib.sha256(book).hexdigest()}
        # What it serves from its API is the user's own files: as large as they are, and as they are.
        status, page, headers = ask(door, "/api/sources/book.html", Accept="text/html")
        assert status == 200 and page == cram.book and b"_rika" not in page
        assert headers["Content-Security-Policy"] == f"frame-ancestors {site.server.origin}"
        # A socket, should Cram ever open one.
        host, port = door.removeprefix("http://").split(":")
        with socket.create_connection((host, int(port)), timeout=10) as sock:
            key = base64.b64encode(b"0123456789abcdef").decode()
            sock.sendall(f"GET /live HTTP/1.1\r\nHost: {host}:{port}\r\nOrigin: {door}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                         f"Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: {key}\r\n\r\n".encode())
            head = b""
            while b"\r\n\r\n" not in head:
                head += sock.recv(1024)
            assert head.startswith(b"HTTP/1.1 101")
            sock.sendall(b"ping")
            assert sock.recv(16) == b"ping"


def kept_in(page: bytes) -> dict | None:
    """What the page's first script is given to put back (server/src/cram/bridge.js)."""
    class Script(HTMLParser):
        kept = None

        def handle_starttag(self, tag, attrs):
            if tag == "script" and (found := dict(attrs).get("data-kept")):
                self.kept = json.loads(found)

    script = Script()
    script.feed(page.decode())
    return script.kept


def test_what_cram_keeps_in_its_page_outlives_the_window(tmp_path, cram):
    """The desktop app's web view forgets what a page in a frame stores, so the door keeps it for Cram."""
    settings = workspace(tmp_path)
    stored = {"at": 1766800000000, "entries": {"cram.last.a": '{"kind":"chat","title":"<b>R&D</b> \\"1\\" é"}', "cram.bell.read": "{}"}}
    path = settings.root / ".private" / "cram-page.json"
    with front_site(settings) as site:
        door = site.request("/api/cram")[1]["url"]
        assert kept_in(ask(door, "/", Accept="text/html")[1]) is None

        def keep(data: bytes, method="PUT", **headers):
            return ask(door, "/_rika/kept", method, data, **{"Origin": door, **headers})[0]

        cram.seen.clear()
        assert keep(json.dumps(stored).encode()) == 204
        # Cram's own page alone may write it, in the one shape there is.
        for refused in (keep(b"{}", Origin="https://evil.example"), keep(b"{}", Origin=site.server.origin)):
            assert refused == 403
        for odd in (b"", b"[]", b'{"at": 1}', b'{"at": "1", "entries": {}}', b'{"at": 2, "entries": {"a": 1}}'):
            assert keep(odd) == 400, odd
        assert keep(b'{"at": 2, "entries": {"a": "' + b"x" * (8 << 20) + b'"}}') == 413
        # An older one that arrives late does not win.
        assert keep(json.dumps({"at": 1, "entries": {}}).encode()) == 204
        assert keep(b"{}", method="POST") == 405
        assert cram.seen == [], "this is between the page and rika!"
        assert stat.S_IMODE(path.stat().st_mode) == 0o600
        assert kept_in(ask(door, "/c/a", Accept="text/html")[1]) == stored
    with front_site(settings) as site:
        door = site.request("/api/cram")[1]["url"]
        assert kept_in(ask(door, "/", Accept="text/html")[1]) == stored
        # A damaged file is no reason to show no Cram.
        path.write_text("{")
        assert ask(door, "/", Accept="text/html")[0] == 200


def test_a_cram_that_went_away_says_so_in_its_frame(tmp_path, monkeypatch):
    monkeypatch.setenv("KITTY_CRAM_PORT", str(free_port()))
    with front_site(workspace(tmp_path)) as site:
        status, state = site.request("/api/cram")
        assert (status, state["state"]) == (200, "missing")
        status, body, headers = ask(state["url"], "/c/math151", Accept="text/html")
        assert status == 502 and b'<script src="/_rika/bridge.js" data-away>' in body
        assert headers["Content-Security-Policy"] == f"frame-ancestors {site.server.origin}"
        assert ask(state["url"], "/api/courses")[0] == 502
        state = started(site)
        assert state["state"] == "missing" and "not installed" in state["problem"]
        assert site.request("/api/cram/courses") == (200, {"state": "missing", "courses": []})


def install_cram(folder: Path, log: Path, monkeypatch) -> None:
    program = folder / "cram"
    program.write_text(f"#!/bin/sh\nexec {sys.executable} {SUPPORT} \"$@\"\n")
    program.chmod(program.stat().st_mode | stat.S_IXUSR)
    monkeypatch.setenv("FAKE_CRAM_LOG", str(log))


def started(site) -> dict:
    """Asks for a start as Study does, and waits until it came to something."""
    status, state = site.request("/api/cram/start", {})
    assert status == 200
    deadline = time.monotonic() + 30
    while state["state"] == "starting" and time.monotonic() < deadline:
        time.sleep(0.05)
        state = site.request("/api/cram")[1]
    return state


def entries(log: Path) -> list[dict]:
    return [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []


def test_an_installed_cram_is_started_and_stopped_with_rika(tmp_path, monkeypatch):
    port, log = free_port(), tmp_path / "cram.log"
    monkeypatch.setenv("KITTY_CRAM_PORT", str(port))
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic-key-of-rika")
    # Nix's profile is not on a desktop session's PATH; Cram and its agent are found there all the same.
    profile = tmp_path / "home" / ".nix-profile" / "bin"
    profile.mkdir(parents=True)
    install_cram(profile, log, monkeypatch)
    with front_site(workspace(tmp_path)) as site:
        assert site.request("/api/cram")[1]["state"] == "stopped"
        state = started(site)
        assert (state["state"], state["problem"]) == ("running", None)
        assert b"CRAM" in ask(state["url"], "/", Accept="text/html")[1]
        # A second start keeps the one that runs.
        assert started(site)["state"] == "running"
    [begun, stopped] = entries(log)
    assert begun["argv"] == ["--port", str(port)]
    # It is the user's own app: their home folder and programs, none of rika!'s.
    assert begun["env"]["HOME"] == str(tmp_path / "home")
    assert str(profile) in begun["env"]["PATH"].split(os.pathsep)
    assert not [name for name in begun["env"] if name.startswith("KITTY_") or name.endswith("_API_KEY")]
    # Ctrl-C is the stop Cram drains on.
    assert stopped == {"stopped": "SIGINT"}


def test_a_cram_that_takes_its_time_holds_nothing_else_up(tmp_path, monkeypatch):
    """Study starts it as it opens: what is saved elsewhere meanwhile, and quitting, do not wait for it."""
    monkeypatch.setenv("KITTY_CRAM_PORT", str(free_port()))
    (tmp_path / "home").mkdir()
    program = tmp_path / "bin" / "cram"
    program.write_text(f"#!/bin/sh\nexec {sys.executable} -c 'import time; time.sleep(60)'\n")
    program.chmod(0o755)
    with front_site(workspace(tmp_path)) as site:
        before = time.monotonic()
        assert site.request("/api/cram/start", {})[1]["state"] == "starting"
        assert site.request("/api/cram/start", {})[1]["state"] == "starting"
        settings = site.request("/api/study/timer")[1]["settings"]
        assert site.request("/api/study/settings", {**settings, "sound": not settings["sound"]})[0] == 200
        assert site.request("/api/cram")[1]["state"] == "starting"
        assert time.monotonic() - before < 5
        before = time.monotonic()
    assert time.monotonic() - before < 10


def test_the_users_own_service_runs_cram_when_there_is_one(tmp_path, monkeypatch):
    port, log, pid = free_port(), tmp_path / "cram.log", tmp_path / "pid"
    monkeypatch.setenv("KITTY_CRAM_PORT", str(port))
    install_cram(tmp_path / "bin", log, monkeypatch)
    systemctl = tmp_path / "bin" / "systemctl"
    systemctl.write_text(f"#!/bin/sh\necho \"$@\" >> {tmp_path}/systemctl.log\n"
                         f"case \"$2\" in start) {sys.executable} {SUPPORT} --port {port} >/dev/null 2>&1 & echo $! > {pid};; esac\nexit 0\n")
    systemctl.chmod(0o755)
    try:
        with front_site(workspace(tmp_path)) as site:
            assert started(site)["state"] == "running"
            assert (tmp_path / "systemctl.log").read_text().splitlines()[-1] == "--user start cram.service"
        # rika! did not start this one, so it does not stop it.
        assert [entry for entry in entries(log) if "stopped" in entry] == []
        assert ask(f"http://127.0.0.1:{port}", "/api/version")[0] == 200
    finally:
        os.kill(int(pid.read_text()), signal.SIGTERM)


def test_courses_say_the_exam_and_what_today_still_has(tmp_path, cram):
    cram.courses = [course("later", "PHYS 206", 14), course("none", "Piano"), course("soon", "MATH 151", 1.5),
                    course("past", "Chem", -3), course("topic", "One topic", quick=True), course("broken", "ECEN 214", 20)]
    cram.plans = {"soon": plan(("learn", "Limits", False), ("review", "Cards", False), ("rest", "Rest", False), ("learn", "Vectors", True)),
                  "later": plan(("review", "Cards", True)), "none": plan(), "past": plan(("checkpoint", "Atoms", False))}
    with front_site(workspace(tmp_path)) as site:
        status, answer = site.request("/api/cram/courses")
    assert status == 200 and answer["state"] == "running"
    rows = {row["id"]: row for row in answer["courses"]}
    # The nearest exam first, then the ones without a coming exam; a quick cram is not a course.
    assert [row["id"] for row in answer["courses"]] == ["soon", "later", "broken", "none", "past"]
    assert rows["soon"] == {"id": "soon", "title": "MATH 151", "subject": "MATH 151 in full", "left": 2, "next": "Limits",
                            "exam": {"label": "Final exam", "at": cram.courses[2]["examAt"]}}
    assert rows["later"]["left"] == 0 and rows["later"]["next"] is None
    assert rows["past"]["exam"] is None and rows["past"]["left"] == 1
    # A plan that could not be read is not a finished one.
    assert rows["broken"]["left"] is None


def test_a_later_cram_that_says_a_course_differently_keeps_the_others(tmp_path, cram):
    """Its answers are its own to change: what cannot be read is left out, and nothing fails over it."""
    cram.courses = [course("a", "MATH 151", 3), course("b", "CHEM 117", 4), course("c", "PHYS 206", 5), "d", {"id": "e"},
                    course("f", "ECEN 214", examAt="tomorrow"), {name: value for name, value in course("g", "BIOL 111", 6).items() if name != "subject"}]
    today = plan(("learn", "Limits", False))["days"][0]
    cram.plans = {"a": plan(("learn", "Limits", False)), "b": {"weeks": []}, "c": {"days": [{"day": today["day"]}]},
                  "g": {"days": [{**today, "items": [{"kind": "learn", "done": False}]}]}}
    with front_site(workspace(tmp_path)) as site:
        status, answer = site.request("/api/cram/courses")
    assert status == 200
    assert [(row["id"], row["left"]) for row in answer["courses"]] == [("a", 1), ("b", None), ("c", None), ("g", None)]


def test_a_demo_and_a_workspace_without_study_never_reach_a_cram(tmp_path, monkeypatch, cram):
    with front_site(workspace(tmp_path, modules=())) as site:
        assert site.request("/api/cram")[0] == 403
        assert "frame-src http://127.0.0.1:3210;" in page_policy(site), "no door"
    from kitty.cram_runtime import CramRuntime

    monkeypatch.delenv("KITTY_CRAM_PORT")
    demo = CramRuntime(demo=True)
    assert demo.state() == "missing"
    with pytest.raises(RuntimeError, match="demo"):
        demo.open()
    monkeypatch.setenv("KITTY_CRAM_PORT", str(cram.server_port))
    assert CramRuntime(demo=True).state() == "running"


def test_a_door_for_every_running_rika(tmp_path, cram):
    """The usual port is taken by the rika! that is open: a second one still has a door."""
    with front_site(workspace(tmp_path / "a")) as first, front_site(workspace(tmp_path / "b")) as second:
        doors = {site.request("/api/cram")[1]["url"] for site in (first, second)}
        assert len(doors) == 2
        for site in (first, second):
            door = site.request("/api/cram")[1]["url"]
            assert ask(door, "/", Accept="text/html")[2]["Content-Security-Policy"].endswith(f"frame-ancestors {site.server.origin}")
    assert all(closed(door) for door in doors)


def test_a_server_of_the_tests_leaves_the_owners_study_alone(tmp_path, cram):
    """`conftest.py` says so for every server a test starts. The page's policy names each port its door is at or waits for."""
    with front_site(workspace(tmp_path)) as site:
        door = site.request("/api/cram")[1]["url"]
        assert door in page_policy(site) and ":7358" not in door + page_policy(site)


def test_a_door_that_was_taken_is_at_its_usual_address_once_that_is_free(tmp_path, cram, monkeypatch):
    with socket.socket() as other:
        other.bind(("127.0.0.1", 0))
        other.listen()
        monkeypatch.setenv("KITTY_STUDY_PORT", str(other.getsockname()[1]))
        usual = f"http://127.0.0.1:{other.getsockname()[1]}"
        with front_site(workspace(tmp_path)) as site:
            first = site.request("/api/cram")[1]["url"]
            assert first != usual
            # A page keeps its policy, so one that is open now may show both.
            assert first in page_policy(site) and usual in page_policy(site)
            other.close()
            deadline = time.monotonic() + 20
            while (told := site.request("/api/cram")[1]) and told["url"] != usual and time.monotonic() < deadline:
                time.sleep(0.05)
            assert told == {"state": "running", "url": usual, "problem": None}
            for door in (usual, first):
                status, body, headers = ask(door, "/", Accept="text/html")
                assert status == 200 and b"CRAM" in body
                assert headers["Content-Security-Policy"].endswith(f"frame-ancestors {site.server.origin}")
            # What Cram keeps in its page is one thing at both, and the older of two still does not win.
            for door, kept in ((usual, {"at": 2, "entries": {"a": "new"}}), (first, {"at": 1, "entries": {"a": "old"}})):
                assert ask(door, "/_rika/kept", "PUT", json.dumps(kept).encode(), Origin=door)[0] == 204
            assert kept_in(ask(first, "/", Accept="text/html")[1])["entries"] == {"a": "new"}


def closed(door: str, within: float = 5) -> bool:
    """Whether nothing answers at this door any more, or soon will not."""
    deadline = time.monotonic() + within
    while time.monotonic() < deadline:
        try:
            ask(door, "/_rika/bridge.js")
        except OSError:
            return True
        time.sleep(0.05)
    return False
