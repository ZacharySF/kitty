// Goals and the morning brief: the pure helpers.
// node --experimental-strip-types --test tests/goals.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  amount, daysLeftLabel, dueWord, fitLabel, goalFromHash, goalHash, goalState, measureFraction, measureInputs, measureTarget, measureText,
  pace, percent,
} from '../src/lib/goals/goals.ts';
import { navigation, viewEnabled } from '../src/lib/workspace.ts';

test('a measure reads "have / want unit" and its bar never overflows', () => {
  assert.equal(measureText({ current: 18, target: 40, unit: '' }), '18 / 40');
  assert.equal(measureText({ current: 33, target: 60, unit: 'min' }), '33 / 60 min');
  assert.equal(measureText({ current: 64, target: 100, unit: '%' }), '64 / 100%');
  assert.equal(measureText({ current: 2.25, target: 5, unit: ' h ' }), '2.3 / 5 h');
  assert.equal(measureTarget({ target: 60, unit: 'min' }), '60 min');
  assert.equal(measureTarget({ target: 100, unit: '%' }), '100%');
  assert.equal(measureFraction({ current: 18, target: 40 }), 0.45);
  assert.equal(measureFraction({ current: 9, target: 5 }), 1);
  assert.equal(measureFraction({ current: -3, target: 5 }), 0);
  assert.equal(measureFraction({ current: 3, target: 0 }), 0);
  assert.equal(amount(Number.NaN), '0');
  assert.equal(percent(0.636), 64);
  assert.equal(percent(1.4), 100);
  assert.equal(percent(Number.NaN), 0);
});

test('days left read as a countdown, today or overdue', () => {
  assert.equal(daysLeftLabel(133), '133 days left');
  assert.equal(daysLeftLabel(1), '1 day left');
  assert.equal(daysLeftLabel(0), 'due today');
  assert.equal(daysLeftLabel(-1), '1 day overdue');
  assert.equal(daysLeftLabel(-4), '4 days overdue');
  assert.equal(daysLeftLabel(null), '');
});

test('a goal\'s row says one short thing: the time left, or what the goal is instead of active', () => {
  const active = { status: 'active' };
  assert.equal(dueWord({ ...active, days_left: 14 }), '14 days');
  assert.equal(dueWord({ ...active, days_left: 1 }), '1 day');
  assert.equal(dueWord({ ...active, days_left: 0 }), 'Today');
  assert.equal(dueWord({ ...active, days_left: -3 }), 'Overdue');
  assert.equal(dueWord({ ...active, days_left: null }), '');
  assert.equal(dueWord({ status: 'paused', days_left: 14 }), 'Paused');
  assert.equal(dueWord({ status: 'dropped', days_left: -3 }), 'Archived');
});

test('pace compares progress with the time gone since the goal was set', () => {
  const goal = { status: 'active', target_date: '2027-01-01', created_at: '2026-01-01T12:00:00Z', progress: 0.5, measures: [{}] };
  const midway = new Date(2026, 6, 2, 12);
  assert.equal(pace(goal, midway), 'on track');
  assert.equal(pace({ ...goal, progress: 0.2 }, midway), 'behind');
  assert.equal(pace({ ...goal, progress: 0 }, new Date(2026, 0, 1, 18)), 'on track');
  assert.equal(pace({ ...goal, status: 'paused' }, midway), null);
  assert.equal(pace({ ...goal, target_date: null }, midway), null);
  assert.equal(pace({ ...goal, measures: [] }, midway), null);
});

test('the open goal says how it stands: done, paused, overdue, behind or on track', () => {
  const goal = { status: 'active', target_date: '2027-01-01', days_left: 183, created_at: '2026-01-01T12:00:00Z', progress: 0.5, measures: [{}] };
  const midway = new Date(2026, 6, 2, 12);
  const says = change => goalState({ ...goal, ...change }, midway)?.label;
  assert.equal(says({}), 'On track');
  assert.equal(says({ progress: 0.2 }), 'Behind');
  assert.equal(says({ days_left: -1 }), 'Overdue');
  assert.equal(says({ status: 'done', days_left: -1 }), 'Done');
  assert.equal(says({ status: 'paused' }), 'Paused');
  assert.equal(says({ status: 'dropped' }), 'Archived');
  assert.equal(says({ measures: [] }), undefined);
});

test('only a model\'s match claims a fit', () => {
  assert.equal(fitLabel({ score: 0.914, classified_by: 'model' }), '91% fit');
  // A keyword match's score is no measured fit, so it never claims a percentage.
  assert.equal(fitLabel({ score: 1, classified_by: 'keywords' }), '');
});

test('the measures editor sends clean measures or names the first problem', () => {
  const rows = [
    { id: 'm1', label: ' Applications sent ', target: '40', unit: '', current: '18', auto: 'applications' },
    { label: 'Portfolio projects', target: '3', unit: ' projects ', current: '2', auto: null },
    { label: '', target: '', unit: '', current: '0', auto: null },
  ];
  assert.deepEqual(measureInputs(rows), {
    error: '',
    measures: [
      { id: 'm1', label: 'Applications sent', target: 40, unit: '', auto: 'applications' },
      { label: 'Portfolio projects', target: 3, unit: 'projects', current: 2, auto: null },
    ],
  });
  assert.equal(measureInputs([{ label: '', target: '4', unit: '', current: '0', auto: null }]).error, 'Every measure needs a name.');
  assert.equal(measureInputs([{ label: 'Runs', target: '0', unit: '', current: '0', auto: null }]).error, '“Runs” needs a target above 0.');
  assert.equal(measureInputs([{ label: 'Runs', target: 'x', unit: '', current: '0', auto: null }]).error, '“Runs” needs a target above 0.');
  assert.equal(measureInputs([{ label: 'Runs', target: '4', unit: '', current: '-1', auto: null }]).error, '“Runs” needs a current amount of 0 or more.');
});

test('a goal deep link names its goal and round-trips', () => {
  assert.equal(goalHash(12), '#goals/12');
  assert.equal(goalFromHash(goalHash('a b')), 'a b');
  assert.equal(goalFromHash('#goals/12'), '12');
  assert.equal(goalFromHash('#goals/a%20b'), 'a b');
  assert.equal(goalFromHash('#goals'), null);
  assert.equal(goalFromHash('#settings/modules'), null);
});

test('Goals is a core view: it never needs a module', () => {
  const goals = navigation.find(item => item.id === 'goals');
  assert.deepEqual(goals && { label: goals.label, module: goals.module }, { label: 'Goals', module: null });
  assert.equal(viewEnabled('goals', []), true);
});
