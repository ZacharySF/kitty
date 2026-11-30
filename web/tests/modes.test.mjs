// Modes (home/modes.ts): named homes from templates. The defaults are what the build schema
// says; Ctrl + Shift + M's order wraps both ways; switching keeps the home being left in its
// mode and puts the entering mode's own home back (or, never entered, its template's); adding,
// renaming, removing and changing a mode's template keep the build valid.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_BUILD, deepMerge } from '../src/lib/buildCore.ts';
import { TEMPLATES, arrangement } from '../src/lib/home/templates.ts';
import {
  DEFAULT_MODES, MAX_MODES, MODE_CHORD, MODE_NAME_MAX, SHARED, changeTemplate, homeOf, isModeChord, modeId, modeName, modePreview, modeTemplate, nextMode,
  removeMode, renameMode, resolveModes, switchMode, withMode,
} from '../src/lib/home/modes.ts';

const schema = JSON.parse(readFileSync(new URL('../../src/kitty/core/builds/kitty-build.schema.json', import.meta.url), 'utf8'));
const template = (id) => TEMPLATES.find((item) => item.id === id);

/** The schema keywords the build schema uses, checked as jsonschema would: the errors' paths. */
function errors(node, value, path = '') {
  if (node.$ref) node = node.$ref.slice(2).split('/').reduce((at, part) => at[part], schema);
  const found = [];
  const type = node.type;
  const is = { object: (v) => v && typeof v === 'object' && !Array.isArray(v), array: Array.isArray, string: (v) => typeof v === 'string', number: (v) => typeof v === 'number', integer: Number.isInteger, boolean: (v) => typeof v === 'boolean' };
  if (type && !is[type](value)) return [`${path}: type`];
  if (node.enum && !node.enum.includes(value)) found.push(`${path}: enum`);
  if (node.pattern && !new RegExp(node.pattern).test(value)) found.push(`${path}: pattern`);
  if (node.maxLength !== undefined && value.length > node.maxLength) found.push(`${path}: maxLength`);
  if (node.minimum !== undefined && value < node.minimum) found.push(`${path}: minimum`);
  if (node.maximum !== undefined && value > node.maximum) found.push(`${path}: maximum`);
  if (Array.isArray(value)) {
    if (node.maxItems !== undefined && value.length > node.maxItems) found.push(`${path}: maxItems`);
    if (node.uniqueItems && new Set(value.map((item) => JSON.stringify(item))).size !== value.length) found.push(`${path}: uniqueItems`);
    if (node.items) value.forEach((item, index) => found.push(...errors(node.items, item, `${path}[${index}]`)));
  } else if (is.object(value)) {
    for (const key of node.required ?? []) if (!(key in value)) found.push(`${path}.${key}: required`);
    for (const [key, item] of Object.entries(value)) {
      if (node.properties?.[key]) found.push(...errors(node.properties[key], item, `${path}.${key}`));
      else if (node.additionalProperties === false) found.push(`${path}.${key}: unknown`);
    }
  }
  return found;
}
const valid = (build) => assert.deepEqual(errors(schema.properties.ui.properties.modes, build.ui.modes, 'ui.modes'), []);
/** `build` with `patch` applied, as setPreferences applies it. */
const apply = (build, patch) => deepMerge(build, patch);

/** A returning owner: a hand-made home in Student, the default modes. */
const HAND_MADE = { columns: [['goals', 'clock'], ['week']], hidden: ['agenda', 'note', 'next', 'agents', 'focus'], widths: [1.2, 0.8], rika: 0.3, rika_side: 'right', start: 'widgets', template: '', tones: ['goals:c2'], heights: ['week:320'] };
const start = () => apply(DEFAULT_BUILD, { ui: { home: HAND_MADE } });

