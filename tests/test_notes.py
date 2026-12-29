"""Consumer regressions for local canvas persistence, references, and conflicts."""
from __future__ import annotations

import base64
import copy
import io
import json
import threading
import uuid
from datetime import datetime
from types import SimpleNamespace

import pytest
from PIL import Image, PngImagePlugin
from pypdf import PdfWriter

from kitty import web_notes
from kitty.core import blocks, notes
from kitty.core.builds import store as build_store
from kitty.web_server import APIError
from kitty.web_tasks import TaskRunner


def element(kind="pen", eid="stroke", **changes):
    value = {"id": eid, "kind": kind, "layer": "default", "x": -150, "y": 40, "w": 100, "h": 50, "color": "#344054", "fill": "none", "width": 4}
    if kind in {"pen", "highlighter", "line", "arrow", "connector"}:
        value["points"] = [[0, 0, .15], [100, 50, .9]]
    if kind in {"text", "sticky"}:
        value.update(text="Remember mitochondria & ATP", fontSize=20)
    value.update(changes)
    return value


def document(*elements):
    value = notes.empty_document()
    value["elements"] = list(elements)
    return value


def image_data():
    stream = io.BytesIO()
    metadata = PngImagePlugin.PngInfo()
    metadata.add_text("private", "Should not be retained")
    Image.new("RGB", (40, 20), "#abc123").save(stream, format="PNG", pnginfo=metadata)
    return base64.b64encode(stream.getvalue()).decode()


@pytest.fixture
def page(workspace):
    notebook = notes.create_notebook(workspace.conn, "Biology", "Life sciences", "Research")
    return notes.create_page(workspace.conn, notebook["id"], "Cell energy")


@pytest.fixture
def front(workspace):
    """rika-server, which answers the Notes routes (tests/test_notes_parity.py compares it with this
    core): a call returns the answer and raises APIError for any other status."""
    from terminal_support import front_site

    workspace.conn.commit()
    with front_site(workspace.settings) as site:
        def call(path, body=None):
            status, answer = site.request(path, body)
            if status != 200:
                raise APIError(status, answer["error"] if isinstance(answer, dict) else "")
            return answer
        yield call


def test_reload_preserves_pressure_layers_groups_text_and_geometry(workspace, page):
    conn = workspace.conn
    doc = document(element(group="group1"), element("sticky", "sticky", group="group1"), element("arrow", "arrow"), element("rect", "rect"), element("ellipse", "ellipse"), element("connector", "connection", **{"from": "sticky", "to": "rect"}))
    doc["layers"].append({"id": "ref", "name": "References", "visible": False, "locked": True})
    doc["grid"], doc["snap"] = False, True
    assert notes.save_page(conn, page["id"], 1, doc, "Energy flow") == {"revision": 2}
    loaded = notes.page(conn, page["id"])
    assert loaded["document"] == notes.normalize(doc)
    assert loaded["title"] == "Energy flow"
    assert loaded["document"]["elements"][0]["points"][1][2] == .9
    assert datetime.fromisoformat(loaded["updated_at"]).tzinfo is not None
    assert loaded["search_text"] == "\nRemember mitochondria & ATP\n\n\n\n"


def test_stale_tab_cannot_overwrite_or_delete_page(workspace, page):
    conn = workspace.conn
    first = document(element("text", "first", text="First tab"))
    notes.save_page(conn, page["id"], 1, first, "First")
    with pytest.raises(notes.NotesError) as conflict:
        notes.save_page(conn, page["id"], 1, document(element("text", "stale", text="Second tab")), "Stale")
    assert conflict.value.status == 409
    with pytest.raises(notes.NotesError) as deletion:
        notes.delete_page(conn, page["id"], 1)
    assert deletion.value.status == 409
    assert notes.page(conn, page["id"])["document"] == notes.normalize(first)


def test_viewport_and_content_versions_do_not_invalidate_each_other(workspace, page):
    conn = workspace.conn
    viewport = {"x": -3000, "y": 650, "zoom": .25}
    notes.save_viewport(conn, page["id"], 1, viewport)
    assert notes.save_page(conn, page["id"], 1, document(element()), "Drawn") == {"revision": 2}
    loaded = notes.page(conn, page["id"])
    assert loaded["viewport"] == viewport
    assert loaded["viewport_revision"] == 2
    notes.save_viewport(conn, page["id"], 2, {"x": 20, "y": 30, "zoom": 4})
    assert notes.page(conn, page["id"])["revision"] == 2
    with pytest.raises(notes.NotesError) as conflict:
        notes.save_viewport(conn, page["id"], 1, viewport)
    assert conflict.value.status == 409


