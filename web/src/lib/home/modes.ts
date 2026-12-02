/**
 * Modes: named homes (Student, Work, …), each started from a template the owner picked
 * (`ui.modes` in the build). The current mode's home is the build's `ui.home`, so edit mode's
 * Done and a template used from Rika's offer are the current mode's. Leaving a mode keeps a
 * copy of that home in it (`home`: all of `ui.home` but `SHARED`, which every mode shares);
 * entering it again puts the copy back, and a mode never entered starts as its
 * template arranges it. Switching therefore never loses a hand-made home. `MODE_CHORD`
 * rotates through them. Pure, so Node tests can import it.
 */
import { DEFAULT_BUILD, type Build, type BuildMode, type BuildModes, type BuildUi, type PreferencePatch } from "../buildCore.ts";
import { resolveHome, rikaSide } from "./layout.ts";
import { TEMPLATES, arrangement, chatStart, type Template } from "./templates.ts";

/** The switcher's chord, in one place: Ctrl (⌘ on a Mac) + Shift + M, by physical key so layouts agree. */
export const MODE_CHORD = { code: "KeyM", shift: true, alt: false, label: "Ctrl + Shift + M" } as const;

export function isModeChord(event: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "code" | "key">): boolean {
  return (event.ctrlKey || event.metaKey) && event.shiftKey === MODE_CHORD.shift && event.altKey === MODE_CHORD.alt &&
    (event.code === MODE_CHORD.code || event.key.toLowerCase() === MODE_CHORD.code.slice(3).toLowerCase());
}

/** How long the switcher waits, untouched, before it switches to the mode it shows. */
export const MODE_IDLE_MS = 900;
export const MAX_MODES = 12;
export const MODE_NAME_MAX = 24;
export const DEFAULT_MODES: BuildModes = DEFAULT_BUILD.ui.modes;

type Home = BuildUi["home"];
/** `ui.home` keys every mode shares: the Brain/2D look, Rika's one offer and the template gallery's view. */
export const SHARED = ["look", "template_offered", "template_view", "template_preview"] as const;
/** A mode's own home: everything `ui.home` holds but `SHARED`. */
export type ModeHome = Omit<Home, (typeof SHARED)[number]>;

/** `home` as a mode keeps it (a plain copy, so new `ui.home` keys travel with modes too). */
export function homeOf(home: Partial<Home>): Partial<ModeHome> {
  return Object.fromEntries(Object.entries(structuredClone(home)).filter(([key]) => !(SHARED as readonly string[]).includes(key))) as Partial<ModeHome>;
}

export function templateOf(id: string | undefined): Template | undefined {
  return TEMPLATES.find((template) => template.id === id);
}

/** The build's modes as drawn: each id once, at most `MAX_MODES`, never none, the current one among them. */
export function resolveModes(modes: Partial<BuildModes> | undefined): BuildModes {
  const seen = new Set<string>();
  const list = (modes?.list ?? [])
    .filter((mode) => typeof mode?.id === "string" && typeof mode.name === "string" && !seen.has(mode.id) && Boolean(seen.add(mode.id)))
    .slice(0, MAX_MODES);
  if (!list.length) return structuredClone(DEFAULT_MODES);
  return { list, current: list.some((mode) => mode.id === modes?.current) ? (modes?.current as string) : list[0].id };
}

/** The mode after `current` in `list` (`direction` -1: before it), wrapping both ways. */
export function nextMode(list: readonly Pick<BuildMode, "id">[], current: string, direction: 1 | -1 = 1): string {
  if (!list.length) return current;
  const at = list.findIndex((mode) => mode.id === current);
  const from = at < 0 ? (direction > 0 ? -1 : 0) : at;
  return list[(from + direction + list.length) % list.length].id;
}

/** The template a mode's home was last set from: the current one's is home's own (a template used since counts). */
export function modeTemplate(mode: BuildMode, build: Build): string {
  return mode.id === resolveModes(build.ui.modes).current ? build.ui.home.template || mode.template : mode.template;
}

const bare = ({ id, name, template }: BuildMode): BuildMode => ({ id, name, template });
const DEFAULT_HOME = homeOf(DEFAULT_BUILD.ui.home);

/** What entering `mode` writes to `ui.home`: its kept copy, or (never entered) its template on the default home. */
function entering(mode: BuildMode): Partial<Home> {
  if (mode.home) return { ...structuredClone(DEFAULT_HOME), template: mode.template, ...homeOf(mode.home) };
  const template = templateOf(mode.template);
  return { ...structuredClone(DEFAULT_HOME), ...(template ? arrangement(template).ui.home : { template: "" }) };
}

/**
 * The preferences that switch to mode `id`: the mode being left keeps the home in use (and the
 * template it was last set from), the entering mode's home becomes `ui.home`. Null when `id` is
 * the current mode or unknown.
 */
