// Templates (home/templates.ts) and home's saved arrangement (home/layout.ts): the
// templates agree with the module registry, the build schema and home's widgets; Rika's
// offer follows what is on; applying one arranges home (widgets, Rika's place, the chat
// start, colours) and names the modules it lacks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_BUILD, deepMerge } from '../src/lib/buildCore.ts';
import { HOME_WIDGETS, RIKA_LIMITS, RIKA_SIDES, columnShares, placeWidget, resolveHome, rikaShare, savedHome, spareWidgets, splitWidths } from '../src/lib/home/layout.ts';
import { TONES } from '../src/lib/home/tones.ts';
import {
  CHAT_AFTER, CHAT_LOOKS, CHAT_WIDGETS, HOME_STARTS, TEMPLATES, TEMPLATE_GROUPS, USES, arrangement, chatChoices, chatStart, missingLine, missingModules, suggestTemplate, suggestionLine, templatesIn, wantedModules,
} from '../src/lib/home/templates.ts';

const registry = JSON.parse(readFileSync(new URL('../../src/kitty/modules.json', import.meta.url), 'utf8'));
const schema = JSON.parse(readFileSync(new URL('../../src/kitty/core/builds/kitty-build.schema.json', import.meta.url), 'utf8'));
const home = schema.properties.ui.properties.home.properties;
const template = (id) => TEMPLATES.find((item) => item.id === id);
const widgets = HOME_WIDGETS.map((widget) => widget.id);

test('templates ship with unique names, known modules and known widgets; the first four answer the first-run question', () => {
  assert.deepEqual(USES.map((item) => item.name), ['Student', 'Career', 'Builder', 'Minimal']);
  assert.deepEqual(USES.map((item) => item.use), ['Studying', 'Finding a job', 'Building with agents', 'Notes and a calendar']);
  assert.deepEqual(TEMPLATES.slice(0, 4), USES, 'the answers are the first four templates');
  assert.equal(new Set(TEMPLATES.map((item) => item.id)).size, TEMPLATES.length);
  assert.equal(new Set(TEMPLATES.map((item) => item.name)).size, TEMPLATES.length);
  const modules = registry.modules.map((item) => item.id);
  const joins = HOME_WIDGETS.filter((widget) => !('library' in widget)).map((widget) => widget.id);
  for (const item of TEMPLATES) {
    assert.ok(item.modules.length && item.modules.every((id) => modules.includes(id)), `${item.id} names an unknown module`);
    const placed = item.home.columns.flat();
    assert.equal(new Set(placed).size, placed.length, `${item.id} places a widget twice`);
    assert.ok(placed.every((id) => widgets.includes(id)), `${item.id} places an unknown widget`);
    // Every widget that would join home by itself is placed or hidden, so the arrangement is exactly the template's.
    assert.deepEqual([...placed.filter((id) => joins.includes(id)), ...item.home.hidden].sort(), [...joins].sort(), `${item.id} must place or hide every self-joining widget once`);
    // Each placed widget can be drawn with the template's own modules on.
    for (const id of placed) {
      const needs = HOME_WIDGETS.find((widget) => widget.id === id).modules;
      assert.ok(!needs.length || needs.some((module) => item.modules.includes(module)), `${item.id} places ${id} without its module`);
    }
  }
});

test('the library is large and every group has several templates, each with a short reason', () => {
  assert.ok(TEMPLATES.length >= 40, `only ${TEMPLATES.length} templates`);
  assert.deepEqual(TEMPLATE_GROUPS.map((group) => group.id), ['chat', 'study', 'career', 'build', 'plan', 'focus']);
  for (const group of TEMPLATE_GROUPS) assert.ok(templatesIn(group.id).length >= 5, `${group.id} has too few templates`);
  assert.deepEqual(TEMPLATE_GROUPS.flatMap((group) => templatesIn(group.id)).map((item) => item.id).sort(), TEMPLATES.map((item) => item.id).sort(),
    'every template is in exactly one group');
  for (const item of TEMPLATES) {
    const words = item.about.split(/\s+/).length;
    assert.ok(words >= 3 && words <= 12, `${item.id}'s reason is ${words} words`);
    assert.doesNotMatch(item.about, /[!→]|\.\s*$/, `${item.id}'s reason is a fragment, no exclamation, arrow or full stop`);
  }
});

