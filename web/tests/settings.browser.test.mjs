// Settings: ten short pages beside a list of them, in the real app over the disposable synthetic workspace.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DESKTOP, PHONE, prefIs, startApp } from "./app.mjs";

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
    test(`in ${name} nothing scrolls sideways, controls end on one line and the app is called rika!`, async () => {
      const { page, problems, context } = await open("settings", { viewport });
      await index(page).waitFor();
      for (const name of PAGES) {
        await index(page).getByRole("link", { name, exact: true }).click();
        await page.waitForFunction((name) => document.querySelector('nav[aria-label="Settings pages"] [aria-current]')?.textContent.trim() === name, name);
        await page.locator("[data-settings-page] .set-row").first().waitFor();
        await page.waitForTimeout(400);
        const found = await page.locator("[data-settings-page]").evaluate((body) => ({
          wide: body.scrollWidth > body.clientWidth,
          // Every control group ends at its card's padding.
          ragged: [...body.querySelectorAll(".set-row > .set-end")].filter((end) => end.getClientRects().length).filter((end) => {
            const row = end.parentElement;
            return Math.abs(row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight) - end.getBoundingClientRect().right) > 1.5;
          }).map((end) => end.parentElement.textContent.trim().slice(0, 40)),
          kitty: /\bkitty\b/.test(body.innerText),
        }));
        assert.deepEqual(found, { wide: false, ragged: [], kitty: false }, name);
        // The page's name is in reach in the list even where the list scrolls.
        const [item, list] = [await index(page).locator("[aria-current]").boundingBox(), await index(page).boundingBox()];
        assert.ok(item.x >= list.x - 1 && item.x + item.width <= list.x + list.width + 1, `${name} is scrolled out of the list`);
      }
      assert.deepEqual(problems, []);
      await context.close();
    });
});

