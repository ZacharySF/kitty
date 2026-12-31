// Home: the line he types into, what it finds and does, and what stands quietly around it while he does nothing.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, prefIs, startApp } from "./app.mjs";

let app;
before(async () => { app = await startApp(); });
after(() => app?.stop());

const open = (options = {}) => app.open("today", { viewport: DESKTOP, ...options });
const line = (page) => page.getByRole("textbox", { name: "Find, write down, plan or ask" });
const rikaLine = (page) => page.getByRole("textbox", { name: "Ask Rika" });
const cat = (page) => page.getByRole("button", { name: "Rika" });
const found = (page) => page.getByRole("list", { name: "Found" });
const word = (page) => page.locator(".drawn button");
/** A Thursday, so "tue" and "tuesday" both fall after it and resolve the same way every run. */
const pinned = (context) => context.clock.install({ time: new Date("2026-12-31T12:22:00") });
const at = (page, hash) => page.waitForFunction((hash) => location.hash === hash, hash);

test("typing anywhere on Home lands in the line and shows what is found", async () => {
  const { notebooks } = await app.kitty.request("/notes");
  await app.kitty.request("/documents", { title: "Synthetic meeting notes", content: "# Aim\nPlan the week.", format: "markdown", notebook_id: notebooks[0].id });
  const { page, problems, context } = await open();
  await line(page).waitFor();
  await page.mouse.click(700, 500);
  await page.keyboard.type("meeting notes");
  assert.equal(await line(page).inputValue(), "meeting notes");
  await found(page).getByText("Synthetic meeting notes").waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("Enter puts an entry in the calendar, keeps a note, or opens what was found; Ctrl Z brings back an entry and a note", async () => {
  const { notebooks } = await app.kitty.request("/notes");
  const paper = await app.kitty.request("/documents", { title: "Synthetic agenda page", content: "# Agenda", format: "markdown", notebook_id: notebooks[0].id });
  const { page, problems, context } = await open({ setup: pinned });
  await line(page).waitFor();
  // An entry: it goes into the calendar, stands there a moment, and Ctrl Z brings the words back.
  await line(page).fill("gym tue 9am");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /gym/i }).waitFor();
  await page.keyboard.press("Control+z");
  assert.equal(await line(page).inputValue(), "gym tue 9am");
  await page.getByRole("button", { name: /gym/i }).waitFor({ state: "detached" });
  // A note: kept as one, and Ctrl Z takes it back too.
  await line(page).fill("ask about late credit");
  await page.keyboard.press("Enter");
  await page.getByText("ask about late credit").waitFor();
  await page.getByText("Note").waitFor();
  await page.keyboard.press("Control+z");
  assert.equal(await line(page).inputValue(), "ask about late credit");
  // Open: the line empties and the found page's own address is opened.
  await line(page).fill("agenda page");
  await found(page).getByText("Synthetic agenda page").waitFor();
  await page.keyboard.press("Enter");
  await at(page, `#notes/${paper.id}`);
  assert.equal(await line(page).inputValue(), "");
  assert.deepEqual(problems, []);
  await context.close();
});

test("Tab changes the meaning shown; asking Rika gets her answer under the line", async () => {
  const { page, problems, context } = await open();
  await line(page).waitFor();
  await line(page).fill("add a task buy milk");
  const first = await word(page).innerText();
  await word(page).click();
  const second = await word(page).innerText();
  assert.notEqual(first, second, "the grey word did not change");
  await page.keyboard.press("Tab");
  const third = await word(page).innerText();
  assert.notEqual(second, third);
  // However it got there, "ask" sends it to Rika and her reply stands under the line.
  while ((await word(page).innerText()) !== "Ask") await page.keyboard.press("Tab");
  const sent = page.waitForRequest((request) => request.url().endsWith("/api/rika/messages"));
  await page.keyboard.press("Enter");
  assert.equal((await sent).postDataJSON().text, "add a task buy milk");
  await page.getByText("Added the task buy milk.").waitFor({ timeout: 15_000 });
  assert.deepEqual(problems, []);
  await context.close();
});

