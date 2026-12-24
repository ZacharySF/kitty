// The one next step (the sidebar's Next block, home's to-do card): synthetic calendar, cards and reminders.
// Run with Node >=22.6: node --experimental-strip-types --test tests/upNext.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nextRows, whenLabel} from '../src/lib/upNext.ts';

// A fixed local afternoon, so labels never depend on when the test runs.
const NOW = new Date(2026, 10, 5, 14, 0).getTime();
const at = (days, hours = 0, minutes = 0) => new Date(2026, 10, 5 + days, hours, minutes).toISOString();
const event = (id, start, extra = {}) => ({id, title: id, start, end: start, all_day: false, calendar_id: 'personal', ...extra});
const task = (id, due, extra = {}) => ({id, title: id, due, status: 'todo', revision: 1, ...extra});
const titles = (sources) => nextRows(sources, NOW).map((row) => row.title);

test('what starts within the hour comes first, then what is due today, then a review, then later things', () => {
  assert.deepEqual(titles({
    calendar: {
      events: [event('Dentist', at(1, 9)), event('Lecture', at(0, 14, 25)), event('Dinner', at(0, 19))],
      tasks: [task('Lab report', '2026-11-05'), task('Next week', '2026-11-12')],
    },
    cards: {due: 12},
    math: {kind: 'review', title: 'Chain rule'},
  }), ['Lecture', 'Lab report', 'Flashcards', 'Math review', 'Dinner', 'Dentist', 'Next week']);
});

test('something overdue by days steps back behind today, and never blocks the next step for ever', () => {
  const rows = nextRows({calendar: {events: [], tasks: [task('Ancient', '2026-10-01'), task('Yesterday', '2026-11-04'), task('Today', '2026-11-05')]}, cards: {due: 3}}, NOW);
  assert.deepEqual(rows.map((row) => row.title), ['Yesterday', 'Today', 'Flashcards', 'Ancient']);
  assert.deepEqual(rows.map((row) => row.overdue), [true, false, false, true]);
});

test('finished and cancelled tasks, past events and calendar copies of reminders are not next', () => {
  assert.deepEqual(titles({
    calendar: {
      events: [event('Morning class', at(0, 9), {end: at(0, 10)}), event('Reminder · Follow up', at(0, 16), {source_key: 'reminder:7'})],
      tasks: [task('Done', '2026-11-05', {status: 'done'}), task('Cancelled', '2026-11-05', {status: 'cancelled'}), task('Undated', '')],
    },
    reminders: {due: [], upcoming: [{id: 7, kind: 'followup', due_at: at(0, 16), label: 'Follow up'}]},
  }), ['Follow up']);
});

test('an event under way is still next until it ends', () => {
  assert.deepEqual(titles({calendar: {events: [event('Lecture', at(0, 13, 30), {end: at(0, 14, 45)})], tasks: []}}), ['Lecture']);
});

test('a row says when in as few words as it can', () => {
  const rows = nextRows({
    calendar: {events: [event('Lecture', at(0, 14, 25)), event('Dinner', at(0, 19)), event('Dentist', at(1, 9)), event('Trip', '2026-11-08', {all_day: true}), event('Exam', at(3, 9)), event('Concert', at(20, 19))], tasks: [task('Late', '2026-11-04'), task('Due', '2026-11-05')]},
    cards: {due: 12},
  }, NOW);
  const label = Object.fromEntries(rows.map((row) => [row.title, whenLabel(row, NOW)]));
  assert.equal(label.Lecture, 'in 25 min');
  assert.equal(label.Dinner, '19:00');
  assert.equal(label.Dentist, 'Tomorrow 09:00');
  assert.equal(label.Trip, 'Sun');
  assert.equal(label.Exam, 'Sun 09:00');
  assert.match(label.Concert, /25/, 'past the week a day of the month is all it says');
  assert.doesNotMatch(label.Concert, /19/);
  assert.equal(label.Late, 'Overdue');
  assert.equal(label.Due, 'Today');
  assert.equal(label.Flashcards, '12 due');
});

test('with nothing on, there is no next step', () => {
  assert.deepEqual(nextRows({}, NOW), []);
  assert.deepEqual(nextRows({calendar: {events: [], tasks: []}, cards: {due: 0}, math: {kind: null}, reminders: {due: [], upcoming: []}}, NOW), []);
});
