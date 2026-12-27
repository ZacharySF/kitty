"""The text of a file a person has: PDFs, Office files and notebooks as well as plain text.

:func:`pages` answers for the kinds that are not plain text, in the units a person counts them by
(a page, a slide, a sheet, a cell); :func:`decoded` reads the rest.
"""
from __future__ import annotations

import base64
import codecs
import io
import json
import zipfile
from pathlib import Path
from xml.etree import ElementTree

#: The largest file of these kinds that is opened, and the most text one of its parts may unpack to.
MAX_BYTES = 64 * 1024 * 1024
MAX_PART = 32 * 1024 * 1024
KINDS = {".pdf": "page", ".docx": "document", ".pptx": "slide", ".xlsx": "sheet", ".odt": "document", ".odp": "document",
         ".ods": "document", ".ipynb": "cell"}
_DRAWING = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
_OPEN_TEXT = "{urn:oasis:names:tc:opendocument:xmlns:text:1.0}"


class Unreadable(ValueError):
    """The file has no text that can be read; the message says why."""


def decoded(data: bytes) -> str | None:
    """Text in the encoding it says or seems to have; None for a file that is not text."""
    for mark, encoding in ((codecs.BOM_UTF8, "utf-8-sig"), (codecs.BOM_UTF16_LE, "utf-16"), (codecs.BOM_UTF16_BE, "utf-16")):
        if data.startswith(mark):
            return data.decode(encoding, "replace")
    if b"\x00" in data[:8192]:
        return None
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError as error:
        # A passage cut inside a character is still UTF-8.
        return data.decode("utf-8", "replace") if error.start >= len(data) - 3 else data.decode("cp1252", "replace")


def _part(package: zipfile.ZipFile, name: str) -> ElementTree.Element:
    if package.getinfo(name).file_size > MAX_PART:
        raise Unreadable("it is too large to read")
    return ElementTree.fromstring(package.read(name))


def _pdf(data: bytes) -> list[str]:
    import pymupdf

    with pymupdf.open(stream=data, filetype="pdf") as document:
        if document.needs_pass:
            raise Unreadable("this PDF is protected with a password")
        found = [page.get_text(sort=True) for page in document]
    if not any(page.strip() for page in found):
        raise Unreadable("this PDF holds pictures of its pages, no text")
    return found


def _docx(data: bytes) -> list[str]:
    from kitty.core.resume import extract

    try:
        return ["\n".join(line.text for line in extract.read("file.docx", data).lines)]
    except extract.ResumeError:
        raise Unreadable("this Word file cannot be read") from None


def _pptx(data: bytes) -> list[str]:
    with zipfile.ZipFile(io.BytesIO(data)) as package:
        slides = sorted((name for name in package.namelist() if name.startswith("ppt/slides/slide") and name.endswith(".xml")),
                        key=lambda name: int("".join(filter(str.isdigit, name)) or 0))
        return ["\n".join(filter(None, ("".join(run.text or "" for run in paragraph.iter(f"{_DRAWING}t"))
                                        for paragraph in _part(package, name).iter(f"{_DRAWING}p")))) for name in slides]


def _xlsx(data: bytes) -> list[str]:
    from kitty.core import sheet_files

    encoded, sheets, names, at = base64.b64encode(data).decode(), [], None, 0
    try:
        while names is None or at < len(names):
            names, name, rows, _ = sheet_files.xlsx_rows(encoded, names[at] if names else None)
            lines = (" | ".join("" if cell is None else str(cell) for cell in row) for row in rows)
            sheets.append("\n".join([name, *lines]))
            at += 1
    except sheet_files.SheetError as error:
        raise Unreadable(str(error)) from None
    return sheets


def _open_document(data: bytes) -> list[str]:
    with zipfile.ZipFile(io.BytesIO(data)) as package:
        body = _part(package, "content.xml")
    return ["\n".join("".join(node.itertext()) for node in body.iter() if node.tag in (f"{_OPEN_TEXT}p", f"{_OPEN_TEXT}h"))]


def _notebook(data: bytes) -> list[str]:
    def text(value) -> str:
        return "".join(value) if isinstance(value, list) else str(value or "")

    cells = []
    for cell in json.loads(data)["cells"]:
        outputs = [text(output.get("text") or output.get("data", {}).get("text/plain")) for output in cell.get("outputs", ())]
        cells.append("\n".join(filter(None, (f"({cell['cell_type']})", text(cell["source"]), *(f"→ {output}" for output in outputs if output)))))
    return cells


_READERS = {".pdf": _pdf, ".docx": _docx, ".pptx": _pptx, ".xlsx": _xlsx, ".odt": _open_document, ".odp": _open_document,
            ".ods": _open_document, ".ipynb": _notebook}


def pages(path: Path) -> list[str]:
    """The parts of a file of one of :data:`KINDS`, in order."""
    if path.stat().st_size > MAX_BYTES:
        raise Unreadable("it is too large to read")
    try:
        return _READERS[path.suffix.lower()](path.read_bytes())
    except Unreadable:
        raise
    except Exception as error:  # noqa: BLE001 - each parser has its own way to say that a file is damaged
        raise Unreadable("it is damaged or another kind of file") from error
