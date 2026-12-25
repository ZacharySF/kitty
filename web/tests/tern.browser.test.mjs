// The Tern page's states in a real browser against a
// stand-in API; no tern binary or daemon is involved.
// Run with Node >=22 and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/tern.browser.test.mjs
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

async function harness(state) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 800 } });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL(`tests/tern-harness.html?state=${state}`, base).href);
  await page.waitForFunction(() => !!window.ternHarness);
  const view = page.getByRole("region", { name: "Stencil Tern" });
  await view.waitFor();
  return { page, view, problems, context };
}
const posts = (page) => page.evaluate(() => window.ternHarness.posts().map(({ url, headers, body }) => ({ url, headers, body })));
/** Rows about Tern, never a fake terminal: no canvas, frame or xterm in the page. */
async function noTerminal(view) {
  assert.equal(await view.locator("canvas, iframe, .xterm, [data-kitty-terminal]").count(), 0);
}

const row = (view, name) => view.getByRole("list", { name: "Tern", exact: true }).getByRole("listitem").filter({ hasText: name });

test("without Tern installed: where to get it, no Open action and nothing started", async () => {
  const { page, view, problems, context } = await harness("absent");
  await view.getByText("Tern is not installed").waitFor();
  assert.equal(await view.getByRole("link", { name: "Get Tern" }).getAttribute("href"), "https://stencil.so/tern");
  assert.equal(await page.getByRole("button", { name: "Open in Tern" }).count(), 0);
  // Installing it needs no button here: the page keeps looking.
  await page.evaluate(() => window.ternHarness.set("stopped"));
  await row(view, "Session").getByText("Not running").waitFor();
  assert.deepEqual(await posts(page), []);
  await noTerminal(view);
  assert.deepEqual(problems, []);
  await context.close();
});

test("installed but stopped: a row for Tern, the session and the plugin; Open in Tern shows rika!'s panes", async () => {
  const { page, view, problems, context } = await harness("stopped");
  await row(view, "0.9.8").getByText("/home/user/.local/bin/tern").waitFor();
  const session = view.getByRole("status", { name: "Session" });
  assert.equal(await session.innerText(), "Not running");
  await view.getByText("No panes yet.").waitFor();
  await page.evaluate(() => window.ternHarness.reply("/api/terminal/tern/open", "running"));
  await page.getByRole("button", { name: "Open in Tern" }).click();
  const panes = view.getByRole("list", { name: "Panes" });
  await panes.waitFor();
  const [open] = await posts(page);
  assert.equal(open.url, "/api/terminal/tern/open");
  assert.deepEqual(open.body, {});
  assert.equal(open.headers["X-Kitty-Request"], "1");
  assert.match(await panes.getByRole("listitem").filter({ hasText: "cargo test" }).innerText(), /Working/);
  assert.match(await panes.getByRole("listitem").filter({ hasText: "notes" }).innerText(), /Idle/);
  assert.equal(await session.innerText(), "1 window open");
  assert.equal(await view.getByRole("button", { name: "Start", exact: true }).count(), 0);
  // Scripts reach the session with one command.
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await view.getByRole("button", { name: "Copy command" }).click();
  await view.getByRole("button", { name: "Copied" }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "TERN_DAEMON_SOCKET=/run/user/1000/kitty/tern-0123456789ab/daemon.sock tern ls");
  await noTerminal(view);
  assert.deepEqual(problems, []);
  await context.close();
});

test("installed but stopped: the session can start without a window", async () => {
  const { page, view, context } = await harness("stopped");
  await page.evaluate(() => window.ternHarness.reply("/api/terminal/tern/start", { ...window.ternHarness.STATES.running, windows: 0 }));
  await view.getByRole("button", { name: "Start", exact: true }).click();
  await view.getByRole("list", { name: "Panes" }).waitFor();
  assert.deepEqual((await posts(page)).map((call) => call.url), ["/api/terminal/tern/start"]);
  assert.equal(await view.getByRole("status", { name: "Session" }).innerText(), "Running, no window open");
  await context.close();
});

