import { contrast } from "../calendar/palette.ts";
import type { RoleToken } from "../buildCore.ts";

/**
 * rika!'s look on Cram: Cram.svelte sends it, server/src/cram/bridge.js puts it on. Cram draws nearly everything from the
 * `--dx-*` variables of its `.dx` elements (its lab.css) and paints its canvases from a look of its own, one of six worlds
 * and an accent by hue. So the look is a style sheet over the variables and the nearest world for the canvases. Where a
 * later Cram names something differently, that thing keeps Cram's own colour.
 */
/** `through`: the theme's art shows behind Cram as behind every page, so Cram brings no ground and no sky of its own. */
export type CramTheme = { scheme: "dark" | "light"; radius: number; through?: boolean; colours: Record<RoleToken | "onSignal", string> };
export type CramLook = {
  css: string;
  /** The app's accent as Cram writes it on its root: not there while a course with a look of its own is open. */
  own: string;
  /** Laid over Cram's saved look, until one is picked on Cram's own Look page. */
  cram: { world: string; accent: "custom"; accentHue: number; chat: "match" };
  keys: Record<string, boolean>;
};

/** rika!'s own keys while Cram has the focus; false: a text field keeps it, and so does a page of Cram's that uses it. */
export const RIKA_KEYS: Record<string, boolean> = {
  "Ctrl+r": true, "Ctrl+n": true, "Ctrl+Shift+n": true, "Ctrl+Space": true, "Ctrl+Shift+Space": true, "Ctrl+Shift+m": true,
  "Ctrl+f": true, "Ctrl+o": true, "Ctrl+t": true, "Ctrl+w": true, "Ctrl+Tab": true, "Ctrl+Shift+Tab": true, "Ctrl+PageUp": true, "Ctrl+PageDown": true,
  "Ctrl+y": false, "Ctrl+ArrowLeft": false, "Ctrl+ArrowRight": false, "/": false, "[": false, "?": false, Escape: false,
};

const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
/** `a` with `share` of `b` in it. */
function mix(a: string, b: string, share: number): string {
  const [from, to] = [channels(a), channels(b)];
  return `#${from.map((value, index) => Math.round(value + (to[index] - value) * share).toString(16).padStart(2, "0")).join("")}`;
}
/** How strongly a colour is tinted and towards which hue (OKLCH's chroma and degrees). */
export function tint(hex: string): { strength: number; hue: number } {
  const [r, g, b] = channels(hex).map((value) => value / 255).map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const green = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const blue = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { strength: Math.hypot(green, blue), hue: ((Math.atan2(blue, green) * 180) / Math.PI + 360) % 360 };
}

/** Cram's worlds by the accents they suit, each up to a hue (its palettes.ts). */
const WORLDS: readonly [number, string][] = [[36, "cherry"], [50, "dusk"], [104, "ember"], [160, "moss"], [285, "tide"], [342, "plum"], [360, "cherry"]];
/** Below this a colour is a grey, which Cram's accents cannot be. */
const GREY = 0.02;

const rule = (selector: string, values: Record<string, string | number>) => `${selector}{${Object.entries(values).map(([name, value]) => `${name}:${value}!important`).join(";")}}`;

