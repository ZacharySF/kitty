// Resumes: what the page reads out of a resume's own answer (resume/parts.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { brief, closestRole, count, difference, flipped, freshName, homeOf, layBoard, piles, printed, rich, sameOrder, sourceCaret, split, titleAt, trouble, unprinted } from '../src/lib/resume/parts.ts';

const line = (id, name, on = true, key = null) => ({ at: [id, name, 'text'], whole: [id, name], name, on, also: [], text: name, from: [], key, facts: [], ideas: [] });
const entry = (id, block, lines, key = 's0.e0') => ({ at: [id, 'sections', 0, 'entries', 0], block, title: block, chosen: [id, 'chosen', block], bullets: [], lines, roles: [], key });
const section = (id, title, entries = [], extra = {}) => ({ at: [id, 'sections', 0], title, shared: false, entries_at: [id, title, 'entries'], entries, groups: [], items: [], text: null, key: 's0', ...extra });
const doc = (id, sections) => ({ id, title: id, sections });

test('text shows as it prints, and a click on it lands on the same letter of the source', () => {
  assert.deepEqual(rich('Built **a board** in *C* for [the lab](https://x.org)'), [
    { text: 'Built ' }, { text: 'a board', as: 'b' }, { text: ' in ' }, { text: 'C', as: 'i' }, { text: ' for ' }, { text: 'the lab', as: 'u' }]);
  assert.deepEqual(rich('5 * 3 and a**b'), [{ text: '5 * 3 and a**b' }]);
  assert.equal('Built **a board**'.slice(sourceCaret('Built **a board**', 9)), 'oard**');
  assert.equal(sourceCaret('abc', 99), 3);
});

test('lists split at their commas, except inside brackets', () => {
  assert.deepEqual(split('C, STM32 (HAL, LL), , KiCad '), ['C', 'STM32 (HAL, LL)', 'KiCad']);
});

test('only what is printed has a place on the page', () => {
  const made = doc('a', [section('a', 'Projects', [entry('a', 'probe', [line('a', 'one', true, 's0.e0.b0'), line('a', 'two', false)])], { groups: [{ at: ['g'], label: 'L', items: [], key: 's0.g0' }] })]);
  assert.deepEqual(printed(made).map((part) => [part.kind, part.key]), [['head', 's0.e0'], ['line', 's0.e0.b0'], ['group', 's0.g0']]);
});

test('a finding says its point first', () => {
  for (const message of ["'Rust' is not in your facts about pack. If you worked it out from them, add the working there", "'Rust' has no evidence in your facts; add it there if it is true, or drop it"]) assert.equal(brief({ message }), "'Rust' is not in your facts");
  assert.equal(brief({ message: 'starts with a weak verb; say what you did' }), 'Starts with a weak verb');
  assert.deepEqual([undefined, { problem: 'x' }, { fits: false, over: 2 }, { fits: true, room: 5 }, { fits: true, room: 2 }].map(trouble), ['', 'broken', '2 over', '5 free', '']);
  assert.equal(count(1, 'line'), '1 line');
  assert.deepEqual(difference('Built a board', 'Built a sensor board'), [{ word: 'Built', fresh: false }, { word: 'a', fresh: false }, { word: 'sensor', fresh: true }, { word: 'board', fresh: false }]);
});

test('what a job asks for is sorted by what there is to do about it', () => {
  const found = piles([{ text: 'C and Rust', terms: [{ name: 'C', state: 'shown', where: 'Built it in C' }, { name: 'Rust', state: 'gap', where: '' }] }, { text: 'A degree', terms: [{ name: 'Degree', state: 'read', where: '' }] }]);
  assert.deepEqual(found.shown, [{ name: 'C', state: 'shown', where: 'Built it in C', asked: 'C and Rust' }]);
  assert.deepEqual(found.missing.map((term) => term.name), ['Rust']);
  const listed = piles([{ text: '', terms: ['Git', 'Linux'].map((name, i) => ({ name, state: 'listed', where: '', gain: i / 100 })) }]).listed;
  assert.deepEqual(listed.map((term) => term.name), ['Linux', 'Git'], 'what adds most comes first');
  const roles = ['AI Engineer Intern', 'Software Engineer (general) Intern', 'Embedded Software Engineer Intern'];
  assert.equal(closestRole('Embedded Systems', roles), 'Embedded Software Engineer Intern');
  assert.equal(closestRole('Something Else', roles), 'Software Engineer (general) Intern');
  assert.equal(closestRole('Something Else', []), undefined);
});

