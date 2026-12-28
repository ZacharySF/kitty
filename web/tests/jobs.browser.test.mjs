// Jobs: Find, Apply and the job sources, in a real browser against the disposable
// synthetic backend (`kitty-web --demo`); no private workspace is read.
// Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/jobs.browser.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer as createNetServer } from "node:net";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { routeBuild } from "./buildRoutes.mjs";
import { announcement, authorize, exchange } from "./kittyServer.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const repository = fileURLToPath(new URL("../..", import.meta.url));
const VIEWPORT = { width: 1280, height: 850 };
const NO_FACTS = { pay: "", pay_low: null, pay_high: null, deadline: null, seasons: [], place: "", states: [], years: [], undergrad: false, who: "", field: "", skills: [], majors: [], gpa: null, weeks: null, flags: [] };

let backend;
let secret;
let server;
let browser;
let base;

// KITTY_TEST_PORT pins the demo backend (and Vite, one above) for shared machines.
const pinnedPort = Number(process.env.KITTY_TEST_PORT) || 0;

function freePort() {
  if (pinnedPort) return Promise.resolve(pinnedPort);
  return new Promise((resolve, reject) => {
    const probe = createNetServer().once("error", reject).listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

before(async () => {
  backend = spawn("uv", ["run", "--quiet", "kitty-web", "--demo", "--port", String(await freePort())], {
    cwd: repository,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const { origin, code } = await new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(new Error(`demo backend did not start:\n${output}`)), 120_000);
    const read = (chunk) => {
      output += chunk;
      const found = announcement(output);
      if (found) { clearTimeout(timer); resolve(found); }
    };
    backend.stdout.on("data", read);
    backend.stderr.on("data", read);
    backend.once("exit", (code) => { clearTimeout(timer); reject(new Error(`demo backend exited (${code}):\n${output}`)); });
  });
  // The link's one-time code, spent as a browser tab spends it; pages get the secret as rika!'s windows do.
  secret = await exchange(origin, code);
  server = await createServer({
    root,
    logLevel: "error",
    server: {
      host: "127.0.0.1",
      port: pinnedPort ? pinnedPort + 1 : 0,
      strictPort: Boolean(pinnedPort),
      hmr: false,
      watch: null,
      proxy: {
        "/api": {
          target: origin,
          changeOrigin: true,
          ws: true,
          // Rika's stream upgrades through the same proxy; the backend compares Origin exactly.
          configure: (proxy) => { for (const event of ["proxyReq", "proxyReqWs"]) proxy.on(event, (request) => request.setHeader("Origin", origin)); },
        },
      },
    },
  });
  await server.listen();
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
  backend?.kill();
});

/** Opens a fresh returning-user profile on `hash`; `setup` routes the context before the page loads. */
async function open(hash, { viewport = VIEWPORT, setup } = {}) {
  const context = await browser.newContext({ viewport });
  await authorize(context, secret);
  await context.route("**/api/account", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } })
      : route.continue(),
  );
  await routeBuild(context);
  await setup?.(context);
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL(`#${hash}`, base).href);
  return { page, problems, context };
}

const rows = (page) => page.getByRole("region", { name: "Job results" }).locator("[data-job-id]");
const current = (page) => page.locator('[data-job-id][aria-current="true"]');
const openTitle = (page) => page.locator("article h2");
const undoBar = (page) => page.locator(".undo");
/** Runs in the page: an API call as the app makes it. */
const call = (page, path, body) => page.evaluate(async ([path, body]) => {
  const headers = { "X-Kitty-Secret": window.__KITTY_UI_SECRET__, "X-Kitty-Request": "1", "Content-Type": "application/json" };
  return (await fetch(`/api${path}`, body ? { method: "POST", headers, body: JSON.stringify(body) } : { headers })).json();
}, [path, body]);
const add = (page, title, extra = {}) => call(page, "/jobs/add", { url: `https://example.invalid/${encodeURIComponent(title)}`, company: `${title} Co`, title, location: "Austin, TX", track: "", tier: null,
  deadline: "", description: "Python\n\nYou will\n- write tests", submitted: false, resume_id: null, ...extra }).then((added) => added.id);
