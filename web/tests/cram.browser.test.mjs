// Study is Cram: the page that frames it (src/lib/Cram.svelte) and the script Cram's pages start with there
// (server/src/cram/bridge.js), in the real app. Cram itself is a page of a few lines that does what rika! relies on: it reads
// its look once, writes its accent on its root, saves its whole look with any part of it, and routes its own links.
// The door in between is tests/test_cram.py's.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DESKTOP, rect, startApp } from "./app.mjs";

const DOOR = "http://127.0.0.1:65123";
const BRIDGE = readFileSync(new URL("../../server/src/cram/bridge.js", import.meta.url), "utf8");
const CRAM = `<!doctype html><html><head><script src="/_rika/bridge.js"></script><meta name="color-scheme" content="dark"><title>CRAM</title><style>
  .dx { --dx-solid: 0; --dx-clear: 0; --dx-ground: rgb(1, 2, 3); --dx-pane-solid: rgb(4, 5, 6); }
  body { margin: 0; } .root { min-height: 100vh; background: var(--dx-ground); color: var(--dx-accent); }
</style></head><body><div class="dx root"><a href="/">Home</a><a href="/c/phys206">PHYS 206</a><input aria-label="Ask"><button>Begin</button></div><script>
  window.loads = (Number(sessionStorage.getItem("loads")) || 0) + 1;
  sessionStorage.setItem("loads", window.loads);
  const root = document.querySelector(".root");
  const look = { world: "dusk", accent: "world", accentHue: 310, chat: "match", chatHue: 190, blur: 0, ...JSON.parse(localStorage.getItem("cram.look") ?? "{}") };
  const paint = () => root.setAttribute("style", "--dx-h: 255; --dx-accent: oklch(0.72 0.15 " + (look.accent === "custom" ? look.accentHue : 32) + ")");
  paint();
  window.world = () => look.world;
  window.pick = (part) => { Object.assign(look, part); localStorage.setItem("cram.look", JSON.stringify(look)); paint(); };
  // Cram's own use of a plain key: "/" goes to its chat.
  addEventListener("keydown", (event) => {
    if (event.key !== "/" || event.target.matches("input")) return;
    event.preventDefault();
    document.querySelector("input").focus();
  });
  addEventListener("click", (event) => {
    const link = event.target.closest?.("a");
    if (!link) return;
    event.preventDefault();
    history.pushState({}, "", link.getAttribute("href"));
    // As Cram does, a page names itself a moment after it opened.
    setTimeout(() => (document.title = link.getAttribute("href") === "/" ? "CRAM" : link.textContent + " \u00b7 CRAM"), 30);
  });
</script></body></html>`;

let app;
before(async () => { app = await startApp(); });
after(() => app?.stop());

/** Study with Cram behind it; `states` are the answers of \`GET /api/cram\`, the last one from then on. */
async function study({ hash = "study", states = ["running"], start, courses = [], ...options } = {}) {
  const asked = [];
  const { page, ...rest } = await app.open(hash, {
    viewport: DESKTOP, ...options,
    async setup(context) {
      await context.route("**/api/cram", (route) => route.fulfill({ json: { state: states.length > 1 ? states.shift() : states[0], url: DOOR } }));
      await context.route("**/api/cram/courses", (route) => route.fulfill({ json: { state: "running", courses } }));
      await context.route("**/api/cram/start", (route) => {
        asked.push("start");
        return start ? route.fulfill(start(asked.length)) : route.fulfill({ json: { state: "running", url: DOOR } });
      });
      await context.route(`${DOOR}/**`, (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname === "/_rika/bridge.js") return route.fulfill({ contentType: "text/javascript", body: BRIDGE.replace('"APP_ORIGIN"', JSON.stringify(new URL(app.base).origin)) });
        asked.push(new URL(route.request().url()).pathname);
        return route.fulfill({ contentType: "text/html; charset=utf-8", body: CRAM });
      });
    },
  });
  const cram = page.frameLocator('iframe[title="Cram"]');
  return { page, cram, asked, frame: () => page.frames().find((frame) => frame.url().startsWith(DOOR)), ...rest };
}
const places = (page) => page.getByRole("navigation", { name: "Places" });
const colour = (frame, name) => frame.evaluate((name) => getComputedStyle(document.querySelector(".root")).getPropertyValue(name).trim(), name);
/** What the page itself wears, as the theme's own hex. */
const worn = (page, name) => page.evaluate((name) => document.documentElement.style.getPropertyValue(name).trim(), name);
const until = async (read, wanted, what) => {
  let last;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    last = await read().catch((error) => error.message);
    if (JSON.stringify(last) === JSON.stringify(wanted)) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.deepEqual(last, wanted, what);
};

