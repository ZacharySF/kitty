// Settings → Rika in a real browser: Email, Learned shortcuts and how she answers. The page is the real Settings view with the real Rika UI; the
// backend is a scripted stand-in served through Playwright routes and a routed WebSocket,
// so nothing reaches OpenRouter or Gmail and every record is synthetic.
// Run from web/ with Node >=22 and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/rikaSettings.browser.test.mjs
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
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const iso = (offset = 0) => new Date(Date.now() + offset).toISOString();
const ROUTES = [
  { signature: "move-event", label: "Move a calendar block", tier: "direct", path: ["move_event"], uses: 41, escalations: 0, avg_tokens: 0, avg_cost_usd: 0, shortcut: { template: "move {event} to {time}", uses: 12, active: true }, example: "Move my study block to 2", updated_at: iso() },
  { signature: "add-card", label: "Add a flashcard", tier: "fast", path: ["find_deck", "add_card"], uses: 128, escalations: 0, avg_tokens: 1180, avg_cost_usd: 0.0002, shortcut: null, example: "Add a card: a closure is a function plus its scope", updated_at: iso() },
  { signature: "plan-day", label: "Plan a day or week", tier: "standard", path: ["list_events", "plan_day"], uses: 17, escalations: 2, avg_tokens: 6100, avg_cost_usd: 0.004, shortcut: null, example: "Plan Thursday around the interview", updated_at: iso() },
];

const draft = (id, extra = {}) => ({
  kind: "mail", id: id.padEnd(32, "0"), mail_id: `m-${id}`, message_id: null, thread_id: `t-${id}`, to: "Maya Chen <maya@example.test>", subject: "Re: Onsite interview: pick a time",
  body: "Hi Maya,\n\nTuesday after 1pm or Thursday morning both work.\n\nBest,\nAlex", reply_kind: "scheduling", status: "draft", auto: false, send_after: null, sent_at: null, error: null,
  original: { sender: "Maya Chen", sender_email: "maya@example.test", subject: "Onsite interview: pick a time", received_at: iso(-3_600_000), snippet: "Could you share a few windows next Tuesday or Thursday?" },
  created_at: iso(-60_000), updated_at: iso(-60_000), ...extra,
});
const KINDS = [
  { kind: "scheduling", label: "Scheduling", hint: "Proposing or accepting times", auto: false, sent: 11 },
  { kind: "confirmation", label: "Confirmations", hint: "Appointments, RSVPs, receipts", auto: false, sent: 6 },
  { kind: "thanks", label: "Thanks", hint: "Short thanks and acknowledgements", auto: false, sent: 4 },
];
const MAILBOX = { connected: true, demo: true, account: null, setup: null, can_delay: false, hold_seconds: 30, hold_choices: [10, 30, 60, 120, 300], last_check: iso(-300_000) };

const PREFS = [
  { id: 1, text: "Keeps evenings after 9pm free of study blocks", source: "stated", created_at: "2026-10-28T09:00:00Z", updated_at: "2026-10-28T09:00:00Z" },
  { id: 2, text: "Signs off emails “Best, Alex”", source: "added", created_at: "2026-10-29T09:00:00Z", updated_at: "2026-10-29T09:00:00Z" },
];

/** Polls a condition on the stand-in backend (requests land after the click resolves). */
async function until(condition, label) {
  for (let tries = 0; tries < 150; tries += 1) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`timed out waiting for ${label}`);
}

