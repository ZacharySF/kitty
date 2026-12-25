// The Terminal place's herdr and Skills pages in the real app: starting an agent (its skills, what the launch says),
// attaching one from elsewhere, a detached session, and what each coding agent can use. The terminal's routes are a
// scripted stand-in except where a test says the demo's own, so nothing reaches herdr, an agent or the user's home.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { startApp } from "./app.mjs";

let app;
let open;
before(async () => {
  app = await startApp();
  open = app.open;
});
after(() => app?.stop());

const SKILLS = {
  omp: ["grill-me", "lavish", "loopy"].map((name) => ({ name, description: `${name} description`, path: `/home/me/.omp/agent/skills/${name}/SKILL.md` })),
  claude: ["docx", "pdf"].map((name) => ({ name, description: `${name} description`, path: `/home/me/.claude/skills/${name}/SKILL.md` })),
  codex: ["imagegen"].map((name) => ({ name, description: "Images", path: `/home/me/.codex/skills/.system/${name}/SKILL.md` })),
};
const LABELS = { omp: "omp", claude: "Claude Code", codex: "Codex" };
const AGENTS = [{ id: "herdr:w1:p1", kind: "omp", name: "omp", status: "working", task: "Draw the skills lab", line: "read skill://lavish", since: Date.now() - 252_000,
  where: { herdr_pane: "w1:p1" }, now: { skill: "lavish", tool: "read", intent: null, via: "hook", label: "lavish · read" } }];
const ATTRIBUTION = "Attribution only: API accesses are journaled, but rika! can be traced.";

/** The terminal's routes, scripted: `posts` is what the page sent; `socket(ws)` answers each herdr connection. */
function backend({ enabled = { omp: true, claude: false, codex: true }, canOpen = true, socket = () => {} } = {}) {
  const posts = [];
  const on = { ...enabled };
  const catalog = () => ({
    can_open: canOpen,
    kinds: Object.keys(SKILLS).map((kind) => ({
      kind, label: LABELS[kind], enabled: on[kind], skills: on[kind] ? SKILLS[kind] : [],
      mcp: on[kind] && kind === "omp" ? [{ name: "figma", enabled: true }, { name: "linear", enabled: false }] : [],
      plugins: on[kind] && kind === "codex" ? [{ name: "sites", enabled: true }] : [],
    })),
  });
  async function setup(context) {
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: app.base });
    await context.routeWebSocket(/\/api\/terminal\/socket/, socket);
    await context.route("**/api/rika/agents", (route) => route.fulfill({ json: { agents: AGENTS } }));
    await context.route("**/api/terminal/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname.replace("/api/terminal/", "");
      const body = request.method() === "POST" ? request.postDataJSON() : null;
      if (path === "session") return route.fulfill({ json: { token: "t", socket: "/api/terminal/socket" } });
      if (body) posts.push({ path, body });
      if (path === "agent-skills/settings") on[body.kind] = body.enabled;
      if (path === "agent-skills" || path === "agent-skills/settings") return route.fulfill({ json: catalog() });
      if (path === "agent-skills/open") return route.fulfill({ json: { ok: true } });
      if (path === "agents" && !body)
        return route.fulfill({ json: { binary: "/opt/kitty-herdr", session: "kitty", cwd: "/work", default: "omp", kinds: Object.keys(SKILLS) } });
      if (path === "agents") {
        const guarantee = body.kind === "omp" ? "full" : "attribution";
        return route.fulfill({ json: { tab: "w1:t3", pane: "w1:p3", name: `${body.kind}-1`, kind: body.kind,
          mediation: { session: "s1", state: "confined", guarantee, message: guarantee === "full" ? "Full: every access is journaled." : ATTRIBUTION },
          ...(body.kind === "codex" ? { notice: "Codex runs rika!'s activity hook only after you trust it in /hooks." } : {}) } });
      }
      return route.fulfill({ status: 404, json: { error: `No stand-in for ${path}` } });
    });
  }
  return { posts, setup };
}