const show = async (page, name) => {
  await page.getByRole("combobox", { name: "Show" }).click();
  await page.getByRole("option", { name, exact: true }).click();
  await page.waitForFunction(() => document.querySelector('[aria-label="Job results"]')?.getAttribute("aria-busy") === "false");
};
const card = (page, title) => page.getByRole("article", { name: new RegExp(`^${title}`) });
const inPane = async (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test("Find opens on the first new job; Apply and Skip move on to the next, and either can be undone", async () => {
  const { page, problems, context } = await open("sources");
  for (const title of ["Alpha role", "Beta role", "Gamma role"]) await add(page, title);
  await page.goto(new URL("#jobs", base).href);
  await current(page).waitFor();
  const names = await rows(page).locator("b").allInnerTexts();
  assert.ok(names.length >= 3);
  await openTitle(page).getByText(names[0], { exact: true }).waitFor();

  // Apply: the job leaves for the Apply step and the one after it opens.
  const id = Number(await current(page).getAttribute("data-job-id"));
  await page.getByRole("button", { name: "Apply", exact: true }).last().click();
  await openTitle(page).getByText(names[1], { exact: true }).waitFor();
  assert.deepEqual(await rows(page).locator("b").allInnerTexts(), names.slice(1));
  assert.equal((await call(page, `/jobs/${id}`)).queue_state, "queued");
  assert.match(await undoBar(page).innerText(), /added to apply/);
  await undoBar(page).getByRole("button", { name: "Undo" }).click();
  await openTitle(page).getByText(names[0], { exact: true }).waitFor();
  assert.deepEqual(await rows(page).locator("b").allInnerTexts(), names);
  assert.equal((await call(page, `/jobs/${id}`)).queue_state, "new");

  // The keys do the same: down and up move, x skips, s saves, / searches.
  await page.keyboard.press("j");
  await openTitle(page).getByText(names[1], { exact: true }).waitFor();
  await page.keyboard.press("ArrowUp");
  await openTitle(page).getByText(names[0], { exact: true }).waitFor();
  await page.keyboard.press("s");
  await page.locator('button[aria-label="Save"][aria-pressed="true"]').waitFor();
  await page.keyboard.press("x");
  await openTitle(page).getByText(names[1], { exact: true }).waitFor();
  assert.equal((await call(page, `/jobs/${id}`)).queue_state, "skipped");
  await page.keyboard.press("/");
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Search jobs");
  await page.keyboard.type("xax");
  await page.getByRole("heading", { name: "No matches" }).waitFor();
  assert.equal((await call(page, `/jobs/${id}`)).queue_state, "skipped");
  await page.getByRole("button", { name: "Clear", exact: true }).click();

  // What was skipped and saved is one choice away.
  await show(page, "Skipped");
  assert.deepEqual(await rows(page).locator("b").allInnerTexts(), [names[0]]);
  await show(page, "Saved");
  await rows(page).filter({ hasText: names[0] }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("a long list loads as it is scrolled, and the open job shows what the posting says", async () => {
  const total = 400;
  const job = (id) => ({ id, company: `Company ${id}`, title: `Role ${id}`, location: "Waco, TX", is_remote: false, tier: "A", tier_reason: "Asks for your coursework", tracks: [], url: "https://example.invalid/x", eligibility: "eligible",
    eligibility_reason: null, queue_state: "new", status: null, favorite: false, posted_at: null, deadline_at: null, fill_state: "unattempted", is_active: true, description: "First line\n\n- one\n- two", last_seen_at: "2026-12-27T00:00:00Z", facts: { ...NO_FACTS, pay: "$38 an hour" }, application: null, resume: null });
  const { page, problems, context } = await open("jobs", { setup: async (context) => {
    await context.route(/\/api\/jobs\?/, (route) => {
      const params = new URL(route.request().url()).searchParams;
      const [offset, limit] = [Number(params.get("offset")), Number(params.get("limit"))];
      return route.fulfill({ json: { total, jobs: Array.from({ length: Math.min(limit, total - offset) }, (_, i) => job(offset + i + 1)) } });
    });
    await context.route(/\/api\/jobs\/\d+$/, (route) => route.fulfill({ json: job(Number(route.request().url().split("/").pop())) }));
    await context.route(/\/api\/jobs\/fit/, (route) => route.fulfill({ json: { jobs: [{ skills: [{ term: "Python", covered: "resume" }, { term: "Rust", covered: null }] }] } }));
  } });
  await openTitle(page).getByText("Role 1", { exact: true }).waitFor();
  const article = page.locator("article");
  await article.getByText("$38 an hour").waitFor();
  await article.getByText("Asks for your coursework.").waitFor();
  assert.deepEqual(await article.locator(".points li").allInnerTexts(), ["one", "two"]);
  assert.match(await article.locator(".skills .yours").innerText(), /Python/);
  const before = await rows(page).count();
  assert.ok(before < total);
  await page.waitForFunction((all) => {
    const list = document.querySelector('[aria-label="Job results"]');
    list.scrollTo(0, list.scrollHeight);
    return list.querySelectorAll("[data-job-id]").length === all;
  }, total, { polling: 100 });
  assert.deepEqual(problems, []);
  await context.close();
});

test("filters narrow the list, say how many each choice shows, stay after a restart, and the bell tells what is new to them", async () => {
  const { page, problems, context } = await open("sources", { setup: (context) => context.clock.install() });
  await add(page, "Chip Intern, Summer 2027", { description: "Verilog. Pay: $40 to $55 per hour. For college juniors. Must be a U.S. citizen." });
  await add(page, "Web Intern, Fall 2027", { description: "JavaScript. Pay: $25 per hour, 12 week internship.", location: "Remote" });
  await page.goto(new URL("#jobs", base).href);
  await rows(page).filter({ hasText: "Chip Intern" }).getByText("$40 to $55/hr", { exact: true }).waitFor();

  await page.getByRole("button", { name: "Filters", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Filters" });
  await panel.getByRole("button", { name: /^Season/ }).click();
  await panel.getByRole("checkbox", { name: "Fall 2027 1" }).waitFor();
  await panel.getByRole("checkbox", { name: "Summer 2027 1" }).check();
  await panel.getByRole("button", { name: /^Pay/ }).click();
  await panel.getByRole("spinbutton", { name: /At least/ }).fill("30");
  await page.keyboard.press("Tab");
  await panel.getByText("1 job", { exact: true }).waitFor();
  await panel.getByRole("checkbox", { name: "Tell me about new ones" }).check();
  await page.keyboard.press("Escape");
  assert.deepEqual(await rows(page).locator("b").allInnerTexts(), ["Chip Intern, Summer 2027"]);
  await page.locator("article").getByText("Must be a U.S. citizen", { exact: false }).first().waitFor();
  assert.deepEqual(await page.locator("article dt").allInnerTexts(), ["Who can apply", "Season", "Work authorization", "Last confirmed open"]);

  // What is on is a row of chips, also after a restart.
  const on = page.getByRole("group", { name: "Filters that are on" });
  await page.reload();
  await on.getByRole("button", { name: "Remove Summer 2027" }).waitFor();
  assert.deepEqual(await rows(page).locator("b").allInnerTexts(), ["Chip Intern, Summer 2027"]);
  await on.getByRole("button", { name: "Remove Summer 2027" }).click();
  await on.getByRole("button", { name: "Remove $30 an hour or more" }).click();
  await on.waitFor({ state: "detached" });
  await rows(page).filter({ hasText: "Web Intern" }).waitFor();

  // Something new that passes the alert reaches the bell, which opens it.
  await new Promise((done) => setTimeout(done, 1100));
  await add(page, "Verification Intern, Summer 2027", { description: "UVM. Pay: $60 per hour." });
  await add(page, "Cheap Intern, Summer 2027", { description: "Pay: $15 per hour." });
  await page.clock.fastForward(6 * 60_000);
  await page.getByRole("button", { name: /^Notifications/ }).click();
  await page.getByRole("dialog", { name: "Notifications" }).getByRole("button", { name: /^1 new job.*Summer 2027, \$30 an hour or more/ }).click();
  await on.getByRole("button", { name: "Remove $30 an hour or more" }).waitFor();
  await rows(page).first().getByText("Verification Intern, Summer 2027", { exact: true }).waitFor();
  assert.deepEqual(await rows(page).locator("b").allInnerTexts(), ["Verification Intern, Summer 2027", "Chip Intern, Summer 2027"]);
  await page.clock.fastForward(6 * 60_000);
  await page.getByRole("button", { name: /^Notifications/ }).click();
  await page.getByRole("dialog", { name: "Notifications" }).waitFor();
  assert.equal(await page.getByRole("dialog", { name: "Notifications" }).getByText(/new job/).count(), 0, "it was looked at");
  assert.deepEqual(problems, []);
  await context.close();
});

test("on a phone a job takes the screen, with Apply at its foot and a way back", async () => {
  const { page, problems, context } = await open("jobs", { viewport: { width: 390, height: 844 } });
  await show(page, "All");
  assert.equal(await page.locator("article").count(), 0, "a phone opened a job over the list");
  await rows(page).first().click();
  const name = await openTitle(page).innerText();
  assert.ok(name);
  assert.equal(await rows(page).first().isVisible(), false);
  const foot = await page.locator("article .main").boundingBox();
  assert.ok(foot.y + foot.height > 700, "the decision is not at the foot of the screen");
  assert.ok(await inPane(page));
  await page.locator("article .back").click();
  await rows(page).first().waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("Find new jobs says on its own button what it does and what it found", async () => {
  const { page, context } = await open("jobs");
  const task = { id: "a".repeat(32), kind: "discovery", status: "running", started_at: "", finished_at: null, result: null, error: null };
  await page.route("**/api/sources/run", (route) => route.fulfill({ json: { task } }));
  await page.route(`**/api/tasks/${task.id}`, (route) => route.fulfill({ json: { ...task, status: "completed", result: { sources: { ashby: { status: "ok", new: 2 }, lever: { status: "error" } } } } }));
  const head = page.locator(".page-head");
  await head.getByRole("button", { name: "Find new jobs" }).click();
  await head.getByRole("button", { name: "Looking…" }).waitFor();
  await head.getByRole("button", { name: "2 new jobs from 2 sources" }).waitFor();
  await context.close();
});

test("Rank with AI asks how many and the most it can cost, and never spends more", async () => {
  const runs = [];
  const { page, problems, context } = await open("jobs", { setup: async (context) => {
    const task = (result) => ({ task: { id: "b".repeat(32), kind: "triage", status: "completed", started_at: "", finished_at: "", result, error: null } });
    await context.route("**/api/bootstrap", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), demo: false } });
    });
    await context.route("**/api/triage", (route) => route.fulfill({ json: { model: "claude-x", cap_usd: 5, first_pass: null, batches: true, tracks: [], pending: [] } }));
    await context.route("**/api/triage/*", (route) => {
      const body = route.request().postDataJSON();
      runs.push([route.request().url().split("/").pop(), body]);
      return route.fulfill({ json: task("limit" in body ? { estimate_id: "e1", model: "claude-x", cap_usd: 5, now: { usd: 0.2 } } : { mode: "now", applied: 8, cost_usd: 0.2 }) });
    });
  } });
  await page.locator(".page-head").getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Rank with AI…" }).click();
  const dialog = page.getByRole("dialog", { name: "Rank with AI" });
  await dialog.getByRole("spinbutton", { name: "How many jobs" }).fill("8");
  await dialog.getByRole("spinbutton", { name: /most it can cost/ }).fill("0.5");
  await dialog.getByRole("button", { name: "Start, up to $0.50" }).click();
  await dialog.getByText("8 jobs ranked for $0.20").waitFor();
  assert.deepEqual(runs, [["estimate", { track: null, limit: 8 }], ["run", { confirm: true, mode: "now", estimate_id: "e1", cap_usd: 0.5 }]]);
  assert.deepEqual(problems, []);
  await context.close();
});

/** The Apply step on a server that says how runs and forms stand; `state` may change while the page is open. */
async function openApply(state) {
  const calls = [];
  const opened = await open("queue", { setup: async (context) => {
    await context.route("**/api/bootstrap", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), demo: false } });
    });
    await context.route(/\/api\/jobs\?/, (route) => {
      const params = new URL(route.request().url()).searchParams;
      const offset = Number(params.get("offset"));
      return route.fulfill({ json: { total: state.jobs.length, jobs: state.jobs.slice(offset, offset + Number(params.get("limit"))) } });
    });
    await context.route(/\/api\/jobs\/\d+$/, (route) => {
      const id = Number(route.request().url().split("/").pop());
      if (route.request().method() === "POST") {
        calls.push([`jobs/${id}`, route.request().postDataJSON()]);
        return route.fulfill({ json: { ok: true } });
      }
      return route.fulfill({ json: state.jobs.find((job) => job.id === id) });
    });
    await context.route("**/api/resumes", (route) => route.fulfill({ json: { resumes: [{ id: 1, label: "general", available: true }, { id: 2, label: "systems", available: true }] } }));
    await context.route(/\/api\/questions$/, (route) => route.fulfill({ json: { questions: state.questions ?? [], kinds: [] } }));
    await context.route(/\/api\/profile\/config/, (route) => route.fulfill({ json: { version: "v1", text: "answers: []" } }));
    await context.route("**/api/profile/answer", (route) => {
      const body = route.request().postDataJSON();
      calls.push(["answer", body]);
      state.questions = state.questions.map((item) => (item.text === body.question ? { ...item, kind: "answered" } : item));
      return route.fulfill({ json: { version: `${body.version}+`, text: "" } });
    });
    await context.route("**/api/automation/*", (route) => {
      const what = route.request().url().split("/").pop();
      if (what !== "status") calls.push([what, route.request().postDataJSON()]);
      if (what === "preflight") {
        const ids = route.request().postDataJSON().job_ids;
        return route.fulfill({ json: { effect: { id: "e", digest: "d" }, job_ids: ids, jobs: state.jobs.filter((job) => ids.includes(job.id)), left: [], watch_hours: 4, firefox_configured: true, known_answers: 3,
          authentication: { approved_origins: [], credentials_available: false, google_email: null, google_available: false, mode: "auto" } } });
      }
      if (what === "start") Object.assign(state.run, { running: true, phase: "filling", job_ids: calls.findLast(([name]) => name === "preflight")[1].job_ids, activity: { job_id: calls.findLast(([name]) => name === "preflight")[1].job_ids[0], action: "preparing" } });
      if (what === "show") Object.assign(state.run, state.closed ? { error: "That form's tab is closed. Fill it in again." } : { opened: [route.request().postDataJSON().job_id] });
      if (what === "show" && state.closed) state.jobs[0].fill_state = "unattempted";
      if (what === "stop") Object.assign(state.run, { running: false, phase: "stopped" });
      return route.fulfill({ json: state.run });
    });
  } });
  return { ...opened, calls };
}
const queued = (id, title, extra = {}) => ({ id, company: `${title} Co`, title, location: null, is_remote: false, tier: "A", tier_reason: null, tracks: [], url: "https://example.invalid/form", eligibility: "eligible", eligibility_reason: null,
  queue_state: "queued", status: null, favorite: false, posted_at: null, deadline_at: null, fill_state: "unattempted", fill_blocker: null, is_active: true, my_notes: null, application: null, resume: { id: 1, label: "general" }, ...extra });
