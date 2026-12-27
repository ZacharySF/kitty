import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';

/** The resume editor that runs without rika! (editor/), as it lands in Kaleb's repository: his rules, our page. Needs `npm run build:editor`. */
const root = fileURLToPath(new URL('../../', import.meta.url));
const folder = mkdtempSync(join(tmpdir(), 'resume-editor-'));
const python = existsSync(join(root, '.venv/bin/python')) ? join(root, '.venv/bin/python') : 'python3';
let run, address, browser;

before(async () => {
  for (const name of ['site', 'posting.js']) cpSync(join(root, 'web/src/vendor/internships', name), join(folder, name), { recursive: true });
  const written = spawnSync(python, ['-c', 'import sys, pathlib; sys.path.insert(0, "scripts"); from export_resume_editor import write; write(pathlib.Path(sys.argv[1]), pathlib.Path("web/dist-editor"), "test")', folder], { cwd: root, encoding: 'utf8' });
  assert.equal(written.status, 0, written.stderr);
  cpSync(join(folder, 'packages/resume-editor/engine/assets/demo'), join(folder, 'mine'), { recursive: true });
  run = spawn(python, [join(folder, 'packages/resume-editor/edit.py'), '--no-browser', join(folder, 'mine/sources')], { stdio: ['ignore', 'pipe', 'inherit'] });
  address = await new Promise((done) => {
    let said = '';
    run.stdout.on('data', (data) => {
      said += data;
      const found = /http:\S+/.exec(said);
      if (found) done(found[0]);
    });
  });
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
});
after(async () => {
  await browser?.close();
  run?.kill();
  rmSync(folder, { recursive: true, force: true });
});

test('the editor scores a resume by the rules of the repository it stands in, and follows what is written', async () => {
  const page = await browser.newPage();
  const wrong = [];
  page.on('pageerror', (error) => wrong.push(error.message));
  page.on('console', (message) => message.type() === 'error' && wrong.push(message.text()));
  const rules = [];
  page.on('request', (request) => request.url().includes('/repo/') && rules.push(new URL(request.url()).pathname));
  await page.goto(address);
  await page.locator('.sheet img').first().waitFor();
  assert.ok(!page.url().includes('code='), 'the code is used up and gone from the address');

  await page.locator('[data-page-tabs]').getByRole('button', { name: /^Review/ }).click();
  await page.getByRole('region', { name: 'Fit' }).waitFor();
  assert.ok(rules.includes('/repo/site/reviewer/score.js') && rules.includes('/repo/posting.js'));
  assert.equal(await page.getByRole('link', { name: 'Open internships like this' }).count(), 1, 'there is no Jobs page here');

  await page.locator('[data-page-tabs]').getByRole('button', { name: 'Lines', exact: true }).click();
  await page.locator('[data-line]').filter({ hasText: 'Designed a 4-layer board' }).first().click();
  const box = page.getByRole('textbox', { name: 'The line', exact: true });
  await box.press('End');
  await page.keyboard.type(' and logs it');
  await box.press('Escape');
  const sources = join(folder, 'mine/sources');
  for (let left = 40; ; left--) {
    if (readdirSync(sources).some((name) => name.endsWith('.yaml') && readFileSync(join(sources, name), 'utf8').includes('and logs it'))) break;
    assert.ok(left, 'the line is in the file');
    await page.waitForTimeout(250);
  }
  assert.deepEqual(wrong, []);
});
