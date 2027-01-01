import { DEFAULT_BUILD, type BuildUi, type HomeMode } from "../buildCore.ts";
import { viewEnabled } from "../workspace.ts";

/**
 * Home's modes (Student, Work, …), kept in the build's `ui.home`. A mode says what Home may tell while it is used: that is
 * in its `cards`, which were cards on a board once. Whatever else a mode was saved with stays as it is. Ctrl + Shift + M
 * shows them all, with ready-made ones to add. Pure, so Node tests can import it; modes.svelte.ts reads and saves them.
 */
export type { HomeMode } from "../buildCore.ts";

/** What Home may tell in `mode`: what is due, and new jobs that fit. */
export const tells = ({ cards }: Pick<HomeMode, "cards">, enabled: readonly string[]): { due: boolean; jobs: boolean } => ({
  due: cards.includes("todo") && viewEnabled("calendar", enabled),
  jobs: (cards.includes("jobs") || cards.includes("applications")) && viewEnabled("jobs", enabled),
});

/** Modes to add with one press. */
const READY: readonly HomeMode[] = [
  { id: "exams", name: "Exams", cards: ["todo"] },
  { id: "job-hunt", name: "Job hunt", cards: ["todo", "jobs"] },
  { id: "focus", name: "Focus", cards: ["todo"] },
  { id: "day-off", name: "Day off", cards: [] },
];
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
/**
 * Going from mode `from` to `to`, one mode, one look: the one left remembers the theme `worn` there, the other brings its own
 * back. One that never had another keeps what is on.
 */
export function goTo(modes: HomeMode[], from: string, to: string, worn: string): { modes: HomeMode[]; look: string } {
  return { modes: modes.map((mode) => (mode.id === from ? { ...mode, look: worn } : mode)), look: modes.find((mode) => mode.id === to)?.look ?? worn };
}
/** The ready-made modes not in `list`, while there is room for one more; the one for jobs only where there are jobs. */
export function readyModes(list: readonly HomeMode[], enabled: readonly string[]): HomeMode[] {
  if (list.length >= MAX_MODES) return [];
  return READY.filter((ready) => !list.some((mode) => mode.id === ready.id || mode.name === ready.name) && (!ready.cards.includes("jobs") || viewEnabled("jobs", enabled)));
}

/** `name` on one line, single spaces, at most `MODE_NAME_MAX` characters. */
export function modeName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, MODE_NAME_MAX).trim();
}
/** `list` with a mode like `from` at its end, under an id of its own; unchanged when it has no name or `list` is full. */
export function addMode(list: HomeMode[], from: Omit<HomeMode, "id">): HomeMode[] {
  const label = modeName(from.name);
  if (!label || list.length >= MAX_MODES) return list;
  const base = label.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^[^a-z]+|-+$/g, "") || "mode";
  let id = base;
  for (let count = 2; list.some((mode) => mode.id === id); count += 1) id = `${base}-${count}`;
  return [...list, { ...from, id, name: label }];
}
/** `list` without mode `id`; the last one stays. */
export function removeMode(list: HomeMode[], id: string): HomeMode[] {
  return list.length > 1 ? list.filter((mode) => mode.id !== id) : list;
}