describe("Skills", () => {
  test("search opens it; letting rika! read omp's folders lists the demo's own skills", async () => {
    const { page, problems, context } = await open("settings");
    await page.locator("#main-content").waitFor();
    await page.keyboard.press("Control+k");
    const search = page.getByRole("dialog", { name: "Search rika!" }).getByRole("combobox");
    await search.fill("Agent skills");
    await search.press("Enter");
    await page.waitForFunction(() => location.hash === "#agent-skills");
    const consent = page.getByRole("switch", { name: "Let rika! read omp's skills" });
    await consent.waitFor();
    if ((await consent.getAttribute("aria-checked")) === "false") await consent.click();
    const skills = page.getByRole("region", { name: "Skills", exact: true });
    await skills.locator('[data-skill="lavish"]').waitFor();
    // The demo reads no file on this machine: every path is the synthetic home's.
    for (const button of await skills.getByRole("button", { name: /^Copy the path/ }).all())
      assert.match(await button.getAttribute("title"), /^\/home\/demo\//);
    assert.equal(await skills.getByRole("button", { name: /^Open / }).count(), 0, "a website offers to open a file");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a skill can be opened or its path copied, the one an agent is using says so, and tools and plugins follow", async () => {
    const { posts, setup } = backend();
    const { page, problems, context } = await open("agent-skills", { setup });
    const skills = page.getByRole("region", { name: "Skills", exact: true });
    const lavish = skills.locator('[data-skill="lavish"]');
    await lavish.getByText("In use").waitFor();
    assert.equal(await skills.getByText("In use").count(), 1);
    await lavish.hover();
    await lavish.getByRole("button", { name: "Open lavish's SKILL.md" }).click();
    await page.getByRole("status").filter({ hasText: "Opened /home/me/.omp/agent/skills/lavish/SKILL.md" }).waitFor();
    assert.deepEqual(posts.at(-1), { path: "agent-skills/open", body: { kind: "omp", path: "/home/me/.omp/agent/skills/lavish/SKILL.md" } });
    await lavish.getByRole("button", { name: "Copy the path of lavish's SKILL.md" }).click();
    await page.getByRole("status").filter({ hasText: "Copied /home/me/.omp/agent/skills/lavish/SKILL.md" }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "/home/me/.omp/agent/skills/lavish/SKILL.md");
    const tools = page.getByRole("region", { name: "Tools" });
    assert.match(await tools.getByRole("listitem").filter({ hasText: "linear" }).innerText(), /Off/);

    const agent = page.getByRole("group", { name: "Agent" });
    await agent.getByRole("button", { name: "Codex" }).click();
    await page.getByRole("region", { name: "Plugins" }).getByText("sites").waitFor();
    assert.equal(await tools.count(), 0, "an agent without tools still has the heading");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("nothing of an agent is read until its switch is on, and off hides it again", async () => {
    const { posts, setup } = backend();
    const { page, problems, context } = await open("agent-skills", { setup });
    await page.getByRole("group", { name: "Agent" }).getByRole("button", { name: "Claude" }).click();
    const consent = page.getByRole("switch", { name: "Let rika! read Claude Code's skills" });
    assert.equal(await consent.getAttribute("aria-checked"), "false");
    assert.equal(await page.locator("[data-skill]").count(), 0);
    await consent.click();
    await page.locator('[data-skill="pdf"]').waitFor();
    await consent.click();
    await page.locator('[data-skill="pdf"]').waitFor({ state: "detached" });
    assert.deepEqual(posts, [true, false].map((enabled) => ({ path: "agent-skills/settings", body: { kind: "claude", enabled } })));
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("herdr", () => {
  /** herdr as the page meets it: a screen, then whatever `then(ws)` does. */
  const screen = (then) => (ws) => {
    ws.send(Buffer.from("\x1b[2J\x1b[H$ hello from herdr"));
    then?.(ws);
  };

  test("the terminal has the pane to its edges and Ctrl+F, or the chord inside it, the whole window", async () => {
    const { setup } = backend({ socket: screen() });
    const { page, problems, context } = await open("herdr", { setup });
    const terminal = page.getByRole("region", { name: "herdr session" });
    await terminal.locator(".xterm-screen").waitFor();
    const gaps = () => terminal.evaluate((node) => {
      const [a, b] = [node.getBoundingClientRect(), node.closest(".page-body").getBoundingClientRect()];
      return [a.left - b.left, a.top - b.top, b.right - a.right, b.bottom - a.bottom];
    });
    assert.deepEqual(await gaps(), [0, 0, 0, 0]);
    const full = () => terminal.evaluate((node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return x === 0 && y === 0 && width === innerWidth && height === innerHeight;
    });
    await page.locator("#main-content").focus();
    await page.keyboard.press("Control+f");
    assert.equal(await full(), true, "Ctrl+F on the page");
    await page.keyboard.press("Control+f");
    assert.equal(await full(), false);
    await terminal.locator(".xterm-screen").click();
    await page.keyboard.press("Control+f");
    assert.equal(await full(), false, "Ctrl+F is the shell's inside the terminal");
    await page.keyboard.press("Control+Shift+f");
    assert.equal(await full(), true);
    await page.keyboard.press("Escape");
    assert.equal(await full(), false);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a herdr that never answers says so in the middle of the empty page", async () => {
    const { setup } = backend({ socket: (ws) => ws.close() });
    const { page, context } = await open("herdr", { setup });
    const reconnect = page.getByRole("status").getByRole("button", { name: "Reconnect" });
    await reconnect.waitFor();
    const [button, body] = [await reconnect.boundingBox(), await page.locator(".page-body:visible").boundingBox()];
    assert.ok(Math.abs(button.x + button.width / 2 - body.x - body.width / 2) < 2, JSON.stringify([button, body]));
    await context.close();
  });

  test("a session that drops keeps its last screen and says so on one line; Reconnect picks it up", async () => {
    let drops = true;
    const { setup } = backend({ socket: screen((ws) => { if (drops) setTimeout(() => ws.close(), 100); }) });
    const { page, context } = await open("herdr", { setup });
    const notice = page.getByRole("status").filter({ hasText: "Detached. The session keeps running." });
    await notice.waitFor();
    const [line, terminal] = [await notice.boundingBox(), await page.locator(".xterm").boundingBox()];
    assert.ok(line.height < 60 && line.y >= terminal.y + terminal.height - 1, "the notice covers the terminal");
    drops = false;
    await notice.getByRole("button", { name: "Reconnect" }).click();
    await notice.waitFor({ state: "detached" });
    await page.waitForTimeout(300);
    assert.equal(await notice.count(), 0, "it dropped again");
    await context.close();
  });

  test("New agent starts one without the skills switched off; a launch short of Full says why, and Codex's hook trust is told once", async () => {
    const { posts, setup } = backend({ socket: screen() });
    const { page, problems, context } = await open("herdr", { setup });
    const start = async (kind, before = async () => {}) => {
      await page.getByRole("button", { name: "New agent" }).click();
      const dialog = page.getByRole("dialog", { name: "New agent" });
      await dialog.getByRole("group", { name: "Coding agent" }).getByRole("button", { name: kind }).click();
      await before(dialog);
      await dialog.getByRole("button", { name: "Start" }).click();
      await dialog.waitFor({ state: "detached" });
      const said = page.getByRole("status").filter({ hasText: `${kind} started.` });
      await said.waitFor();
      return said;
    };
    const omp = await start("omp", async (dialog) => {
      await dialog.getByText("Skills").click();
      await dialog.getByRole("checkbox", { name: "lavish" }).uncheck();
      await dialog.getByText("2 of 3").waitFor();
    });
    assert.deepEqual(posts.at(-1), { path: "agents", body: { kind: "omp", skills_off: ["lavish"] } });
    assert.equal(await omp.getByRole("img", { name: "Guarantee: Full" }).getAttribute("title"), "Full: every access is journaled.");
    assert.doesNotMatch(await omp.innerText(), /every access/, "Full's explanation is printed instead of a tooltip");

    // Its skills are not read: nothing to choose, a plain launch.
    const claude = await start("Claude Code", async (dialog) => assert.equal(await dialog.getByRole("checkbox").count(), 0));
    assert.deepEqual(posts.at(-1).body, { kind: "claude" });
    assert.ok((await claude.innerText()).includes(ATTRIBUTION));

    assert.match(await (await start("Codex")).innerText(), /trust it in \/hooks/);
    const again = await start("Codex");
    assert.doesNotMatch(await again.innerText(), /trust it in \/hooks/);
    await again.getByRole("button", { name: "Dismiss" }).click();
    assert.equal(await again.count(), 0);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Attach another agent gives the commands for this session, ready to copy", async () => {
    const { setup } = backend({ socket: screen() });
    const { page, problems, context } = await open("herdr", { setup });
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "Attach another agent…" }).click();
    const dialog = page.getByRole("dialog", { name: "Attach another agent" });
    await dialog.getByRole("button", { name: "Copy: Find the workspace" }).click();
    await dialog.getByText("Copied").waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "'/opt/kitty-herdr' --session 'kitty' workspace list");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.deepEqual(problems, []);
    await context.close();
  });
});
