// Ctrl+Space, Ctrl+N and Ctrl+Shift+N: which action each chord takes on which view.
// node --experimental-strip-types --test tests/noteChords.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { noteChord, quickNoteTarget, newNoteClass } from '../src/lib/noteChords.ts';

const key = (overrides = {}) => ({ key: ' ', code: 'Space', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, ...overrides });
const free = { terminal: false, modal: false };

test('Ctrl+Space goes to Math on home only; the palette everywhere else', () => {
  assert.equal(noteChord(key(), 'today', free), 'math');
  for (const view of ['study', 'notes', 'math', 'jobs', 'settings']) assert.equal(noteChord(key(), view, free), 'palette');
});

test('Home Ctrl+Space keeps search available when Math is disabled', () => {
  const noMath = { ...free, mathEnabled: false };
  assert.equal(noteChord(key(), 'today', noMath), 'palette');
  assert.equal(noteChord(key({ shiftKey: true }), 'today', noMath), 'page-edit');
  assert.equal(noteChord(key(), 'today', { ...free, mathEnabled: true }), 'math');
});

test('Ctrl+Shift+Space still arranges the page, home included', () => {
  assert.equal(noteChord(key({ shiftKey: true }), 'today', free), 'page-edit');
  assert.equal(noteChord(key({ shiftKey: true }), 'notes', free), 'page-edit');
});

test('Ctrl+K opens the palette everywhere, home included', () => {
  assert.equal(noteChord(key({ key: 'k', code: 'KeyK' }), 'today', free), 'palette');
  assert.equal(noteChord(key({ key: 'K', code: 'KeyK', ctrlKey: false, metaKey: true }), 'study', free), 'palette');
});

test('Ctrl+N is a new note, Ctrl+Shift+N a quick note, on any view', () => {
  for (const view of ['today', 'study', 'jobs']) {
    assert.equal(noteChord(key({ key: 'n', code: 'KeyN' }), view, free), 'new-note');
    assert.equal(noteChord(key({ key: 'N', code: 'KeyN', shiftKey: true }), view, free), 'quick-note');
  }
  assert.equal(noteChord(key({ key: 'n', code: 'KeyN', ctrlKey: false, metaKey: true }), 'jobs', free), 'new-note');
});

test('terminals, open dialogs and other chords are left alone', () => {
  for (const guard of [{ terminal: true, modal: false }, { terminal: false, modal: true }]) {
    assert.equal(noteChord(key(), 'today', guard), null);
    assert.equal(noteChord(key({ key: 'n', code: 'KeyN' }), 'today', guard), null);
    assert.equal(noteChord(key({ key: 'k', code: 'KeyK' }), 'today', guard), null);
  }
  assert.equal(noteChord(key({ ctrlKey: false }), 'today', free), null);
  assert.equal(noteChord(key({ altKey: true }), 'today', free), null);
  assert.equal(noteChord(key({ metaKey: true, ctrlKey: false }), 'today', free), null);
  assert.equal(noteChord(key({ key: 'n', code: 'KeyN', altKey: true }), 'today', free), null);
  assert.equal(noteChord(key({ key: 'm', code: 'KeyM' }), 'today', free), null);
});

test('Ctrl+N tags the class picked in Study only while Study is open', () => {
  assert.equal(newNoteClass('study', 4), 4);
  assert.equal(newNoteClass('study', 'none'), null);
  assert.equal(newNoteClass('study', 'all'), null);
  assert.equal(newNoteClass('notes', 4), null);
});

test('Ctrl+Shift+N opens the popover unless its own window is the remembered default', () => {
  assert.equal(quickNoteTarget(false), 'popover');
  assert.equal(quickNoteTarget(true), 'window');
});

test('Ctrl+Shift+N cannot capture when the Quick notes view is disabled, regardless of window preference', () => {
  assert.equal(quickNoteTarget(false, false), null);
  assert.equal(quickNoteTarget(true, false), null);
  assert.equal(quickNoteTarget(false, true), 'popover');
  assert.equal(quickNoteTarget(true, true), 'window');
});

test('turning the own-window preference off returns the next capture to the popover', () => {
  assert.equal(quickNoteTarget(true), 'window');
  assert.equal(quickNoteTarget(false), 'popover');
  assert.equal(quickNoteTarget(true), 'window');
});