test('a fact belongs to the project whose lines rest on its neighbours', () => {
  const probe = entry('a', 'probe', [{ ...line('a', 'one'), from: ['gauge.sensor'] }], 's0.e0');
  const clock = { ...entry('a', 'clock', [line('a', 'tick')], 's0.e1'), spare: [{ id: 'clock.sleep', text: '' }] };
  const page = doc('a', [section('a', 'Projects', [probe, clock])]);
  assert.deepEqual(['gauge.radio', 'clock', 'kernel.driver'].map((fact) => homeOf(page, fact)), ['s0.e0', 's0.e1', null]);
  assert.deepEqual(['s0.e1', 's0.e1.b0', 's0.g0', 'contact'].map((key) => titleAt(page, key)), ['clock', 'clock', 'Projects', undefined]);
});

test('a line is printed in one more resume, or in one fewer', () => {
  const board = layBoard([
    doc('a', [section('a', 'Work', [entry('a', 'shop', [line('a', 'till')])]), section('a', 'Projects', [entry('a', 'probe', [line('a', 'one'), line('a', 'two', false)]), entry('a', 'clock', [line('a', 'tick')])])]),
    doc('b', [section('b', 'Projects', [entry('b', 'clock', [line('b', 'tick')])])]),
    doc('c', [section('c', 'Projects', [], { shared: true })]),
  ]);
  assert.deepEqual(board.blocks.map((block) => block.name), ['probe', 'clock', 'shop']);
  assert.deepEqual(flipped(board, 'a', 'probe', 'two', true), { do: 'set', at: ['a', 'chosen', 'probe'], value: ['one', 'two'] });
  assert.deepEqual(flipped(board, 'b', 'probe', 'one', true), { do: 'insert', at: ['b', 'Projects', 'entries'], index: 1, value: { use: 'probe', lines: ['one'] } });
  assert.equal(flipped(board, 'a', 'probe', 'one', false).do, 'remove');
  assert.match(flipped(board, 'b', 'clock', 'tick', false), /at least one/);
  assert.match(flipped(board, 'c', 'probe', 'one', true), /no projects section/);
});

test('a section is offered the shared projects or jobs of its own kind that are not on the page', () => {
  const projects = section('a', 'Projects', [entry('a', 'probe', [line('a', 'one')])]), work = section('a', 'Experience', [entry('a', 'shop', [line('a', 'till')])]);
  const made = { ...doc('a', [projects, work]), blocks: [['probe', 'Projects'], ['clock', 'Selected projects'], ['shop', 'Work'], ['lab', 'Work experience'], ['loose', '']].map(([name, where]) => ({ name, title: name, section: where })) };
  assert.deepEqual([projects, work].map((one) => unprinted(made, one).map((block) => block.name)), [['clock'], ['lab']]);
});

test('one resume can take over the order of another; what only it has keeps its place', () => {
  const like = doc('a', ['Education', 'Skills', 'Projects', 'Work'].map((title) => section('a', title)));
  const other = doc('b', ['Summary', 'education', 'Work', 'Projects', 'Skills'].map((title) => section('b', title)));
  const now = other.sections.map((one) => one.title);
  for (const step of sameOrder(like, other)) {
    assert.deepEqual([step.do, step.at], ['move', ['b', 'sections']]);
    now.splice(step.to, 0, ...now.splice(step.from, 1));
  }
  assert.deepEqual(now, ['Summary', 'education', 'Skills', 'Projects', 'Work']);
  assert.deepEqual(sameOrder(like, like), []);
});

test('a new shared line gets a name of its own', () => {
  assert.equal(freshName([line('a', 'line_1'), line('a', 'board')]), 'line_2');
});