test('the defaults are the schema\'s: Student from the Student template, Work from Career, Student in use', () => {
  const modes = schema.properties.ui.properties.modes.properties;
  assert.deepEqual(DEFAULT_MODES, { list: modes.list.default, current: modes.current.default });
  assert.deepEqual(DEFAULT_MODES.list.map((mode) => [mode.name, template(mode.template).name]), [['Student', 'Student'], ['Work', 'Career']]);
  valid(DEFAULT_BUILD);
  assert.equal(schema.properties.ui.properties.modes.properties.list.maxItems, MAX_MODES);
  assert.equal(schema.properties.ui.properties.modes.properties.list.items.properties.name.maxLength, MODE_NAME_MAX);
});

test('the chord is Ctrl or Cmd + Shift + M by physical key, never with Alt', () => {
  const press = (keys) => ({ ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, code: 'KeyM', key: 'M', ...keys });
  assert.equal(MODE_CHORD.label, 'Ctrl + Shift + M');
  assert.ok(isModeChord(press({ ctrlKey: true, shiftKey: true })));
  assert.ok(isModeChord(press({ metaKey: true, shiftKey: true })));
  assert.ok(isModeChord(press({ ctrlKey: true, shiftKey: true, code: 'Semicolon', key: 'M' })), 'a layout with M elsewhere');
  assert.ok(!isModeChord(press({ ctrlKey: true })), 'Ctrl + M is Enter in the terminal');
  assert.ok(!isModeChord(press({ ctrlKey: true, shiftKey: true, altKey: true })));
  assert.ok(!isModeChord(press({ shiftKey: true })));
  assert.ok(!isModeChord(press({ ctrlKey: true, shiftKey: true, code: 'KeyT', key: 'T' })), 'Ctrl + T stays New tab');
});

test('the next mode wraps both ways; an unknown current starts from either end', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual([nextMode(list, 'a'), nextMode(list, 'b'), nextMode(list, 'c')], ['b', 'c', 'a']);
  assert.deepEqual([nextMode(list, 'a', -1), nextMode(list, 'c', -1)], ['c', 'b']);
  assert.deepEqual([nextMode(list, 'gone', 1), nextMode(list, 'gone', -1)], ['a', 'c']);
  assert.equal(nextMode([{ id: 'a' }], 'a'), 'a');
  assert.equal(nextMode([], 'a'), 'a');
});

test('the build\'s modes are drawn with each id once, never none, the current one among them', () => {
  assert.deepEqual(resolveModes(undefined), DEFAULT_MODES);
  assert.deepEqual(resolveModes({ list: [], current: 'x' }), DEFAULT_MODES);
  const twice = resolveModes({ list: [{ id: 'a', name: 'A', template: 'student' }, { id: 'a', name: 'Again', template: 'zen' }, { id: 'b', name: 'B', template: 'zen' }], current: 'gone' });
  assert.deepEqual(twice, { list: [{ id: 'a', name: 'A', template: 'student' }, { id: 'b', name: 'B', template: 'zen' }], current: 'a' });
  const many = Array.from({ length: 20 }, (_, index) => ({ id: `m${index}`, name: `M${index}`, template: 'zen' }));
  assert.equal(resolveModes({ list: many, current: 'm0' }).list.length, MAX_MODES);
});

