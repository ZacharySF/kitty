import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { startApp } from "./app.mjs";

let app;
let open;
before(async () => {
  app = await startApp();
  open = app.open;
});
after(() => app?.stop());

describe("search", () => {
  test("Ctrl K: nothing until you type, then grouped results; Enter opens the first, Escape closes, a record opens where it is", async () => {
    const { page, problems, context } = await open("today");
    await page.locator('[data-place="flashcards"]').waitFor();
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog", { name: "Search rika!" });
    await palette.waitFor();
    const field = palette.getByRole("combobox");
    assert.equal(await field.evaluate((node) => node === document.activeElement), true, "search field is not focused");
    assert.equal(await palette.getByRole("option").count(), 0, "results show before typing");
    await field.fill("a");
    await page.waitForFunction(() => document.querySelectorAll('dialog [role="option"]').length > 0);
    assert.ok((await palette.getByRole("option").count()) <= 8, "the list grows past what fits");
    await field.fill("calen");
    await page.waitForFunction(() => document.querySelector('dialog [role="option"]')?.textContent?.includes("Calendar"));
    assert.equal(await palette.getByRole("option").first().getAttribute("aria-selected"), "true");
    assert.equal(await palette.getByRole("group", { name: "Pages" }).locator("mark").first().innerText(), "Calen");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => location.hash === "#calendar");
    assert.equal(await palette.count(), 0, "palette stayed open after opening a result");
    await page.keyboard.press("Control+k");
    await palette.waitFor();
    await page.keyboard.press("Escape");
    await palette.waitFor({ state: "detached" });
    await page.keyboard.press("Control+k");
    await field.fill("intern");
    await palette.getByRole("group", { name: "Your things" }).getByRole("option").filter({ hasText: "Job" }).first().click();
    await page.waitForFunction(() => location.hash.startsWith("#jobs"));
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("actions", () => {
  test("Ctrl K 'Reload config.toml' reads the file again and says so", async () => {
    const { page, problems, context } = await open("goals");
    await page.locator('[data-place="flashcards"]').waitFor();
    const asked = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/reload" && request.method() === "POST");
    await page.keyboard.press("Control+k");
    await page.getByRole("dialog", { name: "Search rika!" }).getByRole("combobox").fill("reload");
    await page.getByRole("option", { name: /Reload config\.toml/ }).click();
    await asked;
    await page.getByRole("status").getByText("config.toml was read again.").waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("Rika against the demo's scripted responder", () => {
  const field = (page) => page.getByRole("textbox", { name: "Ask Rika" });
  const dock = (page) => page.getByRole("complementary", { name: /^Rika (floating|side) panel$/ });
  /** The app's keys work once it has read its workspace, which is when its places show. */
  const ready = (page) => page.locator('[data-place="flashcards"]').waitFor();
  /** Away from home Rika's field is in her dock. */
  const openDock = async (page) => {
    await ready(page);
    if (!(await dock(page).count())) await page.keyboard.press("Control+r");
    await dock(page).waitFor();
  };
  const ask = async (page, text) => {
    await ready(page);
    if (!(await field(page).count())) await openDock(page);
    await field(page).fill(text);
    await field(page).press("Enter");
  };
  const replies = (page) => page.getByRole("list", { name: "Rika replies" });
  /** The demo's modules plus voice (its own module, whose pack the demo stands in for). */
  const withVoice = (context) => context.route("**/api/bootstrap", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (!body.modules.enabled.includes("voice")) body.modules.enabled.push("voice");
    await route.fulfill({ response, json: body });
  });

  test("a typed request is done and listed under its reply; Undo reverts it", async () => {
    const { page, problems, context } = await open("settings");
    await ask(page, "add a task Buy oat milk");
    await dock(page).getByText("add a task Buy oat milk").waitFor();
    const did = dock(page).getByRole("list", { name: "What Rika did" }).filter({ hasText: /oat milk/i });
    await did.getByRole("button", { name: /^Undo/ }).click();
    await did.getByText("Undone").waitFor();
    const items = await page.evaluate(async () => (await (await fetch("/api/rika/history", { headers: { "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } })).json()).items);
    assert.ok(items.some((item) => item.kind === "action" && item.status === "undone"), "the undo was not recorded");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("starting an agent asks first; Approve continues the turn", async () => {
    const { page, problems, context } = await open("settings");
    await ask(page, "start omp to tidy the fixtures");
    const pending = dock(page).getByRole("article").filter({ has: page.getByRole("button", { name: "Approve" }) });
    await pending.waitFor();
    // Once decided the Approve button is gone, so follow the card by its label, not the button.
    const card = dock(page).getByRole("article", { name: await pending.getAttribute("aria-label"), exact: true });
    await card.getByRole("button", { name: "Approve" }).click();
    await card.getByText("Approved").waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the demo's running agents are rows on her page, which open their sessions", async () => {
    const { page, problems, context } = await open("rika");
    await page.getByRole("navigation", { name: "Rika" }).getByRole("button", { name: "Agents" }).click();
    const rows = page.getByRole("region", { name: "Agents" }).getByRole("listitem");
    await rows.first().waitFor();
    assert.ok(await rows.count() > 4);
    assert.match(await rows.first().innerText(), /Working|Needs you|Idle|Done/);
    const opened = page.waitForResponse((response) => response.request().method() === "POST" && /\/api\/rika\/agents\/[^/]+\/open$/.test(new URL(response.url()).pathname));
    await rows.first().getByRole("button").first().click();
    assert.ok((await opened).ok(), "the demo refused to open the agent's session");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Rika opening a view navigates there; Ctrl K Open terminal and an old #tern link open Terminal's first page", async () => {
    // The page would start this machine's herdr: its session is refused here.
    const { page, problems, context } = await open("settings", {
      setup: (context) => context.route("**/api/terminal/session", (route) => route.fulfill({ status: 503, json: { error: "No herdr in this test" } })),
    });
    await ask(page, "open calendar");
    await page.waitForFunction(() => location.hash === "#calendar");
    await page.keyboard.press("Control+k");
    const search = page.getByRole("dialog", { name: "Search rika!" }).getByRole("combobox");
    await search.fill("Open terminal");
    await search.press("Enter");
    await page.waitForFunction(() => location.hash === "#herdr");
    // Until it has asked for its session: xterm throws when its page goes in the moment it opens.
    const first = async () => {
      await page.locator('[data-page-tabs] [aria-current="page"]', { hasText: "herdr" }).waitFor();
      await page.getByText("No herdr in this test").first().waitFor();
    };
    await first();
    assert.deepEqual(await page.locator("[data-page-tabs] button").allInnerTexts(), ["herdr", "Skills"]);
    await page.evaluate(() => (location.hash = "#agent-skills"));
    await page.locator('[data-page-tabs] [aria-current="page"]', { hasText: "Skills" }).waitFor();
    await page.evaluate(() => (location.hash = "#tern"));
    await first();
    // A tab restored on the old address after a reload lands there too.
    await page.reload();
    await first();
    assert.deepEqual(problems, []);
    await context.close();
  });

  // Voice and brain dumps. Chromium's fake microphone
  // feeds a tone; the demo hears its canned transcript, loads no model and speaks nothing.
  const local = (page) => {
    const foreign = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (!["data:", "blob:"].includes(url.protocol) && url.origin !== new URL(app.base).origin) foreign.push(request.url());
    });
    return foreign;
  };

  test("holding Space hears the demo's canned command; it runs on the fast tier and the demo speaks no reply", async () => {
    const { page, problems, context } = await open("settings", {
      setup: async (context) => {
        await withVoice(context);
        await context.addInitScript(() => {
          window.__played = [];
          HTMLMediaElement.prototype.play = function play() { window.__played.push(this.src); return Promise.resolve(); };
        });
      },
    });
    const foreign = local(page);
    await openDock(page);
    await field(page).focus();
    await page.keyboard.down(" ");
    await page.waitForFunction(() => document.querySelector('textarea[aria-label="Ask Rika"]').placeholder.startsWith("Add a task"), null, { timeout: 15_000 });
    assert.equal(await page.locator(".rika-field").getAttribute("data-listening"), "command");
    const spoken = page.waitForResponse((response) => /\/api\/rika\/speech\//.test(response.url()), { timeout: 20_000 });
    await page.keyboard.up(" ");
    const reply = dock(page).getByRole("list", { name: "What Rika did" }).filter({ hasText: "Added the task Read chapter 3" }).last();
    await reply.waitFor({ timeout: 15_000 });
    assert.match(await reply.getAttribute("title"), /Direct .* 0 tokens · \$0$/);
    const history = await page.evaluate(async () => (await fetch("/api/rika/history", { headers: { "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } })).json());
    assert.equal(history.items.filter((item) => item.kind === "message" && item.role === "rika").at(-1).tier, "fast");
    assert.deepEqual(await (await spoken).json(), { text: "Added the task Read chapter 3.", audio: null });
    assert.deepEqual(await page.evaluate(() => window.__played), []);
    const voice = await page.evaluate(async () => (await fetch("/api/rika/voice", { headers: { "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } })).json());
    assert.equal(voice.engine, "demo");
    assert.deepEqual(foreign, []);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a brain dump from Ctrl K plans by area; approving the ticked items makes them and the dump note links them", async () => {
    const { page, problems, context } = await open("settings", { setup: withVoice });
    const foreign = local(page);
    await ready(page);
    await page.keyboard.press("Control+k");
    const search = page.getByRole("dialog", { name: "Search rika!" }).getByRole("combobox");
    await search.fill("Brain dump");
    await search.press("Enter");
    const history = dock(page);
    const transcript = history.getByRole("region", { name: "Brain dump transcript" });
    await transcript.getByText(/orgo midterm/i).waitFor({ timeout: 20_000 });
    await history.getByRole("button", { name: "Make plan" }).click();
    const plan = history.getByRole("article", { name: "Brain dump plan" });
    await plan.waitFor({ timeout: 15_000 });
    assert.deepEqual(await plan.getByRole("region").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label"))),
      ["Notes", "Tasks", "Calendar", "Cards", "Jobs", "Agents"]);
    await plan.getByRole("checkbox", { name: "All of Agents" }).uncheck();
    await plan.getByRole("button", { name: /^Next / }).click();
    await plan.getByRole("button", { name: "Approve 8 of 9" }).click();
    await history.waitFor({ state: "detached" });
    await replies(page).getByText(/^Done: 8 items in notes, tasks, calendar, cards and jobs\./).waitFor({ timeout: 15_000 });
    const made = await page.evaluate(async () => {
      const items = (await (await fetch("/api/rika/history", { headers: { "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } })).json()).items;
      const plan = items.filter((item) => item.kind === "plan").at(-1);
      const blocks = (await (await fetch(`/api/notes/pages/${plan.note.page_id}/blocks`, { headers: { "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } })).json()).blocks.map((block) => block.text);
      return { status: plan.status, results: plan.items.map((item) => item.result.status), blocks };
    });
    assert.equal(made.status, "applied");
    assert.deepEqual(made.results.filter((status) => status === "done").length, 8);
    assert.ok(made.blocks.includes("Created from this dump"));
    assert.ok(made.blocks.includes("[[CS 220 · Final project idea]]"));
    assert.ok(made.blocks.some((text) => /^\[Study group \(.+, 19:00\)\]\(#calendar\)$/.test(text)));
    assert.ok(made.blocks.some((text) => text.startsWith("Transcript · ")));
    assert.ok((await page.evaluate(async () => (await (await fetch("/api/rika/agents", { headers: { "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } })).json()).agents.length)) >= 5);
    // Its toast lists the first changes; her dock shows what each item made, and takes them all back at once.
    const toast = replies(page).getByRole("listitem").filter({ hasText: "Done: 8 items" });
    await toast.getByText(/^\d+ more in Rika$/).waitFor();
    await toast.getByRole("button", { name: "Undo all" }).waitFor();
    await page.keyboard.press("Control+r");
    const applied = dock(page).getByRole("article", { name: "Brain dump plan" });
    await applied.getByText("Done", { exact: true }).waitFor();
    assert.equal(await applied.getByRole("button", { name: "CS 220 · Final project idea" }).count(), 1);
    await dock(page).getByRole("list", { name: "What Rika did" }).last().getByRole("button", { name: "Undo all" }).click();
    const undone = () => page.evaluate(async () => {
      const items = (await (await fetch("/api/rika/history", { headers: { "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } })).json()).items;
      // The approved plan runs as a turn of its own, whose reply holds the actions.
      const run = items.find((item) => item.kind === "message" && item.role === "rika" && item.text.startsWith("Done: 8 items"));
      return items.filter((item) => item.kind === "action" && item.message_id === run?.id).map((item) => item.status);
    });
    let statuses = [];
    for (let tries = 0; tries < 80 && !(statuses.length === 11 && statuses.every((status) => status === "undone")); tries += 1) {
      await page.waitForTimeout(250);
      statuses = await undone();
    }
    assert.deepEqual(statuses, Array(11).fill("undone"));
    assert.deepEqual(foreign, []);
    assert.deepEqual(problems, []);
    await context.close();
  });
});
