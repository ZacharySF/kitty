"""Sheets: small typed spreadsheets (a class's problem log, grades, reading lists).

A sheet is a ``sheet`` root block addressed by its integer ``number``, like a quick note.
Its text is the title; its properties hold the ordered ``columns`` (``{id, name, type,
default}``), the optional ``subject_id`` (a Study class) and the ``template`` it came
from. Each row is a ``sheet_row`` child block whose ``cells`` property maps column IDs
to values and whose text is the row's cells joined in column order, so the search
index, ``[[links]]``, ``((references))`` and History treat a row like any other block.
Every change is one block transaction checked against the sheet's ``revision``; a stale
revision is a 409 and nothing is written.

Cell values are typed by their column: ``text`` and ``date`` (``YYYY-MM-DD``) cells are
strings, ``number`` cells JSON numbers (integral values as integers). An empty cell is
absent from ``cells``. A sheet's class is read through ``study_subjects``: a deleted
class leaves the sheet unassigned without rewriting it.

rika-server (server/src/sheets) answers the HTTP routes with the same behaviour;
tests/test_sheets_parity.py compares the two. Importing and exporting files stays here
(kitty.core.sheet_files, kitty.web_sheets).
"""
from __future__ import annotations

import json
import re
import sqlite3
import uuid
from contextlib import nullcontext
from datetime import date
from decimal import Decimal
from math import isfinite
from typing import Any

from kitty.core import blocks
from kitty.db.connection import transaction

TYPES = ("text", "number", "date")
DEFAULTS = ("today",)
MAX_TITLE = 200
MAX_NAME = 100
MAX_CELL = 4000
MAX_COLUMNS = 50
MAX_ROWS = 5000
MAX_INT = 2**53
#: Joins a row's cells into its block text (what search and links read).
SEPARATOR = " · "
DEFAULT_COLUMNS = ({"name": "Name", "type": "text"}, {"name": "Notes", "type": "text"})
#: Built-in templates: id -> name, description and columns.
TEMPLATES: dict[str, dict] = {
    "tricks": {
        "name": "Tricks & patterns log",
        "description": "One row per problem: where it came from, when you logged it and the trick that cracked it.",
        "columns": (
            {"name": "Problem number", "type": "text"},
            {"name": "Problem set", "type": "text"},
            {"name": "Date logged", "type": "date", "default": "today"},
            {"name": "Trick", "type": "text"},
            {"name": "Other notes", "type": "text"},
        ),
    },
}
QUANT_SUBJECT = "Quant"
QUANT_SHEET = "Tricks & patterns"
QUANT_TEMPLATE = "tricks"
CONFLICT = "This sheet changed in another window; reload it before saving."
_SELECT = "SELECT * FROM blocks WHERE type='sheet' AND parent_id IS NULL AND deleted_at IS NULL"
_DATE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
_NUMBER = re.compile(r"[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")
_THOUSANDS = re.compile(r"[+-]?[0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]*)?")
_SPACE = " \t\r\n"
_UNSET: Any = object()


class SheetError(ValueError):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


# ------------------------------------------------------------------------------ values

def number_text(value: int | float) -> str:
    """A number as a cell shows it: integers plainly, other numbers in shortest positional form."""
    if isinstance(value, int):
        return str(value)
    text = format(Decimal(repr(value)), "f")
    return text[:-2] if text.endswith(".0") else text


def _whole(value: float) -> int | float:
    return int(value) if value.is_integer() and abs(value) <= MAX_INT else value


def parse_number(value: Any) -> int | float | None:
    """A JSON number or numeric text (``1,234.5``, ``-3e2``) as a cell number, or None."""
    if type(value) is int:
        return value if abs(value) <= MAX_INT else _whole(float(value))
    if type(value) is float:
        return _whole(value) if isfinite(value) else None
    if not isinstance(value, str):
        return None
    text = value.strip(_SPACE)
    if _THOUSANDS.fullmatch(text):
        text = text.replace(",", "")
    if not _NUMBER.fullmatch(text):
        return None
    if text.lstrip("+-").isdigit():
        whole = int(text)
        return whole if abs(whole) <= MAX_INT else _whole(float(whole))
    number = float(text)
    return _whole(number) if isfinite(number) else None


