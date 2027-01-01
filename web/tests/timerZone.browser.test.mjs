// The timer's day is this device's. The server's clock is the real one, so the tests stand wherever the date now differs
// from UTC, the zone a new workspace starts with.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, reachBar, startApp } from "./app.mjs";

const zone = new Date().getUTCHours() < 11 ? "Pacific/Pago_Pago" : "Pacific/Kiritimati";
let app;
before(async () => { app = await startApp(); });
after(() => app?.stop());
const settings = async () => (await app.kitty.request("/study/timer")).settings;
beforeEach(async () => {
  const { timer, settings } = await app.kitty.request("/study/timer");
  if (timer.status !== "idle") await app.kitty.request("/study/timer", { action: "stop", revision: timer.revision, request_id: crypto.randomUUID() });
  if (settings.timezone !== "UTC") await app.kitty.request("/study/settings", { ...settings, timezone: "UTC" });
});

test("a zone that cannot be saved is tried once, and a focus names it itself", async () => {
  let tries = 0;
  const { page, context } = await app.open("goals", { viewport: DESKTOP, timezoneId: zone, setup: (context) =>
    context.route("**/api/study/settings", (route) => { tries += 1; return route.fulfill({ status: 500, json: { error: "no" } }); }) });
  await reachBar(page);
  await page.getByRole("button", { name: "What's next" }).click();
  const started = page.waitForRequest((request) => request.url().endsWith("/api/study/timer") && request.method() === "POST");
  await page.locator(".next-list").getByRole("button", { name: "Start focus" }).click();
  assert.equal((await started).postDataJSON().timezone, zone);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("kitty-study-changed")));
  await page.waitForTimeout(2500);
  assert.equal(tries, 1);
  await context.close();
});

test("a focus started from Home carries the device's zone, which the workspace keeps", async () => {
  const { page, context } = await app.open("today", { viewport: DESKTOP, timezoneId: zone });
  await page.getByRole("textbox", { name: "Find, write down, plan or ask" }).fill("focus");
  await page.locator(".drawn button").getByText("25 min").waitFor();
  await page.keyboard.press("Enter");
  for (let tries = 0; (await app.kitty.request("/study/timer")).timer.status !== "running"; tries += 1) {
    assert.ok(tries < 50, "the focus did not start");
    await page.waitForTimeout(100);
  }
  assert.equal((await app.kitty.request("/study/timer")).timer.timezone, zone);
  assert.equal((await settings()).timezone, zone);
  await context.close();
});
