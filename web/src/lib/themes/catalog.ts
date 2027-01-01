import type { Palette, Surface, ThemeId, ThemeTokens } from "./contract";

/* Theme tokens and lookup only: no DOM, so it loads in Node tests. The contract lives in
   contract.ts; applying a theme and loading its motif module live in index.ts. */
export type { Palette, ThemeId, ThemeTokens } from "./contract";

const OPAQUE: Surface["alpha"] = { panel: 100, inset: 100, raised: 100 };

/** Black's roles and its lightness ramp: what the themes drawn on Black begin from. */
const BLACK: Palette = {
  void: "#000000",
  panel: "#161617",
  inset: "#0b0b0c",
  raised: "#1d1d1f",
  line: "#2c2c2e",
  lineHot: "#f5f5f7",
  ink: "#f5f5f7",
  mute: "#a1a1a6",
  dim: "#86868b",
  structure: "#d2d2d7",
  signal: "#f5f5f7",
  go: "#d2d2d7",
  reference: "#d2d2d7",
  caution: "#d2d2d7",
  alternate: "#a1a1a6",
  danger: "#ff6961",
};
const GREYS: ThemeTokens["graph"] = ["#f5f5f7", "#d2d2d7", "#a1a1a6", "#86868b", "#6e6e73", "#48484a"];
/** Smoked glass: a card holds this much of its colour, so what lies behind it stays sharp (engine.css `--smoke`). */
const SMOKE: Surface["alpha"] = { panel: 72, inset: 55, raised: 86 };

/** The colours an album's theme has: its ground made dark, its words, the one button, and the six data colours. */
type Album = { ground: string; panel: string; raised: string; line: string; ink: string; soft: string; button: string; onButton: string; six: ThemeTokens["graph"] };
/** An album's theme, in Black's shapes: the colours are the cover's, and what has a meaning alone is the ink. */
function album(id: ThemeId, label: string, colours: Album, through: { smoke: number; veil: number }, scheme: ThemeTokens["scheme"] = "dark"): ThemeTokens {
  const { ground, panel, raised, line, ink, soft, button, onButton, six } = colours;
  return {
    id, label, scheme,
    roles: {
      void: ground, panel, inset: ground, raised, line, lineHot: ink, ink, mute: soft, dim: soft, structure: ink, signal: ink, go: ink, reference: ink, caution: ink, alternate: soft,
      danger: scheme === "dark" ? "#ff6961" : "#a8102a",
    },
    graph: six, shadow: "#000000", one: { fill: button, ink: onButton },
    surface: { style: "glass", alpha: { panel: through.smoke, inset: Math.max(40, through.smoke - 14), raised: 86 }, radius: 12 },
    focus: "ring", selection: "pill", motion: "calm", backdrop: "plain", through, wears: true,
  };
}

const SPEED_SIX: Album["six"] = ["#8abb98", "#c1dac6", "#d9707c", "#7fa89d", "#97a598", "#b98a7f"];
const NIGHT: Album = { ground: "#101110", panel: "#191b19", raised: "#202320", line: "#2f312f", ink: "#eef2ee", soft: "#9aa89f", button: "#d9536a", onButton: "#000000", six: SPEED_SIX };
const DAY: Album = { ground: "#f0f0ec", panel: "#f0f0ec", raised: "#fafaf7", line: "#d2d3cf", ink: "#1b1f1c", soft: "#56615a", button: "#b3364b", onButton: "#ffffff", six: SPEED_SIX };
/**
 * Lucy Bedroque's SPEED while `light` of its light sleeve is there, 0 by night to 1 by day (daylight.svelte.ts). The
 * surfaces change over near the middle and the words within a moment there, so none stands grey on grey for longer.
 */
