"""Aspire: what the person wants to do some day, captured in one line, linked like any note.

Every aspiration is a top-level block of one well-known note page: flagged ``aspire`` in
its properties, titled "Aspire", in the "Aspire" notebook, and created on the first
capture (as the Inbox page is, kitty.core.ingress). Being blocks, aspirations link through
the block backend with nothing stored beside it: ``[[Page]]`` links, ``#tags`` (typed or
attached as tag records), ``((block))`` references and goals' block links; blocks nested
under an aspiration (details added in the block editor) count as its own. Other notes
point at an aspiration with a ``((reference))`` or a ``[[link]]`` naming its text when no
page has that title.

`capture` appends one aspiration, `edit` rewrites one and `link` nests a block holding a link
under one (the map's drag-a-node-onto-another), each as one block transaction, so
History, Trash, search and the live push see them like edits typed in the editor; details,
moves and deletion go through the block editor. `graph` is the node map the Aspire view draws::

    {"page": {id, number} | null,
     "nodes": [{id, kind, label, ref, ...}],
     "links": [{source, target, kind}]}

Node ids and kinds: ``aspiration:<block id>`` (``text``, ``created_at``; newest first),
``page:<root id>`` a note, document, quick note or sheet (``note``: ``number`` and root
``type``), ``goal:<id>``, ``tag:<name>`` and ``topic:<title>`` (a ``[[link]]`` no page,
goal or aspiration answers). A ``[[link]]`` resolves to a note page first, then a goal,
then an aspiration of that title. Link kinds: ``link`` and ``tag`` and ``ref`` (from an
aspiration), ``goal`` (a goal's block link to it) and ``backlink`` (a note pointing at it).
"""
from __future__ import annotations

import re
import sqlite3
import uuid
from contextlib import nullcontext
from typing import Any

from kitty.core import notes
from kitty.core.blocks import REF, TAG, WIKI, BlockError, transact
from kitty.core.blocks.convert import OUTLINE_TYPES
from kitty.db.connection import transaction

TITLE = "Aspire"
MAX_TEXT = 2000
LABEL = 80
#: Top-level blocks of the Aspire page that are aspirations (not dividers or page links).
TYPES = OUTLINE_TYPES - {"divider", "page_link"}
#: Roots a backlink may come from and the view that opens each.
SOURCES = ("page", "document", "quick_note", "sheet")


def _page(conn: sqlite3.Connection) -> sqlite3.Row | None:
    return conn.execute("SELECT id, json_extract(properties,'$.number') AS number FROM blocks WHERE type='page' "
                        "AND parent_id IS NULL AND deleted_at IS NULL AND json_extract(properties,'$.aspire')=1 "
                        "ORDER BY number LIMIT 1").fetchone()


def aspire_page(conn: sqlite3.Connection) -> tuple[str, int, list[dict]]:
    """The Aspire page's block ID and number, plus the operations that create it when missing."""
    row = _page(conn)
    if row is not None:
        return row["id"], row["number"], []
    if notes.page_count(conn) >= notes.MAX_PAGES:
        raise BlockError("Page limit reached; rika! cannot create the Aspire page", 409)
    book = conn.execute("SELECT id FROM note_notebooks WHERE title=? ORDER BY id LIMIT 1", (TITLE,)).fetchone()
    notebook = book["id"] if book else notes.create_notebook(conn, TITLE)["id"]
    number, ops = notes.new_page_ops(conn, notebook, TITLE, extra={"aspire": True})
    return ops[0]["id"], number, ops


def _thought(text: Any) -> str:
    """One aspiration's text, trimmed; refuses empty, oversized or non-text input."""
    if not isinstance(text, str) or "\x00" in text or len(text) > MAX_TEXT:
        raise BlockError(f"An aspiration is text of at most {MAX_TEXT} characters")
    text = text.strip()
    if not text:
        raise BlockError("Write what you want to do")
    return text


def capture(conn: sqlite3.Connection, text: Any) -> dict:
    """Append one aspiration to the end of the Aspire page: ``{id, page: {id, number}, seq}``."""
    text = _thought(text)
    with nullcontext() if conn.in_transaction else transaction(conn, immediate=True):
        page_id, number, ops = aspire_page(conn)
        bid = str(uuid.uuid4())
        result = transact(conn, [*ops, {"op": "insert", "id": bid, "type": "text", "parent": page_id, "text": text}])
    return {"id": bid, "page": {"id": page_id, "number": number}, "seq": max(result["seq"].values())}


