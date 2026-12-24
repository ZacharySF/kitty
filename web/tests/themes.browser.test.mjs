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
const MODULES = ["kitty", "blossom", "liquid-glass", "scythe", "speed", "c", "red", "pretti", "bloodluxe", "halfblood", "aero"];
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

/** Opens the harness on `theme` (saved before the first load, as a returning user). */
async function harness(theme, { reducedMotion = "no-preference", appearance, query = "", engine = browser } = {}) {
  const context = await engine.newContext({ viewport: VIEWPORT, reducedMotion });
  await context.addInitScript(
    ([id, look]) => {
      localStorage.setItem("kitty.theme", id);
      if (look) localStorage.setItem("kitty.appearance", JSON.stringify(look));
    },
    [theme, appearance],
  );
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL(`tests/theme-harness.html${query}`, base).href, { timeout: 60_000 });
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
  // Opacity, not visibility: Bracket's buttons pin an inline `visibility: visible` on their labels.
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
 * Worst-case contrast of each `[data-sample]` (and Bracket's pressed toggle) over each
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
    const named = { "page title": ".page-head h1", "current place": '.place[aria-current="page"] .label', place: ".place:not([aria-current]) .label", "group label": ".group-label", "current tab": '.tab[aria-current="page"]', tab: ".tab:not([aria-current])", "pressed segment": '.toggle-group .br-btn[aria-pressed="true"]' };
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
  for (const theme of THEMES) {
    test(`${theme.label}: AA text, selected and pressed controls over its brightest backdrop`, async () => {
      const { page, problems, context } = await harness(theme.id);
      const grounds = await backdropExtremes(page);
      const results = await sampleContrasts(page, grounds);
      assert.ok(results.length >= 14, `only ${results.length} samples`);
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
      return { head: at(".page-head"), tick: at("[data-tick]"), task: at("main label"), rule: at("hr.rule"), primary: at("main .button.primary"), option: at('[role="option"]') };
    });

  test("ornaments, marks and frames move nothing inside a pane; a phone has no frame", async () => {
    const { page, problems, context } = await harness("harness");
    const plain = await boxes(page);
    // Kitty sets its own text sizes, so its rows are its own.
    for (const id of MODULES.filter((id) => id !== "kitty")) {
      await switchTheme(page, id);
      assert.deepEqual(await boxes(page), plain, id);
    }
    for (const id of ["c", "red", "bloodluxe", "halfblood"]) {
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

  // These three stand still: nothing of theirs moves but the app's own transitions.
  const STILL = ["kitty", "aero", "liquid-glass"];
  for (const id of MODULES.filter((id) => !STILL.includes(id))) {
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
        // Bracket's own reduced-motion rule leaves 1ms, which is no visible motion.
        assert.ok(still.transition.split(",").every((value) => parseFloat(value) <= 0.001), `${name}: transitions ${still.transition}`);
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
        const divider = getComputedStyle(document.querySelector("hr.rule"), "::before");
        const tick = getComputedStyle(document.querySelector("[data-tick]"), "::after");
        return {
          art: document.querySelector(".theme-art")?.dataset.themeArt ?? null,
          motif: document.documentElement.dataset.themeMotif ?? null,
          divider: divider.backgroundImage,
          tick: `${tick.backgroundImage} ${tick.maskImage ?? ""}`,
          empty: document.querySelector(".kitty-empty [data-empty-art]")?.dataset.emptyArt ?? null,
          loader: document.querySelector(".kitty-loader [data-loader-art]")?.dataset.loaderArt ?? null,
        };
      });

    const kitty = await motif();
    assert.equal(kitty.art, "blossom", "blossom backdrop");
    assert.equal(kitty.motif, "blossom");
    assert.match(kitty.divider, /url\(/, "petal divider");
    assert.match(kitty.tick, /themes\/blossom/, "blossom tick");
    assert.equal(kitty.empty, "blossom");
    assert.equal(kitty.loader, "blossom");

    await switchTheme(page, "liquid-glass");
    const glass = await motif();
    assert.equal(glass.art, "liquid-glass");
    assert.doesNotMatch(glass.divider, /url\(/, "no petals on glass");
    assert.doesNotMatch(glass.tick, /themes\//, "no blossom tick on glass");
    assert.equal(glass.empty, "liquid-glass");

    await switchTheme(page, "harness");
    const plain = await motif();
    assert.deepEqual([plain.art, plain.motif, plain.empty, plain.loader], [null, null, "default", "default"], "Harness has no motif module");
    assert.doesNotMatch(plain.divider, /url\(/);

    await switchTheme(page, "blossom");
    const back = await motif();
    assert.equal(back.art, "blossom");
    assert.match(back.divider, /url\(/);
    assert.equal(back.empty, "blossom");

    assert.equal(await page.evaluate(() => window.__sameDocument), true, "the page did not reload");
    assert.deepEqual(problems, []);
    await context.close();
  });

  test("Appearance → Theme motif off hides Blossom's marks but keeps its glass", async () => {
    const { page, problems, context } = await harness("blossom", { appearance: { motif: false } });
    const state = await page.evaluate(() => ({
      divider: getComputedStyle(document.querySelector("hr.rule"), "::before").backgroundImage,
      tick: getComputedStyle(document.querySelector("[data-tick]"), "::after").maskImage,
      blur: getComputedStyle(document.querySelector("[data-surface-sample]"), "::before").backdropFilter,
    }));
    assert.equal(state.divider, "none");
    assert.doesNotMatch(state.tick, /themes\//);
    assert.match(state.blur, /blur\(/);
    assert.deepEqual(problems, []);
    await context.close();
  });
});

describe("Q12 themes: SPEED, c and red own their motif layers", () => {
  /** The motif as the harness shows it now: art, frame, divider, bullet, tick, empty and loader art. */
  const marks = (page) =>
    page.evaluate(() => {
      const divider = getComputedStyle(document.querySelector("hr.rule"), "::before");
      const tick = getComputedStyle(document.querySelector("[data-tick]"), "::after");
      const dot = getComputedStyle(document.querySelector("span.dot"));
      const visible = (node) => !!node && getComputedStyle(node).display !== "none" && getComputedStyle(node).visibility !== "hidden";
      return {
        art: document.querySelector(".theme-art")?.dataset.themeArt ?? null,
        frame: document.querySelector(".theme-frame")?.dataset.themeFrame ?? null,
        ornaments: [...document.querySelectorAll(".theme-art [data-ornament], .theme-frame [data-ornament]")].filter(visible).length,
        divider: divider.backgroundImage,
        bullet: dot.maskImage,
        tick: `${tick.backgroundImage} ${tick.maskImage}`,
        empty: document.querySelector(".kitty-empty [data-empty-art]")?.dataset.emptyArt ?? null,
        loader: document.querySelector(".kitty-loader [data-loader-art]")?.dataset.loaderArt ?? null,
      };
    });
  const FRAMED = { speed: null, c: "c", red: "red" };

  test("SPEED → c → red → SPEED swaps art, frame, dividers, bullets, ticks, empty and loader art without a reload", async () => {
    const { page, problems, context } = await harness("speed");
    await page.evaluate(() => (window.__sameDocument = true));
    const seen = {};
    for (const id of ["speed", "c", "red", "speed"]) {
      if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== id) await switchTheme(page, id);
      const now = await marks(page);
      assert.equal(now.art, id, `${id} background art`);
      assert.equal(now.frame, FRAMED[id], `${id} frame`);
      assert.ok(now.ornaments > 0, `${id} ornaments`);
      assert.match(now.divider, /url\(/, `${id} divider`);
      assert.match(now.bullet, /url\(/, `${id} bullet`);
      assert.match(now.tick, new RegExp(`themes/${id}`), `${id} tick`);
      assert.equal(now.empty, id, `${id} empty-state art`);
      assert.equal(now.loader, id, `${id} loader art`);
      if (seen[id]) assert.deepEqual(now, seen[id], `${id} looks the same after the round trip`);
      seen[id] = now;
    }
    // Three different worlds, not one motif recoloured.
    for (const key of ["divider", "bullet", "tick"]) assert.equal(new Set(["speed", "c", "red"].map((id) => seen[id][key])).size, 3, `${key} differs per theme`);
    assert.equal(await page.evaluate(() => window.__sameDocument), true, "the page did not reload");
    assert.deepEqual(problems, []);
    await context.close();
  });

  for (const id of ["speed", "c", "red"]) {
    test(`${id}: Theme motif off hides its marks and ornaments but keeps its surfaces and art`, async () => {
      const { page, problems, context } = await harness(id, { appearance: { motif: false } });
      const off = await marks(page);
      const theme = THEMES.find((entry) => entry.id === id);
      assert.equal(off.divider, "none");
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
      const divider = getComputedStyle(document.querySelector("hr.rule"), "::before");
      const dot = getComputedStyle(document.querySelector("span.dot"));
      return {
        art: document.querySelector(".theme-art")?.dataset.themeArt ?? null,
        frame: frame && getComputedStyle(frame.querySelector("[data-ornament]")).display !== "none" ? frame.dataset.themeFrame : null,
        divider: divider.backgroundImage,
        bullet: dot.maskImage ?? dot.webkitMaskImage,
        empty: document.querySelector(".kitty-empty [data-empty-art]")?.dataset.emptyArt ?? null,
        loader: document.querySelector(".kitty-loader [data-loader-art]")?.dataset.loaderArt ?? null,
        surface: getComputedStyle(document.querySelector("[data-surface-sample]"), "::before").background,
      };
    });

  test("pretti → BloodLuxe → half blood → Blossom swaps art, frame, bullets, dividers, loader and empty art", async () => {
    const { page, problems, context } = await harness("pretti");
    await page.evaluate(() => (window.__sameDocument = true));

    const pretti = await layers(page);
    assert.equal(pretti.art, "pretti", "airbrushed graffiti ground");
    assert.equal(pretti.frame, null, "pretti closes in with a vignette, not a frame");
    assert.match(pretti.bullet, /url\(/, "heart and star bullets");
    assert.match(pretti.divider, /url\(|gradient/, "candy divider");
    assert.equal(pretti.loader, "pretti", "spiral loader");
    assert.equal(pretti.empty, "pretti", "butterfly empty state");
    assert.ok(await page.locator('[data-loader-art="pretti"] .spiral').count(), "the loader is a spiral");

    await switchTheme(page, "bloodluxe");
    const luxe = await layers(page);
    assert.equal(luxe.art, "bloodluxe", "marbled sky");
    assert.equal(luxe.frame, "bloodluxe", "barbed-wire window frame");
    assert.match(luxe.divider, /url\(/, "dripping section rule");
    assert.notEqual(luxe.bullet, pretti.bullet, "no pretti hearts on BloodLuxe");
    assert.equal(luxe.empty, "bloodluxe");
    assert.equal(luxe.loader, "bloodluxe");

    await switchTheme(page, "halfblood");
    const half = await layers(page);
    assert.equal(half.art, "halfblood", "ultramarine cloud field");
    assert.equal(half.frame, "halfblood", "bone filigree frame");
    assert.match(half.divider, /url\(/, "dripping section rule");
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
      assert.equal(plain.divider, "none", "no motif divider");
      assert.ok(!/url\(/.test(plain.bullet ?? ""), "plain bullets");
      assert.equal(plain.surface, marked.surface, "surfaces keep their fill");
      assert.equal(plain.art, id, "the backdrop stays (it is the ground, not a mark)");
      assert.deepEqual(problems, []);
      await context.close();
    });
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
