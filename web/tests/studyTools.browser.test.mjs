// Study's Tools tab (design lab option D, "Tools rail, list, editor") in a real browser against
// the disposable synthetic backend (`kitty-web --demo`); every record here is seeded by the test.
// A rail switches tools (History and each helper, each with its key); History is a compact list
// of the period's records with the picked one open for editing beside it; dates use the themed
// calendar, never a native date input.
// Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/studyTools.browser.test.mjs
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { routeBuild } from "./buildRoutes.mjs";
import { startHarness, startKitty } from "./kittyServer.js";

const DESKTOP = { width: 1568, height: 942 };
const PHONE = { width: 390, height: 844 };

let kitty;
let server;
let browser;
let base;

before(async () => {
  kitty = await startKitty();
  server = await startHarness(kitty.origin);
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });
});
after(async () => {
  await browser?.close();
  await server?.close();
  await kitty?.stop();
});

async function open(viewport = DESKTOP) {
  const context = await browser.newContext({ viewport });
  await kitty.authorize(context);
  await context.route("**/api/account", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } })
      : route.continue(),
  );
  await routeBuild(context, {});
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto(new URL("#study", base).href);
  await page.getByRole("region", { name: "Session timer" }).waitFor();
  await page.getByRole("navigation", { name: "Study tools" }).getByRole("button", { name: "Tools", exact: true }).click();
  return { page, problems, context };
}

const rect = (locator) => locator.evaluate((node) => node.getBoundingClientRect().toJSON());
/** The records of the week holding `date` (default: this week). */
const sessions = async (date = "") => (await kitty.request(`/study?period=week${date ? `&date=${date}` : ""}`)).sessions;

/** Two records on the same weekday two weeks back, one with a subject, concept and notes. */
async function seed(stamp) {
  const { stats } = await kitty.request("/study");
  const day = new Date(Date.parse(`${stats.today}T12:00:00Z`) - 14 * 86_400_000).toISOString().slice(0, 10);
  const subject = (await kitty.request("/study/subjects", { name: `Tools ${stamp}`, color: "#d05080" })).item;
  const concept = (await kitty.request("/study/projects", { name: `Enthalpy ${stamp}` })).item;
  await kitty.request("/study/sessions", {
    request_id: crypto.randomUUID(), started_at: `${day}T10:00:00+00:00`, timezone: "UTC", duration_seconds: 50 * 60,
    subject_id: subject.id, project_id: concept.id, notes: `Redo the enthalpy items ${stamp}`, distractions: "Phone, twice",
  });
  await kitty.request("/study/sessions", {
    request_id: crypto.randomUUID(), started_at: `${day}T14:00:00+00:00`, timezone: "UTC", duration_seconds: 30 * 60, notes: `Loose notes ${stamp}`,
  });
  return { day, subject, concept };
}

