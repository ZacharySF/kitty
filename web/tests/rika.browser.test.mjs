// Rika's page, her dock and her toasts (docs/rika-design.md) in a real browser. The page is the real Rika UI; the
// backend is a scripted
// stand-in served through Playwright routes and a routed WebSocket, so nothing reaches
// OpenRouter or herdr.
// Run from web/ with Node >=22 and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/rika.browser.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("..", import.meta.url));
let server;
let browser;
let base;

before(async () => {
  server = await createServer({ root, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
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
  { id: "herdr:w1:p4", kind: "codex", name: "codex", status: "done", task: "Import CUDA lecture 7", line: "Imported 38 cards", since: Date.now() - 30_000, where: { herdr_pane: "w1:p4" } },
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
 * `brief` is today's morning brief and `memory` what she remembers. `hold` keeps a turn streaming (or its approval back) until `release()`. With `brain`
 * (and `catalog`) it answers /api/rika/brain and /api/rika/models as kitty.web_rika does.
 */
async function fakeRika(context, { refuse = null, agents = AGENTS, history = [], brain = null, catalog = null, brief = null, memory = null } = {}) {
  const posts = [];
  const gets = [];
  /** What each sent picture was, by the name it is kept under. */
  const kept = new Map();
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
    if (path === "/api/rika/brief") return route.fulfill({ json: { brief } });
    if (path === "/api/rika/brief/seen") { brief = { ...brief, seen: true }; return route.fulfill({ json: { brief } }); }
    if (memory && /^\/api\/rika\/(memory|preferences|learnings)/.test(path)) return route.fulfill({ json: memory(request.method(), path, body, new URL(request.url()).searchParams.get("q")) });
    if (brain && path === "/api/rika/brain") {
      if (request.method() === "POST") Object.assign(brain, body, { model: body.model ?? (body.provider === brain.provider ? brain.model : "") });
      return route.fulfill({ json: brain });
    }
    if (catalog && path === "/api/rika/models") return route.fulfill({ json: catalog });
    if (path.startsWith("/api/rika/pictures/")) return route.fulfill({ contentType: "image/png", body: Buffer.from(kept.get(path.split("/").at(-1)), "base64") });
    if (path === "/api/rika/messages") {
      if (refuse?.()) return route.fulfill({ status: 409, json: { error: refuse() } });
      const userId = ++ids;
      const images = (body.images ?? []).map(({ data, width, height }, index) => { const name = `${userId}-${index}.png`; kept.set(name, data); return { name, width, height }; });
      await route.fulfill({ json: { conversation_id: 1, message_id: userId, images } });
      send({ type: "message", message: { id: userId, role: "user", text: body.text, images, source: body.spoken ? "voice" : "typed", created_at: now() } });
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
    // The harness has no Terminal page to open, so the answer names none (as the demo's does).
    if (/^\/api\/rika\/agents\/[^/]+\/open$/.test(path))
      return route.fulfill({ json: { ok: true, view: null } });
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

/** The Rika harness page (RikaHarness.svelte): her dock and toasts over a page, or with `onpage` her own page. `modules` are the active modules (voice input is the voice module's). */
async function harness({ reducedMotion, onpage = false, modules = ["voice"], viewport = { width: 1200, height: 800 }, setup, ...options } = {}) {
  const context = await browser.newContext({ viewport, reducedMotion });
  const rika = await fakeRika(context, options);
  await setup?.(context);
  // Spoken replies are recorded instead of played.
  await context.addInitScript(() => {
    window.__played = [];
    HTMLMediaElement.prototype.play = function play() { window.__played.push(this.src); return Promise.resolve(); };
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  const query = new URLSearchParams({ modules: modules.join(",") });
  if (onpage) query.set("page", "");
  await page.goto(new URL(`tests/rika-harness.html?${query}`, base).href, { timeout: 90_000 });
  await page.waitForFunction(() => window.rikaHarness?.connected(), null, { timeout: 60_000 });
  return { page, rika, problems, context };
}
const dock = (page) => page.getByRole("complementary", { name: /^Rika (floating|side) panel$/ });
const field = (page) => page.getByRole("textbox", { name: "Ask Rika" });
const toasts = (page) => page.getByRole("list", { name: "Rika replies" });
const tab = (page, name) => page.getByRole("navigation", { name: "Rika" }).getByRole("button", { name }).click();
/** Types into Rika's field, bringing her dock up (Ctrl + R) first when no field is on screen. */
const ask = async (page, text) => {
  if (!(await field(page).count())) await page.keyboard.press("Control+r");
  await field(page).fill(text);
  await field(page).press("Enter");
};
const messagePosts = (rika) => rika.posts.filter((post) => post.path === "/api/rika/messages").map((post) => post.body);

test("Ctrl + R brings her dock up with her field focused, again closes it and gives focus back; Escape closes it too", async () => {
  const { page, rika, problems, context } = await harness();
  assert.equal(await field(page).count(), 0, "a Rika field is drawn outside the dock");
  await page.locator("#main-content").focus();
  await page.keyboard.press("Control+r");
  await dock(page).waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Ask Rika");
  await dock(page).getByRole("group", { name: "Suggestions" }).getByRole("button", { name: "Plan my day" }).click();
  await until(() => messagePosts(rika).length === 1, "the suggestion");
  assert.deepEqual(messagePosts(rika)[0], { text: "Plan my day" });
  await dock(page).getByRole("group", { name: "Suggestions" }).waitFor({ state: "detached" });
  await page.keyboard.press("Control+r");
  await dock(page).waitFor({ state: "detached" });
  await page.waitForFunction(() => document.activeElement?.id === "main-content");
  await page.keyboard.press("Control+r");
  await dock(page).getByRole("button", { name: "Close Rika" }).focus();
  await page.keyboard.press("Escape");
  await dock(page).waitFor({ state: "detached" });
  assert.deepEqual(problems, []);
  await context.close();
});

test("Enter sends; the dock holds the exchange with what it did, one Undo each, and what it cost in a tooltip only", async () => {
  const { page, rika, problems, context } = await harness();
  await ask(page, "Move my study block to 2");
  await dock(page).getByText("Move my study block to 2").waitFor();
  // A reply that only says what it did is that one line, with its Undo.
  const reply = dock(page).getByRole("list", { name: "What Rika did" });
  await reply.getByText("Moved “Study: React deck” to 14:00").waitFor();
  assert.equal(await dock(page).getByText(/^Moved “Study: React deck” to 14:00/).count(), 1, "it is said twice");
  assert.deepEqual(rika.posts.map(({ path, body, header }) => [path, body, header]), [["/api/rika/messages", { text: "Move my study block to 2" }, "1"]]);
  assert.equal(await field(page).inputValue(), "");
  assert.match(await reply.getAttribute("title"), /Direct · move_event · 0 tokens · \$0$/);
  assert.doesNotMatch(await dock(page).innerText(), /tokens|Direct/);
  await ask(page, "Add a task buy milk");
  const did = dock(page).getByRole("list", { name: "What Rika did" }).last();
  await did.getByText("Added the task “buy milk”").waitFor();
  await did.getByRole("button", { name: /^Undo/ }).click();
  await did.getByText("Undone").waitFor();
  assert.equal(rika.posts.at(-1).path, "/api/rika/actions/7/undo");
  assert.equal(await did.getByRole("button").count(), 0);
  assert.equal(await toasts(page).count(), 0, "a toast showed beside the conversation");
  assert.deepEqual(problems, []);
  await context.close();
});

test("with her dock closed a reply lands as a toast, which can undo what it did", async () => {
  const { page, rika, problems, context } = await harness();
  rika.holdTurns();
  await ask(page, "Add a task buy milk");
  await until(() => messagePosts(rika).length === 1, "the request");
  await dock(page).getByText("Added").waitFor();
  await page.keyboard.press("Control+r");
  await dock(page).waitFor({ state: "detached" });
  rika.release();
  const toast = toasts(page).getByRole("listitem").filter({ hasText: "Added “buy milk” to your tasks." });
  await toast.getByRole("button", { name: "Undo" }).click();
  await toast.getByText("Undone").waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("an approval brings her dock up by itself, leaves focus alone, and closes it again once decided", async () => {
  const { page, rika, problems, context } = await harness();
  rika.holdTurns();
  await ask(page, "Start an agent");
  await dock(page).getByText("Starting omp needs your approval.").waitFor();
  await page.keyboard.press("Control+r");
  await dock(page).waitFor({ state: "detached" });
  await page.locator("#main-content").focus();
  rika.release();
  const card = dock(page).getByRole("article", { name: "Start omp in a herdr pane" });
  await card.waitFor();
  assert.match(await card.innerText(), /omp runs shell commands in ~\/projects\/kitty and spends tokens\./);
  assert.match(await card.innerText(), /\$0\.42/);
  assert.equal(await page.evaluate(() => document.activeElement?.id), "main-content", "opening by itself took focus");
  await card.getByRole("button", { name: "Approve" }).click();
  await dock(page).waitFor({ state: "detached" });
  assert.deepEqual(rika.posts.at(-1), { path: "/api/rika/approvals/9", body: { decision: "approve" }, header: "1" });
  await toasts(page).getByText("omp is running.").waitFor();
  await page.keyboard.press("Control+r");
  const settled = dock(page).getByRole("article", { name: "Start omp in a herdr pane" });
  await settled.getByText("Approved").waitFor();
  assert.equal(await settled.getByRole("button").count(), 0);
  await dock(page).getByText("Started omp in herdr pane w1:p3").waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("a dock you opened yourself stays open after Reject, which the turn reports", async () => {
  const { page, rika, problems, context } = await harness();
  await ask(page, "Start an agent");
  const card = dock(page).getByRole("article", { name: "Start omp in a herdr pane" });
  await card.getByRole("button", { name: "Reject" }).click();
  await card.getByText("Rejected").waitFor();
  assert.deepEqual(rika.posts.at(-1).body, { decision: "reject" });
  await dock(page).getByText("I did not start it.").waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

const question = (id, kind, text, choices, extra = {}) => ({
  id, plan_kind: kind, status: "pending", decided_at: null, duration: 0, note: null, message_id: id + 100, request_id: id + 200, created_at: now(),
  items: [{ id: "q1", area: "tasks", title: text, detail: "", source: "", outward: false, count: 1, picked: true, choice: 0, question: { text, choices }, result: null, date: { time: false } }], ...extra,
});

test("a check-in waits in the conversation without bringing her up; a date question brings her up", async () => {
  const { page, rika, problems, context } = await harness();
  rika.send({ type: "plan", plan: question(81, "checkin", "Did you finish “Email the lab report”?", ["Done", "Tomorrow", "Drop"]) });
  await page.waitForTimeout(400);
  assert.equal(await dock(page).count(), 0, "a check-in brought her up by itself");
  const asked = question(82, "confirm", "Is “Lab report” on Fri 20 Nov or Fri 27 Nov?", ["Fri 20 Nov", "Fri 27 Nov"]);
  rika.send({ type: "plan", plan: asked });
  const dates = dock(page).getByRole("article", { name: "Date question" });
  await dates.getByRole("radio", { name: "Fri 27 Nov" }).click();
  await dock(page).getByRole("article", { name: "Check-in" }).getByRole("button", { name: "Tomorrow" }).waitFor();
  // Once the date question is settled, the check-in alone does not hold her up.
  rika.send({ type: "plan", plan: { ...asked, status: "applied", decided_at: now() } });
  await dock(page).waitFor({ state: "detached" });
  assert.deepEqual(problems, []);
  await context.close();
});

test("a check-in asks once, answers in one press, and keeps the rarer answers in its menu", async () => {
  const text = "Did you finish “Email the lab report”?";
  const decided = [];
  const { page, problems, context } = await harness({ onpage: true, history: [
    { kind: "message", id: 181, role: "rika", text, status: "done", created_at: now() },
    { kind: "plan", ...question(81, "checkin", text, ["Done", "Tomorrow", "Drop"]) },
  ] });
  await context.route("**/api/rika/plans/81", (route) => {
    decided.push(route.request().postDataJSON());
    const plan = question(81, "checkin", text, ["Done", "Tomorrow", "Drop"], { status: "applied" });
    plan.items[0].choice = decided.at(-1).choices.q1;
    return route.fulfill({ json: { plan } });
  });
  const card = page.getByRole("article", { name: "Check-in" });
  await card.waitFor();
  assert.equal(await page.getByText(text).count(), 1, "the question is said twice");
  assert.deepEqual((await card.getByRole("button").allInnerTexts()).filter(Boolean), ["Tomorrow", "Done"]);
  await card.getByRole("button", { name: "More answers" }).click();
  assert.deepEqual(await page.getByRole("menuitem").allInnerTexts(), ["Another day…", "Drop", "Not now"]);
  await page.getByRole("menuitem", { name: "Another day…" }).click();
  assert.ok(await card.getByRole("button", { name: "Move" }).isDisabled(), "Move works before a day is picked");
  await card.getByRole("button", { name: "Cancel" }).click();
  await card.getByRole("button", { name: "Tomorrow" }).click();
  await until(() => decided.length === 1, "the answer");
  assert.deepEqual(decided[0], { decision: "approve", items: ["q1"], choices: { q1: 1 } });
  await card.getByRole("button", { name: "Tomorrow" }).waitFor({ state: "detached" });
  await card.getByText("Tomorrow", { exact: true }).waitFor();
  assert.equal(await card.getByRole("button").count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("Agents: a row per agent with its state in words and for how long; a row opens its session, its menu its skills", async () => {
  const { page, rika, problems, context } = await harness({ onpage: true });
  await tab(page, "Agents");
  const section = page.getByRole("region", { name: "Agents" });
  await section.getByRole("listitem").first().waitFor();
  assert.equal(await section.getByRole("listitem").count(), 3);
  rika.send({ type: "agents", agents: MORE });
  await section.getByRole("listitem").nth(4).waitFor();
  const blocked = section.getByRole("listitem").filter({ hasText: "claude" });
  const said = await blocked.innerText();
  assert.match(said, /Needs you/);
  assert.match(said, /Allow writing resumes\/lumen\.pdf\? \[y\/n\]/);
  assert.match(said, /\d+ min/);
  await section.getByRole("button", { name: "claude, Needs you" }).click();
  await until(() => rika.posts.length === 1, "the open request");
  assert.equal(rika.posts[0].path, "/api/rika/agents/herdr%3Aw1%3Ap2/open");
  await section.getByRole("button", { name: "More for claude" }).click();
  await page.getByRole("menuitem", { name: "Skills" }).click();
  await page.getByRole("heading", { name: "claude skills" }).waitFor();
  await page.locator(".page-head").getByRole("button", { name: "Rika" }).click();
  await section.getByRole("listitem").first().waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

const working = (page) => page.locator(".rika-field").evaluate((node) => ({
  streaming: node.dataset.streaming === "true", accent: node.classList.contains("working"), animation: getComputedStyle(node.querySelector(".rika-mark .ring")).animationName,
}));

for (const reducedMotion of ["no-preference", "reduce"]) {
  test(`while Rika writes the field takes the accent and her mark ${reducedMotion === "reduce" ? "stays still" : "turns"}; then it rests`, async () => {
    const { page, rika, problems, context } = await harness({ reducedMotion });
    await page.keyboard.press("Control+r");
    assert.deepEqual(await working(page), { streaming: false, accent: false, animation: "none" });
    rika.holdTurns();
    await ask(page, "Add a task buy milk");
    await page.waitForFunction(() => document.querySelector(".rika-field")?.dataset.streaming === "true");
    const lit = await working(page);
    assert.ok(lit.accent);
    assert.equal(lit.animation === "none", reducedMotion === "reduce");
    rika.release();
    await dock(page).getByText("Added “buy milk” to your tasks.").waitFor();
    await page.waitForFunction(() => document.querySelector(".rika-field")?.dataset.streaming === "false");
    assert.deepEqual(problems, []);
    await context.close();
  });
}

test("Rika opening a view navigates", async () => {
  const { page, rika, problems, context } = await harness();
  rika.send({ type: "navigate", view: "calendar" });
  await page.waitForFunction(() => window.rikaHarness.navigations.length === 1);
  assert.deepEqual(await page.evaluate(() => window.rikaHarness.navigations), ["calendar"]);
  assert.deepEqual(problems, []);
  await context.close();
});

test("a long history opens at its end with its days named, follows what is written, and lets you read back undisturbed", async () => {
  const history = Array.from({ length: 30 }, (_, index) => ({ kind: "message", id: index + 1, role: index % 2 ? "rika" : "user", text: `Line ${index + 1}\nand more of it`, status: "done", created_at: new Date(Date.UTC(2026, 10, 2 + Math.floor(index / 15), 11, index)).toISOString() }));
  const { page, rika, problems, context } = await harness({ onpage: true, history });
  await page.getByText("Line 30").waitFor();
  const scroller = page.locator(".page-scroll");
  const below = () => scroller.evaluate((node) => Math.round(node.scrollHeight - node.scrollTop - node.clientHeight));
  await page.waitForFunction(() => { const node = document.querySelector(".page-scroll"); return node.scrollTop > 0 && node.scrollHeight - node.scrollTop - node.clientHeight < 3; });
  assert.equal(await page.locator(".conversation h3").count(), 2);
  assert.equal(await page.evaluate(() => document.scrollingElement.scrollTop), 0, "the window scrolled");
  assert.equal(await toasts(page).count(), 0, "history raised toasts");
  rika.send({ type: "token", message_id: 500, text: "One\ntwo\nthree\nfour\nfive\nsix" });
  await page.getByText("three").waitFor();
  await page.waitForTimeout(100);
  assert.ok((await below()) < 3, "words being written run out of sight");
  await scroller.evaluate((node) => { node.scrollTop = 0; });
  await page.waitForTimeout(100);
  rika.send({ type: "token", message_id: 500, text: "\nseven\neight" });
  await page.getByText("eight").waitFor({ state: "attached" });
  await page.waitForTimeout(100);
  assert.equal(await scroller.evaluate((node) => node.scrollTop), 0, "reading back was interrupted");
  assert.deepEqual(problems, []);
  await context.close();
});

test("on her page an approval waits in the conversation, never in a dock, and Ctrl + R focuses her field", async () => {
  const { page, problems, context } = await harness({ onpage: true });
  await page.getByText("Ask anything. Hold Space to talk.").waitFor();
  await ask(page, "Start an agent");
  const card = page.getByRole("article", { name: "Start omp in a herdr pane" });
  await card.getByRole("button", { name: "Approve" }).click();
  await card.getByText("Approved").waitFor();
  assert.equal(await dock(page).count(), 0);
  assert.equal(await toasts(page).count(), 0);
  await tab(page, "Usage");
  await page.keyboard.press("Control+r");
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Ask Rika");
  assert.equal(await dock(page).count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("on her page's other tabs a reply still lands as a toast", async () => {
  const { page, rika, problems, context } = await harness({ onpage: true });
  rika.holdTurns();
  await ask(page, "Add a task buy milk");
  await until(() => messagePosts(rika).length === 1, "the request");
  await tab(page, "Memory");
  rika.release();
  await toasts(page).getByRole("listitem").filter({ hasText: "Added “buy milk” to your tasks." }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("today's morning brief is rows that open their goal", async () => {
  const match = (id, title) => ({ id, goal_id: 2, goal_title: "Land an internship", kind: "job", ref: String(id), title, detail: "Copper Fox", score: 1, urgent: false, due_at: null, classified_by: "keywords", status: "new", view: "jobs", created_at: now() });
  const { page, problems, context } = await harness({ onpage: true,
    history: [{ kind: "message", id: "m1", role: "rika", model: "brief", text: "Good morning. I found 2 things for your goals:\n• Trading Intern\n• Ops Intern", status: "done", created_at: now() }],
    brief: { day: "2026-11-14", created_at: now(), seen: false, message_id: "m1", mail: { drafted: 0, scheduled: 0, sent: 0 }, notes: [], items: [match(1, "Trading Intern"), match(2, "Ops Intern")] } });
  await page.getByText("Good morning. I found 2 things for your goals:").waitFor();
  assert.equal(await page.getByText("• Trading Intern").count(), 0, "the brief is listed twice");
  assert.equal(await page.getByRole("link", { name: /Trading Intern/ }).getAttribute("href"), "#goals/2");
  assert.deepEqual(problems, []);
  await context.close();
});

test("Memory: a line is changed where it stands, one is added and forgotten, learned ones are pinned, and searching finds the rest", async () => {
  const saved = [];
  const state = {
    prefs: [{ id: 1, text: "Keep replies short", source: "added", created_at: "t", updated_at: "t" }],
    learned: Array.from({ length: 10 }, (_, index) => ({ id: index + 1, kind: "posting_skill", key: `s${index}`, text: `Skill ${index}`, weight: 1, evidence: [], detail: { postings: index + 1 }, pinned: false, created_at: "t", updated_at: "t" })),
  };
  const index = { total: 5, sources: [{ source: "page", label: "Pages", items: 5, refreshed_at: "2026-11-02T10:00:00Z" }] };
  const memory = (method, path, body, q) => {
    if (method === "POST") saved.push([path, body]);
    if (path === "/api/rika/learnings") return { learnings: state.learned, jobs: {}, refreshed_at: null, forgotten: 0 };
    const learned = path.match(/learnings\/(\d+)\/(pin|forget)/);
    if (learned) {
      const item = state.learned.find((entry) => entry.id === Number(learned[1]));
      if (learned[2] === "pin") item.pinned = body.pinned;
      else state.learned = state.learned.filter((entry) => entry !== item);
      return { ok: true };
    }
    if (path === "/api/rika/preferences") {
      state.prefs.push({ id: 9, text: body.text, source: "added", created_at: "t", updated_at: "t" });
      return { preference: state.prefs.at(-1) };
    }
    const pref = path.match(/preferences\/(\d+)(\/delete)?/);
    if (pref) {
      const id = Number(pref[1]);
      if (pref[2]) { state.prefs = state.prefs.filter((item) => item.id !== id); return { deleted: id }; }
      const item = state.prefs.find((entry) => entry.id === id);
      item.text = body.text;
      return { preference: { ...item } };
    }
    return { preferences: state.prefs, index, notes_shared: false, results: q ? [{ source: "oplog", ref: "1", title: "notes block save", snippet: "", view: null }, { source: "page", ref: "4", title: "Cell biology", snippet: "short notes", view: "notes" }] : [] };
  };
  const { page, problems, context } = await harness({ onpage: true, modules: ["applyai"], memory });
  await tab(page, "Memory");
  const about = page.getByRole("list", { name: "About you" });
  await about.getByRole("button", { name: "Keep replies short", exact: true }).click();
  const edit = about.getByRole("textbox", { name: "What Rika remembers" });
  await edit.fill("Keep replies to one line");
  await edit.press("Enter");
  await about.getByRole("button", { name: "Keep replies to one line", exact: true }).waitFor();
  // Escape leaves a line as it was.
  await about.getByRole("button", { name: "Keep replies to one line", exact: true }).click();
  await edit.fill("nonsense");
  await edit.press("Escape");
  await about.getByRole("button", { name: "Keep replies to one line", exact: true }).waitFor();
  await about.getByRole("textbox", { name: "Tell Rika something to remember" }).fill("No meetings on Friday");
  await page.keyboard.press("Enter");
  await about.getByText("No meetings on Friday").waitFor();
  await about.getByRole("button", { name: "Forget “No meetings on Friday”" }).click();
  await about.getByText("No meetings on Friday").waitFor({ state: "detached" });
  assert.deepEqual(saved, [["/api/rika/preferences/1", { text: "Keep replies to one line" }], ["/api/rika/preferences", { text: "No meetings on Friday" }], ["/api/rika/preferences/9/delete", {}]]);

  const learned = page.getByRole("list", { name: "From your job search" });
  assert.equal(await learned.getByText(/^Skill \d$/).count(), 8);
  await learned.getByRole("button", { name: "Show all 10" }).click();
  assert.equal(await learned.getByText(/^Skill \d$/).count(), 10);
  await learned.getByRole("button", { name: "Pin “Skill 3”" }).click();
  await learned.getByRole("listitem").filter({ hasText: "Skill 3" }).getByText("Pinned").waitFor();
  await learned.getByRole("button", { name: "Forget “Skill 9”" }).click();
  await learned.getByText("Skill 9").waitFor({ state: "detached" });

  await page.getByRole("searchbox", { name: "Search what Rika knows" }).fill("SHORT");
  assert.equal(await about.count(), 0, "a line that does not match stays");
  const found = page.getByRole("list", { name: "In your things" });
  assert.equal(await found.getByRole("link", { name: /Cell biology/ }).getAttribute("href"), "#notes");
  assert.equal(await found.getByRole("listitem").count(), 1, "her own record of edits is listed");
  await page.getByRole("searchbox", { name: "Search what Rika knows" }).fill("one line");
  await about.getByText("Keep replies to one line").waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("Usage: today, 30 days and the daily limit; the menu chooses whose logs are counted", async () => {
  const none = { input: 0, cache_read: 0, cache_write: 0, output: 0, cost_usd: 0 };
  const kinds = [{ kind: "omp", label: "omp", enabled: true }, { kind: "codex", label: "Codex", enabled: false }];
  const posts = [];
  const usage = () => ({ scanning: false, skipped: 0, kinds, models: [], sessions: [], total: { ...none, cost_usd: 12.5 },
    days: ["2026-11-13", "2026-11-14"].map((day, index) => ({ day, sources: { rika: none, ai: none, claude: none, codex: none, omp: { ...none, input: 1000, cost_usd: index + 1 } } })) });
  const { page, problems, context } = await harness({ onpage: true, setup: async (context) => {
    await context.route("**/api/usage", (route) => route.fulfill({ json: usage() }));
    await context.route("**/api/ai/status", (route) => route.fulfill({ json: { spent_today: 0.25, daily_budget_usd: 1 } }));
    await context.route("**/api/usage/settings", (route) => {
      posts.push(route.request().postDataJSON());
      kinds.find((item) => item.kind === posts.at(-1).kind).enabled = posts.at(-1).enabled;
      return route.fulfill({ json: usage() });
    });
  } });
  await tab(page, "Usage");
  const section = page.getByRole("region", { name: "Usage" });
  await section.getByText("$0.25 of $1.00").waitFor();
  const said = await section.innerText();
  assert.match(said, /Today\s+\$2\.00/);
  assert.match(said, /30 days\s+\$12\.50/);
  await section.getByRole("img", { name: "Tokens per day for 2 days" }).focus();
  await page.keyboard.press("ArrowLeft");
  await section.getByText("Nov 14 · 1k tokens · $2.00").waitFor();
  await page.getByRole("button", { name: "More" }).click();
  assert.equal(await page.getByRole("menuitemradio", { name: "Count omp" }).getAttribute("aria-checked"), "true");
  await page.getByRole("menuitemradio", { name: "Count Codex" }).click();
  await until(() => posts.length === 1, "the choice");
  assert.deepEqual(posts, [{ kind: "codex", enabled: true }]);
  assert.deepEqual(problems, []);
  await context.close();
});

// The model and thinking menus in the field ------------------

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
const brainPosts = (rika) => rika.posts.filter((post) => post.path === "/api/rika/brain").map((post) => post.body);

test("with omp, the Model chip lists Auto and omp's models; a model that lacks the effort takes the nearest it has", async () => {
  const { page, rika, problems, context } = await harness({ onpage: true, viewport: { width: 560, height: 800 }, brain: brainOf("omp"), catalog: OMP_CATALOG });
  await chip(page, "Model").waitFor();
  // Show the saved effort honestly even when Auto's catalog has since changed.
  assert.equal((await chip(page, "Model").innerText()).trim(), "Auto");
  assert.equal((await chip(page, "Thinking").innerText()).trim(), "Medium");
  // In a narrow place the menus take a line of their own: the words keep the field's width.
  const [box, input] = await Promise.all([page.locator(".rika-field").boundingBox(), field(page).boundingBox()]);
  assert.ok(input.width > box.width * 0.8, `the chips squeeze the field's words (${input.width} of ${box.width})`);
  await chip(page, "Model").click();
  assert.deepEqual(await menuOptions(page, "Model"), ["Auto by request ✓", "Claude Opus 5.5 anthropic/claude-opus-5-5",
    "Claude Sonnet 5.5 anthropic/claude-sonnet-5-5", "Claude Haiku 5.5 anthropic/claude-haiku-5-5", "GPT-5 Codex openai-codex/gpt-5-codex"]);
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
  assert.deepEqual(problems, []);
  await context.close();
});

test("with OpenRouter both chips show too; a long catalog is searchable", async () => {
  const models = Array.from({ length: 12 }, (_, index) => ({ id: `vendor/model-${index}`, label: `Vendor: Model ${index}`, thinking: index % 2 ? ["off"] : ["off", "low", "medium", "high"] }));
  const { page, rika, problems, context } = await harness({ onpage: true, viewport: { width: 560, height: 800 }, brain: brainOf("openrouter", { thinking: "off" }),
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

test("her dock names what is open and sends it with each message; a suggestion sends at once and × skips one message", async () => {
  const { page, rika, problems, context } = await harness();
  await page.keyboard.press("Control+r");
  const panel = dock(page);
  await panel.waitFor();
  assert.equal(await panel.locator(".rika-focus").count(), 0, "it names something with nothing open");
  const deck = { kind: "deck", id: 7, title: "Cell biology", detail: "3 cards due" };
  await page.evaluate((item) => window.rikaHarness.focus("flashcards", item), deck);
  await panel.getByText("Looking at Cell biology").waitFor();
  await panel.getByRole("group", { name: "Ask about this" }).getByRole("button", { name: "Quiz me on this deck" }).click();
  const sent = () => messagePosts(rika);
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

// What is pasted and dropped into her field ------------------------------------------------

const LINES = Array.from({ length: 30 }, (_, index) => `Line ${index + 1} of the plan for professors`).join("\n");
/** Copies what the page is given onto the clipboard event of a real paste: `files` are [name, type, base64 or text]. */
const give = (page, { text = "", files = [], types = {} }, on = "paste") => page.evaluate(async ([text, files, types, on]) => {
  const data = new DataTransfer();
  if (text) data.setData("text/plain", text);
  for (const [type, value] of Object.entries(types)) data.setData(type, value);
  for (const [name, type, content] of files) {
    const bytes = type.startsWith("image/") ? Uint8Array.from(atob(content), (c) => c.charCodeAt(0)) : content === null ? new Uint8Array([0xff, 0, 0xfe]) : content;
    data.items.add(new File([bytes], name, { type }));
  }
  const field = document.querySelector('[aria-label="Ask Rika"]'), init = { bubbles: true, cancelable: true };
  if (on === "paste") field.focus();
  return field.dispatchEvent(on === "paste" ? new ClipboardEvent("paste", { ...init, clipboardData: data }) : new DragEvent("drop", { ...init, dataTransfer: data }));
}, [text, files, types, on]);
/** A drawn picture of that size, as base64 PNG. */
const drawn = (page, width, height, colour = "#3b82f6") => page.evaluate(([width, height, colour]) => {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const context = canvas.getContext("2d");
  context.fillStyle = colour;
  context.fillRect(0, 0, width, height);
  return canvas.toDataURL("image/png").split(",")[1];
}, [width, height, colour]);
/** How high her words stand, and the field they are in. */
const heightOf = async (page) => (await field(page).boundingBox()).height;
const boxOf = async (page) => (await page.locator(".rika-field").boundingBox()).height;
const thumbs = (page) => page.locator(".rika-field").getByRole("button", { name: "Show the picture" });

for (const onpage of [true, false]) test(`a pasted text keeps its lines, and the field grows with it to eight and back (${onpage ? "her page" : "her dock"})`, async () => {
  const { page, rika, problems, context } = await harness({ onpage });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  if (!onpage) await page.keyboard.press("Control+r");
  await field(page).focus();
  const one = await heightOf(page), empty = await boxOf(page);
  const paste = async (text) => { await page.evaluate((text) => navigator.clipboard.writeText(text), text); await page.keyboard.press("Control+v"); };
  await paste("resume? what exactly is the plan for professors");
  assert.equal(await field(page).inputValue(), "resume? what exactly is the plan for professors");
  await field(page).fill("");
  await paste("one\ntwo\nthree");
  assert.ok(Math.abs(await heightOf(page) - one - 44) < 2, "three lines are not three lines high");
  await field(page).fill("");
  await paste(LINES);
  assert.equal(await field(page).inputValue(), LINES);
  assert.ok(Math.abs(await heightOf(page) - one - 154) < 2, "it does not stop at eight lines");
  assert.ok(await field(page).evaluate((node) => node.scrollHeight > node.clientHeight), "a longer text does not scroll");
  await field(page).press("Shift+Enter");
  await field(page).pressSequentially("Thanks");
  assert.deepEqual(messagePosts(rika), [], "Shift Enter sent it");
  await field(page).press("Enter");
  await until(() => messagePosts(rika).length === 1, "the message");
  assert.deepEqual(messagePosts(rika)[0], { text: `${LINES}\nThanks` });
  assert.equal(await field(page).inputValue(), "");
  assert.deepEqual([await heightOf(page), await boxOf(page)], [one, empty], "the empty field is not one line again");
  await page.locator(".you").getByText("Line 30").waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("pictures stand small in the field, go along shrunk, and show small, then large, in the conversation", async () => {
  const { page, rika, problems, context } = await harness({ onpage: true });
  await field(page).waitFor();
  const wide = ["screenshot.png", "image/png", await drawn(page, 3136, 1000)], small = ["b.png", "image/png", await drawn(page, 40, 30, "#ef4444")];
  assert.equal(await give(page, { files: [wide] }), false, "the picture was left to the browser");
  await give(page, { files: [small, small] });
  await thumbs(page).nth(2).waitFor();
  await page.locator(".rika-field").getByRole("button", { name: "Remove the picture" }).nth(1).click();
  assert.equal(await thumbs(page).count(), 2);
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Ask Rika");
  await field(page).press("Enter");
  await until(() => messagePosts(rika).length === 1, "the message");
  const [sent] = messagePosts(rika);
  assert.equal(sent.text, "");
  assert.deepEqual(sent.images.map(({ width, height }) => [width, height]), [[1568, 500], [40, 30]]);
  assert.ok(sent.images.every(({ data }) => data.startsWith("iVBOR")));
  assert.equal(await thumbs(page).count(), 0, "the pictures stayed in the field");
  const shown = page.getByRole("region", { name: "Conversation" }).getByRole("button", { name: "Show the picture" });
  await page.waitForFunction(() => { const images = [...document.querySelectorAll(".conversation .picture img")]; return images.length === 2 && images.every((image) => image.naturalWidth); });
  assert.equal(await page.locator(".you").count(), 0, "a picture alone has an empty bubble");
  assert.ok((await shown.first().boundingBox()).width <= 222);
  await shown.first().click();
  const dialog = page.getByRole("dialog", { name: "Picture" });
  await page.waitForFunction(() => document.querySelector("dialog[open] img")?.naturalWidth);
  assert.ok((await dialog.locator("img").boundingBox()).width > 1000, "the pressed picture is not large");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(problems, []);
  await context.close();
});

test("Escape puts a large picture back and leaves her dock open", async () => {
  const { page, problems, context } = await harness();
  await page.keyboard.press("Control+r");
  await field(page).waitFor();
  await give(page, { files: [["a.png", "image/png", await drawn(page, 40, 30)]] });
  await thumbs(page).click();
  await page.getByRole("dialog", { name: "Picture" }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: "Picture" }).waitFor({ state: "hidden" });
  assert.equal(await dock(page).count(), 1);
  assert.deepEqual(problems, []);
  await context.close();
});

test("a text file comes as its words where the caret is; anything else says what works", async () => {
  const { page, problems, context } = await harness({ onpage: true });
  await field(page).fill("before after");
  await field(page).evaluate((node) => node.setSelectionRange(7, 7));
  await give(page, { files: [["notes.txt", "", "one\ntwo "]] });
  await page.waitForFunction(() => document.querySelector('[aria-label="Ask Rika"]').value === "before one\ntwo after");
  const says = page.locator(".rika-field").getByRole("alert");
  await give(page, { files: [["book.pdf", "application/pdf", null]] });
  await says.getByText("Rika takes pictures and text files.").waitFor();
  // Dropped by the browser, and handed over by the desktop app: one let go beside the field is not hers.
  await give(page, { files: [["more.md", "text/markdown", "!"]] }, "drop");
  await page.waitForFunction(() => document.querySelector('[aria-label="Ask Rika"]').value.includes("two !after"));
  assert.equal(await says.count(), 0, "what was refused is still said");
  const { x, y } = await page.locator(".rika-field").boundingBox();
  const hand = (x, y, large = []) => page.evaluate((detail) => window.dispatchEvent(new CustomEvent("kitty:files", { detail })), { x, y, files: [{ name: "x.txt", data: btoa("?") }], large });
  await hand(x + 20, y - 60);
  await hand(x + 20, y + 10, ["film.mkv"]);
  await says.getByText("film.mkv is too large.").waitFor();
  await page.waitForFunction(() => document.querySelector('[aria-label="Ask Rika"]').value.includes("!?after"));
  // A file copied in a file manager and pasted is handed over too: hers while the caret is in her field. A folder holds nothing to give.
  const pasted = (files) => page.evaluate((files) => window.dispatchEvent(new CustomEvent("kitty:files", { detail: { pasted: true, files, large: [] } })), files);
  await pasted([{ name: "y.txt", data: btoa("+") }]);
  await page.waitForFunction(() => document.querySelector('[aria-label="Ask Rika"]').value.includes("!?+after"));
  // The page's own event of that paste, which names no file, may come after it: it says nothing.
  await page.evaluate(() => { const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true }); Object.defineProperty(event, "clipboardData", { value: { types: ["text/uri-list"], files: [], getData: () => "" } }); document.activeElement.dispatchEvent(event); });
  assert.equal(await says.count(), 0);
  await pasted([]);
  await says.getByText("Rika takes pictures and text files.").waitFor();
  await field(page).evaluate((node) => node.blur());
  await pasted([{ name: "z.txt", data: btoa("elsewhere") }]);
  await page.waitForTimeout(100);
  assert.ok(!(await field(page).inputValue()).includes("elsewhere"));
  assert.deepEqual(problems, []);
  await context.close();
});

test("a model that reads no pictures is said before anything is sent, and what fails comes back whole", async () => {
  let refusal = "";
  const catalog = { ...OMP_CATALOG, models: OMP_CATALOG.models.map((model) => ({ ...model, pictures: !model.id.includes("codex") })) };
  const { page, rika, problems, context } = await harness({ onpage: true, refuse: () => refusal, brain: brainOf("omp", { model: "openai-codex/gpt-5-codex" }), catalog });
  await chip(page, "Model").waitFor();
  await give(page, { files: [["a.png", "image/png", await drawn(page, 40, 30)]] });
  await page.locator(".rika-field").getByRole("alert").getByText("GPT-5 Codex can't read pictures. Choose Auto or another model.").waitFor();
  await field(page).fill("what is this");
  await field(page).press("Enter");
  await page.waitForTimeout(150);
  assert.deepEqual(messagePosts(rika), []);
  assert.deepEqual([await field(page).inputValue(), await thumbs(page).count()], ["what is this", 1]);
  await chip(page, "Model").click();
  await page.getByRole("option", { name: /^Auto/ }).click();
  await page.locator(".rika-field").getByRole("alert").waitFor({ state: "detached" });
  refusal = "None of Rika's models reads pictures. Choose another in Settings → Rika.";
  await field(page).press("Enter");
  await page.getByRole("region", { name: "Conversation" }).getByText(refusal).waitFor();
  assert.deepEqual([await field(page).inputValue(), await thumbs(page).count()], ["what is this", 1]);
  refusal = "";
  await field(page).press("Enter");
  await until(() => messagePosts(rika).length === 2, "the message");
  assert.equal(messagePosts(rika)[1].images.length, 1);
  assert.deepEqual(problems, []);
  await context.close();
});

test("without the voice module Rika is text only: Space types, no Brain dump, no hint", async () => {
  const { page, rika, problems, context } = await harness({ onpage: true, modules: [] });
  await page.getByText("Ask anything.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Brain dump" }).count(), 0);
  await field(page).focus();
  await page.keyboard.down(" ");
  await page.waitForTimeout(500);
  await page.keyboard.up(" ");
  assert.equal(await field(page).inputValue(), " ", "a held Space did not type");
  await page.evaluate(async () => (await import("/src/lib/rika/session.svelte.ts")).rika.listen("dump"));
  assert.equal(rika.voice.controls.length, 0, "a brain dump started without the voice module");
  assert.deepEqual(problems, []);
  await context.close();
});

// Voice and brain dumps ------------------------------------------------------------------

const listeningMode = (page) => page.evaluate(() => document.querySelector(".rika-field")?.dataset.listening ?? null);

test("with voice on, Space types the moment it goes down, and a letter pressed before it comes up is typing, not talking", async () => {
  const { page, rika, problems, context } = await harness();
  await page.keyboard.press("Control+r");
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
  await page.keyboard.press("Control+r");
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
  assert.equal(await field(page).inputValue(), "", "holding typed spaces");
  await page.keyboard.up(" ");
  await until(() => rika.posts.some((post) => post.path === "/api/rika/messages"), "the spoken request");
  assert.deepEqual(rika.posts.at(-1).body, { text: "Add a task buy milk", spoken: true });
  assert.ok(rika.voice.controls.some((control) => control.type === "voice.stop"));
  await dock(page).getByText("Added “buy milk” to your tasks.").waitFor();
  assert.equal(await listeningMode(page), null);
  // The reply to a spoken request is spoken back.
  await page.waitForFunction(() => window.__played.length === 1);
  assert.ok(rika.gets.some((path) => /^\/api\/rika\/speech\/\d+$/.test(path)));
  assert.match(await page.evaluate(() => window.__played[0]), /^data:audio\/wav;base64,/);
  assert.match(await dock(page).getByText("Add a task buy milk", { exact: true }).getAttribute("title"), /spoken/);
  assert.deepEqual(problems, []);
  await context.close();
});

test("a typed request is never spoken; Escape drops what is being said", async () => {
  const { page, rika, problems, context } = await harness();
  await ask(page, "Add a task buy milk");
  await dock(page).getByText("Added “buy milk” to your tasks.").waitFor();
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

test("a long hold becomes a brain dump: the live transcript follows in her dock, the plan arrives grouped by area", async () => {
  const { page, rika, problems, context } = await harness();
  await page.keyboard.press("Control+r");
  await field(page).focus();
  await page.keyboard.down(" ");
  await page.waitForFunction(() => document.querySelector(".rika-field")?.dataset.listening === "dump", null, { timeout: 12_000 });
  await page.keyboard.up(" ");
  assert.ok(rika.voice.controls.some((control) => control.type === "voice.mode" && control.mode === "dump"));
  const history = dock(page);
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
  await plan.getByRole("group", { name: "Rika asks: Which Tuesday?" }).waitFor();
  assert.match(await plan.innerText(), /Approving starts it/);
  // Untick the worker and choose next Tuesday, then approve the rest.
  await plan.getByRole("checkbox", { name: "omp on the habit tracker" }).uncheck();
  await plan.getByRole("button", { name: "Next Tue 10 Nov" }).click();
  await plan.getByRole("button", { name: "Approve 4 of 5" }).click();
  assert.deepEqual(rika.posts.at(-1), { path: "/api/rika/plans/77", body: { decision: "approve", items: ["i1", "i2", "i3", "i4"], choices: { i3: 1 } }, header: "1" });
  const done = dock(page).getByRole("article", { name: "Brain dump plan" });
  await done.getByText("Done", { exact: true }).waitFor();
  assert.match(await done.innerText(), /Study group \(Tue 10 Nov, 19:00\)/);
  assert.equal(await done.getByRole("button", { name: "E1 or E2?" }).count(), 1);
  assert.doesNotMatch(await done.innerText(), /habit tracker/, "what was left out is still listed");
  assert.equal(await done.getByRole("link", { name: "Brain dump · Tue 3 Nov, 21:14" }).getAttribute("href"), "#notes/5");
  await done.getByRole("button", { name: "Orgo midterm (Fri 6 Nov, 10:00)" }).click();
  await page.waitForFunction(() => window.rikaHarness.navigations.includes("calendar"));
  assert.deepEqual(problems, []);
  await context.close();
});

test("Brain dump from her dock keeps listening until Make plan; ticking an area off and Dismiss make nothing", async () => {
  const { page, rika, problems, context } = await harness();
  await page.keyboard.press("Control+r");
  const history = dock(page);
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
  assert.ok(await history.isVisible(), "a dock opened by hand closed by itself");
  assert.deepEqual(problems, []);
  await context.close();
});

const mail = (id, extra) => ({
  kind: "mail", id: id.padEnd(32, "0"), mail_id: `m-${id}`, message_id: null, thread_id: null, to: "Maya Chen <maya@example.test>", subject: "Re: Onsite interview: pick a time",
  body: "Hi Maya,\n\nTuesday after 1pm or Thursday morning both work.\n\nBest,\nAlex", reply_kind: "scheduling", status: "draft", auto: false,
  send_after: null, sent_at: null, error: null, original: null, created_at: now(), updated_at: now(), ...extra,
});

test("one reply to send shows its words; an automatic one counts down with Undo, then says it was sent", async () => {
  const held = mail("a", { status: "scheduled", auto: true, send_after: new Date(Date.now() + 25_000).toISOString() });
  const { page, rika, problems, context } = await harness({ onpage: true, history: [held] });
  const card = page.getByRole("article", { name: /Reply to Maya Chen/ });
  await card.waitFor();
  assert.match(await card.innerText(), /Maya Chen <maya@example\.test>\s+Re: Onsite interview: pick a time[\s\S]+Tuesday after 1pm/);
  const left = card.getByText(/^Sends in 0:2\d$/);
  const first = await left.innerText();
  await page.waitForFunction((before) => [...document.querySelectorAll(".state")].some((node) => /^Sends in /.test(node.textContent) && node.textContent !== before), first);
  await card.getByRole("button", { name: "Undo" }).click();
  await card.getByText("Not sent").waitFor();
  assert.deepEqual(rika.posts.at(-1), { path: `/api/rika/mail/drafts/${"a".padEnd(32, "0")}/undo`, body: {}, header: "1" });
  await card.getByRole("button", { name: "Send", exact: true }).click();
  await card.getByText(/^Sends in 0:(2\d|30)$/).waitFor();
  rika.send({ type: "mail", mail: { ...held, status: "sent", send_after: null, sent_at: now(), updated_at: now() } });
  await card.getByText("Sent automatically").waitFor();
  assert.equal(await card.getByRole("button").count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("several replies are rows of one card: each opens to its words, and Send all leaves out one you pulled back", async () => {
  const history = [mail("a", {}), mail("b", { to: "Prof. Okafor <okafor@example.test>", subject: "Re: TA cover", body: "Yes, I can cover Thursday." }), mail("c", { to: "Jo <jo@example.test>" }), mail("d", { to: "Kim <kim@example.test>" })];
  const { page, rika, problems, context } = await harness({ onpage: true, history });
  const card = page.getByRole("article", { name: "Replies to send" });
  await card.getByText("4 replies to send").waitFor();
  assert.equal(await card.getByText("Yes, I can cover Thursday.").count(), 0);
  await card.getByRole("button", { name: /Prof\. Okafor/ }).click();
  await card.getByText("Yes, I can cover Thursday.").waitFor();
  await card.getByRole("button", { name: "Send", exact: true }).click();
  await card.getByRole("button", { name: /^Undo: reply to Prof\. Okafor/ }).click();
  await card.getByText("Not sent").waitFor();
  await card.getByRole("button", { name: /Kim/ }).click();
  await card.getByRole("button", { name: "Discard", exact: true }).click();
  await card.getByText("2 replies to send").waitFor();
  const before = rika.posts.length;
  await card.getByRole("button", { name: "Send all" }).click();
  await until(() => rika.posts.length === before + 2, "both sends");
  assert.deepEqual(rika.posts.slice(before).map((post) => post.path), ["a", "c"].map((id) => `/api/rika/mail/drafts/${id.padEnd(32, "0")}/send`));
  await card.getByRole("button", { name: /^Undo: reply to Jo/ }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

const CHAT = {
  id: "omp/0199aaaa", agent: "omp", title: "Fix the month view", subagent: "", folder: "~/projects/planner", day: "24 Dec 2026", changed: ["~/projects/planner/web/month one.ts"], changed_files: 1,
  subagents: [{ name: "Tester", task: "Write a test for the month", changed_files: 1 }], next_line: 9,
  turns: [{ line: 3, at: "2026-12-24 10:05", who: "you", text: "The calendar shows the wrong week, fix it" }, { line: 4, at: "2026-12-24 10:06", who: "agent", text: "The week began on Sunday." },
    { line: 4, at: "2026-12-24 10:06", who: "tool", text: "edit web/month.ts: Starting weeks on Monday" }, { line: 5, at: "2026-12-24 10:07", who: "tool", text: "bash npm test: Running the tests" },
    { line: 7, at: "2026-12-24 10:08", who: "agent", text: "Fixed: weeks start on Monday now." }],
};
/** The stand-in for kitty.web_rika_reach: `asked` keeps what the page wanted. */
const reach = (asked) => (context) => context.route("**/api/rika/reach/**", (route) => {
  const url = new URL(route.request().url());
  asked.push(url.pathname.endsWith("/open") ? JSON.parse(route.request().postData()).link : url.search);
  if (url.pathname.endsWith("/open")) return route.fulfill(asked.length > 1 ? { status: 409, json: { error: "~/plan.md is locked: it holds keys" } } : { json: { opened: "Opened ~/plan.md" } });
  if (url.searchParams.get("line") === "9") return route.fulfill({ json: { ...CHAT, turns: [{ line: 9, at: "", who: "you", text: "Thanks" }], next_line: null } });
  return route.fulfill({ json: url.searchParams.get("subagent") ? { ...CHAT, subagent: "Tester", changed: [], subagents: [], next_line: null, turns: [{ line: 3, at: "", who: "task", text: "Write a test for the month" }] } : CHAT });
});

test("a file she names opens on the screen, and an agent's chat opens beside the page, its steps folded, from where the link points", async () => {
  const asked = [];
  const history = [
    { kind: "message", id: 1, role: "user", text: "Which chat was about the calendar?", created_at: now() },
    { kind: "message", id: 2, role: "rika", reply_to: 1, status: "done", tier: "fast", model: "demo/fast", created_at: now(), text: "[Fix the month view, 24 Dec 2026](chat:omp/0199aaaa#3). The plan is in [plan.md, line 3](file:~/plan.md#3)." },
    { kind: "action", id: 3, message_id: 2, tool: "search_agent_chats", summary: "Searched agent chats for calendar: 1 chat", reversible: false, status: "done", created_at: now() },
  ];
  const { page, problems, context } = await harness({ onpage: true, history, setup: reach(asked) });
  const said = page.locator(".said");
  assert.equal((await said.innerText()).trim(), "Fix the month view, 24 Dec 2026. The plan is in plan.md, line 3.");
  await page.getByText("Searched agent chats for calendar: 1 chat").waitFor();
  await said.getByRole("button", { name: "plan.md, line 3" }).click();
  await until(() => asked.length === 1, "the file");
  assert.equal(asked[0], "file:~/plan.md#3");
  await said.getByRole("button", { name: "plan.md, line 3" }).click();
  await page.getByRole("alert").getByText("~/plan.md is locked: it holds keys").waitFor();

  await said.getByRole("button", { name: /^Fix the month view/ }).click();
  const drawer = page.getByRole("dialog", { name: "Fix the month view" });
  await drawer.getByText("The calendar shows the wrong week, fix it").waitFor();
  assert.equal(asked.at(-1), "?id=omp%2F0199aaaa&line=3");
  assert.equal(await drawer.getByText("edit web/month.ts: Starting weeks on Monday").isVisible(), false);
  await drawer.getByText("2 steps").click();
  await drawer.getByText("edit web/month.ts: Starting weeks on Monday").waitFor();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/chat.png` });
  await drawer.getByRole("button", { name: "More" }).click();
  await drawer.getByText("Thanks").waitFor();
  assert.equal(await drawer.getByRole("button", { name: "More" }).count(), 0);
  await drawer.getByText("1 file changed").click();
  await drawer.getByRole("button", { name: "~/projects/planner/web/month one.ts" }).click();
  await until(() => asked.at(-1) === "file:~/projects/planner/web/month%20one.ts", "the changed file");
  await drawer.getByText("1 subagent").click();
  await drawer.getByRole("button", { name: "Tester" }).click();
  await drawer.getByRole("button", { name: "The whole chat" }).click();
  await drawer.getByText("Fixed: weeks start on Monday now.").waitFor();
  assert.equal(asked.at(-1), "?id=omp%2F0199aaaa&line=0");
  await page.keyboard.press("Escape");
  await drawer.waitFor({ state: "detached" });
  assert.deepEqual(problems, []);
  await context.close();
});

test("a change to a file shows what goes and what comes before she may write it", async () => {
  const { page, rika, problems, context } = await harness({ onpage: true });
  rika.send({ type: "message", message: { id: 50, role: "rika", text: "", status: "pending", tier: "fast", created_at: now() } });
  rika.send({ type: "approval", approval: { id: 51, message_id: 50, tool: "edit_file", summary: "Change ~/notes/plan.md", detail: "@@ -1,3 +1,3 @@\n # Week\n-Monday: rest\n+Monday: run 5 km\n Tuesday: swim", status: "pending", created_at: now() } });
  const card = page.getByRole("article", { name: "Change ~/notes/plan.md" });
  await card.waitFor();
  assert.equal(await card.locator(".removed").innerText(), "-Monday: rest\n");
  assert.equal(await card.locator(".added").innerText(), "+Monday: run 5 km\n");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/difference.png` });
  await card.getByRole("button", { name: "Approve" }).click();
  await until(() => rika.posts.some((post) => post.path === "/api/rika/approvals/51" && post.body.decision === "approve"), "the yes");
  assert.deepEqual(problems, []);
  await context.close();
});
