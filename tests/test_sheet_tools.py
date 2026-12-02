"""Rika's sheet tools: list, read, create, add a row, set up the Quant tricks log; each change undoes."""
from __future__ import annotations

import threading
from types import SimpleNamespace

import pytest

from kitty.core import sheets, study
from kitty.core.rika import tools
from kitty.core.rika.tools import Context, ToolError, validate

REGISTRY = tools.registry()


@pytest.fixture
def ctx(workspace):
    app = SimpleNamespace(settings=workspace.settings, modules=("workspace",), mutation_lock=threading.Lock())
    return Context(app, workspace.conn)


def run(ctx, name, /, **args):
    tool = REGISTRY[name]
    validate(tool.parameters, args)
    return tool.run(ctx, args)


def allow_ai(conn, allowed: bool):
    conn.execute("UPDATE note_preferences SET allow_ai=? WHERE id=1", (int(allowed),))


def test_sheet_tools_are_registered_with_honest_effects():
    effects = {name: REGISTRY[name].effect for name in
               ("list_sheets", "read_sheet", "create_sheet", "add_sheet_row", "set_up_quant_log")}
    assert effects == {"list_sheets": "read", "read_sheet": "read", "create_sheet": "change",
                       "add_sheet_row": "change", "set_up_quant_log": "change"}
    assert all(REGISTRY[name].module == "workspace" for name in effects)
    assert all(REGISTRY[name].reversible for name in ("create_sheet", "add_sheet_row", "set_up_quant_log"))
    assert "sheets" in REGISTRY["open_view"].parameters["properties"]["view"]["enum"]


def test_create_a_sheet_from_the_template_in_a_class_and_undo_it(ctx):
    study.save_entity(ctx.conn, "subjects", {"name": "Quant"})
    result = run(ctx, "create_sheet", title="Set 4 tricks", subject="quant", template="tricks")
    sheet = sheets.get(ctx.conn, result.data["sheet_id"])
    assert sheet["subject"] == "Quant" and sheet["template"] == "tricks" and result.summary == "Created the sheet Set 4 tricks"
    custom = run(ctx, "create_sheet", title="Grades", columns=[{"name": "Test", "type": "text"}, {"name": "Score", "type": "number"}])
    assert [c["type"] for c in sheets.get(ctx.conn, custom.data["sheet_id"])["columns"]] == ["text", "number"]
    REGISTRY["create_sheet"].undo(ctx, result.undo)
    assert [item["title"] for item in sheets.list_sheets(ctx.conn)] == ["Grades"]
    with pytest.raises(ToolError, match="No study subject"):
        run(ctx, "create_sheet", title="x", subject="Nope")


def test_add_a_row_by_column_names_with_the_date_default_and_undo_it(ctx):
    sheet = sheets.create(ctx.conn, "Tricks", template="tricks")
    result = run(ctx, "add_sheet_row", sheet_id=sheet["id"],
                 cells=[{"column": "problem number", "value": "12"}, {"column": "Trick", "value": "Symmetry"}])
    row = sheets.get(ctx.conn, sheet["id"])["rows"][0]
    names = {c["name"]: c["id"] for c in sheet["columns"]}
    assert row["cells"][names["Problem number"]] == "12" and row["cells"][names["Trick"]] == "Symmetry"
    assert names["Date logged"] in row["cells"]
    with pytest.raises(ToolError, match="no column called Nope"):
        run(ctx, "add_sheet_row", sheet_id=sheet["id"], cells=[{"column": "Nope", "value": "x"}])
    with pytest.raises(ToolError, match="Date logged must be a date"):
        run(ctx, "add_sheet_row", sheet_id=sheet["id"], cells=[{"column": "Date logged", "value": "soon"}])
    REGISTRY["add_sheet_row"].undo(ctx, result.undo)
    assert sheets.get(ctx.conn, sheet["id"])["rows"] == []


def test_undo_keeps_a_row_the_user_edited_since(ctx):
    sheet = sheets.create(ctx.conn, "Log", columns=[{"name": "What", "type": "text"}])
    result = run(ctx, "add_sheet_row", sheet_id=sheet["id"], cells=[{"column": "What", "value": "a"}])
    current = sheets.get(ctx.conn, sheet["id"])
    sheets.save_row(ctx.conn, sheet["id"], current["revision"], current["rows"][0]["id"], {sheet["columns"][0]["id"]: "b"})
    with pytest.raises(ToolError, match="changed since"):
        REGISTRY["add_sheet_row"].undo(ctx, result.undo)
    assert len(sheets.get(ctx.conn, sheet["id"])["rows"]) == 1


def test_list_and_read_respect_the_notes_privacy_setting(ctx):
    sheet = sheets.create(ctx.conn, "Tricks", columns=[{"name": "Trick", "type": "text"}, {"name": "N", "type": "number"}])
    sheets.add_row(ctx.conn, sheet["id"], sheet["revision"], {sheet["columns"][0]["id"]: "Telescoping", sheet["columns"][1]["id"]: 3})
    listed = run(ctx, "list_sheets")
    assert listed.data["sheets"] == [{"id": sheet["id"], "title": "Tricks", "subject": None, "rows": 1, "columns": 2}]
    allow_ai(ctx.conn, True)
    read = run(ctx, "read_sheet", sheet_id=sheet["id"])
    assert read.data["columns"] == [{"name": "Trick", "type": "text"}, {"name": "N", "type": "number"}]
    assert read.data["rows"] == [{"Trick": "Telescoping", "N": 3}] and read.data["more"] == 0
    allow_ai(ctx.conn, False)
    hidden = run(ctx, "read_sheet", sheet_id=sheet["id"])
    assert hidden.data["rows"] is None and hidden.data["row_count"] == 1 and "privacy" in hidden.summary
    with pytest.raises(ToolError, match="No sheet has that id"):
        run(ctx, "read_sheet", sheet_id=99)


def test_quant_setup_tool_is_idempotent_and_undoes_only_what_it_made(ctx):
    first = run(ctx, "set_up_quant_log")
    assert first.data["created_subject"] and first.data["created_sheet"]
    assert first.client == {"type": "navigate", "view": "sheets"}
    again = run(ctx, "set_up_quant_log")
    assert not again.data["created_subject"] and not again.data["created_sheet"]
    assert again.data["sheet_id"] == first.data["sheet_id"] and again.undo is None
    REGISTRY["set_up_quant_log"].undo(ctx, first.undo)
    assert sheets.list_sheets(ctx.conn) == []
    assert ctx.conn.execute("SELECT COUNT(*) FROM study_subjects WHERE name='Quant'").fetchone()[0] == 0
