// Resumes: the score of kalebtkim/internships on a page as rika! has it (resume/score.ts).
// fixtures/resumePages.json has three pages of invented people. Their numbers were made by that project's own code from
// the PDFs, read with pdf.js as its site does: `fit` is [fit, low, high, requirements, visibility, relevance, clarity] by
// role, and `told` what the site says beside it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { feedback } from '../src/lib/resume/feedback.ts';
import { load, Reading } from '../src/lib/resume/kit.ts';
import { browse, fitPosting, fitRole, quality, rolesByFit, rolesNamed, startingRole } from '../src/lib/resume/score.ts';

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
      [value, low, high, ...bars.slice(0, 4).map((bar) => bar.share)].forEach((share, i) =>
        assert.ok(share === numbers[i] || Math.abs(share - numbers[i]) < 0.01, `${page.name}, ${role}, number ${i}: ${share}, not ${numbers[i]}`));
    }
  }
});

test('a page is told what its site tells it: the skim, the advice, the work and the degree', () => {
  // Its page takes the words from the PDF, rika! from the drawing the PDF is made of: a fixation can land on the next line.
  const close = (a, b, what) => assert.ok(Math.abs(a - b) < 0.03, `${what}: ${a}, not ${b}`);
  for (const page of pages) {
    for (const [role, told] of Object.entries(page.told)) {
      const what = `${page.name}, ${role}`;
      const fit = fitRole(read(page), role);
      [fit.skim.quick, fit.skim.usual, fit.skim.long].forEach((share, i) => close(share, told.skim[i], `${what}, skim ${i}`));
      close(fit.onPage, told.found[0], `${what}, on the page`);
      close(fit.inLines, told.found[1], `${what}, in lines`);
      const kinds = fit.todo.map((one) => /^(?:Show|Move) (.+?) (?:in|from) /.exec(one.title)?.[1] ?? 'other');
      assert.deepEqual(kinds, told.first.map((one) => (['work', 'habit', 'check', 'gpa', 'degree'].includes(one) ? 'other' : one)), what);
      assert.deepEqual(fit.work.map((one) => one.about), told.work, what);
      assert.equal(fit.degree.fits, told.degree, what);
      const his = told.brief.map((line) => line.replace(/ Showing the top.*$/, '').replaceAll('bullet', 'line'));
      assert.deepEqual(fit.brief.map((line) => line.replace(/ Showing .*$/, '')), his, what);
    }
  }
});

test('the first things to do are what the facts prove or a list names, each with where to do it', () => {
  const { todo, brief, value } = fitRole(read(student), 'embedded', KNOWN);
  const skills = todo.filter((one) => / a line$/.test(one.title));
  assert.ok(skills.length >= 2 && skills.every((one) => one.key && one.gain > 0), JSON.stringify(skills));
  assert.ok(!todo.some((one) => /Debugging/.test(one.title)), 'nothing in the facts says so');
  assert.match(todo.find((one) => /Linux/.test(one.title)).why, /^Only in your skills list\. Kernel Module: Wrote a Linux device driver$/);
  const last = brief.find((line) => line.includes('Showing'));
  const [, from, to] = /takes the fit from (\d+)% to about (\d+)%\.$/.exec(last);
  assert.ok(Number(from) === Math.round(value * 100) && Number(to) > Number(from), last);
});

test('what a role asks for is sorted by where it stands, with how many postings name it', () => {
  const { lines, postings } = fitRole(read(student), 'embedded', KNOWN);
  assert.ok(postings > 100);
  assert.ok(lines.flatMap((line) => line.terms).filter((term) => term.state === 'shown').every((term) => term.seen >= 0 && term.seen <= 1), 'how many recruiters notice it');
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
  for (const term of found.values()) if (term.state === 'gap') assert.deepEqual([term.gain, term.key], [undefined, undefined], term.name);
  assert.equal(found.get('Python').key, 's1.e1.b1', 'the line that shows it');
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
  assert.match(fit.bars[2].why, /^Little about this role: Cashier(?:\.|$)/);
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
  assert.equal(fitPosting(read(student), lines, { title: 'Buoy Intern', company: 'Harbor Labs' }, KNOWN)?.bars[0].name, 'Requirements');
});

test('a skill the posting does not really ask for can be taken out', () => {
  const job = { title: 'Firmware Engineering Intern', company: 'Example Buoys' };
  const all = fitPosting(read(student), POSTING, job, KNOWN);
  assert.ok(all.asks.required.includes('Git') && all.asks.preferred.includes('Python'), JSON.stringify(all.asks));
  const less = fitPosting(read(student), POSTING, job, KNOWN, ['Git']);
  assert.ok(!less.asks.required.includes('Git') && !terms(less.lines).has('Git'));
  assert.ok(less.value > all.value, 'it was only in a list');
});

test('a posting that names no skill has no score', () => {
  assert.equal(fitPosting(read(student), [{ want: 'must', text: 'A friendly attitude', terms: [] }], { title: 'Barista', company: 'Cafe' }), null);
});

test('roles are found as they are typed, internships apart from full-time jobs, each with its field', () => {
  const [first] = rolesNamed(kit, 'embedded', 'intern');
  assert.deepEqual([first.id, first.field.length > 0], ['embedded', true]);
  assert.ok(rolesNamed(kit, 'x', 'intern').length <= 8);
  const [job] = rolesNamed(kit, 'embedded', 'job');
  assert.notEqual(job.id, 'embedded');
  assert.equal(kit.LISTED_ROLES[job.id].level, 'job');
});