test('a template puts Rika somewhere home can draw it: a known side, a share within limits, shown or not', () => {
  for (const item of TEMPLATES) {
    assert.ok(RIKA_SIDES.includes(item.home.rika_side), `${item.id} puts Rika at ${item.home.rika_side}`);
    assert.ok(item.home.rika === 0 || (item.home.rika >= RIKA_LIMITS.min && item.home.rika <= RIKA_LIMITS.max), `${item.id}'s Rika share`);
    if (item.home.rika_side === 'middle') assert.equal(item.home.columns.length, 2, `${item.id} puts Rika between columns it does not have`);
    assert.equal(typeof item.home.panel, 'boolean');
  }
  for (const side of ['left', 'middle', 'right']) assert.ok(TEMPLATES.filter((item) => item.home.start === 'widgets' && item.home.rika_side === side).length >= 5, `few templates put Rika on the ${side}`);
  assert.ok(TEMPLATES.some((item) => !item.home.panel), 'one template leaves Rika to the drawer');
});

test('chat templates open home on one question and a few things to ask; the plain one asks what you want to do', () => {
  assert.deepEqual(HOME_STARTS, ['widgets', 'chat']);
  const chats = TEMPLATES.filter((item) => item.home.start === 'chat');
  assert.deepEqual(chats.map((item) => item.group), chats.map(() => 'chat'), 'chat templates are the Chat group');
  assert.equal(template('rika-chat').ask, 'What do you want to do?');
  assert.equal(template('learn-chat').ask, 'What do you want to learn?');
  for (const item of chats) {
    assert.ok(item.home.panel, `${item.id} hides the panel it opens on`);
    assert.match(item.ask, /^[A-Z][^?]{4,40}\?$/, `${item.id} asks one short question`);
    assert.ok(item.prompts.length >= 3 && item.prompts.length <= 4, `${item.id} offers 3 or 4 prompts`);
    for (const prompt of item.prompts) assert.ok(prompt.split(/\s+/).length <= 6, `${item.id}: "${prompt}" is long`);
    // The cards look (D) draws each prompt with one muted line of what it does.
    assert.equal(item.hints?.length, item.prompts.length, `${item.id} has a line for each prompt`);
    for (const hint of item.hints) {
      const words = hint.split(/\s+/).length;
      assert.ok(words >= 3 && words <= 8, `${item.id}: "${hint}" is ${words} words`);
      assert.doesNotMatch(hint, /[!→]|\.\s*$/, `${item.id}: "${hint}" is a fragment`);
    }
    assert.ok(CHAT_LOOKS.includes(item.home.chat_look ?? 'centred'), `${item.id}'s look`);
  }
  for (const item of TEMPLATES.filter((entry) => entry.home.start === 'widgets')) assert.deepEqual([item.ask, item.prompts, item.hints], [undefined, [], undefined], `${item.id} is not a chat start`);
  // Every look is shown by at least one chat template, so the library demonstrates them.
  assert.deepEqual([...new Set(chats.map((item) => item.home.chat_look ?? 'centred'))].sort(), [...CHAT_LOOKS].sort());
});

test('template colours use the theme\'s tones on widgets the template places', () => {
  const ids = TONES.map((tone) => tone.id);
  assert.ok(TEMPLATES.filter((item) => item.home.tones.length).length >= 6, 'few colour-coded templates');
  for (const item of TEMPLATES) {
    const placed = item.home.columns.flat();
    for (const entry of item.home.tones) {
      const [widget, tone] = entry.split(':');
      assert.ok(placed.includes(widget) && ids.includes(tone), `${item.id}: ${entry}`);
    }
  }
});

