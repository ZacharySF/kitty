"""The search over this computer (server/src/computer): what it lists, who may ask it, and what opening one starts."""
from __future__ import annotations

import time
from pathlib import Path

import pytest
from terminal_support import front_site, make_root

from kitty import web_auth


def _program(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    path.chmod(0o755)


@pytest.fixture
def computer(tmp_path, monkeypatch):
    """rika-server for a person whose home, programs and desktop are made up; `ran()` is how it last started something."""
    home, programs, apps = tmp_path / "home", tmp_path / "bin", tmp_path / "share" / "applications"
    for name in ("school/BIOL 201/Syllabus.pdf", "school/BIOL 201/notes/week 1.txt", "tools/setup.sh", ".cache/Syllabus old.pdf"):
        (home / name).parent.mkdir(parents=True, exist_ok=True)
        (home / name).write_text("x")
    (tmp_path / "outside.pdf").write_text("x")
    # The desktop's own starter, which here only writes down what it was asked for.
    _program(programs / "systemd-run", f'#!/bin/sh\nprintf "%s\\n" "$@" > "{tmp_path}/ran.new"\nmv "{tmp_path}/ran.new" "{tmp_path}/ran"\n')
    for name in ("xdg-open", "zither"):
        _program(programs / name, "#!/bin/sh\n")
    apps.mkdir(parents=True)
    (apps / "org.zither.desktop").write_text("[Desktop Entry]\nType=Application\nName=Zither Studio\nExec=zither --new %U\n")
    (apps / "gone.desktop").write_text("[Desktop Entry]\nType=Application\nName=Zither Gone\nExec=x\nNoDisplay=true\n")
    monkeypatch.setenv("PATH", f"{programs}:/usr/bin:/bin:/run/current-system/sw/bin")
    settings = make_root(tmp_path, ())
    with front_site(settings, {"HOME": str(home), "XDG_DATA_HOME": str(tmp_path / "share"), "XDG_DATA_DIRS": str(tmp_path / "none")}) as front:

        def ran() -> list[str]:
            for _ in range(100):
                if (tmp_path / "ran").is_file():
                    lines = (tmp_path / "ran").read_text().splitlines()
                    (tmp_path / "ran").unlink()
                    return lines[lines.index("--") + 1:]
                time.sleep(0.05)
            raise AssertionError("nothing was started")

        yield front, home, programs, ran


def _hits(front, words: str) -> list[dict]:
    status, answer = front.request(f"/api/computer?q={words}")
    assert status == 200, answer
    return answer["hits"]


def test_files_folders_and_programs_are_found_by_name_and_opened(computer):
    front, home, programs, ran = computer
    assert front.request("/api/computer") == (200, {"hits": []})
    assert _hits(front, "syllabus") == [
        {"kind": "file", "name": "Syllabus.pdf", "place": "~/school/BIOL 201", "open": f"file:{home}/school/BIOL 201/Syllabus.pdf"}]
    assert [(hit["kind"], hit["name"], hit["place"]) for hit in _hits(front, "biol%20201")] == [("folder", "BIOL 201", "~/school")]
    assert _hits(front, "zither") == [{"kind": "program", "name": "Zither Studio", "place": "", "open": "program:org.zither.desktop"}]
    assert front.request("/api/computer/open", {"open": f"file:{home}/school/BIOL 201/Syllabus.pdf"}) == (200, {"opened": "Syllabus.pdf"})
    assert ran() == [f"{programs}/xdg-open", f"{home}/school/BIOL 201/Syllabus.pdf"]
    assert front.request("/api/computer/open", {"open": "program:org.zither.desktop"}) == (200, {"opened": "Zither Studio"})
    assert ran() == [f"{programs}/zither", "--new"]
    # What would run is shown in its folder.
    assert front.request("/api/computer/open", {"open": f"file:{home}/tools/setup.sh"})[0] == 200
    assert ran() == [f"{programs}/xdg-open", f"{home}/tools"]


def test_only_this_window_asks_and_only_for_what_can_be_found(computer):
    front, home, _programs, _ran = computer
    for path, body in (("/api/computer?q=syllabus", None), ("/api/computer/open", {"open": "program:org.zither.desktop"})):
        assert front.request(path, body, {web_auth.HEADER: None})[0] in {401, 403}
    assert front.request("/api/computer/open", {"open": "program:org.zither.desktop"}, {"X-Kitty-Request": None})[0] == 403
    for what in (f"file:{home.parent}/outside.pdf", f"file:{home}/../outside.pdf", "file:school", "/etc/passwd", "file:/etc/passwd", 3):
        assert front.request("/api/computer/open", {"open": what})[0] == 400, what
    assert front.request("/api/computer/open", {"open": "program:org.zither.desktop", "with": "x"})[0] == 400
    for what in (f"file:{home}/school/gone.pdf", "program:gone.desktop", "program:../org.zither.desktop"):
        assert front.request("/api/computer/open", {"open": what}) == (409, {"error": "It isn't there any more"}), what
    assert front.request("/api/computer?q=a&limit=5")[0] == 400
    assert front.request(f"/api/computer?q={'a' * 201}")[0] == 400


def test_the_demo_lists_nothing_of_this_computer(tmp_path, monkeypatch):
    (tmp_path / "home").mkdir()
    (tmp_path / "home" / "Syllabus.pdf").write_text("x")
    settings = make_root(tmp_path, ())
    with front_site(settings, {"HOME": str(tmp_path / "home")}, args=("--demo",)) as front:
        assert _hits(front, "syllabus") == []
        assert front.request("/api/computer/open", {"open": f"file:{tmp_path}/home/Syllabus.pdf"})[0] == 409
