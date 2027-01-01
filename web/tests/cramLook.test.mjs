// Cram in rika!'s look (src/lib/cram/look.ts): every theme becomes a style sheet over Cram's variables and the nearest
// of Cram's own worlds for what it paints on canvases.
// node --experimental-strip-types --test tests/cramLook.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { contrast } from "../src/lib/calendar/palette.ts";
import { THEMES, speedAt } from "../src/lib/themes/catalog.ts";
import { RIKA_KEYS, cramLook, tint } from "../src/lib/cram/look.ts";

const look = (theme) => cramLook({ scheme: theme.scheme, radius: theme.surface.radius, through: theme.through, colours: { ...theme.roles, onSignal: contrast(theme.roles.signal, "#000000") > contrast(theme.roles.signal, "#ffffff") ? "#000000" : "#ffffff" } });
const of = (id) => look(THEMES.find((theme) => theme.id === id));
/** The one light theme: SPEED by day. */
const day = look(speedAt(1));
/** What the sheet sets `name` to, the last rule that does. */
const value = (css, name) => [...css.matchAll(new RegExp(`(?:^|[;{])${name}:([^;}]+)!important`, "g"))].at(-1)?.[1].trim();

test("a colour's strength and hue tell a grey from a tint", () => {
  assert.ok(tint("#f5f5f7").strength < 0.01, "the Black theme's accent is a grey");
  assert.ok(tint("#e4bdcc").strength > 0.03, "Harness's pale pink is a tint");
  for (const [colour, hue] of [["#ff0000", 29], ["#00ff00", 142], ["#0000ff", 264], ["#ffd60a", 95]]) assert.ok(Math.abs(tint(colour).hue - hue) < 2, `${colour}: ${tint(colour).hue}`);
});

test("Cram stands on the theme's own ground, panes, lines and inks", () => {
  for (const theme of THEMES) {
    const { css } = look(theme);
    const { roles } = theme;
    assert.equal(value(css, "--dx-ground"), roles.void, theme.id);
    assert.equal(value(css, "--dx-pane-solid"), roles.panel, theme.id);
    assert.equal(value(css, "--dx-pane-2"), roles.raised, theme.id);
    assert.equal(value(css, "--dx-line-2"), roles.line, theme.id);
    assert.deepEqual(["--dx-ink", "--dx-ink-2", "--dx-ink-3"].map((name) => value(css, name)), [roles.ink, roles.mute, roles.dim], theme.id);
    assert.ok(parseFloat(value(css, "--dx-r")) <= Math.min(7, theme.surface.radius), `${theme.id}: no corner rounder than the theme's`);
  }
});

test("the accent is the theme's, and reads as text on its panes", () => {
  for (const theme of THEMES) {
    const { css } = look(theme);
    assert.equal(value(css, "--dx-accent"), theme.roles.signal, theme.id);
    const text = value(css, "--dx-accent-ink");
    for (const ground of ["void", "panel"]) assert.ok(contrast(text, theme.roles[ground]) >= 4.5, `${theme.id}: ${text} on its ${ground} is ${contrast(text, theme.roles[ground]).toFixed(2)}`);
  }
});

test("canvases take the world nearest the accent, and its hue", () => {
  const worlds = Object.fromEntries(THEMES.map((theme) => [theme.id, look(theme).cram.world]));
  assert.deepEqual([worlds.nord, worlds.gruvbox, worlds["tokyo-night"], worlds.aero, worlds.blossom, worlds["liquid-glass"]], ["tide", "moss", "plum", "ember", "cherry", "tide"]);
  const nord = of("nord").cram;
  assert.equal(nord.accent, "custom");
  assert.equal(nord.chat, "match");
  assert.ok(Math.abs(nord.accentHue - 194) < 4, String(nord.accentHue));
  // Cram rounds a hue to a tenth; its page is told apart by the very accent Cram then writes on its root.
  assert.equal(of("nord").own, `--dx-accent: oklch(0.72 0.15 ${nord.accentHue})`);
  assert.equal(nord.accentHue, Math.round(nord.accentHue * 10) / 10);
});

