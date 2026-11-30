import { applyBuildLook } from "../lib/themes";
import { DEFAULT_THEME, THEMES } from "../lib/themes/catalog";

/* The lab's theme lives in this browser only; `?theme=<id>` wins, for screenshots. */
const KEY = "rika-template-lab-theme";

export function savedTheme(): string {
  const asked = new URLSearchParams(window.location.search).get("theme");
  const id = asked ?? localStorage.getItem(KEY) ?? DEFAULT_THEME;
  return THEMES.some((theme) => theme.id === id) ? id : DEFAULT_THEME;
}

export function applyLabTheme(id: string): Promise<void> {
  localStorage.setItem(KEY, id);
  return applyBuildLook({ base: id, tokens: {}, css: "" }, false);
}
