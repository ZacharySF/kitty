// Study → Exams in the real app over the synthetic demo workspace (app.mjs): a card an exam, with the steps before it.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, PHONE, startApp } from "./app.mjs";

let app;
before(async () => { app = await startApp(); });
after(() => app?.stop());
const workspace = () => app.kitty.request("/study");
async function until(check, what) {
  for (const start = Date.now(); !(await check()); ) {
    if (Date.now() - start > 8000) assert.fail(what);
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
}
async function seed(stamp) {
  const { stats } = await workspace();
  const day = (offset) => new Date(Date.parse(`${stats.today}T12:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
  const subject = (await app.kitty.request("/study/subjects", { name: `Planner ${stamp}`, color: "#40a080" })).item;
  await app.kitty.request("/study/exams", { title: `Exam ${stamp}`, subject_id: subject.id, exam_date: day(5), timezone: "UTC" });
  return { day, subject };
}
async function open(options = {}) {
  const opened = await app.open("study", { viewport: DESKTOP, timezoneId: "UTC", ...options });
  opened.page.on("dialog", (dialog) => dialog.accept());
  await opened.page.getByRole("navigation", { name: "Study tools" }).getByRole("button", { name: "Exams", exact: true }).click();
  return { ...opened, card: (title) => opened.page.getByRole("listitem", { name: title, exact: true }) };
}

describe("study exams", () => {
  test("steps are written, planned, ticked and moved on the exam's card", async () => {
    const stamp = Date.now();
    const { day } = await seed(stamp);
    const { page, problems, context, card } = await open();
    const exam = card(`Exam ${stamp}`);
    await exam.getByText("in 5 days").waitFor();
    const blocks = async () => (await workspace()).plans.filter((block) => block.title.includes(String(stamp)) || block.title === "Make a formula sheet").sort((a, b) => a.start.localeCompare(b.start));
    await exam.getByRole("textbox", { name: /^Add a step/ }).fill("Make a formula sheet");
    await page.keyboard.press("Enter");
    const step = exam.getByRole("checkbox", { name: "Make a formula sheet" });
    await step.waitFor();
    assert.equal((await blocks())[0].start.slice(0, 10), day(0));
    const refuse = (route) => route.fulfill({ status: 500, json: { error: "Not saved" } });
    await page.route("**/api/study/plan", refuse);
    await step.click();
    await page.getByRole("alert").getByText("Not saved").waitFor();
    await until(() => step.isEnabled(), "still busy");
    assert.equal(await step.isChecked(), false, "a step not saved stays ticked");
    await page.unroute("**/api/study/plan", refuse);
    await step.click();
    await until(async () => (await blocks())[0].done, "the tick was not saved");
    await until(() => step.isEnabled(), "still busy");
    await exam.getByRole("list").hover();
    await exam.getByRole("button", { name: /^More for Make a formula sheet/ }).click();
    await page.getByRole("menuitem", { name: "A day later" }).click();
    await until(async () => (await blocks())[0].start.slice(0, 10) === day(1), "the step did not move");

    await exam.getByRole("button", { name: `More for Exam ${stamp}` }).click();
    await page.getByRole("menuitem", { name: "Make a plan" }).click();
    const plan = page.getByRole("dialog", { name: "Make a plan" });
    await plan.getByRole("checkbox", { name: "Replace the plan it has" }).check();
    await plan.getByRole("textbox", { name: "First day" }).fill(day(1));
    await plan.getByLabel("Hours in all").fill("2");
    await plan.getByRole("button", { name: "Save plan" }).click();
    await until(async () => (await exam.getByRole("checkbox", { name: "Study 1h" }).count()) === 2, "two hours of an hour a day are not two steps");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Add exam takes a name and a day; the class filter and past exams choose what is shown", async () => {
    const stamp = Date.now();
    const { day, subject } = await seed(stamp);
    await app.kitty.request("/study/exams", { title: `Past ${stamp}`, subject_id: subject.id, exam_date: day(-3), timezone: "UTC" });
    const { page, problems, context, card } = await open();
    await page.getByRole("button", { name: "Add exam", exact: true }).click();
    const add = page.getByRole("dialog", { name: "Add exam" });
    await add.getByRole("textbox", { name: "Add exam" }).fill(`Quick ${stamp}`);
    await add.getByRole("button", { name: /Choose exam date$/ }).click();
    // It opens on the month an exam is likely in, two weeks on.
    const picker = page.getByRole("dialog", { name: "Choose exam date" });
    if (!(await picker.getByRole("button", { name: day(0), exact: true }).count())) await picker.getByRole("button", { name: "Previous month" }).click();
    await picker.getByRole("button", { name: day(0), exact: true }).click();
    await add.getByRole("textbox", { name: "Add exam" }).press("Enter");
    await card(`Quick ${stamp}`).getByText("Today", { exact: true }).waitFor();
    await page.getByRole("combobox", { name: "Class", exact: true }).click();
    await page.getByRole("option", { name: subject.name }).click();
    await card(`Quick ${stamp}`).waitFor({ state: "detached" });
    await card(`Exam ${stamp}`).waitFor();
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "Past exams" }).click();
    await card(`Past ${stamp}`).getByText("3 days ago").waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the cards fit a phone", async () => {
    await seed(Date.now());
    const { page, context } = await open({ viewport: PHONE });
    await page.getByRole("list", { name: "Exams", exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await context.close();
  });
});