/** A scripted backend for one browser context: a fake for this harness only. */
async function fakeBackend(context, { routes = ROUTES, mailbox = MAILBOX, drafts = [draft("a")] } = {}) {
  const posts = [];
  const gets = [];
  let socket;
  const state = {
    routes: structuredClone(routes),
    mail: { mailbox: structuredClone(mailbox), kinds: structuredClone(KINDS), drafts: structuredClone(drafts) },
    prefs: structuredClone(PREFS),
    nextPref: 10,
    task: 0,
  };
  const send = (event) => socket.send(JSON.stringify(event));
  await context.routeWebSocket("**/api/rika/stream", (ws) => { socket = ws; });
  await context.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const body = request.postData() ? JSON.parse(request.postData()) : undefined;
    const json = (data, status = 200) => route.fulfill({ status, json: data });
    if (request.method() === "POST") posts.push({ path, body });
    else gets.push(path + url.search);
    if (path === "/api/modules") return json({ available: [], configured: [], enabled: [], restart_required: false });
    if (path === "/api/rika/history") return json({ items: [], has_more: false, next_before: null });
    if (path === "/api/rika/agents") return json({ agents: [] });
    // The bar's morning brief and the notifier's alerts (Q15) have nothing to say here.
    if (path === "/api/rika/brief") return json({ brief: null });
    if (path === "/api/rika/alerts") return json({ alerts: [] });
    if (path === "/api/rika/routes") return json({ routes: state.routes });
    if (path === "/api/rika/routes/forget") {
      if (!state.routes.some((item) => item.signature === body.signature)) return json({ error: "Unknown route" }, 404);
      state.routes = state.routes.filter((item) => item.signature !== body.signature);
      return json({ routes: state.routes });
    }
    if (path === "/api/rika/mail") return json(state.mail);
    if (path === "/api/rika/mail/settings") {
      if (body.hold_seconds) state.mail.mailbox.hold_seconds = body.hold_seconds;
      else {
        if (body.auto && !body.confirm) return json({ error: "Confirm turning on auto-send" }, 409);
        state.mail.kinds = state.mail.kinds.map((kind) => (kind.kind === body.kind ? { ...kind, auto: body.auto } : kind));
      }
      return json(state.mail);
    }
    if (path === "/api/rika/mail/check") {
      const fresh = draft("c", { to: "Brightside Dental <desk@example.test>", subject: "Re: Please confirm: cleaning Thu", reply_kind: "confirmation", body: "Confirmed, see you Thursday.", created_at: iso(), updated_at: iso() });
      state.mail.drafts = [fresh, ...state.mail.drafts];
      return json({ new: 2, drafts: [fresh] });
    }
    if (path === "/api/rika/mail/connect") {
      if (state.mail.mailbox.demo) return json({ error: "Not in the demo" }, 409);
      return json({ task_id: "t1" });
    }
    if (path === "/api/tasks/t1") {
      state.task += 1;
      if (state.task < 2) return json({ id: "t1", kind: "gmail", status: "running", started_at: iso(), finished_at: null, result: null, error: null });
      state.mail.mailbox = { ...state.mail.mailbox, connected: true, account: "alex@example.test", setup: null };
      return json({ id: "t1", kind: "gmail", status: "completed", started_at: iso(), finished_at: iso(), result: null, error: null });
    }
    const mail = path.match(/^\/api\/rika\/mail\/drafts\/([0-9a-z]+)(?:\/(send|undo|discard))?$/);
    if (mail) {
      const current = state.mail.drafts.find((item) => item.id === mail[1]);
      if (!current) return json({ error: "Unknown draft" }, 404);
      const next = { ...current, updated_at: iso() };
      if (!mail[2]) next.body = body.body;
      else if (mail[2] === "send") Object.assign(next, { status: "scheduled", send_after: iso(state.mail.mailbox.hold_seconds * 1000) });
      else if (mail[2] === "undo") {
        if (current.status === "sent") return json({ error: "Already sent: Gmail can't unsend mail" }, 409);
        Object.assign(next, { status: "cancelled", send_after: null });
      } else next.status = "discarded";
      state.mail.drafts = state.mail.drafts.map((item) => (item.id === next.id ? next : item));
      return json({ draft: next });
    }
    if (path === "/api/rika/reach") {
      if (body) state.reach = body.files_and_omp;
      return json({ files_and_omp: state.reach ?? false });
    }
    if (path === "/api/rika/hand") return json({ handwriting: false });
    if (path === "/api/rika/memory") return json({ preferences: state.prefs });
    if (path === "/api/rika/preferences") {
      const preference = { id: state.nextPref++, text: body.text, source: "added", created_at: iso(), updated_at: iso() };
      state.prefs = [...state.prefs, preference];
      return json({ preference });
    }
    const pref = path.match(/^\/api\/rika\/preferences\/(\d+)(\/delete)?$/);
    if (pref) {
      const id = Number(pref[1]);
      if (pref[2]) {
        state.prefs = state.prefs.filter((item) => item.id !== id);
        return json({ deleted: id });
      }
      const preference = { ...state.prefs.find((item) => item.id === id), text: body.text, updated_at: iso() };
      state.prefs = state.prefs.map((item) => (item.id === id ? preference : item));
      return json({ preference });
    }
    return json({ error: `No stand-in for ${path}` }, 404);
  });
  return { posts, gets, state, send, connected: () => Boolean(socket) };
}