def parse_date(value: Any) -> str | None:
    """``YYYY-MM-DD`` text naming a real day (surrounding spaces allowed), or None."""
    if not isinstance(value, str):
        return None
    text = value.strip(_SPACE)
    if not _DATE.fullmatch(text):
        return None
    try:
        return date.fromisoformat(text).isoformat()
    except ValueError:
        return None


def _cell(column: dict, value: Any) -> Any:
    """One validated cell value for `column`, or None to clear the cell."""
    if value is None:
        return None
    kind, name = column["type"], column["name"]
    if kind == "text":
        if type(value) in (int, float):
            number = parse_number(value)
            if number is None:
                raise SheetError(f"{name} must be text")
            return number_text(number)
        if not isinstance(value, str) or "\x00" in value:
            raise SheetError(f"{name} must be text")
        if len(value) > MAX_CELL:
            raise SheetError(f"Cells are limited to {MAX_CELL} characters")
        return value or None
    if isinstance(value, str) and not value.strip(_SPACE):
        return None
    if kind == "number":
        number = parse_number(value)
        if number is None:
            raise SheetError(f"{name} must be a number")
        return number
    parsed = parse_date(value)
    if parsed is None:
        raise SheetError(f"{name} must be a date (YYYY-MM-DD)")
    return parsed


def _display(value: Any) -> str:
    return value if isinstance(value, str) else number_text(value)


def row_text(columns: list[dict], cells: dict) -> str:
    """A row's block text: its cells in column order."""
    return SEPARATOR.join(_display(cells[column["id"]]) for column in columns if column["id"] in cells)


# -------------------------------------------------------------------------- validation

def _id(value: Any) -> int:
    if type(value) is not int or not 1 <= value <= MAX_INT - 1:
        raise SheetError("Expected a sheet ID")
    return value


def _title(value: Any) -> str:
    if not isinstance(value, str) or "\x00" in value or not value.strip() or len(value) > MAX_TITLE:
        raise SheetError(f"Sheet title must be text of 1–{MAX_TITLE} characters")
    return value.strip()


def _name(value: Any) -> str:
    if not isinstance(value, str) or "\x00" in value or not value.strip() or len(value) > MAX_NAME:
        raise SheetError(f"Column name must be text of 1–{MAX_NAME} characters")
    return value.strip()


def _type(value: Any) -> str:
    if value not in TYPES:
        raise SheetError(f"Column type must be one of {', '.join(TYPES)}")
    return value


def _default(value: Any, kind: str) -> str | None:
    if value is None:
        return None
    if value not in DEFAULTS:
        raise SheetError("A column default is today or null")
    if kind != "date":
        raise SheetError("Only date columns default to today")
    return value


def _subject(conn: sqlite3.Connection, value: Any) -> int | None:
    if value is None:
        return None
    if type(value) is not int or not 1 <= value <= MAX_INT - 1:
        raise SheetError("Expected a study subject ID")
    if conn.execute("SELECT 1 FROM study_subjects WHERE id=?", (value,)).fetchone() is None:
        raise SheetError("Study subject not found", 404)
    return value


def _unique(columns: list[dict], name: str, skip: str | None = None) -> None:
    if any(column["name"].lower() == name.lower() and column["id"] != skip for column in columns):
        raise SheetError(f"A column is already called {name}")


def _column_id() -> str:
    return "c" + uuid.uuid4().hex[:8]


def _columns(value: Any) -> list[dict]:
    """New columns from ``[{name, type, default?}]``."""
    if not isinstance(value, list) or not value:
        raise SheetError("Columns must be a list of {name, type}")
    if len(value) > MAX_COLUMNS:
        raise SheetError(f"A sheet has at most {MAX_COLUMNS} columns")
    made: list[dict] = []
    for spec in value:
        if not isinstance(spec, dict) or set(spec) - {"name", "type", "default"} or not {"name", "type"} <= set(spec):
            raise SheetError("Columns must be a list of {name, type}")
        name, kind = _name(spec["name"]), _type(spec["type"])
        _unique(made, name)
        made.append({"id": _column_id(), "name": name, "type": kind, "default": _default(spec.get("default"), kind)})
    return made


def _cells(value: Any) -> dict:
    if value is None:
        return {}
    if not isinstance(value, dict):
        raise SheetError("Cells must be an object of column IDs")
    return value


