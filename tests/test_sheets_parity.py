"""Sheets in rika-server (server/src/sheets, server/src/blocks/sheet.rs) against `kitty.core.sheets`.

The front answers `GET /api/sheets...` and `POST /api/sheets/<op>` itself. Reads are compared
with `sheets.read` on the same database; writes run one scenario through the front and through
`sheets.write` on two copies of one database, at one clock reading and with the same UUIDs, so
every answer (refusals included) and every stored row must be identical. Search, the block API
and schema-map backlinks see sheets as the Python core does.
"""
from __future__ import annotations

import json
import shutil
from contextlib import closing
from datetime import date, datetime, timezone
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

import pytest
from terminal_support import RIKA_SERVER, front_site
from test_backlinks_parity import mapped, node
from test_blocks_parity import Clock, assert_stored_equal, deterministic_uuids, stored_rows

from kitty.core import backlinks, block_api, search, sheets
from kitty.core.blocks import crdt
from kitty.db import connect
from kitty.modules import DEFAULT_MODULES

PREFIX = "/api/sheets/"
INTERNAL = (500, {"error": "Local operation failed; inspect CLI diagnostics"})


@pytest.fixture(autouse=True)
def _built():
    if not RIKA_SERVER.is_file():
        pytest.skip(f"rika-server is not built ({RIKA_SERVER}); run cargo build --release in server/")


def _answer(run):
    try:
        answer = run()
    except sheets.SheetError as refused:
        return refused.status, {"error": str(refused)}
    except Exception:  # what `RequestHandler._dispatch` answers for anything else
        return INTERNAL
    return (404, {"error": "API route not found"}) if answer is None else (200, json.loads(json.dumps(answer)))


def expected_read(conn, path, query=None):
    return _answer(lambda: sheets.read(conn, path, query or {}))


def url(path, query=None):
    return path + ("?" + urlencode(query) if query else "")


def seed_reads(conn):
    physics = conn.execute("INSERT INTO study_subjects(name) VALUES('Physics')").lastrowid
    gone = conn.execute("INSERT INTO study_subjects(name) VALUES('Gone')").lastrowid
    conn.commit()
    log = sheets.create(conn, "Problem log", subject_id=physics, columns=[
        {"name": "Problem", "type": "text"}, {"name": "Score", "type": "number"}, {"name": "Due", "type": "date"}],
        rows=[["P1", "1,234.5", "2026-02-28"], ["P2 \u00e9\u4e16", 2.5, None], [None, 1e16, " 2026-01-01 "], ["", "-3e2", None]])
    tricks = sheets.create(conn, None, template="tricks", subject_id=gone)
    sheets.add_row(conn, tricks["id"], tricks["revision"], {tricks["columns"][0]["id"]: "7"})
    plain = sheets.create(conn, "Reading list")
    deleted = sheets.create(conn, "Deleted")
    sheets.delete(conn, deleted["id"], deleted["revision"])
    conn.execute("DELETE FROM study_subjects WHERE id=?", (gone,))
    conn.commit()
    return {"physics": physics, "gone": gone, "sheets": [log["id"], tricks["id"], plain["id"]], "deleted": deleted["id"]}


