import type { Component } from "svelte";
import type { RoleToken } from "../buildCore";

/**
 * The theme contract: a theme is a world, not a tint.
 *
 * A theme is two halves:
 *
 * 1. **Tokens** (`ThemeTokens`, listed in `catalog.ts`). Plain data, applied synchronously
 *    before the app mounts by `applyTheme()` in `index.ts`:
 *    - `roles` / `graph` / `shadow`: the 16 colour roles, the six data colours
 *      (`--c1..--c6`) and the overlay shadow tint;
 *    - `surface`: what a surface is made of (glass, paper, flat or frame), its fill
 *      opacity over the backdrop and its corner radius;
 *    - `focus`, `selection`, `motion`: which focus ring, selection fill and motion style
 *      the theme uses;
 *    - `backdrop`: the generic ground under every surface (nebula, grain or plain);
 *    - `through`: the art shows behind every page. Pages then have no ground of their own (or the
 *      `--page-fill` the theme gives them), words that stand straight on the art get darkness
 *      from behind: `--halo` everywhere, or, over a loud cover, behind what a page marks with `data-on-art` (the
 *      smallest element round such words; its `::before` is taken). The type is Black's.
 *    The tokens become `--*` custom properties and `data-theme-*` attributes on `<html>`;
 *    `engine.css` (imported by main.ts right after styles.css) turns those into the shared
 *    presets, so a theme without a module is already more than a colour swap.
 *
 * 2. **An optional motif module** (`ThemeModule`, `<id>/index.ts`), lazy-loaded when the
 *    theme is applied (`MODULES` in `index.ts`). It default-exports a `ThemeModule` and
 *    imports its own CSS, which must be scoped to `:root[data-theme="<id>"]` (Vite never
 *    unloads a loaded stylesheet; the scope is what swaps it out on a theme switch).
 *    Marks (bullets, ticks, dividers, corners, cat ears) are further scoped to
 *    `:not([data-motif="off"])`, and pieces of art that are only ornament carry
 *    `data-ornament`, so Settings → Look → Theme ornaments can turn them off.
 *    Its parts, all optional:
 *    - CSS, first of all tokens: the surface (`--surface-fill`, `--surface-edge`,
 *      `--surface-shadow`…), `--hairline`, `--sunk`, `--tile-1…6`, and the hooks at the foot of
 *      `engine.css` (`--font-title`, `--place-fill`, `--primary-fill`, `--overlay-fill`,
 *      `--bullet`…). Then what no token says: an ornament on every pane
 *      (`.pane::after`), checkbox ticks, the focus ornament (`.theme-focus`);
 *    - `Art`: background art drawn once behind every surface (`ThemeLayer.svelte`). It learns
 *      which page is open and whether it may move from `stage` (`stage.svelte.ts`);
 *    - `EmptyArt`: the illustration in every `EmptyState` (default: the sleeping cat);
 *    - `LoaderArt`: the art in view-level `Loader`s (default: the cat's glowing eyes).
 *    Once loaded, `<html data-theme-motif="<id>">` is set.
 *
 * Hard rules:
 * - **One text face.** A theme may name a display face of its own for page titles
 *   (`--font-title`) and nothing else; what you read stays in the app's face. Black, the default, alone replaces it (its
 *   Helvetica, design labs), and the themes drawn on it (`through`) keep Black's.
 * - **The layout stays.** Nothing a theme does moves, covers or hides anything, a focus ring
 *   least of all.
 * - **Motion yields.** Every animation and transition a theme adds runs on `--motion-ms`
 *   / `--motion-ease` or stops under `:root[data-motion="reduced"]` and
 *   `prefers-reduced-motion: reduce` (`engine.css` zeroes the tokens and the global rule in
 *   `styles.css` stops animations). What a script moves stops while `stage.still`: with less
 *   motion, while the window is hidden and while one thing fills the screen. No filter or blur
 *   animates, and art that shows behind Home alone is paused behind an open page (ThemeLayer).
 * - **Contrast budget.** Surfaces keep at least `MIN_SURFACE_ALPHA`% fill, and backdrop art
 *   stays quiet enough that `ink`, `mute` and `dim` text, selected and pressed controls
 *   pass WCAG AA on every surface over the brightest backdrop pixel
 *   (tests/themes.browser.test.mjs checks each theme).
 * - **Real art or our own, never a redrawing.** Motifs are drawn for rika!, as CSS and SVG, and never
 *   traced. The owner lets the album themes wear their covers (Dec 29, 2026): the computer fetches
 *   the cover once and cuts it there; the repository holds places, masks and colours, no pixel of a cover.
 */

