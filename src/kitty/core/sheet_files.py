"""Sheets in and out of files: CSV and XLSX import (preview, then confirm) and export.

Import reads a CSV text or an XLSX workbook (its first worksheet or a chosen one) into a
table, detects a header row, infers each column's type (``number`` when every filled cell
is a number, ``date`` when every filled cell is a date, else ``text``). Zero-padded IDs,
explicit leading plus signs and date-time text stay text unless a type is explicitly chosen.
It either shows the
first rows (`preview`, which writes nothing) or creates a new sheet (`import_sheet`) with
the same typing, optionally overridden per column. Workbooks are read with the standard
library only: the package is a ZIP of XML parts, every part's size is capped before it is
read, and only cached cell values are taken (formulas never run).

Export writes CSV whose text cells that start with ``= + - @`` get a leading quote, as
`kitty export` does (kitty.core.export), and XLSX whose text cells are inline strings, so a
spreadsheet shows them as text and never evaluates them.
"""
from __future__ import annotations

import base64
import binascii
import csv
import io
import re
import sqlite3
import zipfile
from datetime import date, timedelta
from posixpath import normpath
from typing import Any, Iterator
from xml.etree import ElementTree
from xml.sax.saxutils import escape, quoteattr

from kitty.core import sheets
from kitty.core.export import escape_cell
from kitty.core.sheets import SheetError

MAX_CSV = 2 * 1024 * 1024
MAX_XLSX = 5 * 1024 * 1024
#: Largest uncompressed XML part read from a workbook.
MAX_PART = 64 * 1024 * 1024
PREVIEW_ROWS = 20
FORMATS = ("csv", "xlsx")
PREVIEW_FIELDS = frozenset({"format", "data", "sheet", "header"})
IMPORT_FIELDS = PREVIEW_FIELDS | {"title", "subject_id", "columns"}
DELIMITERS = (",", ";", "\t")
XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
CSV_TYPE = "text/csv; charset=utf-8"
_ISO = re.compile(r"([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})")
_ISO_TIME = re.compile(r"([0-9]{4})-([0-9]{2})-([0-9]{2})[T ][0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]+)?)?(?:Z|[+-][0-9]{2}:?[0-9]{2})?")
_YMD = re.compile(r"([0-9]{4})/([0-9]{1,2})/([0-9]{1,2})")
_SLASH = re.compile(r"([0-9]{1,2})/([0-9]{1,2})/([0-9]{4})")
_DOTTED = re.compile(r"([0-9]{1,2})\.([0-9]{1,2})\.([0-9]{4})")
_ILLEGAL_XML = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]")
_SHEET_NAME = re.compile(r"[\[\]:*?/\\]")
_CELL_REF = re.compile(r"([A-Z]{1,3})([0-9]+)")
#: Built-in XLSX number formats that show a date (14-17, 22: date and date-time).
_DATE_FORMATS = frozenset({14, 15, 16, 17, 22})


class _Date(str):
    """A workbook cell its style shows as a date: already ``YYYY-MM-DD``."""


# --------------------------------------------------------------------------- reading

def _csv_rows(text: str) -> list[list[Any]]:
    if not isinstance(text, str):
        raise SheetError("CSV data must be text")
    if len(text.encode("utf-8", "surrogatepass")) > MAX_CSV:
        raise SheetError("CSV files are limited to 2 MiB")
    if "\x00" in text:
        raise SheetError("This CSV could not be read: it contains NUL characters")
    text = text.removeprefix("\ufeff")
    first = next((line for line in text.splitlines() if line.strip()), "")
    delimiter = max(DELIMITERS, key=lambda mark: (first.count(mark), mark == ","))
    try:
        return [list(row) for row in csv.reader(io.StringIO(text, newline=""), delimiter=delimiter, strict=True)]
    except csv.Error as exc:
        raise SheetError(f"This CSV could not be read: {exc}") from None


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _part(package: zipfile.ZipFile, name: str) -> bytes | None:
    try:
        info = package.getinfo(name)
    except KeyError:
        return None
    if info.file_size > MAX_PART:
        raise SheetError("This XLSX workbook is too large to read")
    with package.open(info) as handle:
        data = handle.read(MAX_PART + 1)
    if len(data) > MAX_PART:
        raise SheetError("This XLSX workbook is too large to read")
    return data