export function switchMode(build: Build, id: string): PreferencePatch | null {
  const modes = resolveModes(build.ui.modes);
  const target = modes.list.find((mode) => mode.id === id);
  if (!target || id === modes.current) return null;
  const home = build.ui.home;
  const list = modes.list.map((mode) =>
    mode.id === modes.current ? { ...bare(mode), template: home.template || mode.template, home: homeOf(home) }
      : mode.id === id ? bare(target) : mode);
  return { ui: { home: entering(target), modes: { list, current: id } } };
}

/** `name` tidied for a mode: one line, single spaces, at most `MODE_NAME_MAX` characters. */
export function modeName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, MODE_NAME_MAX).trim();
}

/** A new mode's id from its name: lowercase letters, digits and dashes, starting with a letter, unused in `taken`. */
export function modeId(name: string, taken: readonly Pick<BuildMode, "id">[]): string {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^[^a-z]+/, "").slice(0, 32).replace(/-+$/, "") || "mode";
  let id = base;
  for (let count = 2; taken.some((mode) => mode.id === id); count += 1) id = `${base}-${count}`;
  return id;
}

/** `modes` with a new mode from `template` at the end, named `name` (or after the template); unchanged when full or the template is unknown. */
export function withMode(modes: BuildModes, { name, template }: { name: string; template: string }): BuildModes {
  const known = templateOf(template);
  if (!known || modes.list.length >= MAX_MODES) return modes;
  const label = modeName(name) || known.name;
  return { ...modes, list: [...modes.list, { id: modeId(label, modes.list), name: label, template }] };
}

/** `modes` with mode `id` named `name`; unchanged when the tidied name is empty. */
export function renameMode(modes: BuildModes, id: string, name: string): BuildModes {
  const label = modeName(name);
  if (!label) return modes;
  return { ...modes, list: modes.list.map((mode) => (mode.id === id ? { ...mode, name: label } : mode)) };
}

/**
 * The preferences that remove mode `id` and its kept home. Removing the current mode enters
 * the one after it (the one before when it was last). Null for the last mode or an unknown id.
 */
export function removeMode(build: Build, id: string): PreferencePatch | null {
  const modes = resolveModes(build.ui.modes);
  const at = modes.list.findIndex((mode) => mode.id === id);
  if (at < 0 || modes.list.length < 2) return null;
  const list = modes.list.filter((mode) => mode.id !== id);
  if (id !== modes.current) return { ui: { modes: { list, current: modes.current } } };
  const next = list[Math.min(at, list.length - 1)];
  return { ui: { home: entering(next), modes: { list: list.map((mode) => (mode === next ? bare(mode) : mode)), current: next.id } } };
}

/**
 * The preferences that give mode `id` the template `template`: the current mode's home is
 * arranged by it at once; another mode drops its kept home and starts from the template when
 * entered. Null for an unknown mode or template.
 */
export function changeTemplate(build: Build, id: string, template: string): PreferencePatch | null {
  const modes = resolveModes(build.ui.modes);
  const chosen = templateOf(template);
  if (!chosen || !modes.list.some((mode) => mode.id === id)) return null;
  const list = modes.list.map((mode) => (mode.id === id ? { ...bare(mode), template } : mode));
  if (id !== modes.current) return { ui: { modes: { list, current: modes.current } } };
  return { ui: { home: { ...structuredClone(DEFAULT_HOME), ...arrangement(chosen).ui.home }, modes: { list, current: id } } };
}

/**
 * A mode's home as a template, for its miniature (TemplatePreview): the current one draws
 * `ui.home`, another its kept home, one never entered its template. With `enabled`, only the
 * widgets those modules draw.
 */
export function modePreview(mode: BuildMode, build: Build, enabled?: readonly string[]): Template {
  const current = mode.id === resolveModes(build.ui.modes).current;
  const saved: Partial<Home> | undefined = current ? build.ui.home : mode.home;
  const id = current ? build.ui.home.template || mode.template : mode.template;
  const base: Template = templateOf(id) ?? {
    id, name: mode.name, group: "plan", about: "", prompts: [], modules: [], home: { ...TEMPLATES[0].home, columns: [], hidden: [], tones: [] },
  };
  if (!saved) return base;
  const hidden = saved.hidden ?? [];
  const layout = { columns: saved.columns ?? [], hidden };
  const { ask, prompts } = chatStart(saved.template ?? id);
  return {
    ...base, ask, prompts,
    home: {
      columns: enabled ? resolveHome(layout, enabled) : (layout.columns as Template["home"]["columns"]),
      hidden: hidden as Template["home"]["hidden"],
      rika_side: rikaSide(saved.rika_side, 2),
      rika: saved.rika ?? 0,
      panel: !hidden.includes("rika"),
      start: saved.start === "chat" ? "chat" : "widgets",
      ...(saved.chat_look ? { chat_look: saved.chat_look } : {}),
      tones: saved.tones ?? [],
    },
  };
}