export function speedAt(light: number): ThemeTokens {
  const night = 1 - light;
  const over = (from: number, to: number) => { const t = Math.max(0, Math.min(1, (night - from) / (to - from))); return t * t * (3 - 2 * t); };
  const mix = (day: string, dark: string, share: number) =>
    `#${[1, 3, 5].map((i) => Math.round(parseInt(day.slice(i, i + 2), 16) * (1 - share) + parseInt(dark.slice(i, i + 2), 16) * share).toString(16).padStart(2, "0")).join("")}`;
  const surface = over(0.4, 0.6), word = over(0.485, 0.515), close = over(0.3, 0.42) * (1 - over(0.58, 0.7));
  const part = (name: Exclude<keyof Album, "six">) => mix(DAY[name], NIGHT[name], name === "ink" || name === "soft" || name === "onButton" ? word : surface);
  const ink = part("ink");
  return album("speed", "SPEED", {
    ground: part("ground"), panel: part("panel"), raised: part("raised"), line: part("line"), ink, soft: mix(part("soft"), ink, close), button: part("button"), onButton: part("onButton"), six: SPEED_SIX,
  }, { smoke: Math.round(80 - 8 * surface), veil: 74 }, light > 0.5 ? "light" : "dark");
}
const SPEED = speedAt(0);

/**
 * Editor accents/backgrounds follow their upstream palettes; secondary UI text
 * is lifted where editor comment colors would be too dim for small controls.
 */