def _typed(columns: list[dict], cells: dict) -> dict:
    """Validated `cells` (column ID -> value; None clears) against `columns`."""
    by_id = {column["id"]: column for column in columns}
    result = {}
    for key, value in cells.items():
        if key not in by_id:
            raise SheetError(f"Unknown column {key}")
        result[key] = _cell(by_id[key], value)
    return result


# ------------------------------------------------------------------------------- reads

def _props(row: sqlite3.Row) -> dict:
    return json.loads(row["properties"])


def _subject_names(conn: sqlite3.Connection) -> dict[int, str]:
    return {row["id"]: row["name"] for row in conn.execute("SELECT id, name FROM study_subjects")}


def _head(row: sqlite3.Row, names: dict[int, str]) -> dict:
    props = _props(row)
    subject = props.get("subject_id")
    live = subject if subject in names else None
    return {"id": props["number"], "title": row["text"], "subject_id": live,
            "subject": names.get(live) if live is not None else None, "template": props.get("template"),
            "revision": props["revision"], "created_at": row["created_at"], "updated_at": row["updated_at"]}


def _column_out(column: dict) -> dict:
    return {"id": column["id"], "name": column["name"], "type": column["type"], "default": column.get("default")}


def _rows(conn: sqlite3.Connection, root_id: str) -> list[sqlite3.Row]:
    return conn.execute("SELECT * FROM blocks WHERE parent_id=? AND type='sheet_row' AND deleted_at IS NULL "
                        "ORDER BY order_key, id", (root_id,)).fetchall()


def _read(conn: sqlite3.Connection):
    return nullcontext() if conn.in_transaction else transaction(conn)


def list_sheets(conn: sqlite3.Connection, subject_id: int | None = None) -> list[dict]:
    """Live sheets, most recently edited first; `subject_id` keeps one class's."""
    with _read(conn):
        names = _subject_names(conn)
        counts = dict(conn.execute("SELECT parent_id, COUNT(*) FROM blocks WHERE type='sheet_row' AND deleted_at IS NULL "
                                   "AND parent_id IN (SELECT id FROM blocks WHERE type='sheet' AND parent_id IS NULL) "
                                   "GROUP BY parent_id").fetchall())
        rows = conn.execute(f"{_SELECT} ORDER BY updated_at DESC, json_extract(properties,'$.number') DESC").fetchall()
    found = []
    for row in rows:
        head = _head(row, names)
        if subject_id is not None and head["subject_id"] != subject_id:
            continue
        found.append({**head, "column_count": len(_props(row)["columns"]), "row_count": counts.get(row["id"], 0)})
    return found


def _block(conn: sqlite3.Connection, number: Any) -> sqlite3.Row:
    row = conn.execute(f"{_SELECT} AND json_extract(properties,'$.number')=?", (_id(number),)).fetchone()
    if row is None:
        raise SheetError("Sheet not found", 404)
    return row


def _full(conn: sqlite3.Connection, row: sqlite3.Row) -> dict:
    columns = _props(row)["columns"]
    known = {column["id"] for column in columns}
    rows = []
    for item in _rows(conn, row["id"]):
        cells = _props(item).get("cells") or {}
        rows.append({"id": item["id"], "cells": {key: value for key, value in cells.items() if key in known},
                     "created_at": item["created_at"], "updated_at": item["updated_at"]})
    return {**_head(row, _subject_names(conn)), "columns": [_column_out(column) for column in columns], "rows": rows}


def get(conn: sqlite3.Connection, number: Any) -> dict:
    """One sheet: its head, ``columns`` and ``rows`` (``{id, cells, created_at, updated_at}``) in order."""
    with _read(conn):
        return _full(conn, _block(conn, number))


def templates() -> list[dict]:
    """The built-in templates: ``[{id, name, description, columns}]``."""
    return [{"id": key, "name": item["name"], "description": item["description"],
             "columns": [{"name": c["name"], "type": c["type"], "default": c.get("default")} for c in item["columns"]]}
            for key, item in TEMPLATES.items()]


# ------------------------------------------------------------------------------ writes

def _apply(conn: sqlite3.Connection, ops: list[dict]) -> None:
    try:
        blocks.transact(conn, ops)
    except blocks.BlockError as exc:
        raise SheetError(str(exc), exc.status) from None