const idle = () => ({ running: false, phase: "idle", job_ids: [], reports: [], observed: [], error: null, activity: null, opened: [] });

test("Apply: nearest deadline first, one step a card, and nothing starts before its plan is approved", async () => {
  const state = { run: idle(), jobs: [queued(1, "Later"), queued(2, "Sooner", { deadline_at: "2027-01-02T00:00:00Z" }), queued(3, "Bare", { resume: null })] };
  const { page, problems, context, calls } = await openApply(state);
  await page.getByRole("heading", { name: "3 to apply to" }).waitFor();
  assert.deepEqual(await page.locator("article b").allInnerTexts(), ["Sooner", "Later", "Bare"]);
  await card(page, "Bare").getByText("Needs a resume").waitFor();
  // Before Rika starts there is nothing to report: the job and its button.
  assert.deepEqual((await card(page, "Sooner").innerText()).replaceAll("\u00a0", " ").split("\n").filter(Boolean), ["S", "Sooner", "Sooner Co · Due Jan 2", "Fill it in"]);
  assert.equal(await page.getByRole("article").getByRole("img", { name: /filled in/i }).count(), 0, "a bar stands on a form that was not started");

  await page.getByRole("button", { name: "Fill in all" }).click();
  const plan = page.getByRole("dialog", { name: "Fill in 2 forms" });
  await plan.getByText(/only you press send/).waitFor();
  assert.deepEqual(calls.map(([name]) => name), ["preflight"]);
  await plan.getByRole("button", { name: "Cancel" }).click();
  assert.deepEqual(calls.map(([name]) => name), ["preflight"], "cancelling started a run");

  await page.getByRole("button", { name: "Fill in all" }).click();
  await plan.getByRole("button", { name: "Start" }).click();
  await card(page, "Sooner").getByText("Filling in…").waitFor();
  await page.getByText("Filling in, 1 of 2").waitFor();
  await card(page, "Sooner").getByRole("img", { name: "Being filled in" }).waitFor();
  await card(page, "Later").getByText("Waiting its turn").waitFor();
  const start = calls.find(([name]) => name === "start")[1];
  assert.deepEqual([start.effect_id, start.digest, start.confirmed, start.authorize_recovery_ai], ["e", "d", true, false]);
  await card(page, "Sooner").getByRole("button", { name: "Stop" }).click();
  await card(page, "Sooner").getByRole("button", { name: "Fill it in" }).waitFor();

  // The resume is picked in the opened card.
  await card(page, "Bare").getByRole("button", { name: "Choose", exact: true }).click();
  await card(page, "Bare").getByRole("combobox", { name: "Resume" }).click();
  await page.getByRole("option", { name: "systems" }).click();
  await page.waitForTimeout(200);
  assert.deepEqual(calls.at(-1), ["jobs/3", { action: "resume", value: 2 }]);
  assert.deepEqual(problems, []);
  await context.close();
});