export const THEMES: readonly ThemeTokens[] = [
  {
    // LearnHarness's neutral chrome (#141414 / #1c1c1c / #434343) with kitty's pink accents.
    id: "harness",
    label: "Harness",
    scheme: "dark",
    roles: {
      void: "#141414",
      panel: "#1c1c1c",
      inset: "#111111",
      raised: "#262626",
      line: "#434343",
      lineHot: "#8d8d8d",
      ink: "#e6e6e6",
      mute: "#b4b4b4",
      dim: "#8d8d8d",
      structure: "#deb2c3",
      signal: "#e4bdcc",
      go: "#a8d5b5",
      reference: "#9cc7f0",
      caution: "#e8c872",
      alternate: "#c6b5f0",
      danger: "#ee928c",
    },
    graph: ["#deb2c3", "#c9b3e6", "#b3bfe8", "#e8c4d3", "#d6c1ea", "#e6dce1"],
    shadow: "#000000",
    // Neutral and still: an opaque flat sheet, the plain ring, no motion.
    surface: { style: "flat", alpha: OPAQUE, radius: 10 },
    focus: "ring",
    selection: "wash",
    motion: "none",
    backdrop: "plain",
  },
  {
    // https://github.com/dracula/dracula-theme#color-palette-oss
    id: "dracula",
    label: "Dracula",
    scheme: "dark",
    roles: {
      void: "#282a36",
      panel: "#303341",
      inset: "#232530",
      raised: "#383b4c",
      line: "#44475a",
      lineHot: "#bd93f9",
      ink: "#f8f8f2",
      mute: "#c2c5d7",
      dim: "#a8aec9",
      structure: "#bd93f9",
      signal: "#ffb86c",
      go: "#50fa7b",
      reference: "#8be9fd",
      caution: "#f1fa8c",
      alternate: "#ff79c6",
      danger: "#ff7575",
    },
    graph: ["#bd93f9", "#8be9fd", "#ff79c6", "#50fa7b", "#f1fa8c", "#ffb86c"],
    shadow: "#14151c",
    surface: { style: "glass", alpha: { panel: 62, inset: 50, raised: 72 }, radius: 14 },
    focus: "glow",
    selection: "bar",
    motion: "snappy",
    backdrop: "nebula",
  },
  {
    // https://github.com/catppuccin/palette/blob/main/palette.json (Mocha)
    id: "catppuccin-mocha",
    label: "Catppuccin Mocha",
    scheme: "dark",
    roles: {
      void: "#1e1e2e",
      panel: "#242436",
      inset: "#181825",
      raised: "#313244",
      line: "#45475a",
      lineHot: "#cba6f7",
      ink: "#cdd6f4",
      mute: "#bac2de",
      dim: "#a6adc8",
      structure: "#cba6f7",
      signal: "#f5c2e7",
      go: "#a6e3a1",
      reference: "#89b4fa",
      caution: "#f9e2af",
      alternate: "#94e2d5",
      danger: "#f38ba8",
    },
    graph: ["#cba6f7", "#89b4fa", "#94e2d5", "#f5c2e7", "#fab387", "#a6e3a1"],
    shadow: "#11111b",
    // Soft matte paper in Mocha's base, pill selections.
    surface: { style: "paper", alpha: OPAQUE, radius: 16 },
    focus: "ring",
    selection: "pill",
    motion: "calm",
    backdrop: "grain",
  },
  {
    // https://github.com/folke/tokyonight.nvim/tree/main/lua/tokyonight/colors
    id: "tokyo-night",
    label: "Tokyo Night",
    scheme: "dark",
    roles: {
      void: "#1a1b26",
      panel: "#202231",
      inset: "#16161e",
      raised: "#292e42",
      line: "#3b4261",
      lineHot: "#7aa2f7",
      ink: "#c0caf5",
      mute: "#a9b1d6",
      dim: "#969fc4",
      structure: "#7aa2f7",
      signal: "#bb9af7",
      go: "#9ece6a",
      reference: "#7dcfff",
      caution: "#e0af68",
      alternate: "#73daca",
      danger: "#f7768e",
    },
    graph: ["#7aa2f7", "#bb9af7", "#7dcfff", "#73daca", "#e0af68", "#f7768e"],
    shadow: "#0c0e14",
    surface: { style: "glass", alpha: { panel: 58, inset: 50, raised: 70 }, radius: 14 },
    focus: "glow",
    selection: "wash",
    motion: "snappy",
    backdrop: "nebula",
  },
  {
    // https://github.com/nordtheme/nord/blob/develop/src/nord.scss
    id: "nord",
    label: "Nord",
    scheme: "dark",
    roles: {
      void: "#2e3440",
      panel: "#353c4a",
      inset: "#292e39",
      raised: "#3b4252",
      line: "#4c566a",
      lineHot: "#88c0d0",
      ink: "#eceff4",
      mute: "#d8dee9",
      dim: "#b3bfd1",
      structure: "#88c0d0",
      signal: "#8fbcbb",
      go: "#a3be8c",
      reference: "#a4bed9",
      caution: "#ebcb8b",
      alternate: "#b48ead",
      danger: "#d4868d",
    },
    graph: ["#88c0d0", "#81a1c1", "#b48ead", "#a3be8c", "#ebcb8b", "#d08770"],
    shadow: "#1b2029",
    // Frost: opaque, crisp hairlines, a cool glow on focus.
    surface: { style: "flat", alpha: OPAQUE, radius: 10 },
    focus: "glow",
    selection: "bar",
    motion: "calm",
    backdrop: "plain",
  },
  {
    // https://github.com/morhetz/gruvbox/blob/master/colors/gruvbox.vim
    id: "gruvbox",
    label: "Gruvbox",
    scheme: "dark",
    roles: {
      void: "#282828",
      panel: "#32302f",
      inset: "#1d2021",
      raised: "#3c3836",
      line: "#665c54",
      lineHot: "#d5c4a1",
      ink: "#ebdbb2",
      mute: "#d5c4a1",
      dim: "#bdae93",
      structure: "#fabd2f",
      signal: "#8ec07c",
      go: "#b8bb26",
      reference: "#a7c1b6",
      caution: "#fabd2f",
      alternate: "#d3869b",
      danger: "#fb7968",
    },
    graph: ["#fabd2f", "#8ec07c", "#83a598", "#d3869b", "#fe8019", "#ebdbb2"],
    shadow: "#181a1b",
    // Warm retro paper with grain.
    surface: { style: "paper", alpha: OPAQUE, radius: 12 },
    focus: "ring",
    selection: "bar",
    motion: "snappy",
    backdrop: "grain",
  },
  {
    // https://github.com/atom/one-dark-syntax/blob/master/styles/colors.less
    id: "one-dark",
    label: "One Dark",
    scheme: "dark",
    roles: {
      void: "#282c34",
      panel: "#2c313a",
      inset: "#21252b",
      raised: "#353b45",
      line: "#4b5363",
      lineHot: "#61afef",
      ink: "#d7dae0",
      mute: "#abb2bf",
      dim: "#9da5b4",
      structure: "#61afef",
      signal: "#c678dd",
      go: "#98c379",
      reference: "#56b6c2",
      caution: "#e5c07b",
      alternate: "#d19a66",
      danger: "#e06c75",
    },
    graph: ["#61afef", "#c678dd", "#56b6c2", "#98c379", "#e5c07b", "#e06c75"],
    shadow: "#17191f",
    surface: { style: "flat", alpha: OPAQUE, radius: 10 },
    focus: "ring",
    selection: "pill",
    motion: "snappy",
    backdrop: "plain",
  },
  {
    // The default: Apple's product-page black. No accent: `signal` is the ink, so the primary is inverted
    // (white on black). Greys step one value at a time; the six data colours are a lightness ramp, so groups
    // never need a hue. Red stays for danger only. Glass over a faint nebula in its card colours (kitty/).
    id: "kitty",
    label: "Black",
    scheme: "dark",
    roles: BLACK,
    graph: GREYS,
    shadow: "#000000",
    surface: { style: "glass", alpha: { panel: 78, inset: 66, raised: 86 }, radius: 12 },
    focus: "ring",
    selection: "pill",
    motion: "calm",
    backdrop: "nebula",
  },
  {
    // Frosted pink glass over a blossom backdrop (blossom/), a pastel
    // palette with real roles: sakura accent apart from dusty structure, six distinct data hues.
    id: "blossom",
    label: "Blossom",
    scheme: "dark",
    roles: {
      void: "#1a1319",
      panel: "#33262f",
      inset: "#1f171d",
      raised: "#3d2e39",
      line: "#6e5263",
      lineHot: "#f29fb8",
      ink: "#f5e8ee",
      mute: "#d9bdca",
      dim: "#cfb3c1",
      structure: "#b896a8",
      signal: "#f29fb8",
      go: "#9fd8b8",
      reference: "#94c4f0",
      caution: "#f2d48f",
      alternate: "#b9a4ec",
      danger: "#f7766f",
    },
    // Sakura, lavender, sky, mint, peach, butter.
    graph: ["#f29fb8", "#b9a4ec", "#94c4f0", "#9fd8b8", "#f5b08a", "#ecd77e"],
    shadow: "#0d0509",
    surface: { style: "glass", alpha: { panel: 56, inset: 50, raised: 64 }, radius: 16 },
    focus: "petal",
    selection: "pill",
    motion: "calm",
    backdrop: "nebula",
  },
  {
    id: "scythe",
    label: "Scythe",
    scheme: "dark",
    roles: {
      void: "#11121b",
      panel: "#1a1b29",
      inset: "#151622",
      raised: "#252638",
      line: "#45475f",
      lineHot: "#9b96c9",
      ink: "#ecebf5",
      mute: "#b4b1c8",
      dim: "#9e9bb6",
      structure: "#b5a5dc",
      signal: "#abc2e5",
      go: "#a7c4bd",
      reference: "#95b3d4",
      caution: "#d3bb98",
      alternate: "#c397ac",
      danger: "#d294a6",
    },
    graph: ["#b5a5dc", "#95b3d4", "#ecebf5", "#9b96c9", "#b7c9e3", "#c397ac"],
    shadow: "#06060d",
    // Engraved frames: square corners and a double hairline (scythe/).
    surface: { style: "frame", alpha: OPAQUE, radius: 2 },
    focus: "bracket",
    selection: "bar",
    motion: "snappy",
    backdrop: "nebula",
  },
  {
    // Kitty (aero/): a night concourse behind aqua glass. Soft club and transit light: deep teal-navy,
    // cyan signage, mint, periwinkle and one amber lamp. Glossy square panes; which still is behind them and
    // how it is framed is rolled anew on every load.
    id: "aero",
    label: "Kitty",
    scheme: "dark",
    roles: {
      void: "#050a0b",
      panel: "#0c1618",
      inset: "#081012",
      raised: "#14272b",
      line: "#4a6d70",
      lineHot: "#f3f7ee",
      ink: "#f3f7ee",
      mute: "#c3d5d2",
      dim: "#a6bdba",
      structure: "#d3e2df",
      signal: "#ffd60a",
      go: "#7be0a4",
      reference: "#9fc6ff",
      caution: "#ff9a4d",
      alternate: "#ff9ecf",
      danger: "#ff7a7a",
    },
    graph: ["#ffd60a", "#ff7a3d", "#7be0a4", "#8fc1ff", "#f3f7ee", "#ff9ecf"],
    shadow: "#020a07",
    surface: { style: "glass", alpha: { panel: 80, inset: 70, raised: 88 }, radius: 3 },
    focus: "ring",
    selection: "lit",
    motion: "calm",
    backdrop: "plain",
  },
  {
    // Clear, neutral glass in the manner of macOS/iOS (liquid-glass/): heavy blur, a white
    // rim lit from the top-left and a soft drop; no tint or rainbow.
    id: "liquid-glass",
    label: "Liquid Glass",
    scheme: "dark",
    roles: {
      void: "#0c0e12",
      panel: "#1e2128",
      inset: "#111318",
      raised: "#2a2e37",
      line: "#535a67",
      lineHot: "#eef2f8",
      ink: "#f6f8fb",
      mute: "#cdd2da",
      dim: "#aab1bd",
      structure: "#9cc8ff",
      signal: "#b4c3ff",
      go: "#86d9a6",
      reference: "#9cc8ff",
      caution: "#ffd27e",
      alternate: "#c9bcff",
      danger: "#ff8f8f",
    },
    // Apple-like system hues, softened; the glass itself stays clear.
    graph: ["#7fb6ff", "#a9b1ff", "#76d3e0", "#8edba8", "#ffc37a", "#eef2f8"],
    shadow: "#000000",
    surface: { style: "glass", alpha: { panel: 24, inset: 30, raised: 38 }, radius: 16 },
    focus: "glow",
    selection: "lit",
    motion: "fluid",
    backdrop: "nebula",
  },
  // The album themes: their covers' own colours, measured, and the covers behind every page.
  SPEED,
  // Lucy Bedroque's c: as wide as the window and two screens tall. Its oxblood is lighter than on the cover, to be told from its blood.
  album("c", "c", {
    ground: "#0b0b0b", panel: "#171616", raised: "#1f1d1d", line: "#2b2a2a", ink: "#f1eded", soft: "#a89f9f", button: "#842324", onButton: "#f1eded",
    six: ["#d9d4d4", "#988787", "#bb5551", "#cf8f89", "#597c6b", "#93668d"],
  }, { smoke: 82, veil: 66 }),
  // Playboi Carti's Whole Lotta Red: black, white and the red of its script; the cover's cross on its chain.
  album("red", "red", {
    ground: "#000000", panel: "#131313", raised: "#1b1b1b", line: "#222222", ink: "#f4f4f4", soft: "#a5a5a5", button: "#e00b0c", onButton: "#ffffff",
    six: ["#f2f2f2", "#c4c4c4", "#8f8f8f", "#e7211a", "#ff7a70", "#ffb9b3"],
  }, { smoke: 78, veil: 40 }),
  // prettifun's Pretti: its beating heart on Home, the wall's marker drawings behind every other page.
  album("pretti", "pretti", {
    ground: "#080507", panel: "#171216", raised: "#1f191e", line: "#2a2629", ink: "#fbf4fb", soft: "#b5a6b4", button: "#e00de4", onButton: "#000000",
    six: ["#30ee1e", "#d9e434", "#de18e1", "#ff4fb0", "#0df1f6", "#ff4a45"],
  }, { smoke: 60, veil: 40 }),
  // slayr's BloodLuxe: the upper half of the cover on every page, its marbled sky flowing.
  album("bloodluxe", "BloodLuxe", {
    ground: "#0a0708", panel: "#171314", raised: "#1f1a1b", line: "#2b2827", ink: "#f7efe6", soft: "#b3a59c", button: "#d2020e", onButton: "#ffffff",
    six: ["#fe0103", "#f38414", "#e95797", "#855cdd", "#56b404", "#2e69ff"],
  }, { smoke: 80, veil: 70 }),
  // slayr's Half Blood: the sun's flames turn, the painted sky drifts.
  album("halfblood", "half blood", {
    ground: "#070c24", panel: "#0f1533", raised: "#161d40", line: "#292d41", ink: "#f9f9f7", soft: "#a9afc9", button: "#d32331", onButton: "#ffffff",
    six: ["#fca51e", "#dd333c", "#559f1e", "#6f8fe0", "#a57fbb", "#d78e8f"],
  }, { smoke: 74, veil: 88 }),
  {
    // The night sky of the owner's CRAM (cram-sky/): Saturn, a far black hole, stars that drift. Black on CRAM's ground.
    id: "cram-sky",
    label: "CRAM's sky",
    scheme: "dark",
    roles: { ...BLACK, void: "#000103" },
    graph: GREYS,
    shadow: "#000000",
    surface: { style: "glass", alpha: SMOKE, radius: 12 },
    focus: "ring",
    selection: "pill",
    motion: "calm",
    backdrop: "plain",
    through: true,
  },
  {
    // The real stars over a chosen place at this minute (sky/), turning round Polaris. Black, but for them.
    id: "sky",
    label: "The sky outside",
    scheme: "dark",
    roles: BLACK,
    graph: GREYS,
    shadow: "#000000",
    surface: { style: "glass", alpha: SMOKE, radius: 12 },
    focus: "ring",
    selection: "pill",
    motion: "calm",
    backdrop: "plain",
    through: true,
  },
  // The wallpaper's colours the moment the terminal has them, over the wallpaper itself (desktop/). These are one
  // wallpaper's, until the desktop says what it looks like now (desktopLook.svelte.ts).
  dressed({
    surface: "#111318", surfaceLow: "#1a1c20", surfaceHigh: "#282a2f", text: "#e2e2e8", textMuted: "#c3c6d2", secondary: "#b8c7e6", outlineVariant: "#434750",
    accent: "#a9c7ff", accentText: "#003063", error: "#ffb4ab", warning: "#f6ff8f", success: "#8fffbe", info: "#8ff6ff", magenta: "#ff8fe3", red: "#ffa28f", blue: "#8fa2ff",
    opacity: 0.78, wallpaper: null,
  }),
];

