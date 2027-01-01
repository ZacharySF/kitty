// Settings: ten short pages beside a list of them, all in words that are written over, in the real app over the disposable synthetic workspace.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, PHONE, prefIs, startApp } from "./app.mjs";
import { doIt, says, turn, writeOver } from "./settingsWords.mjs";

const PAGES = ["Look", "Modules", "Notifications", "Rika", "Accounts", "Keys", "Devices and apps", "Agents", "Backup", "Advanced"];
let app;
let open;
before(async () => {
  app = await startApp();
  open = app.open;
});
after(() => app?.stop());

const index = (page) => page.getByRole("navigation", { name: "Settings pages" });
const current = async (page) => (await index(page).locator('[aria-current="page"]').textContent()).trim();
const group = (page, name) => page.getByRole("region", { name, exact: true });
/** One of Settings' words by its name. */
const word = (page, name) => page.getByLabel(name, { exact: true });
const shows = (page, slug) => page.locator(`[data-settings-page="${slug}"]`).waitFor();
/** Answers `path` from `json` (or `json(body)` for a POST) and returns the POST bodies. */
async function serve(context, path, json) {
  const posts = [];
  await context.route(`**/api${path}`, (route) => {
    const body = route.request().postDataJSON();
    if (body) posts.push(body);
    return route.fulfill({ json: typeof json === "function" ? json(body) : json });
  });
  return posts;
}

