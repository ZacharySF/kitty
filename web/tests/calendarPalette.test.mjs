// Run with Node >=22.6: node --experimental-strip-types --test tests/calendarPalette.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { blockText, contrast, cssColor, itemPaint, calendarPaint, nextSlot, subjectOf } from '../src/lib/calendar/palette.ts';
import { THEMES } from '../src/lib/themes/catalog.ts';

const subjects = [{ id: 1, name: 'Physics', color: '#31a2bc' }, { id: 2, name: 'Math', color: '#c290ee' }];
const calendars = [
  { id: 'personal', color: 'c1', subject_id: null },
  { id: 'school', color: '#123abc' },
  { id: 'lab', color: 'c4', subject_id: 2 },
];

test('subject-linked events take the study subject colour over any picked colour', () => {
  assert.deepEqual(itemPaint({ calendar_id: 'personal', subject_id: 1, color: 'c5' }, calendars, subjects),
    { color: '#31a2bc', subject: subjects[0] });
  assert.equal(itemPaint({ calendar_id: 'lab' }, calendars, subjects).color, '#c290ee', 'a subject calendar paints its events');
  assert.equal(itemPaint({ calendar_id: 'lab', subject_id: 1 }, calendars, subjects).color, '#31a2bc', 'the event’s own subject wins');
  const recoloured = [{ ...subjects[0], color: '#aabbcc' }];
  assert.equal(itemPaint({ calendar_id: 'personal', subject_id: 1 }, calendars, recoloured).color, '#aabbcc', 'follows Study live');
});

test('unlinked events use their picked palette slot, else their calendar colour', () => {
  assert.deepEqual(itemPaint({ calendar_id: 'personal', color: 'c3' }, calendars, subjects), { color: 'var(--c3)', subject: null });
  assert.equal(itemPaint({ calendar_id: 'personal', subject_id: null, color: null }, calendars, subjects).color, 'var(--c1)');
  assert.equal(itemPaint({ calendar_id: 'school' }, calendars, subjects).color, '#123abc', 'existing hex colours still render');
  assert.equal(itemPaint({ calendar_id: 'personal', subject_id: 99 }, calendars, subjects).color, 'var(--c1)',
    'a deleted subject leaves no stale colour');
  assert.equal(itemPaint({ calendar_id: 'missing' }, calendars, subjects).color, 'var(--c1)');
  assert.equal(subjectOf({ subject_id: 2 }, subjects), subjects[1]);
  assert.equal(subjectOf({}, subjects), null);
});

test('calendars resolve to their subject or palette slot; new ones take the next slot', () => {
  assert.deepEqual(calendarPaint(calendars[2], subjects), { color: '#c290ee', subject: subjects[1] });
  assert.deepEqual(calendarPaint(calendars[0], subjects), { color: 'var(--c1)', subject: null });
  for (let slot = 1; slot <= 6; slot++) assert.equal(cssColor(`c${slot}`), `var(--c${slot})`);
  assert.equal(cssColor('#123abc'), '#123abc');
  assert.deepEqual([0, 1, 5, 6, 7].map(nextSlot), ['c1', 'c2', 'c6', 'c1', 'c2']);
});

test('block text picks the better of void and ink on palette slots and subject hex colours', () => {
  for (const theme of THEMES) {
    for (const [fill, hex] of [...theme.graph.map((value, i) => [`var(--c${i + 1})`, value]), ['#31a2bc', '#31a2bc'], ['#fafafa', '#fafafa'], ['#101010', '#101010']]) {
      const best = contrast(hex, theme.roles.void) >= contrast(hex, theme.roles.ink) ? 'var(--solid-void)' : 'var(--ink)';
      assert.equal(blockText(theme, fill), best, `${theme.id} ${fill}`);
    }
  }
});

test('no fixed #6d5dfc calendar default remains in the frontend', () => {
  const root = new URL('../src/lib/', import.meta.url);
  const files = readdirSync(root, { recursive: true }).filter((f) => /\.(svelte|ts)$/.test(f));
  for (const file of files) assert.ok(!/6d5dfc/i.test(readFileSync(new URL(file, root), 'utf8')), file);
});

// The calendar's colour mixes (Calendar.svelte and calendar/, in srgb on the theme's pane): an event's fill is 24% of
// its colour (28% hovered), its title is ink and its time 70% ink over the colour; the accent as text is 75% accent
// over ink; the year's busiest day is 30% accent.
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, share) => `#${rgb(a).map((v, i) => Math.round(v * share + rgb(b)[i] * (1 - share)).toString(16).padStart(2, '0')).join('')}`;

test('event titles, their times and today\'s number read at 4.5:1 on the grid in every theme', () => {
  for (const theme of THEMES) {
    const { ink, panel, signal } = theme.roles;
    for (const color of theme.graph)
      for (const share of [0.24, 0.28]) {
        const fill = mix(color, panel, share);
        assert.ok(contrast(ink, fill) >= 4.5, `${theme.id}: a title on ${color} reads at ${contrast(ink, fill).toFixed(2)}`);
        assert.ok(contrast(mix(ink, color, 0.7), fill) >= 4.5, `${theme.id}: a time on ${color} reads at ${contrast(mix(ink, color, 0.7), fill).toFixed(2)}`);
      }
    const today = contrast(mix(signal, ink, 0.75), panel);
    assert.ok(today >= 4.5, `${theme.id}: today's number reads at ${today.toFixed(2)}`);
    const busy = contrast(ink, mix(signal, panel, 0.3));
    assert.ok(busy >= 4.5, `${theme.id}: a busy day of the year reads at ${busy.toFixed(2)}`);
  }
});