test('a chat start asks its own template\'s question; any other saved template asks what you want to do', () => {
  assert.deepEqual(chatStart('learn-chat'), { ask: 'What do you want to learn?', prompts: template('learn-chat').prompts, hints: template('learn-chat').hints });
  for (const saved of ['', 'planner', 'from-a-newer-rika']) assert.deepEqual(chatStart(saved), { ask: 'What do you want to do?', prompts: template('rika-chat').prompts, hints: template('rika-chat').hints });
});

test('a chat start\'s look, what follows the first message and the way to the widgets: known values, unknown ones are the first', () => {
  assert.deepEqual(CHAT_LOOKS, ['centred', 'composer', 'rail', 'cards', 'command']);
  assert.deepEqual(CHAT_AFTER, ['stay', 'widgets', 'rail']);
  assert.deepEqual(CHAT_WIDGETS, ['button', 'below', 'key']);
  for (const [key, values] of [['chat_look', CHAT_LOOKS], ['chat_after', CHAT_AFTER], ['chat_widgets', CHAT_WIDGETS]]) {
    assert.deepEqual([home[key].enum, home[key].default, DEFAULT_BUILD.ui.home[key]], [values, values[0], values[0]], `${key} in the schema and the defaults`);
  }
  assert.deepEqual(chatChoices({ chat_look: 'cards', chat_after: 'rail', chat_widgets: 'key' }), { look: 'cards', after: 'rail', widgets: 'key' });
  assert.deepEqual(chatChoices({ chat_look: 'hologram', chat_after: 7 }), { look: 'centred', after: 'stay', widgets: 'button' });
  assert.deepEqual(chatChoices({}), { look: 'centred', after: 'stay', widgets: 'button' });
});

test('the schema keeps a floating Rika\'s place and accepts every side', () => {
  assert.deepEqual(home.rika_side.enum, [...RIKA_SIDES]);
  assert.deepEqual([home.rika_float.default, DEFAULT_BUILD.ui.home.rika_float], ['', '']);
  const place = new RegExp(home.rika_float.pattern);
  for (const good of ['', '120,64,420,560', '0,0,280,240']) assert.match(good, place);
  // The Rust reader's patterns have no alternation: the schema keeps out anything but digits and commas, and the
  // reader (home/layout.ts floatBox) takes any other shape as no place at all.
  for (const bad of ['a,b,c,d', '-1,0,400,500', '99999,99999,99999,99999,1']) assert.doesNotMatch(bad, place);
  assert.ok(!/[|()]/.test(home.rika_float.pattern), 'a pattern the Rust reader compiles');
});

test('library widgets wait until they are added: they never join home by themselves, and are not written as hidden', () => {
  assert.deepEqual(resolveHome({ columns: [['note']], hidden: [] }, ['workspace', 'applyai', 'terminal']).flat().filter((id) => ['goals', 'week', 'cards', 'pipeline', 'clock'].includes(id)), []);
  assert.deepEqual(resolveHome({ columns: [['goals', 'clock'], ['pipeline']], hidden: [] }, []), [['goals', 'clock']], 'core widgets draw with every module off; Applications needs ApplyAI');
  assert.deepEqual(spareWidgets([['agenda']], []).map((widget) => widget.id), ['goals', 'clock']);
  assert.deepEqual(savedHome([['agenda', 'goals']], { columns: [], hidden: [] }, ['workspace']).hidden, ['note', 'focus', 'next']);
});

test('the question\'s answers preselect their templates\' modules, each once', () => {
  assert.deepEqual(wantedModules([]), []);
  assert.deepEqual(wantedModules(['student']), ['workspace', 'math']);
  assert.deepEqual(wantedModules(['job-search']), ['applyai', 'workspace']);
  assert.deepEqual(wantedModules(['builder']), ['terminal', 'workspace', 'brain']);
  assert.deepEqual(wantedModules(['minimal']), ['workspace']);
  assert.deepEqual(wantedModules(['student', 'builder']), ['workspace', 'math', 'terminal', 'brain']);
});

