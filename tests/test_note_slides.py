"""Slides under a drawing page: a PDF kept beside the page, drawn for the screen, exported with the ink on it."""
from __future__ import annotations

import base64
import io
import time

import pymupdf
import pytest
from PIL import Image

from kitty.core import note_slides, notes

SKY, INK = (102 / 255, 204 / 255, 1), (0, 0, 0)


def deck(*grounds, size=(960, 720)):
    """Made-up slides: a word and a white picture on a ground each."""
    with pymupdf.open() as pdf:
        for i, (ground, words) in enumerate(grounds):
            page = pdf.new_page(width=size[0], height=size[1])
            page.draw_rect(page.rect, color=None, fill=ground)
            page.draw_rect(pymupdf.Rect(100, 300, 400, 600), color=None, fill=(1, 1, 1))
            page.insert_text((100, 200), f"SLIDE {i + 1}", fontsize=80, color=words)
        return pdf.tobytes()


def data(raw):
    return base64.b64encode(raw).decode()


def picture(raw):
    image = Image.open(io.BytesIO(raw))
    image.load()
    return image


@pytest.fixture
def page(workspace):
    book = notes.create_notebook(workspace.conn, "Made up")
    return notes.create_page(workspace.conn, book["id"], "Lecture")


@pytest.fixture
def kept(workspace):
    return note_slides.register(workspace.conn, workspace.settings.data_dir, data(deck((SKY, INK), ((1, 1, 1), INK), ((0, 0, .2), (1, 1, 1)))), "Lecture 1.pdf")


def slide(kept, number=1, **more):
    return {"file": kept["file"], "page": number, "x": 48.0, "y": 58.0, "w": 934.0, "h": 700.0, **more}


def test_a_slide_is_drawn_as_large_as_it_is_asked_for_and_turned_dark(workspace, kept):
    assert kept["pages"] == [[960, 720]] * 3
    draw = lambda *args: picture(note_slides.draw(workspace.conn, workspace.settings.data_dir, kept["file"], *args))
    own, dark = draw(1, 934, False), draw(1, 934, True)
    assert own.size == dark.size == (934, 700)
    assert own.getpixel((900, 20)) == (102, 204, 255) and dark.getpixel((900, 20)) == 0
    # The white picture is black too, and the black words are white.
    assert dark.getpixel((200, 400)) == 0
    assert dark.crop((90, 120, 400, 200)).getextrema()[1] == 255


def test_a_slide_that_is_dark_already_stays_as_it_is(workspace, kept):
    draw = lambda dark: note_slides.draw(workspace.conn, workspace.settings.data_dir, kept["file"], 3, 400, dark)
    assert draw(True) == draw(False)
    assert picture(draw(True)).getpixel((390, 10)) == (0, 0, 51)


def test_far_in_the_parts_fit_together(workspace, kept):
    draw = lambda *args: picture(note_slides.draw(workspace.conn, workspace.settings.data_dir, kept["file"], 1, *args))
    whole, joined = draw(2000, True), Image.new("L", (2000, 1500))
    for left in (0, 1024):
        for top in (0, 1024):
            part = draw(2000, True, (left, top))
            assert part.size == (min(1024, 2000 - left), min(1024, 1500 - top))
            joined.paste(part, (left, top))
    worst = max(abs(a - b) for a, b in zip(whole.tobytes(), joined.tobytes(), strict=True))
    assert worst <= 2, f"a seam of {worst}"
    with pytest.raises(notes.NotesError, match="part"):
        draw(20_000, True)
    assert draw(20_000, True, (10_240, 4096)).size == (1024, 1024)


def test_only_a_pdf_of_a_sensible_size_is_taken(workspace):
    conn, root = workspace.conn, workspace.settings.data_dir
    locked = io.BytesIO()
    with pymupdf.open(stream=deck((SKY, INK)), filetype="pdf") as pdf:
        pdf.save(locked, encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw="secret", owner_pw="secret")
    for raw, says in ((b"<svg/>", "Slides are a PDF"), (b"%PDF-1.7 nothing", "cannot be read"), (locked.getvalue(), "password"), (deck((SKY, INK), size=(5000, 20)), "narrow")):
        with pytest.raises(notes.NotesError, match=says):
            note_slides.register(conn, root, data(raw), "x.pdf")
    with pytest.raises(notes.NotesError, match="MB"):
        note_slides.register(conn, root, "not base64!", "x.pdf")
    assert conn.execute("SELECT COUNT(*) FROM note_attachments").fetchone()[0] == 0
    assert not list(notes.attachment_root(root).iterdir())


