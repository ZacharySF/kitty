"""The focus timer, the time it and Rika log, and the classes that time is filed under."""
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import pytest

from kitty.core import study
from kitty.db import connect

UTC = timezone.utc
BASE = datetime(2026, 10, 14, 9, 0, tzinfo=UTC)


def command(conn, action, *, now=BASE, request_id=None, **extra):
    revision = study.timer_state(conn, now=now)['timer']['revision']
    return study.timer_command(conn, {'action': action, 'revision': revision,
                                      'request_id': request_id or f'{action}-{now.isoformat()}', **extra}, now=now)


def short_focus(workspace):
    conn = workspace.conn
    revision = study.timer_state(conn, now=BASE)['settings']['revision']
    study.save_settings(conn, {'revision': revision, 'focus_seconds': 60,
                               'short_break_seconds': 60, 'timezone': 'America/New_York'}, workspace.settings.root)


def observe(conn, now):
    """The timer as somebody looking at `now` sees it, and everything logged by then."""
    timer = study.timer_state(conn, now=now)['timer']
    return timer, [dict(row) for row in conn.execute('SELECT * FROM study_sessions ORDER BY id')]


def total(sessions):
    return sum(session['duration_seconds'] for session in sessions)


def test_timer_reload_sleep_logs_once_and_starts_only_next_observed_phase(workspace):
    conn = workspace.conn
    short_focus(workspace)
    started = command(conn, 'start', timezone='America/New_York')['timer']
    reloaded = study.timer_state(conn, now=BASE + timedelta(seconds=25))['timer']
    assert reloaded['phase_id'] == started['phase_id']
    assert reloaded['remaining_seconds'] == 35
    slept, sessions = observe(conn, BASE + timedelta(hours=12))
    assert slept['status'] == 'running'
    assert slept['phase'] == 'short_break'
    assert slept['started_at'] == (BASE + timedelta(hours=12)).isoformat()
    assert slept['remaining_seconds'] == 60
    assert slept['completed_phase_id'] == started['phase_id']
    assert slept['completed_phase'] == 'focus'
    assert len(sessions) == 1
    assert sessions[0]['duration_seconds'] == 60
    assert sessions[0]['ended_at'] == (BASE + timedelta(seconds=60)).isoformat()
    again, sessions = observe(conn, BASE + timedelta(days=1))
    assert len(sessions) == 1
    assert again['phase'] == 'focus'
    assert again['started_at'] == (BASE + timedelta(days=1)).isoformat()
    assert again['remaining_seconds'] == 60
    unchanged = study.timer_state(conn, now=BASE + timedelta(days=1))['timer']
    assert unchanged['revision'] == again['revision']


def test_an_abandoned_pause_is_not_study_time(workspace):
    conn = workspace.conn
    short_focus(workspace)
    command(conn, 'start')
    command(conn, 'pause', now=BASE + timedelta(seconds=20))
    resumed_at = BASE + timedelta(days=1)
    paused, sessions = observe(conn, resumed_at)
    assert paused['remaining_seconds'] == 40
    assert sessions == []
    command(conn, 'resume', now=resumed_at)
    _, sessions = observe(conn, resumed_at + timedelta(seconds=40))
    assert sessions[0]['duration_seconds'] == 60
    assert json.loads(sessions[0]['segments_json']) == [
        [BASE.isoformat(), (BASE + timedelta(seconds=20)).isoformat()],
        [resumed_at.isoformat(), (resumed_at + timedelta(seconds=40)).isoformat()]]


def test_break_pause_skip_and_stop_never_count_as_study(workspace):
    conn = workspace.conn
    short_focus(workspace)
    command(conn, 'start')
    study.timer_state(conn, now=BASE + timedelta(minutes=1))
    command(conn, 'pause', now=BASE + timedelta(minutes=1, seconds=15))
    assert total(observe(conn, BASE + timedelta(hours=8))[1]) == 60
    command(conn, 'skip_break', now=BASE + timedelta(hours=8))
    skipped = study.timer_state(conn, now=BASE + timedelta(hours=8))['timer']
    assert skipped['phase'] == 'focus' and skipped['status'] == 'paused'
    command(conn, 'resume', now=BASE + timedelta(hours=8, seconds=1))
    command(conn, 'stop', now=BASE + timedelta(hours=8, seconds=10))
    timer, sessions = observe(conn, BASE + timedelta(days=1))
    assert total(sessions) == 60
    assert timer['status'] == 'idle'


