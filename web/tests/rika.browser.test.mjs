// Rika's home panel, its drawer and toasts (docs/rika-design.md Q2 D, Q4 C, Q19, Q20)
// in a real browser. The page is the real Rika UI; the backend is a scripted
// stand-in served through Playwright routes and a routed WebSocket, so nothing reaches
// OpenRouter, herdr or Tern.
// Run from web/ with Node >=22 and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/rika.browser.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { mkdir } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("..", import.meta.url));
let server;
let browser;
let base;

before(async () => {
  server = await createServer({ root, logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
  await server.listen();
  base = server.resolvedUrls.local[0];
  // A fake microphone (a steady tone) that needs no permission prompt.
  browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const AGENTS = [
  { id: "herdr:w1:p1", kind: "omp", name: "omp", status: "working", task: "Wire the Rika bar", line: "edit web/src/App.svelte", since: Date.now() - 401_000, where: { herdr_pane: "w1:p1" } },
  { id: "herdr:w1:p2", kind: "claude", name: "claude", status: "blocked", task: "Tailor the CV for Lumen", line: "Allow writing resumes/lumen.pdf? [y/n]", since: Date.now() - 123_000, where: { herdr_pane: "w1:p2" } },
  { id: "tern:4", kind: "codex", name: "codex", status: "done", task: "Import CUDA lecture 7", line: "Imported 38 cards", since: Date.now() - 30_000, where: { tern_pane: "4" } },
];
const MORE = [
  ...AGENTS,
  { id: "herdr:w2:p1", kind: "omp", name: "omp tests", status: "idle", task: "Run the suite", line: "$", since: Date.now() - 60_000, where: { herdr_pane: "w2:p1" } },
  { id: "herdr:w2:p2", kind: "codex", name: "codex docs", status: "working", task: "Update GUIDE.md", line: "writing docs/GUIDE.md", since: Date.now() - 5_000, where: { herdr_pane: "w2:p2" } },
];
const now = () => new Date().toISOString();
/** Polls a condition on the stand-in backend (requests land after the click resolves). */
async function until(condition, label) {
  for (let tries = 0; tries < 100; tries += 1) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`timed out waiting for ${label}`);
}

/** A brain dump's plan as the backend sends it (kitty.core.rika.dumps.public_items). */
const planItem = (id, area, title, extra = {}) => ({ id, area, title, detail: "", source: "", count: 1, outward: false, question: null, choice: null, picked: null, result: null, ...extra });
const PLAN = {
  id: 77, duration: 9, note: { page_id: 5, title: "Brain dump · Tue 3 Nov, 21:14" }, status: "pending", decided_at: null,
  items: [
    planItem("i1", "notes", "CS 220 · Final project idea", { source: "Random idea for the CS 220 project" }),
    planItem("i2", "calendar", "Orgo midterm", { detail: "Fri 6 Nov · 10:00", source: "Orgo midterm is Friday at ten." }),
    planItem("i3", "calendar", "Study group", { detail: "19:00 · Library 3B", question: { text: "Which Tuesday?", choices: ["This Tue 3 Nov", "Next Tue 10 Nov"] }, choice: 0 }),
    planItem("i4", "cards", "Orgo: SN1 and SN2", { count: 2, source: "Make me cards on SN1 and SN2." }),
    planItem("i5", "agents", "omp on the habit tracker", { outward: true }),
  ],
};
const LINKS = { i1: ["[[CS 220 · Final project idea]]"], i2: ["[Orgo midterm (Fri 6 Nov, 10:00)](#calendar)"],
  i3: ["[Study group (Tue 10 Nov, 19:00)](#calendar)"], i4: ["[SN1 or SN2?](#flashcards)", "[E1 or E2?](#flashcards)"], i5: [] };

/**
 * A scripted Rika backend for one browser context: a fake for this test harness only.
 * "add a task …" applies a reversible action; "start an agent" waits for an approval.
 * `hold` keeps a turn streaming (or its approval back) until `release()`. With `brain`
 * (and `catalog`) it answers /api/rika/brain and /api/rika/models as kitty.web_rika does.
 */
async function fakeRika(context, { agents = AGENTS, history = [], brain = null, catalog = null } = {}) {
  const posts = [];
  const gets = [];
  let plan = null;
  let socket;
  let ids = 100;
  let hold = false;
  let held = null;
  const send = (event) => socket.send(JSON.stringify(event));
  const turns = new Map();
  async function reply(userId, text) {
    const id = ++ids;
    send({ type: "tier", message_id: id, reply_to: userId, tier: "fast", model: "demo/fast" });
    if (/^add a task/i.test(text)) {
      const task = text.replace(/^add a task\s*/i, "");
      send({ type: "token", message_id: id, reply_to: userId, text: "Added " });
      const finish = () => {
        send({ type: "action", action: { id: 7, message_id: id, tool: "add_task", summary: `Added the task “${task}”`, reversible: true, status: "done", created_at: now() } });
        send({ type: "token", message_id: id, text: `“${task}” to your tasks.` });
        send({ type: "message", message: { id, role: "rika", reply_to: userId, text: `Added “${task}” to your tasks.`, tier: "fast", model: "demo/fast", status: "done", created_at: now() } });
      };
      if (hold) held = finish;
      else finish();
    } else if (/^start an agent/i.test(text)) {
      send({ type: "token", message_id: id, reply_to: userId, text: "Starting omp needs your approval. " });
      turns.set(9, id);
      const ask = () => send({ type: "approval", approval: { id: 9, message_id: id, tool: "start_agent", summary: "Start omp in a herdr pane", detail: "omp runs shell commands in ~/projects/kitty and spends tokens.", cost_usd: 0.42, status: "pending", created_at: now() } });
      if (hold) held = ask;
      else ask();
    } else if (/^move my study block/i.test(text)) {
      // Q13: a deterministic reply runs its tool with no model.
      send({ type: "action", action: { id: 11, message_id: id, tool: "move_event", summary: "Moved “Study: React deck” to 14:00", reversible: true, status: "done", created_at: now() } });
      send({ type: "message", message: { id, role: "rika", reply_to: userId, text: "Moved “Study: React deck” to 14:00.", tier: "fast", model: "deterministic", cost_usd: null, status: "done", created_at: now(),
        usage: { tokens_in: 0, tokens_cached: 0, tokens_out: 0, path: ["move_event"], signature: "move-event", remembered: false, shortcut: false } } });
    } else {
      send({ type: "message", message: { id, role: "rika", reply_to: userId, text: "I can't do that in this harness.", tier: "fast", status: "done", created_at: now() } });
    }
  }
  // Voice (Q3, Q5): the page streams PCM after voice.start; the stand-in "hears" a script,
  // one more word per 0.25 s of audio, and one dump line per second.
  const voice = { controls: [], bytes: 0, session: null, mode: null, said: 0 };
  const COMMAND = "Add a task buy milk";
  const DUMP = ["Orgo midterm is Friday at ten.", "Make me cards on SN1 and SN2.", "Ask Priya for the export today."];
  const spokenSoFar = () => COMMAND.split(" ").slice(0, Math.floor(voice.bytes / 8000)).join(" ");
  const finalOf = () => voice.mode === "dump"
    ? { text: DUMP.join(" "), segments: DUMP.map((text, index) => ({ start: index * 3, end: index * 3 + 3, text })), duration: 9 }
    : { text: COMMAND, segments: [{ start: 0, end: 2, text: COMMAND }], duration: 2 };
  const voiced = (event) => send({ ...event, session: voice.session, mode: voice.mode });
  await context.routeWebSocket("**/api/rika/stream", (ws) => {
    socket = ws;
    ws.onMessage((message) => {
      if (typeof message !== "string") {
        if (!voice.session) return;
        voice.bytes += message.length;
        if (voice.mode === "dump") {
          while (voice.said < Math.min(DUMP.length, Math.floor(voice.bytes / 32000))) {
            voiced({ type: "voice.segment", index: voice.said, start: voice.said * 3, end: voice.said * 3 + 3, text: DUMP[voice.said] });
            voice.said += 1;
          }
          voiced({ type: "voice.partial", text: "and um" });
        } else voiced({ type: "voice.partial", text: spokenSoFar() });
        return;
      }
      const control = JSON.parse(message);
      voice.controls.push(control);
      if (control.type === "voice.start") {
        Object.assign(voice, { session: control.session, mode: control.mode, bytes: 0, said: 0 });
        voiced({ type: "voice.state", state: "loading" });
        voiced({ type: "voice.state", state: "listening" });
      } else if (control.type === "voice.mode") {
        voice.mode = control.mode;
        voiced({ type: "voice.state", state: "listening" });
      } else if (control.type === "voice.stop") {
        voiced({ type: "voice.state", state: "finishing" });
        voiced({ type: "voice.final", ...finalOf() });
        voice.session = null;
      } else if (control.type === "voice.cancel") {
        voiced({ type: "voice.state", state: "cancelled" });
        voice.session = null;
      }
    });
  });
  // The Agents cards read the agent skills catalogue (every kind off here; agentSkills.browser.test.mjs covers it).
  await context.route("**/api/terminal/agent-skills", (route) => route.fulfill({ json: { can_open: false, kinds: ["omp", "claude", "codex"].map((kind) =>
    ({ kind, label: kind, enabled: false, skills: [], mcp: [], plugins: [] })) } }));
  await context.route("**/api/rika/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const body = request.postData() ? JSON.parse(request.postData()) : undefined;
    if (request.method() === "POST") posts.push({ path, body, header: request.headers()["x-kitty-request"] });
    else gets.push(path);
    if (request.method() === "GET" && path === "/api/rika/history") return route.fulfill({ json: { items: history, has_more: false, next_before: null } });
    if (request.method() === "GET" && path === "/api/rika/agents") return route.fulfill({ json: { agents } });
    if (brain && path === "/api/rika/brain") {
      if (request.method() === "POST") Object.assign(brain, body, { model: body.model ?? (body.provider === brain.provider ? brain.model : "") });
      return route.fulfill({ json: brain });
    }
    if (catalog && path === "/api/rika/models") return route.fulfill({ json: catalog });
    if (path === "/api/rika/messages") {
      const userId = ++ids;
      await route.fulfill({ json: { conversation_id: 1, message_id: userId } });
      send({ type: "message", message: { id: userId, role: "user", text: body.text, source: body.spoken ? "voice" : "typed", created_at: now() } });
      setTimeout(() => reply(userId, body.text), 30);
      return;
    }
    const spoken = path.match(/^\/api\/rika\/speech\/(\d+)$/);
    if (spoken) return route.fulfill({ json: { text: "Added “buy milk” to your tasks.", audio: "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=" } });
    if (path === "/api/rika/dumps") {
      const userId = ++ids;
      await route.fulfill({ json: { conversation_id: 1, message_id: userId } });
      send({ type: "message", message: { id: userId, role: "user", text: body.transcript, source: "dump", created_at: now() } });
      setTimeout(() => {
        const replyId = ++ids;
        plan = { ...PLAN, message_id: replyId, request_id: userId, created_at: now() };
        send({ type: "tier", message_id: replyId, reply_to: userId, tier: "standard", model: "demo" });
        send({ type: "plan", plan });
        send({ type: "message", message: { id: replyId, role: "rika", reply_to: userId, text: "One plan from your brain dump: 5 items in notes, calendar, cards and agents.", tier: "standard", status: "done", created_at: now() } });
      }, 30);
      return;
    }
    const decided = path.match(/^\/api\/rika\/plans\/(\d+)$/);
    if (decided) {
      const picked = new Set(body.items ?? []);
      const running = { ...plan, status: body.decision === "approve" ? "running" : "dismissed", items: plan.items.map((item) => ({ ...item, picked: picked.has(item.id) })) };
      await route.fulfill({ json: { plan: running } });
      if (body.decision !== "approve") return;
      setTimeout(() => {
        const items = running.items.map((item) => ({ ...item, choice: body.choices?.[item.id] ?? item.choice,
          result: item.picked ? { status: "done", summary: item.title, links: LINKS[item.id] } : { status: "skipped", summary: "Not ticked", links: [] } }));
        send({ type: "plan", plan: { ...running, status: "applied", items } });
      }, 30);
      return;
    }
    const approval = path.match(/^\/api\/rika\/approvals\/(\d+)$/);
    if (approval) {
      const status = body.decision === "approve" ? "approved" : "rejected";
      const decided = { id: Number(approval[1]), message_id: turns.get(Number(approval[1])), tool: "start_agent", summary: "Start omp in a herdr pane", detail: "omp runs shell commands in ~/projects/kitty and spends tokens.", cost_usd: 0.42, status, created_at: now() };
      await route.fulfill({ json: { approval: decided } });
      send({ type: "approval", approval: decided });
      const id = decided.message_id;
      setTimeout(() => {
        if (status === "approved") {
          send({ type: "action", action: { id: 8, message_id: id, tool: "start_agent", summary: "Started omp in herdr pane w1:p3", reversible: false, status: "done", created_at: now() } });
          send({ type: "token", message_id: id, text: "omp is running." });
        }
        const text = status === "approved" ? "Starting omp needs your approval. omp is running." : "Starting omp needs your approval. I did not start it.";
        send({ type: "message", message: { id, role: "rika", text, tier: "fast", status: "done", created_at: now() } });
      }, 30);
      return;
    }
    const undo = path.match(/^\/api\/rika\/actions\/(\d+)\/undo$/);
    if (undo) {
      const action = { id: Number(undo[1]), tool: "add_task", summary: "Added the task “buy milk”", reversible: true, status: "undone" };
      await route.fulfill({ json: { action } });
      send({ type: "action", action });
      return;
    }
    // Q16: Send holds the draft for 30 s; Undo-send cancels it until then; Discard drops it.
    const mail = path.match(/^\/api\/rika\/mail\/drafts\/([0-9a-z]+)\/(send|undo|discard)$/);
    if (mail) {
      const current = history.find((item) => item.kind === "mail" && item.id === mail[1]);
      if (!current) return route.fulfill({ status: 404, json: { error: "Unknown draft" } });
      const status = { send: "scheduled", undo: "cancelled", discard: "discarded" }[mail[2]];
      Object.assign(current, { status, send_after: status === "scheduled" ? new Date(Date.now() + 30_000).toISOString() : null, updated_at: now() });
      await route.fulfill({ json: { draft: current } });
      send({ type: "mail", mail: current });
      return;
    }
    // Without Tern, opening a herdr agent answers the view that shows it instead.
    if (/^\/api\/rika\/agents\/[^/]+\/open$/.test(path))
      return route.fulfill({ json: { ok: true, window: path.includes("w1%3Ap1") ? null : 4, view: path.includes("w1%3Ap1") ? "herdr" : null } });
    return route.fulfill({ status: 404, json: { error: `No stand-in for ${path}` } });
  });
  return {
    posts,
    send,
    holdTurns: () => (hold = true),
    release: () => { hold = false; held?.(); held = null; },
    connected: () => Boolean(socket),
    voice,
    gets,
  };
}

/**
 * The Rika harness page. `panel` mounts the home's Rika panel (on screen) in the page;
 * `modules` are the active modules (voice input is the voice module's).
 */
async function harness({ reducedMotion, panel = false, modules = ["voice"], ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 }, reducedMotion });
  const rika = await fakeRika(context, options);
  // Spoken replies are recorded instead of played.
  await context.addInitScript(() => {
    window.__played = [];
    HTMLMediaElement.prototype.play = function play() { window.__played.push(this.src); return Promise.resolve(); };
  });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  const query = new URLSearchParams({ modules: modules.join(",") });
  if (panel) query.set("panel", "");
  await page.goto(new URL(`tests/rika-harness.html?${query}`, base).href);
  await page.waitForFunction(() => !!window.rikaHarness);
  await page.waitForFunction(() => window.rikaHarness.connected());
  return { page, rika, problems, context };
}
const drawer = (page) => page.getByRole("dialog", { name: "Rika" });
const field = (page) => page.getByRole("textbox", { name: "Ask Rika" });
const toasts = (page) => page.getByRole("list", { name: "Rika replies" });
/** Types into Rika's field, opening the drawer (Ctrl + J) first when no field is on screen. */
const ask = async (page, text) => {
  if (!(await field(page).count())) await page.keyboard.press("Control+j");
  await field(page).fill(text);
  await field(page).press("Enter");
};

