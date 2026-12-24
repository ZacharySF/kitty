// Study → Today in the real app over the synthetic demo workspace (app.mjs): the classes as cards, the running timer in
// their place, and what is to do beside them.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, PHONE, rect, startApp } from "./app.mjs";

let app;
const seed = {};
const stamp = Date.now() % 1000;
const CHEM = `CHEM ${100 + (stamp % 800)} General chemistry`;
const MATH = "MATH 152 Engineering math";
before(async () => { app = await startApp(); });
after(() => app?.stop());
const workspace = () => app.kitty.request("/study");
beforeEach(async () => {
  const { timer } = await workspace();
  if (timer.status !== "idle") await app.kitty.request("/study/timer", { action: "stop", revision: timer.revision, request_id: crypto.randomUUID() });
});
async function until(check, what) {
  for (const start = Date.now(); !(await check()); ) {
    if (Date.now() - start > 8000) assert.fail(what);
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
}
async function open(options = {}) {
  const opened = await app.open("study", { viewport: DESKTOP, timezoneId: "UTC", ...options });
  const { page } = opened;
  page.on("dialog", (dialog) => dialog.accept());
  return {
    ...opened, tabs: page.getByRole("navigation", { name: "Study tools" }), classes: page.getByRole("list", { name: "Classes" }),
    panel: page.getByRole("region", { name: "Session timer" }), todo: page.getByRole("region", { name: "To do" }),
  };
}
const titles = (todo) => todo.getByRole("button", { name: /^Edit / }).allTextContents();
const calm = (page) => page.evaluate(() => document.activeElement?.blur?.());

test("with no class yet Study asks for one and nothing else; adding it makes its card", async () => {
  const { page, problems, context, classes, todo } = await open();
  await page.getByRole("heading", { name: "Add a class to start studying" }).waitFor();
  assert.equal(await todo.count(), 0);
  // A task without a class is still to do, and T writes the next one.
  await app.kitty.request("/study/tasks", { action: "save", title: "Loose task", subject_id: null, priority: "normal", due_date: null, done: false, checklist: [] });
  await page.reload();
  await until(async () => (await titles(todo)).join() === "Loose task", "a task without a class is hidden");
  await calm(page);
  await page.keyboard.press("t");
  await page.keyboard.type("Second");
  await page.keyboard.press("Enter");
  await until(async () => (await titles(todo)).includes("Second"), "T does nothing before the first class");
  for (const { id, revision } of (await workspace()).tasks) await app.kitty.request("/study/tasks", { action: "delete", id, revision });
  await page.getByRole("button", { name: "Add a class" }).click();
  await page.getByRole("textbox", { name: "Add class" }).fill(CHEM);
  await page.keyboard.press("Enter");
  await classes.getByRole("button", { name: CHEM, exact: true }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

describe("study today", () => {
  before(async () => {
    const save = async (kind, body) => (await app.kitty.request(`/study/${kind}`, { action: "save", ...body })).item;
    const { stats, subjects } = await workspace();
    const day = (offset) => new Date(Date.parse(`${stats.today}T12:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
    const chem = subjects.find((item) => item.name === CHEM);
    const math = await save("subjects", { name: MATH, color: "#3a9ad9" });
    const task = (title, subject, extra = {}) => save("tasks", { title, subject_id: subject.id, priority: "normal", due_date: null, done: false, checklist: [], ...extra });
    const lab = await task("Lab write-up", chem, { due_date: day(0) });
    const set = await task("Problem set 7", chem, { priority: "high", checklist: [{ id: "c1", text: "ICE tables", done: false }] });
    const webwork = await task("Webwork 9", math);
    await save("exams", { title: "Final", subject_id: chem.id, exam_date: day(20), timezone: "UTC" });
    await app.kitty.request("/study/sessions", { request_id: crypto.randomUUID(), started_at: `${stats.today}T00:00:00+00:00`, timezone: "UTC", duration_seconds: 60, subject_id: math.id });
    Object.assign(seed, { chem, math, lab, set, webwork });
  });

  test("a card chooses its class for every tab and again shows all", async () => {
    const { page, problems, context, classes, todo, tabs } = await open();
    const card = classes.getByRole("button", { name: CHEM, exact: true });
    await until(async () => (await titles(todo)).length === 3, "Today leaves out a class's task");
    await classes.getByText("Final", { exact: true }).waitFor();
    await card.click();
    await until(async () => (await titles(todo)).join() === "Problem set 7,Lab write-up", "the chosen class shows others' tasks");
    await page.getByRole("region", { name: "Exams" }).getByRole("button", { name: /^Final/ }).waitFor();
    await tabs.getByRole("button", { name: "Exams", exact: true }).click();
    const picked = page.getByRole("combobox", { name: "Class", exact: true });
    assert.match(await picked.textContent(), /CHEM/);
    await page.reload();
    await until(async () => (await card.getAttribute("aria-pressed")) === "true", "the choice was forgotten");
    await card.click();
    await until(async () => (await titles(todo)).length === 3, "a second press does not show all");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("play starts a focus on its class in the cards' place; pause, resume, stop; the chosen filter is untouched", async () => {
    const { page, problems, context, classes, panel, todo } = await open();
    await page.getByRole("button", { name: `Start ${CHEM}` }).click();
    await panel.getByRole("heading", { name: CHEM.split(" General")[0] }).waitFor();
    await panel.getByText("Focus 1", { exact: true }).waitFor();
    assert.equal(await classes.count(), 0, "the cards stand beside the running timer");
    assert.equal((await workspace()).timer.subject_id, seed.chem.id);
    assert.match(await panel.getByRole("timer").textContent(), /^2[45]:\d\d$/);
    assert.equal((await titles(todo)).length, 3);
    await panel.getByRole("button", { name: "Pause" }).click();
    await panel.getByText("Focus 1, paused").waitFor();
    await calm(page);
    await page.keyboard.press(" ");
    await panel.getByRole("button", { name: "Pause" }).waitFor();
    await page.keyboard.press("p");
    await panel.getByRole("button", { name: "Resume" }).waitFor();
    await calm(page);
    await page.keyboard.press("s");
    await classes.waitFor();
    assert.equal((await workspace()).timer.status, "idle");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a second focus counts on, and a break offers Skip break", async () => {
    let phase = { phase: "focus", cycle: 1 };
    const { page, context, panel } = await open({ setup: (context) => context.route(/\/api\/study\?/, async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      Object.assign(json.timer, { status: "paused", remaining_seconds: 600, duration_seconds: 1500, session_id: "s", phase_id: "p", subject_id: seed.math.id }, phase);
      await route.fulfill({ response, json });
    }) });
    await panel.getByText("Focus 2, paused").waitFor();
    assert.equal(await panel.getByRole("timer").textContent(), "10:00");
    assert.equal(await panel.getByRole("button", { name: "Skip break" }).count(), 0);
    phase = { phase: "short_break", cycle: 2 };
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("kitty-study-changed")));
    await panel.getByRole("button", { name: "Skip break" }).waitFor();
    await context.close();
  });

  test("a tick can be undone in place, a checklist ticks, T adds a task to the chosen class, a title opens the editor", async () => {
    const { page, problems, context, classes, todo } = await open();
    await classes.getByRole("button", { name: CHEM, exact: true }).click();
    const saved = async (id) => (await workspace()).tasks.find((task) => task.id === id);
    const lab = todo.getByRole("checkbox", { name: "Lab write-up" });
    await lab.click();
    await until(async () => (await saved(seed.lab.id)).done, "the tick was not saved");
    await until(() => lab.isEnabled(), "still busy");
    await lab.click();
    await until(async () => !(await saved(seed.lab.id)).done, "the tick was not undone");
    await until(() => lab.isEnabled(), "still busy");
    await todo.getByRole("checkbox", { name: "ICE tables" }).click();
    await until(async () => (await saved(seed.set.id)).checklist[0].done, "the checklist tick was not saved");
    await until(() => lab.isEnabled(), "still busy");
    await calm(page);
    await page.keyboard.press("t");
    await page.keyboard.type("Titration curves");
    await page.keyboard.press("Enter");
    await until(async () => (await titles(todo)).includes("Titration curves"), "T and Enter did not add the task");
    assert.equal((await workspace()).tasks.find((task) => task.title === "Titration curves").subject_id, seed.chem.id);
    await todo.getByRole("button", { name: "Edit Titration curves" }).click();
    await page.getByRole("dialog", { name: "Edit task" }).getByRole("button", { name: "Delete" }).click();
    await until(async () => !(await titles(todo)).includes("Titration curves"), "Delete left the task");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a ticked task keeps its place; finished ones open under the list to be unticked, and a search hit opens its task", async () => {
    const more = [];
    for (let index = 0; index < 9; index += 1) more.push((await app.kitty.request("/study/tasks", { action: "save", title: `Extra ${index}`, subject_id: seed.math.id, priority: "low", due_date: null, done: false, checklist: [] })).item);
    const { page, problems, context, todo, tabs } = await open();
    await until(async () => (await titles(todo)).length === 8, "the list is not cut at eight");
    const order = await titles(todo);
    await todo.getByRole("checkbox", { name: "Lab write-up" }).click();
    await until(async () => (await workspace()).tasks.find((task) => task.id === seed.lab.id).done, "the tick was not saved");
    await page.waitForTimeout(300);
    assert.deepEqual(await titles(todo), order, "the ticked task moved");
    await tabs.getByRole("button", { name: "Notes", exact: true }).click();
    await tabs.getByRole("button", { name: "Today", exact: true }).click();
    assert.equal((await titles(todo)).includes("Lab write-up"), false);
    await todo.getByRole("button", { name: "1 done", exact: true }).click();
    await todo.getByRole("checkbox", { name: "Lab write-up" }).click();
    await until(async () => !(await workspace()).tasks.find((task) => task.id === seed.lab.id).done, "a finished task cannot be unticked");
    await until(async () => (await titles(todo)).join() === order.join(), "the unticked task is not back in its place");

    // The palette leaves the hit's id and goes to Study, here while Study is already open.
    await page.keyboard.press("Control+k");
    await page.keyboard.type("Webwork 9");
    await page.getByRole("option", { name: /Webwork 9/ }).click();
    const drawer = page.getByRole("dialog", { name: "Edit task" });
    await drawer.waitFor();
    assert.equal(await drawer.getByRole("textbox", { name: "Title" }).inputValue(), "Webwork 9");
    assert.deepEqual(problems, []);
    await context.close();
    for (const { id } of more) await app.kitty.request("/study/tasks", { action: "delete", id, revision: (await workspace()).tasks.find((task) => task.id === id).revision });
  });

  test("a tick that is not saved comes off again: a task, its checklist, a timer setting", async () => {
    const { page, context, todo } = await open();
    await page.route(/\/api\/study\/(tasks|settings)$/, (route) => route.fulfill({ status: 500, json: { error: "Not saved" } }));
    const settings = async () => { await page.getByRole("button", { name: "More", exact: true }).click(); await page.getByRole("menuitem", { name: "Timer settings" }).click(); };
    const refused = async (box) => {
      const before = await box.isChecked();
      await box.click();
      await page.getByRole("alert").getByText("Not saved").waitFor();
      await until(() => box.isEnabled(), "still busy");
      assert.equal(await box.isChecked(), before, "the box shows what was not saved");
      await page.getByRole("button", { name: "Dismiss message" }).click();
    };
    await refused(todo.getByRole("checkbox", { name: "Lab write-up" }));
    await refused(todo.getByRole("checkbox", { name: "ICE tables" }));
    await settings();
    await refused(page.getByRole("checkbox", { name: "Sound at phase end" }));
    await context.close();
  });

  test("tasks written faster than they save keep every letter, and one that fails comes back", async () => {
    const { page, context, todo } = await open();
    let fail = false;
    await page.route("**/api/study/tasks", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await (fail ? route.fulfill({ status: 500, json: { error: "Not saved" } }) : route.continue());
    });
    const field = todo.getByRole("textbox", { name: "Add a task" });
    await field.focus();
    await page.keyboard.type("First quick");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Second quick");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Third");
    await until(async () => (await titles(todo)).includes("Second quick"), "the second task was lost");
    assert.ok((await titles(todo)).includes("First quick"));
    assert.equal(await field.inputValue(), "Third");
    fail = true;
    await page.keyboard.press("Enter");
    assert.equal(await field.inputValue(), "");
    await until(async () => (await field.inputValue()) === "Third", "the unsaved task was dropped");
    await context.close();
    for (const { id, revision, title } of (await workspace()).tasks) if (/quick$/.test(title)) await app.kitty.request("/study/tasks", { action: "delete", id, revision });
  });

  for (const motion of ["calm", "reduced"]) test(`the panel ${motion === "reduced" ? "does not fade with the app's motion off" : "fades in"}`, async () => {
    const { page, context, panel } = await open({ build: { ui: { appearance: { motion } } }, setup: (context) => context.addInitScript(() => {
      window.fades = 0;
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (...args) { if (this.matches(".swap")) window.fades += 1; return animate.apply(this, args); };
    }) });
    await page.getByRole("button", { name: `Start ${MATH}` }).waitFor();
    await page.evaluate(() => { window.fades = 0; });
    await page.getByRole("button", { name: `Start ${MATH}` }).click();
    await panel.waitFor();
    assert.equal(await page.evaluate(() => window.fades > 0), motion !== "reduced");
    await context.close();
  });

  test("a timer press from the sidebar that fails says so in the panel until the timer answers again", async () => {
    const { page, context, panel } = await open();
    await page.getByRole("button", { name: `Start ${MATH}` }).click();
    await panel.waitFor();
    const press = () => page.evaluate(async () => { await (await import("/src/lib/studyTimer.svelte.ts")).studyTimer.act("pause"); });
    await page.route("**/api/study/timer", (route) => route.request().method() === "POST" ? route.fulfill({ status: 409, json: { error: "Changed on another device" } }) : route.continue());
    await press();
    await panel.getByRole("alert").getByText("Changed on another device").waitFor();
    await panel.getByRole("alert").waitFor({ state: "detached" });
    await page.route("**/api/study/timer", (route) => route.abort());
    await press();
    await panel.getByRole("alert").waitFor();
    await page.unroute("**/api/study/timer");
    await panel.getByRole("alert").waitFor({ state: "detached" });
    await context.close();
  });

  test("the session length is in the header; the break is in Timer settings", async () => {
    const { page, context } = await open();
    const before = (await workspace()).settings;
    await page.getByRole("combobox", { name: "Session length" }).click();
    await page.getByRole("option", { name: "45 min" }).click();
    await until(async () => (await workspace()).settings.focus_seconds === 2700, "the length was not saved");
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "Timer settings" }).click();
    await page.getByRole("combobox", { name: "Break length" }).click();
    await page.getByRole("option", { name: "15 min" }).click();
    await until(async () => (await workspace()).settings.short_break_seconds === 900, "the break was not saved");
    await app.kitty.request("/study/settings", { ...before, revision: (await workspace()).settings.revision });
    await context.close();
  });

  test("on a phone the cards, then the running panel, stand over To do, and nothing scrolls sideways", async () => {
    const { page, context, classes, panel, todo } = await open({ viewport: PHONE });
    await classes.waitFor();
    assert.ok((await rect(classes)).bottom <= (await rect(todo)).top);
    await page.getByRole("button", { name: `Start ${MATH}` }).click();
    await panel.waitFor();
    const [run, list] = [await rect(panel), await rect(todo)];
    assert.ok(run.bottom <= list.top && run.width > 330, "the panel does not fill the width above To do");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await context.close();
  });
});
