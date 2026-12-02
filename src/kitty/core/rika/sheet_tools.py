"""Rika's sheet tools: list and read sheets, create one, add a row, set up the Quant tricks log.

Cells reach the model only when the notes privacy setting allows AI
(``note_preferences.allow_ai``), as note text does; otherwise reads return titles,
columns and counts. Every change undoes through the sheet's revision, so an undo never
removes something the user edited since.
"""
from __future__ import annotations

from kitty.core import sheets
from kitty.core.rika.tools import Context, Result, Tool, ToolError, integer, obj, string
from kitty.core.rika.workspace_tools import _allow_ai, _subject_id

READ_ROWS = 200
LIST_LIMIT = 50
_COLUMN = obj(("name", "type"), name=string("Column name", maximum=sheets.MAX_NAME),
              type=string("Column type", enum=sheets.TYPES))
_CELL = obj(("column", "value"), column=string("Column name", maximum=sheets.MAX_NAME),
            value=string("Cell value: text, a number, or a date as YYYY-MM-DD", minimum=0, maximum=sheets.MAX_CELL))


def _sheet(ctx: Context, sheet_id: int) -> dict:
    try:
        return sheets.get(ctx.conn, sheet_id)
    except sheets.SheetError:
        raise ToolError("No sheet has that id") from None


def _call(function, *args, **kwargs):
    try:
        return function(*args, **kwargs)
    except sheets.SheetError as exc:
        raise ToolError(str(exc)) from None


def _list_sheets(ctx: Context, args: dict) -> Result:
    subject = _subject_id(ctx.conn, args.get("subject"))
    query = args.get("query", "").casefold()
    found = [item for item in sheets.list_sheets(ctx.conn, subject) if query in item["title"].casefold()]
    listed = [{"id": item["id"], "title": item["title"], "subject": item["subject"], "rows": item["row_count"],
               "columns": item["column_count"]} for item in found[:LIST_LIMIT]]
    return Result(f"Found {len(found)} sheet{'s' if len(found) != 1 else ''}", {"sheets": listed,
                                                                                "more": max(0, len(found) - LIST_LIMIT)})


def _read_sheet(ctx: Context, args: dict) -> Result:
    sheet = _sheet(ctx, args["sheet_id"])
    limit = args.get("max_rows", READ_ROWS)
    columns = [{"name": column["name"], "type": column["type"]} for column in sheet["columns"]]
    data = {"sheet_id": sheet["id"], "title": sheet["title"], "subject": sheet["subject"], "columns": columns,
            "row_count": len(sheet["rows"])}
    if not _allow_ai(ctx.conn):
        return Result(f"Read the sheet {sheet['title']} (cells withheld by the notes privacy setting)",
                      {**data, "rows": None})
    rows = [{column["name"]: row["cells"][column["id"]] for column in sheet["columns"] if column["id"] in row["cells"]}
            for row in sheet["rows"][:limit]]
    return Result(f"Read the sheet {sheet['title']}", {**data, "rows": rows, "more": max(0, len(sheet["rows"]) - limit)})


def _create_sheet(ctx: Context, args: dict) -> Result:
    subject = _subject_id(ctx.conn, args.get("subject"))
    sheet = _call(sheets.create, ctx.conn, args["title"], subject_id=subject, columns=args.get("columns"),
                  template=args.get("template"))
    return Result(f"Created the sheet {sheet['title']}", {"sheet_id": sheet["id"], "columns": [
        {"name": column["name"], "type": column["type"]} for column in sheet["columns"]]},
        undo={"sheet_id": sheet["id"], "revision": sheet["revision"]}, client={"type": "navigate", "view": "sheets"})


def _undo_sheet(ctx: Context, undo: dict) -> None:
    try:
        sheet = sheets.get(ctx.conn, undo["sheet_id"])
    except sheets.SheetError:
        return
    if sheet["revision"] != undo["revision"]:
        raise ToolError("That sheet changed since Rika made it, so it was kept")
    sheets.delete(ctx.conn, sheet["id"], sheet["revision"])


