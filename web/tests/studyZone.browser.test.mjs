// Study's day is this device's. The server's clock is the real one, so the tests stand wherever the date now differs
// from UTC, the zone a new workspace starts with.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, startApp } from "./app.mjs";

const zone = new Date().getUTCHours() < 11 ? "Pacific/Pago_Pago" : "Pacific/Kiritimati";
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date());
let app;
before(async () => {
  app = await startApp();
  await app.kitty.request("/study/subjects", { name: "CHEM 117", color: "#d05080" });
});
after(() => app?.stop());
const settings = async () => (await app.kitty.request("/study/timer")).settings;
beforeEach(async () => {
  const { timer, settings } = await app.kitty.request("/study/timer");
  if (timer.status !== "idle") await app.kitty.request("/study/timer", { action: "stop", revision: timer.revision, request_id: crypto.randomUUID() });
  if (settings.timezone !== "UTC") await app.kitty.request("/study/settings", { ...settings, timezone: "UTC" });
});
/** Every day the page called today, from its first drawing on. */
const watch = (context) => context.addInitScript(() => {
  window.days = [];
  new MutationObserver(() => {
    const day = document.querySelector(".chart .today")?.getAttribute("aria-label");
    if (day && window.days.at(-1) !== day) window.days.push(day);
  }).observe(document, { childList: true, subtree: true, attributes: true });
});
const label = () => new Date(`${today()}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

test("Study opens on the device's day, never on another, and keeps its zone", async () => {
  assert.notEqual(today(), new Date().toISOString().slice(0, 10));
  const { page, context } = await app.open("study", { viewport: DESKTOP, timezoneId: zone, setup: watch });
  await page.locator(".chart .today").waitFor();
  assert.equal((await settings()).timezone, zone);
  const days = await page.evaluate(() => window.days);
  assert.deepEqual(days.map((day) => day.split(":")[0]), [label()]);
  await context.close();
});

test("a zone that cannot be saved is tried once and the day is still right", async () => {
  let tries = 0;
  const { page, context } = await app.open("study", { viewport: DESKTOP, timezoneId: zone, setup: (context) =>
    context.route("**/api/study/settings", (route) => { tries += 1; return route.fulfill({ status: 500, json: { error: "no" } }); }) });
  const day = page.locator(".chart .today");
  await day.waitFor();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("kitty-study-changed")));
  await page.waitForTimeout(2500);
  assert.equal(tries, 1);
  assert.ok((await day.getAttribute("aria-label")).startsWith(label()));
  await context.close();
});

test("a focus started from home before Study was opened carries the device's zone", async () => {
  const { page, context } = await app.open("today", { viewport: DESKTOP, timezoneId: zone });
  // The sidebar's own next step is called this too until its day has loaded.
  await page.locator("#main-content").getByRole("button", { name: "Start focus", exact: true }).click();
  for (let tries = 0; (await app.kitty.request("/study/timer")).timer.status !== "running"; tries += 1) {
    assert.ok(tries < 50, "the focus did not start");
    await page.waitForTimeout(100);
  }
  assert.equal((await app.kitty.request("/study")).timer.timezone, zone);
  assert.equal((await settings()).timezone, zone);
  await context.close();
});
