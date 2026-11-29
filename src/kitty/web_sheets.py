"""Sheets routes that stay on the worker: importing files and exporting them.

POST /api/sheets/import/preview {format, data, sheet?, header?}     what importing would create
POST /api/sheets/import         {... preview fields, title?, subject_id?, columns?}  a new sheet
GET  /api/sheets/<n>/export.csv  formula-safe CSV download
GET  /api/sheets/<n>/export.xlsx XLSX download

Every other Sheets route is answered by rika-server (server/src/sheets/), with
kitty.core.sheets as its reference.
"""
from __future__ import annotations

import re

from kitty.core import sheet_files, sheets

_EXPORT = re.compile(r"/api/sheets/([1-9][0-9]{0,15})/export\.(csv|xlsx)")


def _error(exc: sheets.SheetError):
    from kitty.web_server import APIError
    return APIError(exc.status, str(exc))


def get(app, conn, path, query):
    """The front answers every Sheets read; downloads go through `download`."""
    return None


def post(app, conn, path, body):
    try:
        if path == "/api/sheets/import/preview":
            return sheet_files.preview(body)
        if path == "/api/sheets/import":
            return sheet_files.import_sheet(conn, body)
        return None
    except sheets.SheetError as exc:
        raise _error(exc) from None


def download(app, conn, path, query):
    match = _EXPORT.fullmatch(path)
    if match is None:
        return None
    try:
        if query:
            raise sheets.SheetError("This route does not accept query parameters")
        return sheet_files.export(conn, int(match[1]), match[2])
    except sheets.SheetError as exc:
        raise _error(exc) from None
