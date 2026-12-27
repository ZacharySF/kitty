"""Classes, study time and an observed, continuously alternating Pomodoro timer.

What to study is Cram's (kitty.cram_runtime). Kept here are the study subjects, which the app
calls classes: what notes, sheets and calendars are filed under; the one focus timer; and the
sessions it and Rika log. Rows of the study page there used to be (projects, targets, tasks,
exams, plans and guides) stay in their tables, unread.

Only completed focus and explicit manual study count. Each observed completion
starts the next phase at observation time, never backfilling unattended cycles.
Pauses and breaks never become study time. Revisions and request IDs protect
cross-window mutations and retried commands.
"""
from __future__ import annotations

import hashlib
import json
import re
import uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from kitty.db.connection import transaction

UTC = timezone.utc


class StudyConflict(ValueError):
    """The caller must reload rather than overwrite another window's change."""


def clock(now: datetime | None = None) -> datetime:
    value = now or datetime.now(UTC)
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("A timezone-aware server clock is required")
    return value.astimezone(UTC)


def iso(value: datetime) -> str:
    return value.astimezone(UTC).isoformat()


def text(value, name: str, limit: int = 20000, *, required: bool = False) -> str:
    if not isinstance(value, str) or len(value) > limit or "\x00" in value:
        raise ValueError(f"{name} must be text of at most {limit} characters")
    value = value.strip()
    if required and not value:
        raise ValueError(f"{name} is required")
    return value


