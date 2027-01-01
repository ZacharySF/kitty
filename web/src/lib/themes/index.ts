import { scopedCss, tokenPlan, type BuildTheme } from "../buildCore";
import { contrast } from "../calendar/palette";
import { getTheme } from "./catalog";
import type { ThemeId, ThemeModule, ThemeTokens } from "./contract";
import { themeMotif } from "./motif.svelte";
import { wardrobe } from "./wardrobe.svelte";

/*
 * Applying a look: the build's base theme (catalog.ts) with its tokens and custom CSS
 * (docs/platform-design.md Q9) synchronously, then the theme's motif module lazily
 * (contract.ts). The build (build.svelte.ts) is the only caller and the only place the
 * theme is stored; there is no localStorage copy.
 */

/** Dispatched on `window` after a look's tokens are applied; `detail` is the base ThemeId. */
export const THEME_EVENT = "kitty:theme";
/** The `<style>` holding the build's custom CSS (Q9). */
export const BUILD_CSS_ID = "kitty-build-css";

/**
 * Motif modules, one chunk each (its CSS and SVG come with it). Themes without an entry run
 * on the engine presets alone.
 */
const MODULES: Partial<Record<ThemeId, () => Promise<{ default: ThemeModule }>>> = {
  kitty: () => import("./kitty"),
  blossom: () => import("./blossom"),
  "liquid-glass": () => import("./liquid-glass"),
  scythe: () => import("./scythe"),
  speed: () => import("./speed"),
  c: () => import("./c"),
  red: () => import("./red"),
  pretti: () => import("./pretti"),
  bloodluxe: () => import("./bloodluxe"),
  halfblood: () => import("./halfblood"),
  aero: () => import("./aero"),
  "cram-sky": () => import("./cram-sky"),
  sky: () => import("./sky"),
  desktop: () => import("./desktop"),
};

export function currentTheme(): ThemeId {
  return getTheme(document.documentElement.dataset.theme).id;
}

/** Defaults for palettes that predate the contract (tests add bare palettes). */
const DEFAULTS: Pick<ThemeTokens, "surface" | "focus" | "selection" | "motion" | "backdrop"> = {
  surface: { style: "glass", alpha: { panel: 62, inset: 50, raised: 72 }, radius: 14 },
  focus: "ring",
  selection: "wash",
  motion: "calm",
  backdrop: "nebula",
};

function applyTokens(theme: ThemeTokens): void {
  const root = document.documentElement;
  // Nothing in the way of the art, or, over a loud cover, smoked glass and darkness as thick as the theme says.
  const { through } = theme, loud = typeof through === "object" ? through : null;
  if (through) root.dataset.themeThrough = loud ? "loud" : "";
  else delete root.dataset.themeThrough;
  const { surface, focus, selection, motion, backdrop } = { ...DEFAULTS, ...theme };
  for (const [role, color] of Object.entries(theme.roles)) root.style.setProperty(`--br-${role}`, color);
  // What is read on a fill of the accent.
  root.style.setProperty("--br-on-signal", contrast(theme.roles.signal, "#000000") > contrast(theme.roles.signal, "#ffffff") ? "#000000" : "#ffffff");
  for (const role of ["void", "panel", "inset", "raised"] as const) {
    root.style.setProperty(`--solid-${role}`, theme.roles[role]);
    if (role !== "void") root.style.setProperty(`--br-${role}`, `color-mix(in srgb, ${theme.roles[role]} ${surface.alpha[role]}%, transparent)`);
  }
  // What only some themes name; the others leave it to engine.css.
  for (const [name, colour] of Object.entries({
    "--primary-fill": theme.one?.fill, "--primary-ink": theme.one?.ink, "--place-fill": theme.one?.fill, "--place-ink": theme.one?.ink, "--place-mark": theme.one?.ink,
    "--smoke": loud && `${loud.smoke}%`, "--veil": loud && `${loud.veil}%`,
    "--primary-hover": theme.one && `color-mix(in srgb, ${theme.one.fill} 86%, ${theme.roles.ink})`,
  }))
    if (colour) root.style.setProperty(name, colour);
    else root.style.removeProperty(name);
  wardrobe.wear(theme);
  theme.graph.forEach((color, index) => root.style.setProperty(`--c${index + 1}`, color));
  root.style.setProperty("--shadow-tint", theme.shadow);
  root.style.setProperty("--border-fine", `color-mix(in srgb, ${theme.roles.line} 70%, transparent)`);
  root.style.setProperty("--r-panel", `${surface.radius}px`);
  root.style.colorScheme = theme.scheme;
  Object.assign(root.dataset, {
    theme: theme.id,
    scheme: theme.scheme,
    themeSurface: surface.style,
    themeFocus: focus,
    themeSelection: selection,
    themeMotion: motion,
    themeBackdrop: backdrop,
  });
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.roles.void);
}

/** The theme's motif module; null where it has none or it did not load (a chunk gone after an update): the engine presets stand in. */
export async function motifOf(id: ThemeId): Promise<ThemeModule | null> {
  try {
    return (await MODULES[id]?.())?.default ?? null;
  } catch (error) {
    console.warn(`rika!: the ${id} theme motif did not load`, error);
    return null;
  }
}
/** Settles when theme `id` can be put on whole; what has not come after ten seconds comes later. */
export async function themeReady(id: ThemeId): Promise<void> {
  const late = new Promise<void>((settle) => setTimeout(settle, 10_000));
  await Promise.race([motifOf(id).then((module) => module?.ready?.()), late]);
}

let pending = 0;

/** Loads the theme's motif module (if any) and swaps it in, unless another theme won meanwhile. */
async function applyMotif(id: ThemeId): Promise<void> {
  const ticket = ++pending;
  const root = document.documentElement;
  const module = await motifOf(id);
  if (ticket !== pending) return;
  if (module) root.dataset.themeMotif = id;
  else delete root.dataset.themeMotif;
  themeMotif.set(module ? id : null, module);
}

/** Custom properties the last applied tokens set, removed when they disappear. */
let tokenProperties: string[] = [];
let motifTheme: ThemeId | null = null;
let motifReady: Promise<void> = Promise.resolve();

/**
 * Applies a build's look to this window (Q9): the base theme with role tokens overriding
 * its roles, the other tokens as custom properties, the custom CSS scoped to #app, then
 * the base theme's motif. Safe mode applies the base theme alone. The returned promise
 * settles once the motif module is in.
 */
export function applyBuildLook(look: BuildTheme, safe: boolean): Promise<void> {
  const root = document.documentElement;
  const plan = tokenPlan(safe ? {} : look.tokens, tokenProperties);
  // Stale properties go first: the base theme then restores any it also sets.
  for (const name of plan.remove) root.style.removeProperty(name);
  const base = getTheme(look.base);
  applyTokens({ ...base, roles: { ...base.roles, ...plan.roles } });
  for (const [name, value] of Object.entries(plan.set)) root.style.setProperty(name, value);
  tokenProperties = Object.keys(plan.set);

  const css = safe ? "" : scopedCss(look.css);
  let style = document.getElementById(BUILD_CSS_ID);
  if (!css) style?.remove();
  else {
    if (!style) {
      style = document.createElement("style");
      style.id = BUILD_CSS_ID;
      document.head.append(style);
    }
    style.textContent = css;
  }
  window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: base.id }));
  // Token-only changes keep the motif already in place.
  if (motifTheme !== base.id) {
    motifTheme = base.id;
    motifReady = applyMotif(base.id);
  }
  return motifReady;
}
