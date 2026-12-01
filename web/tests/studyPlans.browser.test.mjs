// Study → Exams & plans in a real browser against the disposable synthetic backend
// (`kitty-web --demo`); no private workspace is read. Two views of one plan, a build
// preference (ui.study.plans_view): Timeline is countdown tiles over a two-week Gantt whose
// picked block or return drives the bar below it; Agenda lists each day with returns graded in
// place, the countdowns and the load in a side rail. Every exam, block and return is synthetic.
// Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/studyPlans.browser.test.mjs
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
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
  await kitty?.stop();
});

/** `offset` days from the server's today. */
async function dayFn() {
  const { stats } = await kitty.request("/study");
  return (offset) => new Date(Date.parse(`${stats.today}T12:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
}

/**
 * A subject, an exam five days out and, unless `plan` is false, two 60-minute blocks for it from
 * tomorrow, plus a finished session whose spaced return is due today. Names carry `stamp`.
 */
async function seed(stamp, { plan = true } = {}) {
  const day = await dayFn();
  let { timer } = await kitty.request("/study/timer");
  if (timer.status !== "idle") ({ timer } = await kitty.request("/study/timer", { action: "stop", revision: timer.revision, request_id: crypto.randomUUID() }));
  const subject = (await kitty.request("/study/subjects", { name: `Planner ${stamp}`, color: "#40a080" })).item;
  const exam = (await kitty.request("/study/exams", { title: `Exam ${stamp}`, subject_id: subject.id, exam_date: day(5), timezone: "UTC" })).item;
  if (plan)
    await kitty.request("/study/generate-plan", { exam_id: exam.id, exam_revision: exam.revision, start_date: day(1), minutes: 120, block_minutes: 60, local_time: "17:00", replace: false });
  const responses = Array(14).fill("");
  responses[4] = `Return ${stamp}`;
  ({ timer } = await kitty.request("/study/timer"));
  ({ timer } = await kitty.request("/study/timer", { action: "start", revision: timer.revision, request_id: crypto.randomUUID(), subject_id: subject.id, guide: { checked: Array(14).fill(false), responses, reflection: "", next_review: day(0) } }));
  await kitty.request("/study/timer", { action: "stop", revision: timer.revision, request_id: crypto.randomUUID() });
  return { day, subject, exam };
}

/** Study → Exams & plans on a fresh profile whose build layer starts on `view`. */
async function open(view, viewport = DESKTOP) {
  const context = await browser.newContext({ viewport });
  await kitty.authorize(context);
  await context.route("**/api/account", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } })
      : route.continue(),
  );
  await context.route("**/api/rika/alerts", (route) => route.fulfill({ json: { alerts: [] } }));
  const prefs = await routeBuild(context, { ui: { study: { plans_view: view } } });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("#study", base).href);
  await page.getByRole("navigation", { name: "Study tools" }).getByRole("button", { name: "Exams & plans", exact: true }).click();
  return { page, problems, context, prefs };
}

async function until(check, what, timeout = 5000) {
  for (const start = Date.now(); !(await check()); ) {
    if (Date.now() - start > timeout) assert.fail(what);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** How many of `blocks` sit in each of `row`'s day cells. */
const perCell = (row, name) =>
  row.getByRole("cell").evaluateAll((cells, name) => cells.map((cell) => [...cell.querySelectorAll("button")].filter((b) => b.getAttribute("aria-label")?.startsWith(name)).length), name);

describe("study plans: Timeline", () => {
  test("countdown tiles over a two-week Gantt: pick a block and the bar marks it done or starts it; drag or Alt+arrows move it; heavy days and returns show on their rows", async () => {
    const stamp = Date.now();
    await seed(stamp);
    const { page, problems, context } = await open("timeline");
    const view = page.getByRole("region", { name: "Timeline to exams" });

    const tile = view.getByRole("region", { name: "Exam countdowns" }).getByRole("article").filter({ hasText: `Exam ${stamp}` });
    await tile.waitFor();
    assert.match(await tile.textContent(), /5\s*days/);
    assert.match(await tile.textContent(), /0\/2 blocks/);
    assert.equal(await tile.getByRole("button", { name: `Edit exam Exam ${stamp}` }).count(), 1);
    assert.equal(await tile.getByRole("button", { name: /Study now|Make a plan/ }).count(), 0, "a tile still carries its own action");

    const gantt = view.getByRole("table", { name: "Two weeks of study blocks" });
    assert.equal(await gantt.getByRole("columnheader").filter({ hasText: /\d/ }).count(), 14, "the axis is not two weeks");
    const lane = gantt.getByRole("row").filter({ has: page.getByRole("rowheader", { name: `Exam ${stamp}`, exact: true }) });
    assert.equal(await lane.getByRole("cell").count(), 14);
    assert.match(await lane.getByRole("cell").nth(5).textContent(), /Exam/, "the exam is not pinned on its day");
    const name = `Study: Exam ${stamp}`;
    const before = await perCell(lane, name);
    assert.equal(before.reduce((a, b) => a + b, 0), 2);
    const [first, second] = before.flatMap((count, index) => Array(count).fill(index));
    assert.ok(first >= 1 && second < 5, `blocks sit outside tomorrow…exam eve: ${before}`);

    const bar = view.getByRole("group", { name: "Selection" });
    const blocks = lane.getByRole("button", { name: new RegExp(`^${name}`) });
    await blocks.first().click();
    assert.equal(await blocks.first().getAttribute("aria-pressed"), "true");
    await bar.getByText(name).waitFor();
    await bar.getByRole("button", { name: "Mark done" }).click();
    await until(async () => /done/.test(await blocks.first().getAttribute("aria-label")), "Mark done did not mark the block done");
    await tile.getByText("1/2 blocks").waitFor();
    assert.equal(await bar.getByRole("button", { name: "Mark not done" }).count(), 1);

    // Keep the whole Gantt on screen: scrolling mid-drag cancels a native drag.
    await gantt.evaluate((node) => node.scrollIntoView({ block: "center" }));
    const target = first + 1;
    await lane.getByRole("cell").nth(first).getByRole("button").first().dragTo(lane.getByRole("cell").nth(target));
    await until(async () => (await perCell(lane, name))[target] >= 1 && (await perCell(lane, name))[first] === 0, "the dragged block stayed on its day");
    if (second !== target) {
      await lane.getByRole("cell").nth(second).getByRole("button").first().dragTo(lane.getByRole("cell").nth(target));
      await until(async () => (await perCell(lane, name))[target] === 2, "the second block did not move");
    }
    const planned = gantt.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Planned", exact: true }) }).getByRole("cell").nth(target);
    await until(async () => /heavy day/.test((await planned.getAttribute("aria-label")) ?? ""), "a 120-minute day is not marked heavy");
    await page.getByText(/a heavy day/).waitFor();

    await lane.getByRole("cell").nth(target).getByRole("button").first().focus();
    await page.keyboard.press("Alt+ArrowLeft");
    await until(async () => (await perCell(lane, name))[first] === 1, "Alt+← did not move the block a day back");

    const returns = gantt.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Spaced returns", exact: true }) });
    const mark = returns.getByRole("button", { name: new RegExp(`^Spaced return: Return ${stamp}, due`) });
    assert.equal(await returns.getByRole("cell").nth(0).getByRole("button", { name: new RegExp(`Return ${stamp}`) }).count(), 1, "today's return is not on today");
    await mark.click();
    await bar.getByText(`Return ${stamp}`).waitFor();
    assert.equal(await bar.getByRole("button", { name: "Open session" }).count(), 1);
    await bar.getByRole("button", { name: "Recalled" }).click();
    await until(async () => (await returns.getByRole("cell").nth(0).getByRole("button", { name: new RegExp(`Return ${stamp}`) }).count()) === 0, "Recalled left the return due today");
    assert.equal(await returns.getByRole("button", { name: new RegExp(`^Spaced return: Return ${stamp}`) }).count(), 1, "the graded return left the two weeks");
    assert.equal(await bar.getByRole("button", { name: "Recalled" }).count(), 0, "a return not due can still be graded");

    const axis = gantt.getByRole("row").first();
    const head = await axis.getByRole("columnheader").nth(1).textContent();
    await view.getByRole("button", { name: "Later" }).click();
    assert.notEqual(await axis.getByRole("columnheader").nth(1).textContent(), head);
    await view.getByRole("button", { name: "Today", exact: true }).click();
    assert.equal(await axis.getByRole("columnheader").nth(1).textContent(), head);
    assert.equal(await view.getByRole("button", { name: "Today", exact: true }).isDisabled(), true);

    await blocks.nth(1).click();
    await bar.getByRole("button", { name: "Start block" }).click();
    await page.getByRole("region", { name: "Session timer" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("at 390px the Gantt shows a week and nothing scrolls sideways", async () => {
    const stamp = Date.now();
    await seed(stamp);
    const { page, problems, context } = await open("timeline", PHONE);
    const gantt = page.getByRole("table", { name: "Two weeks of study blocks" });
    await gantt.waitFor();
    assert.equal(await gantt.getByRole("columnheader").filter({ hasText: /\d/ }).count(), 7);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "the page scrolls sideways");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("study plans: Agenda", () => {
  test("the layout toggle remembers Agenda; Make a plan fills the days; returns grade in place; ticks, drags and the row menu move and finish blocks; the rail counts down and shows the load", async () => {
    const stamp = Date.now();
    const { day } = await seed(stamp, { plan: false });
    const { page, problems, context, prefs } = await open("timeline");
    await page.getByRole("region", { name: "Timeline to exams" }).waitFor();
    await page.getByRole("group", { name: "Plan layout" }).getByRole("button", { name: "Agenda" }).click();
    await until(() => prefs.ui?.study?.plans_view === "days", `plans_view not saved: ${JSON.stringify(prefs.ui)}`);
    const agenda = page.getByRole("region", { name: "Agenda" });
    await agenda.waitFor();
    const rail = page.getByRole("complementary", { name: "Exams" });
    const exam = rail.getByRole("region", { name: "Exam countdowns" }).getByRole("article").filter({ hasText: `Exam ${stamp}` });
    await exam.waitFor();
    assert.match(await exam.textContent(), /5\s*d/);

    // Make a plan opens from ⋯ in a modal; Escape closes it and returns focus to ⋯.
    const menu = rail.getByRole("button", { name: "Plan actions" });
    await menu.click();
    await page.getByRole("menuitem", { name: "Make a plan" }).click();
    const dialog = page.getByRole("dialog", { name: "Make a plan" });
    await dialog.waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Plan actions");
    await menu.click();
    await page.getByRole("menuitem", { name: "Make a plan" }).click();
    await dialog.getByRole("combobox", { name: "Exam" }).click();
    await page.getByRole("option", { name: new RegExp(`^Exam ${stamp}`) }).click();
    await dialog.getByLabel("First day").fill(day(1));
    await dialog.getByLabel("Total minutes").fill("120");
    await dialog.getByLabel("Per block").fill("60");
    await dialog.getByRole("button", { name: "Save plan" }).click();
    await dialog.waitFor({ state: "hidden" });

    const name = `Study: Exam ${stamp}`;
    const rows = agenda.getByRole("listitem").filter({ hasText: name });
    await until(async () => (await rows.count()) === 2, "the plan's two blocks are not on the agenda");
    assert.match(await exam.textContent(), /0m of 2h/);
    assert.equal(await agenda.getByRole("button", { name: "Start" }).count(), 1, "the first block to do has no Start");

    const label = (date) => page.evaluate((date) => new Date(Date.parse(`${date}T12:00:00Z`)).toLocaleDateString(undefined, { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }), date);
    const section = async (offset) => agenda.getByRole("region", { name: await label(day(offset)), exact: true });
    const today = await section(0);
    await today.getByRole("heading", { name: /Today/ }).waitFor();
    const due = today.getByRole("listitem").filter({ hasText: `Return ${stamp}` });
    await due.getByRole("button", { name: "Recalled" }).click();
    await until(async () => (await due.count()) === 0, "Recalled left the return on today");
    const later = agenda.getByRole("listitem").filter({ hasText: `Return ${stamp}` });
    await later.waitFor();
    assert.equal(await later.getByRole("button", { name: "Recalled" }).count(), 0);

    const tick = rows.first().getByRole("checkbox", { name: `Done: ${name}` });
    await tick.click();
    await until(async () => (await tick.getAttribute("aria-checked")) === "true", "the tick did not mark the block done");
    await until(async () => /1h of 2h/.test(await exam.textContent()), "the rail did not count the done hour");

    // Two blocks, two days: drag the earlier onto the later's day, which is then heavy.
    const days = [];
    for (let offset = 1; offset < 5; offset += 1) if (await (await section(offset)).getByRole("listitem").filter({ hasText: name }).count()) days.push(offset);
    assert.equal(days.length, 2, `blocks share a day: ${days}`);
    const [from, to] = days;
    const target = await section(to);
    await target.evaluate((node) => node.scrollIntoView({ block: "center" }));
    await (await section(from)).getByRole("listitem").filter({ hasText: name }).dragTo(target);
    await until(async () => (await target.getByRole("listitem").filter({ hasText: name }).count()) === 2, "the dragged block stayed on its day");
    await until(async () => /heavy day/.test((await target.getByRole("heading").getAttribute("aria-label")) ?? ""), "a 120-minute day is not marked heavy");

    // The row's ⋯ moves it a day without a mouse.
    await target.getByRole("button", { name: `More for ${name}` }).first().press("Enter");
    await page.getByRole("menuitem", { name: "Move to next day" }).press("Enter");
    await until(async () => (await (await section(to + 1)).getByRole("listitem").filter({ hasText: name }).count()) === 1, "Move to next day did not move it");

    const spark = rail.getByRole("region", { name: "Next 14 days" });
    assert.equal(await spark.getByRole("img").count(), 14);

    // Four choices or fewer are segments; more open the themed list.
    const segments = agenda.getByRole("group", { name: "Subject" });
    if (await segments.count()) await segments.getByRole("button", { name: `Planner ${stamp}` }).click();
    else {
      await agenda.getByRole("combobox", { name: "Subject" }).click();
      await page.getByRole("option", { name: `Planner ${stamp}` }).click();
    }
    await until(async () => {
      const texts = await agenda.getByRole("listitem").allTextContents();
      return texts.length > 0 && texts.every((text) => text.includes(`Planner ${stamp}`));
    }, "the subject filter kept other subjects");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("at 390px the agenda and rail stack and nothing scrolls sideways", async () => {
    const stamp = Date.now();
    await seed(stamp);
    const { page, problems, context } = await open("days", PHONE);
    await page.getByRole("region", { name: "Agenda" }).getByRole("listitem").first().waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "the page scrolls sideways");
    const agenda = await page.getByRole("region", { name: "Agenda" }).boundingBox();
    const rail = await page.getByRole("complementary", { name: "Exams" }).boundingBox();
    assert.ok(rail.y >= agenda.y + agenda.height - 1, "the rail is not below the agenda");
    assert.deepEqual(problems, []);
    await context.close();
  });
});
