// Resumes: the score of kalebtkim/internships on a page as rika! has it (resume/score.ts).
// fixtures/resumePages.json has three pages of invented people. Their numbers were made by that project's own code from
// the PDFs, read with pdf.js as its site does: [fit, low, high, requirements, visibility, relevance, clarity] by role.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { feedback } from '../src/lib/resume/feedback.ts';
import { load, Reading } from '../src/lib/resume/kit.ts';
import { bestRoles, fitPosting, fitRole, quality, rolesNamed } from '../src/lib/resume/score.ts';

const kit = await load();
const read = (page) => new Reading(kit, page);
const pages = JSON.parse(readFileSync(new URL('./fixtures/resumePages.json', import.meta.url), 'utf8'));
const [student] = pages;
const KNOWN = {
  facts: [
    { id: 'elsewhere.bus', about: 'Kernel Module', text: 'Moved an I2C driver to a new kernel' },
    { id: 'gauge', about: 'Tide Gauge', text: 'I2C' },
    { id: 'gauge.probe', about: 'Tide Gauge', text: 'Read the I2C bus with a logic analyzer' },
    { id: 'elsewhere.kernel', about: 'Kernel Module', text: 'Wrote a Linux device driver' },
  ],
  home: (fact) => (fact.startsWith('gauge') ? 's1.e0' : null),
  title: (key) => ({ 's2.e1': 'Cashier' })[key],
};
const named = (lines, state) => lines.flatMap((line) => line.terms).filter((term) => term.state === state).map((term) => term.name);

test('a page scores what the same PDF scores on its site', () => {
  for (const page of pages) {
    const reading = read(page);
    assert.ok(Math.abs(quality(reading).value - page.quality) < 0.002, `${page.name}: quality`);
    for (const [role, numbers] of Object.entries(page.fit)) {
      const { value, low, high, bars } = fitRole(reading, role);
      [value, low, high, ...bars.map((bar) => bar.share)].forEach((share, i) =>
        assert.ok(share === numbers[i] || Math.abs(share - numbers[i]) < 0.01, `${page.name}, ${role}, number ${i}: ${share}, not ${numbers[i]}`));
    }
  }
});

test('what a role asks for is sorted by where it stands, with how many postings name it', () => {
  const { lines, postings } = fitRole(read(student), 'embedded', KNOWN);
  assert.ok(postings > 100);
  assert.deepEqual(['shown', 'listed'].map((state) => named(lines, state).includes(state === 'shown' ? 'RTOS' : 'Git')), [true, true]);
  assert.ok(named(lines, 'bank').includes('I2C, SPI or UART') === false, 'SPI is on the page');
  assert.ok(named(lines, 'gap').length > 0);
  const shares = lines.map((line) => line.terms[0].share);
  assert.deepEqual(shares, [...shares].sort((a, b) => b - a));
});

const terms = (lines) => new Map(lines.flatMap((line) => line.terms).map((term) => [term.name, term]));

test('what can be shown says what it adds and opens where to do it; what no fact supports only stands there', () => {
  const { lines, value } = fitRole(read(student), 'embedded', KNOWN);
  const found = terms(lines);
  assert.equal(found.get('C++').key, 's3.g0');
  assert.ok(found.get('C++').gain > found.get('Git').gain && found.get('Git').gain > 0 && value + found.get('C++').gain < 1);
  assert.equal(found.get('Git').key, 's3.g1', 'the row it is listed in, not the GitHub address at the top');
  for (const term of found.values()) if (['gap', 'shown'].includes(term.state)) assert.deepEqual([term.gain, term.key], [undefined, undefined], term.name);
});

test('a missing skill is proved by what was done, rather in a project on the page, and opens that project', () => {
  const page = { ...student, spans: student.spans.map((words) => words.map(([text, ...rest]) => [{ SPI: 'wire', FreeRTOS: 'loops', RTOS: 'loops' }[text] ?? text, ...rest])) };
  const passing = [{ id: 'engine.others', about: 'Engine', text: 'Compared the drivers of Linux and Zephyr' }, { id: 'glasses', about: 'Glasses', text: 'FreeRTOS' }, { id: 'glasses.tasks', about: 'Glasses', text: 'Split the work into FreeRTOS tasks' }];
  const real = terms(fitRole(read(page), 'embedded', { ...KNOWN, facts: passing }).lines).get('RTOS');
  assert.equal(real.where, 'Glasses: Split the work into FreeRTOS tasks', 'where it was a tool, not where its name fell');
  const bus = terms(fitRole(read(page), 'embedded', KNOWN).lines).get('I2C, SPI or UART');
  assert.deepEqual([bus.state, bus.key, bus.where], ['bank', 's1.e0', 'Tide Gauge: Read the I2C bus with a logic analyzer']);
  assert.ok(bus.gain > 0);
});

