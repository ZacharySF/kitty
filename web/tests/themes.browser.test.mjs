// The theme engine (design Q11) in a real browser: every bundled theme on the app's own sidebar
// and page header round a page of shared controls (tests/themeHarness.js; synthetic content
// only). Per theme it checks AA contrast of text, the current place and tab, and selected and
// pressed controls over the theme's brightest backdrop pixel, that the theme's surface style
// really applies, and the focus ornament; that only a drawn frame moves the layout; then that
// Reduce motion (setting and OS) stops theme motion and that switching themes swaps the
// motif layer without a reload. Last, every theme's frame rate and scrolling stay within
// Blossom's budget (the former default) measured in the same run, and SPEED's painted art renders in WebKit (the
// desktop app's engine; skipped when Playwright has no WebKit).
// Run from web/ with Node >=22 and a matching Playwright Chromium (and WebKit):
// PLAYWRIGHT_BROWSERS_PATH=<Nix playwright-driver.browsers store path> \
// PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true node --test tests/themes.browser.test.mjs
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium, webkit } from "playwright-core";
import { THEMES } from "../src/lib/themes/catalog.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const VIEWPORT = { width: 1100, height: 760 };
/** Themes that ship a motif module (lib/themes/<id>/). */
const MODULES = ["kitty", "blossom", "liquid-glass", "scythe", "speed", "c", "red", "pretti", "bloodluxe", "halfblood", "aero", "cram-sky", "sky", "desktop"];
/** Themes whose art shows behind every page (contract.ts `through`) and keep Black's type and sizes. */
const THROUGH = THEMES.filter((theme) => theme.through).map((theme) => theme.id);
/** Through themes with no `--page-fill` of their own (cover.css gives c and BloodLuxe one): plain text in `main`
 *  stands on the art itself, read only by the halo (engine.css `--halo`, a dark text-shadow). */
const HALO_ONLY = ["cram-sky", "sky", "desktop"];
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

/**
 * Opens the harness on `theme` (saved before the first load, as a returning user).
 * `view`: the open page ("today", "calendar", "notes" or "rika" for Chat), forwarded to ThemeLayer as `?page=`.
 * `covers`/`desktopLook`: seed `window.__coverStub`, read by buildStub.js, so a cover theme or Your desktop
 * never reaches a real network in a test (tests/buildStub.js).
 */
async function harness(theme, { reducedMotion = "no-preference", appearance, query = "", engine = browser, view, covers, desktopLook } = {}) {
  const context = await engine.newContext({ viewport: VIEWPORT, reducedMotion });
  await context.addInitScript(
    ([id, look, coverStub]) => {
      localStorage.setItem("kitty.theme", id);
      if (look) localStorage.setItem("kitty.appearance", JSON.stringify(look));
      if (coverStub) window.__coverStub = coverStub;
    },
    [theme, appearance, covers || desktopLook ? { covers, desktopLook } : null],
  );
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  const withPage = view ? `${query}${query.includes("?") ? "&" : "?"}page=${view}` : query;
  await page.goto(new URL(`tests/theme-harness.html${withPage}`, base).href, { timeout: 60_000 });
  await page.waitForFunction(() => !!window.themeHarness, null, { timeout: 60_000 });
  await settled(page, theme);
  return { page, problems, context };
}

/** Waits until `id` is applied and its motif module (if any) has loaded. */
async function settled(page, id) {
  await page.waitForFunction(
    ([theme, hasModule]) =>
      document.documentElement.dataset.theme === theme &&
      (hasModule ? document.documentElement.dataset.themeMotif === theme : !document.documentElement.dataset.themeMotif),
    [id, MODULES.includes(id)],
  );
  // Fonts, the lazily loaded motif stylesheet and the art's rendered images settle before measuring.
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
  await page.evaluate(() => Promise.all([...document.querySelectorAll(".theme-art img")].map((image) => image.decode().catch(() => {}))));
}

async function switchTheme(page, id) {
  await page.evaluate((theme) => window.themeHarness.setTheme(theme), id);
  await settled(page, id);
}

/**
 * The brightest and darkest pixels of the backdrop alone (art included): the specimen is
 * hidden, the page screenshotted, and the image scanned in the page.
 */
async function backdropExtremes(page) {
  // The frame paints above content at the window's edges, never behind text: it is not backdrop.
  const hide = (opacity) => page.evaluate((value) => document.querySelectorAll("#specimen, .theme-frame").forEach((node) => (node.style.opacity = value)), opacity);
  await hide("0");
  const shot = (await page.screenshot()).toString("base64");
  await hide("");
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
    const lin = (value) => ((value /= 255) <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    let bright = { l: -1 }, dark = { l: 2 };
    for (let index = 0; index < pixels.length; index += 4) {
      const [r, g, b] = [pixels[index], pixels[index + 1], pixels[index + 2]];
      const l = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      if (l > bright.l) bright = { l, rgb: [r, g, b] };
      if (l < dark.l) dark = { l, rgb: [r, g, b] };
    }
    return [bright.rgb, dark.rgb];
  }, shot);
}

/**
 * Worst-case contrast of each `[data-sample]` (and the parts named below) over each
 * backdrop extreme: every background layer between the element and <body> is composited
 * (colours, and for gradients the stop that is worst for the text).
 */