test('the build schema accepts every template\'s arrangement and defaults to today\'s home', () => {
  assert.deepEqual(home.columns.default, DEFAULT_BUILD.ui.home.columns);
  assert.deepEqual([home.hidden.default, home.template_offered.default], [DEFAULT_BUILD.ui.home.hidden, DEFAULT_BUILD.ui.home.template_offered]);
  assert.deepEqual([home.start.enum, home.start.default, DEFAULT_BUILD.ui.home.start], [HOME_STARTS, 'widgets', 'widgets'], 'home starts on its widgets');
  assert.deepEqual([home.template.default, DEFAULT_BUILD.ui.home.template], ['', ''], 'no template until one is used');
  const templateId = new RegExp(home.template.pattern);
  for (const item of TEMPLATES) assert.match(item.id, templateId);
  const tone = new RegExp(home.tones.items.pattern);
  const id = new RegExp(home.columns.items.items.pattern);
  for (const widget of widgets) assert.match(widget, id);
  for (const item of TEMPLATES) {
    const { ui: { home: saved } } = arrangement(item);
    assert.ok(saved.columns.length <= home.columns.maxItems);
    assert.ok(saved.hidden.length <= home.hidden.maxItems);
    assert.ok(home.rika_side.enum.includes(saved.rika_side) && home.start.enum.includes(saved.start));
    assert.ok(saved.rika >= home.rika.minimum && saved.rika <= home.rika.maximum);
    for (const entry of saved.tones) assert.match(entry, tone);
    assert.deepEqual(Object.keys(saved).filter((key) => !(key in home)), [], `${item.id} writes a key the schema refuses`);
  }
  assert.deepEqual(resolveHome(DEFAULT_BUILD.ui.home, ['workspace', 'terminal']), [['agenda', 'note', 'focus'], ['next', 'agents', 'session']]);
});

test('home draws only widgets whose module is on, keeps the saved order and adds what the file does not place', () => {
  const saved = { columns: [['next', 'note'], ['agenda']], hidden: ['agents', 'focus', 'session'] };
  assert.deepEqual(resolveHome(saved, ['workspace', 'terminal']), [['next', 'note'], ['agenda']]);
  // Up next also lists job reminders: ApplyAI alone still draws it; the notes widgets go.
  assert.deepEqual(resolveHome(saved, ['applyai']), [['next']]);
  assert.deepEqual(resolveHome(saved, []), []);
  // An id from a newer rika! stays in the file and is not drawn.
  assert.deepEqual(resolveHome({ columns: [['whiteboard', 'agenda']], hidden: [] }, ['workspace']), [['agenda', 'note', 'focus'], ['next']]);
  // A widget neither placed nor hidden joins its usual column.
  assert.deepEqual(resolveHome({ columns: [['note']], hidden: [] }, ['workspace', 'terminal']), [['note', 'agenda', 'focus'], ['next', 'agents', 'session']]);
  assert.deepEqual(resolveHome({ columns: [['note'], ['agenda']], hidden: ['next', 'agents', 'focus', 'session'] }, ['workspace', 'terminal']), [['note'], ['agenda']]);
  // An arrangement saved before the Agent session widget existed gets it in its usual column.
  assert.deepEqual(resolveHome({ columns: [['note'], ['agenda']], hidden: ['next', 'agents', 'focus'] }, ['workspace', 'terminal']), [['note'], ['agenda', 'session']]);
  // Hidden wins over a stale placement.
  assert.deepEqual(resolveHome({ columns: [['agenda', 'note', 'next']], hidden: ['next', 'agents', 'focus'] }, ['workspace']), [['agenda', 'note']]);
});

