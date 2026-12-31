// Study is Cram: the page that frames it (src/lib/Cram.svelte) and the script Cram's pages start with there
// (server/src/cram/bridge.js), in the real app. Cram itself is a page of a few lines that does what rika! relies on: it reads
// its look once, writes its accent on its root, saves its whole look with any part of it, routes its own links and measures
// itself.
// The door in between is tests/test_cram.py's.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DESKTOP, goTo, openSearch, reachBar, rect, searchField, searchGone, startApp } from "./app.mjs";

const DOOR = "http://127.0.0.1:65123";
const BRIDGE = readFileSync(new URL("../../server/src/cram/bridge.js", import.meta.url), "utf8");
const CRAM = `<!doctype html><html><head><script src="/_rika/bridge.js"></script><meta name="color-scheme" content="dark"><title>CRAM</title><style>
  .dx { --dx-solid: 0; --dx-clear: 0; --dx-ground: rgb(1, 2, 3); --dx-pane-solid: rgb(4, 5, 6); }
  body { margin: 0; } .root { min-height: 100vh; background: var(--dx-ground); color: var(--dx-accent); }
</style></head><body><div class="dx root"><h1 class="mark">CRAM</h1><a href="/">Home</a><a href="/c/phys206">PHYS 206</a><input aria-label="Ask"><button>Begin</button></div><script>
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
  // As its course page measures its sky: in two boxes, one of which WebKit does not know.
  window.measured = new Set();
  for (const box of ["content-box", "device-pixel-content-box"]) new ResizeObserver(([entry]) => window.measured.add(Math.round(entry.contentRect.width))).observe(root, { box });
  window.whole = true;
</script></body></html>`;

let app;
before(async () => { app = await startApp(); });
after(() => app?.stop());

/** Study with Cram behind it; `states` are the answers of `GET /api/cram`, the last one from then on. `stored` is what the door
 *  keeps of the page's storage, oldest first: the last is what a page is given. */
