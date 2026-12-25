// Aspire (#aspire) against a real `kitty-web --demo`: one-line captures that land as blocks of the
// Aspire note page, the node map of what they link, and the list that holds the same nodes.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { startKitty, startHarness } from './kittyServer.js';
import { routeBuild } from './buildRoutes.mjs';

let backend, server, browser, base;
before(async () => {
  backend = await startKitty();
  server = await startHarness(backend.origin);
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
});
after(async () => { await browser?.close(); await server?.close(); await backend?.stop(); });

async function open(width = 1568) {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 942 }, reducedMotion: 'reduce' });
  await backend.authorize(context);
  await routeBuild(context);
  await context.route('**/api/account', route => route.request().method() === 'GET'
    ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } }) : route.continue());
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', error => problems.push(error.message));
  await page.goto(new URL('#aspire', base).href);
  await capture(page).waitFor({ timeout: 60_000 });
  await page.locator('.aspire canvas').waitFor();
  return { context, page, problems };
}
const capture = page => page.getByRole('textbox', { name: 'What do you want to do?' });
const list = page => page.getByRole('list', { name: 'Aspire list' });
async function showList(page) {
  if (!(await list(page).count())) await page.getByRole('button', { name: 'List view' }).click();
  await list(page).waitFor();
}
/** Where the map draws each named node: the centre of the spots whose real pointer moves the renderer titles with its name. */
async function nodePoints(page, names) {
  return page.locator('.aspire canvas').evaluate((canvas, names) => {
    const hits = Object.fromEntries(names.map(name => [name, []]));
    const r = canvas.getBoundingClientRect();
    for (let y = r.top + 4; y < r.bottom - 4; y += 3) for (let x = r.left + 4; x < r.right - 4; x += 3) {
      canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, bubbles: true }));
      hits[canvas.title.split(' · ')[0]]?.push([x, y]);
    }
    canvas.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }));
    const centre = spots => spots.length ? { x: spots.reduce((sum, [x]) => sum + x, 0) / spots.length, y: spots.reduce((sum, [, y]) => sum + y, 0) / spots.length } : undefined;
    return Object.fromEntries(names.map(name => [name, centre(hits[name])]).filter(([, point]) => point));
  }, names);
}

