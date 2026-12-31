"""Selection and workflow invariants against an isolated real workspace.

The jobs, pipeline, job-tools and reminders routes are rika-server's (server/src/jobs/), so these
run through the front with the Python worker behind it, on the test's own workspace.
"""
from __future__ import annotations

from contextlib import ExitStack
from urllib.parse import urlencode

import pytest
import yaml

from kitty.core import applications, jobs
from kitty.web_server import APIError
from terminal_support import front_site


class Front:
    """`get_json`/`mutate` as the Python app offered them, answered by the front.

    The front starts at the first request, so a test can write its YAML config before then."""

    def __init__(self, workspace, stack):
        self.workspace, self.stack, self.site = workspace, stack, None

    def _request(self, path, body=None):
        if self.site is None:
            self.site = self.stack.enter_context(front_site(self.workspace.settings))
        status, data = self.site.request(path, body)
        if status != 200:
            raise APIError(status, data.get("error", "") if isinstance(data, dict) else str(data))
        return data

    def get_json(self, _conn, path, query):
        return self._request(path + ("?" + urlencode(query) if query else ""))

    def mutate(self, _conn, path, body):
        return self._request(path, body)


@pytest.fixture
def app(workspace):
    with ExitStack() as stack:
        yield Front(workspace, stack)


def posting(workspace, number, *, company="Synthetic 100% Labs", title="Controls Intern"):
    job, _ = jobs.upsert_job(workspace.conn, company=company, title=f"{title} {number}",
                             url=f"https://example.invalid/job/{number}", source="manual",
                             source_job_id=f"selection-{number}")
    jobs.set_tier(workspace.conn, job.id, "A", reason="Synthetic fixture")
    return job


def test_all_matching_selection_and_bulk_favorites_span_pages_without_applying(app, workspace):
    expected = {posting(workspace, i).id for i in range(43)}
    decoy = posting(workspace, 100, company="Other Company", title="Synthetic 100% Labs role")
    query = {"view": "jobs", "company": "1", "search": "100%", "limit": "20", "offset": "20"}
    page = app.get_json(workspace.conn, "/api/jobs", query)
    selection = app.get_json(workspace.conn, "/api/jobs/selection", query)
    assert page["total"] == 43 and len(page["jobs"]) == 20
    assert set(selection["ids"]) == expected
    assert decoy.id not in selection["ids"]
    result = app.mutate(workspace.conn, "/api/jobs/bulk", {"ids": selection["ids"], "action": "favorite", "value": True})
    assert result["favorite"] is True
    assert {job.id for job in jobs.list_jobs(workspace.conn, jobs.JobFilter(favorites_only=True))} == expected
    assert all(jobs.get_job(workspace.conn, job_id).queue_state == "new" for job_id in expected)
    assert workspace.conn.execute("SELECT COUNT(*) FROM applications").fetchone()[0] == 0
    # Repeated right-click saves are idempotent, rather than toggling saved jobs off.
    app.mutate(workspace.conn, "/api/jobs/bulk", {"ids": selection["ids"], "action": "favorite", "value": True})
    assert jobs.count_jobs(workspace.conn, jobs.JobFilter(favorites_only=True)) == 43


def test_bulk_invalid_member_is_atomic_and_star_toggles_only_all_starred(app, workspace):
    first, second = posting(workspace, 1), posting(workspace, 2)
    with pytest.raises(APIError):
        app.mutate(workspace.conn, "/api/jobs/bulk", {"ids": [first.id, 999999], "action": "favorite", "value": True})
    assert not jobs.get_job(workspace.conn, first.id).is_favorite
    app.mutate(workspace.conn, "/api/jobs/bulk", {"ids": [first.id], "action": "favorite", "value": True})
    group = {"ids": [first.id, second.id], "action": "favorite", "value": "toggle"}
    assert app.mutate(workspace.conn, "/api/jobs/bulk", group)["favorite"] is True
    assert all(jobs.get_job(workspace.conn, i).is_favorite for i in (first.id, second.id))
    assert app.mutate(workspace.conn, "/api/jobs/bulk", group)["favorite"] is False
    assert not any(jobs.get_job(workspace.conn, i).is_favorite for i in (first.id, second.id))


