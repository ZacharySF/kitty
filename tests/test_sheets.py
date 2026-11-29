"""Sheets: typed spreadsheets stored as ``sheet`` root blocks with ``sheet_row`` children."""
from __future__ import annotations

from datetime import date

import pytest

from kitty.core import block_api, sheets, study


def _subject(conn, name="Linear algebra"):
    return study.save_entity(conn, "subjects", {"name": name})["item"]["id"]


def _col(sheet, name):
    return next(column["id"] for column in sheet["columns"] if column["name"] == name)


def test_create_list_and_read_a_sheet_with_typed_columns(workspace):
    conn = workspace.conn
    subject = _subject(conn)
    sheet = sheets.create(conn, "Grades", subject_id=subject,
                          columns=[{"name": "Test", "type": "text"}, {"name": "Score", "type": "number"},
                                   {"name": "Taken", "type": "date"}])
    assert sheet["id"] == 1 and sheet["title"] == "Grades" and sheet["revision"] == 1
    assert sheet["subject_id"] == subject and sheet["subject"] == "Linear algebra" and sheet["template"] is None
    assert [(c["name"], c["type"], c["default"]) for c in sheet["columns"]] == [
        ("Test", "text", None), ("Score", "number", None), ("Taken", "date", None)]
    assert all(c["id"].startswith("c") for c in sheet["columns"]) and sheet["rows"] == []
    other = sheets.create(conn, "Reading list")
    assert other["id"] == 2 and other["subject_id"] is None
    assert [c["name"] for c in other["columns"]] == ["Name", "Notes"]
    listed = sheets.list_sheets(conn)
    assert [item["id"] for item in listed] == [2, 1]
    assert listed[1] == {key: sheet[key] for key in ("id", "title", "subject_id", "subject", "template", "revision",
                                                     "created_at", "updated_at")} | {"column_count": 3, "row_count": 0}
    assert [item["id"] for item in sheets.list_sheets(conn, subject_id=subject)] == [1]
    assert sheets.get(conn, 1) == sheet


def test_rows_add_edit_reorder_and_delete_with_revisions(workspace):
    conn = workspace.conn
    sheet = sheets.create(conn, "Grades", columns=[{"name": "Test", "type": "text"}, {"name": "Score", "type": "number"},
                                                    {"name": "Taken", "type": "date"}])
    test, score, taken = (_col(sheet, name) for name in ("Test", "Score", "Taken"))
    one = sheets.add_row(conn, 1, sheet["revision"], {test: "Quiz 1", score: "92.5", taken: " 2026-09-14 "})
    assert one["revision"] == 2
    assert one["rows"][0]["cells"] == {test: "Quiz 1", score: 92.5, taken: "2026-09-14"}
    two = sheets.add_row(conn, 1, one["revision"], {test: "Quiz 2", score: 88})
    first, second = (row["id"] for row in two["rows"])
    front = sheets.add_row(conn, 1, two["revision"], {test: "Pretest"}, after=None)
    assert [row["cells"][test] for row in front["rows"]] == ["Pretest", "Quiz 1", "Quiz 2"]
    edited = sheets.save_row(conn, 1, front["revision"], second, {score: "1,234", taken: "2026-10-01", test: None})
    assert next(r for r in edited["rows"] if r["id"] == second)["cells"] == {score: 1234, taken: "2026-10-01"}
    moved = sheets.move_row(conn, 1, edited["revision"], second, None)
    assert moved["rows"][0]["id"] == second
    with pytest.raises(sheets.SheetError) as stale:
        sheets.save_row(conn, 1, edited["revision"], first, {test: "late edit"})
    assert stale.value.status == 409 and "another window" in str(stale.value)
    gone = sheets.delete_row(conn, 1, moved["revision"], first)
    assert [row["id"] for row in gone["rows"]] == [second, front["rows"][0]["id"]]
    assert sheets.list_sheets(conn)[0]["row_count"] == 2
    with pytest.raises(sheets.SheetError) as missing:
        sheets.delete_row(conn, 1, gone["revision"], first)
    assert missing.value.status == 404


