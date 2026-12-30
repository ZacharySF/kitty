"""Slides: a PDF whose pages lie under a drawing page's pen (web/src/lib/ink/slides.ts).

The file itself is kept beside the page's pictures and never leaves this computer. Its pages are drawn here for exactly
the pixels they take on the screen, whole or a part at a time, in their own colours or turned dark: the brightest of red,
green and blue, inverted, so a coloured ground becomes black and what is written on it white. A page that is dark already
stays as it is.
"""
from __future__ import annotations

import base64
import binascii
import io
import math
import os
import sqlite3
import tempfile
import threading
import uuid
from collections import OrderedDict
from pathlib import Path
from typing import Any

from kitty.core import notes
from kitty.core.notes import NotesError
from kitty.db.connection import transaction

MAX_BYTES = 64 * 1024 * 1024
MAX_PAGES = 400
#: The widest a slide is drawn (20 times its size on a sharp screen), and the side of one part of it.
MAX_WIDTH = 40_000
PART = 1024
MAX_PIXELS = 6_000_000
#: How wide a slide of an export is, in the widths it has on the page.
EXPORT = 2
#: The keyword of a PDF that comes from here (clean-copy.typ has it, too), so that it is never taken for a lecture (kitty.core.class_slides).
OURS = "rika!"

# PyMuPDF is not thread-safe, and the screen asks for several pages at once.
_lock = threading.Lock()
_open: OrderedDict[str, tuple[Any, dict[int, bool]]] = OrderedDict()
#: Slides that lie under a page nobody has written on yet: by their file, a copy for as long as this process runs, their name and pages.
_offered: OrderedDict[str, tuple[Path, str, list[list[float]]]] = OrderedDict()
_copies: tempfile.TemporaryDirectory | None = None


def _read(data: bytes):
    import pymupdf

    try:
        pdf = pymupdf.open(stream=data, filetype="pdf")
    except Exception:
        raise NotesError("This PDF cannot be read") from None
    if pdf.needs_pass:
        raise NotesError("This PDF has a password; save it without one first")
    if not 1 <= len(pdf) <= MAX_PAGES:
        raise NotesError(f"A PDF can have up to {MAX_PAGES} pages")
    return pdf


def is_pdf(data: bytes) -> bool:
    return data[:1024].lstrip().startswith(b"%PDF-")


def sizes(data: bytes) -> list[list[float]]:
    """The width and height of every page, as it is seen."""
    with _lock, _read(data) as pdf:
        found = [[round(page.rect.width, 2), round(page.rect.height, 2)] for page in pdf]
    if any(not math.isfinite(side) or not 1 <= side <= 20_000 for page in found for side in page) or any(w / h > 20 or h / w > 20 for w, h in found):
        raise NotesError("A page of this PDF is too large or too narrow")
    return found


def store(conn: sqlite3.Connection, data_dir: Path, data: bytes, name: str, size: list[float], file: str | None = None) -> tuple[str, Path]:
    """Keeps a PDF and registers it; the caller has a transaction open and removes the file when that fails."""
    file = file or uuid.uuid4().hex
    path = notes.attachment_root(data_dir) / f"{file}.pdf"
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
        conn.execute("INSERT INTO note_attachments VALUES (?,?,?,?,?,?,?)", (file, name, str(path), len(data), round(size[0]), round(size[1]), notes.now()))
    except Exception:
        path.unlink(missing_ok=True)
        raise
    return file, path


def portable(data: Any) -> tuple[bytes, list[list[float]]]:
    """The bytes of a PDF that came as base64, and the sizes of its pages."""
    try:
        raw = base64.b64decode(data, validate=True) if isinstance(data, str) and len(data) <= MAX_BYTES * 4 // 3 + 4 else b""
    except (ValueError, binascii.Error):
        raw = b""
    if not raw or len(raw) > MAX_BYTES:
        raise NotesError(f"A PDF can have up to {MAX_BYTES // 1024 // 1024} MB")
    if not is_pdf(raw):
        raise NotesError("Slides are a PDF")
    return raw, sizes(raw)


def register(conn: sqlite3.Connection, data_dir: Path, data: Any, name: Any, file: str | None = None) -> dict:
    """Keeps a PDF whose pages are to lie under a page: its file and the sizes of its pages."""
    name = notes.text(name, 200, "Name")
    raw, pages = portable(data) if isinstance(data, str) else (data, sizes(data))
    path = None
    try:
        with transaction(conn):
            file, path = store(conn, data_dir, raw, name, pages[0], file)
    except Exception:
        if path:
            path.unlink(missing_ok=True)
        raise
    return {"file": file, "pages": pages}


