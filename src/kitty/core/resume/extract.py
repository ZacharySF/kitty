"""Read a résumé file the way software does: its text lines in order, and where each one stands."""
from __future__ import annotations

import io
import re
import zipfile
from dataclasses import dataclass, field, replace
from pathlib import PurePath
from xml.etree import ElementTree

import pymupdf

from .model import ResumeError, decoded

WORD_BULLETS = "\uf0b7\uf0a7\uf0d8\uf076"  # where Word's Symbol and Wingdings fonts keep theirs
_MARKS = f"•●▪◦‣∙·○■➢❖{WORD_BULLETS}*–-"
BULLET = re.compile(rf"^\s*[{_MARKS}]\s*(?=\S)")


@dataclass(frozen=True)
class TextLine:
    text: str
    page: int = 0
    size: float = 0.0
    bold: bool = False
    x0: float = 0.0
    y0: float = 0.0
    x1: float = 0.0
    y1: float = 0.0
    font: str = ""


@dataclass
class Extracted:
    kind: str
    lines: list[TextLine]
    pages: int = 1
    links: list[str] = field(default_factory=list)
    labels: list[tuple[str, str]] = field(default_factory=list)  # (visible text, link target)
    language: str = ""

    @property
    def text(self) -> str:
        return "\n".join(line.text for line in self.lines)

    def _joined(self) -> list[tuple[TextLine, int]]:
        """Lines with each bullet's wrapped continuations joined back onto it, and how many lines that took."""
        joined: list[tuple[TextLine, int]] = []
        for line in self.lines:
            last, count = joined[-1] if joined else (None, 0)
            if last and self.kind == "pdf" and BULLET.match(last.text) and _continues(last, line):
                joined[-1] = replace(last, text=rejoin(last.text, line.text), y1=line.y1, x1=max(last.x1, line.x1)), count + 1
            else:
                joined.append((line, 1))
        return joined

    @property
    def logical(self) -> list[TextLine]:
        return [line for line, _ in self._joined()]

    @property
    def bullet_lines(self) -> list[tuple[str, int]]:
        """Each bullet with the number of lines it takes on the page."""
        return [(BULLET.sub("", line.text).strip(), count) for line, count in self._joined() if BULLET.match(line.text)]


def rejoin(above: str, below: str) -> str:
    """Two lines of one paragraph as one text. A word that broke at its own hyphen ("four-", "hour") needs no space; "pre- and post-test" does."""
    return above + below if re.search(r"\w-$", above) and re.match(r"(?!(?:and|or|to)\b)\w", below) else f"{above} {below}"


def _continues(bullet: TextLine, line: TextLine) -> bool:
    close = line.page == bullet.page and 0.8 * line.size < line.y1 - bullet.y1 < 1.7 * line.size
    return close and line.x0 > bullet.x0 + 2 and abs(line.size - bullet.size) < 0.6 and not BULLET.match(line.text)


def _with_glyphs(lines: list[TextLine]) -> list[TextLine]:
    """Word and Google Docs set a bullet apart from its text, before or after it; put each back in front."""
    def beside(glyph: TextLine, line: TextLine) -> bool:
        level = abs((glyph.y0 + glyph.y1) - (line.y0 + line.y1)) / 2 < 0.6 * line.size
        return glyph.page == line.page and level and 0 < line.x0 - glyph.x0 < 45

    out: list[TextLine] = []
    glyph: TextLine | None = None
    for line in lines:
        if re.fullmatch(rf"[{_MARKS}]|o", line.text):
            if out and beside(line, out[-1]):
                out[-1] = replace(out[-1], text=f"• {out[-1].text}", x0=line.x0)
            else:
                glyph = line
        else:
            out.append(replace(line, text=f"• {line.text}", x0=glyph.x0) if glyph and beside(glyph, line) else line)
            glyph = None
    return out


def _clean(text: str) -> str:
    """One space between words, and none of the characters that only steer line breaks."""
    return re.sub(r"[ \t\u00a0]+", " ", re.sub(r"[\u00ad\u200b-\u200d\u2060\ufeff]", "", text)).strip()