describe("what they do", () => {
  test("Look: a theme and the switches apply at once; Choose themes picks which are offered", async () => {
    const { page, problems, context, prefs } = await open("settings/look", { setup: (context) => serve(context, "/packs", { version: "1", index: {}, packs: [] }) });
    const offered = page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio");
    await offered.first().waitFor();
    const before = await offered.count();
    await page.getByRole("switch", { name: "Theme ornaments" }).click();
    await prefIs(() => prefs.ui?.appearance?.motif, false, "the ornaments switch is not saved");
    await page.getByRole("button", { name: "Choose themes" }).click();
    const kept = page.getByRole("group", { name: "Themes to keep" });
    const nord = kept.getByRole("checkbox", { name: "Nord" });
    const was = await nord.isChecked();
    await nord.click();
    await page.waitForFunction((was) => document.querySelector('input[name="look-kept"][value="nord"]').checked !== was, was);
    await page.getByRole("button", { name: "Done" }).click();
    assert.equal(await offered.count(), before + (was ? -1 : 1));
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
    assert.match(await rows.nth(0).innerText(), /^Old plugin\s+No longer supported\s+Revoke$/);
    assert.match(await rows.nth(1).innerText(), /^Firefox\s+Can capture notes and page snapshots\s+Revoke$/);
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "Revoke Old plugin" }).click();
    await page.getByText("Old plugin").waitFor({ state: "detached" });
    assert.equal(await rows.count(), 1);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Modules: one switch each; Save and Discard show only with a change", async () => {
    const { page, problems, context } = await open("settings/modules");
    const modules = group(page, "Modules");
    const math = modules.getByRole("switch", { name: "Math", exact: true });
    await math.waitFor();
    assert.equal(await modules.getByRole("button", { name: "Save" }).count(), 0);
    const before = await math.getAttribute("aria-checked");
    // The name turns the switch too.
    await modules.getByText("Math", { exact: true }).click();
    assert.notEqual(await math.getAttribute("aria-checked"), before);
    assert.equal(await modules.getByRole("button", { name: "Save" }).isEnabled(), true);
    // The choice survives a look at another page.
    await index(page).getByRole("link", { name: "Keys" }).click();
    await index(page).getByRole("link", { name: "Modules" }).click();
    assert.notEqual(await math.getAttribute("aria-checked"), before);
    await modules.getByRole("button", { name: "Discard" }).click();
    assert.equal(await math.getAttribute("aria-checked"), before);
    assert.equal(await modules.getByRole("button", { name: "Save" }).count(), 0);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Notifications: quiet hours are a switch and two times; a cleared time comes back", async () => {
    const { page, problems, context, prefs } = await open("settings/notifications", { build: { ui: { notifications: { quiet: { enabled: false, from: 1320, to: 450, let_calendar: true, digest: true } } } } });
    const quiet = page.getByRole("switch", { name: "Quiet hours" });
    await quiet.waitFor();
    assert.equal(await page.getByLabel("Quiet from").count(), 0);
    await quiet.click();
    await page.getByLabel("Quiet from").fill("23:15");
    await prefIs(() => prefs.ui?.notifications?.quiet, { enabled: true, from: 1395, to: 450, let_calendar: true, digest: true }, "the hours are not saved");
    await page.getByLabel("Quiet until").fill("");
    assert.equal(await page.getByLabel("Quiet until").inputValue(), "07:30");
    await page.getByRole("switch", { name: "Let calendar events through" }).click();
    await prefIs(() => prefs.ui.notifications.quiet.let_calendar, false, "the calendar switch is not saved");
    await page.getByRole("switch", { name: "System alerts" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Rika: only what the chosen provider needs; pressing Save is the approval", async () => {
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
    assert.equal(await model.getByLabel("Key", { exact: true }).count(), 0);
    await model.getByRole("button", { name: "OpenRouter" }).click();
    await model.getByLabel("Key", { exact: true }).waitFor();
    assert.equal(thinks[0].provider, "openrouter");
    assert.equal(await model.getByRole("button", { name: "Save" }).count(), 0, "Save shows with nothing to save");
    await model.getByLabel("Key", { exact: true }).fill("sk-synthetic-0001");
    await model.getByLabel("Daily limit").fill("2.5");
    await model.getByRole("button", { name: "Save" }).click();
    await model.getByRole("button", { name: /^Sav/ }).waitFor({ state: "detached" });
    assert.deepEqual(saved, [{ revision: 4, model: "", routing: "latency", max_output_tokens: 2048, daily_budget_usd: 2.5, rika_tiers: { fast: "", standard: "", deep: "" }, key: "sk-synthetic-0001", confirmed: true }]);
    assert.equal(await model.getByLabel("Key", { exact: true }).inputValue(), "", "the key stays on the page");
    // Removing the key asks first.
    page.once("dialog", (dialog) => void dialog.dismiss());
    await model.getByRole("button", { name: "Remove OpenRouter key" }).click();
    assert.equal(saved.length, 1);
    page.once("dialog", (dialog) => void dialog.accept());
    await model.getByRole("button", { name: "Remove OpenRouter key" }).click();
    await page.waitForTimeout(200);
    assert.deepEqual(saved[1], { revision: 5, remove_key: true, confirmed: true });
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Rika: the demo's drafts open to the reply, and a learned shortcut can be forgotten", async () => {
    const { page, problems, context } = await open("settings/rika");
    const email = group(page, "Email");
    const maya = email.getByRole("listitem", { name: /Re: Onsite interview: pick a time/ });
    await maya.getByRole("button", { name: /Maya Chen/ }).click();
    await maya.getByRole("textbox").waitFor();
    assert.equal(await maya.getByRole("button", { name: "Send", exact: true }).count(), 1);
    const learned = group(page, "Learned shortcuts").getByRole("listitem").filter({ hasText: "Add card" }).first();
    assert.match(await learned.innerText(), /Without a model, used \d+ times/);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Accounts: each service is a row with one action", async () => {
    const { page, problems, context } = await open("settings/accounts");
    const signedIn = group(page, "Signed in");
    await signedIn.locator('[data-provider="slack"]').getByRole("button", { name: "Set up" }).click();
    await signedIn.getByLabel("Client ID").waitFor();
    await signedIn.getByRole("button", { name: "Connect Google" }).waitFor();
    assert.equal(await signedIn.getByRole("link", { name: "Setup guide" }).getAttribute("target"), "_blank");
    await group(page, "Job sites").getByRole("switch", { name: "Workday grant" }).waitFor();
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Keys: a value is sent once and never shown; Remove asks", async () => {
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
    await row.getByRole("button", { name: "Set GitHub token" }).click();
    await page.keyboard.type("ghp_synthetic");
    await page.keyboard.press("Enter");
    await row.getByText("OS keyring").waitFor();
    assert.deepEqual(sets, [{ name: "GITHUB", value: "ghp_synthetic" }]);
    assert.ok(!(await page.content()).includes("ghp_synthetic"));
    page.once("dialog", (dialog) => void dialog.accept());
    await row.getByRole("button", { name: "Remove GitHub token" }).click();
    await row.getByText("Not set").waitFor();
    assert.deepEqual(removes, [{ name: "GITHUB" }]);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Agents: the demo's rules in words, its sessions, and the rules behind More", async () => {
    const { page, problems, context } = await open("settings/agents");
    const may = group(page, "What agents may do").getByRole("listitem");
    await may.first().waitFor();
    assert.deepEqual((await may.first().innerText()).split("\n").filter(Boolean), ["Notes", "codex: read only", "Read and write"]);
    assert.match(await may.filter({ hasText: "Email" }).innerText(), /No access/);
    await group(page, "Sessions").getByRole("button", { name: "omp-3f2a91c4" }).click();
    const drawer = page.getByRole("dialog", { name: "omp-3f2a91c4" });
    await drawer.getByRole("list", { name: "Journal" }).waitFor();
    await drawer.getByRole("button", { name: "Close session" }).click();
    const more = group(page, "More");
    assert.equal(await more.getByRole("textbox").isVisible(), false);
    await more.getByText("More", { exact: true }).click();
    await more.getByRole("button", { name: "Simulate" }).click();
    await group(page, "Simulation").getByText("256 replayed, no decision changes").waitFor();
    assert.equal(await more.getByRole("button", { name: "Apply", exact: true }).isDisabled(), true);
    assert.deepEqual(problems, []);
    await context.close();
  });
});
