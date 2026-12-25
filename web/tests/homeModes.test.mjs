// Home's modes and cards: which cards a mode shows, and how Ctrl + Shift + M steps through them.
// Run with Node >=22.6: node --experimental-strip-types --test tests/homeModes.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CARDS, MAX_MODES, addMode, isModeChord, moveCard, removeMode, resolveModes, shownCards, stepMode} from '../src/lib/home/modes.ts';
import {DEFAULT_BUILD} from '../src/lib/buildCore.ts';
import {navigation} from '../src/lib/workspace.ts';

const ALL = [...new Set(navigation.map((item) => item.module).filter(Boolean))];
const DEFAULTS = DEFAULT_BUILD.ui.home;

test('home starts with two modes, each a handful of cards that exist', () => {
  const {list, mode} = resolveModes(DEFAULTS);
  assert.deepEqual(list.map((item) => item.name), ['Student', 'Work']);
  assert.equal(mode.id, 'student');
  for (const item of list) {
    assert.ok(item.cards.length >= 4 && item.cards.length <= 6, `${item.name} shows ${item.cards.length} cards`);
    for (const id of item.cards) assert.ok(CARDS.some((card) => card.id === id), id);
  }
});

test('a broken or empty list falls back to the defaults; an unknown mode to the first', () => {
  assert.deepEqual(resolveModes(undefined).list, DEFAULTS.modes);
  assert.deepEqual(resolveModes({modes: [], mode: 'x'}).list, DEFAULTS.modes);
  const twice = resolveModes({modes: [{id: 'a', name: 'A', cards: []}, {id: 'a', name: 'B', cards: []}], mode: 'gone'});
  assert.deepEqual(twice.list.map((item) => item.name), ['A']);
  assert.equal(twice.mode.id, 'a');
});

test('Ctrl + Shift + M is the only mode chord, whatever the layout says the key types', () => {
  const key = (overrides) => ({ctrlKey: true, metaKey: false, altKey: false, shiftKey: true, code: 'KeyM', key: 'M', ...overrides});
  assert.equal(isModeChord(key({})), true);
  assert.equal(isModeChord(key({key: 'µ'})), true);
  assert.equal(isModeChord(key({shiftKey: false})), false);
  assert.equal(isModeChord(key({altKey: true})), false);
  assert.equal(isModeChord(key({code: 'KeyN', key: 'N'})), false);
});

test('stepping goes round the modes', () => {
  const list = [{id: 'a'}, {id: 'b'}, {id: 'c'}].map((mode) => ({...mode, name: mode.id, cards: []}));
  assert.equal(stepMode(list, 'a'), 'b');
  assert.equal(stepMode(list, 'c'), 'a');
  assert.equal(stepMode(list, 'gone'), 'a');
});

test('a card shows only while its module is on, and one this rika! does not know never does', () => {
  assert.deepEqual(shownCards(['today', 'no-such-card', 'jobs', 'goals'], ALL).map((card) => card.id), ['today', 'jobs', 'goals']);
  assert.deepEqual(shownCards(['today', 'jobs', 'goals'], []).map((card) => card.id), ['goals']);
});

test('a dragged card lands before the one it is dropped on, or at the end, keeping cards that are not drawn', () => {
  const cards = ['today', 'unknown', 'todo', 'note'];
  assert.deepEqual(moveCard(cards, 'note', 'today'), ['note', 'today', 'unknown', 'todo']);
  assert.deepEqual(moveCard(cards, 'today', 'note'), ['unknown', 'todo', 'today', 'note']);
  assert.deepEqual(moveCard(cards, 'today', null), ['unknown', 'todo', 'note', 'today']);
  assert.deepEqual(moveCard(cards, 'study', 'todo'), ['today', 'unknown', 'study', 'todo', 'note'], 'a card from the shelf joins where it is dropped');
  assert.deepEqual(moveCard(cards, 'todo', 'todo'), cards);
});

test('a new mode copies the cards on screen under its own id; the last mode cannot go', () => {
  const {list, mode} = resolveModes(DEFAULTS);
  const more = addMode(list, 'Exam week', mode.cards);
  assert.deepEqual(more.at(-1), {id: 'exam-week', name: 'Exam week', cards: mode.cards});
  assert.equal(addMode(more, 'Exam week', []).at(-1).id, 'exam-week-2');
  assert.equal(addMode(list, '   ', []), list, 'a mode needs a name');
  assert.equal(addMode(list, '2026!', []).at(-1).id, 'mode', 'an id starts with a letter');
  let full = list;
  for (let at = 0; at < 20; at += 1) full = addMode(full, `Mode ${at}`, []);
  assert.equal(full.length, MAX_MODES);
  assert.deepEqual(removeMode(list, 'student').map((item) => item.id), ['work']);
  assert.equal(removeMode([list[0]], 'student').length, 1);
});