def test_start_is_a_focus_at_once_then_25_and_5_repeat_and_only_focus_counts(workspace):
    conn = workspace.conn
    initial = study.timer_state(conn, now=BASE)
    assert initial['settings']['sound'] is True
    assert initial['settings']['focus_seconds'] == 1500
    assert initial['settings']['short_break_seconds'] == 300
    started = command(conn, 'start')['timer']
    assert started['phase'] == 'focus' and started['remaining_seconds'] == 1500
    for cycle in range(1, 6):
        finished = BASE + timedelta(minutes=30 * (cycle - 1) + 25)
        rest, sessions = observe(conn, finished)
        assert rest['phase'] == 'short_break'
        assert rest['status'] == 'running'
        assert rest['duration_seconds'] == 300
        assert rest['cycle'] == cycle
        assert total(sessions) == cycle * 1500
        focus, sessions = observe(conn, finished + timedelta(minutes=5))
        assert focus['phase'] == 'focus'
        assert focus['status'] == 'running'
        assert focus['duration_seconds'] == 1500
        assert total(sessions) == cycle * 1500
    command(conn, 'stop', now=BASE + timedelta(minutes=150, seconds=10))
    assert total(observe(conn, BASE + timedelta(days=1))[1]) == 7500


def test_timer_command_replay_and_stale_cross_tab_are_safe(workspace):
    conn = workspace.conn
    short_focus(workspace)
    revision = study.timer_state(conn, now=BASE)['timer']['revision']
    body = {'action': 'start', 'revision': revision, 'request_id': 'stable-start'}
    first = study.timer_command(conn, body, now=BASE)
    assert study.timer_command(conn, body, now=BASE + timedelta(seconds=10)) == first
    with pytest.raises(study.StudyConflict):
        study.timer_command(conn, {'action': 'stop', 'revision': revision, 'request_id': 'other-window'}, now=BASE + timedelta(seconds=10))
    with pytest.raises(study.StudyConflict):
        study.timer_command(conn, {**body, 'action': 'stop'}, now=BASE + timedelta(seconds=10))
    assert len(observe(conn, BASE + timedelta(seconds=60))[1]) == 1
    study.timer_command(conn, body, now=BASE + timedelta(seconds=80))
    assert len(observe(conn, BASE + timedelta(seconds=100))[1]) == 1


def test_independent_connections_reconcile_one_completion_and_reject_stale_edit(workspace):
    conn = workspace.conn
    short_focus(workspace)
    started = command(conn, 'start')['timer']

    def window():
        other = connect(workspace.settings.db_path)
        try:
            return study.timer_state(other, now=BASE + timedelta(minutes=1))['timer']
        finally:
            other.close()

    with ThreadPoolExecutor(max_workers=2) as pool:
        observed = list(pool.map(lambda _: window(), range(2)))
    assert observed[0]['revision'] == observed[1]['revision']
    assert all(item['status'] == 'running' and item['phase'] == 'short_break' for item in observed)
    assert observed[0]['phase_id'] == observed[1]['phase_id']
    assert observed[0]['completed_phase_id'] == started['phase_id']
    assert len(observe(conn, BASE + timedelta(minutes=2))[1]) == 1
    with pytest.raises(study.StudyConflict):
        study.timer_command(conn, {'action': 'stop', 'revision': started['revision'], 'request_id': 'late-tab-stop'},
                            now=BASE + timedelta(minutes=2))


def test_what_a_focus_is_on_is_logged_with_it(workspace):
    conn = workspace.conn
    short_focus(workspace)
    physics = study.save_subject(conn, {'name': 'Physics'})['item']
    command(conn, 'start', notes=' Snell and Fermat ', subject_id=physics['id'])
    command(conn, 'pause', now=BASE + timedelta(seconds=20))
    assert study.timer_state(conn, now=BASE + timedelta(hours=1))['timer']['notes'] == 'Snell and Fermat'
    command(conn, 'resume', now=BASE + timedelta(hours=1))
    rest, [logged] = observe(conn, BASE + timedelta(hours=1, seconds=40))
    assert (logged['notes'], logged['subject_id'], logged['duration_seconds']) == ('Snell and Fermat', physics['id'], 60)
    # The next focus is about nothing in particular yet, in the same class.
    assert (rest['notes'], rest['subject_id']) == ('', physics['id'])


def test_settings_round_trip_keeps_active_phase_duration_and_uses_new_next_phase(workspace):
    conn = workspace.conn
    short_focus(workspace)
    command(conn, 'start')
    preferences = study.timer_state(conn, now=BASE)['settings']
    study.save_settings(conn, {**preferences, 'focus_seconds': 120, 'short_break_seconds': 90, 'sound': True},
                        workspace.settings.root)
    active = study.timer_state(conn, now=BASE + timedelta(seconds=30))
    assert active['timer']['duration_seconds'] == 60
    assert active['timer']['remaining_seconds'] == 30
    assert active['settings']['sound'] is True
    completed = study.timer_state(conn, now=BASE + timedelta(seconds=60))['timer']
    assert completed['phase'] == 'short_break'
    assert completed['duration_seconds'] == 90


