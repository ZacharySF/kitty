"""Settings → Rika → Handwriting: what is written by hand on a drawing page is read by the model, so it can be found,
shown as print and put into the calendar.

Off until the person turns it on, since ink then leaves this computer; for this computer only, kept owner-only in
``.private/rika/hand.json``. The page (web/src/lib/ink/read.ts) cuts what is new into lines and sends one picture of
them, white on black with their numbers, and nothing else of the page. What was read is kept by rika-server
(server/src/notes/hand.rs).

Words are read once, by the small model. A formula is read twice, by two different strong models that know nothing of each
other: where they differ the sign is open, and nowhere else. A model is never asked how sure it is. With only one strong
model there is no second opinion, and nothing is open.
"""
from __future__ import annotations

import json
import re
import sqlite3
from concurrent.futures import ThreadPoolExecutor

from kitty.core.rika import brain, llm, pictures

#: Lines in one picture.
MOST = 24
WORDS = """The picture shows lines of handwriting, each with its number in blue at its left. For every number answer with one line:
the number, then one of the words `words`, `formula` or `nothing`, then what is written.
- words: ordinary writing, also with a date, a name of a course or a single number in it. Give it exactly as written, in its own language, without correcting it.
- formula: mathematics, physics or chemistry in signs. Give it as LaTeX on one line, without $.
- nothing: a drawing, a scribble or a mark that says nothing. Give nothing after it.
Answer with these lines only."""
FORMULAS = """The picture shows formulas written by hand, each with its number in blue at its left. For every number answer with one line:
the number, then the formula as LaTeX, without $ and without line breaks. Give each sign as it stands there, also where the
formula is wrong or unfinished; never complete or correct it. Answer with these lines only."""
#: A formula may begin with a sign of its own, as ``= J`` does: only what sets a number off goes with it.
_LINE = re.compile(r"^[*\-\s]{0,3}(\d{1,3})[*.):]{0,3}\s+(.+?)\s*$")


class NotRead(RuntimeError):
    """Nothing was read; the reason is for the log, the page stays silent."""


def _path(settings):
    return settings.root / ".private" / "rika" / "hand.json"


def allowed(settings) -> bool:
    try:
        return json.loads(_path(settings).read_text(encoding="utf-8")) == {"handwriting": True}
    except (OSError, ValueError):
        return False


def allow(settings, on: bool) -> bool:
    from kitty.core.terminal import _owner_only_directory, _write_private

    folder = _path(settings).parent
    _owner_only_directory(folder.parent)
    _owner_only_directory(folder)
    _write_private(_path(settings), json.dumps({"handwriting": bool(on)}) + "\n")
    return allowed(settings)


def lines(settings, conn: sqlite3.Connection, page: int | None = None) -> list[dict]:
    """What was read on every page, or on one: ``{id, page, number, text}``, `page` being its root block. Empty while the switch is off."""
    if not allowed(settings):
        return []
    return [dict(row) for row in conn.execute(
        "SELECT l.id,l.page_id AS page,json_extract(r.properties,'$.number') AS number,l.text FROM hand_lines l JOIN blocks r ON r.id=l.page_id"
        " WHERE l.gone_at IS NULL AND l.text<>'' AND r.deleted_at IS NULL"
        " AND (?1 IS NULL OR json_extract(r.properties,'$.number')=?1) ORDER BY l.id", (page,))]


def _answers(text: str) -> dict[int, str]:
    """``3 \\frac{1}{2}`` a line; anything else a model says around it is dropped."""
    found = {}
    for line in text.splitlines():
        match = _LINE.match(line.strip().strip("`"))
        if match:
            found[int(match[1])] = match[2].strip().strip("$").strip()
    return found


def _call(app, conn: sqlite3.Connection, model: str, prompt: str, picture: bytes, numbers: list[int]) -> tuple[llm.Call, str]:
    messages = [{"role": "system", "content": prompt},
                {"role": "user", "content": [{"type": "text", "text": f"Numbers: {', '.join(map(str, numbers))}"}, pictures.content_part(picture)]}]
    call = llm.prepare(app, conn, model, messages, [], thinking="off")
    return call, llm.reserve(conn, call)


def _ask(app, conn: sqlite3.Connection, asked: list[tuple[str, str, list[int]]], picture: bytes) -> list[dict[int, str] | None]:
    """Every request of `asked` at the same time, ``(model, prompt, numbers)``; None for one that failed."""
    try:
        calls = [_call(app, conn, model, prompt, picture, numbers) for model, prompt, numbers in asked]
    except (llm.ModelUnavailable, llm.OverBudget) as exc:
        raise NotRead(str(exc)) from None

    def send(call: llm.Call) -> llm.Reply | None:
        try:
            return llm.stream(call, lambda _text: None)
        except llm.ModelFailed:
            return None

    with ThreadPoolExecutor(max_workers=len(calls)) as threads:
        replies = list(threads.map(send, [call for call, _ in calls]))
    for (_, reservation), reply in zip(calls, replies):
        llm.settle(conn, reservation, reply)
    return [reply and _answers(reply.text) for reply in replies]


def read(app, conn: sqlite3.Connection, picture: bytes, lines: list[dict]) -> list[dict]:
    """What the lines ``{n, formula}`` of the picture say: ``{n, text, readings}``, `readings` the LaTeX of each strong reader
    where the line is a formula, else empty. `formula` is only the page's guess, so that the strong readers start at once."""
    try:
        small, strong = brain.readers(app, conn)
    except ValueError as exc:
        raise NotRead(str(exc)) from None
    numbers, guessed = [line["n"] for line in lines], [line["n"] for line in lines if line["formula"]]
    asked = [(small, WORDS, numbers)] + ([(model, FORMULAS, guessed) for model in strong] if guessed else [])
    first, *read_twice = _ask(app, conn, asked, picture)
    if first is None:
        raise NotRead("The model did not answer")
    said = {n: _kind(first.get(n, "nothing")) for n in numbers}
    late = [n for n in numbers if said[n][0] == "formula" and n not in guessed]
    # Taken for words by the page: they are looked at once more.
    second = _ask(app, conn, [(model, FORMULAS, late) for model in strong], picture) if late and strong else []
    found = []
    for n in numbers:
        kind, text = said[n]
        by = [answer[n] for answer in (second if n in late else read_twice) if answer and answer.get(n)] if kind == "formula" else []
        found.append({"n": n, "text": "" if kind == "nothing" else text, "readings": by or ([text] if kind == "formula" and text else [])})
    return found


def _kind(answer: str) -> tuple[str, str]:
    kind, _, text = answer.partition(" ")
    kind = kind.strip("`:,").lower()
    return (kind, text.strip().strip("$").strip()) if kind in ("words", "formula", "nothing") else ("words", answer)