test("no bar: the page keeps the whole window; Ctrl + J opens the drawer with Ask Rika… focused at its foot", async () => {
  const { page, problems, context } = await harness();
  assert.equal(await page.locator(".rika-bar").count(), 0, "a Rika bar is still drawn");
  assert.equal(await field(page).count(), 0, "a Rika field is drawn outside the drawer");
  const view = await page.locator("#view").boundingBox();
  assert.equal(Math.round(view.y + view.height), 800, "the page does not reach the window's foot");
  await page.keyboard.press("Control+j");
  await drawer(page).waitFor();
  assert.equal(await field(page).getAttribute("placeholder"), "Ask Rika…");
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Ask Rika", "the field is not focused");
  const [box, input] = await Promise.all([drawer(page).boundingBox(), field(page).boundingBox()]);
  assert.ok(input.y > box.y + box.height - 80, "the field is not at the drawer's foot");
  assert.equal(await drawer(page).locator("kbd").count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("Enter sends; the reply lands as a toast with its tier beside the drawer, which holds the exchange", async () => {
  const { page, rika, problems, context } = await harness();
  await ask(page, "Add a task buy milk");
  const toast = toasts(page).getByRole("listitem").filter({ hasText: "Added “buy milk” to your tasks." });
  await toast.waitFor();
  assert.deepEqual(rika.posts.map(({ path, body, header }) => [path, body, header]), [["/api/rika/messages", { text: "Add a task buy milk" }, "1"]]);
  assert.equal(await field(page).inputValue(), "");
  assert.equal((await toast.locator("[data-tier]").innerText()).toLowerCase(), "fast");
  assert.ok(await toast.getByRole("button", { name: "Undo" }).isVisible());
  await toast.evaluate((node) => Promise.all(node.getAnimations().map((animation) => animation.finished)));
  const [card, side] = await Promise.all([toast.boundingBox(), drawer(page).boundingBox()]);
  assert.ok(card.x + card.width <= side.x, "the toast is under the drawer");
  const history = drawer(page);
  await history.getByText("Add a task buy milk").waitFor();
  await history.getByText("Added “buy milk” to your tasks.").waitFor();
  const action = history.getByRole("article").filter({ hasText: "Added the task “buy milk”" });
  assert.ok(await action.getByRole("button", { name: "Undo" }).isVisible());
  assert.deepEqual(problems, []);
  await context.close();
});

test("Undo reverts the action, from the toast or the drawer", async () => {
  const { page, rika, problems, context } = await harness();
  await ask(page, "Add a task buy milk");
  const toast = toasts(page).getByRole("listitem").filter({ hasText: "buy milk" });
  await toast.getByRole("button", { name: "Undo" }).click();
  await toast.getByText("Undone").waitFor();
  assert.deepEqual(rika.posts.at(-1), { path: "/api/rika/actions/7/undo", body: {}, header: "1" });
  assert.equal(await toast.getByRole("button", { name: "Undo" }).count(), 0);
  const action = drawer(page).getByRole("article").filter({ hasText: "Added the task “buy milk”" });
  await action.getByText("Undone").waitFor();
  assert.equal(await action.getByRole("button", { name: "Undo" }).count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("an approval opens the drawer by itself without taking focus; Approve continues the turn and the drawer closes", async () => {
  const { page, rika, problems, context } = await harness();
  rika.holdTurns();
  await ask(page, "Start an agent");
  await page.keyboard.press("Escape");
  await drawer(page).waitFor({ state: "detached" });
  const before = await page.evaluate(() => document.activeElement?.tagName);
  rika.release();
  const history = drawer(page);
  await history.waitFor();
  const card = history.getByRole("article").filter({ hasText: "Start omp in a herdr pane" });
  await card.waitFor();
  assert.match(await card.innerText(), /omp runs shell commands in ~\/projects\/kitty and spends tokens\./);
  assert.match(await card.innerText(), /\$0\.42/);
  assert.equal(await page.evaluate(() => document.activeElement?.tagName), before, "opening by itself took focus");
  await card.getByRole("button", { name: "Approve" }).click();
  await history.waitFor({ state: "detached" });
  assert.deepEqual(rika.posts.at(-1), { path: "/api/rika/approvals/9", body: { decision: "approve" }, header: "1" });
  await toasts(page).getByText("omp is running.").waitFor();
  await page.keyboard.press("Control+j");
  await drawer(page).getByRole("article").filter({ hasText: "Start omp in a herdr pane" }).getByText("Approved").waitFor();
  await drawer(page).getByText("Started omp in herdr pane w1:p3").waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("a check-in waits in the conversation without opening the drawer; a date question opens it", async () => {
  const { page, rika, problems, context } = await harness();
  await page.waitForFunction(() => true);
  const question = (id, kind, text, choices) => ({
    id, plan_kind: kind, status: "pending", decided_at: null, duration: 0, note: null, message_id: id + 100, request_id: id + 200, created_at: new Date().toISOString(),
    items: [{ id: "q1", area: "tasks", title: text, detail: "", source: "", outward: false, count: null, picked: true, choice: 0, question: { text, choices }, result: null }],
  });
  // Rika's own question: nothing opens by itself.
  rika.send({ type: "plan", plan: question(81, "checkin", "Did you finish “Email the lab report”?", ["Done", "Tomorrow", "Another day", "Drop"]) });
  await page.waitForTimeout(400);
  assert.equal(await drawer(page).count(), 0, "a check-in opened the drawer by itself");
  // The answer to something just asked: the drawer opens, and the check-in is there too.
  rika.send({ type: "plan", plan: question(82, "confirm", "Is “Lab report” on Fri 20 Nov or Fri 27 Nov?", ["Fri 20 Nov", "Fri 27 Nov"]) });
  const history = drawer(page);
  await history.getByRole("article", { name: "Date question" }).waitFor();
  await history.getByRole("article", { name: "Check-in" }).getByRole("button", { name: "Tomorrow" }).waitFor();
  // Once the date question is settled, the check-in alone does not hold the drawer open.
  rika.send({ type: "plan", plan: { ...question(82, "confirm", "Is “Lab report” on Fri 20 Nov or Fri 27 Nov?", ["Fri 20 Nov", "Fri 27 Nov"]), status: "applied", decided_at: new Date().toISOString() } });
  await history.waitFor({ state: "detached" });
  assert.deepEqual(problems, []);
  await context.close();
});

test("a drawer you opened yourself stays open after Reject, which the turn reports", async () => {
  const { page, rika, problems, context } = await harness();
  await ask(page, "Start an agent");
  const card = drawer(page).getByRole("article").filter({ hasText: "Start omp in a herdr pane" });
  await card.getByRole("button", { name: "Reject" }).click();
  await card.getByText("Rejected").waitFor();
  assert.deepEqual(rika.posts.at(-1).body, { decision: "reject" });
  await drawer(page).getByText("I did not start it.").waitFor();
  assert.ok(await drawer(page).isVisible(), "a drawer opened by hand closed by itself");
  assert.deepEqual(problems, []);
  await context.close();
});

test("Agents lists every running agent with its state; a card opens its Tern window", async () => {
  const { page, rika, problems, context } = await harness();
  await page.keyboard.press("Control+j");
  const sections = drawer(page).getByRole("group", { name: "Rika sections" });
  await sections.getByRole("button", { name: /^Agents/ }).click();
  const section = drawer(page).getByRole("region", { name: "Agents" });
  await section.getByRole("article").first().waitFor();
  assert.equal(await section.getByRole("article").count(), 3);
  rika.send({ type: "agents", agents: MORE });
  await section.getByRole("article").nth(4).waitFor();
  assert.equal(await section.getByRole("article").count(), 5);
  const blocked = section.getByRole("article").filter({ hasText: "Tailor the CV for Lumen" });
  assert.match(await blocked.innerText(), /blocked/i);
  assert.match(await blocked.innerText(), /Allow writing resumes\/lumen\.pdf\? \[y\/n\]/);
  assert.match(await blocked.innerText(), /\d+:\d\d/);
  await blocked.getByRole("button", { name: "Open window" }).click();
  await until(() => rika.posts.length === 1, "the open request from the Agents card");
  assert.equal(rika.posts.at(-1).path, "/api/rika/agents/herdr%3Aw1%3Ap2/open");
  assert.deepEqual(problems, []);
  await context.close();
});

const working = (page) => page.locator(".rika-field").evaluate((node) => {
  const ring = node.querySelector(".rika-mark .ring");
  return { streaming: node.dataset.streaming === "true", accent: node.classList.contains("working"), animation: getComputedStyle(ring).animationName,
    glow: getComputedStyle(node).boxShadow };
});

test("while Rika writes, its mark turns and the field takes the accent, with no glow; then it rests", async () => {
  const { page, rika, problems, context } = await harness();
  await page.keyboard.press("Control+j");
  assert.deepEqual(await working(page), { streaming: false, accent: false, animation: "none", glow: "none" });
  rika.holdTurns();
  await ask(page, "Add a task buy milk");
  await page.waitForFunction(() => document.querySelector(".rika-field")?.dataset.streaming === "true");
  const lit = await working(page);
  assert.ok(lit.accent && lit.animation !== "none" && lit.glow === "none", JSON.stringify(lit));
  rika.release();
  await toasts(page).getByText("Added “buy milk” to your tasks.").waitFor();
  await page.waitForFunction(() => document.querySelector(".rika-field")?.dataset.streaming === "false");
  assert.equal((await working(page)).animation, "none");
  assert.deepEqual(problems, []);
  await context.close();
});

test("under Reduce motion the mark stays still while Rika writes", async () => {
  const { page, rika, problems, context } = await harness({ reducedMotion: "reduce" });
  rika.holdTurns();
  await ask(page, "Add a task buy milk");
  await page.waitForFunction(() => document.querySelector(".rika-field")?.dataset.streaming === "true");
  const lit = await working(page);
  assert.ok(lit.accent, "the field does not show that Rika is writing");
  assert.equal(lit.animation, "none");
  rika.release();
  assert.deepEqual(problems, []);
  await context.close();
});

test("Rika opening a view navigates; the shortcut toggles the drawer and Escape closes it", async () => {
  const { page, rika, problems, context } = await harness();
  rika.send({ type: "navigate", view: "calendar" });
  await page.waitForFunction(() => window.rikaHarness.navigations.length === 1);
  assert.deepEqual(await page.evaluate(() => window.rikaHarness.navigations), ["calendar"]);
  await page.keyboard.press("Control+j");
  await drawer(page).waitFor();
  await page.keyboard.press("Control+j");
  await drawer(page).waitFor({ state: "detached" });
  await page.keyboard.press("Control+j");
  await drawer(page).getByRole("button", { name: "Close Rika" }).focus();
  await page.keyboard.press("Escape");
  await drawer(page).waitFor({ state: "detached" });
  assert.deepEqual(problems, []);
  await context.close();
});

test("earlier history loads into the drawer, oldest first", async () => {
  const history = [
    { kind: "message", id: 1, role: "user", text: "What's due before Lumen's interview?", created_at: "2026-11-02T11:05:00Z" },
    { kind: "message", id: 2, role: "rika", text: "3 flashcard decks and the CUDA take-home.", tier: "standard", status: "done", reply_to: 1, created_at: "2026-11-02T11:05:04Z" },
  ];
  const { page, problems, context } = await harness({ history });
  await page.keyboard.press("Control+j");
  const texts = await drawer(page).locator("[data-entry]").allInnerTexts();
  assert.match(texts[0], /What's due before Lumen's interview\?/);
  assert.match(texts[1], /3 flashcard decks and the CUDA take-home\./);
  assert.match(texts[1], /standard/i);
  assert.equal(await toasts(page).count(), 0, "history raised toasts");
  assert.deepEqual(problems, []);
  await context.close();
});

// The home panel ---------------------------------------------------------------------

test("on screen, the home panel holds the conversation: replies land in it, never as toasts or a drawer", async () => {
  const { page, rika, problems, context } = await harness({ panel: true });
  const panel = page.getByRole("region", { name: "Rika" });
  await panel.waitFor();
  const [box, input] = await Promise.all([panel.boundingBox(), field(page).boundingBox()]);
  assert.ok(input.y + input.height >= box.y + box.height - 12, "the field is not at the panel's foot");
  await panel.getByText("Ask anything below. Hold Space to talk.").waitFor();
  await ask(page, "Add a task buy milk");
  await panel.getByText("Added “buy milk” to your tasks.").waitFor();
  await panel.getByRole("article").filter({ hasText: "Added the task “buy milk”" }).getByRole("button", { name: "Undo" }).waitFor();
  assert.equal(await toasts(page).count(), 0, "a toast showed beside the panel");
  // An approval waits in the panel, not in a drawer.
  await ask(page, "Start an agent");
  const card = panel.getByRole("article").filter({ hasText: "Start omp in a herdr pane" });
  await card.waitFor();
  assert.equal(await drawer(page).count(), 0, "the approval opened the drawer over the panel");
  assert.match(await panel.locator("header").first().innerText(), /1 waiting/);
  await card.getByRole("button", { name: "Approve" }).click();
  await card.getByText("Approved").waitFor();
  // Ctrl + J focuses the panel's field instead of opening the drawer.
  await page.locator("body").click({ position: { x: 10, y: 10 } });
  await page.keyboard.press("Control+j");
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Ask Rika");
  assert.equal(await drawer(page).count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

// The model and thinking chips beside the field (kitty.core.rika.brain) ------------------

const LEVELS = ["off", "low", "medium", "high", "max"];
const TIER_MODELS = { fast: "", standard: "", deep: "" };
const brainOf = (provider, extra = {}) => ({ provider, models: { ...TIER_MODELS }, model: "", thinking: "medium", thinking_levels: LEVELS,
  defaults: { fast: "anthropic/claude-haiku-5-5", standard: "anthropic/claude-sonnet-5-5", deep: "anthropic/claude-opus-5-5" }, omp_installed: true, ...extra });
const OMP_CATALOG = { provider: "omp", auto: ["off", "low", "high"], models: [
  { id: "anthropic/claude-opus-5-5", label: "Claude Opus 5.5", thinking: LEVELS },
  { id: "anthropic/claude-sonnet-5-5", label: "Claude Sonnet 5.5", thinking: ["off", "low", "medium", "high"] },
  { id: "anthropic/claude-haiku-5-5", label: "Claude Haiku 5.5", thinking: ["off", "low", "high"] },
  { id: "openai-codex/gpt-5-codex", label: "GPT-5 Codex", thinking: ["off", "low", "medium", "high"] },
] };
const chip = (page, name) => page.getByRole("combobox", { name });
const menuOptions = async (page, name) => (await page.getByRole("listbox", { name }).getByRole("option").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
/** Waits for the menus' open and close transitions. */
const settled = (page) => page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished)));
const brainPosts = (rika) => rika.posts.filter((post) => post.path === "/api/rika/brain").map((post) => post.body);

test("with omp, the Model chip lists Auto and omp's models; a model that lacks the effort takes the nearest it has", async () => {
  const { page, rika, problems, context } = await harness({ panel: true, brain: brainOf("omp"), catalog: OMP_CATALOG });
  await chip(page, "Model").waitFor();
  // Show the saved effort honestly even when Auto's catalog has since changed.
  assert.equal((await chip(page, "Model").innerText()).trim(), "Auto");
  assert.equal((await chip(page, "Thinking").innerText()).trim(), "Medium");
  // In the narrow home panel the chips take a line of their own: the words keep the field's width.
  const [box, input] = await Promise.all([page.locator(".rika-field").boundingBox(), field(page).boundingBox()]);
  assert.ok(input.width > box.width * 0.8, `the chips squeeze the field's words (${input.width} of ${box.width})`);
  await chip(page, "Model").click();
  assert.deepEqual(await menuOptions(page, "Model"), ["Auto by request ✓", "Claude Opus 5.5 anthropic/claude-opus-5-5",
    "Claude Sonnet 5.5 anthropic/claude-sonnet-5-5", "Claude Haiku 5.5 anthropic/claude-haiku-5-5", "GPT-5 Codex openai-codex/gpt-5-codex"]);
  await mkdir("/tmp/rika-model-effort", { recursive: true });
  await settled(page);
  await page.screenshot({ path: "/tmp/rika-model-effort/model-menu.png" });
  await page.getByRole("option", { name: /Claude Opus 5\.5/ }).click();
  await until(() => brainPosts(rika).length === 1, "the model choice");
  assert.deepEqual(brainPosts(rika)[0], { provider: "omp", models: TIER_MODELS, model: "anthropic/claude-opus-5-5", thinking: "medium" });
  await page.waitForFunction(() => document.querySelector('[aria-label="Model"]')?.textContent.trim() === "Opus 5.5");
  await page.waitForFunction(() => document.querySelector('[aria-label="Thinking"]')?.textContent.trim() === "Medium");
  await chip(page, "Thinking").click();
  assert.deepEqual(await menuOptions(page, "Thinking"), ["Off", "Low", "Medium ✓", "High", "Max"]);
  await page.getByRole("option", { name: "Max" }).click();
  await until(() => brainPosts(rika).length === 2, "the thinking choice");
  assert.equal(brainPosts(rika)[1].thinking, "max");
  assert.equal(brainPosts(rika)[1].model, "anthropic/claude-opus-5-5");
  // Haiku has no max: the nearest it has, high, is saved with it.
  await chip(page, "Model").click();
  await page.getByRole("option", { name: /Claude Haiku 5\.5/ }).click();
  await until(() => brainPosts(rika).length === 3, "the second model choice");
  assert.deepEqual(brainPosts(rika)[2], { provider: "omp", models: TIER_MODELS, model: "anthropic/claude-haiku-5-5", thinking: "high" });
  await page.waitForFunction(() => document.querySelector('[aria-label="Thinking"]')?.textContent.trim() === "High");
  await chip(page, "Thinking").click();
  assert.deepEqual(await menuOptions(page, "Thinking"), ["Off", "Low", "High ✓"]);
  await page.keyboard.press("Escape");
  await settled(page);
  await page.screenshot({ path: "/tmp/rika-model-effort/chips.png" });
  assert.deepEqual(problems, []);
  await context.close();
});

test("with OpenRouter both chips show too; a long catalog is searchable", async () => {
  const models = Array.from({ length: 12 }, (_, index) => ({ id: `vendor/model-${index}`, label: `Vendor: Model ${index}`, thinking: index % 2 ? ["off"] : ["off", "low", "medium", "high"] }));
  const { page, rika, problems, context } = await harness({ panel: true, brain: brainOf("openrouter", { thinking: "off" }),
    catalog: { provider: "openrouter", auto: LEVELS, models } });
  await chip(page, "Model").waitFor();
  assert.equal((await chip(page, "Thinking").innerText()).trim(), "Off");
  await chip(page, "Model").click();
  await page.getByRole("searchbox", { name: "Search Model" }).fill("model 10");
  assert.deepEqual(await menuOptions(page, "Model"), ["Vendor: Model 10 vendor/model-10"]);
  await page.keyboard.press("Enter");
  await until(() => brainPosts(rika).length === 1, "the model choice");
  assert.deepEqual(brainPosts(rika)[0], { provider: "openrouter", models: TIER_MODELS, model: "vendor/model-10", thinking: "off" });
  await page.waitForFunction(() => document.querySelector('[aria-label="Model"]')?.textContent.trim() === "Model 10");
  await chip(page, "Thinking").click();
  assert.deepEqual(await menuOptions(page, "Thinking"), ["Off ✓", "Low", "Medium", "High"]);
  assert.deepEqual(problems, []);
  await context.close();
});

test("the panel names what is open and sends it with each message; a suggestion sends at once and × skips one message", async () => {
  const { page, rika, problems, context } = await harness({ panel: true });
  const panel = page.getByRole("region", { name: "Rika" });
  await panel.waitFor();
  assert.equal(await panel.getByText("Looking at").count(), 0, "a chip shows with nothing open");
  const deck = { kind: "deck", id: 7, title: "Cell biology", detail: "3 cards due" };
  await page.evaluate((item) => window.rikaHarness.focus("flashcards", item), deck);
  await panel.getByText("Cell biology").waitFor();
  assert.match(await panel.locator(".rika-focus").innerText(), /Looking at · Cell biology/);
  await panel.getByRole("group", { name: "Ask about this" }).getByRole("button", { name: "Quiz me on this deck" }).click();
  const sent = () => rika.posts.filter((post) => post.path === "/api/rika/messages").map((post) => post.body);
  await until(() => sent().length === 1, "the suggestion");
  assert.deepEqual(sent()[0], { text: "Quiz me on this deck", context: { view: "flashcards", item: deck } });
  // × leaves the item out of the next message only.
  await panel.getByRole("button", { name: "Don't share Cell biology with the next message" }).click();
  await panel.getByText("Not sharing").waitFor();
  assert.equal(await panel.getByRole("group", { name: "Ask about this" }).count(), 0, "suggestions stay while not sharing");
  await ask(page, "what is due today");
  await until(() => sent().length === 2, "the typed request");
  assert.deepEqual(sent()[1], { text: "what is due today", context: { view: "flashcards" } });
  await panel.getByText("Looking at").waitFor();
  await ask(page, "and tomorrow");
  await until(() => sent().length === 3, "the next request");
  assert.deepEqual(sent()[2].context, { view: "flashcards", item: deck });
  // On Rika's own page with nothing open, nothing is sent.
  await page.evaluate(() => window.rikaHarness.focus("rika", null));
  await ask(page, "hello");
  await until(() => sent().length === 4, "the request on Rika's page");
  assert.deepEqual(sent()[3], { text: "hello" });
  assert.deepEqual(problems, []);
  await context.close();
});

test("without the voice module Rika is text only: Space types, no Brain dump, no hint", async () => {
  const { page, rika, problems, context } = await harness({ panel: true, modules: [] });
  const panel = page.getByRole("region", { name: "Rika" });
  await panel.getByText("Ask anything below.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Brain dump" }).count(), 0);
  await field(page).focus();
  await page.keyboard.down(" ");
  await page.waitForTimeout(500);
  await page.keyboard.up(" ");
  assert.equal(await field(page).inputValue(), " ", "a held Space did not type");
  assert.equal(rika.voice.controls.length, 0, "the microphone was opened");
  await page.evaluate(async () => (await import("/src/lib/rika/session.svelte.ts")).rika.listen("dump"));
  assert.equal(rika.voice.controls.length, 0, "a brain dump started without the voice module");
  assert.deepEqual(problems, []);
  await context.close();
});

// Voice and brain dumps (Q3 A, Q4 C, Q5 A, Q6 C, Q7 A, Q8 A, Q20 A) ------------------

const listeningMode = (page) => page.evaluate(() => document.querySelector(".rika-field")?.dataset.listening ?? null);

test("with voice on, Space types the moment it goes down, and a letter pressed before it comes up is typing, not talking", async () => {
  const { page, rika, problems, context } = await harness();
  await page.keyboard.press("Control+j");
  await field(page).fill("hi");
  await page.keyboard.down(" ");
  assert.equal(await field(page).inputValue(), "hi ", "the space waited for the key to come up");
  await page.keyboard.press("t");
  await page.waitForTimeout(500);
  await page.keyboard.up(" ");
  await page.keyboard.type("here");
  assert.equal(await field(page).inputValue(), "hi there", "fast typing reordered or lost the space");
  assert.equal(await listeningMode(page), null, "fast typing started listening");
  assert.equal(rika.voice.controls.length, 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("a Space tap types a space; a hold past 0.3 s listens, the mark turns, and letting go sends it spoken", async () => {
  const { page, rika, problems, context } = await harness();
  await page.keyboard.press("Control+j");
  await field(page).fill("hi");
  await field(page).press("Space");
  assert.equal(await field(page).inputValue(), "hi ", "a tap did not type its space");
  assert.equal(await listeningMode(page), null);
  await field(page).fill("");
  await page.keyboard.down(" ");
  await page.waitForTimeout(200);
  assert.equal(await listeningMode(page), null, "listening began before 0.3 s");
  await page.waitForFunction(() => document.querySelector(".rika-field")?.dataset.listening === "command");
  assert.notEqual((await working(page)).animation, "none", "the mark does not turn while listening");
  await until(() => rika.voice.bytes > 16000, "microphone audio on the socket");
  assert.deepEqual(rika.voice.controls[0], { type: "voice.start", session: rika.voice.controls[0].session, mode: "command" });
  await page.waitForFunction(() => document.querySelector('[aria-label="Ask Rika"]').placeholder.startsWith("Add a task"));
  // Q5: no keycap, even while listening.
  assert.equal(await drawer(page).locator("kbd").count(), 0);
  assert.equal(await field(page).inputValue(), "", "holding typed spaces");
  await page.keyboard.up(" ");
  await until(() => rika.posts.some((post) => post.path === "/api/rika/messages"), "the spoken request");
  assert.deepEqual(rika.posts.at(-1).body, { text: "Add a task buy milk", spoken: true });
  assert.ok(rika.voice.controls.some((control) => control.type === "voice.stop"));
  await toasts(page).getByText("Added “buy milk” to your tasks.").waitFor();
  assert.equal(await listeningMode(page), null);
  // Q6 C: the reply to a spoken request is spoken back.
  await page.waitForFunction(() => window.__played.length === 1);
  assert.ok(rika.gets.some((path) => /^\/api\/rika\/speech\/\d+$/.test(path)));
  assert.match(await page.evaluate(() => window.__played[0]), /^data:audio\/wav;base64,/);
  await drawer(page).locator(".you").getByText("spoken", { exact: true }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("a typed request is never spoken; Escape drops what is being said", async () => {
  const { page, rika, problems, context } = await harness();
  await ask(page, "Add a task buy milk");
  await toasts(page).getByText("Added “buy milk” to your tasks.").waitFor();
  await field(page).fill("remind me");
  await page.keyboard.down(" ");
  await page.waitForFunction(() => document.querySelector(".rika-field")?.dataset.listening === "command");
  await until(() => rika.voice.controls.some((control) => control.type === "voice.start"), "voice.start");
  await page.keyboard.press("Escape");
  await page.keyboard.up(" ");
  await until(() => rika.voice.controls.some((control) => control.type === "voice.cancel"), "voice.cancel");
  assert.equal(await listeningMode(page), null);
  assert.equal(await field(page).inputValue(), "remind me", "Escape lost the typed words");
  await page.waitForTimeout(150);
  assert.equal(rika.posts.filter((post) => post.path === "/api/rika/messages").length, 1);
  assert.equal(rika.gets.filter((path) => path.startsWith("/api/rika/speech/")).length, 0);
  assert.deepEqual(await page.evaluate(() => window.__played), []);
  assert.deepEqual(problems, []);
  await context.close();
});

test("a long hold becomes a brain dump: the live transcript follows in the drawer, the plan arrives grouped by area", async () => {
  const { page, rika, problems, context } = await harness();
  await page.keyboard.press("Control+j");
  await field(page).focus();
  await page.keyboard.down(" ");
  await page.waitForFunction(() => document.querySelector(".rika-field")?.dataset.listening === "dump", null, { timeout: 12_000 });
  await page.keyboard.up(" ");
  assert.ok(rika.voice.controls.some((control) => control.type === "voice.mode" && control.mode === "dump"));
  const history = drawer(page);
  const transcript = history.getByRole("region", { name: "Brain dump transcript" });
  await transcript.getByText("Make me cards on SN1 and SN2.").waitFor({ timeout: 10_000 });
  assert.equal(await listeningMode(page), "dump", "letting go ended the dump");
  await field(page).press("Space"); // the next Space ends it
  await until(() => rika.posts.some((post) => post.path === "/api/rika/dumps"), "the dump");
  const dump = rika.posts.find((post) => post.path === "/api/rika/dumps").body;
  assert.equal(dump.transcript, "Orgo midterm is Friday at ten. Make me cards on SN1 and SN2. Ask Priya for the export today.");
  assert.equal(dump.segments.length, 3);
  assert.equal(dump.duration, 9);
  const plan = history.getByRole("article", { name: "Brain dump plan" });
  await plan.waitFor();
  assert.deepEqual(await plan.getByRole("region").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label"))),
    ["Notes", "Calendar", "Cards", "Agents"]);
  assert.equal(await plan.getByRole("checkbox", { checked: true }).count(), 9);
  assert.ok(await plan.getByRole("button", { name: "Approve all 5" }).isVisible());
  assert.match(await plan.innerText(), /Rika asks|Which Tuesday\?/);
  assert.match(await plan.innerText(), /Approving starts it/);
  // Untick the worker and choose next Tuesday, then approve the rest.
  await plan.getByRole("checkbox", { name: "omp on the habit tracker" }).uncheck();
  await plan.getByRole("button", { name: "Next Tue 10 Nov" }).click();
  await plan.getByRole("button", { name: "Approve 4 of 5" }).click();
  assert.deepEqual(rika.posts.at(-1), { path: "/api/rika/plans/77", body: { decision: "approve", items: ["i1", "i2", "i3", "i4"], choices: { i3: 1 } }, header: "1" });
  const done = drawer(page).getByRole("article", { name: "Brain dump plan" });
  await done.getByText("Done", { exact: true }).waitFor();
  assert.match(await done.innerText(), /Study group \(Tue 10 Nov, 19:00\)/);
  assert.match(await done.innerText(), /SN1 or SN2\? · E1 or E2\?/);
  assert.match(await done.innerText(), /Dump note: Brain dump · Tue 3 Nov, 21:14/);
  await done.getByRole("button", { name: "Orgo midterm (Fri 6 Nov, 10:00)" }).click();
  await page.waitForFunction(() => window.rikaHarness.navigations.includes("calendar"));
  assert.deepEqual(problems, []);
  await context.close();
});

test("Brain dump from the drawer keeps listening until Make plan; ticking an area off and Dismiss make nothing", async () => {
  const { page, rika, problems, context } = await harness();
  await page.keyboard.press("Control+j");
  const history = drawer(page);
  await history.getByRole("button", { name: "Brain dump" }).click();
  await page.waitForFunction(() => document.querySelector(".rika-field")?.dataset.listening === "dump");
  await until(() => rika.voice.controls.length > 0, "voice.start");
  assert.equal(rika.voice.controls[0].mode, "dump");
  await history.getByRole("region", { name: "Brain dump transcript" }).getByText("Orgo midterm is Friday at ten.").waitFor({ timeout: 10_000 });
  await history.getByRole("button", { name: "Make plan" }).click();
  const plan = history.getByRole("article", { name: "Brain dump plan" });
  await plan.waitFor();
  await plan.getByRole("checkbox", { name: "All of Calendar" }).uncheck();
  assert.ok(await plan.getByRole("button", { name: "Approve 3 of 5" }).isVisible());
  await plan.getByRole("button", { name: "Dismiss" }).click();
  assert.deepEqual(rika.posts.at(-1).body, { decision: "dismiss" });
  await plan.getByText("Dismissed").waitFor();
  assert.ok(await history.isVisible(), "a drawer opened by hand closed by itself");
  assert.deepEqual(problems, []);
  await context.close();
});

test("each reply carries its readout: tier, remembered path, tokens in (cached), out and cost; no model reads Direct", async () => {
  const history = [
    { kind: "message", id: 1, role: "user", text: "Add a card: a closure is a function plus its scope", created_at: "2026-11-02T11:05:00Z" },
    { kind: "message", id: 2, role: "rika", text: "Added to “JavaScript interview”.", tier: "fast", model: "demo/fast", cost_usd: 0.0002, status: "done", reply_to: 1, created_at: "2026-11-02T11:05:02Z",
      usage: { tokens_in: 1180, tokens_cached: 960, tokens_out: 64, path: ["find_deck", "add_card"], signature: "add-card", remembered: true, shortcut: false } },
    { kind: "message", id: 3, role: "user", text: "Add a card: hoisting moves declarations up", created_at: "2026-11-02T11:06:00Z" },
    { kind: "message", id: 4, role: "rika", text: "Added to “JavaScript interview”.", tier: "fast", model: "shortcut", cost_usd: null, status: "done", reply_to: 3, created_at: "2026-11-02T11:06:01Z",
      usage: { tokens_in: 0, tokens_cached: 0, tokens_out: 0, path: ["find_deck", "add_card"], signature: "add-card", remembered: true, shortcut: true } },
  ];
  const { page, problems, context } = await harness({ history });
  await page.keyboard.press("Control+j");
  const replies = drawer(page).locator('[data-entry="message"] .said');
  await replies.first().waitFor();
  const model = replies.nth(0);
  assert.equal((await model.locator(".rika-chip").innerText()).toLowerCase(), "fast");
  await model.getByText("remembered path find_deck → add_card · 1,180 in (960 cached) · 64 out · $0.0002").waitFor();
  const shortcut = replies.nth(1);
  assert.equal(await shortcut.locator(".rika-chip").getAttribute("data-tier"), "direct");
  assert.equal((await shortcut.locator(".rika-chip").innerText()).toLowerCase(), "direct");
  await shortcut.getByText("find_deck → add_card · 0 tokens · $0").waitFor();
  // A live deterministic reply: its toast's chip says Direct too.
  await ask(page, "Move my study block to 2");
  const toast = toasts(page).getByRole("listitem").filter({ hasText: "Moved “Study: React deck” to 14:00." });
  await toast.waitFor();
  assert.equal((await toast.locator("[data-tier]").innerText()).toLowerCase(), "direct");
  assert.equal(await toast.locator("[data-tier]").getAttribute("title"), "Direct · move_event · 0 tokens · $0");
  await drawer(page).getByText("move_event · 0 tokens · $0").waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("a mail item: who and what, Auto-send · scheduling with an Undo-send countdown, and once sent Gmail can't unsend it", async () => {
  const mail = (id, extra) => ({
    kind: "mail", id: id.padEnd(32, "0"), mail_id: `m-${id}`, message_id: null, thread_id: null, to: "Maya Chen <maya@example.test>", subject: "Re: Onsite interview: pick a time",
    body: "Hi Maya,\n\nTuesday after 1pm or Thursday morning both work.\n\nBest,\nAlex", reply_kind: "scheduling", status: "scheduled", auto: true,
    send_after: new Date(Date.now() + 25_000).toISOString(), sent_at: null, error: null, original: null, created_at: now(), updated_at: now(), ...extra,
  });
  const held = mail("a", {});
  const waiting = mail("b", { to: "Prof. Okafor <okafor@example.test>", subject: "Re: TA cover for Thursday lab?", reply_kind: "question", status: "draft", auto: false, send_after: null, body: "Yes, I can cover Thursday's 3–5 lab." });
  const { page, rika, problems, context } = await harness({ history: [held, waiting] });
  await page.keyboard.press("Control+j");
  const card = drawer(page).getByRole("article", { name: /Reply to Maya Chen/ });
  await card.waitFor();
  const text = await card.innerText();
  assert.match(text, /Maya Chen <maya@example\.test>/);
  assert.match(text, /Re: Onsite interview: pick a time/);
  assert.match(text, /Tuesday after 1pm/);
  assert.match(text, /auto-send · scheduling/i);
  const undo = card.getByRole("button", { name: /^Undo send 0:2\d$/ });
  await undo.waitFor();
  const first = await undo.innerText();
  await page.waitForFunction((before) => [...document.querySelectorAll("button")].some((node) => /^Undo send /.test(node.textContent.trim()) && node.textContent.trim() !== before), first);
  await undo.click();
  await card.getByText("Cancelled").waitFor();
  assert.deepEqual(rika.posts.at(-1), { path: `/api/rika/mail/drafts/${"a".padEnd(32, "0")}/undo`, body: {}, header: "1" });
  // A draft waits for one tap; Send holds it with the countdown.
  const okafor = drawer(page).getByRole("article", { name: /Reply to Prof\. Okafor/ });
  assert.match(await okafor.innerText(), /Reply · question/i);
  await okafor.getByRole("button", { name: "Send", exact: true }).click();
  await okafor.getByRole("button", { name: /^Undo send 0:(2\d|30)$/ }).waitFor();
  assert.deepEqual(rika.posts.at(-1), { path: `/api/rika/mail/drafts/${"b".padEnd(32, "0")}/send`, body: {}, header: "1" });
  // The stream says it went out: no more Undo, and the copy says it can't be unsent.
  rika.send({ type: "mail", mail: { ...held, status: "sent", send_after: null, sent_at: now(), updated_at: now() } });
  await card.getByText("Sent. Gmail can't unsend it.").waitFor();
  assert.match(await card.innerText(), /Auto-sent · scheduling/i);
  assert.equal(await card.getByRole("button").count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});