test('switching keeps the home being left in its mode and enters a never-used mode on its template', () => {
  const build = start();
  const patch = switchMode(build, 'work');
  const after = apply(build, patch);
  const career = arrangement(template('job-search')).ui.home;
  for (const [key, value] of Object.entries(career)) assert.deepEqual(after.ui.home[key], value, `home.${key} is Career's`);
  assert.deepEqual(after.ui.home.heights, [], 'no heights carried over from Student');
  assert.equal(after.ui.home.look, DEFAULT_BUILD.ui.home.look, 'the Brain/2D look is the build\'s, not a mode\'s');
  assert.equal(after.ui.modes.current, 'work');
  const student = after.ui.modes.list.find((mode) => mode.id === 'student');
  assert.deepEqual(student.home, homeOf(build.ui.home));
  assert.deepEqual(SHARED.filter((key) => key in student.home), [], 'the look, the offer and the gallery\'s view are every mode\'s');
  assert.ok(Object.keys(DEFAULT_BUILD.ui.home).filter((key) => !SHARED.includes(key)).every((key) => key in student.home), 'every other ui.home key travels with the mode');
  assert.deepEqual(student.home.columns, HAND_MADE.columns);
  assert.ok(!('home' in after.ui.modes.list.find((mode) => mode.id === 'work')), 'the current mode\'s home is ui.home itself');
  const viewed = apply(build, { ui: { home: { template_view: 'list', template_preview: 'names' } } });
  const switched = apply(viewed, switchMode(viewed, 'work'));
  assert.deepEqual([switched.ui.home.template_view, switched.ui.home.template_preview], ['list', 'names'], 'the gallery keeps its view');
  const carousel = apply(switched, { ui: { home: { template_view: 'carousel' } } });
  assert.equal(apply(carousel, switchMode(carousel, 'student')).ui.home.template_view, 'carousel');
  valid(after);
  assert.equal(switchMode(after, 'work'), null, 'already there');
  assert.equal(switchMode(after, 'gone'), null);
});

test('switching back puts the hand-made home back, and an edit made in a mode stays with it', () => {
  const work = apply(start(), switchMode(start(), 'work'));
  // Edit mode's Done in Work saves ui.home: that is Work's home now.
  const edited = apply(work, { ui: { home: { columns: [['pipeline'], ['week']], tones: [] } } });
  const back = apply(edited, switchMode(edited, 'student'));
  for (const [key, value] of Object.entries(HAND_MADE)) assert.deepEqual(back.ui.home[key], value, `home.${key} is Student's again`);
  assert.deepEqual(back.ui.modes.list.find((mode) => mode.id === 'work').home.columns, [['pipeline'], ['week']]);
  assert.equal(back.ui.modes.list.find((mode) => mode.id === 'work').template, 'job-search');
  const again = apply(back, switchMode(back, 'work'));
  assert.deepEqual(again.ui.home.columns, [['pipeline'], ['week']], 'Work kept its edit');
  assert.equal(again.ui.home.template, 'job-search');
  valid(again);
});

test('a template used in a mode becomes the template that mode is kept with', () => {
  const build = apply(start(), arrangement(template('zen')));
  assert.equal(modeTemplate(resolveModes(build.ui.modes).list[0], build), 'zen');
  const left = apply(build, switchMode(build, 'work'));
  assert.equal(left.ui.modes.list[0].template, 'zen');
  assert.equal(modeTemplate(left.ui.modes.list[0], left), 'zen');
});

test('a new mode gets a slug id and a tidy name, named after its template when left unnamed', () => {
  assert.equal(modeId('Weekend!', DEFAULT_MODES.list), 'weekend');
  assert.equal(modeId('Work', DEFAULT_MODES.list), 'work-2');
  assert.equal(modeId('2nd year', []), 'nd-year');
  assert.equal(modeId('日本', []), 'mode');
  assert.match(modeId('x'.repeat(80), []), /^[a-z][a-z0-9-]{0,39}$/);
  assert.equal(modeName('  Late   night\nstudy  '), 'Late night study');
  assert.equal(modeName('y'.repeat(40)).length, MODE_NAME_MAX);
  const added = withMode(DEFAULT_MODES, { name: '', template: 'deep-work' });
  assert.deepEqual(added.list.at(-1), { id: 'deep-work', name: 'Deep work', template: 'deep-work' });
  assert.equal(added.current, 'student', 'adding does not switch by itself');
  assert.equal(withMode(DEFAULT_MODES, { name: 'X', template: 'no-such' }), DEFAULT_MODES);
  const full = { list: Array.from({ length: MAX_MODES }, (_, index) => ({ id: `m${index}`, name: `M${index}`, template: 'zen' })), current: 'm0' };
  assert.equal(withMode(full, { name: 'One more', template: 'zen' }), full);
  valid(apply(DEFAULT_BUILD, { ui: { modes: added } }));
});