@pytest.mark.parametrize("cells, message", [
    ({"Score": "lots"}, "Score must be a number"),
    ({"Score": True}, "Score must be a number"),
    ({"Score": "1e999"}, "Score must be a number"),
    ({"Taken": "2026-02-30"}, "Taken must be a date (YYYY-MM-DD)"),
    ({"Taken": "14/09/2026"}, "Taken must be a date (YYYY-MM-DD)"),
    ({"Test": "x" * 4001}, "Cells are limited to 4000 characters"),
    ({"Test": "a\x00b"}, "Test must be text"),
    ({"missing": "x"}, "Unknown column missing"),
])
def test_invalid_cells_are_refused_without_writing(workspace, cells, message):
    conn = workspace.conn
    sheet = sheets.create(conn, "Grades", columns=[{"name": "Test", "type": "text"}, {"name": "Score", "type": "number"},
                                                    {"name": "Taken", "type": "date"}])
    names = {c["name"]: c["id"] for c in sheet["columns"]}
    with pytest.raises(sheets.SheetError) as refused:
        sheets.add_row(conn, 1, 1, {names.get(key, key): value for key, value in cells.items()})
    assert str(refused.value) == message and refused.value.status == 400
    assert sheets.get(conn, 1) == sheet


def test_numbers_in_text_columns_become_text_and_integral_floats_become_integers(workspace):
    conn = workspace.conn
    sheet = sheets.create(conn, "Mixed", columns=[{"name": "Label", "type": "text"}, {"name": "N", "type": "number"}])
    label, n = _col(sheet, "Label"), _col(sheet, "N")
    saved = sheets.add_row(conn, 1, 1, {label: 12, n: 3.0})
    assert saved["rows"][0]["cells"] == {label: "12", n: 3}
    saved = sheets.add_row(conn, 1, saved["revision"], {label: "", n: "1e-7"})
    assert saved["rows"][1]["cells"] == {n: 1e-7}
    assert sheets.number_text(1e-7) == "0.0000001" and sheets.number_text(2.5) == "2.5" and sheets.number_text(-4) == "-4"


def test_columns_add_rename_retype_move_and_delete(workspace):
    conn = workspace.conn
    sheet = sheets.create(conn, "Log", columns=[{"name": "What", "type": "text"}])
    what = _col(sheet, "What")
    sheet = sheets.add_row(conn, 1, sheet["revision"], {what: "7"})
    sheet = sheets.add_column(conn, 1, sheet["revision"], "When", "date", default="today")
    when = _col(sheet, "When")
    assert sheet["columns"][1] == {"id": when, "name": "When", "type": "date", "default": "today"}
    sheet = sheets.add_column(conn, 1, sheet["revision"], "First", "text", after=None)
    assert [c["name"] for c in sheet["columns"]] == ["First", "What", "When"]
    sheet = sheets.save_column(conn, 1, sheet["revision"], what, name="Count", type="number")
    assert sheet["columns"][1]["name"] == "Count" and sheet["rows"][0]["cells"][what] == 7
    sheet = sheets.save_row(conn, 1, sheet["revision"], sheet["rows"][0]["id"], {when: "2026-11-29"})
    with pytest.raises(sheets.SheetError) as retype:
        sheets.save_column(conn, 1, sheet["revision"], when, type="number")
    assert str(retype.value) == "When has 1 cell that cannot become number"
    with pytest.raises(sheets.SheetError) as dup:
        sheets.add_column(conn, 1, sheet["revision"], "count", "text")
    assert str(dup.value) == "A column is already called count"
    with pytest.raises(sheets.SheetError) as default:
        sheets.save_column(conn, 1, sheet["revision"], what, default="today")
    assert str(default.value) == "Only date columns default to today"
    sheet = sheets.move_column(conn, 1, sheet["revision"], when, None)
    assert [c["name"] for c in sheet["columns"]] == ["When", "First", "Count"]
    sheet = sheets.save_column(conn, 1, sheet["revision"], when, type="text")
    assert sheet["columns"][0]["default"] is None and sheet["rows"][0]["cells"][when] == "2026-11-29"
    sheet = sheets.delete_column(conn, 1, sheet["revision"], when)
    assert [c["name"] for c in sheet["columns"]] == ["First", "Count"]
    assert sheet["rows"][0]["cells"] == {what: 7}
    with pytest.raises(sheets.SheetError) as last:
        for column in sheet["columns"]:
            sheet = sheets.delete_column(conn, 1, sheet["revision"], column["id"])
    assert str(last.value) == "A sheet keeps at least one column"