@pytest.mark.parametrize("changes", [{"x": float("nan")}, {"x": float("inf")}, {"width": 0}, {"w": -1}, {"color": "url(javascript:alert(1))"}, {"kind": "script"}, {"layer": []}, {"id": "../../file"}, {"points": [[0, 0, 2]]}, {"points": [[1, 2]]}, {"onclick": "alert(1)"}])
def test_invalid_canvas_values_are_rejected_atomically(workspace, page, changes):
    with pytest.raises(notes.NotesError):
        notes.save_page(workspace.conn, page["id"], 1, document(element(**changes)), "Invalid")
    loaded = notes.page(workspace.conn, page["id"])
    assert loaded["revision"] == 1
    assert loaded["document"]["elements"] == []


#: Three samples as web/src/lib/ink/samples.ts packs them.
PACKED = "AWQDANIGZACsAscB5gSaA2YoAAACOwABAAAQAQ=="


def test_a_packed_stroke_is_kept_as_it_is_and_nothing_else_is_taken_for_one(workspace, page):
    conn = workspace.conn
    stroke = element(ink=PACKED, nib="pencil")
    del stroke["points"]
    assert notes.packed(PACKED) == 3
    notes.save_page(conn, page["id"], 1, document(stroke), "Written")
    assert notes.page(conn, page["id"])["document"]["elements"] == [stroke]
    marker = {**stroke, "kind": "highlighter"}
    del marker["nib"]
    assert notes.normalize(document(marker))["elements"] == [marker]
    for changes in ({"ink": ""}, {"ink": PACKED[:-4]}, {"ink": PACKED + "AAAA"}, {"ink": "not base64"}, {"ink": 3}, {"ink": None}, {"ink": "Ag" + PACKED[2:]},
                    {"nib": "quill"}, {"nib": []}, {"kind": "highlighter"}):
        with pytest.raises(notes.NotesError):
            notes.normalize(document({**stroke, **changes}))


def test_a_stroke_keeps_when_it_was_written(workspace, page):
    stroke = element(at=1_798_438_155_263)
    notes.save_page(workspace.conn, page["id"], 1, document(stroke), "Written")
    assert notes.page(workspace.conn, page["id"])["document"]["elements"] == [stroke]
    for at in (0, -1, 1.5, True, "1798438155263", None, 2**53):
        with pytest.raises(notes.NotesError):
            notes.normalize(document(element(at=at)))
    with pytest.raises(notes.NotesError):
        notes.normalize(document(element(kind="rect", at=1_798_438_155_263)))


def test_a_recording_grows_by_whole_pages_and_goes_with_its_page(workspace, front):
    call, root = front, workspace.settings.data_dir / "notes-sounds"
    book = call("/api/notes/notebooks", {"title": "Notes"})["id"]
    first, second = (call("/api/notes/pages", {"notebook_id": book, "title": title})["id"] for title in ("Lecture", "Its second page"))
    part = lambda text: base64.b64encode(b"OggS" + text).decode()
    add = lambda offset, at, text, bars: call(f"/api/notes/pages/{first}/sound", {"started": 10_000, "offset": offset, "data": part(text), "at": at, "bars": bars})
    listed = lambda page, start, end: [(sound["started"], sound["long"], sound["bars"]) for sound in call(f"/api/notes/sounds?page={page}&from={start}&to={end}")["sounds"]]
    assert add(0, 0, b"one", [3, 200]) == {"size": 7}
    assert add(7, 2, b"two", [9]) == {"size": 14}
    # Its answer got lost: the same again is not written twice.
    assert add(7, 2, b"two", [9]) == {"size": 14}
    with pytest.raises(APIError) as refused:
        add(3, 1, b"other", [1])
    assert refused.value.status == 409
    assert listed(first, 0, 0) == [(10_000, 750, [3, 200, 9])]
    # What was written on another page while it ran hears it, too; what was written later does not.
    assert listed(second, 10_500, 99_000) == [(10_000, 750, [3, 200, 9])]
    assert listed(second, 11_000, 99_000) == []
    file, = root.glob("*/*.ogg")
    assert file.read_bytes() == b"OggSoneOggStwo" and file.stat().st_mode & 0o777 == 0o600
    for body in ({"started": 0, "offset": 0, "data": part(b"x"), "at": 0, "bars": []}, {"started": 5, "offset": 0, "data": base64.b64encode(b"RIFF").decode(), "at": 0, "bars": []},
                 {"started": 5, "offset": 0, "data": part(b"x"), "at": 0, "bars": [256]}, {"started": 5, "offset": 0, "data": part(b"x")}):
        with pytest.raises(APIError):
            call(f"/api/notes/pages/{first}/sound", body)
    # In Trash it waits with its page; it goes when the page is gone for good.
    call("/api/notes/trash", {"items": [{"kind": "page", "id": first}]})
    assert notes.sweep_sounds(workspace.conn, workspace.settings.data_dir) == 0 and file.exists()
    assert listed(second, 10_500, 99_000) == []
    from kitty.core.blocks import history
    history.compact(workspace.conn, days=-1)
    assert notes.sweep_sounds(workspace.conn, workspace.settings.data_dir) == 1 and list(root.iterdir()) == []