describe("Study is Cram", () => {
  test("it has the whole page: no second header, its edges where rika!'s own panes stand", async () => {
    const { page, cram, problems, context } = await study();
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    assert.equal(await page.locator(".page-head:visible").count(), 0);
    const [side, frame] = [await rect(page.getByRole("complementary", { name: "Sidebar" })), await rect(page.locator('iframe[title="Cram"]'))];
    assert.deepEqual([frame.top, frame.bottom], [side.top, side.bottom]);
    assert.equal(frame.left - side.right, 8);
    assert.equal(DESKTOP.width - frame.right, 8);
    assert.equal(await places(page).locator('[aria-current="page"]').innerText(), "Study");
    assert.match(await page.locator('iframe[title="Cram"]').getAttribute("allow"), /microphone/);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("it wears rika!'s theme from its first paint, and follows a change without losing its place", async () => {
    const { page, cram, frame, context } = await study({ theme: "nord" });
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    assert.equal(await colour(frame(), "--dx-ground"), await worn(page, "--solid-void"));
    assert.equal(await colour(frame(), "--dx-pane-solid"), await worn(page, "--solid-panel"));
    assert.equal(await colour(frame(), "--dx-accent"), await worn(page, "--br-signal"));
    assert.equal(await frame().evaluate(() => window.world()), "tide", "its canvases start in the nearest of its worlds");
    await cram.getByRole("link", { name: "PHYS 206" }).click();
    // Another theme: its colours at once; its canvases, painted by script, when Cram has started again where it was.
    await page.evaluate(() => {
      const root = document.documentElement;
      root.style.setProperty("--solid-void", "#1a1319");
      root.style.setProperty("--br-signal", "#f29fb8");
      window.dispatchEvent(new CustomEvent("kitty:theme", { detail: "blossom" }));
    });
    await until(() => colour(frame(), "--dx-ground"), "#1a1319");
    await until(() => frame().evaluate(() => [window.world(), window.loads, location.pathname]), ["cherry", 2, "/c/phys206"]);
    await until(() => colour(frame(), "--dx-accent"), "#f29fb8");
    await context.close();
  });

  test("a look picked in Cram itself stays Cram's, until it is set back", async () => {
    const { page, cram, frame, context } = await study({ theme: "nord" });
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    // Any other part of its look is saved with the whole of it: that is no choice of colours.
    await frame().evaluate(() => window.pick({ blur: 6 }));
    assert.deepEqual(await frame().evaluate(() => JSON.parse(localStorage.getItem("cram.look")).blur), 6);
    assert.equal(await colour(frame(), "--dx-ground"), await worn(page, "--solid-void"));
    await frame().evaluate(() => window.pick({ world: "plum", accent: "world" }));
    assert.equal(await colour(frame(), "--dx-ground"), "rgb(1, 2, 3)", "rika!'s colours stand over the look that was picked");
    await page.reload();
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    assert.deepEqual(await frame().evaluate(() => window.world()), "plum");
    assert.equal(await colour(frame(), "--dx-ground"), "rgb(1, 2, 3)");
    await frame().evaluate(() => window.pick({ world: "dusk", accent: "world", chat: "match" }));
    assert.equal(await colour(frame(), "--dx-ground"), await worn(page, "--solid-void"), "Reset did not give rika!'s look back");
    await context.close();
  });

  test("it opens where it was left, and at what a link names", async () => {
    const { page, cram, frame, asked, context } = await study();
    await cram.getByRole("link", { name: "PHYS 206" }).click();
    await until(() => frame().evaluate(() => location.pathname), "/c/phys206");
    await places(page).getByRole("link", { name: "Goals", exact: true }).click();
    await page.locator('iframe[title="Cram"]').waitFor({ state: "detached" });
    await places(page).getByRole("link", { name: "Study", exact: true }).click();
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    assert.deepEqual(asked, ["/", "/c/phys206"]);
    // From elsewhere in rika! (Home's card): in the Cram that is open, without loading it again.
    await page.evaluate(() => (location.hash = "#study/c/math151/review"));
    await until(() => frame().evaluate(() => [location.pathname, window.loads]), ["/c/math151/review", 2]);
    await places(page).getByRole("link", { name: "Goals", exact: true }).click();
    await page.evaluate(() => (location.hash = "#study/c/ecen214"));
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    assert.equal(asked.at(-1), "/c/ecen214");
    await context.close();
  });

  test("Rika is told which course is open, and no longer once it is left", async () => {
    const { page, cram, context } = await study();
    const looking = () => page.evaluate(async () => (await import("/src/lib/rika/focus.svelte.ts")).rikaFocus.item);
    await cram.getByRole("link", { name: "PHYS 206" }).click();
    await until(looking, { kind: "course", title: "PHYS 206" });
    await cram.getByRole("link", { name: "Home" }).click();
    await until(looking, null);
    await context.close();
  });

  test("Ctrl K finds a course by its name and opens it in Cram", async () => {
    const { page, cram, frame, problems, context } = await study({ hash: "goals", courses: [
      { id: "math 151", title: "MATH 151", subject: "", left: 0, next: null, exam: null }, { id: "phys206", title: "PHYS 206", subject: "", left: 2, next: "Optics", exam: null }] });
    await places(page).getByRole("link", { name: "Goals", exact: true }).waitFor();
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog", { name: "Search rika!" });
    await palette.getByRole("combobox").fill("math 1");
    await palette.getByRole("option", { name: /MATH 151.*Course/ }).click();
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    assert.equal(await frame().evaluate(() => location.pathname), "/c/math%20151");
    assert.equal(await page.evaluate(() => location.hash), "#study");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("rika!'s own keys work with the focus in Cram, and typing there stays there", async () => {
    const { page, cram, context } = await study();
    await cram.getByRole("button", { name: "Begin" }).focus();
    await page.keyboard.press("Control+Space");
    const palette = page.getByRole("dialog", { name: /search/i });
    await palette.waitFor();
    await page.keyboard.press("Escape");
    await palette.waitFor({ state: "detached" });
    const field = cram.getByRole("textbox", { name: "Ask" });
    await field.focus();
    await page.keyboard.type("what is n/a?");
    assert.equal(await field.inputValue(), "what is n/a?");
    assert.equal(await page.getByRole("dialog").count(), 0);
    await page.keyboard.press("Control+ArrowRight");
    assert.equal(await page.evaluate(() => location.hash), "#study");
    await cram.getByRole("button", { name: "Begin" }).focus();
    await page.keyboard.press("Control+ArrowRight");
    await page.waitForFunction(() => location.hash === "#notes");
    await context.close();
  });

  test("a plain key Cram uses is Cram's alone; one it leaves is rika!'s", async () => {
    const { page, cram, context } = await study();
    const begin = cram.getByRole("button", { name: "Begin" });
    await begin.focus();
    await page.keyboard.press("/");
    await cram.getByRole("textbox", { name: "Ask" }).and(cram.locator(":focus")).waitFor();
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => document.activeElement.title), "Cram", "rika! took the key as well");
    await begin.focus();
    await page.keyboard.press("[");
    await page.getByRole("button", { name: /^Expand/ }).waitFor();
    await context.close();
  });

  test("files let go on the desktop app's window land in Cram where they were let go", async () => {
    const { page, cram, frame, problems, context } = await study();
    const zone = cram.getByRole("button", { name: "Begin" });
    await zone.waitFor();
    await frame().evaluate(() => {
      const zone = document.querySelector("button");
      zone.addEventListener("dragover", (event) => event.preventDefault());
      zone.addEventListener("drop", async (event) => {
        event.preventDefault();
        window.got = await Promise.all([...event.dataTransfer.files].map(async (file) => [file.name, file.type, await file.text()]));
      });
    });
    const box = await zone.boundingBox();
    await page.evaluate(([x, y]) => window.dispatchEvent(new CustomEvent("kitty:files", { detail: { x, y, files: [
      { name: "Syllabus.PDF", data: btoa("%PDF-1.7") }, { name: "board.png", data: btoa("png") }, { name: "notes.md", data: btoa("# Week 1") }] } })), [box.x + 5, box.y + 5]);
    await until(() => frame().evaluate(() => window.got), [["Syllabus.PDF", "application/pdf", "%PDF-1.7"], ["board.png", "image/png", "png"], ["notes.md", "", "# Week 1"]]);
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a press in Cram closes what rika! has open over it", async () => {
    const { page, cram, context } = await study();
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    await page.getByRole("button", { name: "What's next" }).click();
    const list = page.getByRole("dialog", { name: "What's next" });
    await list.waitFor();
    await cram.getByRole("button", { name: "Begin" }).click();
    await list.waitFor({ state: "detached" });
    await context.close();
  });
});

describe("while Cram is not there", () => {
  test("one that is stopped is started as Study opens; one that will not start says why and can be tried again", async () => {
    const { cram, asked, context } = await study({ states: ["stopped", "running"] });
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    assert.deepEqual(asked, ["start", "/"]);
    await context.close();

    const failing = await study({ states: ["stopped"], start: (count) => (count > 1 ? { json: { state: "running", url: DOOR } } : { status: 503, json: { error: "Cram did not become ready." } }) });
    await failing.page.getByRole("heading", { name: "Cram is not running" }).waitFor();
    await failing.page.getByText("Cram did not become ready.").waitFor();
    await failing.page.getByRole("button", { name: "Start Cram" }).click();
    await failing.cram.getByRole("button", { name: "Begin" }).waitFor();
    await failing.context.close();
  });

  test("a computer without it is told what Study is and where to get it, and shows it once it is there", async () => {
    const states = ["missing"];
    const { page, cram, asked, context } = await study({ states });
    await page.getByRole("heading", { name: "Study is Cram" }).waitFor();
    assert.equal(await page.getByRole("link", { name: "Get Cram" }).getAttribute("href"), "https://github.com/nunera/cram/releases/latest");
    assert.deepEqual(asked, []);
    states[0] = "running";
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    await context.close();
  });

  test("a Cram that stops behind its page is started again", async () => {
    const { page, cram, frame, asked, context } = await study({ states: ["running", "stopped", "running"] });
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    await frame().evaluate(() => {
      // What the door answers a page with while nothing is behind it.
      document.open();
      document.write('<!doctype html><script src="/_rika/bridge.js" data-away></' + "script>");
      document.close();
    });
    await until(async () => asked.slice(1), ["start", "/"]);
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    assert.equal(await page.getByRole("heading", { name: "Cram is not running" }).count(), 0);
    await context.close();
  });
});
