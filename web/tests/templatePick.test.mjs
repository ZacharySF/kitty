// The template gallery's pure helpers (home/templatePick.ts): its views and preview styles agree
// with the build schema, Featured names real templates, search matches name, about and group,
// and Help me pick scores group first, then Rika's side, then the start, ties by library order.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_BUILD } from '../src/lib/buildCore.ts';
import { TEMPLATES, TEMPLATE_GROUPS } from '../src/lib/home/templates.ts';
import {
  CHAT_TOPICS, FEATURED, GALLERY_VIEWS, MODULE_LABELS, PICK_GROUPS, PICK_SIDES, PICK_STARTS, PREVIEW_STYLES,
  answersFor, featuredTemplates, matchesSearch, pickTemplate, placeLine, searchTemplates, seated, topicOf, usesLine,
} from '../src/lib/home/templatePick.ts';

const registry = JSON.parse(readFileSync(new URL('../../src/kitty/modules.json', import.meta.url), 'utf8'));
const schema = JSON.parse(readFileSync(new URL('../../src/kitty/core/builds/kitty-build.schema.json', import.meta.url), 'utf8'));
const home = schema.properties.ui.properties.home.properties;
const template = (id) => TEMPLATES.find((item) => item.id === id);
const ids = (list) => list.map((item) => item.id);

test('the gallery views and preview styles are the schema\'s, Grid and Wireframe by default', () => {
  assert.deepEqual(GALLERY_VIEWS.map((view) => view.label), ['Grid', 'List', 'Carousel', 'Help me pick']);
  assert.deepEqual(home.template_view.enum, GALLERY_VIEWS.map((view) => view.id));
  assert.deepEqual([home.template_view.default, DEFAULT_BUILD.ui.home.template_view], ['grid', 'grid']);
  assert.deepEqual(PREVIEW_STYLES.map((style) => style.label), ['Wireframe', 'Blocks', 'Names only']);
  assert.deepEqual(home.template_preview.enum, PREVIEW_STYLES.map((style) => style.id));
  assert.deepEqual([home.template_preview.default, DEFAULT_BUILD.ui.home.template_preview], ['wireframe', 'wireframe']);
});

test('Featured is eight real templates, hand-picked across the groups', () => {
  assert.deepEqual(FEATURED, ['rika-chat', 'learn-chat', 'student', 'job-search', 'builder', 'planner', 'deep-work', 'zen']);
  assert.deepEqual(ids(featuredTemplates()), FEATURED, 'every featured id is a template, in the featured order');
  assert.equal(new Set(featuredTemplates().map((item) => item.group)).size, TEMPLATE_GROUPS.length, 'one or more from every group');
});

test('search matches name, about and group, any case, every word; an empty search keeps all', () => {
  assert.equal(searchTemplates(TEMPLATES, '').length, TEMPLATES.length);
  assert.equal(searchTemplates(TEMPLATES, '   ').length, TEMPLATES.length);
  assert.ok(matchesSearch(template('zen'), 'ZEN'), 'by name, any case');
  assert.ok(matchesSearch(template('zen'), 'drawer'), 'by about');
  assert.ok(matchesSearch(template('zen'), 'focus'), 'by group label');
  assert.ok(matchesSearch(template('student'), 'study timer'), 'every word, anywhere');
  assert.ok(!matchesSearch(template('student'), 'study pipeline'));
  assert.deepEqual(ids(searchTemplates(TEMPLATES, 'flashcards')), ids(TEMPLATES.filter((item) => /flashcards/i.test(item.name + item.about))));
  assert.deepEqual(ids(searchTemplates(TEMPLATES, 'career')), ids(TEMPLATES.filter((item) => item.group === 'career' || /career/i.test(item.name + item.about))));
  assert.deepEqual(searchTemplates(TEMPLATES, 'qqqq'), []);
});

test('the questions offer every group but Chat, three places for Rika and two starts', () => {
  assert.deepEqual(PICK_GROUPS.map((group) => group.label), ['Study', 'Career', 'Build', 'Plan', 'Focus']);
  assert.deepEqual(PICK_SIDES.map((side) => side.label), ['Left', 'Middle', 'Right', 'Top', 'Floating']);
  assert.deepEqual(PICK_SIDES.map((side) => side.id), schema.properties.ui.properties.home.properties.rika_side.enum, 'every place Rika can stand');
  assert.deepEqual(PICK_STARTS.map((start) => start.label), ['Widgets', 'Chat']);
  const chats = TEMPLATES.filter((item) => item.group === 'chat');
  assert.deepEqual(Object.keys(CHAT_TOPICS).sort(), ids(chats).sort(), 'every chat template has a topic');
  for (const item of chats) assert.ok(PICK_GROUPS.some((group) => group.id === topicOf(item)));
  assert.equal(topicOf(template('learn-chat')), 'study');
  assert.equal(topicOf(template('student')), 'study');
});

