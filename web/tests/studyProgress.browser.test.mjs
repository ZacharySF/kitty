// Study → Progress in the real app over the synthetic demo workspace (app.mjs): a week as one chart in the
// classes' colours, its total toward the goal, and its sessions. Sessions stand in fixed past weeks.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, PHONE, startApp } from "./app.mjs";

let app;
const STAMP = Date.now();
const MAJOR = `Major ${STAMP}`;
const MINOR = `Minor ${STAMP}`;
before(async () => {
  app = await startApp();
  const post = async (path, body) => (await app.kitty.request(`/study/${path}`, body)).item;
  const major = await post("subjects", { name: MAJOR, color: "#d05080" });
  const minor = await post("subjects", { name: MINOR, color: "#3070e0" });
  const concept = await post("projects", { name: "Enthalpy", subject_id: major.id });
  for (const [subject, minutes, at, extra] of [[major, 50, "2026-01-14T10:00", { project_id: concept.id }], [minor, 20, "2026-01-14T14:00", { notes: "Limits\nmore" }], [major, 30, "2026-01-15T10:00"], [major, 40, "2026-01-07T10:00"]])
    await app.kitty.request("/study/sessions", { request_id: crypto.randomUUID(), started_at: `${at}:00+00:00`, timezone: "UTC", duration_seconds: minutes * 60, subject_id: subject.id, ...extra });
  await post("targets", { title: `Major weekly ${STAMP}`, period: "weekly", minutes: 120, subject_id: major.id });
});
after(() => app?.stop());