def test_rename_attach_to_a_class_and_delete_a_sheet(workspace):
    conn = workspace.conn
    subject = _subject(conn, "Quant")
    sheet = sheets.create(conn, "Draft")
    saved = sheets.save(conn, 1, sheet["revision"], title="Tricks", subject_id=subject)
    assert saved["title"] == "Tricks" and saved["subject"] == "Quant" and saved["revision"] == 2
    detached = sheets.save(conn, 1, saved["revision"], subject_id=None)
    assert detached["subject_id"] is None and detached["title"] == "Tricks"
    with pytest.raises(sheets.SheetError) as unknown:
        sheets.save(conn, 1, detached["revision"], subject_id=999)
    assert unknown.value.status == 404 and str(unknown.value) == "Study subject not found"
    with pytest.raises(sheets.SheetError) as blank:
        sheets.save(conn, 1, detached["revision"], title="  ")
    assert str(blank.value) == "Sheet title must be text of 1–200 characters"
    with pytest.raises(sheets.SheetError) as stale:
        sheets.delete(conn, 1, saved["revision"])
    assert stale.value.status == 409
    sheets.delete(conn, 1, detached["revision"])
    assert sheets.list_sheets(conn) == []
    with pytest.raises(sheets.SheetError) as missing:
        sheets.get(conn, 1)
    assert missing.value.status == 404


def test_a_deleted_class_leaves_its_sheets_unassigned(workspace):
    conn = workspace.conn
    subject = _subject(conn, "Chemistry")
    sheets.create(conn, "Labs", subject_id=subject)
    revision = conn.execute("SELECT revision FROM study_subjects WHERE id=?", (subject,)).fetchone()[0]
    study.save_entity(conn, "subjects", {"action": "delete", "id": subject, "revision": revision})
    assert sheets.get(conn, 1)["subject_id"] is None and sheets.get(conn, 1)["subject"] is None
    assert sheets.list_sheets(conn, subject_id=subject) == []


def test_tricks_template_defaults_date_logged_to_today(workspace):
    conn = workspace.conn
    listed = sheets.templates()
    assert [(t["id"], t["name"]) for t in listed] == [("tricks", "Tricks & patterns log")]
    sheet = sheets.create(conn, None, template="tricks")
    assert sheet["title"] == "Tricks & patterns log" and sheet["template"] == "tricks"
    assert [(c["name"], c["type"], c["default"]) for c in sheet["columns"]] == [
        ("Problem number", "text", None), ("Problem set", "text", None), ("Date logged", "date", "today"),
        ("Trick", "text", None), ("Other notes", "text", None)]
    logged, trick = _col(sheet, "Date logged"), _col(sheet, "Trick")
    sheet = sheets.add_row(conn, 1, sheet["revision"], {trick: "Telescoping sum"}, today=date(2026, 11, 29))
    assert sheet["rows"][0]["cells"] == {logged: "2026-11-29", trick: "Telescoping sum"}
    sheet = sheets.add_row(conn, 1, sheet["revision"], {logged: "2026-01-02"}, today=date(2026, 11, 29))
    assert sheet["rows"][1]["cells"] == {logged: "2026-01-02"}
    assert sheets.add_row(conn, 1, sheet["revision"])["rows"][2]["cells"] == {logged: date.today().isoformat()}
    with pytest.raises(sheets.SheetError) as unknown:
        sheets.create(conn, "x", template="nope")
    assert str(unknown.value) == "Unknown template nope"


def test_quant_setup_is_idempotent(workspace):
    conn = workspace.conn
    first = sheets.setup_quant(conn)
    assert first["created_subject"] and first["created_sheet"]
    sheet = first["sheet"]
    assert sheet["title"] == "Tricks & patterns" and sheet["template"] == "tricks"
    assert sheet["subject"] == "Quant" and sheet["subject_id"] == first["subject_id"]
    again = sheets.setup_quant(conn)
    assert not again["created_subject"] and not again["created_sheet"]
    assert again["sheet"]["id"] == sheet["id"] and again["subject_id"] == first["subject_id"]
    assert conn.execute("SELECT COUNT(*) FROM study_subjects WHERE name='Quant'").fetchone()[0] == 1
    assert len(sheets.list_sheets(conn)) == 1