async function study({ hash = "study", states = ["running"], courses = [], stored = [], setup, ...options } = {}) {
  const asked = [];
  const { page, ...rest } = await app.open(hash, {
    viewport: DESKTOP, ...options,
    async setup(context) {
      await setup?.(context);
      await context.route("**/api/cram", (route) => {
        const state = states.length > 1 ? states.shift() : states[0];
        return route.fulfill({ json: { url: DOOR, problem: null, ...(typeof state === "string" ? { state } : state) } });
      });
      await context.route("**/api/cram/courses", (route) => route.fulfill({ json: { state: "running", courses } }));
      await context.route("**/api/cram/start", (route) => {
        asked.push("start");
        return route.fulfill({ json: { state: "starting", url: DOOR, problem: null } });
      });
      await context.route(`${DOOR}/**`, (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname === "/_rika/bridge.js") return route.fulfill({ contentType: "text/javascript", body: BRIDGE.replace('"APP_ORIGIN"', JSON.stringify(new URL(app.base).origin)) });
        if (pathname === "/_rika/kept") {
          stored.push(route.request().postDataJSON());
          return route.fulfill({ status: 204 });
        }
        asked.push(pathname);
        const kept = stored.length ? ` data-kept="${JSON.stringify(stored.at(-1)).replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"` : "";
        return route.fulfill({ contentType: "text/html; charset=utf-8", body: CRAM.replace('bridge.js"', `bridge.js"${kept}`) });
      });
    },
  });
  const cram = page.frameLocator('iframe[title="Cram"]');
  return { page, cram, asked, stored, frame: () => page.frames().find((frame) => frame.url().startsWith(DOOR)), ...rest };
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
    // Cram has a bar of its own, so rika!'s steps back for it.
    const { page, cram, problems, context } = await study({ storage: { "rika.bar": "beside" } });
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    assert.equal(await page.locator(".page-head:visible").count(), 0);
    const frame = await rect(page.locator('iframe[title="Cram"]'));
    assert.deepEqual([frame.left, frame.top, DESKTOP.width - frame.right, DESKTOP.height - frame.bottom], [8, 8, 8, 8]);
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

  test("a course with a look of its own keeps its accent, and Cram is rika!'s again when it is left", async () => {
    const { page, cram, frame, context } = await study({ theme: "nord" });
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    const accent = (value) => frame().evaluate((value) => {
      const root = document.querySelector(".root");
      window.apps ??= root.getAttribute("style");
      root.setAttribute("style", value ? `--dx-h: 20; --dx-accent: ${value}` : window.apps);
    }, value);
    await accent("oklch(0.7 0.2 20)");
    await until(() => colour(frame(), "--dx-accent"), "oklch(0.7 0.2 20)");
    assert.equal(await colour(frame(), "--dx-ground"), await worn(page, "--solid-void"), "the rest stays rika!'s");
    await accent(null);
    await until(() => colour(frame(), "--dx-accent"), await worn(page, "--br-signal"));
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

  test("a Cram without the world rika! names keeps rika!'s look when any other part of its look is saved", async () => {
    const { page, cram, frame, context } = await study({ theme: "blossom" });
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    await frame().evaluate(() => window.pick({ blur: 8, world: "dusk" }));
    assert.equal(await colour(frame(), "--dx-ground"), await worn(page, "--solid-void"));
    await context.close();
  });

  test("what Cram stores in its page is handed over as it changes, and is there again in a window that forgot it", async () => {
    const { page, cram, frame, stored, context } = await study({ stored: [{ at: 5, entries: { "cram.last.m": 'chat "1" & more', "cram.old": "x" } }] });
    const begin = cram.getByRole("button", { name: "Begin" });
    await begin.waitFor();
    assert.equal(await frame().evaluate(() => localStorage.getItem("cram.last.m")), 'chat "1" & more');
    await frame().evaluate(() => {
      localStorage.setItem("cram.last.m", "chat 2");
      localStorage.removeItem("cram.old");
      localStorage.setItem("cram.bell.read", "{}");
      sessionStorage.setItem("tab", "mine");
    });
    await until(async () => stored.at(-1).entries, { "cram.last.m": "chat 2", "cram.bell.read": "{}" });
    assert.equal(stored.length, 2, "changes that come together are one message");
    // Right after a change the page may be loaded again: what it has is newer than what the door gives it.
    await frame().evaluate(() => { localStorage.setItem("cram.last.m", "chat 3"); location.reload(); });
    await until(() => frame().evaluate(() => [window.loads, localStorage.getItem("cram.last.m")]), [2, "chat 3"]);
    await until(async () => stored.at(-1).entries["cram.last.m"], "chat 3");
    // Another window, or the browser, has gone on since: the newest counts, whole.
    stored.push({ at: stored.at(-1).at + 1, entries: { "cram.last.m": "chat 9" } });
    await page.reload();
    await begin.waitFor();
    assert.deepEqual(await frame().evaluate(() => [localStorage.getItem("cram.last.m"), localStorage.getItem("cram.bell.read")]), ["chat 9", null]);
    await context.close();
  });

  test("it opens where it was left, and at what a link names", async () => {
    const { page, cram, frame, asked, context } = await study();
    await cram.getByRole("link", { name: "PHYS 206" }).click();
    await until(() => frame().evaluate(() => location.pathname), "/c/phys206");
    await goTo(page, "Goals");
    await page.locator('iframe[title="Cram"]').waitFor({ state: "detached" });
    await goTo(page, "Study");
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    assert.deepEqual(asked, ["/", "/c/phys206"]);
    // From elsewhere in rika! (Home's card): in the Cram that is open, without loading it again.
    await page.evaluate(() => (location.hash = "#study/c/math151/review"));
    await until(() => frame().evaluate(() => [location.pathname, window.loads]), ["/c/math151/review", 2]);
    await goTo(page, "Goals");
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
    await page.getByRole("heading", { name: "Goals", level: 1 }).waitFor();
    await (await openSearch(page)).fill("math 1");
    await page.getByRole("option", { name: /MATH 151.*Course/ }).click();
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
    await searchField(page);
    await page.keyboard.press("Escape");
    await searchGone(page);
    const field = cram.getByRole("textbox", { name: "Ask" });
    // Clicked and then typed in, a moment later, as a hand does.
    await field.click();
    await page.waitForTimeout(300);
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
    await page.locator(".side.beside").waitFor();
    await context.close();
  });

  test("with the focus in Cram, full screen stays while its key is held, and Escape leaves it", async () => {
    const { page, cram, context } = await study();
    await cram.getByRole("button", { name: "Begin" }).focus();
    const full = page.locator("[data-kitty-panel][data-panel-fullscreen]");
    await page.keyboard.down("Control");
    for (let held = 0; held < 4; held += 1) await page.keyboard.down("f");
    await page.keyboard.up("f");
    await page.keyboard.up("Control");
    await full.waitFor();
    await page.waitForTimeout(200);
    assert.equal(await full.count(), 1);
    await cram.getByRole("textbox", { name: "Ask" }).focus();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    assert.equal(await full.count(), 1, "a text field keeps its Escape");
    await cram.getByRole("button", { name: "Begin" }).focus();
    await page.keyboard.press("Escape");
    await full.waitFor({ state: "detached" });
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
      { name: "Syllabus.PDF", data: btoa("%PDF-1.7") }, { name: "board.png", data: btoa("png") }, { name: "notes.md", data: btoa("# Week 1") }], large: [] } })), [box.x + 5, box.y + 5]);
    await until(() => frame().evaluate(() => window.got), [["Syllabus.PDF", "application/pdf", "%PDF-1.7"], ["board.png", "image/png", "png"], ["notes.md", "", "# Week 1"]]);
    // One the window does not hand over is not lost without a word.
    await page.evaluate(([x, y]) => window.dispatchEvent(new CustomEvent("kitty:files", { detail: { x, y, files: [], large: ["Scanned book.pdf"] } })), [box.x + 5, box.y + 5]);
    const told = page.getByRole("alert").filter({ hasText: "Scanned book.pdf" });
    await told.waitFor();
    await told.getByRole("button", { name: "Dismiss" }).click();
    await told.waitFor({ state: "detached" });
    assert.equal(await frame().evaluate(() => window.got.length), 3, "nothing is dropped without a file");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("its pages come up in the desktop app's engine, which throws over a box it cannot measure", async () => {
    const { cram, frame, problems, context } = await study({ setup: (context) => context.addInitScript(() => {
      const { observe } = ResizeObserver.prototype;
      ResizeObserver.prototype.observe = function (target, options) {
        if (options && !["content-box", "border-box"].includes(options.box)) throw new TypeError("Type error");
        observe.call(this, target, options);
      };
    }) });
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    assert.equal(await frame().evaluate(() => window.whole), true, "the page stopped half-way");
    await until(() => frame().evaluate(() => [...window.measured]), [await frame().evaluate(() => innerWidth)]);
    // What no engine can observe is still an error of the page's own.
    assert.equal(await frame().evaluate(() => { try { new ResizeObserver(() => {}).observe(null); } catch (error) { return error.name; } }), "TypeError");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("a press in Cram closes what rika! has open over it", async () => {
    const { page, cram, context } = await study();
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    await reachBar(page);
    await page.getByRole("button", { name: "What's next" }).click();
    const list = page.getByRole("dialog", { name: "What's next" });
    await list.waitFor();
    await page.mouse.click(900, 400);
    await list.waitFor({ state: "detached" });
    await page.waitForFunction(() => !document.querySelector(".side.out"));
    await context.close();
  });

  test("a press on Cram's name brings the bar, as a page's name does, and the next one sends it off", async () => {
    const { page, cram, problems, context } = await study();
    const name = cram.getByRole("heading", { name: "CRAM" });
    await name.waitFor();
    assert.equal(await name.evaluate((node) => getComputedStyle(node).cursor), "pointer");
    // The bar would lie over the name here: it is pressed where it still shows.
    const press = () => page.mouse.click(700, 30);
    await press();
    await page.waitForFunction(() => document.querySelector(".side.out"));
    await page.waitForTimeout(500);
    assert.equal(await page.locator(".side.out").count(), 1, "it went by itself before the pointer had come to it");
    await press();
    await page.waitForFunction(() => !document.querySelector(".side.out"));
    // A press beside the name sends it off too.
    await press();
    await page.waitForFunction(() => document.querySelector(".side.out"));
    await page.mouse.click(700, 500);
    await page.waitForFunction(() => !document.querySelector(".side.out"));
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("the window's left edge brings the bar over Cram, which keeps its pointer to itself, and it goes when the pointer is back in Cram", async () => {
    const { page, cram, problems, context } = await study();
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    const out = () => page.evaluate(() => !!document.querySelector(".side.out"));
    // The frame begins at 8.
    await page.mouse.move(600, 300);
    await page.mouse.move(40, 300, { steps: 4 });
    await page.mouse.move(16, 300);
    await page.waitForTimeout(250);
    assert.equal(await out(), false, "16 px in is Cram's own bar");
    await page.mouse.move(12, 300);
    await page.waitForFunction(() => document.querySelector(".side.out"));
    await page.mouse.move(600, 300, { steps: 6 });
    await page.waitForFunction(() => !document.querySelector(".side.out"));
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("while Cram is not there", () => {
  test("one that is stopped is started as Study opens; one that will not start says why and can be tried again", async () => {
    const { cram, asked, context } = await study({ states: ["stopped", "starting", "starting", "running"] });
    await cram.getByRole("button", { name: "Begin" }).waitFor();
    assert.deepEqual(asked, ["start", "/"]);
    await context.close();
    // Another window is starting it.
    const second = await study({ states: ["starting", "running"] });
    await second.cram.getByRole("button", { name: "Begin" }).waitFor();
    assert.deepEqual(second.asked, ["/"]);
    await second.context.close();

    const failing = await study({ states: ["stopped", "starting", { state: "stopped", problem: "Cram did not become ready." }, "stopped", "running"] });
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