test('edit mode moves a widget within and across columns, and Done saves what is on and what is off', () => {
  const start = [['agenda', 'note'], ['next']];
  assert.deepEqual(placeWidget(start, 'note', 0, 'agenda'), [['note', 'agenda'], ['next']]);
  assert.deepEqual(placeWidget(start, 'agenda', 0), [['note', 'agenda'], ['next']]);
  assert.deepEqual(placeWidget(start, 'note', 1, 'next'), [['agenda'], ['note', 'next']]);
  // One past the last column starts a new one, up to two; past that it lands in the second.
  assert.deepEqual(placeWidget([['agenda', 'note']], 'note', 1), [['agenda'], ['note']]);
  assert.deepEqual(placeWidget(start, 'note', 2), [['agenda'], ['next', 'note']]);
  // Dropping a widget on itself leaves it where it is; a new widget is simply added.
  assert.deepEqual(placeWidget(start, 'note', 0, 'note'), start);
  assert.deepEqual(placeWidget(start, 'focus', 1), [['agenda', 'note'], ['next', 'focus']]);
  assert.deepEqual(spareWidgets(start, ['workspace', 'terminal']).map((widget) => widget.id), ['focus', 'agents', 'session', 'goals', 'week', 'cards', 'clock']);
  assert.deepEqual(spareWidgets(start, ['workspace']).map((widget) => widget.id), ['focus', 'goals', 'week', 'cards', 'clock']);
  // Emptied columns go; a drawable widget left off is hidden; one whose module is off is neither,
  // so it shows when its module comes on. What was hidden and is now placed is no longer hidden.
  assert.deepEqual(savedHome([[], ['next', 'focus'], ['agenda']], { columns: [], hidden: ['focus', 'old'] }, ['workspace']),
    { columns: [['next', 'focus'], ['agenda']], hidden: ['old', 'note'] });
});

test('Rika offers the template that fits what is on; job records tip a tie', () => {
  assert.equal(suggestTemplate({ enabled: ['workspace', 'math'] }).id, 'student');
  assert.equal(suggestTemplate({ enabled: ['applyai', 'workspace'] }).id, 'job-search');
  assert.equal(suggestTemplate({ enabled: ['workspace', 'terminal', 'brain'] }).id, 'builder');
  assert.equal(suggestTemplate({ enabled: ['workspace'] }).id, 'minimal');
  assert.equal(suggestTemplate({ enabled: [] }).id, 'minimal');
  const everything = ['applyai', 'workspace', 'math', 'learnharness', 'terminal', 'voice'];
  assert.equal(suggestTemplate({ enabled: everything, counts: { jobs: 0, applications: 0 } }).id, 'student');
  assert.equal(suggestTemplate({ enabled: everything, counts: { jobs: 37, applications: 39 } }).id, 'job-search');
  // Records do not count while ApplyAI is off.
  assert.equal(suggestTemplate({ enabled: ['workspace', 'math'], counts: { jobs: 37, applications: 39 } }).id, 'student');
});

test('the offer is one or two short sentences', () => {
  assert.equal(suggestionLine(template('student'), { enabled: ['workspace', 'math'] }), 'The Student layout puts Up next, Focus and Quick note first.');
  assert.equal(suggestionLine(template('job-search'), { enabled: ['applyai', 'workspace'], counts: { jobs: 37, applications: 39 } }),
    'You have 39 applications and 37 jobs. The Career layout puts Today and Up next first.');
  assert.equal(suggestionLine(template('job-search'), { enabled: ['applyai', 'workspace'], counts: { jobs: 1, applications: 1 } }),
    'You have 1 application and 1 job. The Career layout puts Today and Up next first.');
  assert.equal(suggestionLine(template('job-search'), { enabled: ['workspace'], counts: { jobs: 37, applications: 39 } }),
    'The Career layout puts Today and Up next first.');
  assert.equal(suggestionLine(template('minimal'), { enabled: [] }), 'The Minimal layout puts Today and Quick note first.');
});