def test_a_class_has_one_formula_sheet_read_off_its_pages(workspace, front):
    call = front
    physics = call("/api/study/subjects", {"action": "save", "name": "PHYS 206", "color": "#4c9be8"})["item"]["id"]
    book = call("/api/notes/notebooks", {"title": "Notes"})["id"]
    first, second, loose = (call("/api/notes/pages", {"notebook_id": book, "title": title, "subject_id": subject})["id"]
                            for title, subject in (("Forces", physics), ("Energy", physics), ("Loose", None)))
    stroke = lambda name, x, **more: element(eid=name, x=x, y=20, w=10, h=10, **more)
    box = lambda name, at, **more: {**element("box", name, x=0, y=0, w=100, h=50, at=at, **more)}
    call(f"/api/notes/pages/{first}", {"revision": 1, "title": "Forces", "document": document(stroke("in", 20), stroke("out", 400), box("b1", 2000))})
    hidden = document(stroke("e", 30), box("b2", 1000), box("b3", 500, layer="away"))
    hidden["layers"].append({"id": "away", "name": "Away", "visible": False, "locked": False})
    call(f"/api/notes/pages/{second}", {"revision": 1, "title": "Energy", "document": hidden})
    call(f"/api/notes/pages/{loose}", {"revision": 1, "title": "Loose", "document": document(box("b4", 100))})
    seen = lambda subject: [(item["page"], item["box"]["id"], [held["id"] for held in item["elements"]]) for item in call(f"/api/notes/formulas?subject_id={subject}")["boxes"]]
    assert seen(physics) == [(second, "b2", ["e"]), (first, "b1", ["in"])]
    assert seen("none") == [(loose, "b4", [])]
    # Taken off from the sheet and put back; the page counts on, so a window that has it open reads it again.
    assert call(f"/api/notes/pages/{first}/box", {"id": "b1", "kept": False}) == {"ok": True}
    assert seen(physics) == [(second, "b2", ["e"])]
    page = call(f"/api/notes/pages/{first}")
    assert page["revision"] == 3 and [item["id"] for item in page["document"]["elements"]] == ["in", "out"]
    call(f"/api/notes/pages/{first}/box", {"id": "b1", "kept": True})
    assert seen(physics) == [(second, "b2", ["e"]), (first, "b1", ["in"])]
    call("/api/notes/trash", {"items": [{"kind": "page", "id": second}]})
    assert seen(physics) == [(first, "b1", ["in"])]
    for path, body in ((f"/api/notes/pages/{first}/box", {"id": "in", "kept": False}), (f"/api/notes/pages/{first}/box", {"id": "b1"}), ("/api/notes/formulas", None), ("/api/notes/formulas?subject_id=x", None)):
        with pytest.raises(APIError):
            call(path, body)