test('Enter saves a thought as a map node that survives a reload; its [[note]] is a linked node; the list holds every node', async () => {
  const { context, page, problems } = await open();
  const thought = 'Practice [[Clair de Lune]] with a friend #music';
  const label = 'Practice Clair de Lune with a friend #music';
  await capture(page).fill(thought);
  const saved = page.waitForResponse(r => r.url().endsWith('/api/aspire') && r.request().method() === 'POST');
  const redrawn = saved.then(() => page.waitForResponse(r => r.url().endsWith('/api/aspire') && r.request().method() === 'GET'));
  await capture(page).press('Enter');
  assert.equal((await saved).status(), 200);
  await redrawn;
  await page.waitForFunction(() => document.querySelector('.aspire .capture input').value === '');
  await page.waitForTimeout(300);
  const points = await nodePoints(page, [label, 'Clair de Lune']);
  assert.ok(points[label], 'the new thought is a node on the map');
  assert.ok(points['Clair de Lune'], 'the note it links is a node on the map');

  const data = await backend.request('/aspire');
  const aspiration = data.nodes.find(node => node.text === thought);
  const note = data.nodes.find(node => node.kind === 'note' && node.label === 'Clair de Lune');
  assert.ok(data.links.some(link => link.source === aspiration.id && link.target === note.id), 'the link is an edge');

  await showList(page);
  const ids = await list(page).locator('li[data-node-id]').evaluateAll(rows => rows.map(row => row.dataset.nodeId));
  assert.deepEqual([...ids].sort(), data.nodes.map(node => node.id).sort(), 'the list holds exactly the map\'s nodes');
  const row = list(page).locator(`li[data-node-id="${aspiration.id}"]`);
  assert.equal(await row.locator('.title').innerText(), label);
  assert.match(await row.locator('.links').innerText(), /Clair de Lune/, 'the row names what it links');
  assert.match(await list(page).locator(`li[data-node-id="${note.id}"] .links`).innerText(), new RegExp(label));

  await page.reload();
  await capture(page).waitFor();
  await showList(page);
  await list(page).getByRole('button', { name: label, exact: true }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test('aspirations are drawn in the accent, apart from the notes and tags they link', async () => {
  const { context, page } = await open();
  await page.waitForTimeout(300);
  const points = await nodePoints(page, ['Learn Clair de Lune on piano #music', 'Clair de Lune', '#music']);
  assert.equal(Object.keys(points).length, 3, JSON.stringify(points));
  await page.waitForTimeout(200);
  const colours = await page.locator('.aspire canvas').evaluate((canvas, points) => {
    const r = canvas.getBoundingClientRect(), scale = canvas.width / r.width;
    const ctx = canvas.getContext('2d');
    // Each node's centre: the most saturated opaque pixel right round it.
    const at = ({ x, y }) => {
      let best = null;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const [red, green, blue, alpha] = ctx.getImageData(Math.round((x - r.left + dx) * scale), Math.round((y - r.top + dy) * scale), 1, 1).data;
        if (alpha < 250) continue;
        const spread = Math.max(red, green, blue) - Math.min(red, green, blue);
        if (!best || spread > best.spread) best = { spread, rgb: [red, green, blue] };
      }
      return best?.rgb;
    };
    const probe = document.createElement('canvas').getContext('2d');
    probe.fillStyle = getComputedStyle(canvas.parentElement).getPropertyValue('--accent').trim();
    probe.fillRect(0, 0, 1, 1);
    return { accent: [...probe.getImageData(0, 0, 1, 1).data.slice(0, 3)], ...Object.fromEntries(Object.entries(points).map(([name, point]) => [name, at(point)])) };
  }, points);
  const near = (a, b) => a && b && a.every((value, i) => Math.abs(value - b[i]) <= 8);
  assert.ok(near(colours['Learn Clair de Lune on piano #music'], colours.accent), JSON.stringify(colours));
  assert.ok(!near(colours['Clair de Lune'], colours.accent), JSON.stringify(colours));
  assert.ok(!near(colours['#music'], colours.accent), JSON.stringify(colours));
  await context.close();
});

test('clicking an aspiration on the map opens it to edit; Save rewrites the block; a note in the list opens Notes', async () => {
  const { context, page, problems } = await open();
  await page.waitForTimeout(300);
  const { 'Run a half marathon': point } = await nodePoints(page, ['Run a half marathon']);
  assert.ok(point, 'the aspiration is drawn and hit-testable');
  await page.mouse.click(point.x, point.y);
  const editor = page.getByRole('complementary', { name: 'Run a half marathon' });
  await editor.waitFor();
  const thought = editor.getByRole('textbox', { name: 'Thought', exact: true });
  assert.equal(await thought.inputValue(), 'Run a half marathon');
  await thought.fill('Run a half marathon #fitness');
  await editor.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('complementary', { name: 'Run a half marathon #fitness' }).waitFor();
  const data = await backend.request('/aspire');
  const run = data.nodes.find(node => node.text === 'Run a half marathon #fitness');
  assert.ok(run, 'the aspiration\'s block has the new text');
  assert.ok(data.links.some(link => link.source === run.id && link.target === 'tag:fitness'));

  await showList(page);
  await list(page).getByRole('button', { name: 'Clair de Lune', exact: true }).click();
  await page.waitForURL(/#notes/);
  const title = page.getByRole('textbox', { name: 'Page title' });
  await title.waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => document.querySelector('[aria-label="Page title"]')?.value === 'Clair de Lune');
  assert.deepEqual(problems, []);
  await context.close();
});

test('the panel takes the keyboard and gives it back; a quick note that links an aspiration opens itself', async () => {
  await backend.request('/aspire', { text: 'Swim across the lake' });
  const quick = await backend.request('/quick-notes/create', { body: 'Goggles for [[Swim across the lake]]' });
  const { context, page, problems } = await open();
  await showList(page);
  const swim = list(page).getByRole('button', { name: 'Swim across the lake', exact: true });
  await swim.press('Enter');
  const panel = page.getByRole('complementary', { name: 'Swim across the lake' });
  await panel.waitFor();
  assert.ok(await panel.evaluate(node => node.contains(document.activeElement)), 'the panel did not take the keyboard');
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'detached' });
  assert.ok(await swim.evaluate(node => node === document.activeElement), 'the keyboard did not go back to the row');
  await list(page).getByRole('button', { name: /^Goggles for/ }).click();
  await page.waitForURL(new RegExp(`#quick-notes/${quick.id}$`), { timeout: 10_000 });
  assert.deepEqual(problems, []);
  await context.close();
});