def test_the_front_reads_sheets_as_the_python_core_does(workspace):
    seeded = seed_reads(workspace.conn)
    conn = workspace.conn
    reads = [
        ("/api/sheets", {}), ("/api/sheets", {"subject_id": str(seeded["physics"])}),
        ("/api/sheets", {"subject_id": str(seeded["gone"])}), ("/api/sheets", {"subject_id": "9999999999999999"}),
        ("/api/sheets", {"subject_id": "0"}), ("/api/sheets", {"subject_id": "01"}), ("/api/sheets", {"subject_id": ""}),
        ("/api/sheets", {"subject_id": "x"}), ("/api/sheets", {"subject_id": "1", "x": "1"}), ("/api/sheets", {"page": "2"}),
        ("/api/sheets/templates", {}), ("/api/sheets/templates", {"x": "1"}),
        *((f"/api/sheets/{number}", {}) for number in seeded["sheets"]),
        (f"/api/sheets/{seeded['sheets'][0]}", {"x": "1"}), (f"/api/sheets/{seeded['deleted']}", {}),
        ("/api/sheets/999", {}), ("/api/sheets/9007199254740991", {}), ("/api/sheets/9007199254740992", {}),
        ("/api/sheets/9999999999999999", {}),
    ]
    with front_site(workspace.settings) as site:
        for path, query in reads:
            assert site.request(url(path, query)) == expected_read(conn, path, query), (path, query)
        listed = site.request("/api/sheets")[1]["sheets"]
        assert [item["title"] for item in listed] == ["Reading list", "Tricks & patterns log", "Problem log"]
        assert listed[1]["subject_id"] is None and listed[2]["subject"] == "Physics" and listed[2]["row_count"] == 4
        one = site.request(f"/api/sheets/{seeded['sheets'][0]}")[1]
        assert [list(row["cells"].values()) for row in one["rows"]][:3] == [
            ["P1", 1234.5, "2026-02-28"], ["P2 \u00e9\u4e16", 2.5], [10000000000000000.0, "2026-01-01"]]
        # Paths it does not own fall through to the worker.
        assert site.request("/api/sheets/0")[0] == 404 and site.request("/api/sheets/abc")[0] == 404


# --------------------------------------------------------------------------------- writes

