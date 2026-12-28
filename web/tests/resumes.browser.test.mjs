// The Resumes page against a real kitty-web on a temporary workspace, mounted alone (ResumesHarness.svelte) except where a job opens it: what a person writes there lands in the
// files, whatever is typed is kept, and every change can be undone. The person and every name are invented.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startKitty, startHarness } from './kittyServer.js';
import { routeBuild } from './buildRoutes.mjs';

const COMMON = `# Everything the resumes share
name: Jordan Avery Lee
contact:
  - "Austin, TX"
  - jordan.lee@example.com
bank: ../facts.yaml
save_as: "../Jordan_Lee_{version}_Resume"
layout: {template: house, spacing: 0.3}   # one look for all
shared:
  experience:
    title: Experience
    entries: [{use: lab}]
  lab:
    title: Lab Assistant
    org: Example State University
    start: 2026-01
    end: present
    lines:
      benches: {text: "Prepare **24 benches** before weekly labs", from: [lab.benches]}
      log: {text: "Keep the repair log", from: [lab.log]}
  gauge:
    title: Tide Gauge
    start: 2026-05
    end: 2026-08
    tags: [C, STM32]
    lines:
      sensor: {text: "Built a pressure sensor board", from: [gauge.sensor]}
      radio: {text: "Sent readings over LoRa every ten minutes", from: [gauge.radio]}
      drift: {text: "Cut drift from 9 mm to 2 mm", from: [gauge.drift]}
`;
const FIRST = `base: common.yaml
about: Boats and buoys
sections:
  - title: Projects
    lead: title
    entries:
      - {use: gauge, lines: [sensor, drift]}   # the strongest
      - title: Paper Clock
        tags: [Python]
        bullets:
          - "Drew the time on e-paper"
          - {text: "Slept 59 seconds a minute", from: [clock.sleep]}
  - use: experience
  - title: Skills
    groups:
      - {label: Languages, items: [C, Python]}
`;
const SECOND = `base: common.yaml
sections:
  - title: Skills
    groups:
      - {label: Languages, items: [C, Python]}
  - title: Projects
    entries:
      - {use: gauge}
  - use: experience
`;
const FACTS = `person: Jordan Avery Lee
entries:
  lab:
    what: Lab Assistant, Example State University
    start: 2026-01
    end: present
    facts:
      benches: {fact: "Prepares 24 benches before weekly labs", role: owned, source: roster}
      log: {fact: "Keeps the repair log", role: owned, source: roster}
  gauge:
    what: Tide Gauge
    start: 2026-05
    end: 2026-08
    tools: [C, STM32]
    facts:
      sensor: {fact: "Built a pressure sensor board", role: implemented, source: photos}
      radio: {fact: "Sent readings over LoRa every ten minutes", role: implemented, source: log}
      drift: {fact: "Cut drift from 9 mm to 2 mm", role: implemented, source: log}
  clock:
    what: Paper Clock
    tools: [Python]
    facts:
      sleep: {fact: "Slept 59 seconds a minute", source: log}
`;
const LETTER = 'Devon Lee\ndevon.lee@example.com | (512) 555-0177\n\nEDUCATION\nExample State University\nB.S. in Biology, May 2028\n\nEXPERIENCE\nGreenhouse Aide, Example State University\nJan 2026 - Present\n- Water and log 300 seedlings every morning\n';
const FILES = { 'sources/common.yaml': COMMON, 'sources/first.yaml': FIRST, 'sources/second.yaml': SECOND, 'facts.yaml': FACTS };

const EXAMPLES = fileURLToPath(new URL('../../config', import.meta.url));
let root, home, kitty, server, browser, base;
const path = (name) => join(home, name);
const read = (name) => readFileSync(path(name), 'utf8');
const write = (name, text) => writeFileSync(path(name), text);
const until = async (what, holds) => {
  for (const end = Date.now() + 15_000; Date.now() < end; await new Promise((done) => setTimeout(done, 40))) if (await holds()) return;
  assert.fail(`waited in vain for ${what}`);
};
const inFile = (name, wanted) => until(`${wanted} in ${name}, which reads\n${read(name)}`, () => (wanted instanceof RegExp ? wanted.test(read(name)) : read(name).includes(wanted)));
const same = (...names) => until(`${names} as before`, () => names.every((name) => read(name) === FILES[name]));

before(async () => {
  root = mkdtempSync(join(tmpdir(), 'kitty-resumes-test-'));
  home = join(root, 'resumes');
  mkdirSync(join(root, 'config'));
  // The jobs module needs its config files: the public examples.
  for (const name of readdirSync(EXAMPLES)) if (name.endsWith('.yaml.example')) copyFileSync(join(EXAMPLES, name), join(root, 'config', name.slice(0, -'.example'.length)));
  writeFileSync(join(root, 'config', 'build.json'), JSON.stringify({ schema: 1, modules: ['applyai', 'resume', 'workspace'] }));
  mkdirSync(join(home, 'sources'), { recursive: true });
  for (const [name, text] of Object.entries(FILES)) write(name, text);
  kitty = await startKitty({ root });
  server = await startHarness(kitty.origin);
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
});
after(async () => { await browser?.close(); await server?.close(); await kitty?.stop(); if (root) rmSync(root, { recursive: true, force: true }); });
beforeEach(async () => {
  for (const [name, text] of Object.entries(FILES)) if (!existsSync(path(name)) || read(name) !== text) write(name, text);
  await until('the server to have read them', async () => {
    const { versions } = await kitty.request('/resume');
    return versions.map((one) => one.id).join() === 'first.yaml,second.yaml' && versions.every((one) => !one.problem);
  });
});