const sessions = async (date) => (await app.kitty.request(`/study?period=week${date ? `&date=${date}` : ""}`)).sessions;
async function until(check, what) {
  for (const start = Date.now(); !(await check()); ) {
    if (Date.now() - start > 6000) assert.fail(what);
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
}
async function open(options = {}) {
  const opened = await app.open("study", { viewport: DESKTOP, timezoneId: "UTC", ...options });
  opened.page.on("dialog", (dialog) => dialog.accept());
  await opened.page.getByRole("navigation", { name: "Study tools" }).getByRole("button", { name: "Progress", exact: true }).click();
  const progress = opened.page.getByRole("region", { name: "Progress", exact: true });
  return { ...opened, progress, list: progress.getByRole("list", { name: "Sessions" }), total: progress.getByTestId("progress-total") };
}
/** Steps back through the date button's calendar to `date`. */
async function jump(page, progress, date) {
  await progress.getByRole("button", { name: /Choose week$/ }).click();
  const calendar = page.getByRole("dialog", { name: "Choose week" });
  const day = calendar.getByRole("button", { name: date, exact: true });
  for (let step = 0; step < 24 && !(await day.count()); step += 1) await calendar.getByRole("button", { name: "Previous month" }).click();
  await day.click();
}

describe("study progress", () => {
  test("the chosen week shows each day by class, its total and its sessions; a class shows its own against its goal; ‹ › step the weeks", async () => {
    const { page, problems, context, progress, list, total } = await open();
    await jump(page, progress, "2026-01-14");
    const wednesday = progress.getByRole("img", { name: `Wed, Jan 14: ${MAJOR} 50m, ${MINOR} 20m` });
    await wednesday.waitFor();
    assert.deepEqual(await wednesday.locator("i").evaluateAll((bars) => bars.map((bar) => getComputedStyle(bar).backgroundColor)), ["rgb(208, 80, 128)", "rgb(48, 112, 224)"], "a day is not in the classes' colours");
    await progress.getByRole("img", { name: "Tue, Jan 13: none" }).waitFor();
    assert.equal(await total.textContent(), "1h 40m");
    await until(async () => (await list.getByRole("listitem").count()) === 3, "the week's three sessions are not listed");
    await list.getByRole("button", { name: /Enthalpy/ }).waitFor();
    await list.getByRole("button", { name: /Limits/ }).waitFor();

    const pick = async (name) => {
      await page.getByRole("combobox", { name: "Class", exact: true }).click();
      await page.getByRole("option", { name }).click();
    };
    await pick(MAJOR);
    await until(async () => (await total.textContent()) === "1h 20m", "the total is not the class's own");
    await progress.getByRole("button", { name: "of 2h" }).waitFor();
    assert.equal(await list.getByRole("listitem").count(), 2);
    await pick(MINOR);
    await progress.getByRole("button", { name: "Set a goal" }).click();
    const goal = page.getByRole("dialog", { name: "New goal" });
    assert.match(await goal.getByRole("combobox", { name: "Class" }).textContent(), new RegExp(MINOR));
    await goal.getByRole("button", { name: "Cancel" }).click();
    await goal.waitFor({ state: "detached" });
    await pick("All classes");

    await progress.getByRole("button", { name: "Previous week" }).click();
    await until(async () => (await total.textContent()) === "40m", "‹ did not go a week back");
    await progress.getByRole("button", { name: "Next week" }).click();
    await until(async () => (await total.textContent()) === "1h 40m", "› did not come back");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a goal is hours a week; every goal there is, an old daily one too, is listed to change or delete", async () => {
    const { page, problems, context, progress } = await open();
    const targets = async () => (await app.kitty.request("/study")).targets;
    await app.kitty.request("/study/targets", { title: `Old daily ${STAMP}`, period: "daily", minutes: 60, project_id: (await app.kitty.request("/study")).projects[0].id });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("kitty-study-changed")));
    const goals = progress.getByRole("list", { name: "Goals" });
    await goals.getByRole("button", { name: new RegExp(`Major weekly ${STAMP}.*2h a week`) }).waitFor();
    const old = goals.getByRole("button", { name: new RegExp(`Old daily ${STAMP}.*1h a day`) });
    await old.click();
    const edit = page.getByRole("dialog", { name: "Edit goal" });
    await edit.getByRole("spinbutton", { name: "Hours a day" }).fill("1.5");
    await edit.getByRole("button", { name: "Save", exact: true }).click();
    await edit.waitFor({ state: "detached" });
    assert.deepEqual((await targets()).filter((goal) => goal.period === "daily").map((goal) => goal.minutes), [90]);
    await goals.getByRole("button", { name: /1h 30m a day/ }).click();
    await edit.getByRole("button", { name: "Delete" }).click();
    await until(async () => (await targets()).every((goal) => goal.period === "weekly"), "the old goal cannot be deleted");

    await progress.getByRole("button", { name: "Set a goal" }).click();
    const fresh = page.getByRole("dialog", { name: "New goal" });
    assert.equal(await fresh.getByText("Daily", { exact: true }).count(), 0);
    assert.equal(await fresh.getByRole("spinbutton", { name: "Hours a week" }).inputValue(), "10");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("no day after today can be asked for", async () => {
    const { page, context, progress } = await open();
    const { today } = (await app.kitty.request("/study")).stats;
    const next = new Date(Date.parse(`${today}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    await progress.getByRole("button", { name: /Choose week$/ }).click();
    const calendar = page.getByRole("dialog", { name: "Choose week" });
    const tomorrow = calendar.getByRole("button", { name: next, exact: true });
    if (!(await tomorrow.count())) await calendar.getByRole("button", { name: "Next month" }).click();
    assert.equal(await tomorrow.isDisabled(), true);
    await calendar.getByRole("button", { name: today, exact: true }).focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await until(async () => (await progress.textContent()).includes("This week"), "the arrow keys left this week");
    await context.close();
  });

  test("L logs study and a day's streak follows; a session opens, changes and is deleted", async () => {
    const { page, problems, context, progress, list } = await open();
    const before = (await sessions()).length;
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.keyboard.press("l");
    const log = page.getByRole("dialog", { name: "Log study" });
    await log.getByRole("button", { name: "Cancel" }).click();
    await log.waitFor({ state: "detached" });
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: /^Log study/ }).click();
    // An hour just studied began an hour ago: a longer session never ends in the future.
    await log.getByRole("spinbutton", { name: "Minutes" }).fill("60");
    await log.getByRole("textbox", { name: "Notes" }).fill(`Logged ${STAMP}`);
    await log.getByRole("button", { name: "Save", exact: true }).click();
    await log.waitFor({ state: "detached" });
    assert.equal((await sessions()).length, before + 1);
    // Three finished days in a row are counted.
    const { stats } = await app.kitty.request("/study");
    for (const back of [1, 2]) await app.kitty.request("/study/sessions", { request_id: crypto.randomUUID(), started_at: `${new Date(Date.parse(`${stats.today}T10:00:00Z`) - back * 86_400_000).toISOString()}`, timezone: "UTC", duration_seconds: 600 });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("kitty-study-changed")));
    const streak = (await app.kitty.request("/study")).stats.daily_streak;
    assert.ok(streak >= 3);
    await until(async () => (await progress.textContent()).includes(`${streak}days in a row`), "the streak is not shown");

    const row = list.getByRole("button", { name: new RegExp(`Logged ${STAMP}`) });
    await row.click();
    const editor = page.getByRole("dialog", { name: "Edit session" });
    assert.equal(await editor.getByRole("spinbutton", { name: "Minutes" }).inputValue(), "60");
    await editor.getByRole("spinbutton", { name: "Minutes" }).fill("35");
    await editor.getByRole("spinbutton", { name: "Minutes" }).press("Enter");
    await editor.waitFor({ state: "detached" });
    await row.filter({ hasText: "35m" }).click();
    await editor.getByRole("button", { name: "Delete" }).click();
    await row.waitFor({ state: "detached" });
    assert.ok(!(await sessions()).some((session) => session.notes === `Logged ${STAMP}`));
    assert.deepEqual(problems, []);
    await context.close();
  });

  for (const viewport of [DESKTOP, PHONE]) test(`at ${viewport.width}px a long class name stays inside its row and nothing scrolls sideways`, async () => {
    const long = `Advanced organic chemistry: reaction mechanisms and synthesis ${viewport.width} ${STAMP}`;
    const { item } = await app.kitty.request("/study/subjects", { name: long, color: "#3070e0" });
    await app.kitty.request("/study/sessions", { request_id: crypto.randomUUID(), started_at: `2026-02-1${viewport === PHONE ? 1 : 0}T09:00:00+00:00`, timezone: "UTC", duration_seconds: 95 * 60, subject_id: item.id, notes: "Reading the whole of the chapter on nucleophilic substitution, twice, with every margin note copied out" });
    const { page, context, progress, list } = await open({ viewport });
    await jump(page, progress, "2026-02-11");
    await list.getByRole("listitem").first().waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const outside = await list.evaluate((node) => { const right = node.getBoundingClientRect().right; return [...node.querySelectorAll("span")].some((part) => part.getBoundingClientRect().right > right + 0.5); });
    assert.equal(outside, false, "a row runs out of the page");
    await context.close();
  });
});