def scenario(call, seeded):
    """Every write, with its refusals, and reads between: each (path, status, answer) in order."""
    answers = []

    def do(op, body=None, expect=200, query=None):
        status, answer = call(PREFIX + op if op else "/api/sheets", body, query)
        assert status == expect, (op, body, answer)
        answers.append((op, status, answer))
        return answer

    physics, history = seeded["physics"], seeded["history"]
    blank = do("create", {})
    log = do("create", {"title": " Problem log ", "subject_id": physics, "columns": [
        {"name": "Problem", "type": "text"}, {"name": "Score", "type": "number"}, {"name": "Due", "type": "date", "default": "today"}]})
    tricks = do("create", {"template": "tricks", "subject_id": history, "title": None})
    for body, status in (
        ({"template": "nope"}, 400), ({"template": 3}, 400), ({"template": 2.5}, 400), ({"template": True}, 400),
        ({"template": ["tricks"]}, 500), ({"template": "tricks", "columns": [{"name": "A", "type": "text"}]}, 400),
        ({"title": ""}, 400), ({"title": "   "}, 400), ({"title": "x" * 201}, 400), ({"title": 5}, 400), ({"title": "a\x00b"}, 400),
        ({"columns": []}, 400), ({"columns": "x"}, 400), ({"columns": [{"name": "A"}]}, 400), ({"columns": ["A"]}, 400),
        ({"columns": [{"name": "A", "type": "text", "extra": 1}]}, 400), ({"columns": [{"name": "A", "type": "bogus"}]}, 400),
        ({"columns": [{"name": "A", "type": "text"}, {"name": " a ", "type": "number"}]}, 400),
        ({"columns": [{"name": "A", "type": "text"}, {"name": "B", "type": "text", "default": "today"}]}, 400),
        ({"columns": [{"name": "A", "type": "date", "default": "tomorrow"}]}, 400), ({"columns": [{"name": "", "type": "text"}]}, 400),
        ({"columns": [{"name": "x" * 101, "type": "text"}]}, 400),
        ({"columns": [{"name": f"c{index}", "type": "text"} for index in range(51)]}, 400),
        ({"subject_id": 0}, 400), ({"subject_id": True}, 400), ({"subject_id": 1.0}, 400), ({"subject_id": 99999}, 404),
        ({"subject_id": 2**70}, 400), ({"bogus": 1}, 400),
    ):
        do("create", body, status)
    do(None)
    do(None, query={"subject_id": str(physics)})

    number, revision = log["id"], log["revision"]
    problem, score, due = (column["id"] for column in log["columns"])
    saved = do("save", {"id": number, "revision": revision, "title": " Problem log 2 "})
    do("save", {"id": number, "revision": revision, "title": "stale"}, 409)
    do("save", {"id": number, "revision": True}, 409)
    do("save", {"id": number, "revision": 1.0 * saved["revision"]}, 409)
    do("save", {"id": str(number), "revision": saved["revision"]}, 400)
    do("save", {"id": 2**53, "revision": 1}, 400)
    do("save", {"id": 2**70, "revision": 1}, 400)
    do("save", {"id": 999, "revision": 1}, 404)
    do("save", {"id": number, "revision": revision, "subject_id": 99999}, 409)
    do("save", {"id": number, "revision": saved["revision"], "subject_id": 99999}, 404)
    do("save", {"id": number, "revision": saved["revision"], "title": None}, 400)
    do("save", {"id": number}, 400)
    detached = do("save", {"id": number, "revision": saved["revision"], "subject_id": None, "title": "Problem log 2"})
    current = do("save", {"id": number, "revision": detached["revision"], "subject_id": physics})

    def at(op, body, expect=200):
        nonlocal current
        answer = do(op, {"id": number, "revision": current["revision"], **body}, expect)
        if expect == 200:
            current = answer
        return answer

    # Columns: added at the end, first and after another; refusals.
    notes = at("columns/add", {"name": "Notes", "type": "text"})["columns"][-1]["id"]
    first = at("columns/add", {"name": "First", "type": "number", "after": None})["columns"][0]["id"]
    at("columns/add", {"name": "Middle", "type": "date", "default": "today", "after": problem})
    for body, status in (({"name": "notes", "type": "text"}, 400), ({"name": "X", "type": "bogus"}, 400),
                         ({"name": "X", "type": "number", "default": "today"}, 400), ({"name": "X", "type": "date", "default": 1}, 400),
                         ({"name": "X", "type": "text", "after": "cmissing"}, 404), ({"name": "", "type": "text"}, 400),
                         ({"name": "X"}, 400)):
        at("columns/add", body, status)
    do("columns/add", {"id": number, "revision": 1, "name": "", "type": "text"}, 400)

    # Rows: typed cells, defaults, placement; refusals.
    one = at("rows/add", {"cells": {problem: "P1", score: "1,234.5"}})["rows"][-1]["id"]
    two = at("rows/add", {"cells": {score: 2.5, due: " 2026-02-28 ", notes: 42}, "after": None})["rows"][0]["id"]
    three = at("rows/add", {"cells": {problem: 1e-7, score: 1e16, first: "-0", due: None}, "after": one})["rows"][-1]["id"]
    at("rows/add", {"cells": {problem: "", score: " ", notes: 2**60, first: "+12e-1"}})
    at("rows/add", {})
    at("rows/add", {"cells": None})
    for cells, status in (({score: "abc"}, 400), ({due: "2026-02-30"}, 400), ({due: "0000-01-01"}, 400), ({score: "1e999"}, 400),
                          ({score: True}, 400), ({problem: True}, 400), ({problem: ["x"]}, 400), ({problem: "a\x00"}, 400),
                          ({problem: "x" * 4001}, 400), ({"cmissing": 1}, 400), ("x", 400), ([1], 400), ({due: 20260101}, 400)):
        at("rows/add", {"cells": cells}, status)
    at("rows/add", {"cells": {}, "after": "nope"}, 404)
    at("rows/add", {"cells": {}, "after": 5}, 404)
    at("rows/save", {"row": two, "cells": {problem: "P2", score: None, notes: "9,999"}})
    at("rows/save", {"row": one, "cells": None})
    at("rows/save", {"row": "nope", "cells": {}}, 404)
    at("rows/save", {"row": one, "cells": {score: "x"}}, 400)
    at("rows/save", {"row": one}, 400)
    at("rows/move", {"row": three, "after": None})
    at("rows/move", {"row": one, "after": two})
    at("rows/move", {"row": one, "after": one}, 400)
    at("rows/move", {"row": 3, "after": None}, 404)
    at("rows/move", {"row": one, "after": "nope"}, 404)

    # Columns: renamed, retyped (cells convert or the change is refused), defaults, moved, deleted.
    at("columns/save", {"column": notes, "name": "Remarks"})
    at("columns/save", {"column": notes, "name": "problem"}, 400)
    at("columns/save", {"column": "cmissing", "name": "X"}, 404)
    at("columns/save", {"column": problem, "type": "number"}, 400)
    at("columns/save", {"column": notes, "type": "number"})
    at("columns/save", {"column": score, "type": "text", "name": "Score text"})
    at("columns/save", {"column": score, "type": "number"})
    at("columns/save", {"column": due, "type": "text"})
    at("columns/save", {"column": due, "type": "date", "default": "today"})
    at("columns/save", {"column": first, "type": "date"}, 400)
    at("columns/save", {"column": due, "default": None})
    at("columns/save", {"column": problem, "default": "today"}, 400)
    at("columns/save", {"column": problem, "type": "bogus"}, 400)
    at("columns/save", {"column": problem, "name": ""}, 400)
    at("columns/move", {"column": problem, "after": None})
    at("columns/move", {"column": first, "after": due})
    at("columns/move", {"column": first, "after": first}, 400)
    at("columns/move", {"column": "cmissing", "after": None}, 404)
    at("columns/move", {"column": first, "after": "cmissing"}, 404)
    at("columns/delete", {"column": notes})
    at("columns/delete", {"column": "cmissing"}, 404)
    at("rows/delete", {"row": three})
    at("rows/delete", {"row": three}, 404)
    do(None)
    do(str(number))

    # A sheet keeps one column.
    lonely = blank
    for column in blank["columns"][:-1]:
        lonely = do("columns/delete", {"id": blank["id"], "revision": lonely["revision"], "column": column["id"]})
    do("columns/delete", {"id": blank["id"], "revision": lonely["revision"], "column": blank["columns"][-1]["id"]}, 400)

    # The Quant class and its tricks log: made once, then found again.
    do("quant", {})
    do("quant", {})
    do("quant", {"x": 1}, 400)
    quant = do(None, query={})["sheets"][0]
    do("delete", {"id": quant["id"], "revision": quant["revision"]})
    do("quant", {})
    do("quant", {})

    # A deleted class leaves its sheets unassigned.
    call("@sql", f"DELETE FROM study_subjects WHERE id={history}", None)
    do(None)
    do(str(tricks["id"]))
    do("delete", {"id": tricks["id"], "revision": tricks["revision"] + 1}, 409)
    do("delete", {"id": tricks["id"], "revision": tricks["revision"], "x": 1}, 400)
    do("delete", {"id": tricks["id"], "revision": tricks["revision"]})
    do("delete", {"id": tricks["id"], "revision": tricks["revision"]}, 404)
    do(str(tricks["id"]), expect=404)
    do(None)
    return answers


