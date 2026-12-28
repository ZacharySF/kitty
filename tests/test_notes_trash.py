"""Several things of Notes to Trash at once and back, whatever their kinds (server/src/notes/trash.rs)."""
from __future__ import annotations

from contextlib import closing

import pytest
from terminal_support import front_site

from kitty.db import connect


@pytest.fixture
def running(workspace):
    workspace.conn.close()
    with front_site(workspace.settings) as site:
        yield site


def ask(running, path, body=None, expect=200):
    status, answer = running.request(path, body)
    assert status == expect, answer
    return answer


def one_of_each(running):
    """A page with words and a map of its own, a quick note, a sheet, a map and a document, as the list names them."""
    book = ask(running, "/api/notes/notebooks", {"title": "Synthetic"})["id"]
    page = ask(running, "/api/notes/pages", {"notebook_id": book, "title": "Hash rings"})["id"]
    own = ask(running, f"/api/notes/pages/{page}/map", {})["map_id"]
    note = ask(running, "/api/quick-notes/create", {"body": "Oat milk"})["id"]
    sheet = ask(running, "/api/sheets/create", {"title": "Grades"})["id"]
    free = ask(running, "/api/schema/create", {"title": "Forces", "mode": "study"})["id"]
    document = ask(running, "/api/documents", {"title": "Essay", "content": "Words", "format": "markdown", "notebook_id": book})["id"]
    return [{"kind": kind, "id": number} for kind, number in
            (("page", page), ("quick_note", note), ("sheet", sheet), ("map", free), ("document", document))], page, own


def everything(running):
    listed = {path: ask(running, path) for path in ("/api/notes", "/api/quick-notes", "/api/sheets", "/api/schema", "/api/documents")}
    return {"pages": listed["/api/notes"]["pages"], "notes": listed["/api/quick-notes"]["notes"], "sheets": listed["/api/sheets"]["sheets"],
            "maps": listed["/api/schema"]["maps"], "documents": listed["/api/documents"]["documents"]}


def without_revisions(state):
    return {kind: [{key: value for key, value in row.items() if key != "revision"} for row in rows] for kind, rows in state.items()}


def test_every_kind_goes_to_trash_in_one_change_and_comes_back_as_it_was(running, workspace):
    items, page, own = one_of_each(running)
    before = everything(running)
    trashed = ask(running, "/api/notes/trash", {"items": items})["items"]
    gone = everything(running)
    assert [len(gone[kind]) for kind in ("pages", "notes", "sheets", "documents")] == [0, 0, 0, 0]
    assert [one["id"] for one in gone["maps"]] == [own], "the page keeps its own map, as a deleted page does"
    kept = {(one["root"]["type"], one["root"]["number"]) for one in ask(running, "/api/blocks/trash")["items"]}
    assert kept == {(one["kind"], one["id"]) for one in items if one["kind"] != "map"}
    assert [one["title"] for one in ask(running, "/api/schema/trash")["items"]] == ["Forces"]
    with closing(connect(workspace.settings.db_path)) as conn:
        stamps = conn.execute("SELECT DISTINCT deleted_at FROM blocks WHERE deleted_at IS NOT NULL").fetchall()
    assert len(stamps) == 1, "it was several changes"
    assert ask(running, "/api/notes/trash/restore", {"items": trashed})["items"] == items
    assert without_revisions(everything(running)) == without_revisions(before), "each has its words, its place and its time again"
    assert ask(running, "/api/schema/trash") == {"items": []}


def test_a_pages_map_returns_to_its_page_and_a_taken_number_is_not_overwritten(running):
    _, page, own = one_of_each(running)
    free = max(one["id"] for one in ask(running, "/api/schema")["maps"])
    trashed = ask(running, "/api/notes/trash", {"items": [{"kind": "map", "id": own}, {"kind": "map", "id": free}]})["items"]
    assert ask(running, f"/api/notes/pages/{page}/map")["map_id"] is None
    # SQLite gives the highest number out again.
    other = [ask(running, "/api/schema/create", {"title": title, "mode": "study"})["id"] for title in ("Later", "Latest")]
    back = [one["id"] for one in ask(running, "/api/notes/trash/restore", {"items": trashed})["items"]]
    assert ask(running, f"/api/notes/pages/{page}/map")["map_id"] == back[0]
    assert not set(other) & set(back)
    assert sorted(one["title"] for one in ask(running, "/api/schema")["maps"]) == ["Forces", "Hash rings", "Later", "Latest"]


def test_one_that_is_gone_stops_all_of_it(running):
    items, *_ = one_of_each(running)
    before = everything(running)
    for wrong, status in (({"kind": "sheet", "id": 999}, 404), ({"kind": "map", "id": 999}, 400), ({"kind": "folder", "id": 1}, 400)):
        ask(running, "/api/notes/trash", {"items": [*items, wrong]}, expect=status)
        assert everything(running) == before
    ask(running, "/api/notes/trash", {"items": []}, expect=400)
    ask(running, "/api/notes/trash/restore", {"items": items[:1]}, expect=404)
