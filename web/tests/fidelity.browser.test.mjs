// The real app's type system (design Q4/Q5) in a real browser against the disposable
// synthetic backend (`kitty-web --demo`); no private workspace is read. On every
// audited screen and on Kitty and Liquid Glass: no italic chrome and at most two faces (the theme's
// text face for titles and UI, JetBrains Mono inside code only), beside the Fredoka wordmark and the
// pixel face of a page's one big number.
// Run from web/ with Node >=22, uv and a matching Playwright Chromium:
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/fidelity.browser.test.mjs
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer as createNetServer } from "node:net";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { routeBuild } from "./buildRoutes.mjs";
import { announcement, authorize, exchange } from "./kittyServer.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const repository = fileURLToPath(new URL("../..", import.meta.url));
// Each theme has one text face; mono appears only inside code. Kitty, the default, is set in an open Helvetica.
const TEXT_FACE = { kitty: "TeX Gyre Heros", "liquid-glass": "Inter Variable" };

let backend;
let secret;
let server;
let browser;
let base;

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createNetServer().once("error", reject).listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

before(async () => {
  backend = spawn("uv", ["run", "--quiet", "kitty-web", "--demo", "--port", String(await freePort())], {
    cwd: repository,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const { origin, code } = await new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(new Error(`demo backend did not start:\n${output}`)), 120_000);
    const read = (chunk) => {
      output += chunk;
      const found = announcement(output);
      if (found) { clearTimeout(timer); resolve(found); }
    };
    backend.stdout.on("data", read);
    backend.stderr.on("data", read);
    backend.once("exit", (code) => { clearTimeout(timer); reject(new Error(`demo backend exited (${code}):\n${output}`)); });
  });
  // The link's one-time code, spent as a browser tab spends it; pages get the secret as rika!'s windows do.
  secret = await exchange(origin, code);
  server = await createServer({
    root,
    logLevel: "error",
    server: {
      host: "127.0.0.1",
      port: 0,
      hmr: false,
      watch: null,
      proxy: {
        "/api": {
          target: origin,
          changeOrigin: true,
          ws: true,
          // Rika's stream upgrades through the same proxy; the backend compares Origin exactly.
          configure: (proxy) => { for (const event of ["proxyReq", "proxyReqWs"]) proxy.on(event, (request) => request.setHeader("Origin", origin)); },
        },
      },
    },
  });
  await server.listen();
  base = server.resolvedUrls.local[0];
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
});
after(async () => {
  await browser?.close();
  await server?.close();
  backend?.kill();
});

/** A returning user's profile on `hash` with `theme` applied. */
async function open(hash, theme) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  await authorize(context, secret);
  await context.route("**/api/account", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { configured: false, identity: null, onboarding: { welcome_completed: true, tutorial_completed: true } } })
      : route.continue(),
  );
  await routeBuild(context, { theme: { base: theme } });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL(`#${hash}`, base).href);
  return { page, problems, context };
}

/** Every visible element that draws text, with its face and style; editor content and em/i are content, not chrome. */
const inventory = (page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    const items = [];
    for (const node of document.querySelectorAll("body *")) {
      if (node.closest("[contenteditable], em, i, cite")) continue;
      const drawsText = [...node.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && child.textContent.trim())
        || node.matches("input:not([type=checkbox], [type=radio], [type=range], [type=color], [type=hidden]), textarea, select");
      if (!drawsText) continue;
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      if (!rect.width || !rect.height || style.visibility === "hidden" || node.closest("[hidden], [inert]")) continue;
      items.push({
        text: (node.textContent || node.getAttribute("placeholder") || node.tagName).trim().slice(0, 40),
        tag: node.tagName,
        family: style.fontFamily.split(",")[0].replace(/["']/g, "").trim(),
        italic: style.fontStyle !== "normal",
        wordmark: Boolean(node.closest(".wordmark")),
        figure: Boolean(node.closest(".figure")),
      });
    }
    return items;
  });

const SCREENS = ["notes", "calendar", "settings", "today"];

for (const theme of ["kitty", "liquid-glass"]) {
  // Mono stays inside code; the pixel face draws a page's one big number (`.figure`), Fredoka the wordmark.
  const FACES = [TEXT_FACE[theme], "JetBrains Mono Variable"];
  describe(`type system on ${theme}`, () => {
    for (const screen of SCREENS) {
      test(`${screen}: no italic chrome, the theme's text face (and mono in code) plus the wordmark`, async () => {
        const { page, problems, context } = await open(screen, theme);
        await page.locator("#main-content h1").first().waitFor();
        await page.waitForTimeout(1200);
        const items = await inventory(page);
        assert.ok(items.length > 10, `only ${items.length} text elements found`);
        const italic = items.filter((item) => item.italic);
        assert.deepEqual(italic, [], "italic chrome");
        const faces = new Set(items.filter((item) => !item.wordmark && !item.figure).map((item) => item.family));
        assert.ok(faces.size <= 2, `${faces.size} faces: ${[...faces].join(", ")}`);
        for (const face of faces) assert.ok(FACES.includes(face), `${face} is not ${theme}'s text face or mono (${items.find((item) => item.family === face && !item.wordmark)?.text})`);
        const wordmark = items.filter((item) => item.wordmark);
        for (const item of wordmark) assert.ok(item.family === "Fredoka Variable" || FACES.includes(item.family));
        assert.ok(items.filter((item) => item.family === "Fredoka Variable").every((item) => item.wordmark), "Fredoka outside the wordmark");
        assert.deepEqual(problems, []);
        await context.close();
      });
    }
  });
}