def test_a_page_keeps_its_slides_and_refuses_unknown_ones(workspace, page, kept):
    document = {**notes.empty_document(), "slides": [slide(kept), slide(kept, 2, y=806.0, own=True)]}
    notes.save_page(workspace.conn, page["id"], 1, document, "Lecture")
    assert notes.page(workspace.conn, page["id"])["document"]["slides"] == document["slides"]
    for wrong in ({"file": "f" * 32}, {"page": 0}, {"w": 0}, {"own": "yes"}, {"extra": 1}):
        with pytest.raises(notes.NotesError):
            notes.save_page(workspace.conn, page["id"], 2, {**document, "slides": [slide(kept) | wrong]}, "Lecture")
    # Slides take nothing of the room that pictures have.
    assert notes._storage_usage(workspace.conn, notes.attachment_root(workspace.settings.data_dir)) == (0, 0)


def test_a_page_file_brings_its_slides_along(workspace, page, kept):
    conn, root = workspace.conn, workspace.settings.data_dir
    notes.save_page(conn, page["id"], 1, {**notes.empty_document(), "slides": [slide(kept), slide(kept, 2)]}, "Lecture")
    exported = notes.export_page(conn, root, page["id"])
    restored = notes.restore(conn, root, 0, exported)
    files = {item["file"] for item in restored["document"]["slides"]}
    assert len(files) == 1 and files != {kept["file"]}
    assert note_slides.path_of(conn, root, files.pop()).read_bytes() == note_slides.path_of(conn, root, kept["file"]).read_bytes()
    with pytest.raises(notes.NotesError, match="exactly"):
        notes.restore(conn, root, 0, {**exported, "attachments": []})


def test_the_export_is_a_pdf_with_the_ink_on_it(workspace, kept):
    conn, root = workspace.conn, workspace.settings.data_dir
    ink = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800"><path d="M0 60L1200 60L1200 100L0 100Z" fill="#ff0000" fill-opacity="{}"/><path d="M1000 300L1100 300L1100 400L1000 400Z" fill="#00ff00"/></svg>'
    sheet = lambda number, dark, how: {"w": 1200, "h": 800, "ink": ink.format(how), "slides": [{"file": kept["file"], "page": number, "x": 0, "y": 0, "w": 934, "h": 700, "dark": dark}]}
    sources, pages = note_slides.sheets(conn, root, [sheet(1, True, 0.381), sheet(2, False, 0.382)])
    raw = note_slides.export(sources, "#000000", pages)
    with pymupdf.open(stream=raw, filetype="pdf") as pdf:
        assert len(pdf) == 2 and tuple(pdf[0].rect) == (0, 0, 900, 600)
        # A slide in its own colours is still text.
        assert "SLIDE 2" in pdf[1].get_text() and "SLIDE" not in pdf[0].get_text()
        first, second = (picture(pdf[i].get_pixmap(matrix=pymupdf.Matrix(4 / 3, 4 / 3)).tobytes("png")).convert("RGB") for i in (0, 1))
    assert first.getpixel((1050, 350)) == second.getpixel((1050, 350)) == (0, 255, 0)
    assert first.getpixel((800, 500)) == (0, 0, 0) and second.getpixel((800, 500)) == (255, 255, 255)
    # The marker lies on the slide without greying it: light on black, dark on white.
    assert first.getpixel((800, 80))[0] in range(90, 104) and second.getpixel((800, 80)) == pytest.approx((255, 158, 158), abs=4)