def _current(conn: sqlite3.Connection, number: Any, revision: Any) -> sqlite3.Row:
    row = _block(conn, number)
    if type(revision) is not int or _props(row)["revision"] != revision:
        raise SheetError(CONFLICT, 409)
    return row


def _today(today: date | None) -> str:
    return (today or date.today()).isoformat()


def _filled(columns: list[dict], cells: dict, today: date | None) -> dict:
    """New-row cells: `cells` plus each date column's ``today`` default it does not set."""
    filled = {key: value for key, value in cells.items() if value is not None}
    for column in columns:
        if column.get("default") == "today" and column["id"] not in cells:
            filled[column["id"]] = _today(today)
    return filled


def _row_op(root_id: str, columns: list[dict], cells: dict, **place: Any) -> dict:
    return {"op": "insert", "id": str(uuid.uuid4()), "type": "sheet_row", "parent": root_id,
            "text": row_text(columns, cells), "props": {"cells": cells}, **place}


def _retext(conn: sqlite3.Connection, root_id: str, columns: list[dict], convert: dict | None = None) -> list[dict]:
    """Ops rewriting every row whose cells or text no longer match `columns` (`convert`: column ID -> new type)."""
    known = {column["id"] for column in columns}
    ops = []
    for item in _rows(conn, root_id):
        old = _props(item).get("cells") or {}
        cells = {key: value for key, value in old.items() if key in known}
        for key, kind in (convert or {}).items():
            if key in cells:
                cells[key] = _converted(cells[key], kind)
        if cells != old:
            ops.append({"op": "set", "id": item["id"], "props": {"cells": cells}})
        text = row_text(columns, cells)
        if text != item["text"]:
            ops.append({"op": "text", "id": item["id"], "text": text})
    return ops


def _converted(value: Any, kind: str) -> Any:
    if kind == "text":
        return _display(value)
    if kind == "number":
        return parse_number(value) if isinstance(value, str) else value
    return parse_date(value) if isinstance(value, str) else None


def _next_number(conn: sqlite3.Connection) -> int:
    return conn.execute("SELECT COALESCE(MAX(json_extract(properties,'$.number')),0)+1 FROM blocks "
                        "WHERE type='sheet' AND parent_id IS NULL").fetchone()[0]


def create(conn: sqlite3.Connection, title: Any = None, *, subject_id: Any = None, columns: Any = None,
           template: Any = None, rows: list[dict] | None = None, today: date | None = None) -> dict:
    """A new sheet from `columns` (``[{name, type, default?}]``), a `template`, or two text columns.

    `rows` (Python callers such as the importer) are cell lists in column order.
    """
    if template is not None:
        if template not in TEMPLATES:
            raise SheetError(f"Unknown template {template}")
        if columns is not None:
            raise SheetError("Give columns or a template, not both")
        columns = [dict(column) for column in TEMPLATES[template]["columns"]]
        name = _title(TEMPLATES[template]["name"] if title is None else title)
    else:
        name = _title("Untitled sheet" if title is None else title)
    made = _columns(list(DEFAULT_COLUMNS) if columns is None else columns)
    if rows is not None and len(rows) > MAX_ROWS:
        raise SheetError(f"A sheet has at most {MAX_ROWS} rows")
    typed = [_typed(made, {column["id"]: value for column, value in zip(made, values)}) for values in rows or []]
    with (nullcontext() if conn.in_transaction else transaction(conn, immediate=True)):
        subject = _subject(conn, subject_id)
        number, root = _next_number(conn), str(uuid.uuid4())
        props = {"number": number, "revision": 1, "columns": made}
        if subject is not None:
            props["subject_id"] = subject
        if template is not None:
            props["template"] = template
        ops = [{"op": "insert", "id": root, "type": "sheet", "parent": None, "text": name, "props": props}]
        ops.extend(_row_op(root, made, _filled(made, cells, today)) for cells in typed)
        _apply(conn, ops)
        return _full(conn, _block(conn, number))


