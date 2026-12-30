"""Which file is a meeting's slides, or none (kitty.core.class_slides): on a made-up home folder only."""
from __future__ import annotations

import io
import os
import shutil
import time
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import pymupdf
import pytest
from test_note_slides import page  # noqa: F401
from test_rika_reach import home  # noqa: F401

from kitty import web_notes
from kitty.core import class_slides, note_slides, notes
from kitty.core.rika import reach
from kitty.web_server import APIError

NOW = time.time()
#: The meeting before was an hour ago.
SINCE = NOW - 3600


def pdf(words="Volumes", pages=1, keywords=""):
    with pymupdf.open() as made:
        for _ in range(pages):
            made.new_page(width=960, height=540).insert_text((60, 120), words, fontsize=40)
        made.set_metadata({"keywords": keywords})
        return made.tobytes()


def pptx(words):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as made:
        made.writestr("ppt/slides/slide1.xml", f"<p:sld><a:t>{words[:4]}</a:t><a:t>{words[4:]}</a:t></p:sld>")
    return stream.getvalue()


@pytest.fixture
def put(home, monkeypatch):  # noqa: F811
    monkeypatch.setattr(class_slides, "_folders", {})
    monkeypatch.setattr(note_slides, "_offered", type(note_slides._offered)())

    def write(where, data=None, *, ago=600):
        path = home / where
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(pdf() if data is None else data)
        os.utime(path, (NOW - ago,) * 2)
        return path
    return write


@pytest.fixture
def chosen(workspace, home, monkeypatch):  # noqa: F811
    """The name of the file that is taken for the course, or None."""
    from terminal_support import RIKA_SERVER
    if not RIKA_SERVER.is_file():
        pytest.skip("rika-server is not built")
    monkeypatch.setattr("kitty.web_server.rika_server", lambda: RIKA_SERVER)
    reach.allow(workspace.settings, True)

    def choose(course="MATH 152", since=SINCE):
        class_slides._folders.clear()
        found = class_slides.newest(workspace.settings, course, since)
        return found.name if found else None
    return choose


def test_the_newest_file_since_the_last_meeting_in_the_courses_folder(put, chosen):
    put("university/Spring 2027/MATH 152/6.1 Areas.pdf", ago=7200)
    assert chosen() is None, "it was there at the last meeting"
    put("university/Spring 2027/MATH 152/slides/6.2 Volumes.pdf", ago=900)
    put("university/Spring 2027/MATH 152/6.3 Shells.pdf", ago=1800)
    put("university/Spring 2027/PHYS 206/Forces.pdf", ago=60)
    put("university/Spring 2027/MATH 1520/Other.pdf", ago=60)
    assert chosen() == "6.2 Volumes.pdf"
    assert chosen("PHYS 206") == "Forces.pdf"
    assert chosen("CSCE 222") is None


def test_what_is_no_lecture_is_left(put, chosen):
    for name in ("MATH 152 syllabus.pdf", "HW3.pdf", "homework_4.pdf", "Exam 1 review key.pdf", "notes.txt", "6.2.pdf.part", ".hidden.pdf"):
        put(f"school/math152/{name}")
    put("school/math152/MATH 152, Jan 26.pdf", pdf(keywords="rika!"))
    put("school/math152/Calculus, the book.pdf", pdf(pages=class_slides.MOST + 1))
    assert chosen() is None


def test_a_file_that_cannot_be_read_yet_lets_no_older_one_through(put, chosen):
    put("school/math152/6.2.pdf", ago=900)
    put("school/math152/6.3.pdf", b"%PDF-1.7 half of it", ago=60)
    assert chosen() is None


def test_a_download_has_to_name_the_course(put, chosen):
    put("Downloads/Lecture 5.pdf", pdf("Limits"), ago=300)
    assert chosen() is None
    put("Downloads/lecture-5.pdf", pdf("MATH 152 Section 6.2"), ago=400)
    assert chosen() == "lecture-5.pdf", "its first page does"
    put("Downloads/PHYS 206 and MATH 152.pdf", ago=100)
    put("Downloads/week2.pdf", pdf("PHYS 206, for those who took MATH 152"), ago=50)
    assert chosen() == "lecture-5.pdf", "two courses are none"
    put("Downloads/math152_6.2.pdf", ago=30)
    put("Downloads/old/MATH 152.pdf", ago=10)
    assert chosen() == "math152_6.2.pdf"


