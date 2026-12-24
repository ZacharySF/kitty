// Run with Node >=22.6: node --experimental-strip-types --test tests/calendarViews.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {periodLabel, stepDate, viewDays} from '../src/lib/calendar/views.ts';
import {repeatOf, repeatOptions, repeatRule} from '../src/lib/calendar/repeat.ts';

const ends = (view, anchor) => { const days = viewDays(view, anchor); return [days.length, days[0], days.at(-1)]; };

test('a month shows only the weeks it needs, a year its own days', () => {
  assert.deepEqual(ends('month', '2026-12-23'), [35, '2026-11-30', '2027-01-03']);
  assert.deepEqual(ends('month', '2027-02-10'), [28, '2027-02-01', '2027-02-28']);
  assert.deepEqual(ends('month', '2027-05-01'), [42, '2027-04-26', '2027-06-06']);
  assert.deepEqual(ends('year', '2028-06-01'), [366, '2028-01-01', '2028-12-31']);
  assert.deepEqual(ends('week', '2026-12-27'), [7, '2026-12-21', '2026-12-27']);
  assert.deepEqual(ends('agenda', '2026-12-23'), [31, '2026-12-23', '2027-01-22']);
  assert.deepEqual(ends('plan', '2026-12-23'), [1, '2026-12-23', '2026-12-23']);
});

test('stepping lands on the next period, a month on its first day whatever its length', () => {
  assert.equal(stepDate('month', '2026-01-31', 1), '2026-02-01');
  assert.equal(stepDate('year', '2028-02-29', -1), '2027-02-01');
  assert.equal(stepDate('week', '2026-12-28', 1), '2027-01-04');
  assert.equal(stepDate('day', '2026-12-31', 1), '2027-01-01');
});

test('the header names the period and both ends only where it crosses a month or a year', () => {
  const label = (view, anchor, short) => periodLabel(view, anchor, viewDays(view, anchor), short);
  assert.equal(label('week', '2026-12-23'), 'December 2026');
  assert.equal(label('week', '2026-12-23', true), 'Dec 2026');
  assert.equal(label('week', '2026-12-01'), 'Nov – Dec 2026');
  assert.equal(label('week', '2026-12-31'), 'Dec 2026 – Jan 2027');
  assert.equal(label('week', '2026-12-31', true), 'Dec – Jan');
  assert.equal(label('month', '2026-12-01'), 'December 2026');
  assert.equal(label('day', '2026-12-23'), 'Wed, Dec 23');
  assert.equal(label('agenda', '2026-12-23'), 'Dec 23 – Jan 22');
  assert.equal(label('agenda', '2026-12-23', true), 'Dec – Jan');
  assert.equal(label('year', '2026-12-23'), '2026');
});

test('a plain repeat has a name; any other rule stays as it is under Custom', () => {
  const rule = 'FREQ=WEEKLY;BYDAY=MO,WE;COUNT=12';
  assert.deepEqual([repeatOf(''), repeatOf('FREQ=DAILY'), repeatOf(rule)], ['', 'DAILY', 'custom']);
  assert.equal(repeatRule('custom', rule), rule);
  assert.equal(repeatRule('MONTHLY', rule), 'FREQ=MONTHLY');
  assert.equal(repeatRule('', rule), '');
  assert.ok(repeatOptions(rule).some((option) => option.value === 'custom'));
  assert.ok(!repeatOptions('FREQ=DAILY').some((option) => option.value === 'custom'));
});