test("a broken saved path is explained with a way to fix it; the menu opens the same setting later", async () => {
  const { page, view, problems, context } = await harness("broken");
  await view.getByRole("alert").filter({ hasText: "not an executable file: /opt/tern/tern" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Open in Tern" }).count(), 0);
  const field = view.getByLabel("Executable");
  assert.equal(await field.inputValue(), "/opt/tern/tern");
  await page.evaluate(() => window.ternHarness.reply("/api/terminal/tern/settings", { ...window.ternHarness.STATES.stopped, source: "settings", override: "/opt/tern/bin/tern", path: "/opt/tern/bin/tern" }));
  await field.fill("/opt/tern/bin/tern");
  await view.getByRole("button", { name: "Save", exact: true }).click();
  await row(view, "0.9.8").getByText("/opt/tern/bin/tern").waitFor();
  assert.equal(await field.count(), 0, "the setting stays open after it is fixed");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Tern executable…" }).click();
  await page.evaluate(() => window.ternHarness.reply("/api/terminal/tern/settings", "stopped"));
  await view.getByRole("button", { name: "Use tern on PATH" }).click();
  await page.waitForFunction(() => window.ternHarness.posts().length === 2);
  assert.deepEqual((await posts(page)).map((call) => call.body), [{ path: "/opt/tern/bin/tern" }, { path: "" }]);
  assert.deepEqual(problems, []);
  await context.close();
});

test("a failed Open is reported, not hidden", async () => {
  const { page, view, context } = await harness("stopped");
  await page.evaluate(() => window.ternHarness.reply("/api/terminal/tern/open", { status: 503, error: "rika!'s Tern daemon did not start" }));
  await page.getByRole("button", { name: "Open in Tern" }).click();
  await view.getByRole("alert").filter({ hasText: "did not start" }).waitFor();
  await noTerminal(view);
  await context.close();
});

test("the rika! plugin for Tern installs and removes from the Tern page", async () => {
  const { page, view, context } = await harness("stopped");
  const state = view.locator("[data-plugin-state]");
  await view.locator('[data-plugin-state="install"]').waitFor();
  assert.equal(await state.innerText(), "Not installed");
  const install = view.getByRole("button", { name: "Install" });
  assert.match(await install.getAttribute("title"), /pair/);
  await install.click();
  await view.locator('[data-plugin-state="installed"]').waitFor();
  assert.equal(await state.innerText(), "Installed");
  await view.getByRole("button", { name: "Remove" }).click();
  await view.locator('[data-plugin-state="install"]').waitFor();
  assert.deepEqual((await posts(page)).map((call) => call.url),
    ["/api/terminal/tern/plugin/install", "/api/terminal/tern/plugin/remove"]);
  await context.close();
});

test("without Tern there is no plugin row and nothing asks Tern", async () => {
  const { page, view, context } = await harness("absent");
  await view.getByText("Tern is not installed").waitFor();
  assert.equal(await view.getByText("rika! plugin").count(), 0);
  assert.ok(!(await page.evaluate(() => window.ternHarness.calls.some((call) => call.url.includes("/plugin")))));
  await context.close();
});

test("rika!'s Tern panes: run a line, show, capture, open the note, add a pane", async () => {
  const { page, view, problems, context } = await harness("panes");
  const posted = (url) => page.evaluate((target) => window.ternHarness.calls
    .filter((call) => call.url === target && call.method === "POST")
    .map((call) => ({ body: call.body, guarded: call.headers["X-Kitty-Request"] === "1" })), url);
  const tern = view.getByRole("region", { name: "Tern panes" });
  const panes = tern.getByRole("list", { name: "Panes" });
  await panes.waitFor();
  assert.match(await panes.getByRole("listitem").filter({ hasText: "cargo test" }).innerText(), /Working/);
  assert.match(await panes.getByRole("listitem").filter({ hasText: "make check" }).innerText(), /Exited 3/);

  // The focused pane is the default target; an exited pane cannot take a command.
  const target = tern.getByRole("combobox", { name: "Pane" });
  assert.equal(await target.innerText(), "cargo test");
  const command = tern.getByRole("textbox", { name: "Command" });
  await command.fill("echo kitty-$((6*7))");
  await command.press("Enter");
  await panes.getByRole("listitem").filter({ hasText: "echo kitty-$((6*7))" }).waitFor();
  assert.deepEqual(await posted("/api/terminal/tern/run"), [{ body: { block: 4, text: "echo kitty-$((6*7))" }, guarded: true }]);
  assert.equal(await command.inputValue(), "");
  await target.click();
  await page.getByRole("option", { name: /make check/ }).click();
  await command.fill("ls");
  assert.equal(await tern.getByRole("button", { name: "Run" }).isDisabled(), true);

  // Anywhere on a pane's row shows it.
  await panes.getByRole("listitem").filter({ hasText: "make check" }).click();
  await tern.getByRole("status").filter({ hasText: "Showing make check in Tern." }).waitFor();
  assert.deepEqual(await posted("/api/terminal/tern/focus"), [{ body: { block: 5 }, guarded: true }]);
  // The page follows the status the action answered: a window is open now.
  assert.equal(await view.getByRole("status", { name: "Session" }).innerText(), "1 window open");

  await tern.getByRole("button", { name: "Capture echo kitty-$((6*7)) to a quick note" }).click();
  await tern.getByRole("status").filter({ hasText: "Saved to a quick note." }).waitFor();
  assert.deepEqual(await posted("/api/terminal/tern/capture"), [{ body: { block: 4 }, guarded: true }]);
  await tern.getByRole("button", { name: "Open note" }).click();
  assert.deepEqual((await page.evaluate(() => window.ternHarness.opened)).map((item) => item.url), ["/#quick-note/7"]);

  await tern.getByRole("button", { name: "New pane" }).click();
  await panes.getByRole("listitem").nth(2).waitFor();
  assert.deepEqual(await posted("/api/terminal/tern/new"), [{ body: {}, guarded: true }]);
  // The new pane becomes the Run target.
  assert.equal(await target.innerText(), "bash");
  await noTerminal(view);
  assert.deepEqual(problems, []);
  await context.close();
});

test("a refused Tern command is reported where it was typed", async () => {
  const { page, view, problems, context } = await harness("panes");
  await page.evaluate(() => { window.ternHarness.paneErrors["/api/terminal/tern/run"] = "A command for Tern is one line of at most 4096 characters, without control characters"; });
  const tern = view.getByRole("region", { name: "Tern panes" });
  const command = tern.getByRole("textbox", { name: "Command" });
  await command.fill("echo hi");
  await tern.getByRole("button", { name: "Run" }).click();
  await tern.getByRole("alert").filter({ hasText: "one line of at most 4096 characters" }).waitFor();
  assert.equal(await command.inputValue(), "echo hi");
  assert.deepEqual(problems, []);
  await context.close();
});