def edit(conn: sqlite3.Connection, block: Any, text: Any) -> dict:
    """Replace one aspiration's text (a live top-level block of the Aspire page): ``{id, seq}``."""
    text = _thought(text)
    with nullcontext() if conn.in_transaction else transaction(conn, immediate=True):
        page = _page(conn)
        row = conn.execute("SELECT id, type FROM blocks WHERE id=? AND parent_id=? AND deleted_at IS NULL",
                           (str(block), page["id"])).fetchone() if page is not None and isinstance(block, str) else None
        if row is None or row["type"] not in TYPES:
            raise BlockError("No such aspiration", 404)
        result = transact(conn, [{"op": "text", "id": row["id"], "text": text}])
    return {"id": row["id"], "seq": max(result["seq"].values())}


def link(conn: sqlite3.Connection, block: Any, target: Any) -> dict:
    """Link one aspiration to a map node: a block nested under it holding the node's token,
    ``((block))`` for an aspiration or a note, ``[[title]]`` for a goal or topic, ``#tag`` for a tag,
    so the aspiration's own words (its label) stay as typed. ``{id, seq}``; ``seq`` is None when
    the link was already there."""
    if not isinstance(target, str) or ":" not in target:
        raise BlockError("Link to a node of the map")
    kind, key = target.split(":", 1)
    with nullcontext() if conn.in_transaction else transaction(conn, immediate=True):
        page = _page(conn)
        row = conn.execute("SELECT id, type FROM blocks WHERE id=? AND parent_id=? AND deleted_at IS NULL",
                           (str(block), page["id"])).fetchone() if page is not None and isinstance(block, str) else None
        if row is None or row["type"] not in TYPES:
            raise BlockError("No such aspiration", 404)
        me = f"aspiration:{row['id']}"
        if target == me:
            raise BlockError("An aspiration cannot link to itself")
        current = graph(conn)
        nodes = {node["id"]: node for node in current["nodes"]}
        if kind in ("aspiration", "page"):
            found = conn.execute("SELECT id FROM blocks WHERE id=? AND deleted_at IS NULL", (key,)).fetchone()
            if found is None:
                raise BlockError("Nothing to link to", 404)
            token = f"(({found['id']}))"
        elif kind == "goal":
            goal = conn.execute("SELECT title FROM goals WHERE id=?", (key,)).fetchone() if key.isdigit() else None
            if goal is None:
                raise BlockError("Nothing to link to", 404)
            token = f"[[{goal['title'].strip()}]]"
        elif kind == "tag" and TAG.fullmatch(f"#{key}"):
            token = f"#{nodes[target]['label'][1:] if target in nodes else key}"
        elif kind == "topic" and target in nodes:
            token = f"[[{nodes[target]['label']}]]"
        else:
            raise BlockError("Link to a node of the map")
        if any(edge["source"] == me and edge["target"] == target for edge in current["links"]):
            return {"id": row["id"], "seq": None}
        result = transact(conn, [{"op": "insert", "id": str(uuid.uuid4()), "type": "text", "parent": row["id"], "text": token}])
    return {"id": row["id"], "seq": max(result["seq"].values())}


def _plain(text: str, names: dict[str, str]) -> str:
    """One line of an aspiration as words: links read as their label, references as their target's words."""
    line = (text.strip().splitlines() or [""])[0]
    line = re.sub(r"\[\[([^\[\]\n|]{1,200})(?:\|([^\[\]\n]{0,200}))?\]\]", lambda m: (m[2] or m[1]).strip(), line)
    line = REF.sub(lambda m: names.get((m[1] or m[2]).lower(), ""), line)
    line = " ".join(line.split())
    return line