test('Help me pick: the group counts first, then Rika\'s side, then the start; ties go to library order', () => {
  assert.equal(pickTemplate({ does: 'study', side: 'left', start: 'widgets' }).id, 'student', 'first study template on the left');
  assert.equal(pickTemplate({ does: 'study', side: 'right', start: 'widgets' }).id, 'exam-week');
  assert.equal(pickTemplate({ does: 'study', side: 'middle', start: 'widgets' }).id, 'stem');
  assert.equal(pickTemplate({ does: 'study', side: 'left', start: 'chat' }).id, 'learn-chat', 'a chat start on the topic');
  // Side outranks the start: no study chat puts Rika right, so a study home with Rika right wins.
  assert.equal(pickTemplate({ does: 'study', side: 'right', start: 'chat' }).id, 'exam-week');
  // Every answer stays in its group, whatever the side and start.
  for (const group of PICK_GROUPS) for (const side of PICK_SIDES) for (const start of PICK_STARTS) {
    const picked = pickTemplate({ does: group.id, side: side.id, start: start.id });
    assert.equal(topicOf(picked), group.id, `${group.id}/${side.id}/${start.id} left its group for ${picked.id}`);
  }
  assert.equal(pickTemplate({ does: 'plan', side: 'left', start: 'chat' }).id, 'rika-chat', 'tie between plan chats: library order');
  assert.equal(pickTemplate({ does: 'focus', side: 'left', start: 'widgets' }).id, 'deep-work');
  // A smaller pool (a search) is honoured; nothing to pick from picks nothing.
  assert.equal(pickTemplate({ does: 'study', side: 'right', start: 'widgets' }, [template('zen'), template('calm')]).id, 'calm', 'side beats library order');
  assert.equal(pickTemplate({ does: 'study', side: 'left', start: 'widgets' }, []), undefined);
});

test('a template\'s own answers pick it back for the four first-run templates', () => {
  for (const id of ['student', 'job-search', 'builder', 'minimal']) assert.equal(pickTemplate(answersFor(template(id))).id, id);
  assert.deepEqual(answersFor(template('learn-chat')), { does: 'study', side: 'left', start: 'chat' });
  for (const item of TEMPLATES) assert.ok(PICK_SIDES.some((side) => side.id === answersFor(item).side));
});

test('Top and Floating: no template stands Rika there, so the best by group and start is used with Rika moved', () => {
  assert.ok(!TEMPLATES.some((item) => ['top', 'floating'].includes(item.home.rika_side)));
  assert.equal(pickTemplate({ does: 'focus', side: 'top', start: 'widgets' }).id, 'deep-work');
  assert.equal(pickTemplate({ does: 'study', side: 'floating', start: 'chat' }).id, 'learn-chat');
  assert.equal(pickTemplate({ does: 'career', side: 'top', start: 'widgets' }).id, 'job-search');
  const top = seated(template('deep-work'), 'top');
  assert.equal(top.home.rika_side, 'top');
  assert.deepEqual({ ...top, home: { ...top.home, rika_side: 'left' } }, template('deep-work'), 'only Rika\'s place changes');
  assert.equal(template('deep-work').home.rika_side, 'left', 'the library template is untouched');
  assert.equal(placeLine(top), 'Rika on top');
  assert.equal(placeLine(seated(template('student'), 'floating')), 'Rika floating');
  // Left, middle and right are the templates' own: the pick is used as it is.
  assert.equal(seated(template('student'), 'right'), template('student'));
});

test('the List view\'s small print: the modules a template uses and where Rika is', () => {
  assert.deepEqual(Object.keys(MODULE_LABELS).sort(), registry.modules.map((item) => item.id).sort());
  for (const item of registry.modules) assert.equal(MODULE_LABELS[item.id], item.label);
  assert.equal(usesLine(template('student')), 'Uses Workspace and Math');
  assert.equal(usesLine(template('builder')), 'Uses Terminal, Workspace and Brain');
  assert.equal(usesLine(template('minimal')), 'Uses Workspace');
  assert.equal(placeLine(template('student')), 'Rika on the left');
  assert.equal(placeLine(template('exam-week')), 'Rika on the right');
  assert.equal(placeLine(template('stem')), 'Rika in the middle');
  assert.equal(placeLine(template('zen')), 'Rika in the drawer');
  assert.equal(placeLine(template('rika-chat')), 'Opens on a question to Rika');
  for (const item of TEMPLATES) assert.ok(placeLine(item).split(' ').length <= 6);
});
