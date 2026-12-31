// GET /api/search hits in the search field: labels, icons, marked runs and where a hit opens.
// node --test tests/searchHits.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { computerIcon, computerPlace, hitIcon, hitLabel, hitTarget, markName, nameRank, oneLine, searchGroups, plain, searchPath } from '../src/lib/searchHits.ts';
import { ICONS } from '../src/lib/icons.ts';

const hit = (kind, id, view = 'notes') => ({ kind, id, title: 'T', title_marks: [['T', false]], snippet: [], view, match: 'word' });

test('the query is encoded, the limit sent, and events of one name asked for once', () => {
  assert.equal(searchPath('café & co', 6), '/search?q=caf%C3%A9%20%26%20co&limit=6&once=1');
});

test('marked runs keep their text; snippets fold to one line', () => {
  assert.equal(plain([['Mito', true], ['chondria', false]]), 'Mitochondria');
  assert.deepEqual(oneLine([['a\n\n b', false], ['ATP', true], ['', false]]), [['a b', false], ['ATP', true]]);
});

test('what is on this computer says where it lies by its last two folders', () => {
  const file = (name, place, kind = 'file') => ({ kind, name, place, open: `file:${name}` });
  assert.equal(computerPlace(file('Syllabus.pdf', '~/school/Fall 2026/BIOL 201')), 'Fall 2026/BIOL 201');
  assert.equal(computerPlace(file('plan.md', '~')), '~');
  assert.equal(computerPlace(file('Firefox', '', 'program')), 'Program');
  const icons = [file('a.pdf', '~'), file('a.PNG', '~'), file('a', '~', 'folder'), file('A', '', 'program')].map(computerIcon);
  assert.deepEqual(icons, ['documents', 'picture', 'folder', 'program']);
  for (const icon of icons) assert.ok(ICONS[icon], icon);
});

test('every kind has a label and an icon', () => {
  assert.equal(hitLabel(hit('note_page', 1)), 'Note');
  assert.equal(hitLabel(hit('flashcard_note', 1)), 'Card');
  assert.equal(hitIcon(hit('job', 1, 'jobs')), 'jobs');
  assert.equal(hitLabel(hit('unknown', 1)), 'Result');
});

test('a hit opens its record: a note page by link, a job in its drawer, a card through the session', () => {
  assert.deepEqual(hitTarget(hit('note_page', 12)), { hash: '#notes/12' });
  assert.deepEqual(hitTarget(hit('job', 7, 'jobs')), { job: 7 });
  assert.deepEqual(hitTarget(hit('tag', 'abc', 'settings')), { hash: '#settings/advanced' });
  assert.deepEqual(hitTarget(hit('flashcard_note', 3, 'flashcards')),
    { view: 'flashcards', storage: ['kitty.flashcards.open-note', '3'] });
  assert.deepEqual(hitTarget(hit('study_subject', 9, 'settings')), { hash: '#settings/advanced' });
  assert.deepEqual(hitTarget(hit('calendar_event', 'evt', 'calendar')), { view: 'calendar' });
});

const row = (group, label, rank) => ({ group, label, rank, meta: '', icon: '', run: () => {}, marks: [] });

test('a name fits best from its start, then from a word, then anywhere', () => {
  assert.deepEqual(['Calendar', 'My calendar', 'Recalled', 'Notes'].map((name) => nameRank(name, 'cal')), [0, 1, 2, -1]);
});

test('the typed letters are marked where the name matched', () => {
  assert.deepEqual(markName('My calendar', 'cal'), [['My ', false], ['cal', true], ['endar', false]]);
  assert.deepEqual(markName('Recall call', 'call'), [['Recall ', false], ['call', true]]);
  assert.deepEqual(markName('Notes', 'zz'), [['Notes', false]]);
});

test('the group with the best match leads, and every group keeps a share of the rows', () => {
  const pages = Array.from({ length: 8 }, (_, index) => row('Pages', `Page ${index}`, index ? 2 : 1));
  const found = Array.from({ length: 6 }, (_, index) => row('Your things', `Note ${index}`));
  const groups = searchGroups([...pages, ...found, row('Actions', 'New card', 0), row('Actions', 'Other', -1)], 9);
  assert.deepEqual(groups.map((group) => [group.label, group.rows.length]), [['Actions', 1], ['Pages', 5], ['Your things', 3]]);
  assert.equal(groups[1].rows[0].label, 'Page 0');
  assert.deepEqual(searchGroups(found, 4).map((group) => group.rows.length), [4]);
  assert.deepEqual(searchGroups([], 9), []);
});