def read_pdf(data: bytes) -> Extracted:
    got = Extracted("pdf", [])
    with pymupdf.open(stream=data, filetype="pdf") as doc:
        if doc.needs_pass:
            raise ResumeError("this PDF is protected with a password; save a copy without one")
        got.pages = len(doc)
        language = doc.xref_get_key(doc.pdf_catalog(), "Lang")
        got.language = "" if language[0] == "null" else language[1].strip("()")
        for number, page in enumerate(doc):
            words = page.get_text("words")
            for link in page.get_links():
                if link.get("uri"):
                    under = [w[4] for w in words if pymupdf.Point((w[0] + w[2]) / 2, (w[1] + w[3]) / 2) in link["from"]]
                    got.links.append(link["uri"])
                    got.labels.append((" ".join(under), link["uri"]))
            layout = page.get_textpage(flags=pymupdf.TEXTFLAGS_DICT & ~pymupdf.TEXT_PRESERVE_IMAGES)
            ink: dict[tuple[int, int], tuple[float, float]] = {}  # where each line's visible characters start and end
            for x0, _, x1, _, _, block, line, _ in page.get_text("words", textpage=layout):
                left, right = ink.get((block, line), (x0, x1))
                ink[block, line] = min(left, x0), max(right, x1)
            here: list[TextLine] = []
            for block in page.get_text("dict", textpage=layout)["blocks"]:
                for at, line in enumerate(block.get("lines", [])):
                    text = _clean("".join(span["text"] for span in line["spans"]))
                    if text:
                        main = max((s for s in line["spans"] if s["text"].strip()), key=lambda s: len(s["text"]))
                        x0, y0, x1, y1 = line["bbox"]
                        x0, x1 = ink.get((block["number"], at), (x0, x1))
                        here.append(TextLine(text, number, main["size"], bool(main["flags"] & 16 or "bold" in main["font"].lower()), x0, y0, x1, y1, main["font"]))
            got.lines += _with_glyphs(here)
    return got


_WORD = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_LARGEST = 20 * 1024 * 1024  # a résumé's text unpacks to far less


def _docx(data: bytes) -> Extracted:
    """The paragraphs of a Word file, list items marked as bullets."""
    with zipfile.ZipFile(io.BytesIO(data)) as parts:
        if parts.getinfo("word/document.xml").file_size > _LARGEST:
            raise ResumeError("this file is too large for a résumé")
        body = ElementTree.fromstring(parts.read("word/document.xml"))
    marks, lines = {f"{_WORD}tab": "   ", f"{_WORD}br": "   ", f"{_WORD}noBreakHyphen": "-"}, []
    for paragraph in body.iter(f"{_WORD}p"):
        style = paragraph.find(f"{_WORD}pPr/{_WORD}pStyle")
        name = style.get(f"{_WORD}val", "") if style is not None else ""
        text = _clean("".join(node.text or "" if node.tag == f"{_WORD}t" else marks.get(node.tag, "") for run in paragraph.iter(f"{_WORD}r") for node in run))
        if text:
            listed = "list" in name.lower() or paragraph.find(f"{_WORD}pPr/{_WORD}numPr") is not None
            lines.append(TextLine(f"• {text}" if listed and not BULLET.match(text) else text, bold=name.startswith(("Heading", "Title")), font=name))
    return Extracted("docx", lines)


def _text(data: bytes) -> Extracted:
    return Extracted("txt", [TextLine(clean) for line in decoded(data).splitlines() if (clean := _clean(line)) and clean != "•"])


_READERS = {".pdf": read_pdf, ".docx": _docx, ".txt": _text, ".md": _text}


def read(name: str, data: bytes) -> Extracted:
    """The text of a file by its name and content."""
    reader = _READERS.get(PurePath(name).suffix.lower())
    if reader is None:
        raise ResumeError(f"{name}: use a PDF, a Word file (.docx) or plain text")
    try:
        return reader(data)
    except ResumeError:
        raise
    except Exception as error:  # each parser has its own way to say that a file is damaged
        raise ResumeError(f"{name}: cannot be opened; it is damaged or another kind of file") from error