def test_pause_resume_break_and_skip_running_break_keep_cycle_continuous(workspace):
    conn = workspace.conn
    short_focus(workspace)
    command(conn, 'start')
    focus_done = study.timer_state(conn, now=BASE + timedelta(minutes=1))['timer']
    command(conn, 'pause', now=BASE + timedelta(minutes=1, seconds=20))
    paused = study.timer_state(conn, now=BASE + timedelta(days=1))['timer']
    assert paused['remaining_seconds'] == 40
    assert paused['completed_phase_id'] == focus_done['completed_phase_id']
    command(conn, 'resume', now=BASE + timedelta(days=1))
    next_focus = study.timer_state(conn, now=BASE + timedelta(days=1, seconds=40))['timer']
    assert next_focus['phase'] == 'focus' and next_focus['status'] == 'running'
    assert next_focus['completed_phase'] == 'short_break'
    study.timer_state(conn, now=BASE + timedelta(days=1, seconds=100))
    skipped = command(conn, 'skip_break', now=BASE + timedelta(days=1, seconds=110))['timer']
    assert skipped['phase'] == 'focus' and skipped['status'] == 'running'
    assert skipped['remaining_seconds'] == 60
    assert total(observe(conn, BASE + timedelta(days=1, seconds=110))[1]) == 120


def test_an_idle_timer_shows_the_focus_length_in_use_whatever_an_older_version_left(workspace):
    conn = workspace.conn
    conn.execute("UPDATE study_timer SET status='idle',phase='priming',duration_seconds=300")
    conn.commit()
    idle = study.timer_state(conn, now=BASE)['timer']
    assert (idle['phase'], idle['remaining_seconds']) == ('focus', 1500)
    short_focus(workspace)
    assert study.timer_state(conn, now=BASE)['timer']['remaining_seconds'] == 60
    command(conn, 'start')
    stopped = command(conn, 'stop', now=BASE + timedelta(seconds=5))['timer']
    assert (stopped['phase'], stopped['remaining_seconds']) == ('focus', 60)


def test_five_minutes_of_preparation_started_by_an_older_version_end_in_a_focus_and_never_count(workspace):
    conn = workspace.conn
    command(conn, 'start')
    conn.execute("UPDATE study_timer SET phase='priming',duration_seconds=300,deadline_at=?", (study.iso(BASE + timedelta(minutes=5)),))
    conn.commit()
    focused, sessions = observe(conn, BASE + timedelta(minutes=5))
    assert (focused['phase'], focused['remaining_seconds']) == ('focus', 1500)
    assert sessions == []


def test_time_said_to_be_studied_is_logged_and_taken_back(workspace):
    conn = workspace.conn
    physics = study.save_subject(conn, {'name': 'Physics'})['item']
    logged = study.log_session(conn, ended=BASE, minutes=45, subject_id=physics['id'], notes='Chapter 4')
    _, [session] = observe(conn, BASE)
    assert session['id'] == logged['id']
    assert (session['source'], session['duration_seconds'], session['subject_id'], session['notes']) == ('manual', 2700, physics['id'], 'Chapter 4')
    assert (session['started_at'], session['ended_at']) == ((BASE - timedelta(minutes=45)).isoformat(), BASE.isoformat())
    with pytest.raises(ValueError, match='future'):
        study.log_session(conn, ended=datetime.now(UTC) + timedelta(hours=1), minutes=45)
    with pytest.raises(study.StudyConflict):
        study.delete_session(conn, logged['id'], logged['revision'] + 1)
    study.delete_session(conn, logged['id'], logged['revision'])
    study.delete_session(conn, logged['id'], logged['revision'])  # already gone
    assert observe(conn, BASE)[1] == []


def test_deleting_a_class_keeps_the_time_studied_for_it(workspace):
    conn = workspace.conn
    physics = study.save_subject(conn, {'name': ' Physics '})['item']
    assert physics == {'id': physics['id'], 'name': 'Physics', 'color': '#7c6fdb', 'revision': 1}
    renamed = study.save_subject(conn, {'id': physics['id'], 'revision': 1, 'name': 'Optics'})['item']
    assert (renamed['name'], renamed['color'], renamed['revision']) == ('Optics', '#7c6fdb', 2)
    with pytest.raises(study.StudyConflict):
        study.save_subject(conn, {'id': physics['id'], 'revision': 1, 'color': '#112233'})
    for wrong in ({'name': ''}, {'name': 'x', 'color': 'red'}, {'name': 'x', 'due_date': '2026-10-16'}, {'action': 'delete'}):
        with pytest.raises(ValueError):
            study.save_subject(conn, wrong)
    study.log_session(conn, ended=BASE, minutes=10, subject_id=physics['id'])
    assert study.save_subject(conn, {'action': 'delete', 'id': physics['id'], 'revision': 2}) == {'deleted': physics['id']}
    assert [session['subject_id'] for session in observe(conn, BASE)[1]] == [None]
    assert study.subjects(conn) == []