test('the capture never loses typed text: across a reload, a failed save and typing while it saves', async () => {
  const { context, page } = await open();
  await capture(page).fill('Unfinished thought');
  await page.reload();
  await capture(page).waitFor();
  assert.equal(await capture(page).inputValue(), 'Unfinished thought');

  await page.route('**/api/aspire', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 503, json: { error: 'Offline; try again' } }) : route.continue());
  await capture(page).press('Enter');
  await page.getByRole('alert').filter({ hasText: 'Offline; try again' }).waitFor();
  assert.equal(await capture(page).inputValue(), 'Unfinished thought');
  await page.unroute('**/api/aspire');

  let release;
  const held = new Promise(resolve => { release = resolve; });
  let arrived;
  const requested = new Promise(resolve => { arrived = resolve; });
  await page.route('**/api/aspire', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    arrived(); await held; await route.continue();
  });
  await capture(page).press('Enter');
  await requested;
  await capture(page).fill('The next thought');
  const completed = page.waitForResponse(r => r.url().endsWith('/api/aspire') && r.request().method() === 'POST');
  release();
  await completed;
  await showList(page);
  await list(page).getByRole('button', { name: 'Unfinished thought', exact: true }).waitFor();
  assert.equal(await capture(page).inputValue(), 'The next thought');
  await page.reload();
  await capture(page).waitFor();
  assert.equal(await capture(page).inputValue(), 'The next thought');
  await context.close();
});

test('on a phone the open aspiration takes the page until it is closed, and nothing scrolls sideways', async () => {
  const { context, page, problems } = await open(390);
  await showList(page);
  assert.ok(await capture(page).isVisible());
  assert.ok(await list(page).isVisible());
  await list(page).getByRole('button').first().click();
  const panel = page.locator('.aspire').getByRole('complementary');
  await panel.waitFor();
  assert.equal(await list(page).isVisible(), false);
  await panel.getByRole('button', { name: 'Close' }).click();
  assert.ok(await list(page).isVisible());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(problems, []);
  await context.close();
});

test('dragging one aspiration onto another links them with an arrow; it goes back where it stood; Link to does the same from its panel', async () => {
  const { context, page, problems } = await open();
  const stamp = Date.now();
  const [one, two, three] = [`run a marathon ${stamp}`, `train weekly ${stamp}`, `buy shoes ${stamp}`];
  for (const text of [one, two, three]) {
    const saved = page.waitForResponse(r => r.url().endsWith('/api/aspire') && r.request().method() === 'GET');
    await capture(page).fill(text);
    await capture(page).press('Enter');
    await saved;
  }
  await page.getByRole('button', { name: 'Fit all' }).click();
  await page.waitForTimeout(400);
  const before = await nodePoints(page, [one, two]);
  assert.ok(before[one] && before[two], 'both are on the map');
  const linked = page.waitForResponse(r => /\/api\/aspire\/[^/]+\/link$/.test(r.url()));
  await page.mouse.move(before[one].x, before[one].y);
  await page.mouse.down();
  await page.mouse.move(before[two].x, before[two].y, { steps: 12 });
  await page.mouse.up();
  assert.equal((await linked).status(), 200);
  await page.getByRole('status').filter({ hasText: `Linked ${one} to ${two}` }).waitFor({ state: 'attached' });
  let data = await backend.request('/aspire');
  const id = text => data.nodes.find(node => node.text?.startsWith(text)).id;
  assert.ok(data.links.some(link => link.source === id(one) && link.target === id(two)), 'the drop made the link');
  assert.equal(data.nodes.find(node => node.id === id(one)).label, one, 'linking renamed the node');
  await page.waitForTimeout(300);
  const after = (await nodePoints(page, [one]))[one];
  assert.ok(after && Math.hypot(after.x - before[one].x, after.y - before[one].y) < 8, 'the dragged node went back where it stood');

  // Keyboard: the panel's Link to.
  await showList(page);
  await list(page).getByRole('button', { name: three, exact: true }).click();
  const panel = page.getByRole('complementary', { name: three });
  await panel.getByRole('combobox', { name: 'Link to' }).click();
  await page.keyboard.type(`train weekly ${stamp}`);
  const viaPanel = page.waitForResponse(r => /\/api\/aspire\/[^/]+\/link$/.test(r.url()));
  await page.keyboard.press('Enter');
  assert.equal((await viaPanel).status(), 200);
  data = await backend.request('/aspire');
  assert.ok(data.links.some(link => link.source === id(three) && link.target === id(two)), 'Link to made the link');
  assert.deepEqual(problems, []);
  await context.close();
});