def _add_row(ctx: Context, args: dict) -> Result:
    sheet = _sheet(ctx, args["sheet_id"])
    by_name = {}
    for column in sheet["columns"]:
        by_name.setdefault(column["name"].casefold(), column["id"])
    cells = {}
    for cell in args.get("cells", []):
        key = by_name.get(cell["column"].strip().casefold())
        if key is None:
            raise ToolError(f"The sheet has no column called {cell['column']}")
        cells[key] = cell["value"]
    saved = _call(sheets.add_row, ctx.conn, sheet["id"], sheet["revision"], cells)
    row = saved["rows"][-1]
    return Result(f"Added a row to {saved['title']}", {"sheet_id": saved["id"], "row_id": row["id"]},
                  undo={"sheet_id": saved["id"], "row_id": row["id"], "revision": saved["revision"]})


def _undo_row(ctx: Context, undo: dict) -> None:
    try:
        sheet = sheets.get(ctx.conn, undo["sheet_id"])
    except sheets.SheetError:
        return
    if not any(row["id"] == undo["row_id"] for row in sheet["rows"]):
        return
    if sheet["revision"] != undo["revision"]:
        raise ToolError("That sheet changed since Rika added the row, so it was kept")
    sheets.delete_row(ctx.conn, sheet["id"], sheet["revision"], undo["row_id"])


def _quant(ctx: Context, args: dict) -> Result:
    result = sheets.setup_quant(ctx.conn)
    sheet = result["sheet"]
    made = result["created_subject"] or result["created_sheet"]
    summary = (f"Set up the Quant class and its {sheet['title']} log" if result["created_subject"]
               else f"Added the {sheet['title']} log to Quant" if result["created_sheet"]
               else f"The Quant {sheet['title']} log was already set up")
    undo = {"sheet_id": sheet["id"] if result["created_sheet"] else None, "revision": sheet["revision"],
            "subject_id": result["subject_id"] if result["created_subject"] else None} if made else None
    return Result(summary, {"sheet_id": sheet["id"], "subject_id": result["subject_id"],
                            "created_subject": result["created_subject"], "created_sheet": result["created_sheet"]},
                  undo=undo, client={"type": "navigate", "view": "sheets"})


def _undo_quant(ctx: Context, undo: dict) -> None:
    if undo["sheet_id"] is not None:
        _undo_sheet(ctx, {"sheet_id": undo["sheet_id"], "revision": undo["revision"]})
    if undo["subject_id"] is not None:
        row = ctx.conn.execute("SELECT revision FROM study_subjects WHERE id=?", (undo["subject_id"],)).fetchone()
        if row is not None:
            from kitty.core import study

            study.save_entity(ctx.conn, "subjects", {"action": "delete", "id": undo["subject_id"], "revision": row["revision"]})


TOOLS = (
    Tool("list_sheets", "List the user's sheets (small typed spreadsheets such as a problem log), newest first, "
         "optionally one class's or by title words.",
         obj(subject=string("Study subject (class) name", maximum=250), query=string("Title words", minimum=0, maximum=200)),
         "read", _list_sheets, module="workspace"),
    Tool("read_sheet", "Read a sheet's columns and rows (cells keyed by column name). Cells are withheld while the "
         "notes privacy setting keeps notes from AI.",
         obj(("sheet_id",), sheet_id=integer("Sheet id"),
             max_rows=integer(f"Most rows to read (default {READ_ROWS})", maximum=sheets.MAX_ROWS)),
         "read", _read_sheet, module="workspace"),
    Tool("create_sheet", "Create a sheet with typed columns (text, number, date) or from a template (tricks: the "
         "Tricks & patterns log), optionally filed under a study subject (class).",
         obj(("title",), title=string("Sheet title", maximum=sheets.MAX_TITLE),
             subject=string("Study subject (class) name", maximum=250),
             template=string("Template id", enum=tuple(sheets.TEMPLATES)),
             columns={"type": "array", "items": _COLUMN, "maxItems": sheets.MAX_COLUMNS}),
         "change", _create_sheet, _undo_sheet, module="workspace"),
    Tool("add_sheet_row", "Add a row to a sheet, naming each cell by its column; a date column that defaults to "
         "today gets today's date when it is not given.",
         obj(("sheet_id", "cells"), sheet_id=integer("Sheet id"),
             cells={"type": "array", "items": _CELL, "maxItems": sheets.MAX_COLUMNS}),
         "change", _add_row, _undo_row, module="workspace"),
    Tool("set_up_quant_log", "Make sure the Quant class exists with its Tricks & patterns log sheet; running it "
         "again changes nothing.", obj(), "change", _quant, _undo_quant, module="workspace"),
)