/** How the desktop looks now, as the server reads it: the bar's and the terminal's colours and how see-through they are. */
export type DesktopLook = Record<
  "surface" | "surfaceLow" | "surfaceHigh" | "text" | "textMuted" | "secondary" | "outlineVariant" | "accent" | "accentText"
  | "error" | "warning" | "success" | "info" | "magenta" | "red" | "blue", string
> & { opacity: number; /** Another value for another picture; null without one. */ wallpaper: string | null };

/** Your desktop in the colours of `look`. */
export function dressed(look: DesktopLook): ThemeTokens {
  const [, r, g, b] = /^#(..)(..)(..)$/.exec(look.surface)!.map((part) => parseInt(part, 16));
  return {
    id: "desktop",
    label: "Your desktop",
    scheme: 0.299 * r + 0.587 * g + 0.114 * b > 127 ? "light" : "dark",
    roles: {
      void: look.surface,
      panel: look.surfaceLow,
      inset: look.surface,
      raised: look.surfaceHigh,
      line: look.outlineVariant,
      lineHot: look.text,
      ink: look.text,
      mute: look.textMuted,
      dim: look.textMuted,
      structure: look.secondary,
      signal: look.text,
      go: look.success,
      reference: look.secondary,
      caution: look.warning,
      alternate: look.textMuted,
      danger: look.error,
    },
    graph: [look.info, look.warning, look.red, look.magenta, look.success, look.blue],
    shadow: "#000000",
    one: { fill: look.accent, ink: look.accentText },
    // Corners as his windows have them.
    surface: { style: "glass", alpha: SMOKE, radius: 8 },
    focus: "ring",
    selection: "pill",
    motion: "calm",
    backdrop: "plain",
    through: true,
    wears: true,
  };
}
/** A theme has other colours from now on: a new entry in the old one's place, so what holds the old one sees that it is another. */
export function wear(theme: ThemeTokens): void {
  (THEMES as ThemeTokens[])[THEMES.findIndex(({ id }) => id === theme.id)] = theme;
}

/** First launch, and any saved id that no longer exists, open on Kitty. */
export const DEFAULT_THEME: ThemeId = "kitty";

export function getTheme(id: string | null | undefined): ThemeTokens {
  return THEMES.find((theme) => theme.id === id) ?? THEMES.find((theme) => theme.id === DEFAULT_THEME)!;
}