export function cramLook({ scheme, radius, through, colours: c }: CramTheme): CramLook {
  const light = scheme === "light";
  const { strength, hue } = tint(c.signal);
  const grey = strength < GREY;
  const cram = { world: WORLDS.find(([end]) => hue < end)![1], accent: "custom", accentHue: Math.round(hue * 10) / 10, chat: "match" } as const;
  /** Read as text on the ground and on panes: the accent, taken towards the ink until it is. */
  const readable = (colour: string, least: number) => {
    for (let share = 0; share < 1; share += 0.1) {
      const tried = mix(colour, c.ink, share);
      if (Math.min(contrast(tried, c.void), contrast(tried, c.panel)) >= least) return tried;
    }
    return c.ink;
  };
  // Cram's own Transparency slider thins these as it does its own (its glass.ts): `--dx-solid` and `--dx-clear`.
  const pane = (colour: string, made: number, solid: number, clear: number) => `color-mix(in srgb,${colour} calc(${made}% + ${solid}%*var(--dx-solid) - ${clear}%*var(--dx-clear)),transparent)`;
  // Cram in its own accent: bridge.js marks it. A rule that looked at the style itself would have WebKit match it anew at
  // every style Cram changes, and a drag changes one at each step.
  const own = ".dx.root[data-rika]";
  const accented = light ? ".dx" : own;
  const accent = readable(c.signal, 4.5);
  const round = `${Math.min(12, radius)}px`;

  const css = [
    rule(":root", { "color-scheme": scheme }),
    rule("html,body", { background: through ? "transparent" : c.void }),
    rule(".dx", {
      "--dx-ground": c.void, "--dx-pane": pane(c.panel, 92, 8, 37), "--dx-pane-solid": c.panel, "--dx-pane-full": pane(c.panel, 100, 0, 45),
      "--dx-glass": pane(c.panel, 72, 28, 17), "--dx-pane-2": c.raised, "--dx-sunk": pane(c.inset, 92, 8, 37),
      "--dx-line": `color-mix(in srgb,${c.line} 62%,transparent)`, "--dx-line-2": c.line, "--dx-line-3": mix(c.line, c.ink, 0.3),
      "--dx-ink": c.ink, "--dx-ink-2": c.mute, "--dx-ink-3": c.dim, "--dx-r": `${Math.min(7, radius)}px`, "--dx-r-sm": `${Math.min(5, radius)}px`, "--dx-gap": "8px",
    }),
    rule(".dx .fig", { "--fig-bg": c.inset }),
    rule(accented, { "--dx-accent": c.signal, "--dx-accent-ink": accent, "--dx-on-accent": c.onSignal, "--dx-chat": c.signal, "--dx-chat-ink": accent }),
    // Cram's panes stand in the window as rika!'s own do: at its edge, a gap apart, with the theme's corners.
    rule(".dx.root .shell", { padding: "0" }),
    rule(".dx-pane", { "border-radius": round }),
    // Its folded sidebar floats over the page: here it stands at the edge like the open one, but in its phone layout.
    `@media (min-width:761px){${rule(".strip .rail", { "inset-block": "0", "inset-inline-start": "0", "box-shadow": "none" })}${rule(".shell.strip:not([data-dock=full]) .area", { "padding-inline-start": "70px" })}}`,
    // A course on Cram's Home: its band sits on its card.
    rule(".tint>.band", { "border-radius": `${round} ${round} 0 0` }),
    rule(".tint .dx-pane", { "border-radius": `0 0 ${round} ${round}` }),
  ];
  // The three colours Cram marks with (a plot's lines, a warning, what fades) and the names on its map: from its world, but
  // that has no greys, and its colours are made for a dark ground.
  if (grey || light) css.push(rule(accented, { "--dx-a1": accent, "--dx-a2": readable(c.caution, 4.5), "--dx-a3": readable(c.reference, 4.5) }), rule(`${accented} text.module`, { fill: c.mute }));
  if (light || through) css.push(rule(".sky", { display: "none" }));
  if (light) {
    css.push(
      // The dark shadow behind the words on its buttons and its map's cards.
      rule(".dx .secondary .in,.dx .unit .title", { "text-shadow": "none" }),
      // What it colours by itself for that ground: right and wrong, and code.
      rule(".dx", {
        "--dx-right-ink": "oklch(0.46 0.17 300)", "--dx-wrong-ink": "oklch(0.5 0.13 55)",
        "--md-code-keyword": "oklch(0.5 0.19 27)", "--md-code-type": "oklch(0.5 0.13 60)", "--md-code-function": "oklch(0.48 0.15 255)", "--md-code-string": "oklch(0.5 0.14 150)",
        "--md-code-number": "oklch(0.52 0.15 45)", "--md-code-meta": "oklch(0.48 0.1 210)", "--md-code-deletion": "oklch(0.5 0.19 27)",
      }),
    );
  } else if (!through && Math.max(...channels(c.void)) > 6) {
    // The sky is painted on a black of its own; on any other ground only its lights are laid over the theme's.
    css.push(rule(".dx.root", { isolation: "isolate" }), rule(".sky", { "mix-blend-mode": "screen" }));
  }
  if (grey) css.push(rule(`${own}>.sky,${own} canvas,${own} cram-mark`, { filter: "grayscale(1) brightness(1.25)" }), rule(`${own} .dx canvas`, { filter: "none" }), rule(`${own}>.sky canvas`, { filter: "none" }));
  return { css: css.join("\n"), own: `--dx-accent: oklch(0.72 0.15 ${cram.accentHue})`, cram, keys: RIKA_KEYS };
}

/** rika!'s theme as the page wears it now, the build's own colours included. */
export function wornTheme(root = document.documentElement): CramTheme {
  const style = getComputedStyle(root);
  const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  /** Any CSS colour as `#rrggbb`: painted, since a build may name one in any notation. */
  const hex = (name: string) => {
    canvas.fillStyle = "#808080";
    canvas.fillStyle = style.getPropertyValue(name).trim();
    canvas.fillRect(0, 0, 1, 1);
    return `#${[...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3).map((value) => value.toString(16).padStart(2, "0")).join("")}`;
  };
  // The four grounds are kept whole as `--solid-*`; their `--br-*` are see-through.
  const surfaces = ["void", "panel", "inset", "raised"].map((name) => [name, hex(`--solid-${name}`)]);
  const inks = ["line", "lineHot", "ink", "mute", "dim", "structure", "signal", "go", "reference", "caution", "alternate", "danger"].map((name) => [name, hex(`--br-${name}`)]);
  return {
    scheme: style.colorScheme.includes("light") ? "light" : "dark",
    radius: parseFloat(style.getPropertyValue("--r-panel")) || 0,
    through: root.hasAttribute("data-theme-through"),
    colours: { ...Object.fromEntries([...surfaces, ...inks]), onSignal: hex("--br-on-signal") } as CramTheme["colours"],
  };
}