test("no rule looks at the style Cram gives its elements: it changes at every step of a drag there, and WebKit would match it each time", () => {
  for (const theme of THEMES) assert.doesNotMatch(look(theme).css, /\[style/, theme.id);
});

test("a theme of greys greys what Cram paints; the others leave its colours", () => {
  assert.match(of("kitty").css, /cram-mark[^{]*\{filter:grayscale\(1\)/);
  for (const id of ["nord", "blossom"]) assert.doesNotMatch(of(id).css, /grayscale/, id);
  // A course with a look of its own keeps it: its canvases are not greyed.
  assert.match(of("kitty").css, /\.dx\.root\[data-rika\] \.dx canvas\{filter:none!important\}/);
});

test("the night sky keeps to dark themes, on their ground; themes drawn through every page bring no ground of Cram's own", () => {
  assert.doesNotMatch(of("kitty").css, /\.sky\{mix-blend-mode/, "the Black theme's ground is the sky's own");
  assert.match(of("nord").css, /\.sky\{mix-blend-mode:screen!important\}/);
  assert.match(day.css, /\.sky\{display:none!important\}/);
  assert.match(day.css, /:root\{color-scheme:light!important\}/);
  // Themes whose art shows behind every page (c, BloodLuxe, CRAM's sky, the sky outside, Your desktop): no sky of
  // Cram's own either, and Cram's ground turns transparent so the theme's own art shows through it too.
  for (const theme of THEMES.filter((entry) => entry.through)) {
    assert.match(of(theme.id).css, /\.sky\{display:none!important\}/, theme.id);
    assert.match(of(theme.id).css, /html,body\{background:transparent!important\}/, theme.id);
    assert.doesNotMatch(of(theme.id).css, /\.sky\{mix-blend-mode/, `${theme.id}: no blend mode without a ground of Cram's own`);
  }
});

test("where Cram's own marks would not fit, greys and paper, they are the theme's and read as text", () => {
  for (const theme of [...THEMES.filter(({ id }) => ["kitty", "bloodluxe"].includes(id)), speedAt(1)]) {
    const { id, roles } = theme, { css } = look(theme);
    for (const name of ["--dx-a1", "--dx-a2", "--dx-a3"]) assert.ok(contrast(value(css, name), roles.panel) >= 4.5, `${id} ${name}`);
    assert.match(css, /text\.module\{fill:/, `${id}: the names on the map`);
  }
  assert.ok(["--dx-a1", "--dx-a2", "--dx-a3"].every((name) => tint(value(of("kitty").css, name)).strength < 0.02), "the Black theme's marks are greys");
  assert.equal(value(of("nord").css, "--dx-a2"), undefined, "a tinted theme keeps the world its canvases are painted in");
});

test("dark shadows behind Cram's words stay with dark themes", () => {
  assert.match(day.css, /\.dx \.secondary \.in,\.dx \.unit \.title\{text-shadow:none!important\}/);
  assert.doesNotMatch(of("nord").css, /text-shadow/);
});

test("Cram's folded sidebar stands at the edge as the open one does, except in its phone layout and a full chat", () => {
  const { css } = of("kitty");
  assert.match(css, /@media \(min-width:761px\)\{\.strip \.rail\{inset-block:0!important;inset-inline-start:0!important;[^}]*\}/);
  assert.match(css, /\.shell\.strip:not\(\[data-dock=full\]\) \.area\{padding-inline-start:70px!important\}/);
});

test("a course's band and its card are one shape", () => {
  assert.match(of("kitty").css, /\.tint>\.band\{border-radius:12px 12px 0 0!important\}/);
  assert.match(of("kitty").css, /\.tint \.dx-pane\{border-radius:0 0 12px 12px!important\}/);
});

test("rika!'s keys do not take one Cram needs while you write", () => {
  for (const chord of ["Ctrl+c", "Ctrl+v", "Ctrl+x", "Ctrl+a", "Ctrl+z", "Ctrl+k", "Ctrl+Enter"]) assert.ok(!(chord in RIKA_KEYS), chord);
  for (const chord of ["Ctrl+y", "Ctrl+ArrowLeft", "Ctrl+ArrowRight", "/", "[", "?", "Escape"]) assert.equal(RIKA_KEYS[chord], false, chord);
  for (const chord of ["Ctrl+r", "Ctrl+n", "Ctrl+Shift+n", "Ctrl+Space", "Ctrl+f", "Ctrl+o"]) assert.equal(RIKA_KEYS[chord], true, chord);
});