def graph(conn: sqlite3.Connection) -> dict:
    """The aspirations, what they link and what links them, as nodes and links (module docstring)."""
    with nullcontext() if conn.in_transaction else transaction(conn):
        page = _page(conn)
        if page is None:
            return {"page": None, "nodes": [], "links": []}
        pid = page["id"]
        rows = conn.execute("SELECT id, type, parent_id, text, created_at FROM blocks WHERE page_id=? AND parent_id IS NOT NULL "
                            "AND deleted_at IS NULL ORDER BY order_key, id", (pid,)).fetchall()
        children: dict[str, list[sqlite3.Row]] = {}
        for row in rows:
            children.setdefault(row["parent_id"], []).append(row)
        tops = [row for row in children.get(pid, []) if row["type"] in TYPES and row["text"].strip()]
        # Preserve the page's block order when captures share a timestamp.
        tops.sort(key=lambda row: row["created_at"])
        if not tops:
            return {"page": {"id": pid, "number": page["number"]}, "nodes": [], "links": []}
        owner: dict[str, str] = {}
        members: dict[str, list[str]] = {}
        for top in tops:
            members[top["id"]] = []
            stack = [top]
            while stack:
                row = stack.pop()
                owner[row["id"]] = top["id"]
                members[top["id"]].append(row["id"])
                stack.extend(child for child in reversed(children.get(row["id"], [])) if child["type"] in OUTLINE_TYPES)
        texts = {row["id"]: row["text"] for row in rows if row["id"] in owner}
        targets = {ref.lower() for text in texts.values() for match in REF.finditer(text) for ref in [match[1] or match[2]]}
        referenced = _blocks(conn, [ref for ref in targets if ref not in owner])
        attached = _attached_tags(conn, list(owner))
        titles = {(row["text"] or "").strip().casefold(): row for row in conn.execute(
            "SELECT id, text, json_extract(properties,'$.number') AS number FROM blocks WHERE type='page' AND parent_id IS NULL "
            "AND deleted_at IS NULL ORDER BY json_extract(properties,'$.number') DESC")}
        goal_titles = {row["title"].strip().casefold(): row for row in conn.execute("SELECT id, title FROM goals ORDER BY id DESC")}
        names = {ref: row["text"] for ref, row in referenced.items()}
        names.update((bid, _plain(text, {})) for bid, text in texts.items())
        labels = {row["id"]: _plain(row["text"], names) for row in tops}
        by_label: dict[str, str] = {}
        for row in tops:
            by_label.setdefault(labels[row["id"]].casefold(), row["id"])

        nodes: dict[str, dict] = {}
        links: dict[tuple[str, str, str], None] = {}

        def note(row, kind: str = "page") -> str:
            node = f"page:{row['id']}"
            text = row["text"] or ""
            title = text.strip().split("\n", 1)[0] if kind == "quick_note" else text
            nodes.setdefault(node, {"id": node, "kind": "note", "label": title[:LABEL] or "Untitled",
                                    "ref": row["id"], "number": row["number"], "type": kind})
            return node

        def edge(source: str, target: str, kind: str) -> None:
            if source != target:
                links.setdefault((source, target, kind), None)

        for top in tops:
            me = f"aspiration:{top['id']}"
            for bid in members[top["id"]]:
                text = texts[bid]
                for match in WIKI.finditer(text):
                    title = match[1].strip()
                    key = title.casefold()
                    if key in titles:
                        edge(me, note(titles[key]), "link")
                    elif key in goal_titles:
                        goal = goal_titles[key]
                        nodes.setdefault(f"goal:{goal['id']}", {"id": f"goal:{goal['id']}", "kind": "goal",
                                                                "label": goal["title"][:LABEL], "ref": goal["id"]})
                        edge(me, f"goal:{goal['id']}", "link")
                    elif key in by_label:
                        edge(me, f"aspiration:{by_label[key]}", "link")
                    elif title:
                        nodes.setdefault(f"topic:{key}", {"id": f"topic:{key}", "kind": "topic", "label": title[:LABEL], "ref": None})
                        edge(me, f"topic:{key}", "link")
                tags = [match[1] for match in TAG.finditer(text)] + attached.get(bid, [])
                for name in tags:
                    key = name.casefold()
                    nodes.setdefault(f"tag:{key}", {"id": f"tag:{key}", "kind": "tag", "label": f"#{name}", "ref": None})
                    edge(me, f"tag:{key}", "tag")
                for match in REF.finditer(text):
                    ref = (match[1] or match[2]).lower()
                    if ref in owner:
                        edge(me, f"aspiration:{owner[ref]}", "ref")
                    elif ref in referenced and referenced[ref]["root_type"] in SOURCES:
                        target = referenced[ref]
                        edge(me, note({"id": target["page_id"], "text": target["root_text"], "number": target["number"]},
                                      target["root_type"]), "ref")

        # What points at an aspiration from outside the Aspire page.
        live = ("JOIN blocks s ON s.id={column} AND s.deleted_at IS NULL AND s.page_id<>? "
                "JOIN blocks r ON r.id=s.page_id AND r.deleted_at IS NULL AND r.type IN ('page','document','quick_note','sheet')")
        columns = "r.id, r.type, r.text, json_extract(r.properties,'$.number') AS number"
        owned_ids = list(owner)
        for start in range(0, len(owned_ids), 500):
            chunk = owned_ids[start:start + 500]
            for row in conn.execute(f"SELECT DISTINCT b.target_id, {columns} FROM block_refs b " + live.format(column="b.source_id") +
                                    f" WHERE b.kind='block' AND b.target_id IN ({','.join('?' * len(chunk))}) ORDER BY r.id, b.target_id", (pid, *chunk)):
                edge(note(row, row["type"]), f"aspiration:{owner[row['target_id']]}", "backlink")
        unclaimed = {key: bid for key, bid in by_label.items() if key not in titles and key not in goal_titles}
        unclaimed_titles = list(unclaimed)
        for start in range(0, len(unclaimed_titles), 500):
            chunk = unclaimed_titles[start:start + 500]
            for row in conn.execute(f"SELECT DISTINCT t.topic, {columns} FROM block_topics t " + live.format(column="t.block_id") +
                                    f" WHERE t.kind='page' AND t.topic IN ({','.join('?' * len(chunk))}) ORDER BY r.id, t.topic", (pid, *chunk)):
                edge(note(row, row["type"]), f"aspiration:{unclaimed[row['topic']]}", "backlink")
        for start in range(0, len(owned_ids), 500):
            chunk = owned_ids[start:start + 500]
            for row in conn.execute(f"SELECT l.ref, g.id, g.title FROM goal_links l JOIN goals g ON g.id=l.goal_id WHERE l.kind='block' "
                                    f"AND l.ref IN ({','.join('?' * len(chunk))}) ORDER BY g.id, l.ref", chunk):
                nodes.setdefault(f"goal:{row['id']}", {"id": f"goal:{row['id']}", "kind": "goal",
                                                       "label": row["title"][:LABEL], "ref": row["id"]})
                edge(f"goal:{row['id']}", f"aspiration:{owner[row['ref']]}", "goal")

    aspirations = [{"id": f"aspiration:{row['id']}", "kind": "aspiration",
                    "label": labels[row["id"]] if len(labels[row["id"]]) <= LABEL else f"{labels[row['id']][:LABEL - 1]}…",
                    "ref": row["id"], "text": row["text"], "created_at": row["created_at"]} for row in reversed(tops)]
    others = sorted(nodes.values(), key=lambda node: (node["kind"], node["label"].casefold(), node["id"]))
    return {"page": {"id": pid, "number": page["number"]}, "nodes": aspirations + others,
            "links": [{"source": source, "target": target, "kind": kind} for source, target, kind in links]}


