// Track, Your details, Form answers and Reports against the demo workspace; what the demo never does (mail, learning)
// is answered by routes.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { PHONE, startApp } from "./app.mjs";

let app;
let open;
before(async () => {
  app = await startApp();
  open = app.open;
});
after(() => app?.stop());

const authed = (path) => fetch(path, { headers: { "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } }).then((response) => response.json());
const more = async (page, item) => {
  await page.locator("header.page-head").getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
};
/** Answers `/api<path>` with what `reply(body)` returns, and keeps every request's body. */
async function answer(context, path, reply) {
  const calls = [];
  await context.route((url) => url.pathname === `/api${path}`, async (route) => {
    const body = route.request().postDataJSON();
    calls.push(body);
    await route.fulfill({ json: reply(body) });
  });
  return calls;
}
const localDay = (days) => new Intl.DateTimeFormat("en-CA").format(new Date(Date.now() + days * 86_400_000));

/** Track's river, which stands at once where less motion is asked for. */
const STILL = { reducedMotion: "reduce" };
/** A dot, by its company and the stage it stands at. */
const dot = (page, company, stage) => page.getByRole("region", { name: "Applications", exact: true }).getByRole("button", { name: new RegExp(`^${company}.*, ${stage}$`) });
/** Where a dot is: it is drawn, and the button over it lets the pointer through. */
async function spot(locator) {
  const { x, y, width, height } = await locator.boundingBox();
  return [x + width / 2, y + height / 2];
}
const press = async (page, locator) => page.mouse.click(...(await spot(locator)));
const tap = async (page, locator) => page.touchscreen.tap(...(await spot(locator)));
/** What stands at the dot that is pointed at. */
const says = (page, text) => page.locator(".river .says").filter({ hasText: text });

describe("Track", () => {
  const undo = (page, text) => page.getByRole("status").filter({ hasText: text }).getByRole("button", { name: "Undo" }).click();

  test("the river runs once, a dot says its company, opens by mouse and key, and changes its stage by key and by hand", async () => {
    const { page, problems, context } = await open("pipeline");
    const river = page.getByRole("region", { name: "Applications", exact: true }), number = (word) => river.locator("p").filter({ hasText: word });
    // All of them set off together: nobody has come anywhere yet.
    await number("14sent").waitFor();
    assert.equal(await number("tests").evaluate((node) => node.classList.contains("none")), true);
    await number("6tests").waitFor();
    await number("3interviews").waitFor();
    await number("1offer").waitFor();
    const cards = Object.values((await page.evaluate(authed, "/api/pipeline")).columns).flat();
    assert.equal(await river.getByRole("button").count(), cards.length);
    // It may be pressed once all of them stand.
    await page.waitForTimeout(1500);

    const quartz = dot(page, "Quartz", "Interview");
    await page.mouse.move(...(await spot(quartz)));
    await says(page, /Quartz Microsystems.*3 days/).waitFor();
    await press(page, quartz);
    const panel = page.getByRole("complementary", { name: "RTL Design Intern" });
    await panel.waitFor();
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "detached" });
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label")?.startsWith("Quartz"));
    await page.keyboard.press("Escape");
    await page.mouse.move(5, 400);
    await says(page, /./).waitFor({ state: "detached" });

    // The keys: those with an answer first; Enter opens, Shift and an arrow goes a stop on.
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => /, (Test|Interview|Offer)$/.test(document.activeElement?.getAttribute("aria-label") ?? ""));
    await page.keyboard.press("Enter");
    await page.getByRole("complementary", { name: /Intern/ }).waitFor();
    await page.keyboard.press("Escape");
    await dot(page, "Vector Forge", "Applied").focus();
    await page.keyboard.press("Shift+ArrowRight");
    await dot(page, "Vector Forge", "Test").waitFor();
    await number("7tests").waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label")?.startsWith("Vector Forge"));
    await undo(page, /Vector Forge.*Test/);
    await dot(page, "Vector Forge", "Applied").waitFor();
    await number("6tests").waitFor();

    // By hand, to the stop where the interviews stand; it has run back first.
    await page.waitForTimeout(1500);
    const [x] = await spot(quartz);
    await page.mouse.move(...(await spot(dot(page, "Vector Forge", "Applied"))));
    await page.mouse.down();
    await page.mouse.move(x, 300, { steps: 8 });
    await page.mouse.up();
    await dot(page, "Vector Forge", "Interview").waitFor();
    await undo(page, /Vector Forge.*Interview/);
    await dot(page, "Vector Forge", "Applied").waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a dot opens its application: a new stage, a note that saves itself, a reminder that shows at the dot", async () => {
    const { page, problems, context } = await open("pipeline", STILL);
    const quartz = dot(page, "Quartz", "Interview");
    await quartz.waitFor();
    await press(page, quartz);
    const panel = page.getByRole("complementary", { name: "RTL Design Intern" });
    const job = Number(await quartz.getAttribute("data-job"));
    await panel.getByRole("textbox", { name: "Note" }).fill("Ask Dana about the lab");
    await panel.getByText("Saved", { exact: true }).waitFor();
    assert.equal((await page.evaluate(authed, `/api/jobs/${job}`)).my_notes, "Ask Dana about the lab");
    // An interview tomorrow at two: the day and the hour stand at the dot.
    await panel.getByLabel("Day").fill(localDay(1));
    await panel.getByLabel("Time").fill("14:00");
    await panel.getByRole("button", { name: "Add" }).click();
    await panel.getByRole("button", { name: "Later: Interview" }).waitFor();
    await quartz.focus();
    await says(page, /Quartz.*Tomorrow 2 PM/).waitFor();
    await panel.getByRole("button", { name: "Later: Interview" }).click();
    await undo(page, "Interview: a day later");
    await panel.getByRole("checkbox", { name: "Done: Interview" }).click();
    await panel.getByRole("checkbox", { name: "Done: Interview" }).waitFor({ state: "detached" });
    await panel.getByRole("combobox", { name: "Stage" }).click();
    await page.getByRole("option", { name: "Offer" }).click();
    await dot(page, "Quartz", "Offer").waitFor();
    await panel.getByRole("list", { name: "What happened" }).getByText("Offer").waitFor();
    await undo(page, /Quartz.*Offer/);
    await quartz.waitFor();
    // Escape closes it and gives the dot its focus back.
    await panel.getByRole("heading", { name: "RTL Design Intern" }).click();
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "detached" });
    await page.waitForFunction((id) => document.activeElement?.getAttribute("data-job") === String(id), job);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Reminders holds them all, also one about no job: changed, deleted, and back with Undo", async () => {
    const { page, problems, context } = await open("pipeline");
    await more(page, "Reminders");
    const panel = page.getByRole("complementary", { name: "Reminders" });
    await panel.getByRole("textbox", { name: "New reminder" }).fill("Career fair");
    await panel.getByLabel("Day").fill(localDay(3));
    await panel.getByRole("button", { name: "Add" }).click();
    const row = (text) => panel.getByRole("listitem").filter({ hasText: text });
    await row("Career fair").getByRole("button", { name: "More for Career fair" }).click();
    await page.getByRole("menuitem", { name: "Change" }).click();
    await panel.getByRole("textbox", { name: "Reminder text" }).fill("Winter fair");
    await page.keyboard.press("Enter");
    await row("Winter fair").getByRole("button", { name: "More for Winter fair" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await row("Winter fair").waitFor({ state: "detached" });
    await undo(page, "Deleted: Winter fair");
    await row("Winter fair").waitFor();
    // One about an application leads to it.
    await panel.getByRole("button", { name: /^Vector Forge/ }).first().click();
    await page.getByRole("complementary", { name: "CUDA Performance Intern" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Add records an application sent elsewhere, on its own day", async () => {
    const { page, problems, context } = await open("pipeline");
    await page.locator("header.page-head").getByRole("button", { name: "Add" }).click();
    const dialog = page.getByRole("dialog", { name: "Add an application" });
    await dialog.getByLabel("Role").fill("Synthetic Intern");
    await dialog.getByLabel("Company").fill("Synthetic Works");
    await dialog.getByLabel("Link to the posting").fill("https://example.test/synthetic");
    await dialog.getByLabel("Sent on").fill(localDay(-4));
    await dialog.getByRole("button", { name: "Add" }).click();
    await page.getByRole("complementary", { name: "Synthetic Intern" }).waitFor();
    await dot(page, "Synthetic Works", "Applied").focus();
    await says(page, /Synthetic Works.*4 days/).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  const proposal = { event_id: 26, job_id: 3, company: "Tidewater", title: "Quant Intern", to_status: "oa", occurred_at: "2026-12-01T00:00:00Z", evidence: "Your assessment is ready" };
  const mailbox = (fields) => ({ client_present: true, token_present: true, ready: true, last_check: null, proposals: [], ...fields });

  test("what email says is one line at the foot; Yes does it and can be undone, No leaves it", async () => {
    let proposals = [proposal, { ...proposal, event_id: 27, job_id: 7, company: "Lumen", to_status: "rejected" }];
    const calls = [];
    const { page, problems, context } = await open("pipeline", { setup: async (context) => {
      await answer(context, "/mail", () => mailbox({ proposals }));
      await context.route(/\/api\/(mail\/proposals|job-tools)\//, async (route) => {
        const path = new URL(route.request().url()).pathname;
        calls.push([path, route.request().postDataJSON()]);
        proposals = proposals.filter((item) => !path.includes(`/${item.event_id}/`));
        await route.fulfill({ json: {} });
      });
    } });
    await page.getByRole("button", { name: "2 updates from email" }).click();
    const panel = page.getByRole("complementary", { name: "Email" });
    await panel.getByText("Your assessment is ready").first().waitFor();
    await panel.getByRole("button", { name: "Yes: Tidewater: a test" }).click();
    await undo(page, "Tidewater: Test");
    await panel.getByRole("button", { name: "No: Lumen: they said no" }).click();
    await panel.getByText("Nothing new").waitFor();
    assert.equal(await page.getByRole("button", { name: /from email/ }).count(), 0);
    assert.deepEqual(calls, [["/api/mail/proposals/26/confirm", { confirm: true }], ["/api/job-tools/3", { action: "undo" }], ["/api/mail/proposals/27/reject", { confirm: true }]]);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Check email without Gmail says how to connect it", async () => {
    const { page, context } = await open("pipeline", { setup: (context) => answer(context, "/mail", () => mailbox({ client_present: false, token_present: false, ready: false })) });
    await page.getByRole("region", { name: "Applications", exact: true }).waitFor();
    await more(page, "Check email");
    await page.getByRole("complementary", { name: "Email" }).getByText("config/gmail_client.json").waitFor();
    await context.close();
  });

  test("an email check that failed is one line at the foot, and Gmail can be connected again", async () => {
    const failed = { started_at: "2026-12-01T07:00:00Z", error: "Last check needs attention" };
    const { page, problems, context } = await open("pipeline", { setup: (context) => answer(context, "/mail", () => mailbox({ last_check: failed })) });
    await page.getByRole("button", { name: "Rika couldn’t read your email" }).click();
    const panel = page.getByRole("complementary", { name: "Email" });
    await panel.getByText("Last check needs attention").waitFor();
    assert.equal(await panel.getByText("Nothing new").count(), 0);
    await panel.getByRole("button", { name: "Connect Gmail again" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("on a phone all of it fits, and a tap opens the application over the river", async () => {
    const { page, problems, context } = await open("pipeline", { viewport: PHONE, touch: true, ...STILL });
    const vector = dot(page, "Vector Forge", "Applied");
    await vector.waitFor();
    for (const button of await page.getByRole("region", { name: "Applications", exact: true }).getByRole("button").all()) {
      const [x] = await spot(button);
      assert.ok(x > 4 && x < PHONE.width - 4, `a dot stands at ${x}`);
    }
    await tap(page, vector);
    const panel = page.getByRole("complementary", { name: "CUDA Performance Intern" });
    await panel.waitFor();
    assert.ok((await panel.boundingBox()).width >= PHONE.width - 2, "the panel leaves a strip of the river");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("Track, when an application ends or goes wrong", () => {
  const choose = async (page, stage) => {
    await page.getByRole("combobox", { name: "Stage" }).click();
    await page.getByRole("option", { name: stage, exact: true }).click();
  };
  const status = async (page, job) => (await page.evaluate(authed, `/api/jobs/${job}`)).application.status;

  test("a withdrawn application leaves the field, and a phone offers Undo over its panel", async () => {
    const { page, problems, context } = await open("pipeline", { viewport: PHONE, touch: true, ...STILL });
    const barista = dot(page, "Main Street Coffee", "Applied"), gone = dot(page, "Main Street Coffee", "Withdrawn");
    await barista.waitFor();
    const job = Number(await barista.getAttribute("data-job")), [before] = await spot(barista);
    const undo = page.getByRole("status").filter({ hasText: "Withdrawn" }).getByRole("button", { name: "Undo" });
    await tap(page, barista);
    await choose(page, "Withdrawn");
    await undo.tap();
    await page.getByRole("combobox", { name: "Stage" }).filter({ hasText: "Applied" }).waitFor();
    assert.equal(await status(page, job), "applied");
    await choose(page, "Withdrawn");
    await undo.waitFor();
    await page.getByRole("complementary", { name: /Barista/ }).getByRole("button", { name: "Close" }).tap();
    await gone.waitFor();
    await page.waitForFunction((id) => document.activeElement?.getAttribute("data-job") === String(id), job);
    assert.ok((await spot(gone))[0] > before + 100, "it still stands in the field");
    await says(page, /Main Street Coffee.*Withdrawn/).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a panel closes with its card, and a refused change says so over the panel", async () => {
    let gone = 0;
    const { page, problems, context } = await open("pipeline", { viewport: PHONE, touch: true, ...STILL, setup: async (context) => {
      await context.route("**/api/pipeline", async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        for (const [stage, cards] of Object.entries(body.columns)) body.columns[stage] = cards.filter((item) => item.job_id !== gone);
        await route.fulfill({ response, json: body });
      });
      await context.route(/\/api\/jobs\/\d+$/, (route) => (route.request().method() === "POST" ? route.fulfill({ status: 409, json: { error: "Not now" } }) : route.fallback()));
    } });
    const first = dot(page, "Vector Forge", "Applied");
    await first.waitFor();
    const job = Number(await first.getAttribute("data-job"));
    await tap(page, first);
    const reloaded = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/pipeline");
    await choose(page, "Offer");
    await page.getByRole("alert").filter({ hasText: "Not now" }).waitFor();
    await (await reloaded).finished();
    await page.getByRole("combobox", { name: "Stage" }).filter({ hasText: "Applied" }).waitFor();
    // Deleted somewhere else: the next load has no such card.
    gone = job;
    await choose(page, "Offer");
    await page.getByRole("complementary").waitFor({ state: "detached" });
    await dot(page, "Tidewater", "Applied").waitFor();
    assert.equal(await page.locator(`[data-job="${job}"]`).count(), 0);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("choosing Applied takes back every stage after it", async () => {
    const { page, problems, context } = await open("pipeline", STILL);
    const compiler = dot(page, "Basalt", "Applied");
    await compiler.waitFor();
    await press(page, compiler);
    const job = Number(await compiler.getAttribute("data-job"));
    for (const stage of ["Test", "Interview"]) {
      await choose(page, stage);
      await dot(page, "Basalt", stage).waitFor();
      await page.getByRole("status").filter({ hasText: stage }).waitFor();
    }
    await choose(page, "Applied");
    await page.getByRole("status").filter({ hasText: "Applied" }).waitFor();
    assert.equal(await status(page, job), "applied");
    const happened = page.getByRole("list", { name: "What happened" }).getByRole("listitem");
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="What happened"] li').length === 1);
    assert.match(await happened.innerText(), /Applied/);
    // The history keeps the two changes and the two that took them back.
    const { history } = (await page.evaluate(authed, `/api/jobs/${job}`)).application;
    assert.equal(history.filter((event) => event.undoes_event_id).length, 2);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("Your details", () => {
  test("a field saves when you leave it, empty links stay absent, and a change from elsewhere is kept", async () => {
    const { page, problems, context } = await open("profile");
    const field = (name) => page.getByRole("textbox", { name, exact: true });
    await field("Major").fill("Synthetic Engineering");
    await field("GitHub").fill("https://example.test/me");
    await field("Work permission").fill("US citizen");
    await field("Phone").focus();
    await page.getByRole("region", { name: "Work" }).getByText("Saved").waitFor();
    const { profile } = await page.evaluate(authed, "/api/profile");
    assert.deepEqual([profile.major, profile.github, profile.linkedin || null], ["Synthetic Engineering", "https://example.test/me", null]);
    // The file changed elsewhere: the field being edited joins what is there now.
    const elsewhere = (fields) => page.evaluate(async (fields) => {
      const headers = { "X-Kitty-Secret": window.__KITTY_UI_SECRET__, "X-Kitty-Request": "1", "Content-Type": "application/json" };
      const { version } = await (await fetch("/api/profile/basics", { headers })).json();
      await fetch("/api/profile/basics", { method: "POST", headers, body: JSON.stringify({ fields, version, confirm: true }) });
    }, fields);
    await elsewhere({ school: "Elsewhere" });
    await field("City").fill("Waco");
    await field("City").press("Enter");
    const you = page.getByRole("region", { name: "You" });
    await you.getByText("Saved").waitFor();
    const facts = async () => (await page.evaluate(authed, "/api/profile")).profile;
    assert.deepEqual([(await facts()).school, (await facts()).home_city, await field("School").inputValue()], ["Elsewhere", "Waco", "Elsewhere"]);
    // That very field changed: the newer value stays, and the next save works again.
    await elsewhere({ home_city: "Austin" });
    await field("City").fill("Dallas");
    await field("City").press("Enter");
    await page.getByRole("alert").filter({ hasText: "Changed elsewhere" }).waitFor();
    assert.deepEqual([await field("City").inputValue(), (await facts()).home_city], ["Austin", "Austin"]);
    await field("City").fill("Dallas");
    await field("City").press("Enter");
    await you.getByText("Saved").waitFor();
    assert.equal((await facts()).home_city, "Dallas");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the settings files save, and edits are not lost without asking", async () => {
    const { page, problems, context } = await open("profile");
    await more(page, "Settings files");
    await page.getByRole("combobox", { name: "File" }).click();
    await page.getByRole("option", { name: "Ranking" }).click();
    const text = page.getByRole("textbox", { name: "Ranking" });
    await text.fill((await text.inputValue()).replace(/max_cost_usd_per_run: .*/, "max_cost_usd_per_run: 4"));
    const save = page.getByRole("button", { name: "Save", exact: true });
    await save.click();
    await page.locator("header.page-head").getByRole("img", { name: "Unsaved changes" }).waitFor({ state: "detached" });
    assert.equal((await page.evaluate(authed, "/api/profile")).triage_cap, 4);
    await text.fill("nonsense");
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByRole("dialog", { name: "Discard your edits?" }).getByRole("button", { name: "Discard" }).click();
    await page.getByRole("textbox", { name: "Full name" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a spreadsheet shows what it would add before it adds it", async () => {
    const { page, problems, context } = await open("profile");
    await more(page, "Import applications");
    await page.locator('input[type="file"]').setInputFiles({ name: "sent.csv", mimeType: "text/csv", buffer: Buffer.from("company,title,url,status\nSheet Co,Sheet Intern,https://example.test/sheet,applied\n") });
    await page.getByRole("region", { name: "What it adds" }).getByText("Sheet Intern").waitFor();
    await page.getByRole("button", { name: "Add 1" }).click();
    await page.getByText("1 application added").waitFor();
    const cards = Object.values((await page.evaluate(authed, "/api/pipeline")).columns).flat();
    assert.ok(cards.some((card) => card.company_name === "Sheet Co"));
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByRole("textbox", { name: "Full name" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("Form answers", () => {
  test("a question without an answer comes first; writing one moves it down, and it can be changed", async () => {
    const { page, problems, context } = await open("questions");
    const group = (name) => page.getByRole("region", { name });
    const rate = /expected hourly rate/;
    const write = async (from, text) => {
      await group(from).getByRole("button", { name: rate }).click();
      await page.getByRole("textbox", { name: "Your answer" }).fill(text);
      await page.getByRole("button", { name: "Save" }).click();
      await group("Answered").getByRole("button", { name: rate }).getByText(text).waitFor();
    };
    await write("Needs your answer", "$25: per hour, it's flexible");
    await write("Answered", "$30 per hour");
    await page.locator("header.page-head").getByRole("button", { name: "Add" }).click();
    await page.getByRole("textbox", { name: "Question", exact: true }).fill("Synthetic question?");
    await page.getByRole("textbox", { name: "Your answer" }).fill("Synthetic answer");
    await page.getByRole("button", { name: "Save" }).click();
    await group("Answered").getByRole("button", { name: /Synthetic question/ }).getByText("Synthetic answer").waitFor();
    const { text } = await page.evaluate(authed, "/api/profile/config?section=answers");
    assert.match(text, /\$30 per hour/);
    assert.doesNotMatch(text, /\$25/);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("learning: the switch saves, what Rika needs to know is asked here, what she learned is under it", async () => {
    let status = { running: false, phase: "idle", error: null, waiting: [], auto: true, blocked: null, questions: [{ id: "q1", question: "Are you over 18?", why: null, options: ["Yes", "No"] }],
      history: [{ company: "Ridgeline", title: "Quant", at: "2026-11-28T15:00:00Z", lessons: [{ summary: "Fill month and year by their text", learned: true }, { summary: "Tried a new picker", learned: false }] }] };
    let switches;
    let answers;
    const { page, problems, context } = await open("questions", { setup: async (context) => {
      await context.route("**/api/bootstrap", async (route) => {
        const real = await route.fetch();
        await route.fulfill({ response: real, json: { ...await real.json(), demo: false } });
      });
      await answer(context, "/learn/status", () => status);
      switches = await answer(context, "/learn/auto", ({ enabled }) => ((status = { ...status, auto: enabled }), {}));
      answers = await answer(context, "/learn/answer", () => ((status = { ...status, questions: [] }), {}));
    } });
    await page.getByLabel("Are you over 18?").fill("Yes");
    await page.getByRole("button", { name: "Answer", exact: true }).click();
    await page.getByLabel("Are you over 18?").waitFor({ state: "detached" });
    assert.deepEqual(answers, [{ id: "q1", answer: "Yes" }]);
    await page.getByRole("checkbox", { name: "Learn from forms I correct" }).click();
    await page.waitForFunction(() => document.querySelector(".learn input")?.checked === false);
    assert.deepEqual(switches, [{ enabled: false }]);
    await page.getByText("1 thing learned").click();
    await page.getByText("Fill month and year by their text").waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("Reports", () => {
  test("three numbers, a bar a week, and the tables and downloads from the menu", async () => {
    const { page, problems, context } = await open("reports");
    await page.locator("dd").first().waitFor();
    const { tracks } = await page.evaluate(authed, "/api/pipeline/funnel");
    const { summary, sections } = await page.evaluate(authed, "/api/reports");
    const far = (id) => String(tracks.reduce((sum, track) => sum + track.stages.find((stage) => stage.id === id).reached, 0));
    assert.deepEqual(await page.locator("dd").allInnerTexts(), ["applied", "interview", "offer"].map(far));
    assert.equal(await page.getByRole("region", { name: "Sent each week" }).getByRole("listitem").count(), summary.weeks.length);
    const tables = page.getByRole("region", { name: /^By / });
    assert.equal(await tables.count(), 0);
    await more(page, "Show tables");
    assert.equal(await tables.count(), Object.values(sections).filter((rows) => rows.length).length);
    const download = page.waitForEvent("download");
    await more(page, "Applications, CSV");
    assert.match((await download).suggestedFilename(), /\.csv$/);
    assert.deepEqual(problems, []);
    await context.close();
  });
});