test("holding Space with nothing typed listens, and letting go sends what was heard; Space inside words just types one", async () => {
  const { page, problems, context } = await open();
  await line(page).waitFor();
  await page.keyboard.type("ab cd");
  assert.equal(await line(page).inputValue(), "ab cd", "a space between words did not type");
  await line(page).fill("");
  await page.keyboard.down(" ");
  await page.waitForFunction(() => document.querySelector(".stand .line")?.classList.contains("away"), null, { timeout: 15_000 });
  assert.equal(await line(page).inputValue(), "", "holding Space typed into the line");
  await page.keyboard.up(" ");
  await page.getByText("Added the task Read chapter 3.").waitFor({ timeout: 15_000 });
  assert.equal(await line(page).inputValue(), "Add a task Read chapter 3 tomorrow", "what was heard did not stand in the line");
  assert.deepEqual(problems, []);
  await context.close();
});

test("Rika's cat wakes for her own line and sleeps again; what is typed there goes to her, not the calendar or a note", async () => {
  const { page, problems, context } = await open();
  await cat(page).waitFor();
  assert.equal(await cat(page).getAttribute("aria-pressed"), "false");
  await cat(page).click();
  assert.equal(await cat(page).getAttribute("aria-pressed"), "true");
  await rikaLine(page).waitFor();
  await rikaLine(page).fill("add a task buy stamps");
  const sent = page.waitForRequest((request) => request.url().endsWith("/api/rika/messages"));
  await page.keyboard.press("Enter");
  assert.equal((await sent).postDataJSON().text, "add a task buy stamps");
  await page.getByText("Added the task buy stamps.").waitFor({ timeout: 15_000 });
  await cat(page).click();
  assert.equal(await cat(page).getAttribute("aria-pressed"), "false");
  await rikaLine(page).waitFor({ state: "detached" });
  assert.deepEqual(problems, []);
  await context.close();
});

test("ticking a due thing takes it away, and Ctrl Z brings it back", async () => {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const created = await app.kitty.request("/calendar/tasks", { title: "Synthetic errand", due: new Date().toISOString(), timezone, priority: "normal", status: "todo" });
  const { page, problems, context } = await open();
  const box = page.getByRole("checkbox", { name: "Done: Synthetic errand" });
  await box.waitFor();
  await box.click();
  await box.waitFor({ state: "detached" });
  await page.keyboard.press("Control+z");
  await box.waitFor();
  assert.equal(await box.isChecked(), false);
  await app.kitty.request("/calendar/tasks", { id: created.id, revision: created.revision, delete: true });
  assert.deepEqual(problems, []);
  await context.close();
});

test("pressing a mode changes what Home may tell; pressing the one you are in brings the sidebar", async () => {
  const { page, problems, context, prefs } = await open();
  const modes = page.getByRole("navigation", { name: "Modes" });
  await modes.getByRole("button", { name: "Student", exact: true }).waitFor();
  assert.equal(await modes.getByRole("button", { name: "Student", exact: true }).getAttribute("aria-current"), "true");
  await modes.getByRole("button", { name: "Work", exact: true }).click();
  await page.waitForFunction(() => document.querySelector('nav[aria-label="Modes"] [aria-current="true"]')?.textContent === "Work");
  await prefIs(() => prefs.ui.home.mode, "work");
  assert.equal(await page.locator(".side.out").count(), 0);
  await modes.getByRole("button", { name: "Work", exact: true }).click();
  await page.locator(".side.out").waitFor();
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector(".side.out"));
  assert.deepEqual(problems, []);
  await context.close();
});