function sampleContrasts(page, backdrops) {
  return page.evaluate((grounds) => {
    const probe = document.createElement("span");
    document.body.append(probe);
    /** Any computed colour → [r, g, b, a] in 0–255 / 0–1, via the canvas's own parser. */
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const rgba = (css) => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = "#000";
      canvas.fillStyle = css;
      canvas.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = (top, bottom) => top.slice(0, 3).map((value, index) => value * top[3] + bottom[index] * (1 - top[3]));
    const lin = (value) => ((value /= 255) <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    const COLOUR = /(?:rgba?|color|hsla?|oklch|oklab|lab|lch)\([^()]*(?:\([^()]*\)[^()]*)*\)|#[0-9a-f]{3,8}\b|transparent/gi;
    const named = { "page title": ".page-head h1", "current place": '.place[aria-current="page"] .label', place: ".place:not([aria-current]) .label", "current tab": '.tab[aria-current="page"]', tab: ".tab:not([aria-current])", "pressed segment": '.select-segments [aria-pressed="true"]' };
    const samples = [...document.querySelectorAll("[data-sample]"), ...Object.entries(named).map(([label, selector]) => Object.assign(document.querySelector(selector), { sampleName: label }))];
    probe.remove();
    const results = [];
    for (const element of samples) {
      const label = element.dataset.sample ?? element.sampleName;
      const chain = [];
      for (let node = element; node && node !== document.body; node = node.parentElement) {
        // A pane's surface is a layer under it (engine.css).
        if (node.matches(".pane")) chain.unshift(getComputedStyle(node, "::before"));
        chain.unshift(getComputedStyle(node));
      }
      const text = rgba(getComputedStyle(element).color);
      let worst = Infinity;
      for (const ground of grounds) {
        let bg = ground;
        for (const style of chain) {
          bg = over(rgba(style.backgroundColor), bg);
          // Gradient layers, painted bottom-up (CSS lists the top layer first).
          const sizes = style.backgroundSize.split(/,(?![^()]*\))/);
          for (const [index, layer] of [...style.backgroundImage.split(/,(?![^()]*\))/).entries()].reverse()) {
            // A layer of a size of its own is a mark (a blade, a swipe), not the ground.
            if (!layer.includes("gradient") || /px/.test(sizes[index] ?? "")) continue;
            const stops = layer.match(COLOUR) ?? [];
            if (!stops.length) continue;
            const candidates = stops.map((stop) => over(rgba(stop), bg));
            bg = candidates.reduce((pick, candidate) => (ratio(over(text, candidate), candidate) < ratio(over(text, pick), pick) ? candidate : pick));
          }
        }
        worst = Math.min(worst, ratio(over(text, bg), bg));
      }
      results.push({ label, ratio: Math.round(worst * 100) / 100 });
    }
    return results;
  }, backdrops);
}