def save(conn: sqlite3.Connection, number: Any, revision: Any, *, title: Any = _UNSET, subject_id: Any = _UNSET) -> dict:
    """Rename a sheet or change its class (``subject_id=None`` detaches it)."""
    name = _UNSET if title is _UNSET else _title(title)
    with transaction(conn, immediate=True):
        row = _current(conn, number, revision)
        props: dict[str, Any] = {"revision": revision + 1}
        if subject_id is not _UNSET:
            props["subject_id"] = _subject(conn, subject_id)
        ops: list[dict] = []
        if name is not _UNSET and name != row["text"]:
            ops.append({"op": "text", "id": row["id"], "text": name})
        ops.append({"op": "set", "id": row["id"], "props": props})
        _apply(conn, ops)
        return _full(conn, _block(conn, number))


def delete(conn: sqlite3.Connection, number: Any, revision: Any) -> None:
    """Move a sheet (with its rows) to Trash."""
    with transaction(conn, immediate=True):
        row = _current(conn, number, revision)
        _apply(conn, [{"op": "delete", "id": row["id"]}])


def _edit(conn: sqlite3.Connection, number: Any, revision: Any, change) -> dict:
    """Run `change(row, columns)` -> ops on the current sheet; one transaction, one revision."""
    with transaction(conn, immediate=True):
        row = _current(conn, number, revision)
        ops = change(row, _props(row)["columns"])
        ops.append({"op": "set", "id": row["id"], "props": {"revision": revision + 1}})
        _apply(conn, ops)
        return _full(conn, _block(conn, number))


def _find_column(columns: list[dict], column: Any) -> int:
    index = next((i for i, item in enumerate(columns) if item["id"] == column), None)
    if index is None:
        raise SheetError("Column not found", 404)
    return index


def _after_column(columns: list[dict], after: Any) -> int:
    """The index a column placed after `after` (None: first) takes."""
    return 0 if after is None else _find_column(columns, after) + 1


def _set_columns(row: sqlite3.Row, columns: list[dict]) -> dict:
    return {"op": "set", "id": row["id"], "props": {"columns": columns}}


def add_column(conn: sqlite3.Connection, number: Any, revision: Any, name: Any, type: Any, *, default: Any = None,
               after: Any = _UNSET) -> dict:
    """Add a column at the end, or after the column `after` (None: first)."""
    name, kind = _name(name), _type(type)
    default = _default(default, kind)

    def change(row, columns):
        if len(columns) >= MAX_COLUMNS:
            raise SheetError(f"A sheet has at most {MAX_COLUMNS} columns")
        _unique(columns, name)
        index = len(columns) if after is _UNSET else _after_column(columns, after)
        updated = [*columns[:index], {"id": _column_id(), "name": name, "type": kind, "default": default}, *columns[index:]]
        return [_set_columns(row, updated), *_retext(conn, row["id"], updated)]
    return _edit(conn, number, revision, change)


def save_column(conn: sqlite3.Connection, number: Any, revision: Any, column: Any, *, name: Any = None,
                type: Any = None, default: Any = _UNSET) -> dict:
    """Rename a column, change its type (every filled cell must convert) or its default."""
    name = None if name is None else _name(name)
    kind = None if type is None else _type(type)

    def change(row, columns):
        index = _find_column(columns, column)
        current = dict(columns[index])
        if name is not None:
            _unique(columns, name, skip=current["id"])
            current["name"] = name
        convert = {}
        if kind is not None and kind != current["type"]:
            failed = 0
            for item in _rows(conn, row["id"]):
                cells = _props(item).get("cells") or {}
                if current["id"] in cells and _converted(cells[current["id"]], kind) is None:
                    failed += 1
            if failed:
                raise SheetError(f"{current['name']} has {failed} {'cell' if failed == 1 else 'cells'} that cannot become {kind}")
            current["type"] = kind
            convert[current["id"]] = kind
            if kind != "date":
                current["default"] = None
        if default is not _UNSET:
            current["default"] = _default(default, current["type"])
        updated = [*columns[:index], current, *columns[index + 1:]]
        return [_set_columns(row, updated), *_retext(conn, row["id"], updated, convert)]
    return _edit(conn, number, revision, change)


def delete_column(conn: sqlite3.Connection, number: Any, revision: Any, column: Any) -> dict:
    """Remove a column and its cells (a sheet keeps at least one column)."""
    def change(row, columns):
        index = _find_column(columns, column)
        if len(columns) == 1:
            raise SheetError("A sheet keeps at least one column")
        updated = [*columns[:index], *columns[index + 1:]]
        return [_set_columns(row, updated), *_retext(conn, row["id"], updated)]
    return _edit(conn, number, revision, change)


