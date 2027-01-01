import type { ExternalView, ModuleId } from "./api";
import { ICONS } from "./icons.ts";
import { isNoteKind, type NoteKind } from "./notes/place.ts";

/**
 * Every page by its own name, as search and tabs say it; where it stands in the sidebar is
 * places.ts. `module` is the owner; core views (null) are always available.
 */
export const navigation = [
  { id: "today", label: "Home", icon: "today", module: null },
  { id: "calendar", label: "Calendar", icon: "calendar", module: "workspace" },
  { id: "goals", label: "Goals", icon: "goals", module: null },
  { id: "aspire", label: "Aspire", icon: "aspire", module: "workspace" },
  { id: "study", label: "Study", icon: "study", module: "workspace" },
  { id: "learnharness", label: "LearnHarness", icon: "learnharness", module: "learnharness" },
  { id: "notes", label: "Notes", icon: "notes", module: "workspace" },
  { id: "quick-notes", label: "Quick notes", icon: "quick-notes", module: "workspace" },
  { id: "sheets", label: "Sheets", icon: "sheets", module: "workspace" },
  { id: "schema", label: "Mind maps", icon: "schema", module: "workspace" },
  { id: "documents", label: "Documents", icon: "documents", module: "workspace" },
  { id: "flashcards", label: "Flashcards", icon: "flashcards", module: "flashcards" },
  { id: "math", label: "Math", icon: "math", module: "math" },
  { id: "jobs", label: "Find jobs", icon: "jobs", module: "applyai" },
  { id: "queue", label: "Apply to jobs", icon: "queue", module: "applyai" },
  { id: "pipeline", label: "Track applications", icon: "applications", module: "applyai" },
  { id: "profile", label: "Your details", icon: "profile", module: "applyai" },
  { id: "questions", label: "Form answers", icon: "questions", module: "applyai" },
  { id: "sources", label: "Job sources", icon: "sources", module: "applyai" },
  { id: "reports", label: "Application reports", icon: "reports", module: "applyai" },
  { id: "workshop", label: "Resumes", icon: "resumes", module: "resume" },
  { id: "rika", label: "Rika", icon: "actor-rika", module: null },
  { id: "brain", label: "Brain", icon: "brain", module: "brain" },
  { id: "herdr", label: "herdr", icon: "terminal", module: "terminal" },
  { id: "agent-skills", label: "Agent skills", icon: "terminal", module: "terminal" },
  { id: "settings", label: "Settings", icon: "settings", module: null },
] as const satisfies readonly { id: string; label: string; icon: string; module: ModuleId | null }[];
export type View = (typeof navigation)[number]["id"];
/**
 * Add-on module views (bootstrap `modules.external.views`), keyed `m/<module>/<view>`.
 * Built-in ids never contain a slash, so the two can never collide. Active add-ons
 * never change until rika! restarts.
 */
export type ExternalViewId = `m/${string}/${string}`;
export type AnyView = View | ExternalViewId;
export type Externals = readonly ExternalView[];
/** Pages that bring their own panes: rika! draws no header and no pane around them. */
export const BARE: readonly AnyView[] = ["today", "study", "calendar", "settings", "workshop"];
/** Pages that are nothing but themselves, to the edges of the window. */
export const ALONE: readonly AnyView[] = ["today", "calendar", "settings", "workshop"];
/** Pages with their header on the theme's plain ground, to the edges of the window: no pane, no lines and no art. */
export const PLAIN: readonly AnyView[] = ["pipeline"];
/** One navigable page, built-in or add-on. */
export type NavItem = { id: AnyView; label: string; icon: string };

const SLUG = "[a-z][a-z0-9]*(?:-[a-z0-9]+)*";
const EXTERNAL_ID = new RegExp(`^m/${SLUG}/${SLUG}$`);
const EXTERNAL_HASH = new RegExp(`^(m/${SLUG}/${SLUG})(?:/|$)`);
/** Drawn for an add-on whose symbol rika! does not know, or already uses for a page of its own. */
export const GENERIC_ICON = "atlas";

export function externalViewId(view: Pick<ExternalView, "module" | "id">): ExternalViewId {
  return `m/${view.module}/${view.id}`;
}
export function isExternalViewId(value: string): value is ExternalViewId {
  return EXTERNAL_ID.test(value);
}
/** The active add-on view `view` names, if any. */
export function externalViewFor(view: string, external: Externals): ExternalView | undefined {
  return isExternalViewId(view) ? external.find(item => externalViewId(item) === view) : undefined;
}
const TAKEN: ReadonlySet<string> = new Set(navigation.map((item) => ICONS[item.icon]));
function externalItem(view: ExternalView): NavItem {
  const drawing = Object.hasOwn(ICONS, view.icon) ? ICONS[view.icon] : undefined;
  return { id: externalViewId(view), label: view.label, icon: drawing && !TAKEN.has(drawing) ? view.icon : GENERIC_ICON };
}

