"""What the page asks of a folder of résumés, whoever serves it: rika! (kitty.web_resume, which adds its jobs) or the editor that runs alone (editor/).

Questions: open, page, status, checks, reads and facts (?id), asks (?id&role), history; files: pdf (?id), paper/<font>.
Changes: do, undo, redo, confirm, answer, restore, copy, remove, save; also match (a pasted posting) and feedback, which change nothing.
"""
from __future__ import annotations

import base64
import binascii
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

from . import build, feedback, start, studio
from .model import ResumeError
from .studio import Studio

MAX_FILE = 8 * 1024 * 1024
_ABOUT_ONE = ("open", "page", "status", "checks", "reads", "facts")
_TOLD = ("heading", "said", "brief", "scores", "todo", "rest")  # what feedback is made of
_PNG = b"\x89PNG\r\n\x1a\n"


class Refused(Exception):
    """A request that is not answered: the HTTP status, and why in a sentence."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


@contextmanager
def refusing() -> Iterator[None]:
    """What the engine cannot do becomes an answer the page can show."""
    try:
        yield
    except ResumeError as error:
        raise Refused(422, str(error)) from None
    except build.BuildError as error:
        raise Refused(409, str(error)) from None


def given(fields: dict, *wanted: str, **kinds: type | tuple) -> list:
    """The named values, each of its type (text unless said otherwise); anything missing, wrong or unknown is refused."""
    if unknown := set(fields) - set(wanted):
        raise Refused(400, f"Unknown field: {sorted(unknown)[0]}")
    for name in wanted:
        kind = kinds.get(name, str)
        if name not in fields:
            raise Refused(400, f"Missing field: {name}")
        if not isinstance(fields[name], kind) or isinstance(fields[name], bool) and kind is not bool:
            raise Refused(400, f"Invalid field: {name}")
    return [fields[name] for name in wanted]


def _file(data: object) -> bytes:
    try:
        return base64.b64decode(data, validate=True)  # type: ignore[arg-type]
    except (TypeError, ValueError, binascii.Error):
        raise Refused(400, "Invalid file") from None


def _picture(data: object) -> bytes:
    made = _file(data)
    if not made.startswith(_PNG) or len(made) > MAX_FILE:
        raise Refused(400, "Invalid picture")
    return made


@refusing()
def begin(folder: Path, body: dict) -> str:
    """The first résumé: from an uploaded file, or an empty page with the person's name on it. Returns its file."""
    if "data" not in body:
        title, person = given(body, "title", "person")
        return start.blank(folder, person, title)
    title, name, data = given(body, "title", "name", "data")
    content = _file(data)
    if len(content) > MAX_FILE:
        raise Refused(400, "Choose a file of at most 8 MB")
    return start.imported(folder, Path(name).name, content, title)


@refusing()
def get(desk: Studio, name: str, query: dict) -> dict | None:
    """The answer to a question; None when it is not one of the résumés' own."""
    if name in _ABOUT_ONE:
        return getattr(desk, name)(*given(query, "id"))
    if name == "history":
        given(query)
        return desk.history()
    if name == "asks":
        return desk.asks(*given(query, "id", "role"))
    return None


@refusing()
def file(desk: Studio, name: str, query: dict) -> tuple[bytes, str] | None:
    """A finished PDF or one of the pages' typefaces, with its type; None when it is neither."""
    if name.startswith("paper/"):
        font = name.removeprefix("paper/")
        if font not in studio.PAPERS:
            raise Refused(404, "Not found")
        return (build.FONTS / font).read_bytes(), "font/ttf" if font.endswith(".ttf") else "font/otf"
    if name != "pdf":
        return None
    finished = desk.finished(*given(query, "id"))
    if not finished.is_file():
        raise Refused(404, "Export it first")
    return finished.read_bytes(), "application/pdf"


@dataclass(frozen=True)
class Done:
    """`files` changed, which the other windows want to know; `window` asked for it and knows already."""
    answer: dict
    files: list[str]
    window: str = ""
    told: bool = False
    noted: tuple[str, bool] | None = None  # why a suggestion was made, and whether it was used


@refusing()
def change(desk: Studio, name: str, body: dict) -> Done | None:
    """Do what the page asks and say which files that changed; None when it is not one of the résumés' own."""
    if name == "match":
        return Done(desk.match(*given(body, "id", "posting")), [])
    if name == "feedback":
        version, heat, *told = given(body, "id", "heat", *_TOLD, heat=list, brief=list, scores=list, todo=list, rest=list)
        title = f"Feedback on {studio.titled(version)}"
        made = feedback.pdf(title, desk.drawing(version), dict(zip(_TOLD, told)), [_picture(one) for one in heat])
        return Done({"data": base64.b64encode(made).decode(), "mime": "application/pdf", "filename": f"{title}.pdf"}, [])
    before, fields, noted = desk.desk.texts, dict(body), None
    window = fields.pop("window", "")
    if not isinstance(window, str) or len(window) > 40:
        raise Refused(400, "Invalid field: window")
    if name == "do":
        answer = desk.do(*given(fields, "id", "step", step=(dict, list)))
    elif name in ("undo", "redo"):
        answer = getattr(desk, name)(*given(fields, "id"))
    elif name == "confirm":
        answer = desk.confirm(*given(fields, "id", "key", "role"))
    elif name == "restore":
        answer = desk.restore(*given(fields, "id", "moment"))
    elif name == "answer":
        said, answer = desk.answer(*given(fields, "id", "idea", "yes", yes=bool))
        noted = (said["why"], fields["yes"]) if said["why"].strip() else None
    elif name == "copy":
        answer = {"id": desk.copy(*given(fields, "id", "title"))}
    elif name == "remove":
        desk.remove(*given(fields, "id"))
        answer = desk.start()
    elif name == "save":
        answer = {"saved": desk.save(*given(fields, "ids", ids=list))}
    else:
        return None
    # Suggestions, facts and finished files stand beside the sources, so nothing there says that they changed.
    return Done(answer, changed(before, desk), window, name in ("answer", "confirm", "save"), noted)


def changed(before: dict[str, str], desk: Studio) -> list[str]:
    """The source files that read otherwise than before."""
    after = desk.desk.texts
    return sorted(name for name in before.keys() | after.keys() if before.get(name) != after.get(name))
