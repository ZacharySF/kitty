// The one list of everything written: what a row says, how rows group, filter and match. Synthetic items only.
// node --experimental-strip-types --test tests/notesPlace.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupsOf, inFilter, itemsOf, matches, shortTime, shownTitle } from '../src/lib/notes/place.ts';
import { noteLink } from '../src/lib/workspace.ts';

const now = new Date(2026, 11, 23, 20, 0);
const at = (days, hour = 12) => new Date(2026, 11, 23 - days, hour).toISOString();
const lists = {
  pages: [
    { id: 1, notebook_id: 7, title: '2026-12-23', revision: 1, updated_at: at(0, 9), subject_id: 3, favorite: 0, snippet: 'Heaps\n  and trees' },
    { id: 2, notebook_id: 7, title: 'Pinned page', revision: 1, updated_at: at(40), favorite: 1 },
  ],
  quick: [{ id: 5, body: '\n Groceries for [[Mira]]\n- oat milk\n- eggs', pinned: false, subject_id: null, revision: 1, updated_at: at(1) }],
  sheets: [{ id: 6, title: 'Lab grades', row_count: 1, subject_id: null, revision: 1, updated_at: at(3) }],
  maps: [{ id: 8, title: 'Equilibrium', revision: 1, updated_at: at(20), topics: 12, snippet: 'Equilibrium, ICE tables' }],
  documents: [{ id: 9, title: 'Essay outline', notebook_id: 7, revision: 1, updated_at: '2025-06-02T12:00:00Z', snippet: '# Thesis\n**Cheap** storage\n- two pencils\n1. go' }],
};
const items = itemsOf(lists, now);

test('a row says its title, when it changed and how it starts', () => {
  assert.deepEqual(items.map((item) => [item.title, item.text, shortTime(item.at, now)]), [
    ['Wednesday, December 23', 'Heaps and trees', '9:00 AM'],
    ['Groceries for Mira', 'oat milk eggs', 'Tue'],
    ['Lab grades', '1 row', 'Sun'],
    ['Equilibrium', '12 topics · ICE tables', 'Dec 3'],
    ['Pinned page', '', 'Nov 13'],
    ['Essay outline', 'Thesis Cheap storage two pencils go', 'Jun 2, 2025'],
  ]);
});

test('rows group by day, then by month, the favourites first', () => {
  assert.deepEqual(groupsOf(items, now).map((group) => [group.label, group.items.map((item) => item.id)]), [
    ['Favourites', [2]], ['Today', [1]], ['Yesterday', [5]], ['Earlier this week', [6]], ['December', [8]], ['June 2025', [9]],
  ]);
});

test('a day is called by its date, with the year only when it is another one', () => {
  assert.equal(shownTitle('2025-01-02', now), 'Thursday, January 2, 2025');
  assert.equal(shownTitle('Physics 2026-12-23', now), 'Physics 2026-12-23');
});

test('the list narrows to a kind, a notebook, or the words typed', () => {
  assert.deepEqual(items.filter((item) => inFilter(item, 'sheets')).map((item) => item.id), [6]);
  assert.deepEqual(items.filter((item) => inFilter(item, { notebook: 7 })).map((item) => item.id), [1, 2, 9]);
  assert.deepEqual(items.filter((item) => matches(item, 'MILK gro')).map((item) => item.id), [5]);
});

test('a link names one thing of one kind, or a new one', () => {
  assert.deepEqual(noteLink('notes/12'), { view: 'notes', id: 12 });
  assert.deepEqual(noteLink('schema/4'), { view: 'schema', id: 4 });
  assert.deepEqual(noteLink('schema/new'), { view: 'schema', id: 'new' });
  for (const hash of ['notes', 'notes/0', 'notes/1x', 'notes/12/', 'study/3', 'sheets/12345678901234567']) assert.equal(noteLink(hash), null, hash);
});
