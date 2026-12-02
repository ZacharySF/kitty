// Quick note looks: the counts they lead with, which key saves, and dictation's text and level.
import assert from 'node:assert/strict';
import test from 'node:test';
import { dayCounts, dictated, level, newestFirst, savesOnEnter } from '../src/lib/home/looks/note/notes.ts';

const local = (year, month, day, hour = 0, minute = 0) => new Date(year, month - 1, day, hour, minute);

test('notes per local day for the week ending today, oldest first, today last', () => {
  const now = local(2026, 12, 2, 15);
  const week = dayCounts([
    local(2026, 12, 2, 0, 5).toISOString(),
    local(2026, 12, 2, 14).toISOString(),
    local(2026, 12, 1, 23, 59).toISOString(),
    local(2026, 11, 26, 9).toISOString(),
    local(2026, 11, 25, 23).toISOString(), // eight days ago: outside the week
    local(2026, 12, 3, 1).toISOString(), // a clock running ahead: not counted
    'not a date',
  ], now);
  assert.equal(week.length, 7);
  assert.deepEqual(week.map((day) => day.count), [1, 0, 0, 0, 0, 1, 2]);
  assert.deepEqual(week.map((day) => day.date.getDate()), [26, 27, 28, 29, 30, 1, 2]);
  assert.ok(week.every((day) => day.label.length >= 1));
});

test('newest first, by creation time and then id, without changing the list it was given', () => {
  const notes = [
    { id: 1, created_at: '2026-12-02T09:00:00Z' },
    { id: 3, created_at: '2026-12-02T10:00:00Z' },
    { id: 2, created_at: '2026-12-02T10:00:00Z' },
  ];
  assert.deepEqual(newestFirst(notes).map((note) => note.id), [3, 2, 1]);
  assert.deepEqual(notes.map((note) => note.id), [1, 3, 2]);
});

test('Enter saves; Shift+Enter keeps a new line; Enter while composing (an IME) does not save', () => {
  assert.equal(savesOnEnter({ key: 'Enter', shiftKey: false, isComposing: false }), true);
  assert.equal(savesOnEnter({ key: 'Enter', shiftKey: false, isComposing: false, ctrlKey: true }), true);
  assert.equal(savesOnEnter({ key: 'Enter', shiftKey: true, isComposing: false }), false);
  assert.equal(savesOnEnter({ key: 'Enter', shiftKey: false, isComposing: true }), false);
  assert.equal(savesOnEnter({ key: 'a', shiftKey: false, isComposing: false }), false);
});

test('dictated words continue what was typed: committed phrases, then the phrase still being heard', () => {
  assert.equal(dictated('', [], ''), '');
  assert.equal(dictated('Buy', [], 'milk and'), 'Buy milk and');
  assert.equal(dictated('Buy ', [{ text: ' milk.' }], 'Then eggs'), 'Buy milk. Then eggs');
  assert.equal(dictated('', [{ text: 'One.' }, { text: 'Two.' }], ''), 'One. Two.');
});

test('a frame of 16-bit PCM has a level from 0 (silence) towards 1 (full scale)', () => {
  assert.equal(level(new Int16Array(160).buffer), 0);
  const loud = new Int16Array(160).fill(32767);
  assert.ok(level(loud.buffer) > 0.95);
  const quiet = new Int16Array(160).fill(800);
  const value = level(quiet.buffer);
  assert.ok(value > 0 && value < 0.6, `quiet speech reads ${value}`);
  assert.equal(level(new ArrayBuffer(0)), 0);
});
