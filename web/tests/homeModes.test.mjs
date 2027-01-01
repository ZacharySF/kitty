// Home's modes: what each still has to tell, the ready-made ones, and the chord that opens them.
// Run with Node >=22.6: node --experimental-strip-types --test tests/homeModes.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_MODES, addMode, goTo, isModeChord, readyModes, removeMode, resolveModes, tells } from '../src/lib/home/modes.ts';
import { DEFAULT_BUILD } from '../src/lib/buildCore.ts';
import { navigation } from '../src/lib/workspace.ts';

const ALL = [...new Set(navigation.map((item) => item.module).filter(Boolean))];
const DEFAULTS = DEFAULT_BUILD.ui.home;

test('home starts with two modes, Student and Work', () => {
  const {list, mode} = resolveModes(DEFAULTS);
  assert.deepEqual(list.map((item) => item.name), ['Student', 'Work']);
  assert.equal(mode.id, 'student');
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

test('what a mode tells: what is due needs To do and Calendar; new jobs need Jobs (or Applications) and the module', () => {
  assert.deepEqual(tells({cards: ['todo', 'jobs']}, ALL), {due: true, jobs: true});
  assert.deepEqual(tells({cards: ['todo', 'jobs']}, ALL.filter((id) => id !== 'applyai')), {due: true, jobs: false});
  assert.deepEqual(tells({cards: ['todo', 'applications']}, ALL), {due: true, jobs: true});
  assert.deepEqual(tells({cards: []}, ALL), {due: false, jobs: false});
  assert.deepEqual(tells({cards: ['todo']}, ALL.filter((id) => id !== 'workspace')), {due: false, jobs: false}, 'Calendar needs the workspace module');
});

test('the ready-made modes offered are the ones you do not have, with Job hunt only while Jobs is on', () => {
  const {list} = resolveModes(DEFAULTS);
  const ready = readyModes(list, ALL);
  assert.ok(ready.some((mode) => mode.id === 'exams') && ready.some((mode) => mode.id === 'focus') && ready.some((mode) => mode.id === 'day-off'));
  assert.ok(ready.some((mode) => mode.id === 'job-hunt'));
  assert.equal(new Set([...list, ...ready].map((mode) => mode.name)).size, list.length + ready.length, 'two modes share a name');
  assert.ok(!readyModes(list, ALL.filter((id) => id !== 'applyai')).some((mode) => mode.id === 'job-hunt'), 'Job hunt is offered without Jobs');
  const more = addMode(list, ready[0]);
  assert.ok(!readyModes(more, ALL).some((mode) => mode.name === ready[0].name), 'one you have is offered again');
  let full = list;
  while (full.length < MAX_MODES) full = addMode(full, {name: 'One more', cards: []});
  assert.deepEqual(readyModes(full, ALL), [], 'more than there is room for');
});

test('a mode is added under an id of its own, with its cards where they stood; the last mode cannot go', () => {
  const {list, mode} = resolveModes(DEFAULTS);
  const places = {today: [3, 20, 16, 14]};
  const more = addMode(list, {name: ' Exam  week ', cards: mode.cards, places});
  assert.deepEqual(more.at(-1), {id: 'exam-week', name: 'Exam week', cards: mode.cards, places});
  assert.equal(addMode(more, {name: 'Exam week', cards: []}).at(-1).id, 'exam-week-2');
  assert.equal(addMode(list, {name: '   ', cards: []}), list, 'a mode needs a name');
  assert.equal(addMode(list, {name: '2026!', cards: []}).at(-1).id, 'mode', 'an id starts with a letter');
  assert.equal(addMode([list[1]], list[0]).at(-1).id, 'student', 'one put back is itself again');
  let full = list;
  for (let at = 0; at < 20; at += 1) full = addMode(full, {name: `Mode ${at}`, cards: []});
  assert.equal(full.length, MAX_MODES);
  assert.deepEqual(removeMode(list, 'student').map((item) => item.id), ['work']);
  assert.equal(removeMode([list[0]], 'student').length, 1);
});

test('a saved mode keeps its cards and places untouched when another is added or removed', () => {
  const {list} = resolveModes(DEFAULTS);
  const kept = {...list[0], places: {today: [0, 0, 16, 14]}};
  const withKept = [kept, list[1]];
  const added = addMode(withKept, {name: 'Thesis', cards: ['todo']});
  assert.deepEqual(added[0], kept);
  const withThird = addMode(withKept, {name: 'Thesis', cards: ['todo']});
  assert.deepEqual(removeMode(withThird, withThird[1].id)[0], kept);
});

test('each mode has its look: the one left remembers it, the other brings its own back or keeps what is on', () => {
  const first = goTo(DEFAULTS.modes, 'student', 'work', 'c');
  assert.equal(first.look, 'c');
  assert.deepEqual(first.modes.map((mode) => mode.look), ['c', undefined]);
  const back = goTo(first.modes, 'work', 'student', 'red');
  assert.equal(back.look, 'c');
  assert.deepEqual(back.modes.map((mode) => mode.look), ['c', 'red']);
  assert.equal(goTo(back.modes, 'student', 'work', 'speed').look, 'red');
});
