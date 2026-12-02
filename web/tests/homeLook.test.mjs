// Home's look in edit mode: spacing, frames, corners and per-widget widths read from the build's ui.home.
import assert from 'node:assert/strict';
import test from 'node:test';
import { homeLook, isHalf, widgetSpan, withSpan } from '../src/lib/home/layout.ts';
import { switchMode } from '../src/lib/home/modes.ts';
import { DEFAULT_BUILD, deepMerge } from '../src/lib/buildCore.ts';

test('a missing or unknown spacing, frame, corner or tile system falls back to how home has always looked (the tile system to the default)', () => {
  assert.deepEqual(homeLook({}), { density: 'comfortable', frame: 'open', corners: 'rounded', tile: 'standby-glass' });
  assert.deepEqual(homeLook({ density: 'tight', frame: 'glass', corners: 7, tile: 'from-the-future' }), { density: 'comfortable', frame: 'open', corners: 'rounded', tile: 'standby-glass' });
  assert.deepEqual(homeLook({ density: 'spacious', frame: 'outline', corners: 'square', tile: 'bento' }), { density: 'spacious', frame: 'outline', corners: 'square', tile: 'bento' });
});

test('a widget reads its own width in halves of its column; another widget\'s entry or an unknown count is none', () => {
  const spans = ['agenda:1', 'note:3', 'next:2'];
  assert.equal(widgetSpan(spans, 'agenda'), 'half');
  assert.equal(widgetSpan(spans, 'next'), 'full');
  assert.equal(widgetSpan(spans, 'note'), null);
  assert.equal(widgetSpan(['next-up:1'], 'next'), null);
});

test('a width replaces the widget\'s own entry, clearing removes it, and the rest are kept', () => {
  const spans = ['agenda:1', 'note:3'];
  assert.deepEqual(withSpan(spans, 'agenda', 'full'), ['note:3', 'agenda:2']);
  assert.deepEqual(withSpan(spans, 'agenda', null), ['note:3']);
  assert.deepEqual(withSpan(spans, 'focus', 'half'), [...spans, 'focus:1']);
});

test('a width set by hand wins; otherwise only a small widget drawn as a tile takes half a row', () => {
  assert.equal(isHalf([], 'focus', true), true);
  assert.equal(isHalf([], 'focus', false), false);
  assert.equal(isHalf([], 'agenda', true), false);
  assert.equal(isHalf(['agenda:1'], 'agenda', false), true);
  assert.equal(isHalf(['focus:2'], 'focus', true), false);
});

test('width entries fit the build schema', () => {
  for (const span of ['half', 'full']) assert.match(withSpan([], 'agenda', span)[0], /^[a-z][a-z0-9-]{0,39}:[12]$/);
});

test('the look and widths travel with a mode: kept when it is left, back when it is entered, the usual look for a mode never entered', () => {
  const look = { spans: ['agenda:1'], density: 'spacious', frame: 'outline', corners: 'square' };
  const pick = (home) => Object.fromEntries(Object.keys(look).map((key) => [key, home?.[key]]));
  const build = deepMerge(structuredClone(DEFAULT_BUILD), { ui: { home: look } });
  const left = switchMode(build, 'work');
  assert.deepEqual(pick(left.ui.modes.list.find((mode) => mode.id === 'student').home), look);
  assert.deepEqual(pick(left.ui.home), { spans: [], density: 'comfortable', frame: 'open', corners: 'rounded' });
  const back = switchMode(deepMerge(build, left), 'student');
  assert.deepEqual(pick(back.ui.home), look);
});
