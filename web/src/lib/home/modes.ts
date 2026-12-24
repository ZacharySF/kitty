import { DEFAULT_BUILD, type BuildUi, type HomeMode } from "../buildCore.ts";
import { viewEnabled, type View } from "../workspace.ts";

/**
 * Home's modes (Student, Work, …) and the cards each shows, kept in the build's `ui.home`. Ctrl + Shift + M steps
 * through them. Pure, so Node tests can import it; modes.svelte.ts reads and saves them.
 */
export type { HomeMode } from "../buildCore.ts";

/** Every card home can show, in the order "Add" offers them. `view` is the page it opens and whose module it needs; `tone` its colours (`--tile-N`). */
export const CARDS = [
  { id: "today", label: "Today", view: "calendar", tone: [2, 3] },
  { id: "todo", label: "To do", view: "calendar", tone: [1, 5] },
  { id: "note", label: "Quick note", view: "quick-notes", tone: [5, 6] },
  { id: "study", label: "Study", view: "study", tone: [3, 2] },
  { id: "flashcards", label: "Flashcards", view: "flashcards", tone: [4, 1] },
  { id: "goals", label: "Goals", view: "goals", tone: [6, 5] },
  { id: "jobs", label: "New jobs", view: "jobs", tone: [2, 4] },
  { id: "applications", label: "Applications", view: "pipeline", tone: [4, 2] },
  { id: "agents", label: "Agents", view: "herdr", tone: [3, 5] },
] as const satisfies readonly { id: string; label: string; view: View; tone: readonly [number, number] }[];
export type Card = (typeof CARDS)[number];

export const MAX_MODES = 8;
export const MODE_NAME_MAX = 24;

/** Ctrl (⌘) + Shift + M, by physical key so keyboard layouts agree. */
export function isModeChord(event: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "code">): boolean {
  return (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && event.code === "KeyM";
}

/** The saved modes as home uses them: each id once, never none, and the one in use among them. */
export function resolveModes(home: Partial<BuildUi["home"]> | undefined): { list: HomeMode[]; mode: HomeMode } {
  const saved = (home?.modes ?? []).filter((mode, index, all) => all.findIndex((other) => other.id === mode.id) === index);
  const list = saved.length ? saved : DEFAULT_BUILD.ui.home.modes;
  return { list, mode: list.find((mode) => mode.id === home?.mode) ?? list[0] };
}
export function stepMode(list: readonly HomeMode[], current: string): string {
  return list[(list.findIndex((mode) => mode.id === current) + 1) % list.length].id;
}

/** The cards to draw: known ones whose module is on. */
export function shownCards(ids: readonly string[], enabled: readonly string[]): Card[] {
  return ids.flatMap((id) => CARDS.find((card) => card.id === id && viewEnabled(card.view, enabled)) ?? []);
}
/** `cards` with `id` put before `before` (null: at the end); a card not in the list joins it. */
export function moveCard(cards: readonly string[], id: string, before: string | null): string[] {
  if (id === before) return [...cards];
  const rest = cards.filter((card) => card !== id);
  const at = before === null ? -1 : rest.indexOf(before);
  return at < 0 ? [...rest, id] : [...rest.slice(0, at), id, ...rest.slice(at)];
}

/** `name` on one line, single spaces, at most `MODE_NAME_MAX` characters. */
export function modeName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, MODE_NAME_MAX).trim();
}
/** `list` with a mode called `name` showing `cards` at its end; unchanged without a name or when full. */
export function addMode(list: HomeMode[], name: string, cards: readonly string[]): HomeMode[] {
  const label = modeName(name);
  if (!label || list.length >= MAX_MODES) return list;
  const base = label.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^[^a-z]+|-+$/g, "") || "mode";
  let id = base;
  for (let count = 2; list.some((mode) => mode.id === id); count += 1) id = `${base}-${count}`;
  return [...list, { id, name: label, cards: [...cards] }];
}
/** `list` without mode `id`; the last one stays. */
export function removeMode(list: HomeMode[], id: string): HomeMode[] {
  return list.length > 1 ? list.filter((mode) => mode.id !== id) : list;
}