test('renaming tidies the name and refuses an empty one', () => {
  assert.equal(renameMode(DEFAULT_MODES, 'work', '  Job  hunt ').list[1].name, 'Job hunt');
  assert.equal(renameMode(DEFAULT_MODES, 'work', '   '), DEFAULT_MODES);
  assert.equal(renameMode(DEFAULT_MODES, 'work', 'z'.repeat(50)).list[1].name.length, MODE_NAME_MAX);
});

test('removing the current mode enters the next one; the last mode stays', () => {
  const three = apply(start(), { ui: { modes: withMode(DEFAULT_MODES, { name: 'Calm', template: 'calm' }) } });
  const gone = apply(three, removeMode(three, 'student'));
  assert.deepEqual(gone.ui.modes.list.map((mode) => mode.id), ['work', 'calm']);
  assert.equal(gone.ui.modes.current, 'work');
  assert.deepEqual(gone.ui.home.columns, template('job-search').home.columns, 'Work starts from its template');
  const last = apply(three, switchMode(three, 'calm'));
  const fellBack = apply(last, removeMode(last, 'calm'));
  assert.equal(fellBack.ui.modes.current, 'work', 'the last one falls back to the one before');
  const other = apply(three, removeMode(three, 'work'));
  assert.deepEqual(other.ui.home, three.ui.home, 'removing another mode leaves home alone');
  assert.equal(other.ui.modes.current, 'student');
  const one = apply(DEFAULT_BUILD, { ui: { modes: { list: [DEFAULT_MODES.list[0]], current: 'student' } } });
  assert.equal(removeMode(one, 'student'), null);
  assert.equal(removeMode(three, 'gone'), null);
  valid(gone);
});

test('changing a template arranges the current mode at once and restarts another from it', () => {
  const build = start();
  const now = apply(build, changeTemplate(build, 'student', 'exam-week'));
  assert.deepEqual(now.ui.home.columns, template('exam-week').home.columns);
  assert.deepEqual(now.ui.home.heights, []);
  assert.equal(now.ui.modes.list[0].template, 'exam-week');
  const work = apply(build, switchMode(build, 'work'));
  const edited = apply(work, switchMode(apply(work, { ui: { home: { columns: [['clock']] } } }), 'student'));
  assert.ok(edited.ui.modes.list[1].home, 'Work kept its home');
  const restarted = apply(edited, changeTemplate(edited, 'work', 'zen'));
  assert.deepEqual(restarted.ui.modes.list[1], { id: 'work', name: 'Work', template: 'zen' });
  assert.deepEqual(restarted.ui.home, edited.ui.home);
  assert.deepEqual(apply(restarted, switchMode(restarted, 'work')).ui.home.columns, template('zen').home.columns);
  assert.equal(changeTemplate(build, 'student', 'no-such'), null);
});

test('a mode\'s miniature draws its own home: the current one home itself, another its kept home or template', () => {
  const build = start();
  const [student, work] = resolveModes(build.ui.modes).list;
  assert.deepEqual(modePreview(student, build).home.columns, HAND_MADE.columns);
  assert.equal(modePreview(student, build).home.rika_side, 'right');
  assert.deepEqual(modePreview(work, build).home.columns, template('job-search').home.columns);
  assert.deepEqual(modePreview(student, build, []).home.columns, [['goals', 'clock']], 'only what the modules on can draw');
  const zen = apply(build, changeTemplate(build, 'student', 'zen'));
  assert.equal(modePreview(resolveModes(zen.ui.modes).list[0], zen).home.panel, false, 'Rika in the drawer');
  assert.equal(modePreview({ id: 'x', name: 'Unknown', template: 'from-newer' }, build).name, 'Unknown');
});