describe("the pages", () => {
  test("ten of them, one at a time; a link, the keyboard and Back each open the right one", async () => {
    const { page, problems, context } = await open("settings");
    await index(page).waitFor();
    assert.deepEqual((await index(page).getByRole("link").allTextContents()).map((text) => text.trim()), PAGES);
    assert.equal(await current(page), "Look");
    await index(page).getByRole("link", { name: "Modules" }).click();
    await shows(page, "modules");
    assert.equal(await page.evaluate(() => location.hash), "#settings/modules");
    assert.equal(await page.locator("[data-settings-page]").count(), 1);
    await index(page).getByRole("link", { name: "Backup" }).focus();
    await page.keyboard.press("Enter");
    await shows(page, "backup");
    await page.goBack();
    await shows(page, "modules");
    await page.goBack();
    await shows(page, "look");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("links to pages that moved still open where their settings are now", async () => {
    const { page, problems, context } = await open("settings/quiet-hours");
    await shows(page, "notifications");
    for (const [old, now] of [["appearance", "look"], ["account", "accounts"], ["apply-accounts", "accounts"], ["connected-apps", "devices"],
      ["rika-routing", "rika"], ["rika-email", "rika"], ["desktop", "advanced"], ["build", "advanced"], ["tags", "advanced"]]) {
      await page.evaluate((slug) => { location.hash = `#settings/${slug}`; }, old);
      await shows(page, now);
    }
    assert.deepEqual(problems, []);
    await context.close();
  });

  for (const [name, viewport] of [["a desktop window", DESKTOP], ["a phone", PHONE]])
    test(`in ${name} nothing scrolls sideways and the app is called rika!`, async () => {
      const { page, problems, context } = await open("settings", { viewport });
      await index(page).waitFor();
      for (const name of PAGES) {
        await index(page).getByRole("link", { name, exact: true }).click();
        await page.waitForFunction((name) => document.querySelector('nav[aria-label="Settings pages"] [aria-current]')?.textContent.trim() === name, name);
        await page.locator("[data-settings-page] .set-row").first().waitFor();
        await page.waitForTimeout(400);
        const found = await page.locator("[data-settings-page]").evaluate((body) => ({
          wide: body.scrollWidth > body.clientWidth,
          kitty: /\bkitty\b/.test(body.innerText),
        }));
        assert.deepEqual(found, { wide: false, kitty: false }, name);
        // The page's name is in reach in the list even where the list scrolls.
        const [item, list] = [await index(page).locator("[aria-current]").boundingBox(), await index(page).boundingBox()];
        assert.ok(item.x >= list.x - 1 && item.x + item.width <= list.x + list.width + 1, `${name} is scrolled out of the list`);
      }
      assert.deepEqual(problems, []);
      await context.close();
    });
});

describe("what they do", () => {
  test("by the keyboard alone: a word is written over, left, taken and taken back", async () => {
    const { page, problems, context, prefs } = await open("settings/look", { build: { ui: { appearance: { density: "compact", motion: "full" } } } });
    const letters = word(page, "Letters"), motion = word(page, "Motion");
    await letters.waitFor();
    assert.equal(await letters.getAttribute("role"), "combobox");
    assert.equal(await letters.evaluate((field) => document.getElementById(field.getAttribute("aria-describedby")).textContent), "standard or larger");
    // The arrows go from word to word; Enter begins, and the other value is offered.
    await word(page, "Theme").focus();
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Letters");
    const size = () => letters.evaluate((field) => parseFloat(getComputedStyle(field).fontSize));
    const before = await size();
    await page.keyboard.press("Enter");
    await page.locator(".word.marked").getByText("standard larger").waitFor();
    await page.keyboard.press("Enter");
    await says(letters, "larger");
    await prefIs(() => prefs.ui?.appearance?.density, "comfortable", "the letters are not saved");
    await page.waitForFunction((before) => parseFloat(getComputedStyle(document.activeElement).fontSize) > before * 1.1, before);
    // As few letters as make it clear; Escape leaves it as it was.
    await page.keyboard.press("ArrowDown");
    await page.keyboard.type("li");
    await page.locator(".word.marked").getByText("lively").waitFor();
    await page.keyboard.press("Escape");
    await says(motion, "calm");
    // What fits nothing changes nothing, and Enter offers the nearest.
    await page.keyboard.type("xalm");
    await page.keyboard.press("Enter");
    await page.locator(".word.marked").getByText("calm calm").waitFor();
    await page.keyboard.press("Escape");
    await page.keyboard.type("off");
    await page.keyboard.press("Tab");
    await prefIs(() => prefs.ui.appearance.motion, "reduced", "leaving the word did not take it");
    // The last change first.
    await page.keyboard.press("Control+z");
    await prefIs(() => prefs.ui.appearance.motion, "full", "Ctrl Z did not take the motion back");
    await page.keyboard.press("Control+z");
    await says(letters, "standard");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Look: a theme is found by its letters and applies at once; under more, which ones Ctrl Y goes through", async () => {
    const { page, problems, context, prefs } = await open("settings/look", { setup: (context) => serve(context, "/packs", { version: "1", index: {}, packs: [] }) });
    await turn(word(page, "Theme ornaments"));
    await prefIs(() => prefs.ui?.appearance?.motif, false, "the ornaments are not saved");
    await writeOver(word(page, "Theme"), "nor");
    await page.waitForFunction(() => document.documentElement.dataset.theme === "nord");
    await prefIs(() => prefs.ui.themes.installed.includes("nord"), true, "a theme that is worn is not kept");
    await page.getByRole("button", { name: "more", exact: true }).click();
    const nord = word(page, "Nord");
    await says(nord, "on");
    await turn(nord);
    await prefIs(() => prefs.ui.themes.installed.includes("nord"), false, "the theme is still kept");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Devices and apps: an app of a kind rika! no longer works with says so, and Revoke removes it", async () => {
    const app = (id, name, kind, origin) => ({ id: id.repeat(32), name, kind, origin, scopes: ["capture"], created_at: "2026-11-02T10:00:00+00:00", last_used_at: null });
    let clients = [app("a", "Old plugin", "tern-plugin", null), app("b", "Firefox", "browser-extension", "moz-extension://synthetic")];
    const { page, problems, context } = await open("settings/devices", {
      setup: (context) => context.route(/\/api\/clients(\/revoke)?$/, (route) => {
        if (route.request().method() === "POST") clients = clients.filter((client) => client.id !== route.request().postDataJSON().id);
        return route.fulfill({ json: { clients, requests: [], address: null } });
      }),
    });
    const rows = group(page, "Apps").getByRole("listitem");
    await rows.nth(1).waitFor();
    assert.match(await rows.nth(0).innerText(), /^Old plugin no longer supported, revoke$/);
    assert.match(await rows.nth(1).innerText(), /^Firefox can capture notes and page snapshots, revoke$/);
    const revoke = page.getByRole("button", { name: "Revoke Old plugin" });
    await revoke.click();
    await rows.nth(0).getByText("It loses access at once and has to pair again.").waitFor();
    assert.equal(await rows.count(), 2, "one press revoked it");
    await revoke.press("Enter");
    await page.getByText("Old plugin").waitFor({ state: "detached" });
    assert.equal(await rows.count(), 1);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Modules: on or off, each saved at once, one after the other", async () => {
    let configured = ["workspace", "math", "brain"];
    const module = (id, label) => ({ id, label, description: label, packs: [] });
    const state = () => ({ available: [module("workspace", "Workspace"), module("math", "Math"), module("brain", "Brain")], configured, enabled: ["workspace", "math", "brain"],
      restart_required: configured.length !== 3, external: { installed: [] } });
    let posts;
    const { page, problems, context } = await open("settings/modules", { setup: async (context) => {
      await serve(context, "/packs", { version: "1", index: {}, packs: [] });
      posts = await serve(context, "/modules", (body) => { if (body) configured = body.enabled; return state(); });
    } });
    const modules = group(page, "Modules");
    // The second is pressed while the first may still be on its way.
    await turn(word(modules, "Math"));
    await turn(word(modules, "Brain"));
    await modules.getByRole("status").filter({ hasText: "Restart rika! to finish" }).waitFor();
    for (let tries = 0; posts.length < 2; tries += 1) { assert.ok(tries < 100, "a change was lost"); await page.waitForTimeout(50); }
    assert.deepEqual(posts.map((post) => post.enabled), [["workspace", "brain"], ["workspace"]]);
    await says(word(modules, "Math"), "off");
    await says(word(modules, "Workspace"), "on");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Notifications: quiet hours are written as people say them; what is no time changes nothing", async () => {
    const { page, problems, context, prefs } = await open("settings/notifications", { build: { ui: { notifications: { quiet: { enabled: false, from: 1320, to: 450, let_calendar: true, digest: true } } } } });
    const quiet = word(page.locator('[data-settings-page]'), "Quiet hours").last();
    await quiet.waitFor();
    assert.equal(await word(page, "Quiet from").count(), 0);
    await turn(quiet);
    await writeOver(word(page, "Quiet from"), "11:15");
    await prefIs(() => prefs.ui?.notifications?.quiet, { enabled: true, from: 1395, to: 450, let_calendar: true, digest: true }, "the hours are not saved");
    await says(word(page, "Quiet from"), "11:15 pm");
    await writeOver(word(page, "Quiet until"), "soon");
    await page.keyboard.press("Escape");
    await says(word(page, "Quiet until"), "7:30 am");
    await turn(word(page, "Let calendar events through"));
    await prefIs(() => prefs.ui.notifications.quiet.let_calendar, false, "the calendar's word is not saved");
    await word(page, "Alerts outside the window").waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Rika: only what the chosen provider needs; what costs money is said while it is changed", async () => {
    const brain = { provider: "omp", models: { fast: "", standard: "", deep: "" }, model: "", thinking: "low", thinking_levels: ["low"], defaults: { fast: "a", standard: "b", deep: "c" }, omp_installed: false };
    const status = { configured: false, model: "", models: [{ id: "x/one", name: "One", prompt_price: "0.000001", completion_price: "0.000002" }], max_output_tokens: 2048, routing: "latency",
      daily_budget_usd: 1, spent_today: 0, revision: 4, rika_tiers: { fast: "", standard: "", deep: "" }, rika_tier_defaults: { fast: "f", standard: "s", deep: "d" } };
    let saved;
    let thinks;
    const { page, problems, context } = await open("settings/rika", { setup: async (context) => {
      thinks = await serve(context, "/rika/brain", (body) => Object.assign(brain, body));
      await serve(context, "/ai/status", status);
      await serve(context, "/rika/models", { provider: "omp", models: [], auto: [] });
      saved = await serve(context, "/ai/settings", (body) => ({ ...status, revision: 5, configured: true, daily_budget_usd: body.daily_budget_usd ?? 1 }));
    } });
    const model = group(page, "Model");
    await model.getByRole("alert").filter({ hasText: "omp is not installed" }).waitFor();
    assert.equal(await word(model, "OpenRouter key").count(), 0);
    const bills = model.getByText("OpenRouter bills every request up to the limit.");
    await word(model, "Thinks with").click();
    await bills.waitFor();
    await page.keyboard.press("Enter");
    const key = word(model, "OpenRouter key");
    await key.waitFor();
    assert.equal(thinks[0].provider, "openrouter");
    assert.equal(await bills.count(), 0, "the sentence stays after the change");
    await writeOver(key, "sk-synthetic-0001");
    await model.getByRole("button", { name: "Remove OpenRouter key" }).waitFor();
    assert.equal(await key.inputValue(), "", "the key stays on the page");
    await writeOver(word(model, "Daily limit"), "$2.5");
    await says(word(model, "Daily limit"), "2.50 dollars");
    for (let tries = 0; saved.length < 2; tries += 1) { assert.ok(tries < 100, "the limit was not sent"); await page.waitForTimeout(50); }
    assert.deepEqual(saved, [{ revision: 4, key: "sk-synthetic-0001", confirmed: true }, { revision: 5, daily_budget_usd: 2.5, confirmed: true }]);
    // Removing the key says what that does first.
    const remove = model.getByRole("button", { name: "Remove OpenRouter key" });
    await remove.click();
    await model.getByText("Rika can't answer with OpenRouter until you add one again.").waitFor();
    await page.keyboard.press("Escape");
    assert.equal(saved.length, 2);
    await doIt(remove);
    for (let tries = 0; saved.length < 3; tries += 1) { assert.ok(tries < 100, "the key was not removed"); await page.waitForTimeout(50); }
    assert.deepEqual(saved[2], { revision: 5, remove_key: true, confirmed: true });
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Rika: the demo's drafts open to the reply, and a learned shortcut can be forgotten", async () => {
    const { page, problems, context } = await open("settings/rika");
    const email = group(page, "Email");
    const maya = email.getByRole("listitem", { name: /Re: Onsite interview: pick a time/ });
    await maya.getByRole("button", { name: /Maya Chen/ }).click();
    await maya.getByRole("textbox").waitFor();
    assert.equal(await maya.getByRole("button", { name: "send", exact: true }).count(), 1);
    await page.getByRole("button", { name: "more", exact: true }).click();
    const learned = group(page, "Learned shortcuts").getByRole("listitem").filter({ hasText: "Add card" }).first();
    assert.match(await learned.innerText(), /without a model, used \d+ times/);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Accounts: each service is a line with what can be done", async () => {
    const { page, problems, context } = await open("settings/accounts");
    const signedIn = group(page, "Signed in");
    await signedIn.locator('[data-provider="slack"]').getByRole("button", { name: "Set up Slack" }).click();
    await word(signedIn, "Slack client ID").waitFor();
    await signedIn.getByRole("button", { name: "Connect Google" }).waitFor();
    assert.equal(await signedIn.getByRole("link", { name: "setup guide" }).getAttribute("target"), "_blank");
    await group(page, "Job sites").getByRole("combobox", { name: "Workday" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Keys: a value is sent once and never shown; remove says what it does first", async () => {
    const key = { name: "GITHUB", label: "GitHub token", env: "GITHUB_TOKEN", custom: false, set: false, backend: null, in_file: false, error: null };
    const reply = () => ({ keys: [key], keyring: true, keyring_label: "Keyring", store: "keyring", account_passwords: { count: 0, in_file: 0 }, warnings: [] });
    let sets;
    let removes;
    const { page, problems, context } = await open("settings/keys", { setup: async (context) => {
      await serve(context, "/keys", reply);
      sets = await serve(context, "/keys/set", () => { Object.assign(key, { set: true, backend: "keyring" }); return reply(); });
      removes = await serve(context, "/keys/remove", () => { Object.assign(key, { set: false, backend: null }); return reply(); });
    } });
    const row = page.locator('[data-key="GITHUB"]');
    const token = word(row, "GitHub token");
    await token.click();
    await page.keyboard.type("ghp_synthetic");
    assert.ok(!(await row.innerText()).includes("ghp_"), "the key is shown while it is written");
    await page.keyboard.press("Enter");
    const remove = row.getByRole("button", { name: "Remove GitHub token" });
    await remove.waitFor();
    assert.match(await row.innerText(), /set/);
    assert.deepEqual(sets, [{ name: "GITHUB", value: "ghp_synthetic" }]);
    assert.ok(!(await page.content()).includes("ghp_synthetic"));
    await remove.click();
    await row.getByText("What uses it stops working until it is set again.").waitFor();
    await page.keyboard.press("Enter");
    await remove.waitFor({ state: "detached" });
    assert.deepEqual(removes, [{ name: "GITHUB" }]);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Agents: the demo's rules in words, its sessions, and the rules under more", async () => {
    const { page, problems, context } = await open("settings/agents");
    const may = group(page, "What agents may do").getByRole("listitem");
    await may.first().waitFor();
    assert.equal((await may.first().innerText()).trim(), "Notes read and write, codex read only");
    assert.match(await may.filter({ hasText: "Email" }).innerText(), /no access/);
    await group(page, "Sessions").getByRole("button", { name: "omp-3f2a91c4" }).click();
    const drawer = page.getByRole("dialog", { name: "omp-3f2a91c4" });
    await drawer.getByRole("list", { name: "Journal" }).waitFor();
    await drawer.getByRole("button", { name: "Close session" }).click();
    assert.equal(await page.getByRole("textbox", { name: "Rules (YAML)" }).count(), 0);
    await page.getByRole("button", { name: "more", exact: true }).click();
    const rules = group(page, "Rules");
    await rules.getByRole("textbox", { name: "Rules (YAML)" }).waitFor();
    await rules.getByRole("button", { name: "Simulate" }).click();
    await group(page, "Simulation").getByText("256 replayed, no decision changes").waitFor();
    assert.equal(await rules.getByRole("button", { name: "Apply", exact: true }).isDisabled(), true);
    assert.deepEqual(problems, []);
    await context.close();
  });
});