describe("study tools", () => {
  test("a rail switches tools by key, History lists the week beside the picked record's editor, and edits, logs and deletes save", async () => {
    const stamp = Date.now();
    const { day, subject, concept } = await seed(stamp);
    const { page, problems, context } = await open();

    const rail = page.getByRole("navigation", { name: "Tools", exact: true });
    await rail.waitFor();
    const names = ["History", "Recall note", "Reflection note", "AI suggestions"];
    assert.deepEqual((await rail.getByRole("button").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim()),
      ["History H", "Recall note C", "Reflection note E", "AI suggestions A"], "each tool shows its key");
    for (const name of names) assert.equal(await rail.getByRole("button", { name, exact: true }).count(), 1, `${name} has no exact accessible name`);
    assert.equal(await rail.getByRole("button", { name: "History", exact: true }).getAttribute("aria-current"), "page");
    assert.equal(await page.locator(".study select, .study input[type=date]").count(), 0, "a native select or date input is shown");
    assert.equal(await page.getByRole("group", { name: "Tool" }).count(), 0, "the old History / Helpers switch is still shown");

    // The week bar: previous, a themed calendar button, next, the period switch, the total and Log study.
    const list = page.getByRole("region", { name: "Study records" });
    const previous = list.getByRole("button", { name: "Previous week" });
    await previous.click();
    await previous.click();
    const row = list.getByRole("button", { name: new RegExp(`^Enthalpy ${stamp}`) });
    await row.waitFor();
    assert.match(await row.innerText(), new RegExp(`Tools ${stamp}[\\s\\S]*10:00[\\s\\S]*50`));
    const loose = list.getByRole("button", { name: new RegExp(`^Loose notes ${stamp}`) });
    await loose.waitFor();
    const heading = new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
    await list.getByText(heading, { exact: true }).waitFor();
    assert.equal(await list.getByRole("button", { name: "Next week" }).isDisabled(), false);
    assert.equal(await list.getByRole("group", { name: "Period" }).getByRole("button", { name: "Week" }).getAttribute("aria-pressed"), "true");
    const jump = list.getByRole("button", { name: /Choose week$/ });
    assert.equal(await jump.evaluate((node) => getComputedStyle(node).appearance), "none");

    // Picking a row opens it in the docked editor beside the list.
    await row.click();
    assert.equal(await row.getAttribute("aria-current"), "true");
    const editor = page.getByRole("complementary", { name: "Edit record" });
    await editor.waitFor();
    assert.equal(await editor.getByRole("textbox", { name: "Notes" }).inputValue(), `Redo the enthalpy items ${stamp}`);
    assert.equal(await editor.getByRole("textbox", { name: "Distractions" }).inputValue(), "Phone, twice");
    assert.equal(await editor.getByRole("textbox", { name: "Start" }).inputValue(), "10:00");
    assert.equal(await editor.getByRole("spinbutton", { name: "Minutes" }).inputValue(), "50");
    assert.match(await editor.getByRole("combobox", { name: "Subject" }).innerText(), new RegExp(`Tools ${stamp}`));
    assert.match(await editor.getByRole("combobox", { name: "Concept" }).innerText(), new RegExp(`Enthalpy ${stamp}`));
    const date = editor.getByRole("button", { name: /Choose date$/ });
    assert.match(await date.innerText(), new RegExp(String(Number(day.slice(8)))));
    await editor.getByText("Ends 10:50", { exact: false }).waitFor();
    const [r, l, e] = await Promise.all([rect(rail), rect(list), rect(editor)]);
    assert.ok(r.right <= l.left + 1 && l.right <= e.left + 1, `rail, list and editor are not side by side: ${r.right} ${l.left}-${l.right} ${e.left}`);
    assert.ok(Math.abs(r.top - l.top) < 2 && Math.abs(l.top - e.top) < 2, "rail, list and editor do not share a top edge");

    // A helper drops its template into the record's notes; Cancel puts the saved record back.
    await editor.getByRole("button", { name: "Recall note", exact: true }).click();
    assert.match(await editor.getByRole("textbox", { name: "Notes" }).inputValue(), /Recall question:/);
    await editor.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal(await editor.getByRole("textbox", { name: "Notes" }).inputValue(), `Redo the enthalpy items ${stamp}`);

    // Enter in a field saves the change.
    await editor.getByRole("spinbutton", { name: "Minutes" }).fill("45");
    await editor.getByRole("spinbutton", { name: "Minutes" }).press("Enter");
    const edited = async () => (await sessions(day)).find((item) => item.notes === `Redo the enthalpy items ${stamp}`);
    for (let tries = 0; (await edited())?.duration_seconds !== 45 * 60; tries++) {
      assert.ok(tries < 50, "the edited minutes were not saved");
      await page.waitForTimeout(100);
    }
    assert.equal((await edited()).subject_id, subject.id);
    assert.equal((await edited()).project_id, concept.id);
    await editor.getByText("Ends 10:45", { exact: false }).waitFor();
    assert.equal(await row.getAttribute("aria-current"), "true", "saving lost the picked record");

    // L logs study in the same editor; it saves a manual record.
    const before = (await sessions()).length;
    await page.locator("body").click({ position: { x: 4, y: 4 } });
    await page.keyboard.press("l");
    const log = page.getByRole("complementary", { name: "Log study" });
    await log.waitFor();
    assert.equal(await log.getByRole("spinbutton", { name: "Minutes" }).inputValue(), "25");
    await log.getByRole("spinbutton", { name: "Minutes" }).fill("20");
    await log.getByRole("button", { name: /^Save changes/ }).click();
    for (let tries = 0; (await sessions()).length !== before + 1; tries++) {
      assert.ok(tries < 50, "Log study did not save a record");
      await page.waitForTimeout(100);
    }
    assert.ok((await sessions()).some((item) => item.duration_seconds === 20 * 60 && item.source === "manual"));
    // Logging moved the list to the new record's week and picked it.
    await page.getByRole("complementary", { name: "Edit record" }).waitFor();

    // ⋯ deletes the picked record.
    await previous.click();
    await previous.click();
    await loose.click();
    await editor.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Delete record" }).click();
    await loose.waitFor({ state: "detached" });
    assert.equal((await sessions(day)).some((item) => item.notes === `Loose notes ${stamp}`), false);

    // The themed calendar jumps back to today.
    await jump.click();
    const calendar = page.getByRole("dialog", { name: "Choose week" });
    await calendar.waitFor();
    await calendar.getByRole("button", { name: "Today", exact: true }).click();
    await row.waitFor({ state: "detached" });
    assert.equal(await list.getByRole("button", { name: "Next week" }).isDisabled(), true, "the current week can step into the future");

    // The rail's keys switch tools from anywhere outside a field; each helper keeps its action.
    await page.locator("body").click({ position: { x: 4, y: 4 } });
    await page.keyboard.press("c");
    assert.equal(await rail.getByRole("button", { name: "Recall note", exact: true }).getAttribute("aria-current"), "page");
    await page.getByRole("heading", { name: "Active recall" }).waitFor();
    assert.equal(await list.count(), 0, "the history list stays beside a helper");
    await page.keyboard.press("e");
    await page.getByRole("heading", { name: "Reflection" }).waitFor();
    await page.getByRole("button", { name: "Use reflection template" }).waitFor();
    await rail.getByRole("button", { name: "AI suggestions", exact: true }).focus();
    await page.keyboard.press("a");
    await page.getByRole("textbox", { name: "Selected text" }).waitFor();
    await page.keyboard.press("h");
    await list.waitFor();
    await page.keyboard.press("c");
    await page.getByRole("button", { name: "Use recall note template" }).click();
    const notes = page.getByRole("textbox", { name: "Session notes" });
    await notes.waitFor();
    assert.match(await notes.inputValue(), /Recall question:/);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Tools stacks the rail, list and editor at 390px with no sideways scroll", async () => {
    const stamp = Date.now();
    await seed(stamp);
    const { page, problems, context } = await open(PHONE);
    const rail = page.getByRole("navigation", { name: "Tools", exact: true });
    const list = page.getByRole("region", { name: "Study records" });
    await list.waitFor();
    await list.getByRole("button", { name: "Previous week" }).click();
    await list.getByRole("button", { name: "Previous week" }).click();
    await list.getByRole("button", { name: new RegExp(`^Enthalpy ${stamp}`) }).click();
    const editor = page.getByRole("complementary", { name: "Edit record" });
    await editor.waitFor();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 0, `the Tools tab scrolls sideways by ${overflow}px at 390px`);
    const [r, l, e] = await Promise.all([rect(rail), rect(list), rect(editor)]);
    assert.ok(r.bottom <= l.top + 1 && l.bottom <= e.top + 1, "rail, list and editor do not stack");
    for (const box of [r, l, e]) assert.ok(box.left >= 0 && box.right <= PHONE.width, "a Tools column leaves the viewport");
    for (const button of await rail.getByRole("button").all()) {
      const box = await rect(button);
      assert.ok(box.height >= 24 && box.width >= 24 && box.right <= PHONE.width, "a rail button is too small or clipped");
    }
    assert.deepEqual(problems, []);
    await context.close();
  });
});
