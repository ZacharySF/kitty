"""record_events: the append-only history of browser mutations through WebApplication.mutate.

The calendar's, study's, the opportunities', the mind maps' (linking backlinks included) and
the Notes' mutations are answered and recorded by rika-server (tests/test_calendar.py,
tests/test_study_parity.py, tests/test_opportunities_parity.py, tests/test_schema_parity.py,
tests/test_backlinks_parity.py, tests/test_notes_parity.py)."""
from __future__ import annotations

import logging
import sqlite3

import pytest

from kitty.core import documents, notes, quick_notes, record_events
from kitty.web_server import ROUTE_MODULES, APIError, WebApplication
from terminal_support import front_site


@pytest.fixture
def app(workspace, tmp_path):
    application = WebApplication(workspace.settings, workspace.config, tmp_path, ui_session="ui-test")
    yield application
    application.close()


def events(conn):
    return [tuple(row) for row in conn.execute(
        "SELECT section, entity, entity_id, action, route FROM record_events ORDER BY seq")]


def test_migration_creates_an_append_only_table(workspace):
    conn = workspace.conn
    columns = [row[1] for row in conn.execute("PRAGMA table_info(record_events)")]
    assert columns == ["seq", "at", "section", "entity", "entity_id", "action", "route"]
    indexes = {row[1]: [col[2] for col in conn.execute(f"PRAGMA index_info({row[1]})")]
               for row in conn.execute("PRAGMA index_list(record_events)")}
    assert ["section", "seq"] in indexes.values()
    conn.execute("INSERT INTO record_events(at, section, entity, entity_id, action, route)"
                 " VALUES ('2030-01-01T00:00:00Z', 'notes', 'page', '1', 'save', '/api/notes/pages/1')")
    with pytest.raises(sqlite3.DatabaseError, match="append-only"):
        conn.execute("UPDATE record_events SET action = 'delete'")
    with pytest.raises(sqlite3.DatabaseError, match="append-only"):
        conn.execute("DELETE FROM record_events")
    assert events(conn) == [("notes", "page", "1", "save", "/api/notes/pages/1")]


def front_mutate(site, path, body):
    """A mutation rika-server answers and records (server/src/jobs/)."""
    status, data = site.request(path, body)
    assert status == 200, (path, data)
    return data


def _jobs(app, site, conn):
    job = app.mutate(conn, "/api/jobs/add", {"company": "Acme", "title": "Intern",
                                             "url": "https://example.invalid/acme"})
    path = f"/api/jobs/{job['id']}"
    front_mutate(site, path, {"action": "favorite", "value": True})
    return ("jobs", "job", str(job["id"]), "favorite", path)


def _reminders(app, site, conn):
    reminder = front_mutate(site, "/api/reminders", {"date": "2030-01-05", "note": "Call back"})
    return ("reminders", "reminder", str(reminder["id"]), "create", "/api/reminders")


@pytest.mark.parametrize("case", [_jobs, _reminders], ids=lambda case: case.__name__[1:])
def test_one_real_route_per_section_is_captured(app, workspace, case):
    conn = workspace.conn
    with front_site(workspace.settings) as site:
        expected = case(app, site, conn)
    captured = events(conn)
    assert captured[-1] == expected
    assert all(section in record_events.SECTIONS for section, *_ in captured)


def test_block_backed_writes_are_left_to_op_log(app, workspace):
    """Documents and quick notes are block transactions: op_log is their history, so the Brain
    counts each of them once. (Notes, document and quick-note writes are answered by rika-server,
    which leaves them to op_log as well and still captures a notebook, a plain table:
    tests/test_notes_parity.py, tests/test_documents_parity.py, tests/test_blocks_parity.py;
    here the core writes them.)"""
    conn = workspace.conn
    before = conn.execute("SELECT COUNT(*) FROM op_log").fetchone()[0]
    notebook = notes.create_notebook(conn, "Physics")
    documents.save(conn, {"title": "Paper", "content": "Body", "format": "text", "notebook_id": notebook["id"]})
    note = quick_notes.create(conn, "Buy milk")
    quick_notes.delete(conn, note["id"], note["revision"])
    assert events(conn) == []
    assert conn.execute("SELECT COUNT(*) FROM op_log").fetchone()[0] - before >= 3


def test_sheet_imports_use_block_history_without_record_events(app, workspace):
    conn = workspace.conn
    body = {"format": "csv", "data": "Problem,Score\nP1,5\n", "header": True}
    before = record_events.op_log_mark(conn)
    app.mutate(conn, "/api/sheets/import/preview", body)
    assert record_events.op_log_mark(conn) == before
    assert events(conn) == []
    app.mutate(conn, "/api/sheets/import", {**body, "title": "Problem log"})
    assert record_events.op_log_mark(conn) > before
    assert events(conn) == []


