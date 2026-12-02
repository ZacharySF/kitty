// The Applications and Agent session looks (home/looks/pipeline, home/looks/session) on home's
// board in a real browser against the disposable synthetic backend (`kitty-web --demo`).
// /api/pipeline and /api/usage/session answers are synthetic and fixed here.
// Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/looksCareer.browser.test.mjs
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { routeBuild } from "./buildRoutes.mjs";
import { startHarness, startKitty } from "./kittyServer.js";

const DESKTOP = { width: 1568, height: 942 };
const PHONE = { width: 390, height: 844 };
const PIPELINE_LOOKS = ["ticker", "rings", "funnel", "stage-tiles", "pill-rows", "standby", "classic"];
const SESSION_LOOKS = ["ticker", "rings", "capsule", "smart-tiles", "pill-rows", "standby", "classic"];

let kitty;
let server;
let browser;
let base;

before(async () => {
  kitty = await startKitty();
  server = await startHarness(kitty.origin);
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });
});
after(async () => {
  await browser?.close();
  await server?.close();
  await kitty?.stop();
});

const DAY = 86_400_000;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const card = (status, sent, moved = sent) => ({ status, company_name: "Northwind", title: "Engineer", applied_at: sent, last_activity_at: moved, next_action_at: null });
/**
 * Five active: three applied (one two days ago), an assessment reached three days ago, an
 * interview reached twenty days ago; one rejected nine days ago. A week ago four were active.
 */
const DATED = {
  columns: {
    applied: [card("applied", ago(2)), card("applied", ago(12)), card("applied", ago(20))],
    oa: [card("oa", ago(15), ago(3))],
    interview: [card("interview", ago(25), ago(20))],
    offer: [],
    rejected: [card("rejected", ago(18), ago(9))],
    ghosted: [],
  },
  funnel: { response_rate: 0.4 },
};
const UNDATED = { columns: { applied: [{}, {}, {}], oa: [{}], interview: [{}], offer: [] } };
const now = Date.now();
const SESSION = {
  session: {
    key: "a".repeat(16), agent: "claude", label: "Claude Code", cwd_name: "kitty!", first_at: new Date(now - 112 * 60_000).toISOString(), last_at: new Date(now).toISOString(),
    model: "claude-opus", context_tokens: 84000, context_window: 200000, context_pct: 42, requests: 80, input: 120000, cache_read: 1200000, cache_write: 20000, output: 44000,
    new_tokens: 184000, tool_calls: 63, files_changed: 9, cost_usd: 3.41, cost_source: "reported", models: [],
    series: [2, 4, 3, 8, 12, 9, 6, 14, 18, 11].map((value, index) => ({ t: new Date(now - (10 - index) * 300_000).toISOString(), input: value * 600, output: value * 400, cache: 0 })),
  },
};

/**
 * A returning user's home with Applications and Agent session on the board, colour-coded;
 * `looks` (`widget:look` entries) turns the Widget looks module on; `half` gives both half a
 * column, side by side. `pipeline` and `session` are the API's answers.
 */
async function open({ looks = null, half = false, viewport = DESKTOP, pipeline = DATED, session = SESSION, pinned = null } = {}) {
  const context = await browser.newContext({ viewport });
  await kitty.authorize(context);
  await context.route("**/api/account", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } })
      : route.continue(),
  );
  if (pinned) await context.addInitScript((key) => localStorage.setItem("rika.usage.pinned", key), pinned);
  const home = {
    columns: [["pipeline", "session"], ["goals"]], hidden: ["agents", "agenda", "note", "next", "focus", "cards", "clock", "week"], template_offered: true, widths: [1, 1], rika: 0,
    tones: ["pipeline:c3", "session:c2"], heights: [], spans: half ? ["pipeline:1", "session:1"] : [], ...(looks ? { looks } : {}),
  };
  await routeBuild(context, { theme: { base: "kitty" }, ui: { home, ...(looks ? { looks: { on: true } } : {}) } });
  for (const [path, json] of Object.entries({ "/pipeline": pipeline, "/usage/session*": session }))
    await context.route(`**/api${path}`, (route) => (route.request().method() === "GET" ? route.fulfill({ json }) : route.continue()));
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("#today", base).href);
  await widget(page, "Applications").waitFor();
  return { page, problems, context };
}

const widget = (page, name) => page.getByRole("region", { name: "Home widgets" }).getByRole("region", { name, exact: true });
/** Whether anything `id`'s tile draws leaves it. */
const spills = (page, id) =>
  page.evaluate((id) => {
    const slot = document.querySelector(`.board [data-widget="${id}"]`);
    const box = slot.getBoundingClientRect();
    return [...slot.querySelectorAll("*")]
      .filter((node) => {
        const inner = node.getBoundingClientRect();
        return inner.width && inner.height && (inner.right > box.right + 1 || inner.bottom > box.bottom + 1 || inner.left < box.left - 1);
      })
      .map((node) => node.getAttribute("class") ?? node.tagName);
  }, id);