def _xml(package: zipfile.ZipFile, name: str, required: bool = True) -> ElementTree.Element | None:
    data = _part(package, name)
    if data is None:
        if required:
            raise ValueError(f"missing {name}")
        return None
    return ElementTree.fromstring(data)


def _text_of(element: ElementTree.Element) -> str:
    """The text of a shared or inline string: its ``t``, or its rich runs' ``t`` (not phonetic runs)."""
    parts = []
    for child in element:
        name = _local(child.tag)
        if name == "t":
            parts.append(child.text or "")
        elif name == "r":
            parts.extend(item.text or "" for item in child if _local(item.tag) == "t")
    return "".join(parts)


def _is_date_format(code: str) -> bool:
    plain = re.sub(r'"[^"]*"|\[[^\]]*\]|\\.', "", code).lower()
    return "y" in plain or "d" in plain


def _date_styles(package: zipfile.ZipFile) -> set[int]:
    """Indexes into cellXfs whose number format shows a date."""
    styles = _xml(package, "xl/styles.xml", required=False)
    if styles is None:
        return set()
    custom = {int(item.get("numFmtId", "-1")): item.get("formatCode", "")
              for item in styles.iter() if _local(item.tag) == "numFmt"}
    found = set()
    for block in styles:
        if _local(block.tag) != "cellXfs":
            continue
        for index, xf in enumerate(item for item in block if _local(item.tag) == "xf"):
            fmt = int(xf.get("numFmtId", "0"))
            if fmt in _DATE_FORMATS or (fmt in custom and _is_date_format(custom[fmt])):
                found.add(index)
    return found


def _serial_date(serial: float, base: date) -> str | None:
    if not 0 <= serial < 2958466:
        return None
    try:
        return (base + timedelta(days=int(serial))).isoformat()
    except OverflowError:
        return None


def _column_index(ref: str | None, fallback: int) -> int:
    match = _CELL_REF.fullmatch(ref or "")
    if match is None:
        return fallback
    index = 0
    for letter in match[1]:
        index = index * 26 + ord(letter) - 64
    return index - 1


def _worksheet_rows(handle, shared: list[str], dates: set[int], base: date, warnings: dict) -> Iterator[list[Any]]:
    for _, element in ElementTree.iterparse(handle):
        if _local(element.tag) != "row":
            continue
        cells: dict[int, Any] = {}
        position = 0
        for cell in element:
            if _local(cell.tag) != "c":
                continue
            index = _column_index(cell.get("r"), position)
            position = index + 1
            kind, style = cell.get("t", "n"), int(cell.get("s", "0") or 0)
            raw = next((child.text for child in cell if _local(child.tag) == "v"), None)
            value: Any = None
            if kind == "s" and raw is not None:
                value = shared[int(raw)]
            elif kind == "inlineStr":
                value = next((_text_of(child) for child in cell if _local(child.tag) == "is"), None)
            elif kind == "str":
                value = raw
            elif kind == "b" and raw is not None:
                value = "TRUE" if raw.strip() == "1" else "FALSE"
            elif kind == "e":
                warnings["errors"] = warnings.get("errors", 0) + 1
            elif kind == "d" and raw:
                value = _Date(raw[:10]) if _ISO.fullmatch(raw[:10]) else raw
            elif raw is not None and raw.strip():
                number = sheets.parse_number(raw)
                if number is None:
                    value = raw
                elif style in dates and (day := _serial_date(number, base)) is not None:
                    value = _Date(day)
                else:
                    value = number
            if value is not None and value != "":
                cells[index] = value
        element.clear()
        if cells:
            width = max(cells) + 1
            yield [cells.get(index) for index in range(width)]