export type ThemeId =
  | "harness"
  | "dracula"
  | "catppuccin-mocha"
  | "tokyo-night"
  | "nord"
  | "gruvbox"
  | "one-dark"
  | "kitty"
  | "blossom"
  | "scythe"
  | "liquid-glass"
  | "speed"
  | "c"
  | "red"
  | "pretti"
  | "bloodluxe"
  | "halfblood"
  | "aero"
  | "cram-sky"
  | "sky"
  | "desktop";

export type Palette = Record<RoleToken, string>;

/** Glass: translucent, frosted, lit along its top edge. Paper: matte, opaque, grain.
 *  Flat: opaque fill. Frame: square corners, a double hairline, flat fill. */
export const SURFACE_STYLES = ["glass", "paper", "flat", "frame"] as const;
export type SurfaceStyle = (typeof SURFACE_STYLES)[number];

/** Every focus style keeps at least a 2px visible ring; petal and bracket add corner
 *  ornaments drawn by `ThemeLayer`'s focus overlay, glow adds a soft halo. */
export const FOCUS_STYLES = ["ring", "glow", "petal", "bracket"] as const;
export type FocusStyle = (typeof FOCUS_STYLES)[number];

/** How selected options and segments read: a tinted wash, a rounded pill with an
 *  accent edge, a lit glass lens, or a flat edge bar. */
export const SELECTION_STYLES = ["wash", "pill", "lit", "bar"] as const;
export type SelectionStyle = (typeof SELECTION_STYLES)[number];

/** Calm 320ms ease-out, fluid 240ms spring, snappy 120ms, or none (instant). Reduce motion
 *  always wins and forces none. */
export const MOTION_STYLES = ["calm", "fluid", "snappy", "none"] as const;
export type MotionStyle = (typeof MOTION_STYLES)[number];

/** The generic ground under the surfaces; a module's `Art` draws on top of it. */
export const BACKDROPS = ["nebula", "grain", "plain"] as const;
export type Backdrop = (typeof BACKDROPS)[number];

/** Surfaces never go below this fill opacity (%), whatever the art behind them. */
export const MIN_SURFACE_ALPHA = 24;

export type Surface = {
  style: SurfaceStyle;
  /** Fill opacity (%) of the panel, inset and raised colours over the backdrop. */
  alpha: { panel: number; inset: number; raised: number };
  /** Panel corner radius in px (controls keep their own radii). */
  radius: number;
};

export type ThemeTokens = {
  id: ThemeId;
  label: string;
  scheme: "dark" | "light";
  /** The 16 colour roles (`--br-*`). */
  roles: Palette;
  /** Data colours (--c1..--c6): subjects, calendars, graph groups. Six distinct hues. */
  graph: readonly [string, string, string, string, string, string];
  /** Tint used for overlay and popover shadows. */
  shadow: string;
  surface: Surface;
  focus: FocusStyle;
  selection: SelectionStyle;
  motion: MotionStyle;
  backdrop: Backdrop;
  /** The one button and where you are, where that is a colour of its own and not the accent. */
  one?: { fill: string; ink: string };
  /** Its art shows behind every page, not behind Home alone: a page has no ground of its own (engine.css). Over a
   *  loud cover (cover/cover.css) cards and pages are smoked glass of `smoke`% of the ground, and words that stand
   *  straight on the cover get `veil`% of it from behind. */
  through?: true | { smoke: number; veil: number };
  /** A class is shown in one of the six data colours, not in its own (worn.ts). They stand in one order in all these
   *  themes: for white, yellow, pink, violet, green and blue. */
  wears?: true;
};

/** What a lazily loaded theme module default-exports (its CSS comes in as a side effect). */
export type ThemeModule = {
  /** Background art, drawn once behind every surface. Must stay inside the contrast budget. */
  Art?: Component;
  /** Settles when the art can be drawn at once: until then the look before it stays on. */
  ready?: () => Promise<unknown>;
  /** Empty-state illustration (decorative; rendered aria-hidden). */
  EmptyArt?: Component;
  /** `EmptyArt` stands on Rika's page too while nothing has been said there. */
  figure?: true;
  /** View-level loader art (decorative; the Loader keeps its caption and role). */
  LoaderArt?: Component;
};
