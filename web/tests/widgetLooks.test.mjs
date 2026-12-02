// The Widget looks module's choices: which look each home widget draws (ui.home.looks) and
// which tile system home's widgets share (ui.home.tile), read from the build.
import assert from 'node:assert/strict';
import test from 'node:test';
import { lookOf, pickLook, withLook } from '../src/lib/home/looks/pick.ts';
import { DEFAULT_TILE, TILES, pickTile } from '../src/lib/home/looks/tiles/index.ts';
import { DEFAULT_BUILD } from '../src/lib/buildCore.ts';

const look = (id) => ({ id, label: id, load: async () => ({ default: () => {} }) });
const LIST = [look('big-count'), look('hero-task'), look('classic')];

test('the module off: every widget draws its first look, whatever the build saved', () => {
  assert.equal(pickLook(LIST, ['next:hero-task'], 'next', false)?.id, 'big-count');
  assert.equal(pickLook(LIST, [], 'next', false)?.id, 'big-count');
});

test('the module on: the saved look draws; none saved, another widget\'s pick or one this rika! does not know draws the first', () => {
  assert.equal(pickLook(LIST, ['next:hero-task'], 'next', true)?.id, 'hero-task');
  assert.equal(pickLook(LIST, ['next:classic'], 'note', true)?.id, 'big-count');
  assert.equal(pickLook(LIST, ['next:from-the-future'], 'next', true)?.id, 'big-count');
  assert.equal(pickLook(LIST, ['next-up:hero-task'], 'next', true)?.id, 'big-count');
  assert.equal(pickLook(LIST, [], 'next', true)?.id, 'big-count');
});

test('a widget without looks has none to pick: it keeps the component it has always drawn', () => {
  assert.equal(pickLook([], ['agents:hero-task'], 'agents', true), null);
  assert.equal(pickLook([], [], 'agents', false), null);
});

test('a widget reads only its own saved entry', () => {
  assert.equal(lookOf(['note:mic-field', 'next:hero-task'], 'next'), 'hero-task');
  assert.equal(lookOf(['next-up:hero-task'], 'next'), null);
  assert.equal(lookOf([], 'next'), null);
});

test('a pick replaces the widget\'s entry, the default (null) removes it, and other widgets keep theirs', () => {
  const saved = ['note:mic-field', 'next:hero-task'];
  assert.deepEqual(withLook(saved, 'next', 'classic'), ['note:mic-field', 'next:classic']);
  assert.deepEqual(withLook(saved, 'next', null), ['note:mic-field']);
  assert.deepEqual(withLook(saved, 'focus', 'ring-percent'), [...saved, 'focus:ring-percent']);
  assert.deepEqual(withLook([], 'next', null), []);
});

test('look entries fit the build schema (no alternation: the server\'s matcher cannot compile it)', () => {
  assert.match(withLook([], 'pipeline', 'ticker-trends')[0], /^[a-z][a-z0-9-]{0,39}:[a-z][a-z0-9-]{0,19}$/);
});

test('tile systems: the six lab options and the classic tiles, the owner\'s mix first and the default', () => {
  assert.equal(DEFAULT_TILE, 'standby-glass');
  assert.equal(TILES[0].id, DEFAULT_TILE);
  assert.deepEqual(TILES.map((tile) => tile.id), ['standby-glass', 'tonal', 'standby', 'pill-rows', 'tone-per-widget', 'glass', 'bento', 'classic']);
  for (const tile of TILES) {
    assert.match(tile.id, /^[a-z][a-z0-9-]{0,19}$/);
    assert.ok(tile.label.split(' ').length <= 4, tile.label);
  }
});

test('the module off draws the default tile system; on, the saved one if this rika! knows it', () => {
  assert.equal(pickTile('bento', false), 'standby-glass');
  assert.equal(pickTile('bento', true), 'bento');
  assert.equal(pickTile('classic', true), 'classic');
  assert.equal(pickTile('from-the-future', true), 'standby-glass');
  assert.equal(pickTile(undefined, true), 'standby-glass');
});

test('a new build: the module off, no looks picked, the default tile system', () => {
  assert.deepEqual(DEFAULT_BUILD.ui.looks, { on: false });
  assert.deepEqual(DEFAULT_BUILD.ui.home.looks, []);
  assert.equal(DEFAULT_BUILD.ui.home.tile, DEFAULT_TILE);
});

test('every widget\'s looks keep the contract: a default first, ids the build can keep, short labels, the classic component last-resort', async () => {
  const { looksFor } = await import('../src/lib/home/looks/registry.ts');
  const { HOME_WIDGETS } = await import('../src/lib/home/layout.ts');
  for (const { id: widget } of HOME_WIDGETS) {
    const looks = looksFor(widget);
    if (widget === 'agents') {
      assert.deepEqual(looks, [], 'Agents keeps its own component');
      continue;
    }
    assert.ok(looks.length >= 2, `${widget} has looks`);
    assert.equal(new Set(looks.map((look) => look.id)).size, looks.length, `${widget}: ids are unique`);
    assert.ok(looks.some((look) => look.id === 'classic'), `${widget}: classic is kept`);
    assert.notEqual(looks[0].id, 'classic', `${widget}: the default is a new look`);
    for (const look of looks) {
      assert.match(look.id, /^[a-z][a-z0-9-]{0,19}$/, `${widget}:${look.id}`);
      assert.match(withLook([], widget, look.id)[0], /^[a-z][a-z0-9-]{0,39}:[a-z][a-z0-9-]{0,19}$/);
      assert.ok(look.label && look.label.split(' ').length <= 4, `${widget}:${look.id} label "${look.label}"`);
      assert.equal(typeof look.load, 'function');
    }
  }
});
