import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, openSearch, rect, searchField, searchGone, startApp } from "./app.mjs";

let app;
let open;
before(async () => {
  app = await startApp();
  open = app.open;
});
after(() => app?.stop());

describe("search", () => {
  const list = (page) => page.getByRole("listbox", { name: "Results" });
  const options = (page) => list(page).getByRole("option");
  const names = (page) => options(page).evaluateAll((nodes) => nodes.map((node) => node.querySelector(".name > span").textContent));
  const chosen = (page) => list(page).locator('[aria-selected="true"]').evaluateAll((nodes) => nodes.map((node) => node.querySelector(".name > span").textContent));

  test("Ctrl K is one field, on every page; typed, its list is grouped, best first, and Enter opens the first", async () => {
    const { page, problems, context } = await open("today");
    await page.locator('[data-place="flashcards"]').waitFor();
    for (const view of ["today", "calendar", "jobs", "settings"]) {
      await page.evaluate((view) => (location.hash = view), view);
      await page.waitForFunction((view) => location.hash.startsWith(`#${view}`), view);
      await openSearch(page);
      // Nothing is typed and nothing is new: the field alone.
      assert.equal(await list(page).count(), 0, view);
      await page.keyboard.press("Escape");
      await searchGone(page);
    }
    const field = await openSearch(page);
    await field.fill("a");
    await page.waitForFunction(() => document.querySelectorAll('[role="listbox"] [role="option"]').length > 1);
    assert.ok((await options(page).count()) <= 9, "the list grows past what fits");
    await field.fill("calen");
    await page.waitForFunction(() => document.querySelector('[role="listbox"] [role="option"]')?.textContent.includes("Calendar"));
    assert.deepEqual(await chosen(page), ["Calendar"]);
    assert.equal(await list(page).getByRole("group", { name: "Pages" }).locator("mark").first().innerText(), "Calen");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => location.hash === "#calendar");
    await searchGone(page);
    await openSearch(page);
    assert.equal(await field.inputValue(), "", "what was typed before is still there");
    await field.fill("intern");
    await list(page).getByRole("group", { name: "Your things" }).getByRole("option").filter({ hasText: "Job" }).first().click();
    await page.waitForFunction(() => location.hash.startsWith("#jobs"));
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("it stands in the middle over the blurred page; the bar's first line opens it, and a press beside it closes it", async () => {
    const { page, problems, context } = await open("goals", { viewport: DESKTOP });
    await page.locator('[data-place="flashcards"]').waitFor();
    await page.mouse.move(400, 300);
    await page.mouse.move(4, 300);
    await page.locator(".side.out").waitFor();
    await page.locator(".side").getByRole("button", { name: "Search", exact: true }).click();
    await searchField(page);
    await page.waitForFunction(() => !document.querySelector(".side.out"));
    const search = page.locator("dialog.search"), box = await rect(search);
    assert.deepEqual([box.width, Math.round(box.left), Math.round(box.top)], [600, (DESKTOP.width - 600) / 2, Math.round(DESKTOP.height * 0.14)]);
    assert.match(await search.evaluate((node) => getComputedStyle(node, "::backdrop").backdropFilter), /^blur\(/);
    // The window grows downwards with what is found, and the field stays where it is.
    const seat = async () => { const { left, top, width } = await rect(search.locator(".field")); return { left, top, width }; }, field = await seat();
    await page.keyboard.type("a");
    await options(page).first().waitFor();
    assert.deepEqual(await seat(), field);
    assert.ok((await rect(search)).height > box.height);
    // Marking what was typed, a press may end beside it.
    await page.mouse.move(box.left + 200, box.top + 26);
    await page.mouse.down();
    await page.mouse.move(box.left - 100, box.top + 26, { steps: 3 });
    await page.mouse.up();
    assert.equal(await search.count(), 1, "marking a word closed it");
    await page.mouse.click(40, 600);
    await searchGone(page);
    assert.equal(await page.evaluate(() => location.hash), "#goals", "the press went through to the page");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("every row says at its right what it is, and the keys bring a row into sight", async () => {
    const { page, problems, context } = await open("goals", { setup: (context) => context.route("**/api/search?*", (route) => {
      const long = route.request().url().includes("long");
      const title = long ? "A long name that does not fit beside its symbol" : "Short";
      return route.fulfill({ json: { query: "", total: 1, truncated: false, hits: [{ kind: "note_page", id: 1, title, title_marks: [[title, false]], snippet: [["said somewhere in a very long line of the note itself, far wider than the field", false]], view: "notes", match: "word" }] } });
    }) });
    await page.locator('[data-place="flashcards"]').waitFor();
    const field = await openSearch(page);
    for (const [typed, name] of [["zshort", "Short"], ["zlong", "A long name"]]) {
      await field.fill(typed);
      const row = options(page).filter({ hasText: name });
      await row.waitFor();
      assert.equal(await row.locator(".meta").innerText(), "Note");
      const seen = await list(page).evaluate((node) => ({ over: node.scrollWidth - node.clientWidth, cut: [...node.querySelectorAll(".name > span")].some((name) => name.scrollWidth > name.clientWidth) }));
      assert.deepEqual(seen, { over: 0, cut: false }, name);
    }
    await page.setViewportSize({ width: 900, height: 260 });
    await field.fill("a");
    await page.waitForFunction(() => document.querySelectorAll('[role="listbox"] [role="option"]').length > 4);
    // Everything that was asked for has come.
    await page.waitForTimeout(500);
    await page.keyboard.press("ArrowUp");
    assert.ok(await list(page).evaluate((node) => { const [at, room] = [node.querySelector('[aria-selected="true"]'), node].map((one) => one.getBoundingClientRect()); return at.top >= room.top - 1 && at.bottom <= room.bottom + 1; }), "the last row is chosen out of sight");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the last row is always Rika: what was typed is sent to her, and with nothing found she is the chosen one", async () => {
    let found = [];
    const answers = [];
    const { page, problems, context } = await open("goals", { setup: (context) => context.route("**/api/search?*", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      answers.push(route.request().url());
      return route.fulfill({ json: { query: "", total: found.length, truncated: false, hits: found } }).catch(() => {});
    }) });
    await page.locator('[data-place="flashcards"]').waitFor();
    const field = await openSearch(page);
    await field.fill("goal");
    assert.equal((await names(page)).at(-1), "Ask Rika “goal”");
    assert.notEqual((await chosen(page))[0], "Ask Rika “goal”");
    // A note of that name may still be on its way when Enter is pressed: it comes first.
    found = [{ kind: "goal", id: 1, title: "Zither tuning", title_marks: [["Zither", true], [" tuning", false]], snippet: [], view: "calendar", match: "word" }];
    await field.fill("zither");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => location.hash === "#calendar");
    const asked = [];
    page.on("request", (request) => { if (request.method() === "POST" && request.url().endsWith("/api/rika/messages")) asked.push(request.postDataJSON().text); });
    found = [];
    await openSearch(page);
    await page.keyboard.type("add a task Water the plants");
    await page.waitForFunction(() => document.querySelectorAll('[role="listbox"] [role="option"]').length === 1);
    assert.deepEqual(await chosen(page), ["Ask Rika “add a task Water the plants”"]);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => location.hash === "#rika");
    await page.getByText("add a task Water the plants").first().waitFor();
    assert.deepEqual(asked, ["add a task Water the plants"]);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("programs, files and folders of this computer stand before Rika and open; one that comes late does not take the place of the chosen row", async () => {
    const opened = [];
    let hold = null, refuses = false;
    const HERE = [
      { kind: "program", name: "Zither Studio", place: "", open: "program:zither.desktop" },
      { kind: "folder", name: "Zither", place: "~/music/Instruments", open: "file:/home/me/music/Instruments/Zither" },
      { kind: "file", name: "zither.pdf", place: "~", open: "file:/home/me/zither.pdf" },
    ];
    const { page, problems, context } = await open("goals", { setup: async (context) => {
      await context.route("**/api/search?*", (route) => route.fulfill({ json: { query: "", total: 0, truncated: false, hits: [] } }));
      await context.route("**/api/computer?*", async (route) => { await hold; return route.fulfill({ json: { hits: HERE } }).catch(() => {}); });
      await context.route("**/api/computer/open", (route) => {
        opened.push(route.request().postDataJSON().open);
        return route.fulfill(refuses ? { status: 409, json: { error: "It isn't there any more" } } : { json: { opened: "Zither" } });
      });
    } });
    await page.locator('[data-place="flashcards"]').waitFor();
    const here = list(page).getByRole("group", { name: "On this computer" }).getByRole("option");
    const field = await openSearch(page);
    await field.fill("zither");
    await here.first().waitFor();
    assert.deepEqual(await names(page), ["Zither Studio", "Zither", "zither.pdf", "Ask Rika “zither”"]);
    assert.deepEqual(await here.locator(".meta").allInnerTexts(), ["Program", "music/Instruments", "~"]);
    assert.equal(await here.nth(1).locator(".meta").getAttribute("title"), "~/music/Instruments");
    // Enter opens the first, and the search is gone.
    await page.keyboard.press("Enter");
    await searchGone(page);
    assert.deepEqual(opened, ["program:zither.desktop"]);
    // Rika was chosen with the keys, and only then did the computer answer.
    let answer;
    hold = new Promise((done) => (answer = done));
    await openSearch(page);
    await page.keyboard.type("zither");
    await options(page).first().waitFor();
    await page.keyboard.press("ArrowDown");
    assert.deepEqual(await chosen(page), ["Ask Rika “zither”"]);
    answer();
    await here.first().waitFor();
    assert.deepEqual(await chosen(page), ["Ask Rika “zither”"], "another row was chosen under the hand");
    // One that is not there any more says so.
    refuses = true;
    await here.filter({ hasText: "zither.pdf" }).click();
    await page.getByRole("status").getByText("It isn't there any more").waitFor();
    assert.deepEqual(opened, ["program:zither.desktop", "file:/home/me/zither.pdf"]);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a note being written has its caret back after Escape", async () => {
    const { id } = await app.kitty.request("/notes/daily", { date: "2026-01-05" });
    const { page, problems, context } = await open(`notes/${id}`);
    await page.getByRole("textbox", { name: "Page title" }).press("Enter");
    const block = page.getByRole("textbox", { name: "Block 1", exact: true });
    await block.waitFor();
    await page.keyboard.type("one three");
    for (let left = 0; left < 5; left += 1) await page.keyboard.press("ArrowLeft");
    await openSearch(page);
    await page.keyboard.type("x");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.activeElement?.isContentEditable);
    await page.keyboard.type("two ");
    assert.equal(await block.innerText(), "one two three");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("actions", () => {
  test("Ctrl K 'Reload config.toml' reads the file again and says so", async () => {
    const { page, problems, context } = await open("goals");
    await page.locator('[data-place="flashcards"]').waitFor();
    const asked = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/reload" && request.method() === "POST");
    await (await openSearch(page)).fill("reload");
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
    const search = await openSearch(page);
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
    const search = await openSearch(page);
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