const POSTING = [
  { want: 'must', text: 'Strong C programming and experience with an RTOS', terms: [{ name: 'C', state: 'shown', where: '' }] },
  { want: 'must', text: 'Git, and a logic analyzer', terms: [{ name: 'Git', state: 'listed', where: '' }, { name: 'Logic analyzer', state: 'bank', where: 'gauge: Tide Gauge' }] },
  { want: 'must', text: 'Pursuing a degree in Computer Engineering or Electrical Engineering', terms: [] },
  { want: 'preferred', text: 'Python or Verilog is a plus', terms: [{ name: 'Python', state: 'shown', where: '' }] },
  { want: 'other', text: 'You will bring up boards and debug I2C with an oscilloscope', terms: [{ name: 'Oscilloscope', state: 'shown', where: '' }] },
  { want: 'other', text: 'Our machine learning platform serves millions', terms: [] },
];

test('a posting is scored by what it requires and prefers, not by how the company describes itself', () => {
  const job = { title: 'Firmware Engineering Intern', company: 'Example Buoys' };
  const fit = fitPosting(read(student), POSTING, job, KNOWN);
  assert.ok(fit.low <= fit.value && fit.value <= fit.high);
  const about = (line) => fitPosting(read(student), POSTING.map((one) => (one.text.startsWith('Our machine') ? { ...one, ...line } : one)), job, KNOWN).value;
  assert.equal(about({ text: 'Our deep learning platform serves millions' }), fit.value);
  assert.ok(about({ text: 'Deep learning with PyTorch', want: 'must' }) < fit.value);
  assert.match(fit.bars[2].why, /^About something else: Cashier$/);
});

test('its lines stay as the server read them, with what each skill to show would add', () => {
  const { lines } = fitPosting(read(student), POSTING, { title: 'Firmware Engineering Intern', company: 'Example Buoys' }, KNOWN);
  assert.deepEqual(lines.map((line) => line.text), POSTING.map((line) => line.text));
  const found = terms(lines);
  assert.ok(found.get('Git').gain > 0);
  assert.equal(found.get('Git').key, 's3.g1');
  const probe = found.get('Logic analyzer');
  assert.deepEqual([probe.key, probe.where], ['s1.e0', 'Tide Gauge: Read the I2C bus with a logic analyzer']);
});

test('a skill that stands alone on its line counts, as the server read it', () => {
  const lines = ['C', 'Rust'].map((name) => ({ want: 'must', text: name, terms: [{ name, state: name === 'C' ? 'shown' : 'gap', where: '' }] }));
  assert.equal(fitPosting(read(student), lines, { title: 'Buoy Intern', company: 'Harbor Labs' }, KNOWN)?.bars[0].name, 'Skills asked for');
});

test('a posting that names no skill has no score', () => {
  assert.equal(fitPosting(read(student), [{ want: 'must', text: 'A friendly attitude', terms: [] }], { title: 'Barista', company: 'Cafe' }), null);
});

test('roles are found as they are typed, and the ones a page fits best come first', async () => {
  assert.equal(rolesNamed(kit, 'embedded')[0].id, 'embedded');
  assert.ok(rolesNamed(kit, 'x').length <= 5);
  const best = await bestRoles(read(student), () => true);
  assert.equal(best.length, 5);
  assert.deepEqual(best.map((role) => role.value), best.map((role) => role.value).sort((a, b) => b - a));
  assert.ok(best.some((role) => /embedded|firmware|hardware|electronics/i.test(role.name)), best.map((role) => role.name).join(', '));
});

test('the page itself is judged by what stands on it', () => {
  const words = student.spans[0].filter(([text]) => !/\d/.test(text));
  const good = quality(read(student));
  const bare = quality(read({ ...student, spans: [words] }), (key) => (key.startsWith('s1.') ? 'Tide Gauge' : undefined));
  assert.ok(bare.value < good.value);
  const numbers = bare.findings.find((one) => one.message.startsWith('Put a number in more lines'));
  assert.match(numbers.key, /^s1\.e\d\.b\d$/);
  assert.equal(numbers.where, 'Tide Gauge', 'the first place to do it');
  assert.ok(!good.findings.some((one) => one.message.startsWith('Put a number')));
});

test('the feedback says what the page shows: what to do, the most useful first, then what is wrong', () => {
  const reading = read(student);
  const fit = fitRole(reading, 'embedded', KNOWN);
  const found = [{ rule: 'x', level: 'warn', where: 'Projects › Clock', message: 'starts with a weak verb; say what you did', key: 's1.e1.b0' }, { rule: 'y', level: 'info', where: 'Whole page', message: 'fine', key: null }];
  const told = feedback({ heading: 'Embedded software', said: 'What 137 postings ask for', fit, built: quality(reading), lines: fit.lines, eligibility: [], found });
  assert.deepEqual(told.scores.map((one) => one.name), ['Fit', 'Quality']);
  assert.deepEqual(told.todo.map((part) => part.title), ['Listed, not shown in a line', 'Worth a look']);
  for (const one of quality(reading).findings) assert.equal(one.key === null, one.where === 'Whole page', one.message);
  const [listed, fix] = told.todo;
  assert.deepEqual(listed.rows[0], { name: 'C++', text: '', gain: `+${Math.round(terms(fit.lines).get('C++').gain * 100)}`, key: 's3.g0' });
  assert.deepEqual(fix.rows, [{ name: 'Projects › Clock', text: 'starts with a weak verb', gain: '', key: 's1.e1.b0' }]);
  assert.deepEqual(told.rest.map((part) => part.title), ['Missing', 'Shown in a line']);
  assert.match(told.rest[1].text, /^\S.* \d+%, /);
});