def move_column(conn: sqlite3.Connection, number: Any, revision: Any, column: Any, after: Any) -> dict:
    """Place a column after the column `after` (None: first)."""
    def change(row, columns):
        moving = columns[_find_column(columns, column)]
        rest = [item for item in columns if item["id"] != moving["id"]]
        if after == moving["id"]:
            raise SheetError("A column cannot move after itself")
        index = _after_column(rest, after)
        updated = [*rest[:index], moving, *rest[index:]]
        return [_set_columns(row, updated), *_retext(conn, row["id"], updated)]
    return _edit(conn, number, revision, change)


def _find_row(conn: sqlite3.Connection, root_id: str, row_id: Any) -> sqlite3.Row:
    found = conn.execute("SELECT * FROM blocks WHERE id=? AND parent_id=? AND type='sheet_row' AND deleted_at IS NULL",
                         (row_id, root_id)).fetchone() if isinstance(row_id, str) else None
    if found is None:
        raise SheetError("Row not found", 404)
    return found


def add_row(conn: sqlite3.Connection, number: Any, revision: Any, cells: Any = None, *, after: Any = _UNSET,
            today: date | None = None) -> dict:
    """Add a row at the end, or after the row `after` (None: first); unset ``today`` dates get today."""
    given = _cells(cells)

    def change(row, columns):
        typed = _typed(columns, given)
        count = conn.execute("SELECT COUNT(*) FROM blocks WHERE parent_id=? AND type='sheet_row' AND deleted_at IS NULL",
                             (row["id"],)).fetchone()[0]
        if count >= MAX_ROWS:
            raise SheetError(f"A sheet has at most {MAX_ROWS} rows")
        place = {}
        if after is not _UNSET:
            place["after"] = None if after is None else _find_row(conn, row["id"], after)["id"]
        return [_row_op(row["id"], columns, _filled(columns, typed, today), **place)]
    return _edit(conn, number, revision, change)


def save_row(conn: sqlite3.Connection, number: Any, revision: Any, row_id: Any, cells: Any) -> dict:
    """Change some cells of a row (a None value clears that cell)."""
    given = _cells(cells)

    def change(row, columns):
        item = _find_row(conn, row["id"], row_id)
        typed = _typed(columns, given)
        merged = {**(_props(item).get("cells") or {}), **typed}
        merged = {key: value for key, value in merged.items() if value is not None}
        ops = [{"op": "set", "id": item["id"], "props": {"cells": merged}}]
        text = row_text(columns, merged)
        if text != item["text"]:
            ops.append({"op": "text", "id": item["id"], "text": text})
        return ops
    return _edit(conn, number, revision, change)


def delete_row(conn: sqlite3.Connection, number: Any, revision: Any, row_id: Any) -> dict:
    def change(row, columns):
        return [{"op": "delete", "id": _find_row(conn, row["id"], row_id)["id"]}]
    return _edit(conn, number, revision, change)


def move_row(conn: sqlite3.Connection, number: Any, revision: Any, row_id: Any, after: Any) -> dict:
    """Place a row after the row `after` (None: first)."""
    def change(row, columns):
        item = _find_row(conn, row["id"], row_id)
        if after == item["id"]:
            raise SheetError("A row cannot move after itself")
        target = None if after is None else _find_row(conn, row["id"], after)["id"]
        return [{"op": "move", "id": item["id"], "parent": row["id"], "after": target}]
    return _edit(conn, number, revision, change)


def setup_quant(conn: sqlite3.Connection, today: date | None = None) -> dict:
    """Make sure the Quant class and its tricks log exist; running it again changes nothing.

    ``{subject_id, created_subject, created_sheet, sheet}``.
    """
    with (nullcontext() if conn.in_transaction else transaction(conn, immediate=True)):
        found = conn.execute("SELECT id FROM study_subjects WHERE name=? COLLATE NOCASE ORDER BY id LIMIT 1",
                             (QUANT_SUBJECT,)).fetchone()
        subject = found["id"] if found else conn.execute("INSERT INTO study_subjects(name) VALUES (?)",
                                                         (QUANT_SUBJECT,)).lastrowid
        existing = next((item for item in list_sheets(conn, subject)
                         if item["template"] == QUANT_TEMPLATE), None)
        sheet = get(conn, existing["id"]) if existing else create(
            conn, QUANT_SHEET, subject_id=subject, template=QUANT_TEMPLATE, today=today)
    return {"subject_id": subject, "created_subject": found is None, "created_sheet": existing is None, "sheet": sheet}