test('applying a template arranges home, places Rika, sets the start and colours, and marks the offer made; it never touches modules', () => {
  for (const item of TEMPLATES) {
    const patch = arrangement(item);
    assert.deepEqual(Object.keys(patch), ['ui']);
    assert.deepEqual(Object.keys(patch.ui), ['home']);
    assert.deepEqual(patch.ui.home, {
      columns: item.home.columns, hidden: item.home.panel ? item.home.hidden : [...item.home.hidden, 'rika'], widths: [1, 1], heights: [], spans: [],
      rika: item.home.rika, rika_side: item.home.rika_side, start: item.home.start, chat_look: item.home.chat_look ?? 'centred', tones: item.home.tones, template: item.id, template_offered: true,
    });
    assert.notEqual(patch.ui.home.columns, item.home.columns, 'the patch shares the template\'s arrays');
    assert.notEqual(patch.ui.home.tones, item.home.tones, 'the patch shares the template\'s arrays');
    const build = deepMerge(DEFAULT_BUILD, patch);
    assert.deepEqual(build.modules, DEFAULT_BUILD.modules);
    assert.equal(build.ui.home.look, DEFAULT_BUILD.ui.home.look);
    // With its own modules on, home shows exactly the template's columns.
    assert.deepEqual(resolveHome(build.ui.home, item.modules), item.home.columns);
  }
  // Minimal on a workspace with everything on still shows only its two widgets.
  assert.deepEqual(resolveHome(deepMerge(DEFAULT_BUILD, arrangement(template('minimal'))).ui.home, ['applyai', 'workspace', 'terminal']), [['agenda', 'note']]);
  // A template applied over a hand-sized home starts its own sizes again.
  const sized = deepMerge(DEFAULT_BUILD, { ui: { home: { widths: [1.3, 0.7], heights: ['note:320'], rika: 0.4, tones: ['note:c2'] } } });
  const after = deepMerge(sized, arrangement(template('planner'))).ui.home;
  assert.deepEqual([after.widths, after.heights, after.rika, after.tones], [[1, 1], [], template('planner').home.rika, template('planner').home.tones]);
});

test('each module a template lacks is offered by name', () => {
  assert.deepEqual(missingModules(template('builder'), ['workspace']), ['terminal', 'brain']);
  assert.deepEqual(missingModules(template('student'), ['workspace', 'math', 'voice']), []);
  assert.equal(missingLine([]), '');
  assert.equal(missingLine(['Math']), 'It also uses Math, which is off.');
  assert.equal(missingLine(['Terminal', 'Brain']), 'It also uses Terminal and Brain, which are off.');
  assert.equal(missingLine(['ApplyAI', 'Terminal', 'Brain']), 'It also uses ApplyAI, Terminal and Brain, which are off.');
});

test('a splitter shares the room in steps, within limits, and bad saved shares fall back to even', () => {
  assert.deepEqual(splitWidths(0.5), [1, 1]);
  assert.deepEqual(splitWidths(0.62), [1.25, 0.75]);
  // The ends: no column goes under 0.6 of an even share.
  assert.deepEqual(splitWidths(0.05), [0.6, 1.4]);
  assert.deepEqual(splitWidths(0.99), [1.4, 0.6]);
  assert.deepEqual(columnShares([1.25, 0.75], 2), [1.25, 0.75]);
  assert.deepEqual(columnShares([1.25], 2), [1.25, 1]);
  assert.deepEqual(columnShares([9, -1, 'wide'], 3), [1, 1, 1]);
  assert.equal(rikaShare(0.337), 0.34);
  assert.equal(rikaShare(0.05), 0.2);
  assert.equal(rikaShare(0.9), 0.45);
  assert.deepEqual([home.widths.default, home.rika.default], [DEFAULT_BUILD.ui.home.widths, DEFAULT_BUILD.ui.home.rika]);
});
