"""The slides of a class's meeting, which lie under its page before the first stroke (web/src/lib/classes).

A PDF attached to the meeting in the calendar comes first. Else the newest PDF or PowerPoint file that is new since the
course's last meeting: in a folder named like the course below the home folder, or in the downloads folder, there only when its
name or its first page names the course and no other. This computer is looked at only while Settings → Rika → Files and omp
is on, and every file goes through :mod:`~kitty.core.rika.guard`.

In doubt there are none: a wrong lecture under the page is worse than an empty page. What is found is only offered
(:func:`~kitty.core.note_slides.offer`); a copy is kept with the first stroke, and the file itself stays where it is.
"""
from __future__ import annotations

import io
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
import zipfile
from pathlib import Path

from kitty.core import note_slides
from kitty.core.notes import NotesError
from kitty.core.rika import guard, reach
from kitty.core.rika.tools import ToolError

OFFICE = frozenset({".pptx", ".ppt", ".odp"})
KINDS = OFFICE | {".pdf"}
#: A longer PDF is a book.
MOST = 200
#: A folder of the course is looked for again after so long, in seconds.
AGAIN = 600
#: How deep files are looked for in it.
DEPTH = 4
CONVERT_SECONDS = 120

_CODE = re.compile(r"([A-Z]{2,5}) (\d{3})")
_COURSES = re.compile(r"(?<![A-Za-z])([A-Za-z]{4})[\s_-]*(\d{3})(?!\d)")
_NO_LECTURE = re.compile(r"(?<![a-z])(?:syllabus|homework|hw|assignment|problem set|pset|solutions?|answers?|key|exam|midterm|quiz|rubric|schedule|receipt|transcript|textbook)(?![a-z])", re.I)

#: The folders of a course, and when they were looked for.
_folders: dict[str, tuple[float, list[Path]]] = {}
#: What was made of a source (a file with its time, or a link): the offered slides, or None while it is under way or failed.
_made: dict[object, dict | None] = {}
_lock = threading.Lock()


def _named_like(name: str, course: str) -> bool:
    """Whether a folder goes by the course: "MATH 152", "math152", "MATH 152 - Calculus II"."""
    if code := _CODE.fullmatch(course):
        return re.match(rf"{code[1]}[\s_-]*{code[2]}(?!\d)", name, re.I) is not None
    return name.casefold() == course.casefold()


def _names(text: str, course: str) -> bool:
    """Whether a text names this course, and no other."""
    return {f"{word.upper()} {number}" for word, number in _COURSES.findall(text)} == {course}


def _office() -> str | None:
    return shutil.which("soffice") or shutil.which("libreoffice")


def _downloads() -> Path:
    config = Path(os.environ.get("XDG_CONFIG_HOME") or guard.home() / ".config") / "user-dirs.dirs"
    try:
        found = re.search(r'^XDG_DOWNLOAD_DIR="([^"\n]+)"', config.read_text(encoding="utf-8"), re.M)
    except (OSError, ValueError):
        found = None
    return Path(found[1].replace("$HOME", str(guard.home()))) if found else guard.home() / "Downloads"


def _course_folders(settings, course: str) -> list[Path]:
    at, known = _folders.get(course, (-AGAIN, []))
    if time.monotonic() - at < AGAIN:
        return known
    code = _CODE.fullmatch(course)
    try:
        answer = reach.ask({"op": "files", "roots": [guard.home()], "words": list(code.groups()) if code else course.split(), "inside": False, "endings": [],
                            "closed": guard.closed(settings.root, inside=True), "limit": 2000, "deadline_ms": reach.FILES_MS})
    except ToolError:
        return known
    found = [Path(hit["path"]) for hit in answer["hits"] if hit["folder"] and _named_like(Path(hit["path"]).name, course)]
    # One inside another is walked with it.
    found = [path for path in found if not any(other != path and path.is_relative_to(other) for other in found)]
    _folders[course] = (time.monotonic(), found)
    return found


def _files(folder: Path, since: float, depth: int):
    """The presentations below a folder that are new, with their times."""
    try:
        entries = list(os.scandir(folder))
    except OSError:
        return
    for entry in entries:
        if entry.name.startswith("."):
            continue
        try:
            if entry.is_dir(follow_symlinks=False):
                if depth:
                    yield from _files(Path(entry.path), since, depth - 1)
            elif os.path.splitext(entry.name)[1].lower() in KINDS and since < (at := entry.stat().st_mtime) <= time.time() + 60:
                yield at, Path(entry.path)
        except OSError:
            continue