test("Apply: a stopped form's questions are answered on its card", async () => {
  const state = { run: idle(), jobs: [queued(1, "Asker", { fill_state: "partial", fill_blocker: "Required answers or uploads are missing or invalid: Do you need a visa?; Why us?" })],
    questions: [{ id: 5, text: "Do you need a visa?", kind: "choice", job_ids: [1], choices: ["Yes", "No"] }, { id: 6, text: "Why us?", kind: "essay", job_ids: [1], choices: [] }] };
  const { page, problems, context, calls } = await openApply(state);
  const asker = card(page, "Asker");
  await asker.getByText("2 questions need your answer").waitFor();
  await asker.getByRole("button", { name: "Answer", exact: true }).click();
  await asker.getByRole("combobox", { name: "Do you need a visa?" }).click();
  await page.getByRole("option", { name: "No", exact: true }).click();
  await asker.getByRole("textbox", { name: "Why us?" }).fill("The work");
  await asker.getByRole("button", { name: "Save 2 answers" }).click();
  await asker.getByText("Answered, ready to finish").waitFor();
  assert.deepEqual(calls.filter(([name]) => name === "answer").map(([, body]) => [body.question, body.answer, body.version]), [["Do you need a visa?", "No", "v1"], ["Why us?", "The work", "v1+"]]);
  await asker.getByRole("button", { name: "Continue" }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("Apply: only you send a form; saying so moves the job on after its Undo", async () => {
  const state = { run: idle(), jobs: [queued(1, "Filled", { fill_state: "ready" }), queued(2, "Other")] };
  const { page, problems, context, calls } = await openApply(state);
  await card(page, "Filled").getByText("Filled in, check it and send").waitFor();
  await card(page, "Filled").getByRole("button", { name: "Open the form" }).click();
  const sent = card(page, "Filled").getByRole("button", { name: "I sent it" });
  await sent.waitFor();
  assert.deepEqual(calls, [["show", { job_id: 1 }]]);
  await sent.click();
  await card(page, "Filled").waitFor({ state: "detached" });
  await undoBar(page).getByText(/is in Track/).waitFor();
  await undoBar(page).getByRole("button", { name: "Undo" }).click();
  await card(page, "Filled").waitFor();
  assert.equal(calls.length, 1, "an undone send was recorded");

  // Leaving the page keeps what was said.
  await card(page, "Filled").getByRole("button", { name: "I sent it" }).click();
  await page.locator("[data-page-tabs]").getByRole("button", { name: /^Find/ }).click();
  await page.locator(".find").waitFor();
  assert.deepEqual(calls.at(-1), ["jobs/1", { action: "applied", value: true, when: "", note: "" }]);
  assert.deepEqual(problems, []);
  await context.close();
});

test("Apply: a form whose tab was closed can be filled in again, and is never called sent", async () => {
  const state = { run: idle(), closed: true, jobs: [queued(1, "Closed", { fill_state: "ready" })] };
  const { page, problems, context } = await openApply(state);
  await card(page, "Closed").getByRole("button", { name: "Open the form" }).click();
  await card(page, "Closed").getByRole("button", { name: "Fill it in" }).waitFor();
  await page.getByText("That form's tab is closed. Fill it in again.").waitFor();
  assert.equal(await card(page, "Closed").getByRole("button", { name: "I sent it" }).count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("Apply: a job sent by hand is marked on its card, and closing the window keeps it", async () => {
  const { page, context } = await open("sources");
  const id = await add(page, "By hand role");
  await call(page, "/jobs/bulk", { ids: [id], action: "state", value: "queued" });
  await page.goto(new URL("#queue", base).href);
  await card(page, "By hand role").locator(".head").click();
  await card(page, "By hand role").getByRole("button", { name: "I sent it" }).click();
  await undoBar(page).getByText(/is in Track/).waitFor();
  const watcher = await context.newPage();
  await watcher.goto(new URL("#track", base).href);
  await page.close();
  await watcher.waitForFunction(async (id) => {
    const job = await (await fetch(`/api/jobs/${id}`, { headers: { "X-Kitty-Secret": window.__KITTY_UI_SECRET__ } })).json();
    return !!job.application;
  }, id, { timeout: 5000 });
  await context.close();
});

test("Apply reaches every job, a hundred at a time", async () => {
  const { page, problems, context } = await openApply({ run: idle(), jobs: Array.from({ length: 130 }, (_, at) => queued(at + 1, `Role ${at + 1}`)) });
  await page.getByRole("heading", { name: "130 to apply to" }).waitFor();
  assert.equal(await page.locator("article").count(), 100);
  await page.getByRole("button", { name: "Show more" }).click();
  await page.waitForFunction(() => document.querySelectorAll("article").length === 130);
  assert.equal(await page.getByRole("button", { name: "Show more" }).count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("Undo after the list changed puts nothing in it twice, or where it does not belong", async () => {
  const { page, problems, context } = await open("sources");
  for (const title of ["Undo one", "Undo two"]) await add(page, title);
  await page.goto(new URL("#jobs", base).href);
  await current(page).waitFor();
  const name = await openTitle(page).innerText();
  await page.getByRole("button", { name: "Apply", exact: true }).last().click();
  await undoBar(page).waitFor();
  await show(page, "All");
  await undoBar(page).getByRole("button", { name: "Undo" }).click();
  await undoBar(page).waitFor({ state: "detached" });
  await page.waitForFunction(() => document.querySelector('[aria-label="Job results"]')?.getAttribute("aria-busy") === "false");
  assert.equal(await rows(page).filter({ hasText: name }).count(), 1);

  await show(page, "New");
  await openTitle(page).waitFor();
  const other = await openTitle(page).innerText();
  await page.getByRole("button", { name: "Apply", exact: true }).last().click();
  await undoBar(page).waitFor();
  await show(page, "Skipped");
  await undoBar(page).getByRole("button", { name: "Undo" }).click();
  await undoBar(page).waitFor({ state: "detached" });
  await page.waitForTimeout(500);
  assert.equal(await rows(page).filter({ hasText: other }).count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("Apply with nothing chosen leads back to Find", async () => {
  const { page, problems, context } = await openApply({ run: idle(), jobs: [] });
  await page.getByRole("heading", { name: "Nothing to apply to yet" }).waitFor();
  await page.getByRole("button", { name: "Find jobs", exact: true }).click();
  await page.locator(".find").waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("adding a job by hand opens it in Find", async () => {
  const { page, problems, context } = await open("jobs");
  await page.locator(".page-head").getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Add a job…" }).click();
  const dialog = page.getByRole("dialog", { name: "Add job" });
  await dialog.getByRole("textbox", { name: /^Link/ }).fill("https://example.invalid/by-hand");
  await dialog.getByRole("textbox", { name: "Company" }).fill("By Hand Co");
  await dialog.getByRole("textbox", { name: "Job title" }).fill("Hand-added role");
  await dialog.getByRole("button", { name: "Add job", exact: true }).click();
  await openTitle(page).getByText("Hand-added role").waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test("job sources switch off and on, and companies found can be added to the watchlist", async () => {
  const calls = [];
  const { page, problems, context } = await open("sources", { setup: async (context) => {
    const company = (id, display_name) => ({ id, display_name, area: "Power", reason: "Hires interns every summer", board_url: "https://example.test/jobs", website: null });
    await context.route(/\/api\/finder/, (route) => {
      if (route.request().method() === "POST") {
        calls.push(new URL(route.request().url()).pathname);
        return route.fulfill({ json: { ok: true } });
      }
      return route.fulfill({ json: { candidates: [company(1, "Bayou Grid"), company(2, "Quartz")], counts: {}, watchlist: [{}], last_run: null } });
    });
  } });
  const onOff = page.getByRole("switch", { name: "Use greenhouse" });
  await page.locator("li", { has: onOff }).getByText("Never run").waitFor();
  await onOff.click();
  await page.locator('[aria-label="Use greenhouse"][aria-checked="false"]').waitFor();
  await onOff.click();
  await page.locator('[aria-label="Use greenhouse"][aria-checked="true"]').waitFor();

  await page.locator(".page-head").getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Look for companies…" }).click();
  const panel = page.getByRole("complementary", { name: "Companies" });
  await panel.getByRole("button", { name: "Add Bayou Grid" }).click();
  await panel.getByText("You watch 2 companies.").waitFor();
  await panel.getByRole("button", { name: "Not Quartz" }).click();
  await panel.getByText("None waiting.").waitFor();
  assert.deepEqual(calls, ["/api/finder/1/approve", "/api/finder/2/reject"]);
  assert.deepEqual(problems, []);
  await context.close();
});