def _xlsx_rows(data: Any, chosen: Any) -> tuple[list[str], str, list[list[Any]], dict]:
    if not isinstance(data, str):
        raise SheetError("The XLSX file must be base64")
    try:
        raw = base64.b64decode(data, validate=True)
    except (binascii.Error, ValueError):
        raise SheetError("The XLSX file must be base64") from None
    if len(raw) > MAX_XLSX:
        raise SheetError("XLSX files are limited to 5 MiB")
    if chosen is not None and not isinstance(chosen, str):
        raise SheetError("Name the worksheet as text")
    try:
        package = zipfile.ZipFile(io.BytesIO(raw))
    except zipfile.BadZipFile:
        raise SheetError("This is not an XLSX workbook") from None
    warnings: dict = {}
    try:
        with package:
            workbook = _xml(package, "xl/workbook.xml")
            rels = _xml(package, "xl/_rels/workbook.xml.rels")
            targets = {item.get("Id"): item.get("Target", "") for item in rels if _local(item.tag) == "Relationship"}
            pr = next((item for item in workbook if _local(item.tag) == "workbookPr"), None)
            base = date(1904, 1, 1) if pr is not None and pr.get("date1904") in ("1", "true") else date(1899, 12, 30)
            listed = [(item.get("name", ""), next((value for key, value in item.attrib.items() if _local(key) == "id"), None))
                      for item in workbook.iter() if _local(item.tag) == "sheet"]
            names = [name for name, _ in listed]
            if not listed:
                raise SheetError("The workbook has no worksheets")
            name = names[0] if chosen is None else chosen
            if name not in names:
                raise SheetError(f"The workbook has no worksheet called {name}")
            target = targets[dict(listed)[name]]
            path = normpath(target.lstrip("/") if target.startswith("/") else f"xl/{target}")
            strings_part = _xml(package, "xl/sharedStrings.xml", required=False)
            shared = [] if strings_part is None else [_text_of(item) for item in strings_part if _local(item.tag) == "si"]
            dates = _date_styles(package)
            content = _part(package, path)
            if content is None:
                raise ValueError(f"missing {path}")
            rows = list(_worksheet_rows(io.BytesIO(content), shared, dates, base, warnings))
    except SheetError:
        raise
    except (ValueError, KeyError, IndexError, ElementTree.ParseError, zipfile.BadZipFile, OSError, EOFError,
            RuntimeError, NotImplementedError):
        raise SheetError("This XLSX workbook could not be read") from None
    return names, name, rows, warnings


# ------------------------------------------------------------------------ inference

def _blank(value: Any) -> bool:
    return value is None or (isinstance(value, str) and not value.strip())


def _date_parts(value: str) -> tuple[str, int, int, int] | None:
    """(style, a, b, year) of a date-looking text: style iso (a=month, b=day), slash (a/b/year) or dotted (day.month.year)."""
    text = value.strip()
    for pattern in (_ISO, _YMD):
        match = pattern.fullmatch(text)
        if match:
            return "iso", int(match[2]), int(match[3]), int(match[1])
    match = _ISO_TIME.fullmatch(text)
    if match:
        return "iso", int(match[2]), int(match[3]), int(match[1])
    match = _SLASH.fullmatch(text)
    if match:
        return "slash", int(match[1]), int(match[2]), int(match[3])
    match = _DOTTED.fullmatch(text)
    if match:
        return "iso", int(match[2]), int(match[1]), int(match[3])
    return None


def _day_first(values: list[Any]) -> bool | None:
    """How the column's slash dates read: day first, month first, or None when they cannot all be dates."""
    firsts, seconds = [], []
    for value in values:
        if isinstance(value, _Date) or not isinstance(value, str):
            continue
        parts = _date_parts(value)
        if parts and parts[0] == "slash":
            firsts.append(parts[1])
            seconds.append(parts[2])
    day_first = any(first > 12 for first in firsts)
    if day_first and any(second > 12 for second in seconds):
        return None
    return day_first


