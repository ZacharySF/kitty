// Tern view states (docs/terminal-dock-design.md, Tern) in a real browser against a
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
  server = await createServer({ root, logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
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
/** A status panel, never a fake terminal: no canvas, frame or xterm in the view. */
async function noTerminal(view) {
  assert.equal(await view.locator("canvas, iframe, .xterm, [data-kitty-terminal]").count(), 0);
}

test("without Tern installed: an install pointer, no Open action and nothing started", async () => {
  const { page, view, problems, context } = await harness("absent");
  await view.getByText("Tern is not installed").waitFor();
  const link = view.getByRole("link", { name: /stencil\.so\/tern/ });
  assert.equal(await link.getAttribute("href"), "https://stencil.so/tern");
  assert.equal(await view.getByRole("button", { name: "Open in Tern" }).count(), 0);
  assert.ok(await view.getByText(/herdr stays rika!'s built-in terminal/).isVisible());
  await view.getByRole("button", { name: "Check again" }).click();
  await page.waitForFunction(() => window.ternHarness.calls.filter((call) => call.method === "GET").length >= 2);
  assert.deepEqual(await posts(page), []);
  await noTerminal(view);
  assert.deepEqual(problems, []);
  await context.close();
});

test("installed but stopped: one state line, no prose, and Open in Tern shows rika!'s panes", async () => {
  const { page, view, problems, context } = await harness("stopped");
  const facts = view.getByRole("status", { name: "Tern state" });
  await facts.waitFor();
  assert.equal((await facts.innerText()).replace(/\s+/g, " ").trim(),
    "Tern 0.9.8 · On PATH /home/user/.local/bin/tern · Session not running · No Tern window open Start session");
  // No lede, no WebGPU explanation, no boxed session card.
  assert.equal(await view.getByText(/Stencil's native terminal/).count(), 0);
  assert.equal(await view.getByText(/WebGPU/).count(), 0);
  assert.equal(await view.getByText(/rika!'s Tern session is not running/).count(), 0);
  assert.equal(await view.locator("dl, dt").count(), 0);
  await page.evaluate(() => window.ternHarness.reply("/api/terminal/tern/open", "running"));
  await view.getByRole("button", { name: "Open in Tern" }).click();
  const panes = view.getByRole("list", { name: "Tern panes" });
  await panes.waitFor();
  const [open] = await posts(page);
  assert.equal(open.url, "/api/terminal/tern/open");
  assert.deepEqual(open.body, {});
  assert.equal(open.headers["X-Kitty-Request"], "1");
  assert.match(await panes.getByRole("listitem").filter({ hasText: "cargo test" }).innerText(), /working/i);
  assert.match(await panes.getByRole("listitem").filter({ hasText: "notes" }).innerText(), /idle/i);
  // One list of panes, not a second sessions table repeating it.
  assert.equal(await view.getByRole("list", { name: "rika!'s Tern sessions" }).count(), 0);
  assert.match(await facts.innerText(), /Session running · 1 Tern window open/);
  assert.ok(await view.getByText("TERN_DAEMON_SOCKET=/run/user/1000/kitty/tern-0123456789ab/daemon.sock tern ls").isVisible());
  assert.equal(await view.getByRole("button", { name: "Start session" }).count(), 0);
  await noTerminal(view);
  assert.deepEqual(problems, []);
  await context.close();
});

test("installed but stopped: the session can start without a window", async () => {
  const { page, view, context } = await harness("stopped");
  await page.evaluate(() => window.ternHarness.reply("/api/terminal/tern/start", { ...window.ternHarness.STATES.running, windows: 0 }));
  await view.getByRole("button", { name: "Start session" }).click();
  await view.getByRole("list", { name: "Tern panes" }).waitFor();
  assert.deepEqual((await posts(page)).map((call) => call.url), ["/api/terminal/tern/start"]);
  assert.ok(await view.getByText("No Tern window open").isVisible());
  await context.close();
});

test("a broken path in settings is explained, with the install pointer and a way to fix it", async () => {
  const { page, view, problems, context } = await harness("broken");
  const alert = view.getByRole("alert");
  await alert.waitFor();
  assert.match(await alert.textContent(), /not an executable file: \/opt\/tern\/tern/);
  assert.equal(await view.getByRole("link", { name: /stencil\.so\/tern/ }).getAttribute("href"), "https://stencil.so/tern");
  assert.equal(await view.getByRole("button", { name: "Open in Tern" }).count(), 0);
  const field = view.getByLabel("Tern executable path");
  assert.equal(await field.inputValue(), "/opt/tern/tern");
  await page.evaluate(() => window.ternHarness.reply("/api/terminal/tern/settings", { ...window.ternHarness.STATES.stopped, source: "settings", override: "/opt/tern/bin/tern", path: "/opt/tern/bin/tern" }));
  await field.fill("/opt/tern/bin/tern");
  await view.getByRole("button", { name: "Save path" }).click();
  await view.getByText("Tern 0.9.8").waitFor();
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
  await view.getByRole("button", { name: "Open in Tern" }).click();
  const alert = view.getByRole("alert");
  await alert.waitFor();
  assert.match(await alert.textContent(), /did not start/);
  await noTerminal(view);
  await context.close();
});

test("the rika! plugin for Tern installs and removes from the Tern view", async () => {
  const { page, view, context } = await harness("stopped");
  const state = view.locator("[data-plugin-state]");
  await view.locator('[data-plugin-state="install"]').waitFor();
  assert.equal((await state.innerText()).trim(), "Not installed in Tern");
  assert.equal(await view.getByText(/Adds commands to your own Tern/).count(), 0);
  const install = view.getByRole("button", { name: "Install" });
  assert.match(await install.getAttribute("title"), /pair/);
  await install.click();
  await view.locator('[data-plugin-state="installed"]').waitFor();
  assert.equal((await state.innerText()).trim(), "Installed (0.1.0) · Tern reports: ready");
  await view.getByRole("button", { name: "Remove" }).click();
  await view.locator('[data-plugin-state="install"]').waitFor();
  assert.deepEqual((await posts(page)).map((call) => call.url),
    ["/api/terminal/tern/plugin/install", "/api/terminal/tern/plugin/remove"]);
  await context.close();
});

test("without Tern there is no plugin panel and nothing asks Tern", async () => {
  const { page, view, context } = await harness("absent");
  await view.getByText("Tern is not installed").waitFor();
  assert.equal(await view.getByText("rika! plugin").count(), 0);
  assert.ok(!(await page.evaluate(() => window.ternHarness.calls.some((call) => call.url.includes("/plugin")))));
  await context.close();
});

test("rika!'s Tern panes in the Tern view: run a line, focus, capture, open the note, add a pane", async () => {
  const { page, view, problems, context } = await harness("panes");
  const posted = (url) => page.evaluate((target) => window.ternHarness.calls
    .filter((call) => call.url === target && call.method === "POST")
    .map((call) => ({ body: call.body, guarded: call.headers["X-Kitty-Request"] === "1" })), url);
  const tern = view.getByRole("region", { name: "Tern panes" });
  const panes = tern.getByRole("list", { name: "Tern panes" });
  await panes.waitFor();
  assert.match(await panes.getByRole("listitem").filter({ hasText: "cargo test" }).innerText(), /working/i);
  assert.match(await panes.getByRole("listitem").filter({ hasText: "make check" }).innerText(), /exited 3/i);
  assert.match(await tern.getByRole("list", { name: "Recent Tern activity" }).innerText(), /pane 5 exited 3/i);

  // The focused pane is the default target; an exited pane cannot take a command.
  const target = tern.getByRole("combobox", { name: "Tern pane" });
  assert.equal(await target.inputValue(), "4");
  const command = tern.getByRole("textbox", { name: "Command line for the Tern pane" });
  await command.fill("echo kitty-$((6*7))");
  await tern.getByRole("button", { name: "Run" }).click();
  await panes.getByRole("listitem").filter({ hasText: "echo kitty-$((6*7))" }).waitFor();
  assert.deepEqual(await posted("/api/terminal/tern/run"), [{ body: { block: 4, text: "echo kitty-$((6*7))" }, guarded: true }]);
  assert.equal(await command.inputValue(), "");
  await target.selectOption("5");
  await command.fill("ls");
  assert.equal(await tern.getByRole("button", { name: "Run" }).isDisabled(), true);

  await tern.getByRole("button", { name: "Focus make check in Tern" }).click();
  await tern.getByRole("status").filter({ hasText: "Showing make check in rika!'s Tern window." }).waitFor();
  assert.deepEqual(await posted("/api/terminal/tern/focus"), [{ body: { block: 5 }, guarded: true }]);
  // The view follows the status the action answered: a window is open now.
  assert.ok(await view.getByText("1 Tern window open").isVisible());

  await tern.getByRole("button", { name: "Capture echo kitty-$((6*7)) to a quick note" }).click();
  await tern.getByRole("status").filter({ hasText: "Saved to quick note #7." }).waitFor();
  assert.deepEqual(await posted("/api/terminal/tern/capture"), [{ body: { block: 4 }, guarded: true }]);
  await tern.getByRole("button", { name: "Open note" }).click();
  assert.deepEqual((await page.evaluate(() => window.ternHarness.opened)).map((item) => item.url), ["/#quick-note/7"]);

  await tern.getByRole("button", { name: "New pane" }).click();
  await panes.getByRole("listitem").nth(2).waitFor();
  assert.deepEqual(await posted("/api/terminal/tern/new"), [{ body: {}, guarded: true }]);
  // The new pane becomes the Run target.
  assert.equal(await target.inputValue(), "6");
  await noTerminal(view);
  assert.deepEqual(problems, []);
  await context.close();
});

test("a refused Tern command is reported where it was typed", async () => {
  const { page, view, problems, context } = await harness("panes");
  await page.evaluate(() => { window.ternHarness.paneErrors["/api/terminal/tern/run"] = "A command for Tern is one line of at most 4096 characters, without control characters"; });
  const tern = view.getByRole("region", { name: "Tern panes" });
  await tern.getByRole("textbox", { name: "Command line for the Tern pane" }).fill("echo hi");
  await tern.getByRole("button", { name: "Run" }).click();
  await tern.getByRole("alert").filter({ hasText: "one line of at most 4096 characters" }).waitFor();
  assert.equal(await tern.getByRole("textbox", { name: "Command line for the Tern pane" }).inputValue(), "echo hi");
  assert.deepEqual(problems, []);
  await context.close();
});