async function open(hash, { reducedMotion, theme, ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion });
  const backend = await fakeBackend(context, options);
  // The theme is a build preference: the harness's stand-in build starts on it.
  if (theme) await context.addInitScript((id) => { window.__harnessBuild = { theme: { base: id } }; }, theme);
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL(`tests/rika-settings-harness.html#${hash}`, base).href);
  await page.waitForFunction(() => !!window.rikaSettingsHarness);
  await page.waitForFunction(() => window.rikaSettingsHarness.connected());
  return { page, backend, problems, context };
}
const region = (page, name) => page.getByRole("region", { name, exact: true });

test("Email: the demo mailbox, auto-send off for every kind until you confirm one, and the hold time", async () => {
  const { page, backend, problems, context } = await open("settings/rika");
  const email = region(page, "Email");
  await email.getByText("Demo mailbox", { exact: true }).waitFor();
  assert.equal(await email.getByRole("button", { name: "Connect" }).count(), 0);
  for (const name of ["Scheduling", "Confirmations", "Thanks"])
    assert.equal(await email.getByRole("switch", { name: `Auto-send ${name}` }).getAttribute("aria-checked"), "false");
  const scheduling = email.getByRole("switch", { name: "Auto-send Scheduling" });
  // Turning one on asks first; Cancel leaves it off and sends nothing.
  await scheduling.click();
  const ask = page.getByRole("dialog", { name: "Auto-send scheduling?" });
  await ask.waitFor();
  assert.match(await ask.innerText(), /without asking/);
  await ask.getByRole("button", { name: "Cancel" }).click();
  await ask.waitFor({ state: "hidden" });
  assert.equal(await scheduling.getAttribute("aria-checked"), "false");
  assert.deepEqual(backend.posts, []);
  await scheduling.click();
  await ask.getByRole("button", { name: "Turn on" }).click();
  await until(() => backend.posts.length === 1, "the auto-send setting");
  assert.deepEqual(backend.posts[0], { path: "/api/rika/mail/settings", body: { kind: "scheduling", auto: true, confirm: true } });
  await page.waitForFunction(() => document.querySelector('[aria-label="Auto-send Scheduling"]')?.getAttribute("aria-checked") === "true");
  // Turning it off needs no confirmation.
  await scheduling.click();
  await until(() => backend.posts.length === 2, "turning auto-send off");
  assert.deepEqual(backend.posts[1].body, { kind: "scheduling", auto: false });
  await page.waitForFunction(() => document.querySelector('[aria-label="Auto-send Scheduling"]')?.getAttribute("aria-checked") === "false");
  // The hold: how long a send can be undone.
  await email.getByRole("combobox", { name: "Time to undo a send" }).click();
  await page.getByRole("option", { name: "1 minute" }).click();
  await until(() => backend.posts.length === 3, "the hold setting");
  assert.deepEqual(backend.posts[2], { path: "/api/rika/mail/settings", body: { hold_seconds: 60 } });
  await scheduling.click();
  await ask.getByText(/You get 60 s to undo/).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("Email drafts: the original, an editable reply, Send with an Undo-send countdown, Discard, and Check mail now", async () => {
  const sent = draft("b", { to: "Jordan Lee <jordan@example.test>", subject: "Re: Ch. 7 problem set", reply_kind: "thanks", status: "sent", auto: true, sent_at: iso(-30_000) });
  const { page, backend, problems, context } = await open("settings/rika", { drafts: [draft("a"), sent] });
  const email = region(page, "Email");
  const list = email.getByRole("list", { name: "Drafts" });
  const maya = list.getByRole("listitem", { name: /Reply to Maya Chen/ });
  await maya.waitFor();
  assert.equal(await maya.getByRole("textbox").count(), 0);
  await maya.getByRole("button", { name: /Maya Chen/ }).click();
  assert.match(await maya.innerText(), /Could you share a few windows next Tuesday or Thursday\?/);
  assert.match(await maya.innerText(), /Maya Chen/);
  const jordan = list.getByRole("listitem", { name: /Reply to Jordan Lee/ });
  assert.match(await jordan.innerText(), /Sent /);
  // Edit, then leave the field: the reply saves.
  const reply = maya.getByRole("textbox", { name: "Reply to Maya Chen <maya@example.test>" });
  await reply.fill("Hi Maya,\n\nTuesday at 2pm works.\n\nBest,\nAlex");
  await reply.blur();
  await until(() => backend.posts.length === 1, "the draft save");
  assert.deepEqual(backend.posts[0], { path: `/api/rika/mail/drafts/${"a".padEnd(32, "0")}`, body: { body: "Hi Maya,\n\nTuesday at 2pm works.\n\nBest,\nAlex" } });
  // Send is one tap; the send is held and counts down with Undo.
  await maya.getByRole("button", { name: "Send", exact: true }).click();
  const undo = maya.getByRole("button", { name: /^Undo send 0:(2\d|30)$/ });
  await undo.waitFor();
  assert.equal(backend.posts[1].path, `/api/rika/mail/drafts/${"a".padEnd(32, "0")}/send`);
  const first = await undo.innerText();
  await page.waitForFunction((before) => [...document.querySelectorAll("button")].some((node) => /^Undo send /.test(node.textContent.trim()) && node.textContent.trim() !== before), first);
  await undo.click();
  await maya.getByText("Not sent").waitFor();
  assert.equal(backend.posts[2].path, `/api/rika/mail/drafts/${"a".padEnd(32, "0")}/undo`);
  assert.equal(await maya.getByRole("button", { name: "Send", exact: true }).count(), 1);
  // Check mail now writes new drafts and says so.
  await email.getByRole("button", { name: "Check mail now" }).click();
  await email.getByText("2 new messages, 1 draft written").waitFor();
  await list.getByRole("listitem", { name: /Reply to Brightside Dental/ }).waitFor();
  // A sent reply opens to read, not to edit.
  await jordan.getByRole("button", { name: /Ch\. 7/ }).click();
  await jordan.getByText(/Tuesday after 1pm/).waitFor();
  assert.equal(await jordan.getByRole("textbox").count(), 0, "a sent reply is still editable");
  await maya.getByRole("button", { name: /Maya Chen/ }).click();
  // Discard removes a draft from the list.
  await maya.getByRole("button", { name: "Discard" }).click();
  await maya.waitFor({ state: "detached" });
  assert.equal(backend.posts.at(-1).path, `/api/rika/mail/drafts/${"a".padEnd(32, "0")}/discard`);
  assert.deepEqual(problems, []);
  await context.close();
});

test("Email follows the stream: a held send that goes out turns into Sent", async () => {
  const held = draft("d", { status: "scheduled", auto: true, send_after: iso(20_000), updated_at: iso(-1000) });
  const { page, backend, problems, context } = await open("settings/rika", { drafts: [held] });
  const item = region(page, "Email").getByRole("listitem", { name: /Reply to Maya Chen/ });
  await item.getByRole("button", { name: /^Undo send / }).waitFor();
  backend.send({ type: "mail", mail: { ...held, status: "sent", send_after: null, sent_at: iso(), updated_at: iso() } });
  await item.getByText(/^Sent /).waitFor();
  assert.equal(await item.getByRole("button", { name: /Undo send/ }).count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("Email without Gmail: the setup text and Connect, which waits for the sign-in to finish", async () => {
  const mailbox = { ...MAILBOX, demo: false, connected: false, setup: "Connect Gmail to let Rika draft replies. Only the mail you choose is read." };
  const { page, backend, problems, context } = await open("settings/rika", { mailbox, drafts: [] });
  const email = region(page, "Email");
  await email.getByText(mailbox.setup).waitFor();
  assert.equal(await email.getByRole("button", { name: "Check mail now" }).count(), 0);
  await email.getByRole("button", { name: "Connect" }).click();
  await email.getByText("alex@example.test").waitFor();
  assert.deepEqual(backend.posts, [{ path: "/api/rika/mail/connect", body: {} }]);
  assert.ok(backend.gets.filter((path) => path === "/api/tasks/t1").length >= 2);
  await email.getByRole("button", { name: "Check mail now" }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("Learned shortcuts: what was learned in words, Forget drops one, and nothing learned says so", async () => {
  const { page, backend, problems, context } = await open("settings/rika");
  const learned = region(page, "Learned shortcuts");
  const card = learned.getByRole("listitem").filter({ hasText: "Add a flashcard" });
  await card.getByText("Quick model, used 128 times").waitFor();
  await learned.getByText("Without a model, used 41 times").waitFor();
  for (const name of ["Add a flashcard", "Move a calendar block", "Plan a day or week"]) await learned.getByRole("button", { name: `Forget ${name}` }).click();
  await learned.getByText("None yet. Rika learns them from what you ask.").waitFor();
  assert.deepEqual(backend.posts[0], { path: "/api/rika/routes/forget", body: { signature: "add-card" } });
  assert.deepEqual(problems, []);
  await context.close();
});

test("How she answers: a choice is kept as a preference and replaces the other one", async () => {
  const { page, backend, problems, context } = await open("settings/rika");
  const answers = region(page, "How she answers");
  await answers.getByRole("button", { name: "Short" }).click();
  await until(() => backend.posts.length === 1, "the preference");
  assert.deepEqual(backend.posts[0], { path: "/api/rika/preferences", body: { text: "Keep replies short" } });
  await answers.getByRole("button", { name: "Detailed", disabled: false }).click();
  await until(() => backend.posts.length === 3, "the replacement");
  assert.equal(backend.posts[1].path, "/api/rika/preferences/10/delete");
  assert.equal(backend.state.prefs.at(-1).text, "Give detailed replies and explain the reasoning");
  assert.deepEqual(problems, []);
  await context.close();
});

test("Files and omp: off at first, one press lets her read, and one line says where it goes", async () => {
  const { page, backend, problems, context } = await open("settings/rika");
  const part = region(page, "What she can read");
  const control = part.getByRole("switch", { name: "Files and omp" });
  await part.getByText("What she reads goes to the model she talks on.").waitFor();
  await page.waitForFunction(() => !document.querySelector('[aria-label="What she can read"] [role="switch"]').disabled);
  assert.equal(await control.getAttribute("aria-checked"), "false");
  await control.click();
  await until(() => backend.state.reach === true, "the switch");
  await page.waitForFunction(() => document.querySelector('[aria-label="What she can read"] [role="switch"]').getAttribute("aria-checked") === "true");
  if (process.env.SHOTS) await part.screenshot({ path: `${process.env.SHOTS}/switch.png` });
  await control.press("Space");
  await until(() => backend.state.reach === false, "off again");
  assert.deepEqual(problems, []);
  await context.close();
});