# ------------------------------------------------------------------------- HTTP writes

#: POST /api/sheets/<op>: (allowed fields, required fields).
WRITES: dict[str, tuple[frozenset, frozenset]] = {
    "create": (frozenset({"title", "subject_id", "columns", "template"}), frozenset()),
    "save": (frozenset({"id", "revision", "title", "subject_id"}), frozenset({"id", "revision"})),
    "delete": (frozenset({"id", "revision"}), frozenset({"id", "revision"})),
    "quant": (frozenset(), frozenset()),
    "columns/add": (frozenset({"id", "revision", "name", "type", "default", "after"}), frozenset({"id", "revision", "name", "type"})),
    "columns/save": (frozenset({"id", "revision", "column", "name", "type", "default"}), frozenset({"id", "revision", "column"})),
    "columns/delete": (frozenset({"id", "revision", "column"}), frozenset({"id", "revision", "column"})),
    "columns/move": (frozenset({"id", "revision", "column", "after"}), frozenset({"id", "revision", "column", "after"})),
    "rows/add": (frozenset({"id", "revision", "cells", "after"}), frozenset({"id", "revision"})),
    "rows/save": (frozenset({"id", "revision", "row", "cells"}), frozenset({"id", "revision", "row", "cells"})),
    "rows/delete": (frozenset({"id", "revision", "row"}), frozenset({"id", "revision", "row"})),
    "rows/move": (frozenset({"id", "revision", "row", "after"}), frozenset({"id", "revision", "row", "after"})),
}


def write(conn: sqlite3.Connection, op: str, body: dict) -> dict:
    """One ``POST /api/sheets/<op>`` body, as rika-server answers it."""
    allowed, required = WRITES[op]
    if set(body) - allowed or required - set(body):
        raise SheetError("Unexpected or missing sheet fields")
    pick = {key: body[key] for key in ("after", "default", "subject_id", "title") if key in body}
    if op == "create":
        return create(conn, body.get("title"), subject_id=body.get("subject_id"), columns=body.get("columns"),
                      template=body.get("template"))
    if op == "quant":
        return setup_quant(conn)
    number, revision = body["id"], body["revision"]
    if op == "save":
        return save(conn, number, revision, **pick)
    if op == "delete":
        delete(conn, number, revision)
        return {"ok": True}
    if op == "columns/add":
        return add_column(conn, number, revision, body["name"], body["type"], **pick)
    if op == "columns/save":
        return save_column(conn, number, revision, body["column"], name=body.get("name"), type=body.get("type"), **pick)
    if op == "columns/delete":
        return delete_column(conn, number, revision, body["column"])
    if op == "columns/move":
        return move_column(conn, number, revision, body["column"], body["after"])
    if op == "rows/add":
        return add_row(conn, number, revision, body.get("cells"), **pick)
    if op == "rows/save":
        return save_row(conn, number, revision, body["row"], body["cells"])
    if op == "rows/delete":
        return delete_row(conn, number, revision, body["row"])
    return move_row(conn, number, revision, body["row"], body["after"])


_ONE = re.compile(r"/api/sheets/([1-9][0-9]{0,15})")


def read(conn: sqlite3.Connection, path: str, query: dict[str, str]) -> dict | None:
    """One ``GET /api/sheets...`` answer as rika-server gives it (None: not a sheets read)."""
    if path == "/api/sheets":
        if set(query) - {"subject_id"}:
            raise SheetError("Sheets are filtered only by subject_id")
        subject = query.get("subject_id")
        if subject is not None and not re.fullmatch(r"[1-9][0-9]{0,15}", subject):
            raise SheetError("Expected a study subject ID")
        return {"sheets": list_sheets(conn, None if subject is None else int(subject))}
    if path == "/api/sheets/templates":
        if query:
            raise SheetError("This route does not accept query parameters")
        return {"templates": templates()}
    found = _ONE.fullmatch(path)
    if found is None:
        return None
    if query:
        raise SheetError("This route does not accept query parameters")
    return get(conn, int(found[1]))