def integer(value, name: str, low: int, high: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
        raise ValueError(f"{name} must be an integer between {low} and {high}")
    return value


def boolean(value, name: str) -> int:
    if not isinstance(value, bool):
        raise ValueError(f"{name} must be true or false")
    return int(value)


def zone(value) -> str:
    value = text(value, "Timezone", 100, required=True)
    try:
        ZoneInfo(value)
    except (ZoneInfoNotFoundError, ValueError):
        raise ValueError("Use an IANA timezone such as Europe/London or UTC") from None
    return value


def timestamp(value, name="Timestamp") -> datetime:
    value = text(value, name, 100, required=True)
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise ValueError(f"{name} must be an ISO8601 timestamp with an explicit offset") from None
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise ValueError(f"{name} needs an explicit timezone offset")
    return parsed.astimezone(UTC)


def _fields(body: dict, allowed: set[str]):
    if not isinstance(body, dict) or set(body) - allowed:
        raise ValueError("Unknown study field")


def _class(conn, value):
    if value is None:
        return None
    value = integer(value, "Class", 1, 2**63 - 1)
    if not conn.execute("SELECT id FROM study_subjects WHERE id=?", (value,)).fetchone():
        raise ValueError("That class no longer exists")
    return value


def _revision(row, value):
    if not isinstance(value, int) or isinstance(value, bool) or value != row["revision"]:
        raise StudyConflict("Study state changed in another window. Reload before editing.")


def _settings(conn):
    result = dict(conn.execute("SELECT * FROM study_settings WHERE id=1").fetchone())
    result.pop("id")
    result["sound"] = bool(result["sound"])
    result["notifications"] = bool(result["notifications"])
    return result


def _timer(conn):
    """The one timer; idle, it stands at the start of a focus of the length in use now."""
    timer = dict(conn.execute("SELECT * FROM study_timer WHERE id=1").fetchone())
    if timer["status"] == "idle":
        timer.update(phase="focus", duration_seconds=_settings(conn)["focus_seconds"])
    return timer


def _save_timer(conn, value):
    value["revision"] += 1
    columns = [key for key in value if key != "id"]
    conn.execute("UPDATE study_timer SET " + ",".join(f"{key}=?" for key in columns) + " WHERE id=1",
                 [value[key] for key in columns])


def _remaining(timer, now):
    elapsed = timer["elapsed_seconds"]
    if timer["status"] == "running":
        elapsed += max(0.0, (now - timestamp(timer["running_since"])).total_seconds())
    return max(0.0, timer["duration_seconds"] - elapsed)


def _public_timer(timer, now):
    result = {key: value for key, value in timer.items() if key != "segments_json"}
    result["remaining_seconds"] = _remaining(timer, now)
    return result


def _begin_phase(timer, now, *, running=True):
    timer.update(status="running" if running else "paused", phase_id=str(uuid.uuid4()),
                 started_at=iso(now), running_since=iso(now) if running else None,
                 deadline_at=iso(now + timedelta(seconds=timer["duration_seconds"])) if running else None,
                 elapsed_seconds=0, segments_json="[]", notes="")


def _reconcile(conn, now):
    timer = _timer(conn)
    if timer["status"] != "running" or now < timestamp(timer["deadline_at"]):
        return timer
    ended = timestamp(timer["deadline_at"])
    segments = json.loads(timer["segments_json"])
    segments.append([timer["running_since"], iso(ended)])
    completed_phase = timer["phase"]
    if timer["phase"] == "focus":
        conn.execute("""INSERT OR IGNORE INTO study_sessions
            (source,source_key,subject_id,started_at,ended_at,timezone,duration_seconds,segments_json,notes,created_at)
            VALUES('focus',?,?,?,?,?,?,?,?,?)""",
            (timer["phase_id"], timer["subject_id"], timer["started_at"], iso(ended), timer["timezone"],
             timer["duration_seconds"], json.dumps(segments), timer["notes"], iso(now)))
        timer["cycle"] += 1
        timer["phase"] = "short_break"
        timer["duration_seconds"] = _settings(conn)["short_break_seconds"]
    else:
        timer["phase"] = "focus"
        timer["duration_seconds"] = _settings(conn)["focus_seconds"]
    timer.update(completed_at=iso(ended), completed_phase_id=timer["phase_id"],
                 completed_phase=completed_phase)
    # Deliberately reconcile only one phase. A sleeping/offline browser must not
    # invent hours of study; the next phase's clock begins when it is observed.
    _begin_phase(timer, now)
    _save_timer(conn, timer)
    return timer


def timer_state(conn, *, now=None):
    now = clock(now)
    with transaction(conn, immediate=True):
        timer = _reconcile(conn, now)
    return {"timer": _public_timer(timer, now), "server_now": iso(now), "settings": _settings(conn)}


def _request(conn, body):
    """The command's ID and fingerprint, and its answer when it was already carried out."""
    request_id = text(body.get("request_id"), "Request ID", 100, required=True)
    fingerprint = hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    row = conn.execute("SELECT * FROM study_requests WHERE request_id=?", (request_id,)).fetchone()
    if row:
        if row["fingerprint"] != fingerprint:
            raise StudyConflict("A request ID cannot be reused for different changes")
        return request_id, fingerprint, json.loads(row["response_json"])
    return request_id, fingerprint, None


def timer_command(conn, body, *, now=None):
    _fields(body, {"action", "revision", "request_id", "subject_id", "timezone", "notes"})
    now = clock(now)
    with transaction(conn, immediate=True):
        request_id, fingerprint, replay = _request(conn, body)
        if replay is not None:
            return replay
        timer = _reconcile(conn, now)
        _revision(timer, body.get("revision"))
        action = body.get("action")
        if action == "start":
            if timer["status"] != "idle":
                raise StudyConflict("Pause or stop the active timer before starting another")
            settings = _settings(conn)
            if "subject_id" in body:
                timer["subject_id"] = _class(conn, body["subject_id"])
            timer.update(phase="focus", duration_seconds=settings["focus_seconds"], cycle=0,
                         session_id=str(uuid.uuid4()), completed_at=None,
                         completed_phase_id=None, completed_phase=None,
                         timezone=zone(body.get("timezone", settings["timezone"])))
            _begin_phase(timer, now)
            timer["notes"] = text(body.get("notes", ""), "Notes")
        elif action == "pause":
            if timer["status"] != "running":
                raise StudyConflict("Only a running timer can be paused")
            segments = json.loads(timer["segments_json"])
            segments.append([timer["running_since"], iso(now)])
            timer["elapsed_seconds"] += max(0.0, (now - timestamp(timer["running_since"])).total_seconds())
            timer.update(status="paused", running_since=None, deadline_at=None, segments_json=json.dumps(segments))
        elif action == "resume":
            if timer["status"] != "paused":
                raise StudyConflict("Only a paused timer can be resumed")
            timer.update(status="running", running_since=iso(now),
                         deadline_at=iso(now + timedelta(seconds=_remaining(timer, now))))
        elif action == "stop":
            timer.update(status="idle", phase="focus", phase_id=None, cycle=0, started_at=None, running_since=None,
                         deadline_at=None, elapsed_seconds=0, segments_json="[]", notes="",
                         duration_seconds=_settings(conn)["focus_seconds"])
        elif action == "skip_break":
            if timer["phase"] != "short_break" or timer["status"] == "idle":
                raise StudyConflict("There is no break to skip")
            running = timer["status"] == "running"
            timer.update(phase="focus", duration_seconds=_settings(conn)["focus_seconds"])
            _begin_phase(timer, now, running=running)
        else:
            raise ValueError("Unknown timer action")
        _save_timer(conn, timer)
        response = {"timer": _public_timer(timer, now), "server_now": iso(now)}
        conn.execute("INSERT INTO study_requests VALUES(?,?,?,?,?)",
                     (request_id, "timer", fingerprint, json.dumps(response), iso(now)))
        return response


def save_settings(conn, body, root):
    """The timer's settings, beside it in the sidebar. The timezone belongs to this device and stays in
    SQLite; the timer lengths, sound and notifications live in the build file (Q8) at
    ``settings.study`` and reach the row through its projection (kitty.core.builds)."""
    from kitty.core.builds import project, store

    allowed = {"revision", "timezone", "focus_seconds", "short_break_seconds", "sound", "notifications"}
    _fields(body, allowed)
    with project.editing(conn, root) as build:
        current = _settings(conn)
        _revision(current, body.get("revision"))
        timezone_name = zone(body.get("timezone", current["timezone"]))
        values = {}
        for key, low, high in (("focus_seconds", 60, 14400), ("short_break_seconds", 60, 7200)):
            values[key] = integer(body.get(key, current[key]), key, low, high)
        for key in ("sound", "notifications"):
            values[key] = bool(boolean(body.get(key, current[key]), key))
        if timezone_name != current["timezone"]:
            conn.execute("UPDATE study_settings SET timezone=?, revision=revision+1 WHERE id=1", (timezone_name,))
        store.section(build, "settings", "study").update(values)
    return {"settings": _settings(conn)}


def subjects(conn):
    """Every class, by name; `subject_colors` is what the calendar paints them with."""
    return [dict(row) for row in conn.execute("SELECT * FROM study_subjects ORDER BY name,id")]


def subject_colors(conn):
    return [{key: row[key] for key in ("id", "name", "color")} for row in subjects(conn)]


def save_subject(conn, body):
    """Adds, changes or deletes a class; what is filed under a deleted one stays, without a class."""
    _fields(body, {"action", "id", "revision", "name", "color"})
    action = body.get("action", "save")
    with transaction(conn, immediate=True):
        existing = None
        if body.get("id") is not None:
            ident = integer(body["id"], "Class", 1, 2**63 - 1)
            row = conn.execute("SELECT * FROM study_subjects WHERE id=?", (ident,)).fetchone()
            if row is None:
                raise ValueError("That class no longer exists")
            existing = dict(row)
            _revision(existing, body.get("revision"))
        if action == "delete" and existing:
            conn.execute("DELETE FROM study_subjects WHERE id=?", (existing["id"],))
            return {"deleted": existing["id"]}
        if action != "save":
            raise ValueError("A class is saved or deleted")
        merged = {**(existing or {"color": "#7c6fdb"}), **body}
        name = text(merged.get("name"), "Name", 250, required=True)
        color = text(merged["color"], "Color", 7)
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
            raise ValueError("Color must use #RRGGBB")
        if existing:
            ident = existing["id"]
            conn.execute("UPDATE study_subjects SET name=?,color=?,revision=revision+1 WHERE id=?", (name, color, ident))
        else:
            ident = conn.execute("INSERT INTO study_subjects(name,color) VALUES(?,?)", (name, color)).lastrowid
        return {"item": dict(conn.execute("SELECT * FROM study_subjects WHERE id=?", (ident,)).fetchone())}


def log_session(conn, *, ended: datetime, minutes: int, subject_id: int | None = None, notes: str = "") -> dict:
    """Logs study time somebody says is done; a finished focus logs itself."""
    now = clock()
    ended = clock(ended)
    if ended > now:
        raise ValueError("Study time cannot end in the future")
    started = ended - timedelta(minutes=minutes)
    with transaction(conn, immediate=True):
        ident = conn.execute("""INSERT INTO study_sessions
            (source,source_key,subject_id,started_at,ended_at,timezone,duration_seconds,segments_json,notes,created_at)
            VALUES('manual',?,?,?,?,?,?,?,?,?)""",
            (str(uuid.uuid4()), _class(conn, subject_id), iso(started), iso(ended), _settings(conn)["timezone"],
             minutes * 60, json.dumps([[iso(started), iso(ended)]]), text(notes, "Notes"), iso(now))).lastrowid
        return dict(conn.execute("SELECT * FROM study_sessions WHERE id=?", (ident,)).fetchone())


def delete_session(conn, ident: int, revision: int) -> None:
    with transaction(conn, immediate=True):
        row = conn.execute("SELECT revision FROM study_sessions WHERE id=?", (ident,)).fetchone()
        if row is not None:
            _revision(row, revision)
            conn.execute("DELETE FROM study_sessions WHERE id=?", (ident,))