def test_what_was_written_over_the_screen_becomes_one_page_with_its_picture(workspace, front):
    # A stroke as desktop/src/sheet/keep.rs hands it over.
    ink = "AWQJAKwCAAAAAAAAAKAftSAAAAAAAAAAAACABIAE/gMABAAFGAABOwAHAAAQAQIBAgECAQ=="
    stroke = lambda at, **more: {"id": f"sheet-{at}", "kind": "pen", "nib": "even", "layer": "default", "x": 300.5, "y": 220, "w": 12, "h": 6, "color": "#ff6b5e", "fill": "none", "width": 3, "at": at, "ink": ink, **more}
    at = 1798000000000
    sheet = {"at": at, "title": " Lecture 4.pdf ", "width": 1536, "height": 960, "strokes": [stroke(at), stroke(at + 900)], "picture": image_data()}
    page = front("/api/notes/sheet", sheet)
    when = datetime.fromtimestamp(at / 1000)
    assert page["title"] == f"Lecture 4.pdf, {when:%b} {when.day}, {when.hour % 12 or 12}:{when:%M} {when:%p}"
    screen, *strokes = page["document"]["elements"]
    assert (screen["kind"], screen["layer"], screen["w"], screen["h"]) == ("image", "screen", 1536, 960)
    # Nothing he writes, moves or rubs out there touches the picture.
    assert [(layer["id"], layer["locked"]) for layer in page["document"]["layers"]] == [("screen", True), ("default", False)]
    assert [(item["at"], item["ink"], item["nib"]) for item in strokes] == [(at, ink, "even"), (at + 900, ink, "even")]
    kept = workspace.settings.root / "data" / "notes-attachments" / f"{screen['attachment']}.png"
    assert kept.read_bytes() == base64.b64decode(sheet["picture"]) and kept.stat().st_mode & 0o777 == 0o600
    assert notes.attachment_bytes(workspace.conn, workspace.settings.root / "data", screen["attachment"]) == kept.read_bytes()
    # Handed over again it is the page there is; the next one goes into the same notebook, and without a picture it is only the strokes.
    assert front("/api/notes/sheet", sheet)["id"] == page["id"]
    for refused in (None, base64.b64encode(b"no picture").decode()):
        at += 60_000
        other = front("/api/notes/sheet", {**sheet, "at": at, "title": "", "strokes": [stroke(at)], "picture": refused})
        assert other["notebook_id"] == page["notebook_id"] and [item["kind"] for item in other["document"]["elements"]] == ["pen"]
        assert other["title"].count(",") == 1
    assert len(list(kept.parent.iterdir())) == 1
    for bad in ({"strokes": []}, {"at": 0}, {"picture": 7}, {"width": 0}, {"strokes": [stroke(at, ink="?")], "at": at + 5}, {"more": 1}):
        with pytest.raises(APIError) as refused:
            front("/api/notes/sheet", {**sheet, **bad})
        assert refused.value.status == 400
    assert len(list(kept.parent.iterdir())) == 1, "a refused sheet leaves no picture behind"


def test_a_pen_check_is_kept_as_one_file_of_the_workspace(workspace, front):
    kept = workspace.settings.root / "data" / "pen-check.json"
    for rate in (133, 240):
        assert front("/api/notes/pen", {"check": {"report": {"rate": rate}}}) == {"file": "data/pen-check.json"}
        assert json.loads(kept.read_text()) == {"report": {"rate": rate}}
    for body in ({"check": [1]}, {}, {"check": {}, "more": 1}, {"check": {"samples": "x" * (4 * 1024 * 1024)}}):
        with pytest.raises(APIError) as refused:
            front("/api/notes/pen", body)
        assert refused.value.status == 400
    assert json.loads(kept.read_text())["report"]["rate"] == 240


def test_page_limits_and_missing_reference_are_rejected(workspace, page, monkeypatch):
    with pytest.raises(notes.NotesError, match="10000"):
        notes.normalize(document(*(element(eid=f"e{i}") for i in range(10001))))
    with pytest.raises(notes.NotesError, match="100000"):
        notes.normalize(document(*(element(eid=f"e{i}", points=[[0, 0, .5]] * 20000) for i in range(6))))
    with pytest.raises(notes.NotesError, match="unregistered"):
        notes.save_page(workspace.conn, page["id"], 1, document(element("image", attachment="unregistered")), "Image")
    with pytest.raises(notes.NotesError, match="endpoints"):
        notes.normalize(document(element("connector", **{"from": "gone", "to": "missing"})))
    monkeypatch.setattr(notes, "MAX_DOCUMENT_BYTES", 50)
    with pytest.raises(notes.NotesError, match="8 MiB"):
        notes.normalize(notes.empty_document())


def test_plain_text_search_and_literal_wildcards(workspace, page):
    notes.save_page(workspace.conn, page["id"], 1, document(element("text", text="ATP 100% concentration")), "Cells")
    assert [p["id"] for p in notes.listing(workspace.conn, "ATP")["pages"]] == [page["id"]]
    assert notes.listing(workspace.conn, "Life sciences")["pages"]
    assert notes.listing(workspace.conn, "Research")["pages"]
    assert notes.listing(workspace.conn, "100%")["pages"]
    assert notes.listing(workspace.conn, "_")["pages"] == []
    assert notes.listing(workspace.conn)["preferences"]["allow_ai"] is False