class Reference:
    def __init__(self, db_path):
        self.conn = connect(db_path)

    def __call__(self, path, body, query):
        if path == "@sql":
            self.conn.execute(body)
            self.conn.commit()
            return 200, None
        if body is None:
            return expected_read(self.conn, path, query)
        return _answer(lambda: sheets.write(self.conn, path.removeprefix(PREFIX), body))


class Through:
    def __init__(self, site, db_path):
        self.site, self.db_path = site, db_path

    def __call__(self, path, body, query):
        if path == "@sql":
            with closing(connect(self.db_path)) as conn:
                conn.execute(body)
                conn.commit()
            return 200, None
        return self.site.request(url(path, query), body)


def test_the_front_writes_sheets_as_the_python_core_does(workspace, tmp_path, monkeypatch):
    conn = workspace.conn
    seeded = {"physics": conn.execute("INSERT INTO study_subjects(name) VALUES('Physics')").lastrowid,
              "history": conn.execute("INSERT INTO study_subjects(name) VALUES('History')").lastrowid}
    conn.commit()
    conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    conn.close()
    reference_path = tmp_path / "reference.db"
    shutil.copy(workspace.settings.db_path, reference_path)
    # The real time: the date a `today` column fills in is this computer's, on both sides.
    base = datetime.now(timezone.utc).replace(microsecond=0)

    with monkeypatch.context() as patch:
        deterministic_uuids(patch)
        Clock.value = base
        reference = Reference(reference_path)
        try:
            expected = scenario(reference, seeded)
        finally:
            reference.conn.close()
            crdt._CACHE.clear()

    clock, counter = tmp_path / "clock", tmp_path / "uuids"
    clock.write_text(base.isoformat(), encoding="utf-8")
    counter.write_text("0", encoding="utf-8")
    with front_site(workspace.settings, env={"KITTY_TEST_CLOCK": str(clock), "KITTY_TEST_UUIDS": str(counter)}) as site:
        actual = scenario(Through(site, workspace.settings.db_path), seeded)

    assert len(actual) == len(expected) > 120
    for index, (answer, wanted) in enumerate(zip(actual, expected, strict=True)):
        assert answer == wanted, (index, answer[0])
    assert_stored_equal(stored_rows(workspace.settings.db_path), stored_rows(reference_path))
    # The scenario reached what it is about.
    statuses = {status for _, status, _ in expected}
    assert statuses == {200, 400, 404, 409, 500}
    quant = [answer for op, status, answer in expected if op == "quant" and status == 200]
    assert [(item["created_subject"], item["created_sheet"]) for item in quant] == [
        (True, True), (False, False), (False, True), (False, False)]
    added = [answer for op, status, answer in expected if op == "rows/add" and status == 200]
    assert date.today().isoformat() in json.dumps(added[0]["rows"])