def test_bulk_track_is_additive_and_saved_views_preserve_scope(app, workspace):
    views = {"views": [{"key": 9, "title": "Synthetic broad view", "filters": {"not_applied": False}}]}
    (workspace.settings.root / "config" / "views.yaml").write_text(yaml.safe_dump(views), encoding="utf-8")
    first, second = posting(workspace, 1), posting(workspace, 2)
    track_a, track_b = workspace.config.track_names[:2]
    jobs.link_track(workspace.conn, first.id, track_a)
    app.mutate(workspace.conn, "/api/jobs/bulk", {"ids": [first.id], "action": "add_track", "value": track_b})
    assert set(jobs.get_job(workspace.conn, first.id).tracks) == {track_a, track_b}
    app.mutate(workspace.conn, "/api/jobs/bulk", {"ids": [first.id], "action": "favorite", "value": True})
    saved = app.get_json(workspace.conn, "/api/jobs/selection", {"view": "favorites", "saved": "9"})
    assert saved["ids"] == [first.id]
    app.mutate(workspace.conn, f"/api/jobs/{second.id}", {"action": "applied", "value": True})
    result = app.get_json(workspace.conn, "/api/jobs/selection", {"view": "applications", "saved": "9"})
    assert result["ids"] == [second.id]


def test_application_history_retains_dates_evidence_and_append_only_undo(app, workspace):
    job = posting(workspace, 1)
    endpoint = f"/api/jobs/{job.id}"
    app.mutate(workspace.conn, endpoint, {"action": "applied", "value": True, "when": "2025-01-02", "note": "Synthetic confirmation"})
    app.mutate(workspace.conn, endpoint, {"action": "status", "value": "interview", "when": "2025-01-03", "note": "Synthetic recruiter reply"})
    before = app.get_json(workspace.conn, endpoint, {})["application"]
    assert before["applied_at"].startswith("2025-01-02")
    assert any(event["evidence"] == "Synthetic recruiter reply" and event["occurred_at"].startswith("2025-01-03") for event in before["history"])
    app.mutate(workspace.conn, f"/api/job-tools/{job.id}", {"action": "undo"})
    after = app.get_json(workspace.conn, endpoint, {})["application"]
    assert after["status"] == "applied"
    assert {event["id"] for event in before["history"]} < {event["id"] for event in after["history"]}
    assert any(event["undoes_event_id"] for event in after["history"])


def test_pipeline_track_moves_leave_status_history_alone(app, workspace):
    job = posting(workspace, 1)
    endpoint = f"/api/jobs/{job.id}"
    first, second = workspace.config.track_names[:2]
    with pytest.raises(APIError) as refused:
        app.mutate(workspace.conn, endpoint, {"action": "track", "value": first})
    assert refused.value.status == 409
    app.mutate(workspace.conn, endpoint, {"action": "applied", "value": True})
    app.mutate(workspace.conn, endpoint, {"action": "track", "value": first})
    history = app.get_json(workspace.conn, endpoint, {})["application"]["history"]
    app.mutate(workspace.conn, endpoint, {"action": "track", "value": second})
    lanes = {card["job_id"]: card["track"] for cards in app.get_json(workspace.conn, "/api/pipeline", {})["columns"].values() for card in cards}
    assert lanes[job.id] == second
    assert app.get_json(workspace.conn, endpoint, {})["application"]["history"] == history
    for value in ("not-a-track", 7, ["synthetic"]):
        with pytest.raises(APIError):
            app.mutate(workspace.conn, endpoint, {"action": "track", "value": value})
    app.mutate(workspace.conn, endpoint, {"action": "track", "value": None})
    assert applications.get_application_for_job(workspace.conn, job.id).track is None


def test_pipeline_funnel_counts_stages_reached_and_closed_per_track(app, workspace):
    first, second = workspace.config.track_names[:2]
    moves = (("interview", first), ("rejected", first), ("applied", second), ("oa", None))
    for number, (status, track) in enumerate(moves, start=1):
        job = posting(workspace, number)
        endpoint = f"/api/jobs/{job.id}"
        app.mutate(workspace.conn, endpoint, {"action": "applied", "value": True})
        app.mutate(workspace.conn, endpoint, {"action": "track", "value": track})
        if status != "applied":
            app.mutate(workspace.conn, endpoint, {"action": "status", "value": status})
    tracks = {entry["track"]: entry for entry in app.get_json(workspace.conn, "/api/pipeline/funnel", {})["tracks"]}
    assert set(tracks) == {first, second, None}
    assert [(stage["label"], stage["reached"], stage["now"]) for stage in tracks[first]["stages"]] == [
        ("Applied", 2, 0), ("Assessment", 1, 0), ("Interview", 1, 1), ("Offer", 0, 0),
    ]
    assert tracks[first]["closed"] == {"rejected": 1, "ghosted": 0, "withdrawn": 0}
    assert [stage["reached"] for stage in tracks[second]["stages"]] == [1, 0, 0, 0]
    assert [stage["now"] for stage in tracks[None]["stages"]] == [0, 1, 0, 0]
    with pytest.raises(APIError) as refused:
        app.get_json(workspace.conn, "/api/pipeline/funnel", {"track": first})
    assert refused.value.status == 400