def test_a_turned_page_is_drawn_and_exported_the_way_it_is_seen(workspace):
    conn, root = workspace.conn, workspace.settings.data_dir
    with pymupdf.open(stream=deck((SKY, INK)), filetype="pdf") as pdf:
        pdf[0].set_rotation(90)
        kept = note_slides.register(conn, root, data(pdf.tobytes()), "Turned.pdf")
    assert kept["pages"] == [[720, 960]]
    drawn = picture(note_slides.draw(conn, root, kept["file"], 1, 720, False)).convert("RGB")
    assert drawn.size == (720, 960)
    sources, pages = note_slides.sheets(conn, root, [{"w": 720, "h": 960, "ink": "", "slides": [{"file": kept["file"], "page": 1, "x": 0, "y": 0, "w": 720, "h": 960, "dark": False}]}])
    with pymupdf.open(stream=note_slides.export(sources, "#000000", pages), filetype="pdf") as pdf:
        out = picture(pdf[0].get_pixmap(matrix=pymupdf.Matrix(4 / 3, 4 / 3)).tobytes("png")).convert("RGB")
    for at in ((10, 10), (200, 250), (700, 900), (400, 300)):
        assert out.getpixel(at) == drawn.getpixel(at), at


def test_the_server_keeps_draws_and_exports_slides(workspace, page):
    from terminal_support import front_site

    workspace.conn.commit()
    with front_site(workspace.settings) as site:
        # Larger than any other request may be.
        raw = deck((SKY, INK), ((1, 1, 1), INK)) + b"\n%" + b"x" * (16 * 1024 * 1024)
        status, kept = site.request("/api/notes/slides", {"data": data(raw), "name": "Lecture.pdf"})
        assert status == 200, kept
        document = {**notes.empty_document(), "slides": [slide(kept), slide(kept, 2)], "background": "engineering"}
        assert site.request(f"/api/notes/pages/{page['id']}", {"revision": 1, "title": "Lecture", "document": document})[0] == 200
        status, saved = site.request(f"/api/notes/pages/{page['id']}")
        assert status == 200 and saved["document"]["slides"] == document["slides"] and saved["document"]["background"] == "engineering"
        assert site.request(f"/api/notes/pages/{page['id']}", {"revision": 2, "title": "Lecture", "document": {**document, "slides": [slide({"file": "e" * 32})]}})[0] == 400
        status, exported = site.request(f"/api/notes/pages/{page['id']}/export")
        assert status == 200 and [item["name"] for item in exported["attachments"]] == ["Slides.pdf"]
        assert site.request(f"/api/notes/slides/{kept['file']}") == (200, raw)
        status, answer = site.request(f"/api/notes/slides/{kept['file']}/1?width=467&dark=1")
        assert status == 200 and picture(answer).size == (467, 350)
        for wrong in ("9?width=100", "1", "1?width=0", "1?width=100&left=0", "1?width=30000"):
            assert site.request(f"/api/notes/slides/{kept['file']}/{wrong}")[0] in {400, 404}, wrong
        sheet = {"w": 1000, "h": 750, "ink": "", "slides": [{"file": kept["file"], "page": 1, "x": 0, "y": 0, "w": 934, "h": 700, "dark": True}]}
        status, started = site.request("/api/notes/slides/export", {"paper": "#000000", "pages": [sheet]})
        assert status == 200
        for _ in range(100):
            task = site.request(f"/api/tasks/{started['task']['id']}")[1]
            if task["status"] != "running":
                break
            time.sleep(.05)
        status, pdf = site.request(f"/api/notes/slides/export/{task['result']['id']}")
        assert status == 200 and pdf.startswith(b"%PDF-")
        assert site.request(f"/api/notes/slides/export/{task['result']['id']}")[0] == 404
        # Nothing that a page shows is cleaned away; a file nobody shows any more is.
        site.request("/api/notes/preferences", {"revision": 1, "allow_ai": False, "retention_days": 0})
        assert site.request("/api/notes/cleanup", {"confirm": True})[1] == {"removed": 0}
        assert site.request(f"/api/notes/pages/{page['id']}", {"revision": 2, "title": "Lecture", "document": notes.empty_document()})[0] == 200
        assert site.request("/api/notes/cleanup", {"confirm": True})[1] == {"removed": 1}


def test_an_unknown_file_is_not_found(workspace, kept):
    with pytest.raises(notes.NotesError) as missing:
        note_slides.draw(workspace.conn, workspace.settings.data_dir, "a" * 32, 1, 100, True)
    assert missing.value.status == 404