def test_registered_rasters_strip_metadata_and_never_expose_paths(workspace, front):
    registered = notes.register(workspace.conn, workspace.settings.data_dir, image_data(), "Reference.png")
    assert len(registered) == 1
    assert "filepath" not in registered[0]
    data = notes.attachment_bytes(workspace.conn, workspace.settings.data_dir, registered[0]["id"])
    with Image.open(io.BytesIO(data)) as image:
        assert image.size == (40, 20)
        assert "private" not in image.info
    assert front(registered[0]["url"]) == data
    with pytest.raises(APIError) as outside:
        front("/api/notes/attachments/../../secret")
    assert outside.value.status in {400, 404}


def test_pdf_is_rasterized_without_serving_scripts_or_original_bytes(workspace):
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=100)
    writer.add_js("app.alert('must never execute')")
    stream = io.BytesIO()
    writer.write(stream)
    registered = notes.register(workspace.conn, workspace.settings.data_dir, base64.b64encode(stream.getvalue()).decode(), "Lecture.pdf")
    data = notes.attachment_bytes(workspace.conn, workspace.settings.data_dir, registered[0]["id"])
    assert data.startswith(b"\x89PNG\r\n\x1a\n")
    assert b"app.alert" not in data
    assert not data.startswith(b"%PDF-")


def test_script_svg_and_oversize_storage_cannot_register(workspace, monkeypatch):
    with pytest.raises(notes.NotesError):
        notes.register(workspace.conn, workspace.settings.data_dir, base64.b64encode(b"<svg onload='alert(1)'/>").decode(), "bad.svg")
    monkeypatch.setattr(notes, "MAX_STORAGE_BYTES", 1)
    with pytest.raises(notes.NotesError, match="1 GiB"):
        notes.register(workspace.conn, workspace.settings.data_dir, image_data(), "too-big.png")
    assert workspace.conn.execute("SELECT COUNT(*) FROM note_attachments").fetchone()[0] == 0
    assert list((workspace.settings.data_dir / "notes-attachments").iterdir()) == []


def test_portable_restore_retains_all_content_viewport_and_notebook_links(workspace, page):
    conn, root = workspace.conn, workspace.settings.data_dir
    reference = notes.register(conn, root, image_data(), "Diagram")[0]
    doc = document(element("image", "image", attachment=reference["id"]), element("sticky", "sticky"), element("pen", "pen", group="g"), element("arrow", "arrow", group="g"))
    doc["snap"] = True
    notes.save_page(conn, page["id"], 1, doc, "Portable page")
    notes.save_viewport(conn, page["id"], 1, {"x": -920, "y": 311, "zoom": 2.25})
    exported = notes.export_page(conn, root, page["id"])
    restored = notes.restore(conn, root, 0, exported)
    assert restored["id"] != page["id"]
    assert restored["title"] == "Portable page"
    assert restored["viewport"] == exported["viewport"]
    new_reference = restored["document"]["elements"][0]["attachment"]
    assert new_reference != reference["id"]
    expected = copy.deepcopy(notes.normalize(doc))
    expected["elements"][0]["attachment"] = new_reference
    assert restored["document"] == expected
    notebook = conn.execute("SELECT title,subject,project FROM note_notebooks WHERE id=?", (restored["notebook_id"],)).fetchone()
    assert dict(notebook) == exported["notebook"]
    assert restored["notebook_id"] != page["notebook_id"]
    with Image.open(io.BytesIO(notes.attachment_bytes(conn, root, new_reference))) as image:
        assert image.size == (40, 20)


def test_restore_missing_reference_is_atomic(workspace, page):
    exported = {"format": "kitty-notes", "version": 1, "title": "Bad backup", "notebook": {"title": "Should not exist", "subject": "", "project": ""}, "document": document(element("image", attachment="missing")), "viewport": {"x": 0, "y": 0, "zoom": 1}, "attachments": []}
    before = workspace.conn.execute("SELECT COUNT(*) FROM note_notebooks").fetchone()[0]
    with pytest.raises(notes.NotesError, match="exactly"):
        notes.restore(workspace.conn, workspace.settings.data_dir, 0, exported)
    assert workspace.conn.execute("SELECT COUNT(*) FROM note_notebooks").fetchone()[0] == before
    assert len(notes.listing(workspace.conn)["pages"]) == 1