/** Opens the page. `slow`: the server's answers to changes come late, as on a busy computer. `setup` gets the context first. */
async function open({ at = 'tests/resumes-harness.html', width = 1568, height = 942, slow = false, resume = 'first', ready = '.sheet img', setup = undefined } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
  await kitty.authorize(context);
  await routeBuild(context);
  await context.addInitScript((id) => { try { localStorage['kitty.resume.last'] ??= JSON.stringify(id); } catch { /* another origin */ } }, `${resume}.yaml`);
  await context.route('**/api/account', (route) => route.request().method() === 'GET'
    ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } }) : route.continue());
  if (slow) await context.route('**/api/resume/do', async (route) => { const answer = await route.fetch(); await new Promise((done) => setTimeout(done, 80)); await route.fulfill({ response: answer }); });
  await setup?.(context);
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await page.goto(new URL(at, base).href);
  await page.locator(ready).first().waitFor({ timeout: 60_000 });
  return { context, page, problems, async close() { await context.close(); assert.deepEqual(problems, []); } };
}
const line = (page, text) => page.locator('.line', { hasText: text });
const entry = (page, name) => page.locator('article.entry', { has: page.locator('h3', { hasText: name }) });
const box = (page) => page.getByRole('textbox', { name: 'The line', exact: true });
/** "Review" stands beside how many findings there are, "Lines" beside "All lines". */
const tab = (page, name) => page.locator('[data-page-tabs]').getByRole('button', { name: typeof name === 'string' ? new RegExp(`^${name}`) : name });

const TEXT = ' and it keeps every letter';
for (const [where, opened, name, file, wanted] of [
  ['a line in the list', (page) => line(page, 'Built a pressure').locator('.say'), 'The line', 'sources/common.yaml', `"Built a pressure sensor board${TEXT}"`],
  ['a line of one resume', (page) => line(page, 'Slept 59').locator('.say'), 'The line', 'sources/first.yaml', `"Slept 59 seconds a minute${TEXT}"`],
  ['a title', (page) => entry(page, 'Tide Gauge').locator('h3 button'), 'Title', 'sources/common.yaml', `title: Tide Gauge${TEXT}\n`],
  ['the tools', (page) => entry(page, 'Tide Gauge').locator('h3 button'), 'Tools', 'sources/common.yaml', `tags: [C, STM32${TEXT}]`],
  ['the name', (page) => page.locator('.top .say'), 'Name', 'sources/common.yaml', `name: Jordan Avery Lee${TEXT}\n`],
  ['a contact', (page) => page.locator('.top .say'), 'Contact 2', 'sources/common.yaml', `jordan.lee@example.com${TEXT}`],
  ['the skills', (page) => page.locator('.group .say'), 'Skills', 'sources/first.yaml', `items: [C, Python${TEXT}]`],
  ['what it is for', (page) => page.locator('.about button'), 'What this resume is for', 'sources/first.yaml', `about: Boats and buoys${TEXT}\n`],
]) {
  test(`typing fast in ${where} loses nothing, and one undo takes it back`, async () => {
    const { page, close } = await open({ slow: true });
    await opened(page).click();
    const field = page.getByRole('textbox', { name, exact: true });
    await field.press('End');
    await page.keyboard.type(TEXT);
    assert.ok((await field.inputValue()).endsWith(TEXT));
    await page.keyboard.press('Enter');
    await inFile(file, wanted);
    await page.keyboard.press('Control+z');
    await same(...Object.keys(FILES));
    await close();
  });
}

test('what is typed while the server is away stays in the box and is written when it is back', async () => {
  const { page, close } = await open();
  let away = true;
  await page.route('**/api/resume/do', (route) => (away ? route.abort() : route.continue()));
  await line(page, 'Built a pressure').locator('.say').click();
  await box(page).press('End');
  await page.keyboard.type(' offline');
  await page.getByText('No answer yet. Your text is kept').waitFor();
  assert.equal(await box(page).inputValue(), 'Built a pressure sensor board offline');
  assert.equal(read('sources/common.yaml'), COMMON);
  away = false;
  await inFile('sources/common.yaml', 'sensor board offline"');
  await until('the warning to go', async () => !(await page.getByText('No answer yet. Your text is kept').count()));
  await close();
});

