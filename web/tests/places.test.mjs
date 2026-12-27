// The one navigation: a sidebar of places, each with its pages as tabs in the page header.
// Synthetic module lists only.
// Run with Node >=22.6: node --experimental-strip-types --test tests/places.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {landing, pagesOf, placeOf, placeSections, searchPages, stepPlace} from '../src/lib/places.ts';
import {navigation, viewFromHash} from '../src/lib/workspace.ts';
import {ICONS} from '../src/lib/icons.ts';

const ALL = [...new Set(navigation.map((item) => item.module).filter(Boolean))];
const names = (sections) => sections.map((section) => [section.label, section.places.map((place) => place.label)]);
const place = (id, enabled = ALL, external = []) => placeSections(enabled, external).flatMap((section) => section.places).find((item) => item.id === id);
const views = (tabs) => tabs.map((tab) => tab.view);

test('the sidebar is one short list: few enough rows to take in at a glance', () => {
  assert.deepEqual(names(placeSections(ALL)), [
    ['', ['Home', 'Calendar', 'Goals']],
    ['Study', ['Study', 'Notes', 'Flashcards', 'Math']],
    ['Career', ['Jobs', 'Resumes']],
    ['Rika', ['Chat', 'Brain', 'Terminal']],
  ]);
});

test('every page is reachable: each view belongs to exactly one place, Settings aside', () => {
  const owners = new Map();
  for (const item of placeSections(ALL).flatMap((section) => section.places))
    for (const view of pagesOf(item)) owners.set(view, [...(owners.get(view) ?? []), item.id]);
  for (const {id} of navigation) {
    if (id === 'settings') assert.equal(owners.has(id), false, 'Settings stands at the sidebar\'s head');
    else assert.equal(owners.get(id)?.length, 1, `${id} belongs to ${owners.get(id) ?? 'no place'}`);
  }
});

test('applying to a job is three steps of one place, and everything written is one page', () => {
  assert.deepEqual(place('jobs').tabs.map((tab) => tab.label), ['Find', 'Apply', 'Track']);
  assert.deepEqual(views(place('jobs').more), ['profile', 'questions', 'sources', 'reports']);
  assert.deepEqual(views(place('notes').tabs), ['notes'], 'the kinds of notes are in one list, not tabs');
  for (const view of ['quick-notes', 'sheets', 'schema', 'documents']) assert.equal(placeOf(view, ALL).id, 'notes');
  assert.equal(placeOf('settings', ALL), null);
});

test('Terminal has two pages: herdr and Skills', () => {
  assert.deepEqual(place('terminal').tabs, [{view: 'herdr', label: 'herdr'}, {view: 'agent-skills', label: 'Skills'}]);
});

test('search lists every page once, with the place it is in', () => {
  const pages = searchPages(ALL);
  assert.deepEqual(pages.map((page) => page.id).sort(), navigation.map((item) => item.id).sort());
  const where = (id) => pages.find((page) => page.id === id).place;
  assert.equal(where('sheets'), 'Notes');
  assert.equal(where('questions'), 'Jobs');
  assert.equal(where('calendar'), '');
  assert.equal(where('flashcards'), 'Study');
});

test('a place shows only the pages whose module is on, and goes when none is', () => {
  const plain = placeSections([]);
  assert.deepEqual(names(plain), [['', ['Home', 'Goals']], ['Rika', ['Chat']]]);
  assert.deepEqual(views(plain[0].places[1].tabs), ['goals'], 'Aspire is the workspace module\'s');
  assert.deepEqual(names(placeSections(['workspace'])).map(([label]) => label), ['', 'Study', 'Rika']);
  assert.equal(placeOf('math', ['workspace']), null);
  const off = ALL.filter((id) => id !== 'flashcards' && id !== 'math');
  assert.deepEqual(placeSections(off)[1].places.map((item) => item.label), ['Study', 'Notes']);
  assert.ok(!searchPages(off).some((page) => page.id === 'flashcards' || page.id === 'math'));
  assert.equal(stepPlace('notes', 1, off), 'jobs');
});

test('a place opens on its first page that is on', () => {
  assert.equal(landing(place('jobs')), 'jobs');
  assert.equal(landing(place('goals', [])), 'goals');
});

test('add-on pages join the section their group names; one marked first leads it', () => {
  const external = [
    {module: 'garden', id: 'beds', label: 'Beds', icon: 'calendar', group: 'plan', first: false, ui: 'element'},
    {module: 'outreach', id: 'people', label: 'Outreach', icon: 'no-such-icon', group: 'jobs', first: true, ui: 'element'},
    {module: 'cards', id: 'learn', label: 'Learn', icon: 'study', group: 'study', first: false, ui: 'element'},
  ];
  const sections = placeSections(ALL, external);
  assert.deepEqual(sections[0].places.map((item) => item.label), ['Home', 'Calendar', 'Goals', 'Beds']);
  assert.equal(sections[1].places.at(-1).label, 'Learn');
  assert.equal(sections[2].places[0].label, 'Outreach');
  assert.equal(sections[2].places[0].icon, 'atlas', 'an unknown add-on icon draws the generic one');
  assert.equal(placeOf('m/outreach/people', ALL, external).id, 'm/outreach/people');
  assert.equal(landing(placeOf('m/cards/learn', ALL, external)), 'm/cards/learn');
});

test('Ctrl + arrows step through the places in the order they are listed, wrapping', () => {
  assert.equal(stepPlace('today', 1, ALL), 'calendar');
  assert.equal(stepPlace('today', -1, ALL), 'herdr', 'back from the first is the last place, on its first page');
  assert.equal(stepPlace('quick-notes', 1, ALL), 'flashcards', 'from any tab of a place, the next place');
  assert.equal(stepPlace('settings', 1, ALL), 'today', 'Settings is not in the list, so stepping starts over');
});

test('links to pages that merged away open the page that has their content', () => {
  assert.equal(viewFromHash('career'), 'jobs');
  for (const old of ['inbox', 'favorites', 'triage']) assert.equal(viewFromHash(old), 'jobs', old);
  for (const old of ['applications', 'reminders', 'mail']) assert.equal(viewFromHash(old), 'pipeline', old);
  assert.equal(viewFromHash('learning'), 'questions');
  assert.equal(viewFromHash('finder'), 'sources');
  assert.equal(viewFromHash('ai'), 'settings');
  assert.equal(viewFromHash('apply'), 'queue');
  assert.equal(viewFromHash('tern'), landing(place('terminal')), 'a page that is gone opens its place\'s first');
  assert.equal(viewFromHash('opportunities'), null);
});

test('every place and page has a drawn icon, plain strokes only', () => {
  for (const item of placeSections(ALL).flatMap((section) => section.places)) assert.ok(ICONS[item.icon], `${item.id}: ${item.icon}`);
  for (const [name, path] of Object.entries(ICONS)) assert.equal(typeof path, 'string', `${name} is one path`);
});