def test_retention_only_removes_unused_references_and_rejects_stale_privacy(workspace, page):
    conn, root = workspace.conn, workspace.settings.data_dir
    keep = notes.register(conn, root, image_data(), "Keep")[0]
    discard = notes.register(conn, root, image_data(), "Discard")[0]
    notes.save_page(conn, page["id"], 1, document(element("image", attachment=keep["id"])), "Referenced")
    assert notes.preferences(conn, workspace.settings.root, 1, False, 0)["revision"] == 2
    with pytest.raises(notes.NotesError) as conflict:
        notes.preferences(conn, workspace.settings.root, 1, True, 30)
    assert conflict.value.status == 409
    assert notes.cleanup(conn, workspace.settings.root, root) == {"removed": 1}
    assert notes.attachment_bytes(conn, root, keep["id"])
    with pytest.raises(notes.NotesError):
        notes.attachment_bytes(conn, root, discard["id"])
    assert notes.page(conn, page["id"])["document"]["elements"]


def test_a_picture_on_home_outlives_the_cleanup(workspace):
    """Home's boards are in the build file, not in the database, so the cleanup looks there too."""
    conn, settings = workspace.conn, workspace.settings
    shown, unused = (notes.register(conn, settings.data_dir, image_data(), name)[0]["id"] for name in ("On home", "Unused"))
    build_store.edit(settings.root, lambda build: build_store.section(build, "ui", "home").update(
        modes=[{"id": "mine", "name": "Mine", "cards": ["today"]}, {"id": "other", "name": "Other", "cards": [f"image-{shown}"]}]))
    notes.preferences(conn, settings.root, 1, False, 0)
    assert notes.cleanup(conn, settings.root, settings.data_dir) == {"removed": 1}
    assert notes.attachment_bytes(conn, settings.data_dir, shown)
    with pytest.raises(notes.NotesError):
        notes.attachment_bytes(conn, settings.data_dir, unused)


def test_registered_attachment_rejects_path_escape_and_symlink(workspace, tmp_path):
    ref = notes.register(workspace.conn, workspace.settings.data_dir, image_data(), "Reference")[0]
    row = workspace.conn.execute("SELECT filepath FROM note_attachments WHERE id=?", (ref["id"],)).fetchone()
    from pathlib import Path
    path = Path(row["filepath"])
    target = tmp_path / "outside.png"
    path.replace(target)
    path.symlink_to(target)
    with pytest.raises(notes.NotesError) as failure:
        notes.attachment_bytes(workspace.conn, workspace.settings.data_dir, ref["id"])
    assert failure.value.status == 404


def test_api_errors_and_background_import_are_real(workspace, page):
    runner = TaskRunner()
    app = SimpleNamespace(settings=workspace.settings, tasks=runner, mutation_lock=threading.Lock())
    try:
        assert web_notes.get(app, workspace.conn, "/api/other", {}) is None
        assert web_notes.post(app, workspace.conn, "/api/other", {}) is None
        with pytest.raises(notes.NotesError) as invalid:
            notes.save_page(workspace.conn, page["id"], 1, document(element(x=float("nan"))), "Bad")
        assert invalid.value.status == 400
        started = web_notes.post(app, workspace.conn, "/api/notes/attachments", {"name": "Safe local reference", "data": image_data()})
        assert "task" in started
        runner.close()
        task = runner.snapshot(started["task"]["id"])
        assert task["status"] == "completed"
        assert len(task["result"]["attachments"]) == 1
        assert notes.attachment_bytes(workspace.conn, workspace.settings.data_dir, task["result"]["attachments"][0]["id"])
    finally:
        runner.close()


def test_folder_api_hierarchy_moves_survive_reload_without_changing_pages(workspace, page, front):
    from kitty.db import connect
    from contextlib import closing

    conn = workspace.conn
    post = front
    root = post("/api/notes/folders", {"title": "Studies"})
    child = post("/api/notes/folders", {"title": "Biology", "parent_id": root["id"]})
    notebook = notes.listing(conn)["notebooks"][0]
    assert notebook["folder_id"] is None
    before = notes.page(conn, page["id"])
    body = {"revision": notebook["revision"], "title": notebook["title"], "subject": notebook["subject"], "project": notebook["project"]}
    moved = post(f"/api/notes/notebooks/{notebook['id']}", {**body, "folder_id": child["id"]})
    assert moved["folder_id"] == child["id"]
    # Legacy metadata-only callers must not silently move a notebook to root.
    saved = post(f"/api/notes/notebooks/{notebook['id']}", {**body, "revision": moved["revision"]})
    assert saved["folder_id"] == child["id"]
    renamed = post(f"/api/notes/folders/{child['id']}", {"revision": child["revision"], "title": "Life sciences", "parent_id": None})
    assert renamed["revision"] == child["revision"] + 1
    with closing(connect(workspace.settings.db_path)) as reloaded:
        listing = front("/api/notes")
        folders = {folder["id"]: folder for folder in listing["folders"]}
        assert folders[child["id"]]["parent_id"] is None
        assert folders[child["id"]]["title"] == "Life sciences"
        assert listing["notebooks"][0]["folder_id"] == child["id"]
        assert notes.page(reloaded, page["id"]) == before
    returned = post(f"/api/notes/notebooks/{notebook['id']}", {**body, "revision": saved["revision"], "folder_id": None})
    assert returned["folder_id"] is None
    assert notes.page(conn, page["id"]) == before
    assert post(f"/api/notes/folders/{child['id']}/delete", {"revision": renamed["revision"], "confirm": True}) == {"ok": True}