def test_a_today_column_and_todays_page_take_this_computers_date_not_utcs(workspace):
    now = datetime.now(timezone.utc)
    zone = "Pacific/Kiritimati" if now.hour >= 10 else "Pacific/Pago_Pago"  # 14 hours ahead or 11 behind: never UTC's date
    today = now.astimezone(ZoneInfo(zone)).date().isoformat()
    with front_site(workspace.settings, {"TZ": zone}) as site:
        status, made = site.request(PREFIX + "create", {"template": "tricks"})
        assert status == 200 and made["columns"][2] == {"id": made["columns"][2]["id"], "name": "Date logged", "type": "date",
                                                        "default": "today"}
        status, added = site.request(PREFIX + "rows/add", {"id": made["id"], "revision": made["revision"]})
        assert status == 200 and added["rows"][0]["cells"] == {made["columns"][2]["id"]: today}
        status, page = site.request("/api/notes/daily", {})
        assert status == 200 and page["title"] == today


def test_quant_setup_over_http_is_idempotent(workspace):
    workspace.conn.execute("INSERT INTO study_subjects(name) VALUES('QUANT')")
    workspace.conn.commit()
    with front_site(workspace.settings) as site:
        status, first = site.request(PREFIX + "quant", {})
        assert status == 200 and (first["created_subject"], first["created_sheet"]) == (False, True)
        status, again = site.request(PREFIX + "quant", {})
        assert status == 200 and (again["created_subject"], again["created_sheet"]) == (False, False)
        assert again["sheet"] == first["sheet"] and again["subject_id"] == first["subject_id"]
        assert first["sheet"]["title"] == "Tricks & patterns" and first["sheet"]["template"] == "tricks"
        assert first["sheet"]["subject"] == "QUANT"
        assert [item["id"] for item in site.request("/api/sheets")[1]["sheets"]] == [first["sheet"]["id"]]
    with closing(connect(workspace.settings.db_path)) as conn:
        assert conn.execute("SELECT COUNT(*) FROM study_subjects").fetchone()[0] == 1
        assert sheets.setup_quant(conn)["sheet"] == sheets.get(conn, first["sheet"]["id"])


# ------------------------------------------------------------------ search, links, backlinks