def _as_date(value: Any, day_first: bool | None) -> str | None:
    if isinstance(value, _Date):
        return str(value)
    if not isinstance(value, str) or day_first is None:
        return None
    parts = _date_parts(value)
    if parts is None:
        return None
    style, a, b, year = parts
    month, day = (b, a) if style == "slash" and day_first else (a, b)
    try:
        return date(year, month, day).isoformat()
    except ValueError:
        return None


def _as_number(value: Any) -> int | float | None:
    if isinstance(value, _Date):
        return None
    return sheets.parse_number(value)


def _infer(values: list[Any]) -> str:
    filled = [value for value in values if not _blank(value)]
    if not filled:
        return "text"
    # Inference must not discard meaningful spelling or the time of day. Explicit
    # column overrides still use the permissive conversion functions below.
    for value in filled:
        if isinstance(value, str):
            text = value.strip()
            if (text.startswith("+") or _ISO_TIME.fullmatch(text)
                    or (re.match(r"-?0[0-9]", text) and _as_number(value) is not None)):
                return "text"
    if all(_as_number(value) is not None for value in filled):
        return "number"
    day_first = _day_first(filled)
    if all(_as_date(value, day_first) is not None for value in filled):
        return "date"
    return "text"


def _is_label(value: Any) -> bool:
    return (isinstance(value, str) and not isinstance(value, _Date) and bool(value.strip())
            and sheets.parse_number(value) is None and _date_parts(value) is None)


def _detect_header(rows: list[list[Any]]) -> bool:
    first = rows[0]
    labels = [value.strip().lower() for value in first if _is_label(value)]
    return len(labels) == len(first) and len(set(labels)) == len(labels)


def _names(first: list[Any] | None, width: int) -> list[str]:
    names: list[str] = []
    for index in range(width):
        value = first[index] if first is not None and index < len(first) else None
        name = (value if isinstance(value, str) else "" if value is None else sheets.number_text(value)).strip()
        name = " ".join(name.split())[:sheets.MAX_NAME] or f"Column {index + 1}"
        candidate, suffix = name, 2
        while candidate.lower() in {item.lower() for item in names}:
            candidate = f"{name[:sheets.MAX_NAME - 4]} {suffix}"
            suffix += 1
        names.append(candidate)
    return names


def _convert(value: Any, kind: str, day_first: bool | None, warnings: dict) -> Any:
    if _blank(value):
        return None
    if kind == "number":
        return _as_number(value)
    if kind == "date":
        return _as_date(value, day_first)
    text = str(value) if isinstance(value, str) else sheets.number_text(value)
    if len(text) > sheets.MAX_CELL:
        warnings["cut"] = warnings.get("cut", 0) + 1
        text = text[:sheets.MAX_CELL]
    return text


# ----------------------------------------------------------------------------- flow

def _fields(body: Any, allowed: frozenset) -> None:
    if not isinstance(body, dict) or set(body) - allowed or not {"format", "data"} <= set(body):
        raise SheetError("Unexpected or missing import fields")