def test_folder_api_rejects_cycles_missing_parents_nonempty_and_stale_edits(workspace, front):
    conn = workspace.conn
    post = front
    root = post("/api/notes/folders", {"title": "Root"})
    child = post("/api/notes/folders", {"title": "Child", "parent_id": root["id"]})
    for parent in (root["id"], child["id"]):
        with pytest.raises(APIError) as cycle:
            post(f"/api/notes/folders/{root['id']}", {"revision": 1, "title": "Invalid", "parent_id": parent})
        assert cycle.value.status == 400
    for path, body in [
        ("/api/notes/folders", {"title": "Missing", "parent_id": 999999}),
        (f"/api/notes/folders/{child['id']}", {"revision": 1, "title": "Missing", "parent_id": 999999}),
        ("/api/notes/notebooks", {"title": "Missing", "folder_id": 999999}),
    ]:
        with pytest.raises(APIError) as missing:
            post(path, body)
        assert missing.value.status == 404
    with pytest.raises(APIError) as nonempty:
        post(f"/api/notes/folders/{root['id']}/delete", {"revision": 1, "confirm": True})
    assert nonempty.value.status == 409
    notebook = post("/api/notes/notebooks", {"title": "Preserved", "folder_id": child["id"]})
    with pytest.raises(APIError) as occupied:
        post(f"/api/notes/folders/{child['id']}/delete", {"revision": 1, "confirm": True})
    assert occupied.value.status == 409
    renamed = post(f"/api/notes/folders/{child['id']}", {"revision": 1, "title": "Renamed", "parent_id": root["id"]})
    for path, body in [
        (f"/api/notes/folders/{child['id']}", {"revision": 1, "title": "Stale", "parent_id": None}),
        (f"/api/notes/folders/{child['id']}/delete", {"revision": 1, "confirm": True}),
    ]:
        with pytest.raises(APIError) as stale:
            post(path, body)
        assert stale.value.status == 409
    metadata = {"title": notebook["title"], "subject": "", "project": ""}
    moved = post(f"/api/notes/notebooks/{notebook['id']}", {**metadata, "revision": 1, "folder_id": None})
    with pytest.raises(APIError) as stale_notebook:
        post(f"/api/notes/notebooks/{notebook['id']}", {**metadata, "revision": 1, "folder_id": root["id"]})
    assert stale_notebook.value.status == 409
    with pytest.raises(APIError) as missing_move:
        post(f"/api/notes/notebooks/{notebook['id']}", {**metadata, "revision": moved["revision"], "folder_id": 999999})
    assert missing_move.value.status == 404
    with pytest.raises(APIError) as unconfirmed:
        post(f"/api/notes/folders/{child['id']}/delete", {"revision": renamed["revision"], "confirm": False})
    assert unconfirmed.value.status == 400
    listing = notes.listing(conn)
    assert next(f for f in listing["folders"] if f["id"] == child["id"]) == renamed
    assert listing["notebooks"][0]["folder_id"] is None
    assert post(f"/api/notes/folders/{child['id']}/delete", {"revision": renamed["revision"], "confirm": True}) == {"ok": True}
    replacement = post("/api/notes/folders", {"title": "Replacement"})
    assert replacement["id"] != child["id"]