def test_edits_and_deletes_resolve_the_entity_from_path_result_or_body(app, workspace):
    # Routes rika-server answers and records (the parity tests): their rules are still the reference.
    assert record_events.classify("/api/notes/notebooks", {"title": "Words"}, {"id": 3, "title": "Words"}) == ("notes", "notebook", "3", "create")
    assert record_events.classify("/api/notes/reorder", {"kind": "folders", "ids": [2]}, {"ok": True}) == ("notes", "folder", None, "reorder")
    assert record_events.classify("/api/study/subjects", {"id": 4, "revision": 1, "action": "delete"}, {"deleted": 4}) == ("study", "subject", "4", "delete")
    assert record_events.classify("/api/opportunities", {"title": "Hackathon"}, {"id": 7, "title": "Hackathon"}) == ("opportunities", "opportunity", "7", "create")
    assert record_events.classify("/api/opportunities/7/items", {"revision": 1, "title": "Task"}, {"id": 7}) == ("opportunities", "opportunity", "7", "items")


def test_non_content_and_failed_mutations_are_not_captured(app, workspace):
    conn = workspace.conn
    app.mutate(conn, "/api/calendar/import/preview", {"format": "csv", "content": "title,date\nLab,2030-01-01\n"})
    revision = conn.execute("SELECT revision FROM study_settings").fetchone()[0]
    app.mutate(conn, "/api/study/settings", {"revision": revision, "sound": False})
    with pytest.raises(APIError):
        app.mutate(conn, "/api/quick-notes/save", {"id": 999, "revision": 1, "body": "missing"})
    with pytest.raises(APIError):
        app.mutate(conn, "/api/notes/attachments", {"name": "missing data"})
    assert events(conn) == []


def test_logged_mutations_are_left_to_their_own_history(app, workspace):
    """Grading writes flash_reviews and job status writes status_events; neither is captured twice."""
    conn = workspace.conn
    job = app.mutate(conn, "/api/jobs/add", {"company": "Acme", "title": "Intern",
                                             "url": "https://example.invalid/acme"})
    with front_site(workspace.settings) as site:
        front_mutate(site, f"/api/jobs/{job['id']}", {"action": "applied", "value": True})
    assert [row[3] for row in events(conn)] == ["create"]
    assert conn.execute("SELECT COUNT(*) FROM status_events").fetchone()[0] == 1


def test_a_capture_failure_never_fails_the_request(app, workspace, monkeypatch, caplog):
    def broken(*args, **kwargs):
        raise sqlite3.OperationalError("disk I/O error")

    monkeypatch.setattr(record_events, "append", broken)
    with caplog.at_level(logging.WARNING, logger="kitty.core.record_events"):
        job = app.mutate(workspace.conn, "/api/jobs/add", {"company": "Acme", "title": "Kept", "url": "https://example.invalid/kept"})
    assert job["id"]
    assert events(workspace.conn) == []
    assert any("not recorded" in record.message for record in caplog.records)


def test_unknown_routes_in_content_sections_fall_back_to_the_route_shape():
    event = record_events.classify("/api/notes/widgets/7/pin", {}, {"ok": True})
    assert event == record_events.Event("notes", "widget", "7", "pin")
    event = record_events.classify("/api/opportunities/gizmos", {}, {"item": {"id": 4}})
    assert event == record_events.Event("opportunities", "gizmo", "4", "create")


def test_every_route_prefix_is_classified():
    """A new feature prefix must be declared content (with a section) or non-content."""
    prefixes = {prefix.split("/")[2] for prefix, _ in ROUTE_MODULES}
    declared = set(record_events.SECTION_PREFIXES) | set(record_events.NON_CONTENT_PREFIXES)
    assert prefixes <= declared
    assert not set(record_events.SECTION_PREFIXES) & set(record_events.NON_CONTENT_PREFIXES)
    for path in ("/api/reload", "/api/modules", "/api/account/onboarding", "/api/ai/settings",
                 "/api/notes/preferences", "/api/notes/pages/3/viewport",
                 "/api/study/timer", "/api/calendar/google/sync",
                 "/api/opportunities/settings", "/api/opportunities/discover", "/api/terminal/session",
                 "/api/sheets/import/preview", "/api/sheets/quant"):
        assert record_events.classify(path, {}, {"id": 1}) is None, path
    assert record_events.classify("/api/documents/import", {}, {"task": "a" * 32}) is None