def offer(data: bytes, name: str) -> dict:
    """Slides to lie under a page before anything is written on it: they can be drawn, and nothing of them is kept."""
    global _copies
    if len(data) > MAX_BYTES:
        raise NotesError(f"A PDF can have up to {MAX_BYTES // 1024 // 1024} MB")
    pages = sizes(data)
    file = uuid.uuid4().hex
    _copies = _copies or tempfile.TemporaryDirectory(prefix="rika-slides-")
    path = Path(_copies.name, f"{file}.pdf")
    path.write_bytes(data)
    _offered[file] = (path, name, pages)
    while len(_offered) > 4:
        _offered.popitem(last=False)[1][0].unlink(missing_ok=True)
    return {"file": file, "pages": pages}


def is_offered(file: str) -> bool:
    return file in _offered


def keep(conn: sqlite3.Connection, data_dir: Path, file: Any) -> dict:
    """Keeps slides that were only offered, under the file they have; those that are kept already stay."""
    if offered := _offered.get(notes.identifier(file)):
        if conn.execute("SELECT 1 FROM note_attachments WHERE id=?", (file,)).fetchone() is None:
            register(conn, data_dir, offered[0].read_bytes(), offered[1], file)
    else:
        path_of(conn, data_dir, file)
    return {"file": file}


def path_of(conn: sqlite3.Connection, data_dir: Path, file: Any) -> Path:
    row = conn.execute("SELECT filepath, byte_size FROM note_attachments WHERE id=?", (notes.identifier(file),)).fetchone()
    if row is None and file in _offered:
        return _offered[file][0]
    path = Path(row["filepath"]) if row else None
    if path is None or path.name != f"{file}.pdf" or path.is_symlink() or path.resolve().parent != notes.attachment_root(data_dir):
        raise NotesError("These slides are not kept here", 404)
    try:
        if path.stat().st_size != row["byte_size"]:
            raise NotesError("The slides' file has changed", 404)
    except OSError:
        raise NotesError("The slides' file is missing", 404) from None
    return path


def _document(path: Path):
    """The open file (the last few stay open) and which of its pages are known to be dark; under the lock."""
    import pymupdf

    key = str(path)
    if key in _open:
        _open.move_to_end(key)
    else:
        try:
            _open[key] = (pymupdf.open(path), {})
        except Exception:
            raise NotesError("This PDF cannot be read") from None
        while len(_open) > 3:
            _open.popitem(last=False)[1][0].close()
    return _open[key]


def _brightest(picture):
    from PIL import ImageChops

    red, green, blue = picture.split()
    return ImageChops.lighter(ImageChops.lighter(red, green), blue)


def _pixels(page, scale: float, clip=None):
    import pymupdf
    from PIL import Image

    pix = page.get_pixmap(matrix=pymupdf.Matrix(*scale), clip=clip, colorspace=pymupdf.csRGB, alpha=False)
    return Image.frombytes("RGB", (pix.width, pix.height), pix.samples)


def _is_dark(page, known: dict[int, bool]) -> bool:
    if page.number not in known:
        scale = 96 / page.rect.width
        shades = _brightest(_pixels(page, (scale, scale))).histogram()
        known[page.number] = sum(shades[:128]) > sum(shades[128:])
    return known[page.number]


def _draw(document, number: int, width: int, dark: bool, part: tuple[int, int] | None = None):
    import pymupdf
    from PIL import ImageChops

    pdf, known = document
    if not 1 <= number <= len(pdf):
        raise NotesError("This PDF has no such page", 404)
    page = pdf[number - 1]
    height = max(1, round(width * page.rect.height / page.rect.width))
    scale = (width / page.rect.width, height / page.rect.height)
    left, top = part or (0, 0)
    right, bottom = (min(width, left + PART), min(height, top + PART)) if part else (width, height)
    if left >= right or top >= bottom or (right - left) * (bottom - top) > MAX_PIXELS:
        raise NotesError("Ask for a part of the slide")
    clip = pymupdf.Rect(left / scale[0], top / scale[1], right / scale[0], bottom / scale[1])
    try:
        picture = _pixels(page, scale, clip)
        if dark and not _is_dark(page, known):
            picture = ImageChops.invert(_brightest(picture))
    except (RuntimeError, ValueError):
        raise NotesError("This slide cannot be drawn") from None
    # The edge may fall between two pixels: what comes out is exactly as large as was asked.
    return picture if picture.size == (right - left, bottom - top) else picture.crop((0, 0, right - left, bottom - top))