test('every role is there to browse, once, under its field', () => {
  for (const level of ['intern', 'job']) {
    const found = browse(kit, level).flatMap((field) => field.kinds.flatMap((kind) => kind.roles.map((role) => role.id)));
    assert.deepEqual([...found].sort(), Object.keys(kit.LISTED_ROLES).filter((id) => kit.LISTED_ROLES[id].level === level).sort());
  }
});

test('the roles a page fits best come first', async () => {
  const all = await rolesByFit(read(student), 'intern', () => true);
  assert.equal(all.length, Object.values(kit.LISTED_ROLES).filter((role) => role.level === 'intern').length);
  assert.deepEqual(all.map((role) => role.value), all.map((role) => role.value).sort((a, b) => b - a));
  assert.ok(all.slice(0, 5).some((role) => /embedded|firmware|hardware|electronics/i.test(role.name)), all.slice(0, 5).map((role) => role.name).join(', '));
  assert.deepEqual(await rolesByFit(read(student), 'intern', () => false), []);
});

test('a resume starts with the role it is called after, else with one that shares a word with it, else with the one it fits best', async () => {
  const start = async (title) => (await startingRole(read(student), title, () => true)).name;
  for (const [title, role] of [['Embedded Hardware', 'Embedded software'], ['Chip Design Verification', 'Design verification'], ['GPU Computer Architecture', 'Silicon and RTL design'], ['Quant Developer FPGA', 'FPGA engineer'],
    ['Quant Trading Research', 'Quant'], ['AI Machine Learning', 'Machine learning engineer'], ['Software Engineering', 'Software engineer'], ['Systems Infrastructure', 'Platform or infrastructure engineer']]) assert.equal(await start(title), role, title);
  assert.match(await start('Product things'), /product/i);
  const [best] = await rolesByFit(read(student), 'intern', () => true);
  assert.equal(await start('Resume'), best.name);
  assert.equal(await startingRole(read(student), 'Resume', () => false), undefined, 'something else came first');
});

test('a role says what the work is, and what its postings name beside skills', () => {
  const fit = fitRole(read(student), 'embedded', KNOWN);
  assert.ok(fit.involves.tasks.length > 1 && fit.involves.jobs.length > 0);
  assert.match(fit.from, /^\d[\d,]* internship postings, \w+ 20\d\d$/);
  assert.match(fit.degree.said, /^Your degree is one they name: .+\. Most named: .+ \d+%/);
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
  assert.ok(good.good.includes('Education is above your work'), good.good.join('; '));
});

test('relevance names the work that is not about the role, and what is only partly about it', () => {
  const why = (role) => { const fit = fitRole(read(student), role, KNOWN); return [fit.bars.find((bar) => bar.name === 'Relevance').why, fit.work]; };
  for (const role of ['embedded', 'software', 'analyst', 'mechatronics']) {
    const [said, work] = why(role);
    const about = (...kinds) => work.filter((one) => kinds.includes(one.about)).map((one) => one.name);
    const [little, partly] = [about('no', 'unsaid'), about('partly')];
    assert.equal(said, [little.length && `Little about this role: ${little.join('; ')}`, partly.length && `Partly: ${partly.join('; ')}`].filter(Boolean).join('. ') || 'All of your jobs and projects are about it', role);
  }
});

test('the feedback says what the page shows: in short, what to do first, then everything by kind', () => {
  const reading = read(student);
  const fit = fitRole(reading, 'embedded', KNOWN);
  const built = quality(reading);
  const found = [{ rule: 'x', level: 'warn', where: 'Projects › Clock', message: 'starts with a weak verb; say what you did', key: 's1.e1.b0' }, { rule: 'y', level: 'info', where: 'Whole page', message: 'fine', key: null }, { rule: 'z', level: 'warn', where: 'bullets', message: '4 bullets open with \'built\'', key: null }];
  const told = feedback({ heading: 'Embedded software', said: fit.from, fit, built, lines: fit.lines, eligibility: [], found, first: fit.todo, heat: [] });
  assert.deepEqual(told.brief, fit.brief);
  assert.deepEqual(told.scores.map((one) => one.name), ['Fit', 'Quality']);
  assert.deepEqual(told.todo.map((part) => part.title), ['Do these first', 'Your work', 'Worth a look']);
  for (const one of built.findings) assert.equal(one.key === null, one.where === 'Whole page', one.message);
  const [first, work, fix] = told.todo;
  const gain = `+${Math.round(terms(fit.lines).get('C++').gain * 100)}`;
  assert.deepEqual([first.rows[0].name, first.rows[0].gain, first.rows[0].key], ['Show C++ in a line', gain, 's3.g0']);
  assert.ok(work.rows.some((row) => row.name === 'Cashier' && row.key === 's2.e1'));
  assert.deepEqual(fix.rows, [{ name: 'Projects › Clock', text: 'Starts with a weak verb', gain: '', key: 's1.e1.b0' }, { name: 'Whole page', text: "4 bullets open with 'built'", gain: '', key: null }]);
  assert.deepEqual(told.rest.map((part) => part.title), ['Only in a list', 'Missing', 'Shown in a line', 'Your degree', 'Good']);
  assert.ok(told.rest[0].text.startsWith(`C++ ${gain}, `), told.rest[0].text);
  assert.match(told.rest[2].text, /^\S.* \d+%, /);
});