def test_applied_job_bulk_state_failure_preserves_every_selected_job(app, workspace):
    first, second = posting(workspace, 1), posting(workspace, 2)
    app.mutate(workspace.conn, f"/api/jobs/{second.id}", {"action": "applied", "value": True})
    with pytest.raises(APIError):
        app.mutate(workspace.conn, "/api/jobs/bulk", {"ids": [first.id, second.id], "action": "state", "value": "skipped"})
    assert jobs.get_job(workspace.conn, first.id).queue_state == "new"
    assert applications.get_application_for_job(workspace.conn, second.id).status == "applied"

def test_job_delete_keeps_reusable_questions_and_unrelated_postings(app, workspace):
    from kitty.core import questions, reminders
    first, other = posting(workspace, 1), posting(workspace, 2)
    question = questions.log_question(workspace.conn, 'Synthetic availability question?', job_id=first.id)
    reminder = reminders.create_reminder(workspace.conn, kind='custom', due_at='2099-01-01', note='Synthetic job reminder', job_id=first.id)
    app.mutate(workspace.conn, '/api/jobs/bulk', {'ids': [first.id], 'action': 'delete', 'value': True})
    assert jobs.get_job(workspace.conn, first.id) is None
    assert jobs.get_job(workspace.conn, other.id).title == other.title
    assert workspace.conn.execute('SELECT text,first_seen_job_id FROM screening_questions WHERE id=?', (question.id,)).fetchone()[:] == (question.text, None)
    assert workspace.conn.execute('SELECT id FROM reminders WHERE id=?', (reminder.id,)).fetchone() is None


def test_job_delete_requires_confirmation_and_protects_submissions_atomically(app, workspace):
    first, submitted = posting(workspace, 1), posting(workspace, 2)
    with pytest.raises(APIError):
        app.mutate(workspace.conn, '/api/jobs/bulk', {'ids': [first.id], 'action': 'delete', 'value': False})
    assert jobs.get_job(workspace.conn, first.id).title == first.title
    app.mutate(workspace.conn, f'/api/jobs/{submitted.id}', {'action': 'applied', 'value': True})
    with pytest.raises(APIError):
        app.mutate(workspace.conn, '/api/jobs/bulk', {'ids': [first.id, submitted.id], 'action': 'delete', 'value': True})
    assert jobs.get_job(workspace.conn, first.id).title == first.title
    assert applications.get_application_for_job(workspace.conn, submitted.id).status == 'applied'



def test_apply_list_excludes_low_tier_and_closed_jobs(app, workspace):
    first, low, closed = (posting(workspace, i) for i in range(3))
    jobs.set_tier(workspace.conn, low.id, "C", reason="Synthetic low fit")
    workspace.conn.execute("UPDATE jobs SET is_active=0 WHERE id=?", (closed.id,))
    result = app.get_json(workspace.conn, "/api/jobs/selection", {"view": "apply", "closed": "1"})
    assert result["ids"] == [first.id]


def test_score_sort_is_numeric_null_last_and_paginates_without_changing_selection(app, workspace):
    high, zero, negative, unknown = [posting(workspace, i) for i in range(4)]
    for job, score in ((high, 0.8), (zero, 0), (negative, -0.4)):
        workspace.conn.execute("UPDATE jobs SET like_score=? WHERE id=?", (score, job.id))
    expected = [high.id, zero.id, negative.id, unknown.id]
    query = {"view": "jobs", "order": "score", "limit": "2"}
    first = app.get_json(workspace.conn, "/api/jobs", query)
    second = app.get_json(workspace.conn, "/api/jobs", {**query, "offset": "2"})
    assert first["total"] == second["total"] == 4
    assert [job["id"] for job in first["jobs"] + second["jobs"]] == expected
    selected = app.get_json(workspace.conn, "/api/jobs/selection", {**query, "offset": "2"})
    assert selected == {"ids": expected, "total": 4}
    assert workspace.conn.execute("SELECT COUNT(*) FROM applications").fetchone()[0] == 0


def test_track_sort_groups_multi_track_jobs_and_keeps_filter_and_count(app, workspace):
    track_a, track_b = sorted(workspace.config.track_names[:2])
    first, second, unassigned = [posting(workspace, i) for i in range(3)]
    jobs.link_track(workspace.conn, first.id, track_b)
    jobs.link_track(workspace.conn, first.id, track_a)
    jobs.link_track(workspace.conn, second.id, track_b)
    query = {"view": "jobs", "order": "track"}
    result = app.get_json(workspace.conn, "/api/jobs", query)
    assert [job["id"] for job in result["jobs"]] == [first.id, second.id, unassigned.id]
    assert result["total"] == 3
    filtered = app.get_json(workspace.conn, "/api/jobs", {**query, "track": track_a})
    assert [job["id"] for job in filtered["jobs"]] == [first.id]
    assert filtered["total"] == 1