describe("Applications as a ticker (the default)", () => {
  test("the active total and how it moved this week, its line, and a tile per stage with an arrow where applications arrived", async () => {
    const { page, problems, context } = await open();
    const applications = widget(page, "Applications");
    await applications.locator(".stages").waitFor();
    assert.equal((await applications.locator(".total strong").textContent()).trim(), "5");
    assert.deepEqual(await applications.locator("dt").allTextContents(), ["Applied", "Assessment", "Interview", "Offer"]);
    assert.deepEqual(await applications.locator("dd").allTextContents(), ["3", "1", "1", "0"]);
    await applications.getByText("+1 this week").waitFor();
    await applications.getByRole("img", { name: "Active applications over the last 30 days" }).waitFor();
    assert.equal(await applications.getByRole("img", { name: "1 new this week" }).count(), 2, "Applied and Assessment each gained one");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("its title opens Track, and the whole tile does too", async () => {
    const { page, context } = await open();
    const title = widget(page, "Applications").getByRole("button", { name: "Applications" });
    await title.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/#pipeline/);
    await page.goBack();
    const box = await page.locator('[data-widget="pipeline"]').boundingBox();
    await page.mouse.click(box.x + box.width - 12, box.y + box.height - 12);
    await page.waitForURL(/#pipeline/);
    await context.close();
  });

  test("applications without dates show their counts with no arrow or line", async () => {
    const { page, context } = await open({ pipeline: UNDATED });
    const applications = widget(page, "Applications");
    await applications.locator(".stages").waitFor();
    assert.deepEqual(await applications.locator("dd").allTextContents(), ["3", "1", "1", "0"]);
    assert.equal(await applications.getByRole("img").count(), 0);
    assert.equal(await applications.getByText("this week").count(), 0);
    await context.close();
  });

  test("with none, Find jobs instead of zeros", async () => {
    const { page, context } = await open({ pipeline: { columns: { applied: [], oa: [], interview: [], offer: [] } } });
    const applications = widget(page, "Applications");
    await applications.getByText("No applications yet.").waitFor();
    assert.equal(await applications.locator("dd").count(), 0);
    await applications.getByRole("button", { name: "Find jobs" }).click();
    await page.waitForURL(/#jobs/);
    await context.close();
  });
});

describe("Agent session as a ticker (the default)", () => {
  test("what it cost, large, its run time, and a tile each for context, tool calls, files changed and new tokens", async () => {
    const { page, problems, context } = await open();
    const session = widget(page, "Agent session");
    await session.locator(".subs").waitFor();
    assert.equal((await session.locator(".figure").textContent()).replace(/\s/g, ""), "$3.41");
    await session.getByText("1h 52m").waitFor();
    assert.deepEqual(await session.locator("dt").allTextContents(), ["Context", "Tool calls", "Files changed", "New tokens"]);
    assert.deepEqual(await session.locator("dd").allTextContents(), ["42%", "63", "9", "184k"]);
    await session.getByRole("img", { name: "New tokens over the session" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a pinned session offers Follow latest, which unpins it", async () => {
    const { page, context } = await open({ pinned: "b".repeat(16) });
    await widget(page, "Agent session").getByRole("button", { name: "Follow latest" }).click();
    await widget(page, "Agent session").getByRole("button", { name: "Follow latest" }).waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => localStorage.getItem("rika.usage.pinned")), null);
    await context.close();
  });

  test("with no session read, no tile", async () => {
    const { page, context } = await open({ session: { session: null } });
    await widget(page, "Applications").locator(".stages").waitFor();
    assert.equal(await widget(page, "Agent session").count(), 0);
    await context.close();
  });
});

describe("every look", () => {
  for (const [index, pipelineLook] of PIPELINE_LOOKS.entries()) {
    const sessionLook = SESSION_LOOKS[index];
    test(`Applications "${pipelineLook}" and Agent session "${sessionLook}": their figures, inside a wide tile and a half one`, async () => {
      for (const half of [false, true]) {
        const { page, problems, context } = await open({ looks: [`pipeline:${pipelineLook}`, `session:${sessionLook}`], half });
        const [applications, session] = [widget(page, "Applications"), widget(page, "Agent session")];
        await applications.getByText("5", { exact: false }).filter({ visible: true }).first().waitFor();
        await session.getByText("42", { exact: false }).filter({ visible: true }).first().waitFor();
        if (pipelineLook !== "classic") assert.deepEqual(await spills(page, "pipeline"), [], `Applications leaves its ${half ? "half" : "wide"} tile`);
        if (sessionLook !== "classic") assert.deepEqual(await spills(page, "session"), [], `Agent session leaves its ${half ? "half" : "wide"} tile`);
        assert.deepEqual(problems, []);
        await context.close();
      }
    });
  }

  test("on a phone each look keeps inside its tile, and no tile runs past the screen's edge", async () => {
    for (const [index, pipelineLook] of PIPELINE_LOOKS.slice(0, -1).entries()) {
      const { page, context } = await open({ looks: [`pipeline:${pipelineLook}`, `session:${SESSION_LOOKS[index]}`], viewport: PHONE });
      await widget(page, "Agent session").getByText("42", { exact: false }).filter({ visible: true }).first().waitFor();
      const edges = await page.evaluate(() => ["pipeline", "session"].map((id) => document.querySelector(`.board [data-widget="${id}"]`).getBoundingClientRect().right <= window.innerWidth));
      assert.deepEqual(edges, [true, true], `${pipelineLook}: a tile runs past the screen's edge`);
      assert.deepEqual([await spills(page, "pipeline"), await spills(page, "session")], [[], []], pipelineLook);
      await context.close();
    }
  });
});