def _table(body: dict) -> dict:
    """The read, typed table of an import body: names, columns, rows, counts and warnings."""
    kind = body["format"]
    if kind not in FORMATS:
        raise SheetError("Import a csv or xlsx file")
    header = body.get("header")
    if header is not None and type(header) is not bool:
        raise SheetError("Header must be true or false")
    if kind == "csv":
        if body.get("sheet") is not None:
            raise SheetError("Only workbooks have worksheets")
        names, chosen, raw, warnings = [], None, _csv_rows(body["data"]), {}
    else:
        names, chosen, raw, warnings = _xlsx_rows(body["data"], body.get("sheet"))
    rows = [row for row in raw if any(not _blank(value) for value in row)]
    skipped = len(raw) - len(rows)
    if not rows:
        raise SheetError("The file has no rows")
    width = max(len(row) for row in rows)
    if width > sheets.MAX_COLUMNS:
        raise SheetError(f"A sheet has at most {sheets.MAX_COLUMNS} columns; this file has {width}")
    has_header = _detect_header(rows) if header is None else header
    data = [row + [None] * (width - len(row)) for row in (rows[1:] if has_header else rows)]
    if len(data) > sheets.MAX_ROWS:
        raise SheetError(f"A sheet has at most {sheets.MAX_ROWS} rows; this file has {len(data)}")
    columns = [{"name": name, "type": _infer([row[index] for row in data])}
               for index, name in enumerate(_names(rows[0] if has_header else None, width))]
    return {"format": kind, "sheets": names, "sheet": chosen, "header": has_header, "columns": columns, "data": data,
            "skipped": skipped, "warnings": warnings}


def _typed_rows(table: dict, columns: list[dict]) -> list[list[Any]]:
    data, warnings = table["data"], table["warnings"]
    result = [[None] * len(columns) for _ in data]
    for index, column in enumerate(columns):
        values = [row[index] for row in data]
        day_first = _day_first([value for value in values if not _blank(value)])
        failed = 0
        for position, value in enumerate(values):
            converted = _convert(value, column["type"], day_first, warnings)
            if converted is None and not _blank(value):
                failed += 1
            result[position][index] = converted
        if failed:
            raise SheetError(f"{column['name']} has {failed} {'cell' if failed == 1 else 'cells'} that cannot become {column['type']}")
    return result


def _messages(warnings: dict) -> list[str]:
    found = []
    if warnings.get("cut"):
        found.append(f"{warnings['cut']} long cells were cut to {sheets.MAX_CELL} characters")
    if warnings.get("errors"):
        found.append(f"{warnings['errors']} error cells (such as #N/A) were left empty")
    return found


def preview(body: Any) -> dict:
    """What importing `body` would create, with its first rows typed; writes nothing."""
    _fields(body, PREVIEW_FIELDS)
    table = _table(body)
    rows = _typed_rows(table, table["columns"])
    return {"format": table["format"], "sheets": table["sheets"], "sheet": table["sheet"], "header": table["header"],
            "columns": table["columns"], "rows": rows[:PREVIEW_ROWS], "total_rows": len(rows),
            "skipped": table["skipped"], "warnings": _messages(table["warnings"])}


def _overrides(value: Any, width: int) -> list[dict]:
    if not isinstance(value, list) or len(value) != width:
        raise SheetError(f"Columns must list all {width} columns as {{name, type}}")
    for item in value:
        if not isinstance(item, dict) or set(item) != {"name", "type"}:
            raise SheetError(f"Columns must list all {width} columns as {{name, type}}")
        if item["type"] not in sheets.TYPES:
            raise SheetError(f"Column type must be one of {', '.join(sheets.TYPES)}")
    return value


def import_sheet(conn: sqlite3.Connection, body: Any) -> dict:
    """Create a sheet from an import body (`preview`'s fields plus ``title``, ``subject_id`` and ``columns``)."""
    _fields(body, IMPORT_FIELDS)
    table = _table(body)
    columns = table["columns"] if body.get("columns") is None else _overrides(body["columns"], len(table["columns"]))
    rows = _typed_rows(table, columns)
    return sheets.create(conn, body.get("title") or "Imported sheet", subject_id=body.get("subject_id"),
                         columns=[{"name": column["name"], "type": column["type"]} for column in columns], rows=rows)


# --------------------------------------------------------------------------- export

def _filename(title: str, extension: str) -> str:
    stem = re.sub(r"[^A-Za-z0-9._ -]+", "", title).strip(" .") or "sheet"
    return f"{stem[:80]}.{extension}"


