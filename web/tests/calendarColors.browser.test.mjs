// Calendar colours in a real browser against an in-memory stand-in for the
// calendar API (tests/calendarHarness.js; synthetic data): subject-linked events take
// the study subject's colour and lock it; unlinked ones pick a theme palette slot.
// A band is its colour (`--tone`), darker once it is over.
// Run with Node >=22 and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/calendarColors.browser.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { menu } from "./calendarHands.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
let server;
let browser;
let base;

before(async () => {
  server = await createServer({ root, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
  await server.listen();
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function calendar(theme = "kitty") {
  const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  await context.addInitScript((id) => localStorage.setItem("kitty.theme", id), theme);
  const page = await context.newPage();
  // Before the day's first event: nothing is over yet, so every band has its own colour.
  await page.clock.setFixedTime(new Date(new Date().setHours(7, 0, 0, 0)));
  page.setDefaultTimeout(5000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  // The first load pays Vite's cold transform of the whole Calendar graph; give it time.
  await page.goto(new URL("tests/calendar-harness.html", base).href, { timeout: 60000 });
  await page.waitForFunction(() => !!window.calendarHarness, null, { timeout: 60000 });
  await block(page, "Optics lecture").waitFor({ timeout: 60000 });
  return { page, problems, context };
}
const block = (page, title) => page.getByRole("group", { name: title, exact: true });
/** The colour of an event's band. */
const tone = (locator) => locator.evaluate((node) => {
  const probe = document.createElement("i");
  probe.style.background = "var(--tone)";
  node.append(probe);
  const color = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return color;
});
/** The computed colour a CSS colour (e.g. `var(--c3)`) resolves to on this page's theme. */
const resolved = (page, css) => page.evaluate((value) => {
  const probe = document.createElement("i");
  probe.style.background = value;
  document.body.append(probe);
  const color = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return color;
}, css);
const open = (page, title) => page.getByRole("button", { name: new RegExp(`^Edit ${title},`) }).click();
const drawer = (page) => page.getByRole("dialog", { name: "Event", exact: true });
/** Opens the editor's rarer fields, the colour among them. */
const more = (page) => drawer(page).getByText("More", { exact: true }).click();
const colours = (page) => drawer(page).getByRole("radiogroup", { name: "Colour" });
const posted = (page, path) => page.evaluate((p) => window.calendarHarness.posted(p), path);
async function until(check, what) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`timed out waiting until ${what}`);
}

// Kitty is the default look; Gruvbox has the darkest graph palette (dark-text contrast).
for (const theme of ["kitty", "gruvbox"]) {
  test(`subject-linked events take the subject colour; unlinked ones their palette slot (${theme})`, async () => {
    const { page, problems, context } = await calendar(theme);
    assert.equal(await tone(block(page, "Optics lecture")), "rgb(49, 162, 188)", "Physics’ colour from Study");
    assert.equal(await tone(block(page, "Lunch with Mira")), await resolved(page, "var(--c3)"));
    assert.equal(await tone(block(page, "Club night")), "rgb(18, 58, 188)", "an existing hex calendar colour still renders");
    assert.notEqual(await resolved(page, "var(--c3)"), "rgb(109, 93, 252)");
    assert.deepEqual(problems, []);
    await context.close();
  });
}

test("a subject-linked event has the subject's colour and none to pick", async () => {
  const { page, problems, context } = await calendar();
  await open(page, "Optics lecture");
  await more(page);
  assert.equal((await drawer(page).getByRole("combobox", { name: "Class" }).textContent()).trim(), "Physics");
  assert.equal(await colours(page).count(), 0, "a colour can be picked although the subject sets it");
  assert.deepEqual(problems, []);
  await context.close();
});

test("an unlinked event picks a palette slot live and saves the slot, or links a subject", async () => {
  const { page, problems, context } = await calendar();
  await open(page, "Lunch with Mira");
  await more(page);
  assert.equal(await colours(page).getByRole("radio", { name: "Theme colour 3" }).getAttribute("aria-checked"), "true");
  await colours(page).getByRole("radio", { name: "Theme colour 5" }).click();
  const c5 = await resolved(page, "var(--c5)");
  await until(async () => (await tone(block(page, "Lunch with Mira"))) === c5, "the block shows the picked slot live");
  await drawer(page).getByRole("button", { name: "Save" }).click();
  await until(async () => (await posted(page, "/calendar/events/picked")).length === 1, "the edit is saved");
  assert.equal((await posted(page, "/calendar/events/picked"))[0].changes.color, "c5");
  await until(async () => (await tone(block(page, "Lunch with Mira"))) === c5, "the saved block keeps the slot");

  await open(page, "Lunch with Mira");
  await more(page);
  await drawer(page).getByRole("combobox", { name: "Class" }).click();
  await page.getByRole("listbox", { name: "Class" }).getByRole("option", { name: "Physics" }).click();
  await colours(page).waitFor({ state: "detached" });
  await until(async () => (await tone(block(page, "Lunch with Mira"))) === "rgb(49, 162, 188)", "linking recolours live");
  await drawer(page).getByRole("button", { name: "Save" }).click();
  await until(async () => (await posted(page, "/calendar/events/picked")).length === 2, "the link is saved");
  assert.equal((await posted(page, "/calendar/events/picked"))[1].changes.subject_id, 7);
  assert.deepEqual(problems, []);
  await context.close();
});

test("a new calendar starts on the next palette slot, never a fixed hex", async () => {
  const { page, problems, context } = await calendar();
  await menu(page, "Calendars");
  await page.getByRole("dialog", { name: "Calendars" }).getByRole("button", { name: "New calendar" }).click();
  const dialog = page.getByRole("dialog", { name: "New calendar" });
  const swatches = dialog.getByRole("radiogroup", { name: "Colour" });
  assert.equal(await swatches.getByRole("radio", { name: "Theme colour 3" }).getAttribute("aria-checked"), "true");
  await dialog.getByLabel("Name").fill("Reading group");
  await swatches.getByRole("radio", { name: "Theme colour 6" }).click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await until(async () => (await posted(page, "/calendar/calendars")).length === 1, "the calendar is saved");
  const [saved] = await posted(page, "/calendar/calendars");
  assert.equal(saved.color, "c6");
  assert.equal(saved.subject_id, null);
  assert.deepEqual(problems, []);
  await context.close();
});

test("an event and a task open in the editor beside the page, with no native selects in it", async () => {
  const { page, problems, context } = await calendar();
  for (const [press, name] of [[/^Edit Lunch with Mira,/, "Event"], ["Read chapter 3", "Task"]]) {
    await page.getByRole("button", { name: press }).first().click();
    const editor = page.getByRole("dialog", { name, exact: true });
    await editor.waitFor();
    assert.notEqual(await editor.getAttribute("aria-modal"), "true", "the page cannot be used beside the editor");
    await editor.getByText("More", { exact: true }).click();
    assert.equal(await page.locator("select").count(), 0, `a native select remains in the ${name} editor`);
    await editor.getByRole("button", { name: `Close ${name.toLowerCase()}` }).click();
    await editor.waitFor({ state: "detached" });
  }
  assert.deepEqual(problems, []);
  await context.close();
});