test("what waits for his yes and news about jobs stand only while there is some; an empty day has only the line and the cat; typing fades all of it", async () => {
  const empty = (context) => Promise.all([
    context.route("**/api/rika/history*", (route) => route.fulfill({ json: { items: [], has_more: false, next_before: null } })),
    context.route("**/api/calendar?*", (route) => route.fulfill({ json: { events: [], tasks: [] } })),
    context.route("**/api/reminders", (route) => route.fulfill({ json: { due: [], upcoming: [] } })),
    context.route("**/api/mail", (route) => route.fulfill({ json: { client_present: false, token_present: false, ready: false, last_check: null, proposals: [] } })),
    context.route("**/api/jobs?*", (route) => (new URL(route.request().url()).searchParams.get("view") === "inbox" ? route.fulfill({ json: { jobs: [], total: 0 } }) : route.continue())),
  ]);
  const bare = await open({ build: { ui: { home: { mode: "work" } } }, setup: empty });
  await cat(bare.page).waitFor();
  await line(bare.page).waitFor();
  for (const label of ["Due", "News about jobs", "Letters to send"]) assert.equal(await bare.page.getByRole("list", { name: label }).getByRole("listitem").count(), 0, label);
  assert.equal(await bare.page.locator(".edges button").count(), 0, "something stands at the edges on an empty day");
  assert.deepEqual(bare.problems, []);
  await bare.context.close();

  const full = (context) => Promise.all([
    context.route("**/api/rika/history*", (route) => route.fulfill({ json: { items: [
      { kind: "approval", id: 9, message_id: 8, tool: "start_agent", summary: "Start omp in a herdr pane", detail: "", cost_usd: 0.1, status: "pending", created_at: new Date().toISOString() },
    ], has_more: false, next_before: null } })),
    context.route("**/api/calendar?*", (route) => route.fulfill({ json: { events: [], tasks: [] } })),
    context.route("**/api/reminders", (route) => route.fulfill({ json: { due: [], upcoming: [] } })),
    context.route("**/api/mail", (route) => route.fulfill({ json: { client_present: true, token_present: true, ready: true, last_check: null, proposals: [
      { event_id: 1, job_id: 2, company: "Globex", title: "Backend Intern", to_status: "oa" },
    ] } })),
    context.route("**/api/jobs?*", (route) => (new URL(route.request().url()).searchParams.get("view") === "inbox" ? route.fulfill({ json: { jobs: [], total: 0 } }) : route.continue())),
  ]);
  const { page, problems, context } = await open({ build: { ui: { home: { mode: "work" } } }, setup: full });
  await line(page).waitFor();
  await page.getByRole("button", { name: "Start omp in a herdr pane" }).waitFor();
  await page.getByRole("list", { name: "News about jobs" }).getByText("Backend Intern").waitFor();
  const edges = page.locator(".edges");
  assert.equal(await edges.evaluate((node) => node.classList.contains("away")), false);
  await page.mouse.click(700, 500);
  await page.keyboard.type("x");
  await page.waitForFunction(() => document.querySelector(".edges")?.classList.contains("away"));
  assert.equal(await edges.getAttribute("inert"), "");
  assert.deepEqual(problems, []);
  await context.close();
});

describe("petals", () => {
  test("they fall behind Home; a page's pane would hide them, so none are drawn there", async () => {
    const { page, problems, context } = await open({ build: { ui: { appearance: { background: "petals" } } } });
    const falling = () => page.evaluate(() => document.getAnimations().filter((animation) => animation.playState === "running" && animation.effect.target.closest("[data-petals]")).length);
    await page.locator("[data-petals]").waitFor({ state: "attached" });
    assert.ok(await falling() > 0, "nothing falls on Home");
    await page.evaluate(() => { location.hash = "#goals"; });
    await page.getByRole("heading", { level: 1, name: "Goals" }).waitFor();
    assert.equal(await falling(), 0, "petals still move behind a page that hides them");
    assert.deepEqual(problems, []);
    await context.close();
  });
});