def _table_of(sheet: dict) -> tuple[list[dict], list[list[Any]]]:
    columns = sheet["columns"]
    return columns, [[row["cells"].get(column["id"]) for column in columns] for row in sheet["rows"]]


def _csv(sheet: dict) -> bytes:
    columns, rows = _table_of(sheet)
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow([escape_cell(column["name"]) for column in columns])
    for row in rows:
        writer.writerow(["" if value is None else escape_cell(value) if isinstance(value, str) else sheets.number_text(value)
                         for value in row])
    return ("\ufeff" + out.getvalue()).encode("utf-8")


def _x(text: str) -> str:
    return escape(_ILLEGAL_XML.sub("", text))


def _ref(index: int, row: int) -> str:
    letters = ""
    index += 1
    while index:
        index, rest = divmod(index - 1, 26)
        letters = chr(65 + rest) + letters
    return f"{letters}{row}"


def _inline(ref: str, text: str, style: int = 0) -> str:
    styled = f' s="{style}"' if style else ""
    return f'<c r="{ref}" t="inlineStr"{styled}><is><t xml:space="preserve">{_x(text)}</t></is></c>'


def _xlsx(sheet: dict) -> bytes:
    columns, rows = _table_of(sheet)
    epoch = date(1899, 12, 30)
    lines = ['<row r="1">' + "".join(_inline(_ref(i, 1), column["name"], 2) for i, column in enumerate(columns)) + "</row>"]
    for number, row in enumerate(rows, 2):
        cells = []
        for index, (column, value) in enumerate(zip(columns, row)):
            ref = _ref(index, number)
            if value is None:
                continue
            if column["type"] == "date" and isinstance(value, str):
                cells.append(f'<c r="{ref}" s="1"><v>{(date.fromisoformat(value) - epoch).days}</v></c>')
            elif isinstance(value, str):
                cells.append(_inline(ref, value))
            else:
                cells.append(f'<c r="{ref}"><v>{sheets.number_text(value)}</v></c>')
        lines.append(f'<row r="{number}">{"".join(cells)}</row>')
    name = " ".join(_SHEET_NAME.sub(" ", _ILLEGAL_XML.sub("", sheet["title"]).replace("'", " ")).split())[:31] or "Sheet"
    main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    pkg = "http://schemas.openxmlformats.org/package/2006/relationships"
    parts = {
        "[Content_Types].xml": (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            '</Types>'),
        "_rels/.rels": (
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="{pkg}">'
            f'<Relationship Id="rId1" Type="{rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
        "xl/workbook.xml": (
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="{main}" xmlns:r="{rel}">'
            f'<sheets><sheet name={quoteattr(name)} sheetId="1" r:id="rId1"/></sheets></workbook>'),
        "xl/_rels/workbook.xml.rels": (
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="{pkg}">'
            f'<Relationship Id="rId1" Type="{rel}/worksheet" Target="worksheets/sheet1.xml"/>'
            f'<Relationship Id="rId2" Type="{rel}/styles" Target="styles.xml"/></Relationships>'),
        "xl/styles.xml": (
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="{main}">'
            '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
            '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
            '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
            '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
            '<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
            '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>'
            '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'),
        "xl/worksheets/sheet1.xml": (
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="{main}">'
            f'<sheetData>{"".join(lines)}</sheetData></worksheet>'),
    }
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as package:
        for part, content in parts.items():
            package.writestr(part, content)
    return out.getvalue()


def export(conn: sqlite3.Connection, number: Any, kind: str) -> tuple[bytes, str, str]:
    """``(bytes, content type, file name)`` of one sheet as ``csv`` or ``xlsx``."""
    sheet = sheets.get(conn, number)
    if kind == "csv":
        return _csv(sheet), CSV_TYPE, _filename(sheet["title"], "csv")
    return _xlsx(sheet), XLSX_TYPE, _filename(sheet["title"], "xlsx")