def seed_links(conn):
    reading = sheets.create(conn, "Reading list", columns=[{"name": "Book", "type": "text"}, {"name": "Pages", "type": "number"}],
                            rows=[["Zygomorphic flowers", 320], ["Photosynthesis basics", "1,024"]])
    other = sheets.create(conn, "Zygomorphic tally", rows=[["zygomorphic again", None]])
    page = block_api.create_page(conn, "Linker", blocks=["See [[Reading list]] today", "the reading list is long",
                                                         "zygomorphic petals"])
    study = mapped(conn, "Botany", [node("photo", "Photosynthesis"), node("zygo", "Zygomorphic")])
    conn.commit()
    root = conn.execute("SELECT id FROM blocks WHERE type='sheet' AND json_extract(properties,'$.number')=?",
                        (reading["id"],)).fetchone()[0]
    return {"reading": reading, "other": other, "page": page, "map": study, "root": root,
            "row": reading["rows"][0]["id"]}


def test_search_and_the_block_api_see_sheets_as_the_python_core_does(workspace):
    seeded = seed_links(workspace.conn)
    conn = workspace.conn
    with front_site(workspace.settings) as site:
        for query, kinds in (("zygomorphic", None), ("zygomorphic", ["sheet"]), ("reading list", None), ("1024", None),
                             ("photosynthesis", ["sheet", "note_page"])):
            params = {"q": query, **({"kinds": ",".join(kinds)} if kinds else {})}
            status, answer = site.request(url("/api/search", params))
            assert status == 200 and answer == search.search(conn, query, kinds=kinds, modules=DEFAULT_MODULES), query
        found = site.request(url("/api/search", {"q": "zygomorphic"}))[1]["hits"]
        assert {(hit["kind"], hit["view"]) for hit in found} >= {("sheet", "sheets"), ("note_page", "notes")}
        status, kinds = site.request(url("/api/search", {"q": "a", "kinds": "bogus"}))
        assert (status, kinds) == (400, {"error": "Kinds are " + ", ".join(search.KINDS)})

        status, blocks_found = site.request(url("/api/blocks/search", {"q": "zygomorphic"}))
        assert status == 200 and blocks_found == block_api.search_blocks(conn, "zygomorphic", limit=20)
        assert "sheet" in {hit["root_type"] for hit in blocks_found["hits"]}
        for query in ({}, {"kind": "sheet"}, {"kind": "page"}, {"q": "reading"}):
            status, pages = site.request(url("/api/blocks/pages", query))
            assert status == 200 and pages == block_api.list_pages(conn, query.get("q", ""), kind=query.get("kind")), query
        assert {page["type"] for page in site.request("/api/blocks/pages")[1]["pages"]} >= {"sheet", "page"}
        assert site.request(url("/api/blocks/pages", {"kind": "tag"})) == (
            400, {"error": "Page kind is one of: page, document, quick_note, sheet"})
        for target in (seeded["root"], seeded["row"], seeded["page"]["page_id"]):
            status, answer = site.request(url("/api/blocks/backlinks", {"id": target}))
            assert status == 200 and answer == json.loads(json.dumps(block_api.backlinks(conn, target))), target
        linked = site.request(url("/api/blocks/backlinks", {"id": seeded["root"]}))[1]
        assert linked["links"]["count"] == 1 and linked["mentions"]["count"] == 1 and linked["target"]["kind"] == "sheet"

        applyai = "applyai" in DEFAULT_MODULES
        status, answer = site.request(url("/api/schema/backlinks", {"map_id": str(seeded["map"]["id"])}))
        assert status == 200 and answer == json.loads(json.dumps(backlinks.suggestions(conn, seeded["map"]["id"], applyai=applyai)))
        assert any(ref["kind"] == "sheet" and ref["view"] == "sheets"
                   for item in answer["suggestions"] for ref in item["references"]), answer
        for query in ({"term": "photosynthesis"}, {"term": "zygomorphic", "exclude": f"sheet:{seeded['other']['id']}"}):
            status, answer = site.request(url("/api/schema/backlinks", query))
            expected = backlinks.mentions(conn, query["term"], query.get("exclude"), applyai=applyai)
            assert status == 200 and answer == json.loads(json.dumps(expected)), query