def test_additive_folder_migration_preserves_existing_notebook_and_ink():
    import sqlite3
    from kitty.db.migrations import available_migrations

    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    migrations = {migration.version: migration for migration in available_migrations()}
    try:
        conn.executescript(migrations[14].sql)
        conn.execute("INSERT INTO note_notebooks(id,title,created_at,updated_at) VALUES (1,'Existing','before','before')")
        original = document(element())
        import json
        conn.execute("INSERT INTO note_pages(id,notebook_id,title,document,created_at,updated_at) VALUES (1,1,'Ink',?,'before','before')", (json.dumps(original),))
        conn.commit()
        before = dict(conn.execute("SELECT * FROM note_pages WHERE id=1").fetchone())
        conn.executescript(migrations[19].sql)
        conn.executescript(migrations[22].sql)
        assert conn.execute("SELECT COUNT(*) FROM note_folders").fetchone()[0] == 0
        notebook = conn.execute("SELECT * FROM note_notebooks").fetchone()
        assert notebook["folder_id"] is None and notebook["title"] == "Existing"
        page = dict(conn.execute("SELECT * FROM note_pages WHERE id=1").fetchone())
        assert {key: page[key] for key in before} == before
        assert (page["favorite"], page["last_opened"], page["position"]) == (0, None, 0)
        folder = notes.create_folder(conn, "Archive")
        moved = notes.save_notebook(conn, 1, 1, "Existing", "", "", folder["id"])
        assert moved["folder_id"] == folder["id"]
    finally:
        conn.close()


def test_pages_carry_an_optional_class_listed_and_filtered(workspace):
    conn = workspace.conn
    algebra = conn.execute("INSERT INTO study_subjects(name) VALUES ('Algebra')").lastrowid
    conn.commit()
    book = notes.create_notebook(conn, "Class book")
    tagged = notes.create_page(conn, book["id"], "Lecture 1", subject_id=algebra)
    plain = notes.create_page(conn, book["id"], "Shopping")
    assert tagged["subject_id"] == algebra and plain["subject_id"] is None
    assert [p["id"] for p in notes.listing(conn, subject_id=algebra)["pages"]] == [tagged["id"]]
    assert plain["id"] in [p["id"] for p in notes.listing(conn, subject_id="none")["pages"]]
    assert tagged["id"] not in [p["id"] for p in notes.listing(conn, subject_id="none")["pages"]]
    moved = notes.organize_page(conn, plain["id"], {"subject_id": algebra})
    assert moved["subject_id"] == algebra and moved["title"] == "Shopping"
    assert notes.organize_page(conn, plain["id"], {"subject_id": None})["subject_id"] is None
    with pytest.raises(notes.NotesError) as missing:
        notes.organize_page(conn, plain["id"], {"subject_id": 999})
    assert missing.value.status == 404
    with pytest.raises(notes.NotesError):
        notes.listing(conn, subject_id="maths")
    conn.execute("DELETE FROM study_subjects WHERE id=?", (algebra,))
    conn.commit()
    assert notes.page(conn, tagged["id"])["subject_id"] is None


def test_the_list_says_how_each_page_starts(workspace, page):
    conn = workspace.conn
    root = notes.root_block(conn, "page", page["id"], "missing")["id"]
    empty = notes.create_page(conn, page["notebook_id"], "Later")
    first, second, third = (str(uuid.uuid4()) for _ in range(3))
    blocks.transact(conn, [
        {"op": "insert", "id": first, "type": "text", "parent": root, "text": "ATP stores energy\nin its phosphate bonds"},
        {"op": "insert", "id": second, "type": "text", "parent": root, "text": "  "},
        {"op": "insert", "id": third, "type": "text", "parent": root, "text": "x" * 300},
    ])
    starts = {item["id"]: item["snippet"] for item in notes.listing(conn)["pages"]}
    assert starts[page["id"]] == ("ATP stores energy in its phosphate bonds " + "x" * 300)[:140]
    assert starts[empty["id"]] == ""


def test_front_creates_tags_and_filters_pages_by_class(workspace, front):
    conn = workspace.conn
    algebra = conn.execute("INSERT INTO study_subjects(name) VALUES ('Algebra')").lastrowid
    conn.commit()
    book = front("/api/notes/notebooks", {"title": "Book"})
    created = front("/api/notes/pages", {"notebook_id": book["id"], "title": "L1", "subject_id": algebra})
    assert created["subject_id"] == algebra
    other = front("/api/notes/pages", {"notebook_id": book["id"], "title": "Other"})
    assert [p["id"] for p in front(f"/api/notes?subject_id={algebra}")["pages"]] == [created["id"]]
    assert [p["id"] for p in front("/api/notes?subject_id=none")["pages"]] == [other["id"]]
    assert front(f"/api/notes/pages/{other['id']}/organize", {"subject_id": algebra})["subject_id"] == algebra
