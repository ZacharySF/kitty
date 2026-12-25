"""Application preparation evidence, independent of actual submission history."""
from __future__ import annotations

import sqlite3

from kitty.db.connection import transaction
from kitty.dates import now_iso


def record_attempt(
    conn: sqlite3.Connection, job_id: int, state: str, *, blocker: str | None = None,
    context_id: str | None = None, url: str | None = None,
) -> None:
    """Replace preparation evidence; only verified review readiness gets a ready timestamp."""
    if state not in {"attempted", "partial", "blocked", "ready"}:
        raise ValueError(f"invalid application preparation state: {state}")
    timestamp = now_iso()
    with transaction(conn):
        conn.execute(
            """UPDATE jobs SET fill_state = ?, fill_attempted_at = ?,
               fill_ready_at = ?, fill_blocker = ?, fill_context_id = ?, fill_url = ?,
               updated_at = ? WHERE id = ?""",
            (state, timestamp, timestamp if state == "ready" else None,
             blocker, context_id, url, timestamp, job_id),
        )


def forget_tab(conn: sqlite3.Connection, job_id: int) -> None:
    """The tab kept for a job is gone, and what was filled in it: the form is to be filled anew."""
    with transaction(conn):
        conn.execute(
            """UPDATE jobs SET fill_state = 'unattempted', fill_ready_at = NULL, fill_blocker = NULL,
               fill_context_id = NULL, fill_url = NULL, updated_at = ? WHERE id = ?""", (now_iso(), job_id))


def forget_all_tabs(conn: sqlite3.Connection) -> None:
    """Firefox restarted without its tabs. A job that waited for that restart may go on; the others start anew."""
    with transaction(conn):
        conn.execute("UPDATE jobs SET fill_blocker = NULL, fill_context_id = NULL, updated_at = ?"
                     " WHERE fill_blocker LIKE 'restart_firefox:%'", (now_iso(),))
    for (job_id,) in conn.execute("SELECT id FROM jobs WHERE fill_context_id IS NOT NULL"
                                  " AND fill_state IN ('ready', 'partial', 'blocked')").fetchall():
        forget_tab(conn, job_id)