describe("every theme keeps text and selections readable and owns its surfaces", () => {
  // Halo-only through themes (cram-sky, sky, desktop) have no `--page-fill`: plain text in `main` is read by a
  // text-shadow over the art's own pixels, which this algorithmic (computed-style) check cannot see. They get their
  // own painted measurement below ("art behind every page reads over itself").
  for (const theme of THEMES.filter((entry) => !HALO_ONLY.includes(entry.id))) {
    test(`${theme.label}: AA text, selected and pressed controls over its brightest backdrop`, async () => {
      const { page, problems, context } = await harness(theme.id);
      const grounds = await backdropExtremes(page);
      const results = await sampleContrasts(page, grounds);
      assert.ok(results.length >= 13, `only ${results.length} samples`);
      const failing = results.filter((result) => result.ratio < 4.5);
      assert.deepEqual(failing, [], `${theme.label}: below 4.5:1 over backdrop ${JSON.stringify(grounds)}`);
      assert.deepEqual(problems, []);
      await context.close();
    });

    test(`${theme.label}: its ${theme.surface.style} surface, ${theme.focus} focus and ${theme.selection} selection apply`, async () => {
      const { page, problems, context } = await harness(theme.id);
      const html = await page.evaluate(() => ({ ...document.documentElement.dataset }));
      assert.equal(html.themeSurface, theme.surface.style);
      assert.equal(html.themeFocus, theme.focus);
      assert.equal(html.themeSelection, theme.selection);
      const surface = await page.locator("[data-surface-sample]").evaluate((panel) => {
        const style = getComputedStyle(panel, "::before");
        return {
          blur: style.backdropFilter,
          background: style.backgroundColor,
          image: style.backgroundImage,
          radius: parseFloat(style.borderTopLeftRadius),
          shadow: style.boxShadow,
        };
      });
      const alpha = (colour) => (colour.startsWith("rgba") ? parseFloat(colour.split(",")[3]) : colour === "transparent" ? 0 : 1);
      assert.equal(surface.radius, theme.surface.radius, `${theme.label} panel radius`);
      if (theme.surface.style === "glass") {
        assert.ok(alpha(surface.background) < 1 || /gradient/.test(surface.image), "glass is see-through");
      } else {
        assert.equal(surface.blur, "none", `${theme.surface.style} surfaces are not frosted`);
      }
      if (theme.surface.style === "paper") {
        assert.match(surface.image, /url\(/, "paper has grain");
      }
      if (theme.surface.style === "flat") assert.equal(alpha(surface.background), 1, "flat surfaces are opaque");
      if (theme.surface.style === "frame") {
        assert.ok(surface.radius <= 3, "frames have square corners");
        assert.match(surface.shadow, /inset/, "frames draw a second hairline inside");
      }

      // Keyboard focus: at least a 2px ring, plus the theme's ornament.
      await page.locator("[data-focus-target]").focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      const focus = await page.evaluate(() => {
        const active = document.activeElement;
        const style = getComputedStyle(active);
        const overlay = document.querySelector(".theme-focus");
        const box = active.getBoundingClientRect();
        const ring = overlay?.getBoundingClientRect();
        return {
          outline: parseFloat(style.outlineWidth) * (style.outlineStyle === "none" ? 0 : 1),
          overlay: overlay && !overlay.hidden ? overlay.dataset.focusStyle : null,
          around: ring ? ring.left <= box.left && ring.right >= box.right && ring.top <= box.top && ring.bottom >= box.bottom : false,
          before: overlay ? getComputedStyle(overlay, "::before").content : "none",
        };
      });
      assert.ok(focus.outline >= 2, `${theme.label}: focus ring ${focus.outline}px`);
      if (["petal", "bracket", "glow"].includes(theme.focus)) {
        assert.equal(focus.overlay, theme.focus, `${theme.label}: the ${theme.focus} focus ornament shows`);
        assert.ok(focus.around, "the ornament surrounds the focused control");
        assert.notEqual(focus.before, "none");
      } else assert.equal(focus.overlay, null, "the plain ring needs no ornament");
      assert.deepEqual(problems, []);
      await context.close();
    });
  }
});

describe("a theme leaves the layout alone", () => {
  /** Where the harness's page parts stand, from the main pane's corner; a frame may only move the pane itself. */
  const boxes = (page) =>
    page.evaluate(() => {
      const main = document.querySelector("main").getBoundingClientRect();
      const at = (selector) => { const box = document.querySelector(selector).getBoundingClientRect(); return [box.left - main.left, box.top - main.top, box.height].map(Math.round); };
      return { head: at(".page-head"), tick: at("[data-tick]"), task: at("main label"), primary: at("main .button.primary"), option: at('[role="option"]') };
    });

  test("ornaments, marks and frames move nothing inside a pane; a phone has no frame", async () => {
    const { page, problems, context } = await harness("harness");
    const plain = await boxes(page);
    // Kitty, and every through theme (which keeps Black's type and sizes too, contract.ts), are their own rows.
    for (const id of MODULES.filter((id) => id !== "kitty" && !THROUGH.includes(id))) {
      await switchTheme(page, id);
      assert.deepEqual(await boxes(page), plain, id);
    }
    for (const id of ["red", "halfblood"]) {
      await switchTheme(page, id);
      const inset = () => page.locator("#specimen").evaluate((node) => parseFloat(getComputedStyle(node).paddingLeft));
      await page.setViewportSize(VIEWPORT);
      assert.ok((await inset()) > 8, `${id} steps inside its frame`);
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(await inset(), 8, `${id} on a phone`);
      assert.equal(await page.locator(".theme-frame").evaluate((node) => getComputedStyle(node).display), "none");
      await page.setViewportSize(VIEWPORT);
    }
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("theme motion yields to Reduce motion", () => {
  /** Motion probes: the motion token, a fresh bloom on the tick, the art's ambient animation. */
  async function motion(page) {
    await page.locator("[data-tick]").uncheck();
    await page.locator("[data-tick]").check();
    return page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      const animated = [...document.querySelectorAll(".theme-art, .theme-art *, [data-tick]")]
        .flatMap((node) => [getComputedStyle(node), getComputedStyle(node, "::before"), getComputedStyle(node, "::after")])
        .concat([getComputedStyle(document.body, "::before")])
        .filter((style) => style.animationName !== "none" && parseFloat(style.animationDuration) > 0).length;
      const button = getComputedStyle(document.querySelector("[data-focus-target]"));
      return { ms: root.getPropertyValue("--motion-ms").trim(), animated, transition: button.transitionDuration };
    });
  }

  // These stand still: nothing of theirs moves but the app's own transitions.
  const STILL = ["kitty", "aero", "liquid-glass", "c", "desktop"];
  // bloodluxe (WebGL), cram-sky (Web Animations and two workers) and sky (canvas, on an interval) move in ways a CSS
  // `animation` can never show up as; they get their own check below ("art behind every page stops…").
  const OWN_MOTION_CHECK = ["bloodluxe", "cram-sky", "sky"];
  for (const id of MODULES.filter((id) => !STILL.includes(id) && !OWN_MOTION_CHECK.includes(id))) {
    test(`${id}: ambient and transition motion stop under the setting and the OS preference`, async () => {
      const theme = THEMES.find((entry) => entry.id === id);
      const expected = { calm: "320ms", fluid: "240ms", snappy: "120ms" }[theme.motion];
      const live = await harness(id);
      const moving = await motion(live.page);
      assert.equal(moving.ms, expected);
      assert.ok(moving.animated > 0, `${id} has no theme motion to stop`);
      await live.context.close();

      for (const [name, options] of [
        ["Settings → Reduce motion", { appearance: { motion: "reduced" } }],
        ["prefers-reduced-motion", { reducedMotion: "reduce" }],
      ]) {
        const { page, problems, context } = await harness(id, options);
        const still = await motion(page);
        assert.equal(still.ms, "0ms", `${name}: motion token`);
        assert.equal(still.animated, 0, `${name}: animations still running`);
        assert.ok(still.transition.split(",").every((value) => parseFloat(value) === 0), `${name}: transitions ${still.transition}`);
        assert.deepEqual(problems, []);
        await context.close();
      }
    });
  }
});

describe("switching themes swaps the motif layer without a reload", () => {
  test("Blossom → Liquid Glass → Harness → Blossom", async () => {
    const { page, problems, context } = await harness("blossom");
    await page.evaluate(() => (window.__sameDocument = true));
    const motif = () =>
      page.evaluate(() => {
        const tick = getComputedStyle(document.querySelector("[data-tick]"), "::after");
        return {
          art: document.querySelector(".theme-art")?.dataset.themeArt ?? null,
          motif: document.documentElement.dataset.themeMotif ?? null,
          tick: `${tick.backgroundImage} ${tick.maskImage ?? ""}`,
          empty: document.querySelector(".kitty-empty [data-empty-art]")?.dataset.emptyArt ?? null,
          loader: document.querySelector(".kitty-loader [data-loader-art]")?.dataset.loaderArt ?? null,
        };
      });

    const kitty = await motif();
    assert.equal(kitty.art, "blossom", "blossom backdrop");
    assert.equal(kitty.motif, "blossom");
    assert.match(kitty.tick, /themes\/blossom/, "blossom tick");
    assert.equal(kitty.empty, "blossom");
    assert.equal(kitty.loader, "blossom");

    await switchTheme(page, "liquid-glass");
    const glass = await motif();
    assert.equal(glass.art, "liquid-glass");
    assert.doesNotMatch(glass.tick, /themes\//, "no blossom tick on glass");
    assert.equal(glass.empty, "liquid-glass");

    await switchTheme(page, "harness");
    const plain = await motif();
    assert.deepEqual([plain.art, plain.motif, plain.empty, plain.loader], [null, null, "default", "default"], "Harness has no motif module");

    await switchTheme(page, "blossom");
    const back = await motif();
    assert.equal(back.art, "blossom");
    assert.equal(back.empty, "blossom");

    assert.equal(await page.evaluate(() => window.__sameDocument), true, "the page did not reload");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Appearance → Theme motif off hides Blossom's marks but keeps its glass", async () => {
    const { page, problems, context } = await harness("blossom", { appearance: { motif: false } });
    const state = await page.evaluate(() => ({
      tick: getComputedStyle(document.querySelector("[data-tick]"), "::after").maskImage,
      blur: getComputedStyle(document.querySelector("[data-surface-sample]"), "::before").backdropFilter,
    }));
    assert.doesNotMatch(state.tick, /themes\//);
    assert.match(state.blur, /blur\(/);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("Q12 themes: SPEED and red own their motif layers", () => {
  // c no longer has a frame, bullet or tick of its own (it wears its album cover instead, checked below in
  // "c and BloodLuxe wear their album covers"): what is left of this case is SPEED and red.
  /** The motif as the harness shows it now: art, frame, bullet, tick, empty and loader art. */
  const marks = (page) =>
    page.evaluate(() => {
      const tick = getComputedStyle(document.querySelector("[data-tick]"), "::after");
      const dot = getComputedStyle(document.querySelector("span.dot"));
      const visible = (node) => !!node && getComputedStyle(node).display !== "none" && getComputedStyle(node).visibility !== "hidden";
      return {
        art: document.querySelector(".theme-art")?.dataset.themeArt ?? null,
        frame: document.querySelector(".theme-frame")?.dataset.themeFrame ?? null,
        ornaments: [...document.querySelectorAll(".theme-art [data-ornament], .theme-frame [data-ornament]")].filter(visible).length,
        bullet: dot.maskImage,
        tick: `${tick.backgroundImage} ${tick.maskImage}`,
        empty: document.querySelector(".kitty-empty [data-empty-art]")?.dataset.emptyArt ?? null,
        loader: document.querySelector(".kitty-loader [data-loader-art]")?.dataset.loaderArt ?? null,
      };
    });
  const FRAMED = { speed: null, red: "red" };

  test("SPEED → red → SPEED swaps art, frame, bullets, ticks, empty and loader art without a reload", async () => {
    const { page, problems, context } = await harness("speed");
    await page.evaluate(() => (window.__sameDocument = true));
    const seen = {};
    for (const id of ["speed", "red", "speed"]) {
      if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== id) await switchTheme(page, id);
      const now = await marks(page);
      assert.equal(now.art, id, `${id} background art`);
      assert.equal(now.frame, FRAMED[id], `${id} frame`);
      assert.ok(now.ornaments > 0, `${id} ornaments`);
      assert.match(now.bullet, /url\(/, `${id} bullet`);
      assert.match(now.tick, new RegExp(`themes/${id}`), `${id} tick`);
      assert.equal(now.empty, id, `${id} empty-state art`);
      assert.equal(now.loader, id, `${id} loader art`);
      if (seen[id]) assert.deepEqual(now, seen[id], `${id} looks the same after the round trip`);
      seen[id] = now;
    }
    // Two different worlds, not one motif recoloured.
    for (const key of ["bullet", "tick"]) assert.equal(new Set(["speed", "red"].map((id) => seen[id][key])).size, 2, `${key} differs per theme`);
    assert.equal(await page.evaluate(() => window.__sameDocument), true, "the page did not reload");
    assert.deepEqual(problems, []);
    await context.close();
  });

  for (const id of ["speed", "red"]) {
    test(`${id}: Theme motif off hides its marks and ornaments but keeps its surfaces and art`, async () => {
      const { page, problems, context } = await harness(id, { appearance: { motif: false } });
      const off = await marks(page);
      const theme = THEMES.find((entry) => entry.id === id);
      assert.doesNotMatch(off.bullet, /url\(/);
      assert.doesNotMatch(off.tick, /themes\//);
      assert.equal(off.ornaments, 0, "ornaments hidden");
      assert.equal(off.art, id, "the background art stays");
      const surface = await page.locator("[data-surface-sample]").evaluate((panel) => getComputedStyle(panel).borderTopLeftRadius);
      assert.equal(parseFloat(surface), theme.surface.radius, "the surface stays");
      assert.equal(await page.evaluate(() => document.documentElement.dataset.themeSurface), theme.surface.style);
      assert.deepEqual(problems, []);
      await context.close();
    });
  }

  test("SPEED is a light theme: dark ink, light panels, a light colour scheme for native controls", async () => {
    const { page, problems, context } = await harness("speed");
    const look = await page.evaluate(() => {
      const lin = (value) => ((value /= 255) <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
      const lum = (css) => {
        const [r, g, b] = css.match(/[\d.]+/g).map(Number);
        return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      };
      const panel = document.querySelector("[data-surface-sample]");
      return {
        scheme: getComputedStyle(document.documentElement).colorScheme,
        ink: lum(getComputedStyle(panel.querySelector("[data-sample=body]")).color),
        panel: lum(getComputedStyle(panel, "::before").backgroundColor),
      };
    });
    assert.equal(look.scheme, "light");
    assert.ok(look.ink < 0.05, `ink luminance ${look.ink}`);
    assert.ok(look.panel > 0.8, `panel luminance ${look.panel}`);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("pretti, BloodLuxe and half blood own their motif layers", () => {
  const layers = (page) =>
    page.evaluate(() => {
      const frame = document.querySelector(".theme-frame");
      const dot = getComputedStyle(document.querySelector("span.dot"));
      return {
        art: document.querySelector(".theme-art")?.dataset.themeArt ?? null,
        frame: frame && getComputedStyle(frame.querySelector("[data-ornament]")).display !== "none" ? frame.dataset.themeFrame : null,
        bullet: dot.maskImage ?? dot.webkitMaskImage,
        empty: document.querySelector(".kitty-empty [data-empty-art]")?.dataset.emptyArt ?? null,
        loader: document.querySelector(".kitty-loader [data-loader-art]")?.dataset.loaderArt ?? null,
        surface: getComputedStyle(document.querySelector("[data-surface-sample]"), "::before").background,
      };
    });

  test("pretti → BloodLuxe → half blood → Blossom swaps art, frame, bullets, loader and empty art", async () => {
    const { page, problems, context } = await harness("pretti");
    await page.evaluate(() => (window.__sameDocument = true));

    const pretti = await layers(page);
    assert.equal(pretti.art, "pretti", "airbrushed graffiti ground");
    assert.equal(pretti.frame, null, "pretti closes in with a vignette, not a frame");
    assert.match(pretti.bullet, /url\(/, "heart and star bullets");
    assert.equal(pretti.loader, "pretti", "spiral loader");
    assert.equal(pretti.empty, "pretti", "butterfly empty state");
    assert.ok(await page.locator('[data-loader-art="pretti"] .spiral').count(), "the loader is a spiral");

    await switchTheme(page, "bloodluxe");
    const luxe = await layers(page);
    assert.equal(luxe.art, "bloodluxe", "the cover, not a drawn mountain");
    assert.equal(luxe.frame, null, "no barbed wire any more: the cover is the ground now");
    assert.doesNotMatch(luxe.bullet ?? "", /url\(/, "no pretti hearts, and no bullet mark of its own either");
    assert.equal(luxe.empty, "bloodluxe");
    assert.equal(luxe.loader, "bloodluxe");

    await switchTheme(page, "halfblood");
    const half = await layers(page);
    assert.equal(half.art, "halfblood", "ultramarine cloud field");
    assert.equal(half.frame, "halfblood", "bone filigree frame");
    assert.equal(half.empty, "halfblood");
    assert.equal(half.loader, "halfblood");
    assert.ok(await page.locator('[data-theme-art="halfblood"] :is(.sun, .moon)').count() >= 2, "sun-eye and crescent-moon ornaments");

    await switchTheme(page, "blossom");
    const back = await layers(page);
    assert.deepEqual([back.art, back.frame, back.empty], ["blossom", null, "blossom"]);

    assert.equal(await page.evaluate(() => window.__sameDocument), true, "the page did not reload");
    assert.deepEqual(problems, []);
    await context.close();
  });

  for (const id of ["pretti", "bloodluxe", "halfblood"]) {
    test(`${id}: Theme motif off hides its frame and marks but keeps its surfaces`, async () => {
      const on = await harness(id);
      const marked = await layers(on.page);
      await on.context.close();
      const { page, problems, context } = await harness(id, { appearance: { motif: false } });
      const plain = await layers(page);
      assert.equal(plain.frame, null, "no frame");
      assert.ok(!/url\(/.test(plain.bullet ?? ""), "plain bullets");
      assert.equal(plain.surface, marked.surface, "surfaces keep their fill");
      assert.equal(plain.art, id, "the backdrop stays (it is the ground, not a mark)");
      assert.deepEqual(problems, []);
      await context.close();
    });
  }
});

describe("c and BloodLuxe wear their album covers (server/src/looks/covers.rs; here, a fetch never reaches a real network: tests/buildStub.js stands in for it with a made-up 1x1 picture)", () => {
  /** Whether the theme's own art has something painted: a canvas inside its `.theme-art` layer. */
  const hasArt = (page, id) => page.evaluate((theme) => !!document.querySelector(`[data-theme-art="${theme}"] canvas`), id);

  for (const id of ["c", "bloodluxe"]) {
    test(`${id}: the right cover is fetched once (GET 404, POST, GET 200) and shown as its art`, async () => {
      const { page, problems, context } = await harness(id, { covers: { [id]: "missing" } });
      await page.waitForFunction((theme) => document.querySelector(`[data-theme-art="${theme}"] canvas`), id, { timeout: 5000 });
      assert.ok(await hasArt(page, id), `${id}: the cover is painted`);
      const posts = await page.evaluate(() => window.harnessBuild.coverPosts);
      assert.deepEqual(posts, { c: id === "c" ? 1 : 0, bloodluxe: id === "bloodluxe" ? 1 : 0 }, "fetched exactly once");
      assert.equal(await page.evaluate(() => window.themeHarness.error()), "", "no error shown");
      assert.deepEqual(problems, []);
      await context.close();
    });

    test(`${id}: a cover already kept from a run before is read once and never posted ("asks nobody")`, async () => {
      const { page, problems, context } = await harness(id, { covers: { [id]: "kept" } });
      await page.waitForFunction((theme) => document.querySelector(`[data-theme-art="${theme}"] canvas`), id, { timeout: 5000 });
      const posts = await page.evaluate(() => window.harnessBuild.coverPosts);
      assert.equal(posts[id] ?? 0, 0, `${id}: never posted, it was already kept`);
      assert.deepEqual(problems, []);
      await context.close();
    });

    test(`${id}: a cover that will not decode (the server kept something that is not a picture) leaves the art off, told once`, async () => {
      const { page, problems, context } = await harness(id, { covers: { [id]: "broken" } });
      await page.waitForFunction(() => window.themeHarness.error() !== "", null, { timeout: 5000 });
      assert.ok(!(await hasArt(page, id)), `${id}: nothing decodable, nothing painted`);
      assert.deepEqual(problems, [], "the failure is caught, not thrown to the page");
      await context.close();
    });

    test(`${id}: offline (fetching it refuses) leaves the art off, told once, without reaching a real host`, async () => {
      const { page, problems, context } = await harness(id, { covers: { [id]: "offline" } });
      await page.waitForFunction(() => window.themeHarness.error() !== "", null, { timeout: 5000 });
      assert.ok(!(await hasArt(page, id)), `${id}: nothing fetched, nothing painted`);
      const posts = await page.evaluate(() => window.harnessBuild.coverPosts);
      assert.equal(posts[id], 1, "asked once (and refused), not in a retry loop");
      assert.deepEqual(problems, []);
      await context.close();
    });

    test(`${id}: a failed fetch is asked again next time, not remembered as a permanent no`, async () => {
      const { page, problems, context } = await harness(id, { covers: { [id]: "offline" } });
      await page.waitForFunction(() => window.themeHarness.error() !== "", null, { timeout: 5000 });
      // The connection comes back: the stub now keeps it on the next ask.
      await page.evaluate((theme) => { window.harnessBuild.covers[theme] = "missing"; }, id);
      // Switching away and back remounts Art/EmptyArt/LoaderArt, so their effect calls `cover.load()` again.
      await switchTheme(page, "blossom");
      await switchTheme(page, id);
      await page.waitForFunction((theme) => document.querySelector(`[data-theme-art="${theme}"] canvas`), id, { timeout: 5000 });
      assert.ok(await hasArt(page, id), `${id}: the retry painted the cover`);
      assert.deepEqual(problems, []);
      await context.close();
    });
  }
});

describe("art behind every page stops while hidden, with less motion, or while it is not seen (contract.ts, stage.svelte.ts)", () => {
  /** Flips `document.hidden`, `document.fullscreenElement` or `<html data-panel-fullscreen>` and tells `stage` of it,
   *  the way a real tab switch, a real full screen and a real other panel filling the screen each would. */
  async function stand(page, trigger, on) {
    await page.evaluate(
      ([trigger, on]) => {
        const root = document.documentElement;
        if (trigger === "hidden") {
          Object.defineProperty(document, "hidden", { value: on, configurable: true });
          document.dispatchEvent(new Event("visibilitychange"));
        } else if (trigger === "fullscreen") {
          // One element filling the screen (as F11 or the app's own full screen puts the root, or a panel's own
          // full-screen element): `main` here. The root itself does not count (stage.svelte.ts `unseen`): a window
          // that is simply maximised is not "one thing filling the screen" over the art.
          Object.defineProperty(document, "fullscreenElement", { value: on ? document.querySelector("main") : null, configurable: true });
          document.dispatchEvent(new Event("fullscreenchange"));
        } else {
          root.toggleAttribute("data-panel-fullscreen", on);
          window.dispatchEvent(new Event("kitty-panel-fullscreen"));
        }
      },
      [trigger, on],
    );
  }
  const stillAttr = (page) => page.evaluate(() => document.querySelector(".theme-art")?.hasAttribute("data-still") ?? null);

  test("sky: the root itself filling the screen (a maximised window, not one panel) does not hold the art still", async () => {
    const { page, problems, context } = await harness("sky");
    await page.evaluate(() => {
      Object.defineProperty(document, "fullscreenElement", { value: document.documentElement, configurable: true });
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    await page.waitForTimeout(150);
    assert.equal(await stillAttr(page), false, "the root filling the screen is not one thing over the art");
    assert.deepEqual(problems, []);
    await context.close();
  });

  for (const trigger of ["hidden", "fullscreen", "panel"]) {
    test(`sky: data-still follows ${trigger} and its canvas stops drawing new frames, then resumes`, async () => {
      const { page, problems, context } = await harness("sky");
      // sky/Art.svelte always calls fillRect once per draw (to clear to black) in both its fast intro and its
      // steady 2 s pace, so a window a few seconds wide sees a new draw under either, and none while still. Only
      // the sky's own canvas counts: the harness's default loader (BrainCloud, sky has no LoaderArt of its own)
      // draws on its own canvas outside `.theme-art` constantly and must not be mistaken for the sky.
      await page.evaluate(() => {
        window.__fillRects = 0;
        const real = CanvasRenderingContext2D.prototype.fillRect;
        CanvasRenderingContext2D.prototype.fillRect = function (...args) {
          if (this.canvas.closest(".theme-art")) window.__fillRects++;
          return real.apply(this, args);
        };
      });
      const draws = () => page.evaluate(() => window.__fillRects);
      assert.equal(await stillAttr(page), false, "running at rest");
      const before = await draws();
      await page.waitForTimeout(2500);
      assert.ok((await draws()) > before, "drew while visible");

      await stand(page, trigger, true);
      await page.waitForTimeout(300); // the one draw a freeze shows before it holds still
      assert.equal(await stillAttr(page), true, `data-still under ${trigger}`);
      const frozen = await draws();
      await page.waitForTimeout(2500);
      assert.equal(await draws(), frozen, `no new frame while ${trigger}`);

      await stand(page, trigger, false);
      await page.waitForTimeout(300);
      assert.equal(await stillAttr(page), false, `data-still clears once ${trigger} ends`);
      const resumed = await draws();
      await page.waitForTimeout(2500);
      assert.ok((await draws()) > resumed, `drew again once ${trigger} ended`);
      assert.deepEqual(problems, []);
      await context.close();
    });
  }

  test("sky: Reduce motion (the setting) holds it still at the minute it was turned on", async () => {
    const { page, problems, context } = await harness("sky", { appearance: { motion: "reduced" } });
    assert.equal(await stillAttr(page), true, "still from the start");
    // The one picture it opens on is painted before this patch installs (it is still from the start), so the
    // count below starts at, and must stay, 0; the picture itself is shown by the canvas having real pixels.
    const nonBlack = await page.evaluate(() => {
      const canvas = document.querySelector(".theme-art canvas");
      const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      for (let index = 0; index < data.length; index += 4) if (data[index] || data[index + 1] || data[index + 2]) return true;
      return false;
    });
    assert.ok(nonBlack, "it still drew the one picture it opens on, stars and all");
    await page.evaluate(() => {
      window.__fillRects = 0;
      const real = CanvasRenderingContext2D.prototype.fillRect;
      CanvasRenderingContext2D.prototype.fillRect = function (...args) {
        if (this.canvas.closest(".theme-art")) window.__fillRects++;
        return real.apply(this, args);
      };
    });
    assert.equal(await page.evaluate(() => window.__fillRects), 0, "nothing drawn since (the patch missed the one draw that already happened)");
    await page.waitForTimeout(2500);
    assert.equal(await page.evaluate(() => window.__fillRects), 0, "and never another");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("bloodluxe: its flowing sky (WebGL) stops drawing while hidden and resumes once shown again", async () => {
    const { page, problems, context } = await harness("bloodluxe", { covers: { bloodluxe: "kept" } });
    await page.waitForFunction(() => document.querySelector('[data-theme-art="bloodluxe"] canvas'), null, { timeout: 5000 });
    await page.evaluate(() => {
      window.__draws = 0;
      const real = WebGLRenderingContext.prototype.drawArrays;
      WebGLRenderingContext.prototype.drawArrays = function (...args) {
        window.__draws++;
        return real.apply(this, args);
      };
    });
    const draws = () => page.evaluate(() => window.__draws);
    const before = await draws();
    await page.waitForTimeout(500);
    assert.ok((await draws()) > before, "the sky flows while shown");

    await stand(page, "hidden", true);
    await page.waitForTimeout(150);
    assert.equal(await stillAttr(page), true);
    const frozen = await draws();
    await page.waitForTimeout(500);
    assert.equal(await draws(), frozen, "no new WebGL frame while hidden");

    await stand(page, "hidden", false);
    await page.waitForTimeout(150);
    const resumed = await draws();
    await page.waitForTimeout(500);
    assert.ok((await draws()) > resumed, "flowing again once shown");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("CRAM's sky: its drift and twinkle move by a beat moving their currentTime on, not by playing; that beat (and the shooting star and comet, which do play) stop under Reduce motion and while hidden", async () => {
    // Drift and twinkle carry no `id` and stay `paused` by playState even while they move (Art.svelte: a 20/s beat
    // moves their `currentTime` on instead, half the processor cost); only the shooting star and comet (`id` set)
    // play and pause in the ordinary way.
    const slowTime = (page) =>
      page.evaluate(() =>
        document.querySelector(".theme-art").getAnimations({ subtree: true }).filter((run) => !run.id).reduce((sum, run) => sum + (run.currentTime ?? 0), 0),
      );
    const slowCount = (page) => page.evaluate(() => document.querySelector(".theme-art").getAnimations({ subtree: true }).filter((run) => !run.id).length);

    const { page, problems, context } = await harness("cram-sky", { appearance: { motion: "reduced" } });
    // Reduced from the start: drift and twinkle are never created at all (not paused, absent), as sky's canvas is.
    assert.equal(await slowCount(page), 0, "no drift or twinkle exists under Reduce motion");
    assert.equal(await stillAttr(page), true);
    assert.deepEqual(problems, []);
    await context.close();

    const { page: live, problems: liveProblems, context: liveContext } = await harness("cram-sky");
    assert.ok((await slowCount(live)) > 0, "drift and twinkle exist without Reduce motion");
    const before = await slowTime(live);
    await live.waitForTimeout(300);
    assert.ok((await slowTime(live)) > before, "the beat moves them on while shown");

    await stand(live, "hidden", true);
    await live.waitForTimeout(200);
    const frozen = await slowTime(live);
    await live.waitForTimeout(300);
    assert.equal(await slowTime(live), frozen, "the beat stops moving them once the window is hidden");

    await stand(live, "hidden", false);
    await live.waitForTimeout(200);
    const resumed = await slowTime(live);
    await live.waitForTimeout(300);
    assert.ok((await slowTime(live)) > resumed, "and moves them on again once shown");
    assert.deepEqual(liveProblems, []);
    await liveContext.close();
  });
});

describe("the art goes out on an empty page, not Home (stage.svelte.ts stage.empty; c and BloodLuxe's own figure, data-figure)", () => {
  const artOpacity = (page, id) =>
    page.evaluate((theme) => getComputedStyle(document.querySelector(`[data-theme-art="${theme}"]`).firstElementChild).opacity, id);

  for (const id of ["c", "bloodluxe"]) {
    test(`${id}: once its figure is on screen on a page that is not Home, the art behind it goes out`, async () => {
      const { page, problems, context } = await harness(id, { view: "goals", covers: { [id]: "kept" } });
      await page.locator("[data-figure]").waitFor({ timeout: 5000 });
      await page.waitForFunction(
        (theme) => getComputedStyle(document.querySelector(`[data-theme-art="${theme}"]`).firstElementChild).opacity === "0",
        id,
        { timeout: 5000 },
      );
      assert.equal(await artOpacity(page, id), "0");
      assert.deepEqual(problems, []);
      await context.close();
    });

    test(`${id}: on Home, the same figure on screen does not take the art out`, async () => {
      const { page, problems, context } = await harness(id, { covers: { [id]: "kept" } }); // default view "today"
      await page.locator("[data-figure]").waitFor({ timeout: 5000 });
      await page.waitForTimeout(400);
      assert.notEqual(await artOpacity(page, id), "0", "Home keeps its art, even with the figure on screen");
      assert.deepEqual(problems, []);
      await context.close();
    });
  }

  test("bloodluxe: its WebGL loop stops once the art goes out, and resumes once the figure leaves the screen", async () => {
    const { page, problems, context } = await harness("bloodluxe", { view: "goals", covers: { bloodluxe: "kept" } });
    await page.waitForFunction(() => document.querySelector('[data-theme-art="bloodluxe"] canvas'), null, { timeout: 5000 });
    await page.evaluate(() => {
      window.__draws = 0;
      const real = WebGLRenderingContext.prototype.drawArrays;
      WebGLRenderingContext.prototype.drawArrays = function (...args) {
        window.__draws++;
        return real.apply(this, args);
      };
    });
    const draws = () => page.evaluate(() => window.__draws);
    await page.locator("[data-figure]").waitFor({ timeout: 5000 });
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector('[data-theme-art="bloodluxe"]').firstElementChild).opacity === "0",
      null,
      { timeout: 5000 },
    );
    await page.waitForTimeout(200);
    const frozen = await draws();
    await page.waitForTimeout(600);
    assert.equal(await draws(), frozen, "no new WebGL frame while the art is out, empty");
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("art behind every page reads over itself on Home, Calendar, Notes and Chat (cram-sky, sky, Your desktop: no page ground of their own, only the halo text-shadow, engine.css --halo)", () => {
  /** Worst-case contrast of each selector's own painted result: its text made transparent (so only whatever lies
   *  behind it, shadow included, is left), the brightest twentieth (95th percentile) of the pixels under its box,
   *  against the colour the text would have read in. */
  async function paintedContrast(page, selectors) {
    const boxes = await page.evaluate(
      (list) =>
        list.map((selector) => {
          const el = document.querySelector(selector);
          const ink = getComputedStyle(el).color;
          el.style.color = "transparent";
          const box = el.getBoundingClientRect();
          return { selector, ink, left: box.left, top: box.top, width: box.width, height: box.height };
        }),
      selectors,
    );
    const shot = (await page.screenshot()).toString("base64");
    await page.evaluate((list) => list.forEach((selector) => (document.querySelector(selector).style.color = "")), selectors);
    return page.evaluate(
      async ([data, measured]) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0);
        const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
        const rgb = (css) => {
          probe.clearRect(0, 0, 1, 1);
          probe.fillStyle = "#000";
          probe.fillStyle = css;
          probe.fillRect(0, 0, 1, 1);
          return [...probe.getImageData(0, 0, 1, 1).data.slice(0, 3)];
        };
        const lin = (value) => ((value /= 255) <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
        const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
        const dpr = devicePixelRatio || 1;
        return measured.map(({ selector, ink, left, top, width, height }) => {
          const { data: pixels } = context.getImageData(
            Math.max(0, Math.round(left * dpr)), Math.max(0, Math.round(top * dpr)),
            Math.max(1, Math.round(width * dpr)), Math.max(1, Math.round(height * dpr)),
          );
          const lums = [];
          for (let index = 0; index < pixels.length; index += 4) lums.push(lum([pixels[index], pixels[index + 1], pixels[index + 2]]));
          lums.sort((a, b) => a - b);
          const brightest = lums[Math.min(lums.length - 1, Math.floor(lums.length * 0.95))];
          const inkLum = lum(rgb(ink));
          const [hi, lo] = [brightest, inkLum].sort((a, b) => b - a);
          return { selector, ratio: Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100 };
        });
      },
      [shot, boxes],
    );
  }

  const SAMPLES = ['[data-sample="body"]', '[data-sample="muted"]', '[data-sample="dim"]', '[data-sample="error"]', ".page-head h1"];
  for (const id of HALO_ONLY) {
    for (const view of ["today", "calendar", "notes", "rika"]) {
      test(`${THEMES.find((entry) => entry.id === id).label} on ${view}: plain text over the art reads at 4.5:1 through its halo`, async () => {
        const { page, problems, context } = await harness(id, { view });
        const results = await paintedContrast(page, SAMPLES);
        const failing = results.filter((result) => result.ratio < 4.5);
        assert.deepEqual(failing, [], `${id} on ${view}: below 4.5:1 (${JSON.stringify(results)})`);
        assert.deepEqual(problems, []);
        await context.close();
      });
    }
  }
});

describe("every theme paints within Blossom's budget, measured in the same run", () => {
  /** Frames per second over `span` ms of animation-frame callbacks. */
  const frameRate = (page, span) =>
    page.evaluate(
      (ms) =>
        new Promise((resolve) => {
          let start = 0;
          let frames = 0;
          const tick = (now) => {
            if (start) frames++;
            else start = now;
            if (now - start < ms) requestAnimationFrame(tick);
            else resolve((frames * 1000) / (now - start));
          };
          requestAnimationFrame(tick);
        }),
      span,
    );

  /** Idle frame rate over 2 s, then frame rate and the longest main-thread task while a long list scrolls. */
  async function measure(id) {
    const { page, problems, context } = await harness(id, { query: "?long" });
    const list = page.locator("[data-long-list]");
    await list.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    const idle = await frameRate(page, 2000);
    await list.evaluate((node) => {
      window.__longest = 0;
      window.__scrolled = 0;
      new PerformanceObserver((entries) => {
        for (const entry of entries.getEntries()) window.__longest = Math.max(window.__longest, entry.duration);
      }).observe({ type: "longtask" });
      node.addEventListener("scroll", () => (window.__scrolled = Math.max(window.__scrolled, node.scrollTop)), { passive: true });
    });
    const box = await list.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const scrolling = frameRate(page, 1500);
    for (let step = 0; step < 24; step++) {
      await page.mouse.wheel(0, step < 12 ? 240 : -240);
      await page.waitForTimeout(50);
    }
    const scroll = await scrolling;
    await page.waitForTimeout(200);
    const { longest, scrolled } = await page.evaluate(() => ({ longest: window.__longest, scrolled: window.__scrolled }));
    await context.close();
    return { idle, scroll, longest, scrolled, problems };
  }
  // Relative budgets: a theme may cost up to 1.5× Blossom's frame time; a long task fails past
  // 100 ms, or past 1.5× Blossom's own when the machine is slow enough that Blossom has them too.
  const within = (theme, kitty) =>
    theme.idle >= kitty.idle / 1.5 && theme.scroll >= kitty.scroll / 1.5 && theme.longest <= Math.max(100, kitty.longest * 1.5);
  const show = (run) => `idle ${run.idle.toFixed(0)} fps, scrolling ${run.scroll.toFixed(0)} fps, longest task ${run.longest.toFixed(0)} ms`;

  let kitty;
  before(async () => {
    kitty = await measure("blossom");
  });

  for (const theme of THEMES.filter((entry) => entry.id !== "blossom")) {
    test(`${theme.label}: idle and scrolling frame rates within 1.5× Blossom's frame time, no long task while a list scrolls`, async () => {
      let run = await measure(theme.id);
      // One retry against a fresh baseline, so a load spike on a shared machine is not a failure.
      if (!within(run, kitty)) {
        kitty = await measure("blossom");
        run = await measure(theme.id);
      }
      assert.ok(kitty.scrolled > 0 && run.scrolled > 0, "the wheel scrolled the long list");
      assert.ok(within(run, kitty), `${theme.label}: ${show(run)}; Blossom: ${show(kitty)}`);
      assert.deepEqual(run.problems, []);
    });
  }
});

describe("SPEED's painted art renders in WebKit, the desktop app's engine", () => {
  test("the paper decodes and its washes, ink and crimson wheel show", async (t) => {
    let engine;
    try {
      engine = await webkit.launch();
    } catch (error) {
      t.skip(`no Playwright WebKit here: ${error.message.split("\n")[0]}`);
      return;
    }
    try {
      const { page, problems, context } = await harness("speed", { engine });
      const paper = await page.evaluate(() => {
        const image = document.querySelector('[data-theme-art="speed"] img.paper');
        return { width: image?.naturalWidth ?? 0, source: image?.currentSrc ?? "" };
      });
      assert.ok(paper.width > 0 && /paper-\d+.*\.webp/.test(paper.source), `the painted paper decoded (${JSON.stringify(paper)})`);
      await page.evaluate(() => (document.getElementById("specimen").style.opacity = "0"));
      const shot = (await page.screenshot()).toString("base64");
      const counts = await page.evaluate(async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0);
        const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
        const seen = { ink: 0, teal: 0, crimson: 0 };
        for (let index = 0; index < pixels.length; index += 4) {
          const [r, g, b] = [pixels[index], pixels[index + 1], pixels[index + 2]];
          if (r < 70 && g < 70 && b < 70) seen.ink++;
          else if (g - r > 40 && g > b) seen.teal++;
          else if (r - g > 60 && r - b > 30) seen.crimson++;
        }
        return seen;
      }, shot);
      assert.ok(counts.ink > 2000, `black ink pools and drips (${counts.ink} px)`);
      assert.ok(counts.teal > 2000, `teal washes (${counts.teal} px)`);
      assert.ok(counts.crimson > 300, `the crimson wheel (${counts.crimson} px)`);
      assert.deepEqual(problems, []);
      await context.close();
    } finally {
      await engine.close();
    }
  });
});