def draw(conn: sqlite3.Connection, data_dir: Path, file: str, number: int, width: int, dark: bool, part: tuple[int, int] | None = None) -> bytes:
    """A slide `width` pixels wide, or the part of it that begins at `part`, as a PNG."""
    path = path_of(conn, data_dir, file)
    with _lock:
        picture = _draw(_document(path), number, width, dark, part)
    stream = io.BytesIO()
    picture.save(stream, format="PNG", compress_level=1)
    return stream.getvalue()


#: SVG's own way to say how a band blends with the slide under it does not come through; its opacity does
#: (web/src/lib/notesCanvas.ts, `BLENDED`).
BLENDED = {"0.381": "/Lighten", "0.382": "/Multiply"}


def _ink(svg: str):
    """What is drawn on a sheet, as a PDF whose marker bands leave the slide's words as they are."""
    import pymupdf

    with pymupdf.open(stream=svg.encode(), filetype="svg") as drawn:
        pdf = pymupdf.open(stream=drawn.convert_to_pdf(), filetype="pdf")
    for xref in range(1, pdf.xref_length()):
        kind, value = pdf.xref_get_key(xref, "ca")
        if kind in {"int", "float"}:
            # Said for every one: what the last asked for would go on.
            pdf.xref_set_key(xref, "BM", BLENDED.get(f"{float(value):.3f}", "/Normal"))
    return pdf


def sheets(conn: sqlite3.Connection, data_dir: Path, value: Any) -> tuple[dict[str, Path], list[dict]]:
    """What an export is made of, checked: the files, and of every sheet its size, its slides and its ink as an SVG."""
    if not isinstance(value, list) or not 1 <= len(value) <= 2 * MAX_PAGES:
        raise NotesError("An export needs its pages")
    sources: dict[str, Path] = {}
    for item in value:
        notes.keys(item, {"w", "h", "slides", "ink"}, {"w", "h", "slides", "ink"})
        notes.number(item["w"], 1, 19_000)
        notes.number(item["h"], 1, 19_000)
        notes.text(item["ink"], 32 * 1024 * 1024, "Ink")
        if not isinstance(item["slides"], list) or len(item["slides"]) > MAX_PAGES:
            raise NotesError("An export needs its slides")
        for slide in item["slides"]:
            notes.keys(slide, {"file", "page", "x", "y", "w", "h", "dark"}, {"file", "page", "x", "y", "w", "h", "dark"})
            for side in ("x", "y"):
                notes.number(slide[side])
            for side in ("w", "h"):
                notes.number(slide[side], 1)
            notes.integer(slide["page"])
            if type(slide["dark"]) is not bool:
                raise NotesError("A slide is dark or not")
            if slide["file"] not in sources:
                sources[slide["file"]] = path_of(conn, data_dir, slide["file"])
    return sources, value


def export(sources: dict[str, Path], paper: str, pages: list[dict]) -> bytes:
    """A PDF of the page: each slide with the ink on and beside it. A slide in its own colours stays the PDF it was."""
    import pymupdf

    colour = tuple(int(paper[i:i + 2], 16) / 255 for i in (1, 3, 5))
    points = 0.75  # of a pixel
    with pymupdf.open() as out:
        for item in pages:
            sheet = out.new_page(width=item["w"] * points, height=item["h"] * points)
            sheet.draw_rect(sheet.rect, color=None, fill=colour)
            for slide in item["slides"]:
                place = pymupdf.Rect(slide["x"], slide["y"], slide["x"] + slide["w"], slide["y"] + slide["h"]) * points
                with _lock:
                    document = _document(sources[slide["file"]])
                    if slide["page"] > len(document[0]):
                        raise NotesError("This PDF has no such page", 404)
                    dark = slide["dark"] and not _is_dark(document[0][slide["page"] - 1], document[1])
                    if dark:
                        stream = io.BytesIO()
                        _draw(document, slide["page"], min(2400, round(slide["w"] * EXPORT)), True).save(stream, format="PNG", compress_level=6)
                        sheet.insert_image(place, stream=stream.getvalue(), keep_proportion=False)
                    else:
                        # Taken over as it is seen, which the call below would not see to.
                        document[0][slide["page"] - 1].remove_rotation()
                        sheet.show_pdf_page(place, document[0], slide["page"] - 1, keep_proportion=False)
            if item["ink"]:
                with _ink(item["ink"]) as ink:
                    sheet.show_pdf_page(sheet.rect, ink, 0)
        out.set_metadata({"keywords": OURS})
        return out.tobytes(garbage=3, deflate=True)