type Enabled = readonly string[];
export function moduleOf(view: View): ModuleId | null {
  return navigation.find(item => item.id === view)?.module ?? null;
}
/** True when the view is core, its owning module is active, or it is an active add-on's view. */
export function viewEnabled(view: AnyView, enabled: Enabled, external: Externals = []): boolean {
  if (isExternalViewId(view)) return !!externalViewFor(view, external);
  const owner = moduleOf(view);
  return owner === null || enabled.includes(owner);
}
/** Views that run on a module's pack (kitty.packs): with the pack missing they show its download. */
const viewPacks: Partial<Record<View, string>> = { math: "math", learnharness: "learnharness", herdr: "herdr", workshop: "typst" };
/** The pack `view` needs that this process lacks (`modules.missing`), or null. */
export function missingPack(view: View, missing: readonly string[]): string | null {
  const pack = viewPacks[view];
  return pack && missing.includes(pack) ? pack : null;
}
export function isView(value: string): value is View {
  return navigation.some(item => item.id === value);
}
/** What old links called a page that has since merged into another, or is gone from a place that is still here. */
const HASH_ALIASES: Record<string, View> = {
  apply: "queue", find: "jobs", career: "jobs", inbox: "jobs", favorites: "jobs", triage: "jobs", finder: "sources",
  applications: "pipeline", reminders: "pipeline", mail: "pipeline", learning: "questions", ai: "settings", resumes: "workshop",
  tern: "herdr",
};
/**
 * The view a route hash (without `#`) opens: `<view>/<detail>` for built-ins,
 * `m/<module>/<view>/<detail>` for add-ons; null when it names neither.
 */