def _blocks(conn: sqlite3.Connection, ids: list[str]) -> dict[str, sqlite3.Row]:
    """Live referenced blocks with their root's ID, type, text and number."""
    found: dict[str, sqlite3.Row] = {}
    for start in range(0, len(ids), 500):
        chunk = ids[start:start + 500]
        found.update((row["id"], row) for row in conn.execute(
            "SELECT b.id, b.page_id, b.text, r.type AS root_type, r.text AS root_text, "
            "json_extract(r.properties,'$.number') AS number FROM blocks b JOIN blocks r ON r.id=b.page_id "
            f"WHERE b.deleted_at IS NULL AND r.deleted_at IS NULL AND b.id IN ({','.join('?' * len(chunk))})", chunk))
    return found


def _attached_tags(conn: sqlite3.Connection, ids: list[str]) -> dict[str, list[str]]:
    """Tag records attached to each block (by hand, automatically or accepted), by name."""
    names: dict[str, list[str]] = {}
    for start in range(0, len(ids), 500):
        chunk = ids[start:start + 500]
        for row in conn.execute("SELECT t.block_id, g.text FROM block_tags t JOIN blocks g ON g.id=t.tag_id AND g.deleted_at IS NULL "
                                f"WHERE t.block_id IN ({','.join('?' * len(chunk))}) ORDER BY g.text", chunk):
            names.setdefault(row["block_id"], []).append(row["text"])
    return names