@pytest.mark.parametrize("order", ["score", "company"])
def test_explicit_queue_sort_is_not_replaced_by_preparation_priority(app, workspace, order):
    high = posting(workspace, 1, company="Alpha Synthetic")
    low = posting(workspace, 2, company="Zulu Synthetic")
    jobs.set_tier(workspace.conn, high.id, "B", reason="Synthetic fixture")
    workspace.conn.execute("UPDATE jobs SET fill_state='ready', like_score=0.9 WHERE id=?", (high.id,))
    workspace.conn.execute("UPDATE jobs SET like_score=0.1 WHERE id=?", (low.id,))
    explicit = app.get_json(workspace.conn, "/api/jobs", {"view": "apply", "order": order})
    assert [job["id"] for job in explicit["jobs"]] == [high.id, low.id]
    best = app.get_json(workspace.conn, "/api/jobs", {"view": "apply", "order": "best"})
    assert [job["id"] for job in best["jobs"]] == [low.id, high.id]


def test_reminders_edit_snooze_delete_and_restore(app, workspace):
    from datetime import timedelta

    from kitty.dates import now, parse
    conn = workspace.conn
    row = lambda ident: conn.execute("SELECT * FROM reminders WHERE id=?", (ident,)).fetchone()
    ident = app.mutate(conn, "/api/reminders", {"date": "2030-01-05", "note": "Synthetic follow-up"})["id"]
    app.mutate(conn, f"/api/reminders/{ident}", {"date": "2030-01-07", "note": "Synthetic follow-up, edited"})
    edited = row(ident)
    assert edited["due_at"].startswith("2030-01-07") and edited["note"] == "Synthetic follow-up, edited"
    # Snoozing moves a future reminder one day on and reports where it was, for undo.
    snoozed = app.mutate(conn, f"/api/reminders/{ident}/snooze", {})
    assert snoozed["previous"] == edited["due_at"] and parse(snoozed["due_at"]).date().isoformat() == "2030-01-08"
    app.mutate(conn, f"/api/reminders/{ident}", {"date": snoozed["previous"]})
    assert row(ident)["due_at"] == edited["due_at"]
    # Completing it sets done_at; completing it again changes nothing; reopening clears it.
    app.mutate(conn, f"/api/reminders/{ident}/complete", {})
    done_at = row(ident)["done_at"]
    assert done_at is not None
    app.mutate(conn, f"/api/reminders/{ident}/complete", {})
    assert row(ident)["done_at"] == done_at
    app.mutate(conn, f"/api/reminders/{ident}/reopen", {})
    assert row(ident)["done_at"] is None
    # Reopening one never completed, or twice, changes nothing.
    app.mutate(conn, f"/api/reminders/{ident}/reopen", {})
    assert row(ident)["done_at"] is None
    # An overdue reminder snoozes to a day from now, not a day after its old date.
    late = app.mutate(conn, "/api/reminders", {"date": "2020-01-01", "note": "Synthetic overdue"})["id"]
    result = app.mutate(conn, f"/api/reminders/{late}/snooze", {})
    assert parse(result["due_at"]).date() == (now() + timedelta(days=1)).date()
    # Delete hands back the row; restoring it brings back the same reminder.
    before = dict(row(ident))
    deleted = app.mutate(conn, f"/api/reminders/{ident}/delete", {})
    assert row(ident) is None
    app.mutate(conn, "/api/reminders/restore", {"reminder": deleted["reminder"]})
    assert dict(row(ident)) == before
    with pytest.raises(APIError) as clash:
        app.mutate(conn, "/api/reminders/restore", {"reminder": deleted["reminder"]})
    assert clash.value.status == 409
    for path, body, status in (
        ("/api/reminders/999999", {"note": "Synthetic"}, 404),
        ("/api/reminders/999999/snooze", {}, 404),
        ("/api/reminders/999999/complete", {}, 404),
        ("/api/reminders/999999/reopen", {}, 404),
        ("/api/reminders/999999/delete", {}, 404),
        (f"/api/reminders/{ident}/reopen", {"x": 1}, 400),
        (f"/api/reminders/{ident}", {"colour": "red"}, 400),
        (f"/api/reminders/{ident}", {}, 400),
        (f"/api/reminders/{ident}", {"date": "not a date"}, 400),
        (f"/api/reminders/{ident}/snooze", {"days": 2}, 400),
        ("/api/reminders/restore", {"reminder": {**deleted["reminder"], "id": 999998, "kind": "nonsense"}}, 400),
    ):
        with pytest.raises(APIError) as refused:
            app.mutate(conn, path, body)
        assert refused.value.status == status, (path, body)
