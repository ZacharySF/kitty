// Settings → Devices (platform design Q16) in a real browser against a stand-in /api/devices
// (tests/devicesHarness.js); no sync listener is involved.
// Run with Node >=22 and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/devices.browser.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { doIt, says, turn, writeOver } from "./settingsWords.mjs";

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

/** `quiet`: no nearby device is showing a code. */
async function harness({ quiet = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("tests/devices-harness.html", base).href, { timeout: 90000 });
  await page.getByLabel("Device name").waitFor({ timeout: 60000 });
  if (quiet) {
    await page.evaluate(() => { window.devicesHarness.state.discovered = []; });
    await page.getByLabel("Code shown on Synthetic laptop").waitFor({ state: "detached" });
  }
  return { page, context, problems };
}
const posts = (page) => page.evaluate(() => window.devicesHarness.posts());
const row = (page, name) => page.locator("li[data-device]").filter({ hasText: name });
/** A paired device's details sit in the tooltip on its name. */
const detail = (page, name, text) => row(page, name).locator(`.set-row[title*="${text}"]`).waitFor();
test("this device and a paired device are described, renamed and paused", async () => {
  const { page, context, problems } = await harness();
  const panel = page.getByRole("region", { name: "Devices" });
  await page.getByRole("button", { name: "more", exact: true }).click();
  await page.getByText("3f2a 9c01 77be 0d4e").waitFor();
  await page.getByText("192.0.2.10:47800").waitFor();
  const phone = row(page, "Synthetic phone");
  await phone.getByText("synced 5 minutes ago").waitFor();
  await phone.getByText("3 changes from this device not received yet.").waitFor();
  await detail(page, "Synthetic phone", "Found at 192.0.2.13:47800");

  await writeOver(panel.getByLabel("Device name"), "  Synthetic workstation ");
  await says(panel.getByLabel("Device name"), "Synthetic workstation");

  const sync = panel.getByLabel("Sync notes");
  await turn(sync);
  await phone.getByText("paused", { exact: true }).waitFor();
  await says(sync, "off");
  assert.equal(await page.getByRole("button", { name: "Sync Synthetic phone now" }).isDisabled(), true);
  await turn(sync);
  await phone.getByText("synced 5 minutes ago").waitFor();

  assert.deepEqual(await posts(page), [
    ["/api/devices/name", { name: "Synthetic workstation" }],
    ["/api/devices/pause", { paused: true }],
    ["/api/devices/pause", { paused: false }],
  ]);
  const headers = await page.evaluate(() => window.devicesHarness.calls.find((call) => call.method === "POST").headers);
  assert.equal(headers["X-Kitty-Request"], "1");
  assert.deepEqual(problems, []);
  await context.close();
});

test("showing a code counts down and reports the device that paired", async () => {
  const { page, context, problems } = await harness({ quiet: true });
  await page.getByRole("button", { name: "Show a code", exact: true }).click();
  const code = page.getByLabel("Pairing code QRS-TUV");
  await code.waitFor();
  assert.equal(await code.textContent(), "QRS-TUV");
  await page.getByText(/fingerprint must read 3f2a 9c01 77be 0d4e/).waitFor();
  await page.getByText(/expires in [45]:\d\d, 3 tries left/).waitFor();
  await page.evaluate(() => { window.devicesHarness.state.pairing.paired = { device_id: "dev-e", name: "Synthetic netbook" }; });
  await page.getByText("Paired with Synthetic netbook").waitFor();
  await page.getByRole("button", { name: "done" }).click();
  await page.getByRole("button", { name: "Show a code", exact: true }).waitFor();

  await page.getByRole("button", { name: "Show a code", exact: true }).click();
  await page.getByRole("button", { name: "Cancel pairing code" }).click();
  await code.waitFor({ state: "detached" });
  assert.deepEqual((await posts(page)).map(([url]) => url),
    ["/api/devices/pair/show", "/api/devices/pair/cancel", "/api/devices/pair/show", "/api/devices/pair/cancel"]);
  assert.deepEqual(problems, []);
  await context.close();
});

test("entering a code pairs with a nearby device and shows a refusal", async () => {
  const { page, context, problems } = await harness();
  const nearby = page.getByRole("list", { name: "Devices showing a code" });
  await nearby.getByLabel("Code shown on Synthetic laptop").waitFor();
  assert.equal(await nearby.getByRole("textbox").count(), 1);

  await writeOver(page.getByLabel("Device address"), "laptop.tailnet.ts.net");
  const code = page.getByLabel("Code shown on the other device");
  await page.waitForFunction(() => document.activeElement.getAttribute("aria-label") === "Code shown on the other device");
  // Half a code is none yet.
  await page.keyboard.type("qrs tu");
  await page.keyboard.press("Enter");
  assert.equal(await code.getAttribute("aria-invalid"), "true");
  await page.evaluate(() => { window.devicesHarness.errors["/api/devices/pair/enter"] = [400, "Wrong code or the code expired"]; });
  await page.keyboard.type("v");
  await page.keyboard.press("Enter");
  await page.getByRole("alert").filter({ hasText: "Wrong code or the code expired" }).waitFor();

  await writeOver(nearby.getByLabel("Code shown on Synthetic laptop"), "qrstuv");
  await page.getByText("Paired with Synthetic laptop.").waitFor();
  await row(page, "Synthetic laptop").getByText("syncing…").waitFor();
  assert.deepEqual(await posts(page), [
    ["/api/devices/pair/enter", { code: "QRS-TUV", address: "laptop.tailnet.ts.net" }],
    ["/api/devices/pair/enter", { code: "QRS-TUV", address: "192.0.2.11:47800" }],
  ]);
  assert.deepEqual(problems, []);
  await context.close();
});

test("a paired device syncs, takes an address and unpairs at the second press", async () => {
  const { page, context, problems } = await harness();
  const phone = row(page, "Synthetic phone");
  await page.getByRole("button", { name: "Sync Synthetic phone now" }).click();
  await phone.getByText("syncing…").waitFor();

  const address = page.getByLabel("Address for Synthetic phone");
  await says(address, "found by itself");
  await writeOver(address, " phone.tailnet.ts.net ");
  await detail(page, "Synthetic phone", "Address phone.tailnet.ts.net (set by you)");
  await address.click();
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Enter");
  await detail(page, "Synthetic phone", "Found at 192.0.2.13:47800");

  const unpair = page.getByRole("button", { name: "Unpair Synthetic phone" });
  await unpair.click();
  await phone.getByText("Notes stay on both. To sync again they pair anew.").waitFor();
  await page.keyboard.press("Escape");
  await doIt(unpair);
  await phone.waitFor({ state: "detached" });
  assert.deepEqual(await posts(page), [
    ["/api/devices/sync", { device_id: "dev-b" }],
    ["/api/devices/address", { device_id: "dev-b", address: "phone.tailnet.ts.net" }],
    ["/api/devices/address", { device_id: "dev-b", address: null }],
    ["/api/devices/unpair", { device_id: "dev-b" }],
  ]);
  assert.deepEqual(problems, []);
  await context.close();
});