def _first_words(path: Path) -> str:
    """What stands on the first page."""
    import pymupdf

    try:
        if path.suffix.lower() == ".pdf":
            with note_slides._lock, pymupdf.open(path) as pdf:
                return pdf[0].get_text()
        if path.suffix.lower() == ".pptx":
            with zipfile.ZipFile(path) as deck, deck.open("ppt/slides/slide1.xml") as slide:
                return " ".join("".join(re.findall(r"<a:t>([^<]*)</a:t>", part)) for part in slide.read(2_000_000).decode("utf-8", "replace").split("</a:p>"))
    except (OSError, ValueError, KeyError, RuntimeError, zipfile.BadZipFile):
        pass
    return ""


def _is_lecture(path: Path) -> bool | None:
    """False for a book and for what rika! made itself; None for what cannot be read, perhaps not yet."""
    import pymupdf

    if path.suffix.lower() != ".pdf":
        return True
    try:
        with note_slides._lock, pymupdf.open(path) as pdf:
            if not len(pdf) or pdf.needs_pass:
                return None
            return len(pdf) <= MOST and (pdf.metadata or {}).get("keywords") != note_slides.OURS
    except (OSError, ValueError, RuntimeError):
        return None


def newest(settings, course: str, since: float) -> Path | None:
    """The file that is this meeting's slides."""
    if settings.demo or not reach.allowed(settings):
        return None
    found = [(at, path, True) for folder in _course_folders(settings, course) for at, path in _files(folder, since, DEPTH)]
    found += [(at, path, False) for at, path in _files(_downloads(), since, 0)]
    for _, path, ours in sorted(found, reverse=True):
        if _NO_LECTURE.search(re.sub(r"[_\W]+", " ", path.stem)) or (path.suffix.lower() in OFFICE and _office() is None):
            continue
        try:
            guard.check(path, settings.root)
        except ToolError:
            continue
        if not ours and not _names(path.stem, course) and (_COURSES.search(path.stem) or not _names(_first_words(path), course)):
            continue
        lecture = _is_lecture(path)
        if lecture is None:
            return None
        if lecture:
            return path
    return None


def _converted(path: Path) -> bytes:
    """A presentation as a PDF, by LibreOffice with a profile of its own, so that his open one is left alone."""
    with tempfile.TemporaryDirectory(prefix="rika-slides-") as folder:
        subprocess.run([_office(), f"-env:UserInstallation=file://{folder}/profile", "--headless", "--convert-to", "pdf", "--outdir", folder, str(path)],
                       capture_output=True, timeout=CONVERT_SECONDS, check=True, env=reach.environment())
        return Path(folder, f"{path.stem}.pdf").read_bytes()


def _public(url: str) -> tuple[str, str]:
    from kitty.core.discovery.http import HttpError
    from kitty.core.discovery.public_pages import public_addresses

    try:
        host, addresses = public_addresses(url)
    except HttpError as error:
        raise NotesError(str(error)) from None
    return host, addresses[0]


def _fetch(url: str) -> bytes:
    """A PDF behind a link of the calendar: from the open web only, and never with his sign-ins."""
    from urllib.parse import urljoin, urlsplit, urlunsplit

    import httpx

    with httpx.Client(timeout=20, trust_env=False, follow_redirects=False) as client:
        for _ in range(4):
            host, address = _public(url)
            parts = urlsplit(url)
            where = urlunsplit((parts.scheme, f"[{address}]" if ":" in address else address, parts.path or "/", parts.query, ""))
            with client.stream("GET", where, headers={"Host": host}, extensions={"sni_hostname": host}) as answer:
                if answer.is_redirect:
                    url = urljoin(url, answer.headers.get("location", ""))
                    continue
                answer.raise_for_status()
                data = io.BytesIO()
                for part in answer.iter_bytes():
                    data.write(part)
                    if data.tell() > note_slides.MAX_BYTES:
                        raise NotesError("This PDF is too large")
                return data.getvalue()
    raise NotesError("This link leads nowhere")


def _offered(key: object, read, name: str) -> dict | None:
    """What was made of a source; the first time it is begun beside this answer, and the next one has it."""
    with _lock:
        if key in _made and (_made[key] is None or note_slides.is_offered(_made[key]["file"])):
            return _made[key]
        _made[key] = None

    def work():
        try:
            data = read()
            made = note_slides.offer(data, name) if note_slides.is_pdf(data) else None
        except Exception:  # Whatever is wrong with it, there are no slides.
            made = None
        with _lock:
            _made[key] = made
            while len(_made) > 40:
                del _made[next(iter(_made))]
    threading.Thread(target=work, name="class-slides", daemon=True).start()
    return None


def find(settings, course: str, since: float, attachment: str = "") -> dict:
    """The slides of a meeting as they are now: ``{"file", "pages"}``, or nothing (yet)."""
    if attachment:
        return _offered(attachment, lambda: _fetch(attachment), "Slides.pdf") or {}
    path = newest(settings, course, since)
    if path is None:
        return {}
    read = path.read_bytes if path.suffix.lower() == ".pdf" else lambda: _converted(path)
    return _offered((str(path), path.stat().st_mtime), read, f"{path.stem[:180]}.pdf") or {}