def test_quant_setup_reuses_an_existing_class_whatever_its_case(workspace):
    conn = workspace.conn
    subject = _subject(conn, "quant")
    result = sheets.setup_quant(conn)
    assert result["subject_id"] == subject and not result["created_subject"] and result["created_sheet"]


def test_cell_text_is_searchable_and_cells_link_like_page_text(workspace):
    from kitty.core import notes, search

    conn = workspace.conn
    notebook = notes.create_notebook(conn, "Course")["id"]
    page = notes.create_page(conn, notebook, "Generating functions")
    sheet = sheets.create(conn, "Combinatorics tricks", columns=[{"name": "Trick", "type": "text"}])
    trick = _col(sheet, "Trick")
    sheets.add_row(conn, 1, sheet["revision"], {trick: "Telescoping via [[Generating functions]]"})
    hits = search.search(conn, "telescoping")["hits"]
    assert [(hit["kind"], hit["id"], hit["view"], hit["title"]) for hit in hits] == [
        ("sheet", 1, "sheets", "Combinatorics tricks")]
    assert search.search(conn, "combinatorics")["hits"][0]["kind"] == "sheet"
    links = block_api.backlinks(conn, page["id"])["links"]
    assert links["count"] == 1 and links["blocks"][0]["root_type"] == "sheet"
    assert links["blocks"][0]["page_title"] == "Combinatorics tricks"


def test_a_sheet_is_linked_like_a_page_and_read_through_the_block_api(workspace):
    from kitty.core import notes

    conn = workspace.conn
    sheet = sheets.create(conn, "Tricks & patterns")
    root = conn.execute("SELECT id FROM blocks WHERE type='sheet'").fetchone()[0]
    notebook = notes.create_notebook(conn, "Course")["id"]
    page = notes.create_page(conn, notebook, "Week 3")
    block_api.append_blocks(conn, page["id"], [{"text": "See [[Tricks & patterns]] for the log"}])
    links = block_api.backlinks(conn, root)["links"]
    assert links["count"] == 1 and links["blocks"][0]["page_title"] == "Week 3"
    listed = block_api.list_pages(conn, kind="sheet")["pages"]
    assert [(p["id"], p["type"], p["title"], p["number"]) for p in listed] == [(root, "sheet", "Tricks & patterns", sheet["id"])]


@pytest.mark.parametrize("op, body, status, message", [
    ("create", {"title": "x", "colour": 1}, 400, "Unexpected or missing sheet fields"),
    ("save", {"id": 1}, 400, "Unexpected or missing sheet fields"),
    ("save", {"id": True, "revision": 1}, 400, "Expected a sheet ID"),
    ("save", {"id": 9, "revision": 1}, 404, "Sheet not found"),
    ("save", {"id": 1, "revision": "1"}, 409, "This sheet changed in another window; reload it before saving."),
    ("columns/add", {"id": 1, "revision": 1, "name": "X", "type": "money"}, 400, "Column type must be one of text, number, date"),
    ("columns/move", {"id": 1, "revision": 1, "column": "cnope", "after": None}, 404, "Column not found"),
    ("rows/save", {"id": 1, "revision": 1, "row": "00000000-0000-4000-8000-000000000000", "cells": {}}, 404, "Row not found"),
    ("rows/add", {"id": 1, "revision": 1, "cells": []}, 400, "Cells must be an object of column IDs"),
])
def test_write_dispatch_refusals(workspace, op, body, status, message):
    conn = workspace.conn
    sheets.create(conn, "Grades")
    with pytest.raises(sheets.SheetError) as refused:
        sheets.write(conn, op, body)
    assert (refused.value.status, str(refused.value)) == (status, message)


def test_write_dispatch_round_trip(workspace):
    conn = workspace.conn
    created = sheets.write(conn, "create", {"title": "Grades", "columns": [{"name": "Score", "type": "number"}]})
    score = created["columns"][0]["id"]
    added = sheets.write(conn, "rows/add", {"id": 1, "revision": 1, "cells": {score: 3}})
    assert added["rows"][0]["cells"] == {score: 3}
    assert sheets.write(conn, "delete", {"id": 1, "revision": added["revision"]}) == {"ok": True}
    assert sheets.write(conn, "quant", {})["created_sheet"] is True