export function viewFromHash(hash: string): AnyView | null {
  const external = EXTERNAL_HASH.exec(hash);
  if (external) return external[1] as ExternalViewId;
  const view = hash.split("/")[0];
  return isView(view) ? view : Object.hasOwn(HASH_ALIASES, view) ? HASH_ALIASES[view] : null;
}
/** What of Notes an address names: a thing by its number, a new one, or the page of a class that nothing is on yet (lib/classes). */
export type NoteId = number | "new" | "class";
/** `#notes/12`, `#sheets/3`: one thing in Notes; `#schema/new` makes one. */
export type NoteLink = { view: NoteKind; id: NoteId };
export function noteLink(hash: string): NoteLink | null {
  const match = /^([a-z-]+)\/(new|[1-9][0-9]{0,15})$/.exec(hash);
  if (hash === "notes/class") return { view: "notes", id: "class" };
  if (!match || !isNoteKind(match[1])) return null;
  return { view: match[1], id: match[2] === "new" ? "new" : Number(match[2]) };
}
/** Label and icon of a built-in or active add-on view. */
export function navItem(view: string, external: Externals = []): NavItem | undefined {
  const added = externalViewFor(view, external);
  return added ? externalItem(added) : navigation.find(item => item.id === view);
}
/** `module` gates the group; "voice" is the voice module's id (ModuleId gains it with the voice pack). */
type ShortcutGroup = { title: string; module?: ModuleId | "voice"; shortcuts: string[][] };
const shortcutGroups: ShortcutGroup[] = [
  {
    title: "Everywhere",
    shortcuts: [
      ["Ctrl + K", "Search; what it can't find goes to Rika"],
      ["Ctrl + R", "Rika over the page; again closes her"],
      ["/", "Ask Rika"],
      ["Ctrl + N", "New note"],
      ["Ctrl + Shift + N", "Quick note"],
      ["Ctrl + F", "Full screen; Escape leaves it"],
      ["[", "The sidebar beside the page, or away"],
      ["]", "Fold the list beside a page"],
      ["Ctrl + ← / →", "Previous / next place in the sidebar"],
      ["← / →", "Previous / next tab of the page"],
      ["Ctrl + Tab", "Next tab; with Shift the previous"],
      ["Ctrl + T / Ctrl + W", "New tab / close tab"],
      ["Ctrl + O", "Every open tab"],
      ["Ctrl + Y", "Leaf through your themes"],
      ["?", "This list"],
    ],
  },
  {
    title: "Home",
    shortcuts: [
      ["Ctrl + Space", "Math"],
      ["Enter", "What the grey word says: note, ask, or put it into the calendar"],
      ["Tab", "Something else"],
      ["↓", "What was found"],
      ["Space, held", "Speak to Rika"],
      ["Escape · Ctrl + Z", "Empty the line · take the last thing back"],
      ["Space · Escape in a focus", "Pause it or go on · end it"],
      ["Ctrl + Shift + M", "Every mode, and more to add"],
    ],
  },
  {
    title: "Talk to Rika",
    module: "voice",
    shortcuts: [
      ["Hold Space in her field", "Talk; let go to send"],
      ["Hold Space for 8 s", "Brain dump; Space again makes the plan"],
      ["Escape while she listens", "Drop what you said"],
    ],
  },
  {
    title: "Calendar",
    module: "workspace",
    shortcuts: [
      ["Just type", "“gym tue 6pm”, “march”, “today”, “month”, “agenda”, “plan”"],
      ["← / →", "Back / on in time"],
      ["+ / −", "Closer / farther, as Ctrl + wheel"],
      ["]", "Side panel"],
      ["Delete", "Delete the event or task in focus"],
      ["Ctrl + Z", "Undo the last change"],
    ],
  },
  {
    title: "Notes",
    module: "workspace",
    shortcuts: [
      ["↑ / ↓ in the list", "Previous / next note"],
      ["Ctrl or Shift + click", "Choose several; Ctrl + A all"],
      ["Delete · Ctrl + Z", "To Trash what is chosen · undo"],
      ["/ in a page", "Add a block"],
      ["Ctrl + Enter", "Open the link at the caret"],
    ],
  },
  {
    title: "Drawing",
    module: "workspace",
    shortcuts: [
      ["V L H", "Select, lasso, pan"],
      ["P B E", "Pen, highlighter, eraser"],
      ["T N", "Text, sticky note"],
      ["R O I A C", "Rectangle, ellipse, line, arrow, connector"],
      ["S U M", "Insert space, ruler, formula sheet"],
      ["G", "Your pages, along the left edge"],
      ["+ / − · 0 · Shift + 1", "Zoom · 100% · fit the drawing"],
      ["Ctrl + Z / Ctrl + Y", "Undo / redo"],
      ["Ctrl + A / Ctrl + D", "Select everything / duplicate"],
      ["Ctrl + G", "Group; with Shift ungroup"],
    ],
  },
  {
    title: "Maps",
    module: "workspace",
    shortcuts: [
      ["Tab / Enter", "Add a topic inside / beside"],
      ["F2", "Rename"],
      ["Arrows", "Walk the topics"],
      ["Space", "Fold a branch"],
      ["Delete", "Delete the topic"],
    ],
  },
  {
    title: "Sheets",
    module: "workspace",
    shortcuts: [
      ["Arrows · Tab", "Move between cells"],
      ["Enter / F2", "Edit; or just type"],
      ["Escape", "Leave the cell as it was"],
      ["Delete", "Clear the cell"],
    ],
  },
  {
    title: "Flashcards",
    module: "flashcards",
    shortcuts: [
      ["N", "New card"],
      ["Space", "Turn the card"],
      ["1–4", "Again, hard, good, easy"],
      ["Escape", "Leave the review"],
    ],
  },
  {
    title: "Math",
    module: "math",
    shortcuts: [
      ["Enter", "Check; again for the next problem"],
      ["1–4", "Pick a choice"],
      ["[ / ]", "Topics / history"],
      ["R", "Restart a finished sprint"],
    ],
  },
  {
    title: "Finding jobs",
    module: "applyai",
    shortcuts: [
      ["↑ / ↓", "Previous / next job"],
      ["A / X", "Apply / skip, and open the next one"],
      ["S / O", "Save / open the posting"],
      ["/", "Search"],
    ],
  },
  {
    title: "Tracking applications",
    module: "applyai",
    shortcuts: [
      ["Arrows", "Move between applications"],
      ["Enter", "Open"],
      ["Shift + ← / →", "Move to the stage before / after"],
    ],
  },
  {
    title: "Resumes",
    module: "resume",
    shortcuts: [
      ["↑ / ↓", "Previous / next line"],
      ["Enter", "Write the line, or finish it"],
      ["Space", "Put the line on the page, or take it off"],
      ["Alt + ↑ ↓", "Move the line, project or section"],
      ["Ctrl + Z / Ctrl + Shift + Z", "Undo / redo"],
      ["Ctrl + B", "Bold"],
      ["Ctrl + S", "Export the PDFs"],
    ],
  },
  {
    title: "Brain",
    module: "brain",
    shortcuts: [
      ["Drag / scroll", "Turn / zoom"],
      ["Click a group", "Open it on its own; Escape returns to all"],
    ],
  },
];
/** Rows of the module-less groups that still need a module: the notes keys, and home's way to Math. */
const ROW_MODULES: Record<string, ModuleId> = { "Ctrl + N": "workspace", "Ctrl + Shift + N": "workspace", "Ctrl + Space": "math" };
/** Shortcut help for the active modules: nothing listed that would do nothing. */
export function shortcutsFor(enabled: Enabled): ShortcutGroup[] {
  return shortcutGroups
    .filter(group => !group.module || enabled.includes(group.module))
    .map(group => group.module ? group : { ...group, shortcuts: group.shortcuts.filter(([keys]) => !ROW_MODULES[keys] || enabled.includes(ROW_MODULES[keys])) });
}