def test_powerpoint_only_where_it_can_be_turned_into_a_pdf(put, chosen, monkeypatch):
    put("Downloads/week 2.pptx", pptx("MATH 152: volumes"), ago=300)
    monkeypatch.setattr(class_slides, "_office", lambda: None)
    assert chosen() is None
    monkeypatch.setattr(class_slides, "_office", lambda: "/usr/bin/soffice")
    assert chosen() == "week 2.pptx"


def test_nothing_is_looked_at_unless_he_allows_it(workspace, put, chosen):
    put("Downloads/MATH 152.pdf")
    reach.allow(workspace.settings, False)
    assert chosen() is None
    reach.allow(workspace.settings, True)
    link = put("Downloads/.ssh/MATH 152 slides.pdf", ago=20)
    (link.parents[1] / "MATH 152 new.pdf").symlink_to(link)
    assert chosen() == "MATH 152.pdf", "a link into a locked folder"


def _ask(workspace, **query):
    app = SimpleNamespace(settings=workspace.settings)
    query = {"course": "MATH 152", "since": datetime.fromtimestamp(SINCE, timezone.utc).isoformat(), **query}
    for _ in range(100):
        if found := web_notes.get(app, workspace.conn, "/api/notes/slides/class", query):
            return found
        time.sleep(.02)
    return {}


def test_they_are_shown_before_they_are_kept_and_kept_with_the_first_stroke(workspace, page, put, chosen):  # noqa: F811
    conn, root = workspace.conn, workspace.settings.data_dir
    path = put("Downloads/MATH 152.pdf", pdf(pages=3))
    found = _ask(workspace)
    assert found == _ask(workspace) and found["pages"] == [[960, 540]] * 3
    assert note_slides.draw(conn, root, found["file"], 2, 400, True).startswith(b"\x89PNG")
    assert not list(notes.attachment_root(root).iterdir()) and not conn.execute("SELECT 1 FROM note_attachments").fetchall()
    slide = {"file": found["file"], "page": 1, "x": 84.0, "y": 58.0, "w": 900.0, "h": 506.0}
    with pytest.raises(notes.NotesError):
        notes.save_page(conn, page["id"], 1, {**notes.empty_document(), "slides": [slide]}, "Lecture")
    keep = lambda file: web_notes.post(SimpleNamespace(settings=workspace.settings), conn, "/api/notes/slides/keep", {"file": file})
    assert keep(found["file"]) == keep(found["file"]) == {"file": found["file"]}
    notes.save_page(conn, page["id"], 1, {**notes.empty_document(), "slides": [slide]}, "Lecture")
    assert note_slides.path_of(conn, root, found["file"]).read_bytes() == path.read_bytes()
    with pytest.raises(APIError):
        keep("0" * 32)


def test_a_pdf_attached_to_the_meeting_comes_first(workspace, put, chosen, monkeypatch):
    put("Downloads/MATH 152.pdf")
    fetched = []
    monkeypatch.setattr(class_slides, "_fetch", lambda url: fetched.append(url) or pdf(pages=2))
    assert len(_ask(workspace, attachment="https://example.edu/6.2.pdf")["pages"]) == 2
    _ask(workspace, attachment="https://example.edu/6.2.pdf")
    assert fetched == ["https://example.edu/6.2.pdf"], "it is asked for once"
    for url in ("http://127.0.0.1/x.pdf", "https://localhost/x.pdf"):
        with pytest.raises(notes.NotesError):
            class_slides.__dict__["_public"](url)


@pytest.mark.skipif(not shutil.which("soffice"), reason="LibreOffice is not installed")
def test_libreoffice_turns_a_presentation_into_slides(tmp_path):
    source = tmp_path / "Made up.fodp"
    source.write_text("""<?xml version="1.0"?><office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"
 office:version="1.3" office:mimetype="application/vnd.oasis.opendocument.presentation"><office:body><office:presentation><draw:page draw:name="a"/><draw:page draw:name="b"/></office:presentation></office:body></office:document>""")
    assert len(note_slides.sizes(class_slides._converted(Path(source)))) == 2