test('a click on the page writes on the page, and the print follows', async () => {
  const { page, close } = await open({ slow: true });
  const at = await line(page, 'Built a pressure').getAttribute('data-line');
  const spot = page.locator('.sheet .spot');
  const field = page.getByRole('textbox', { name: 'The line, on the page' });
  for (let i = 0; i < await spot.count(); i++) {
    await spot.nth(i).click({ position: { x: 200, y: 4 } });
    if (await field.count() && await field.inputValue() === 'Built a pressure sensor board') break;
  }
  assert.ok(at && await field.inputValue() === 'Built a pressure sensor board', 'a click opens the line that stands there');
  const before = await page.locator('.sheet img').getAttribute('src');
  await field.press('End');
  await page.keyboard.type(TEXT);
  await page.keyboard.press('Escape');
  await inFile('sources/common.yaml', `sensor board${TEXT}"`);
  await until('a new drawing', async () => await page.locator('.sheet img').getAttribute('src') !== before);
  await close();
});

test('ticks, drags and arrow keys change this resume only, and undo goes back step by step', async () => {
  const { page, close } = await open();
  const gauge = entry(page, 'Tide Gauge');
  await gauge.hover();
  await gauge.getByRole('button', { name: '1 unused' }).click();
  await line(page, 'Sent readings').getByRole('checkbox').click();
  await inFile('sources/first.yaml', 'lines: [sensor, drift, radio]');
  const from = await line(page, 'Sent readings').locator('.grip').boundingBox();
  const to = await line(page, 'Built a pressure').boundingBox();
  await page.mouse.move(from.x + 8, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(from.x + 8, to.y + 2, { steps: 5 });
  await page.mouse.up();
  await inFile('sources/first.yaml', 'lines: [radio, sensor, drift]');
  await line(page, 'Sent readings').locator('.say').focus();
  await page.keyboard.press('Alt+ArrowDown');
  await inFile('sources/first.yaml', 'lines: [sensor, radio, drift]');
  for (const wanted of ['[radio, sensor, drift]', '[sensor, drift, radio]', '[sensor, drift]']) {
    await page.keyboard.press('Control+z');
    await inFile('sources/first.yaml', `lines: ${wanted}`);
  }
  await same(...Object.keys(FILES));
  await page.keyboard.press('Control+Shift+z');
  await inFile('sources/first.yaml', 'lines: [sensor, drift, radio]');
  await close();
});

test('the keyboard alone can walk, tick and write', async () => {
  const { page, close } = await open();
  const focused = () => page.evaluate(() => document.activeElement.textContent.trim().slice(0, 13));
  while (await focused() !== 'Built a press') await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  assert.equal(await focused(), 'Cut drift fro');
  await page.keyboard.press(' ');
  await inFile('sources/first.yaml', 'lines: [sensor]');
  await page.keyboard.press('Control+z');
  await same('sources/first.yaml');
  while (await focused() !== 'Built a press') await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await box(page).press('End');
  await page.keyboard.type(' twice');
  await page.keyboard.press('Escape');
  await inFile('sources/common.yaml', 'sensor board twice"');
  await close();
});

test('an undo that changes another resume than the open one says so', async () => {
  const { page, close } = await open();
  await line(page, 'Drew the time').locator('.say').click();
  await box(page).press('End');
  await page.keyboard.type(' twice');
  await page.keyboard.press('Enter');
  await inFile('sources/first.yaml', 'on e-paper twice"');
  await page.getByRole('navigation', { name: 'Resumes' }).getByRole('button', { name: 'second' }).click();
  await until('the other one, open', async () => !(await line(page, 'Drew the time').count()));
  await page.keyboard.press('Control+z');
  await page.getByText('Undone in first').waitFor();
  await same('sources/first.yaml');
  await close();
});

test('a section moves with its grip or Alt and an arrow, and the others can follow', async () => {
  const { page, close } = await open();
  const order = () => page.locator('.sections > section h2').allTextContents();
  assert.deepEqual(await order(), ['Projects', 'Experience', 'Skills']);
  await page.getByRole('button', { name: /^Move Skills/ }).focus();
  await page.keyboard.press('Alt+ArrowUp');
  await until('Skills higher', async () => (await order()).join() === 'Projects,Skills,Experience');
  await page.getByRole('button', { name: /^Move Skills/ }).focus();
  await page.keyboard.press('Alt+ArrowUp');
  await until('Skills first', async () => (await order()).join() === 'Skills,Projects,Experience');
  await page.getByRole('button', { name: /^Move Projects/ }).focus();
  await page.keyboard.press('Alt+ArrowDown');
  await until('Projects last', async () => (await order()).join() === 'Skills,Experience,Projects');
  assert.equal(read('sources/second.yaml'), SECOND);
  await page.getByRole('button', { name: 'Same in the other 1' }).click();
  await until('the other resume to follow', () => read('sources/second.yaml').indexOf('experience') < read('sources/second.yaml').indexOf('title: Projects'));
  await page.keyboard.press('Control+z');
  await same('sources/second.yaml');
  await close();
});

test('a change on disk and a change in another window both show up everywhere', async () => {
  const [one, two] = [await open(), await open({ resume: 'second' })];
  write('sources/common.yaml', COMMON.replace('Built a pressure', 'Built a new pressure'));
  for (const { page } of [one, two]) await line(page, 'Built a new pressure').waitFor();
  await line(two.page, 'Built a new pressure').locator('.say').click();
  await box(two.page).press('End');
  await two.page.keyboard.type(' twice');
  await line(one.page, 'sensor board twice').waitFor();
  await two.close();
  await one.close();
});

test('a number nobody vouched for is flagged until it is confirmed', async () => {
  const { page, close } = await open();
  await line(page, 'Built a pressure').locator('.say').click();
  await box(page).press('End');
  await page.keyboard.type(' with 77 layers');
  const opened = page.locator('.line.open');
  await opened.getByText("'77' is not in your facts").waitFor();
  await opened.getByRole('button', { name: 'It is true' }).click();
  await opened.getByRole('button', { name: 'I built it' }).click();
  await inFile('facts.yaml', /said_1: \{fact: "Built a pressure sensor board with 77 layers", role: implemented, source: "said /);
  await until('no flag', async () => !(await opened.locator('.problems').count()));
  await close();
});

for (const [how, leave] of Object.entries({
  'a click elsewhere': (page) => page.locator('.work h2', { hasText: 'Skills' }).click(),
  'another line': (page) => line(page, 'Slept 59').locator('.say').click(),
  'another tab': (page) => tab(page, 'Review').click(),
  'another resume': (page) => page.getByRole('navigation', { name: 'Resumes' }).getByRole('button', { name: 'second' }).click(),
})) {
  test(`an empty line left by ${how} does not stay in the file`, async () => {
    const { page, close } = await open();
    const clock = entry(page, 'Paper Clock');
    await clock.hover();
    await clock.getByRole('button', { name: 'Add a line' }).click();
    await until('an empty line, open', async () => await box(page).count() && await box(page).inputValue() === '');
    assert.notEqual(read('sources/first.yaml'), FIRST);
    await leave(page);
    await same('sources/first.yaml', 'sources/common.yaml');
    await close();
  });
}

test('a line is deleted, a project is taken off and put back', async () => {
  const { page, close } = await open();
  await line(page, 'Drew the time').locator('.say').click();
  await page.getByRole('button', { name: 'Delete this line' }).click();
  await until('one line fewer', () => !read('sources/first.yaml').includes('Drew the time'));
  await page.keyboard.press('Control+z');
  await same('sources/first.yaml');
  await entry(page, 'Tide Gauge').locator('h3 button').click();
  await page.getByRole('button', { name: 'Take off this resume' }).filter({ hasText: 'Take off' }).click();
  await until('no gauge', () => !read('sources/first.yaml').includes('gauge'));
  const projects = page.getByRole('region', { name: 'Projects' });
  await projects.locator('h2').hover();
  await projects.getByRole('button', { name: 'Add a project' }).click();
  await page.getByRole('menuitem', { name: 'Tide Gauge' }).click();
  await inFile('sources/first.yaml', 'use: gauge');
  await close();
});

test('a suggestion is used or dismissed', async () => {
  const { page, close } = await open();
  const suggest = (id, text) => write('sources/.suggestions.json', JSON.stringify([{ id, at: ['common.yaml', 'shared', 'gauge', 'lines', 'sensor', 'text'], old: 'Built a pressure sensor board', text, why: 'says how deep' }]));
  suggest('one', 'Built a pressure sensor board good to 30 m');
  await page.getByText('Suggested: says how deep').waitFor();
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await until('no suggestion', async () => !(await page.locator('.idea').count()));
  await same('sources/common.yaml');
  suggest('two', 'Built a pressure sensor board good to 40 m');
  await page.getByRole('button', { name: 'Use', exact: true }).click();
  await inFile('sources/common.yaml', '"Built a pressure sensor board good to 40 m"');
  write('sources/.suggestions.json', '[]');
  await close();
});

test('all lines shows and changes what each resume prints', async () => {
  const { page, close } = await open();
  await tab(page, 'All lines').click();
  const cell = page.getByRole('checkbox', { name: /^Sent readings.*: second$/ });
  await cell.waitFor();
  assert.equal(await cell.getAttribute('aria-checked'), 'true');
  assert.equal(await page.getByRole('checkbox', { name: /^Sent readings.*: first$/ }).getAttribute('aria-checked'), 'false');
  await cell.click();
  await inFile('sources/second.yaml', 'lines: [sensor, drift]');
  assert.equal(read('sources/first.yaml'), FIRST);
  await until('the cell off', async () => await cell.getAttribute('aria-checked') === 'false');
  await page.keyboard.press('Control+z');
  await same('sources/second.yaml');
  await until('the cell on again', async () => await cell.getAttribute('aria-checked') === 'true');
  await page.getByRole('button', { name: /^Cut drift/ }).click();
  await until('the line, open', async () => (await box(page).count()) && (await box(page).inputValue()).startsWith('Cut drift'));
  await close();
});

test('exporting writes the PDFs and files them for applications, and history goes back', async () => {
  const { page, close } = await open();
  await line(page, 'Built a pressure').locator('.say').click();
  await box(page).press('End');
  await page.keyboard.type(' twice');
  await page.keyboard.press('Control+s');
  await page.getByText('2 PDFs exported').waitFor();
  assert.ok(existsSync(path('Jordan_Lee_first_Resume.pdf')) && existsSync(path('Jordan_Lee_second_Resume.pdf')));
  assert.deepEqual((await kitty.request('/resumes')).resumes.map((one) => [one.label, one.available]), [['first', true], ['second', true]]);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitemradio', { name: 'History' }).click();
  await page.getByRole('button', { name: 'Restore' }).last().click();
  await same('sources/common.yaml');
  await tab(page, 'Files').click();
  await page.getByRole('combobox', { name: /^Resume for / }).first().click();
  await page.getByRole('option', { name: 'second' }).click();
  await until('the track to send it', async () => (await kitty.request('/resume')).tracks[0].resume === (await kitty.request('/resume')).filed['second.yaml']);
  await close();
});

test('a copy opens as a resume of its own, and a deleted one comes back with undo', async () => {
  const { page, close } = await open();
  const list = page.getByRole('navigation', { name: 'Resumes' });
  await list.getByRole('button', { name: 'Duplicate' }).click();
  await page.getByRole('textbox', { name: 'Name of the copy' }).fill('Harbor Labs');
  await page.keyboard.press('Enter');
  await until('the copy, open', async () => await list.locator('[aria-current="true"]').innerText().then((text) => text.includes('Harbor Labs')));
  assert.equal(read('sources/Harbor_Labs.yaml'), FIRST);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Delete this resume' }).click();
  await until('it to be gone', () => !existsSync(path('sources/Harbor_Labs.yaml')));
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
  await until('it to be back', () => existsSync(path('sources/Harbor_Labs.yaml')));
  await list.getByRole('button', { name: 'Harbor Labs' }).waitFor();
  unlinkSync(path('sources/Harbor_Labs.yaml'));
  await until('the page to notice it is gone', async () => !(await list.getByRole('button', { name: 'Harbor Labs' }).count()));
  await close();
});

test('a file that cannot be read says where, and comes back when it is mended', async () => {
  const { page, close } = await open();
  write('sources/first.yaml', FIRST.replace('sections:', 'sections: ['));
  await page.getByRole('alert').filter({ hasText: 'first.yaml, line' }).waitFor();
  write('sources/first.yaml', FIRST);
  await line(page, 'Built a pressure').waitFor();
  await close();
});

const fold = (page, name) => page.locator('.review details', { has: page.getByRole('heading', { name, exact: true }) });
/** Opens the review and picks what to hold the resume against. */
async function against(page, words, name) {
  await tab(page, 'Review').click();
  await page.getByRole('region', { name: 'Fit' }).waitFor({ timeout: 60_000 });
  await page.locator('.review h2 button').click();
  await page.getByRole('searchbox', { name: 'Find a role or a job' }).fill(words);
  await page.locator('.picker').getByRole('button', { name }).first().click();
}
const POSTING = 'Sensor Intern\n\nRequirements\n- C and an RTOS\n- Git\n- Pursuing a degree in Computer Engineering\n\nPreferred\n- Rust\n\nU.S. citizenship is required.';

test('the review starts with the role a resume fits best, and stays with the one chosen for it', async () => {
  const { page, close } = await open();
  await tab(page, 'Review').click();
  const fit = page.getByRole('region', { name: 'Fit' });
  await fit.waitFor({ timeout: 60_000 });
  assert.match(await fit.innerText(), /^\d+\s+Fit\s+Likely \d+ to \d+/);
  assert.deepEqual(await page.locator('.review .meter').locator('xpath=preceding-sibling::span').allTextContents().then((names) => names.slice(0, 5)), ['Requirements', 'Visibility', 'Relevance', 'Clarity', 'Skim score']);
  await page.getByRole('region', { name: 'In short' }).getByText(/^Fit \d+%, likely between/).waitFor();
  await page.locator('.review h2 button').click();
  await page.getByRole('button', { name: 'Full-time', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Find a role or a job' }).fill('embedded');
  await page.keyboard.press('Enter');
  await page.getByRole('link', { name: /^[\d,]+ full-time postings, / }).waitFor();
  const chosen = await page.locator('.review h2').innerText();
  await tab(page, 'Lines').click();
  await tab(page, 'Review').click();
  assert.equal(await page.locator('.review h2').innerText(), chosen);
  await close();
});

test('a job is held against the resume, and gets a copy of its own', async () => {
  await kitty.request('/jobs/add', { company: 'Harbor Labs', title: 'Buoy Intern', url: 'https://example.invalid/buoy', description: 'Requirements\n- C\n- Rust' });
  const { page, close } = await open();
  await against(page, 'buoy', /Buoy Intern/);
  await page.locator('.review header', { hasText: 'Harbor Labs' }).waitFor();
  const piles = page.locator('.review dl').first();
  await piles.getByText('Rust', { exact: true }).waitFor();
  assert.deepEqual(await piles.locator('dt').allTextContents(), ['Missing', 'Shown in a line']);
  await page.getByRole('button', { name: 'Copy for this job' }).click();
  await until('its own copy', () => existsSync(path('sources/Harbor_Labs_Buoy_Intern.yaml')));
  await until('no second copy to make', async () => !(await page.getByRole('button', { name: 'Copy for this job' }).count()));
  unlinkSync(path('sources/Harbor_Labs_Buoy_Intern.yaml'));
  await close();
});

test('a pasted job description is read, a skill it does not ask for comes out, and the way back leads to the role from before', async () => {
  const { page, close } = await open();
  await against(page, 'embedded soft', 'Embedded software');
  const heading = page.locator('.review h2');
  await until('the role', async () => (await heading.innerText()) === 'Embedded software');
  await page.getByRole('button', { name: 'Paste a job description' }).click();
  const box = page.getByRole('textbox', { name: 'Job description' });
  await box.fill('just a few words');
  assert.equal(await heading.innerText(), 'Embedded software');
  await box.fill(POSTING);
  const taken = page.getByRole('button', { name: 'Take out Git' });
  await taken.waitFor();
  await page.getByRole('button', { name: 'Take out Rust' }).waitFor();
  assert.equal(await heading.innerText(), 'Sensor Intern');
  await taken.click();
  await taken.waitFor({ state: 'detached' });
  await until('Git to leave the review', async () => !(await page.locator('.review dl').first().getByText('Git', { exact: true }).count()));
  await fold(page, 'Degree and eligibility').getByText('U.S. citizenship is required.').waitFor();
  await page.getByRole('button', { name: 'Back to a listed role' }).click();
  await until('the role from before', async () => (await heading.innerText()) === 'Embedded software');
  await close();
});

test('a role is held against the resume, and the fit follows what is written', async () => {
  const { page, close } = await open();
  await against(page, 'embedded soft', 'Embedded software');
  await page.getByRole('link', { name: /^\d+ internship postings, \w+ 20\d\d$/ }).waitFor();
  const fit = page.getByRole('region', { name: 'Fit' }).locator('.figure');
  const shown = async () => Number(await fit.innerText());
  const before = await shown();
  // C is on the page in a list only: a line that uses it moves it.
  await write('sources/common.yaml', COMMON.replace('Built a pressure sensor board', 'Wrote the firmware of a pressure sensor board in embedded C under an RTOS'));
  await until('a better fit', async () => (await shown()) > before);
  await page.locator('dd.shown', { hasText: 'RTOS' }).waitFor();
  await page.locator('.missing', { hasText: '%' }).first().waitFor();
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save this as a PDF' }).click();
  const file = await saved;
  assert.match(file.suggestedFilename(), /^Feedback on .+\.pdf$/);
  assert.equal(readFileSync(await file.path()).subarray(0, 5).toString(), '%PDF-');
  await close();
});

test('resting on a piece of advice shows its place on the page, and a press opens it', async () => {
  const { page, close } = await open();
  await against(page, 'embedded soft', 'Embedded software');
  const row = page.getByRole('region', { name: 'Do these first' }).getByRole('button').first();
  await row.hover();
  await page.locator('.sheet .pointed').waitFor();
  await page.mouse.move(700, 2);
  await page.locator('.sheet .pointed').waitFor({ state: 'detached' });
  await row.click();
  await page.locator('.spot.open').first().waitFor();
  assert.equal(await tab(page, 'Lines').getAttribute('aria-current'), 'page');
  await close();
});

test('the review says how well the page is built, and what an application form reads', async () => {
  const { page, close } = await open();
  await tab(page, 'Review').click();
  const quality = page.getByRole('region', { name: 'Quality' });
  assert.match(await quality.innerText(), /^\d+\s+Quality\s+Likely \d+ to \d+/);
  const layout = fold(page, 'Layout and wording');
  if (!(await layout.evaluate((one) => one.open))) await layout.locator('summary').first().click();
  await layout.getByText('Tools named').click();
  await layout.getByText(/^Name the tool or method in more lines/).first().waitFor();
  await layout.getByText('Text an application form sees').click();
  await layout.locator('pre', { hasText: 'Jordan Avery Lee' }).waitFor();
  await close();
});

test('the score waits for the page of the resume just opened', async () => {
  let draw;
  const drawn = new Promise((done) => (draw = done));
  const { page, close } = await open({ setup: (context) => context.route('**/api/resume/page?id=second.yaml', async (route) => (await drawn, route.continue())) });
  await tab(page, 'Review').click();
  const quality = page.getByRole('region', { name: 'Quality' });
  await quality.waitFor();
  const second = page.getByRole('navigation', { name: 'Resumes' }).getByRole('button', { name: /^second/i });
  await second.click();
  await until('the other resume is open', async () => (await second.getAttribute('aria-current')) === 'true');
  await page.waitForTimeout(300);
  assert.equal(await quality.count(), 0);
  draw();
  await quality.waitFor();
  await close();
});

test('where recruiters look shows at once, from this computer', async () => {
  const outside = [];
  const { page, close } = await open({ setup: (context) => context.on('request', (request) => { if (!/^(http:\/\/(127\.0\.0\.1|localhost):|data:|blob:)/.test(request.url())) outside.push(request.url()); }) });
  await page.getByRole('button', { name: 'Recruiter view' }).click();
  await page.locator('.sheet canvas').waitFor();
  await until('how many read each line', async () => /^\d+%$/.test(await line(page, 'Built a pressure sensor').locator('.seen').innerText()));
  await page.getByRole('slider', { name: 'Seconds a recruiter looks' }).fill('40');
  await until('more of them in more time', async () => Number.parseInt(await line(page, 'Cut drift').locator('.seen').innerText()) > 50);
  assert.deepEqual(outside, []);
  await close();
});

test('Tailor on a job to apply to opens the resume that fits it best, held against that job', async () => {
  const { id } = await kitty.request('/jobs/add', { company: 'Tidal Instruments', title: 'Sensor Intern', url: 'https://example.invalid/sensor', description: 'Requirements\n- C and STM32\n- LoRa' });
  await kitty.request('/jobs/bulk', { ids: [id], action: 'state', value: 'queued' });
  const { page, close } = await open({ at: '#queue', ready: 'text=Sensor Intern' });
  const card = page.getByRole('article', { name: /^Sensor Intern/ });
  await card.getByRole('button', { name: /^Sensor Intern/ }).click();
  await card.getByRole('button', { name: 'Tailor' }).click();
  await page.locator('.review h2', { hasText: 'Sensor Intern' }).waitFor({ timeout: 60_000 });
  assert.match(await page.getByRole('navigation', { name: 'Resumes' }).locator('[aria-current="true"]').innerText(), /^(first|second)/);
  assert.equal(await page.getByRole('heading', { level: 1 }).innerText(), 'Resumes');
  await close();
});

test('the review leads to the jobs of its kind', async () => {
  const { page, close } = await open({ at: '#resumes' });
  await against(page, 'embedded soft', 'Embedded software');
  await page.getByRole('button', { name: 'Find jobs like this' }).click();
  await until('the job list with those words', async () => (await page.getByRole('searchbox').first().inputValue().catch(() => '')) === 'Embedded software');
  await close();
});

test('nothing runs off the screen at any width', async () => {
  const { page, close } = await open();
  for (const name of ['Lines', 'Review']) {
    await tab(page, name).click();
    if (name === 'Review') await page.getByRole('region', { name: 'Fit' }).waitFor({ timeout: 60_000 });
    for (const [width, height] of [[1920, 1080], [1280, 720], [1024, 768], [768, 1024], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(250);
      const off = await page.evaluate(() => [...document.querySelectorAll('.resumes :is(.list, .work, .stage, .sheet, .line, .top, .under, .review *)')].filter((one) => one.checkVisibility() && one.getBoundingClientRect().right > innerWidth + 1).map((one) => one.className));
      assert.deepEqual(off, [], `${name} at ${width} px`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: no sideways scroll at ${width} px`);
    }
  }
  await close();
});

test('a line opens without its words moving sideways, and the last column clears the edge', async () => {
  const { page, close } = await open();
  const say = line(page, 'Built a pressure sensor').locator('.say');
  const stood = await say.evaluate((one) => { const words = document.createRange(); words.selectNodeContents(one); return words.getBoundingClientRect().left; });
  await say.click();
  const stands = await box(page).evaluate((field) => field.getBoundingClientRect().left + parseFloat(getComputedStyle(field).paddingLeft) + parseFloat(getComputedStyle(field).borderLeftWidth));
  assert.ok(Math.abs(stands - stood) < 0.6, `the words moved from ${stood} to ${stands}`);
  await tab(page, 'All lines').click();
  const edge = await page.locator('.board .column').last().evaluate((one) => one.closest('.board').getBoundingClientRect().right - one.getBoundingClientRect().right);
  assert.ok(edge >= 8, `the last column ends ${edge}px before the edge`);
  await close();
});

test('long names stay inside their columns', async () => {
  const { id } = await kitty.request('/jobs/add', { company: 'Gulf Coast Regional Medical Branch of the State University System', title: 'Patient Services Specialist I - South Shore Primary Care and Pediatrics Group - Evenings', url: 'https://example.invalid/patient', description: 'Requirements\n- C' });
  await kitty.request('/jobs/bulk', { ids: [id], action: 'state', value: 'queued' });
  write('sources/Telecommunications_Infrastructure.yaml', SECOND);
  const { page, close } = await open({ width: 1200 });
  await tab(page, 'Review').click();
  await page.locator('.review h2 button').click();
  await page.locator('.picker').getByRole('button', { name: /Patient Services/ }).waitFor();
  const over = await page.locator('.picker .pick').evaluateAll((all) => all.map((one) => one.getBoundingClientRect().right - one.closest('.kitty-popover').getBoundingClientRect().right).filter((by) => by > 0));
  assert.deepEqual(over, [], 'the list ends where its box ends');
  await page.keyboard.press('Escape');
  await tab(page, 'All lines').click();
  await page.locator('.board .column', { hasText: 'Telecommunications Infrastructure' }).waitFor();
  const wide = await page.locator('.board .column').evaluateAll((all) => all.map((one) => {
    const words = document.createRange(); words.selectNodeContents(one.querySelector('b'));
    return words.getBoundingClientRect().width - one.getBoundingClientRect().width;
  }).filter((by) => by > 0.5));
  assert.deepEqual(wide, [], 'a name is no wider than its column');
  const broken = await page.locator('.board .column b').evaluateAll((all) => all.filter((one) => {
    const words = document.createRange(); words.selectNodeContents(one);
    return new Set([...words.getClientRects()].map((box) => Math.round(box.top))).size > one.textContent.trim().split(/\s+/).length;
  }).map((one) => one.textContent));
  assert.deepEqual(broken, [], 'no word is broken in two');
  const apart = await page.locator('.board .row:not(.head)').first().evaluate((row) => [...row.querySelectorAll('.cell')].map((cell, n) => Math.abs(cell.getBoundingClientRect().left - row.closest('.board').querySelectorAll('.column')[n].getBoundingClientRect().left)).filter((by) => by > 0.5));
  assert.deepEqual(apart, [], 'each cell stands under its name');
  const wideOf = () => page.locator('.board .lines .say').first().evaluate((say) => say.getBoundingClientRect().width);
  const before = await wideOf();
  await page.setViewportSize({ width: 1500, height: 942 });
  await until('the lines to take the room', async () => await wideOf() > before + 200);
  await page.setViewportSize({ width: 1200, height: 942 });
  await until('the lines to give it back', async () => Math.abs(await wideOf() - before) < 1);
  await close();
  unlinkSync(path('sources/Telecommunications_Infrastructure.yaml'));
});

test('the names over the grid stay while its lines scroll, and no line passes behind them', async () => {
  const { page, close } = await open({ height: 330 });
  await tab(page, 'All lines').click();
  const head = page.locator('.board .head'), last = page.locator('.board .row').last();
  await last.waitFor();
  const stood = await head.boundingBox();
  assert.ok((await last.boundingBox()).y > 330, 'there is something to scroll');
  await last.scrollIntoViewIfNeeded();
  await until('the last line in view', async () => { const { y, height } = await last.boundingBox(); return y + height <= 331; });
  assert.deepEqual(await head.boundingBox(), stood);
  // Themes with a glass panel have no one colour to hide a line behind, so nothing may lie under the names.
  assert.ok(await head.evaluate((names) => {
    let scrolls = names.closest('.board').querySelector('.row:not(.head)');
    while (!/auto|scroll/.test(getComputedStyle(scrolls).overflowY)) scrolls = scrolls.parentElement;
    return scrolls.getBoundingClientRect().top >= names.getBoundingClientRect().bottom - 0.5;
  }));
  await close();
});

test('the first resume is read out of a file', async () => {
  const empty = join(root, 'empty');
  mkdirSync(empty);
  await kitty.request('/resume/folder', { path: empty });
  const { page, close } = await open({ ready: '.begin' });
  await page.locator('.begin input[type="file"]').setInputFiles({ name: 'devon.txt', mimeType: 'text/plain', buffer: Buffer.from(LETTER) });
  await line(page, 'Water and log 300 seedlings').waitFor();
  await page.locator('.sheet img').waitFor();
  assert.ok(existsSync(join(empty, 'Resume.yaml')));
  await close();
  await kitty.request('/resume/folder', { path: '' });
});

test('the resumes open in a window of their own, with nothing else of the app around them', async () => {
  const { page, close } = await open({ at: '#resume-window' });
  assert.equal(await page.title(), 'Resumes');
  await page.getByRole('heading', { name: 'Resumes', level: 1 }).waitFor();
  assert.deepEqual(await page.getByRole('navigation').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label'))), ['Resumes', 'Resumes']);
  await line(page, 'Built a pressure sensor').locator('.say').click();
  await box(page).press('End');
  await page.keyboard.type(' in a week');
  await inFile('sources/common.yaml', 'sensor board in a week"');
  await tab(page, 'Files').click();
  await page.getByText('Kept in').waitFor();
  assert.equal(await page.getByText('Rika can read them').count(), 0, 'she is not in this window');
  await close();
});

test('without Typst that window downloads it and opens again', async () => {
  const asked = [];
  let part = 0; // how much of it is here, in thirds
  const packs = () => ({ version: '0', index: {}, packs: [{
    id: 'typst', label: 'Typst', description: '', modules: ['resume'], size: 21_000_000, installed_size: null, installed_version: null, error: null,
    state: part === 0 ? 'available' : part < 3 ? 'downloading' : 'installed', progress: part && part < 3 ? { received: 7_000_000 * part, total: 21_000_000 } : null,
  }] });
  const { page, close } = await open({ at: '#resume-window', ready: '.kitty-empty', setup: async (context) => {
    await context.route('**/api/modules', async (route) => route.fulfill({ json: { ...await (await route.fetch()).json(), missing: ['typst'] } }));
    await context.route('**/api/packs', (route) => { if (part) part += 1; return route.fulfill({ json: packs() }); });
    await context.route('**/api/packs/install', (route) => { asked.push(route.request().postDataJSON()); part = 1; return route.fulfill({ json: packs() }); });
    await context.route('**/api/desktop/command', (route) => { asked.push(route.request().postDataJSON()); return route.fulfill({ json: { available: true } }); });
  } });
  await page.getByRole('button', { name: 'Download' }).click();
  await page.getByRole('button', { name: '33%' }).waitFor();
  await page.getByRole('button', { name: 'Opening again' }).waitFor();
  assert.deepEqual(asked, [{ id: 'typst' }, { command: 'restart' }]);
  await close();
});
