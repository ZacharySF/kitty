// The Applications and Agent session looks' numbers (home/looks/pipeline/data.ts,
// home/looks/session/data.ts): what is active, how that changed, the month grid and the
// words, read from the API's own answers. History shows only where the cards carry dates.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGES, lead, monthGrid, summarize } from '../src/lib/home/looks/pipeline/data.ts';
import { costParts, counted, runtime, sessionName, tokenSeries } from '../src/lib/home/looks/session/data.ts';
import { LOOKS as PIPELINE_LOOKS } from '../src/lib/home/looks/pipeline/index.ts';
import { LOOKS as SESSION_LOOKS } from '../src/lib/home/looks/session/index.ts';

// Tuesday 1 December 2026, noon, local time.
const NOW = new Date(2026, 11, 1, 12);
const ago = (days, hour = 10) => new Date(2026, 11, 1 - days, hour).toISOString();
const card = (status, sent, moved = sent, fields = {}) => ({ status, applied_at: sent, last_activity_at: moved, ...fields });

test('without dates: the counts, and no trend, line or grid', () => {
  const blank = {};
  const answer = { columns: { applied: [blank, blank, blank], oa: [blank], interview: [], offer: [blank], rejected: [blank] } };
  const summary = summarize(answer, NOW);
  assert.deepEqual(summary.stages.map((stage) => [stage.key, stage.count, stage.entered]), [['applied', 3, null], ['oa', 1, null], ['interview', 0, null], ['offer', 1, null]]);
  assert.equal(summary.total, 5);
  assert.equal(summary.most, 3);
  assert.equal(summary.week, null);
  assert.equal(summary.series, null);
  assert.equal(summary.heard, null);
  assert.equal(monthGrid(answer, NOW), null);
});

test('with dates: active by day, the change in a week, and who reached each stage this week', () => {
  const answer = {
    columns: {
      applied: [card('applied', ago(2)), card('applied', ago(20))],
      oa: [card('oa', ago(12), ago(3))],
      interview: [card('interview', ago(25), ago(10))],
      offer: [],
      // Sent 15 days ago, closed 5 days ago: active in between.
      rejected: [card('rejected', ago(15), ago(5))],
      ghosted: [card('ghosted', ago(40), ago(35))],
    },
    funnel: { response_rate: 0.5 },
  };
  const summary = summarize(answer, NOW);
  assert.equal(summary.total, 4);
  assert.deepEqual(summary.stages.map((stage) => stage.entered), [1, 1, 0, 0]);
  assert.equal(summary.series.length, 30);
  assert.equal(summary.series.at(-1), 4);
  // A week ago: the 20-, 12- and 25-day-old ones and the rejected one; not the 2-day-old one.
  assert.equal(summary.week, 0);
  // 29 days ago only the 40-day-old ghosted one had closed already: the 25-day-old one was not sent yet.
  assert.equal(summary.series[0], 0);
  // 20 days ago: the 20- and 25-day-old ones; the rejected one was not sent yet.
  assert.equal(summary.series[29 - 20], 2);
  assert.equal(summary.heard, 0.5);
});

test('a stage leads with its soonest next step, else who reached it this week', () => {
  const answer = {
    columns: {
      applied: [card('applied', ago(1)), card('applied', ago(2))],
      oa: [],
      interview: [
        card('interview', ago(20), ago(9), { company_name: 'Later Co', next_action_at: new Date(2026, 11, 20, 9).toISOString() }),
        card('interview', ago(20), ago(9), { company_name: 'Acme', next_action_at: new Date(2026, 11, 3, 14).toISOString() }),
        card('interview', ago(20), ago(9), { company_name: 'Past', next_action_at: ago(1) }),
      ],
      offer: [],
    },
  };
  const [applied, oa, interview] = summarize(answer, NOW).stages;
  assert.equal(lead(applied, NOW), '2 new this week');
  assert.equal(lead(oa, NOW), '');
  assert.equal(lead(interview, NOW), 'Acme, Thu 2:00 PM');
});

test('the month grid: five weeks from Monday, each day the furthest stage sent that day', () => {
  const answer = { columns: { applied: [card('applied', ago(1)), card('applied', ago(8))], oa: [], interview: [card('interview', ago(1, 9))], offer: [], rejected: [card('rejected', ago(3))] } };
  const grid = monthGrid(answer, NOW);
  assert.equal(grid.length, 5);
  assert.ok(grid.every((week) => week.length === 7 && week[0].date.getDay() === 1));
  const days = grid.flat();
  const today = days.find((day) => day.today);
  assert.equal(today.date.getDate(), 1);
  assert.equal(grid[4][1], today, 'today is Tuesday of the last week');
  assert.ok(days.filter((day) => day.date > today.date).every((day) => day.future));
  const monday = days.find((day) => day.date.getDate() === 30 && day.date.getMonth() === 10);
  assert.deepEqual([monday.stage, monday.count], ['interview', 2]);
  assert.equal(days.find((day) => day.date.getDate() === 23).stage, 'applied');
  assert.equal(days.find((day) => day.date.getDate() === 28).stage, null, 'closed applications draw no day');
});

test('the stages are the Track page\'s four open ones', () => {
  assert.deepEqual(STAGES.map((stage) => stage.key), ['applied', 'oa', 'interview', 'offer']);
});

test('a session: its runtime, cost parts, token line and name', () => {
  assert.equal(runtime({ first_at: '2026-12-01T10:00:00Z', last_at: '2026-12-01T11:52:00Z' }), '1h 52m');
  assert.equal(runtime({ first_at: '2026-12-01T10:00:00Z', last_at: '2026-12-01T10:07:00Z' }), '7m');
  assert.equal(runtime({ first_at: null, last_at: '2026-12-01T10:07:00Z' }), '');
  assert.deepEqual(costParts({ cost_usd: 3.41, cost_source: 'reported' }), { whole: '$3', cents: '.41' });
  assert.deepEqual(costParts({ cost_usd: 3.41, cost_source: 'priced' }), { whole: '≈$3', cents: '.41' });
  assert.equal(costParts({ cost_usd: null, cost_source: 'none' }), null);
  assert.deepEqual(tokenSeries({ series: [{ t: 'a', input: 2, output: 3, cache: 9 }, { t: 'b', input: 1, output: 0, cache: 0 }] }), [5, 1]);
  assert.equal(sessionName({ cwd_name: 'kitty!', label: 'omp' }), 'kitty!');
  assert.equal(sessionName({ cwd_name: null, label: 'omp' }), 'omp');
  assert.equal(counted(1, 'tool call'), '1 tool call');
  assert.equal(counted(63, 'tool call'), '63 tool calls');
});

test('the look lists: the owner\'s pick first, every other option, then classic', () => {
  const ids = (looks) => looks.map((look) => look.id);
  assert.deepEqual(ids(PIPELINE_LOOKS), ['ticker', 'rings', 'funnel', 'stage-tiles', 'pill-rows', 'standby', 'classic']);
  assert.deepEqual(ids(SESSION_LOOKS), ['ticker', 'rings', 'capsule', 'smart-tiles', 'pill-rows', 'standby', 'classic']);
  for (const look of [...PIPELINE_LOOKS, ...SESSION_LOOKS]) {
    assert.match(look.id, /^[a-z][a-z0-9-]{0,19}$/);
    assert.ok(look.label.split(' ').length <= 4, look.label);
    assert.equal(typeof look.load, 'function');
  }
});
