import type { AppearancePreference } from "./buildCore";
import { buildStore, setPreferences } from "./build.svelte";

/**
 * Settings → Look: the choices besides the theme, kept in the build's `ui.appearance` (docs/platform-design.md Q8) and
 * mirrored onto <html data-*> so CSS applies them. Density "compact" is the Standard text size, "comfortable" Larger;
 * `motif` is the theme's ornaments (bullets, ticks, dividers); `background` adds drifting petals.
 */
export type Appearance = AppearancePreference;

let applied = "";
/** Mirrors an appearance onto <html data-*>; the build store calls it on every change. */
export function applyAppearance(appearance: Appearance): void {
  const key = JSON.stringify(appearance);
  if (key === applied) return;
  applied = key;
  const root = document.documentElement.dataset;
  root.density = appearance.density;
  root.motion = appearance.motion;
  root.motif = appearance.motif ? "on" : "off";
}

/** Saves some of the appearance to the build (applied in this window at once). */
export function setAppearance(change: Partial<Appearance>): Promise<boolean> {
  return setPreferences({ ui: { appearance: { ...buildStore.build.ui.appearance, ...change } } });
}

/** Reduced motion is the setting or the system preference. */
export function prefersReducedMotion(): boolean {
  return document.documentElement.dataset.motion === "reduced" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
