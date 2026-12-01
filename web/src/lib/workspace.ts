import type { ExternalView, ModuleId } from "./api";
import { ICONS } from "./icons.ts";
import { MODE_CHORD } from "./home/modes.ts";

/** `module` is the owner; core views (null) are always available. */
export const navigation = [
  { id: "today", label: "Home", icon: "today", module: null },
  { id: "brain", label: "Brain", icon: "atlas", module: "brain" },
  { id: "goals", label: "Goals", icon: "goals", module: null },
  { id: "aspire", label: "Aspire", icon: "aspire", module: "workspace" },
  { id: "rika", label: "Rika", icon: "ai", module: null },
  { id: "calendar", label: "Calendar", icon: "calendar", module: "workspace" },
  { id: "opportunities", label: "Opportunities & projects", icon: "opportunities", module: "workspace" },
  { id: "herdr", label: "herdr", icon: "terminal", module: "terminal" },
  { id: "tern", label: "Tern", icon: "terminal", module: "terminal" },
  { id: "agent-skills", label: "All agent skills", icon: "terminal", module: "terminal" },
  { id: "study", label: "Study", icon: "study", module: "workspace" },
  { id: "math", label: "Math", icon: "math", module: "math" },
  { id: "learnharness", label: "LearnHarness", icon: "study", module: "learnharness" },
  { id: "flashcards", label: "Flashcards", icon: "flashcards", module: "workspace" },
  { id: "notes", label: "Notes & canvas", icon: "notes", module: "workspace" },
  { id: "quick-notes", label: "Quick notes", icon: "quick-notes", module: "workspace" },
  { id: "sheets", label: "Sheets", icon: "sheets", module: "workspace" },
  { id: "documents", label: "Documents & PDF", icon: "notes", module: "workspace" },
  { id: "schema", label: "Mind maps", icon: "schema", module: "workspace" },
  { id: "ai", label: "AI settings", icon: "ai", module: null },
  { id: "career", label: "Career overview", icon: "jobs", module: "applyai" },
  { id: "inbox", label: "New jobs", icon: "inbox", module: "applyai" },
  { id: "queue", label: "Ready to apply", icon: "queue", module: "applyai" },
  { id: "jobs", label: "Find jobs", icon: "jobs", module: "applyai" },
  { id: "pipeline", label: "My applications", icon: "applications", module: "applyai" },
  { id: "applications", label: "Application list", icon: "applications", module: "applyai" },
  { id: "favorites", label: "Saved jobs", icon: "favorites", module: "applyai" },
  { id: "reminders", label: "Reminders", icon: "today", module: "applyai" },
  { id: "sources", label: "Job sources", icon: "sources", module: "applyai" },
  { id: "resumes", label: "My resumes", icon: "resumes", module: "applyai" },
  { id: "workshop", label: "Resume Workshop", icon: "resumes", module: "applyai" },
  { id: "settings", label: "Settings", icon: "settings", module: null },
  { id: "profile", label: "My profile", icon: "settings", module: "applyai" },
  { id: "finder", label: "Find companies", icon: "jobs", module: "applyai" },
  { id: "reports", label: "Reports & exports", icon: "reports", module: "applyai" },
  { id: "mail", label: "Email updates", icon: "mail", module: "applyai" },
  { id: "triage", label: "Rank jobs", icon: "sources", module: "applyai" },
  { id: "questions", label: "Application questions", icon: "questions", module: "applyai" },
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
/** One navigable page, built-in or add-on. */
export type NavItem = { id: AnyView; label: string; icon: string };

const SLUG = "[a-z][a-z0-9]*(?:-[a-z0-9]+)*";
const EXTERNAL_ID = new RegExp(`^m/${SLUG}/${SLUG}$`);
const EXTERNAL_HASH = new RegExp(`^(m/${SLUG}/${SLUG})(?:/|$)`);
/** Drawn for an add-on whose icon name rika! does not know (the Modules settings icon). */
export const GENERIC_ICON = "atlas";
const GROUP_LABELS: Record<ExternalView["group"], string> = { plan: "Plan", study: "Study", jobs: "Career", settings: "Settings" };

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
function externalItem(view: ExternalView): NavItem {
  return { id: externalViewId(view), label: view.label, icon: Object.hasOwn(ICONS, view.icon) ? view.icon : GENERIC_ICON };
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
const viewPacks: Partial<Record<View, string>> = { math: "math", learnharness: "learnharness", herdr: "herdr" };
/** The pack `view` needs that this process lacks (`modules.missing`), or null. */
export function missingPack(view: View, missing: readonly string[]): string | null {
  const pack = viewPacks[view];
  return pack && missing.includes(pack) ? pack : null;
}
export function isView(value: string): value is View {
  return navigation.some(item => item.id === value);
}
/** Words old links used for a page that has since merged into another: `#apply` was Apply, `#find` Find. */
const HASH_ALIASES: Record<string, View> = { apply: "queue", find: "jobs" };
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
/** `#notes/<number>`: a link to one note page (the rika! Inbox block in Tern opens these). */
export function notePageLink(hash: string): number | null {
  const match = /^notes\/([1-9][0-9]{0,15})$/.exec(hash);
  return match ? Number(match[1]) : null;
}
/** Label and icon of a built-in or active add-on view. */
export function navItem(view: string, external: Externals = []): NavItem | undefined {
  const added = externalViewFor(view, external);
  return added ? externalItem(added) : navigation.find(item => item.id === view);
}
/** Every reachable page: enabled built-ins in table order, then the add-ons' views. */
export function visibleNavigation(enabled: Enabled, external: Externals = []): NavItem[] {
  return [...navigation.filter(item => viewEnabled(item.id, enabled)), ...external.map(externalItem)];
}

/** `tone` is the group's graph colour, used to mark its tabs; a group opens on its first view other than home. */
export const navigationGroups: { label: string; shortcut: string; tone: string; views: View[] }[] = [
  {
    label: "Plan",
    shortcut: "Ctrl + Alt",
    tone: "var(--c1)",
    views: ["today", "goals", "aspire", "brain", "calendar", "opportunities", "herdr", "tern", "agent-skills"],
  },
  { label: "Rika", shortcut: "", tone: "var(--c5)", views: ["rika"] },
  {
    // Career opens on its Overview (its first view); its pages are the left rail's places
    // (career/rail.ts), in its order. Find (`jobs`) stays its hub on the atlas.
    label: "Career",
    shortcut: "",
    tone: "var(--c4)",
    views: [
      "career",
      "inbox",
      "jobs",
      "queue",
      "favorites",
      "pipeline",
      "reminders",
      "workshop",
      "profile",
      "applications",
      "resumes",
      "sources",
      "finder",
      "triage",
      "mail",
      "reports",
      "questions",
    ],
  },
  { label: "Study", shortcut: "", tone: "var(--c3)", views: ["study", "math", "learnharness", "flashcards", "notes", "quick-notes", "sheets", "schema", "documents"] },
  { label: "Settings", shortcut: "", tone: "var(--c6)", views: ["settings", "ai"] },
];
/** The header group a view belongs to; an add-on view's `group` names it. */
export function groupOf(view: string, external: Externals = []) {
  const added = externalViewFor(view, external);
  return navigationGroups.find(group => (added ? group.label === GROUP_LABELS[added.group] : group.views.includes(view as View)));
}
/**
 * Groups with their enabled views. Add-on views join the group their `group` names:
 * `first` ones lead it (after the atlas home, which stays Plan's entry point), the rest
 * follow the built-ins. A group that would only offer the atlas home is dropped: with
 * every module off the header shows Plan (Goals) and Settings.
 */
export function visibleGroups(enabled: Enabled, external: Externals = []) {
  return navigationGroups
    .map(group => {
      const added = external.filter(view => GROUP_LABELS[view.group] === group.label);
      const builtIn = group.views.filter(view => viewEnabled(view, enabled));
      const home = builtIn[0] === "today" ? 1 : 0;
      const views: AnyView[] = [
        ...builtIn.slice(0, home),
        ...added.filter(view => view.first).map(externalViewId),
        ...builtIn.slice(home),
        ...added.filter(view => !view.first).map(externalViewId),
      ];
      return { ...group, views };
    })
    .filter(group => group.views.some(view => view !== "today"));
}
/**
 * Related sections, drawn as edges between section hubs on the atlas home.
 * Single source of truth for "what connects to what"; pairs are undirected.
 */
export const navigationRelations: [View, View][] = [
  ["goals", "calendar"],
  ["goals", "study"],
  ["goals", "opportunities"],
  ["goals", "jobs"],
  ["herdr", "tern"],
  ["tern", "agent-skills"],
  ["calendar", "reminders"],
  ["calendar", "study"],
  ["opportunities", "calendar"],
  ["opportunities", "study"],
  ["study", "flashcards"],
  ["study", "learnharness"],
  ["study", "math"],
  ["math", "flashcards"],
  ["study", "notes"],
  ["study", "schema"],
  ["flashcards", "notes"],
  ["notes", "schema"],
  ["notes", "quick-notes"],
  ["study", "sheets"],
  ["notes", "documents"],
  ["schema", "jobs"],
  ["jobs", "inbox"],
  ["jobs", "favorites"],
  ["jobs", "pipeline"],
  ["jobs", "sources"],
  ["jobs", "triage"],
  ["favorites", "queue"],
  ["queue", "pipeline"],
  ["queue", "resumes"],
  ["queue", "questions"],
  ["pipeline", "resumes"],
  ["pipeline", "applications"],
  ["pipeline", "reminders"],
  ["pipeline", "mail"],
  ["applications", "reports"],
  ["sources", "finder"],
  ["resumes", "profile"],
  ["questions", "profile"],
  ["ai", "triage"],
  ["ai", "notes"],
  ["ai", "flashcards"],
];
/** `module` gates the group; "voice" is the voice module's id (ModuleId gains it with the voice pack). */
type ShortcutGroup = { title: string; module?: ModuleId | "voice"; shortcuts: string[][] };
const shortcutGroups: ShortcutGroup[] = [
  {
    title: "Navigate",
    shortcuts: [
      ["rika!", "Go home"],
      ["Ctrl + Alt", "Plan (outside text editing)"],
      ["Ctrl + Space · Ctrl / ⌘ + K", "Search commands, sections, and jobs"],
      ["Ctrl + Space on home", "Open Study → Math (Ctrl / ⌘ + K searches from home)"],
      ["Ctrl + Shift + Space", "Edit this page"],
      ["Ctrl + Z / Ctrl + Shift + Z", "In home's edit mode: undo / redo the last change"],
      ["Ctrl + N", "New note page; in Study it takes the selected class"],
      ["Ctrl + Shift + N", "Quick note with a class, here or in its own window"],
      ["Ctrl + Tab / Ctrl + Shift + Tab", "Next / previous tab, wrapping (works inside editors too)"],
      ["Ctrl + O", "Every open tab as a card: arrows or 1–9 to pick, Enter to open, Esc to stay"],
      ["Ctrl + T / Ctrl + W", "New tab / close tab"],
      ["Ctrl + Y", "Slide through your themes live: Ctrl + Y again for the next, Enter keeps, Esc undoes (redo while typing)"],
      [MODE_CHORD.label, "Rotate through your modes: again for the next, let go of Ctrl to switch, Esc stays"],
      ["Ctrl + ← / →", "Previous / next group in the top bar (Brain, Plan, Rika, Career, Study)"],
      ["← / →", "Previous / next tab of the page you are on (outside text, lists, the canvas and Track's cards)"],
      ["Settings, Theme, Notifications", "Search, or the tab switcher's menu"],
      [
        "Calendar / Study / Notes / Mind maps / AI",
        "Sections on home, or search",
      ],
      ["?", "Show keyboard help"],
      ["/ on home", "Ask Rika"],
      ["Alt + W on a chat home", "Bring in or hide the widgets"],
      ["Ctrl + J", "Ask Rika: the field on home, the drawer elsewhere (anywhere but a terminal)"],
      ["Ctrl + R", "Rika beside the page you are on; Ctrl + R again or Escape closes her"],
      ["Enter in Rika's field", "Ask Rika; away from home the reply lands as a toast"],
      ["F / Esc", "Toggle focused panel fullscreen / exit (outside text editing)"],
      ["Ctrl + F", "Toggle panel fullscreen anywhere, even while typing (in a terminal: Ctrl + Shift + F)"],
      ["Escape", "Close dialog or details; leave a text field"],
    ],
  },
  {
    title: "Talk to Rika",
    module: "voice",
    shortcuts: [
      ["Hold Space in Rika's field", "Talk to Rika; let go to send (a tap types a space)"],
      ["Hold Space for 8 s", "Brain dump: keeps listening; press Space again to make the plan"],
      ["Escape while Rika listens", "Drop what you said; nothing is sent"],
    ],
  },
  {
    title: "Brain",
    module: "brain",
    shortcuts: [
      ["/", "Open Sections and find a section"],
      ["Enter in section search", "Show the first match on the map; Enter again opens it"],
      ["Ctrl + Alt", "Find Plan on the map"],
      ["Drag / scroll", "Turn / zoom the Brain, or pan / zoom the 2D map"],
      ["Click a Brain group", "Open that group on its own; Escape returns to all"],
      ["Ctrl + ← / →", "Rotate the visible 3D schema left / right (outside editors and dialogs)"],
      ["Click a node", "Open that section, item, or job"],
    ],
  },
  {
    title: "Calendar",
    module: "workspace",
    shortcuts: [
      ["Delete / Backspace", "Delete the selected or focused event (outside text fields and dialogs)"],
      ["Escape", "Clear the event selection"],
      ["]", "Show or hide the side panel: the mini month, the picked day and tasks to schedule"],
    ],
  },
  {
    title: "Study",
    module: "workspace",
    shortcuts: [
      ["Space / p", "Start, pause, or resume the study timer"],
      ["s / r", "Stop / reset the study timer"],
      ["b", "Skip the current break"],
      ["[ / ]", "Fold the class list / open or close Guide & notes"],
      ["t on the Session tab", "Add a task to the queue"],
      ["m / n on the Mind map tab", "Find or switch a map / start a new one"],
      ["h / c / e / a on the Tools tab", "History, recall note, reflection note, AI suggestions"],
      ["l on the Tools tab", "Log study"],
    ],
  },
  {
    title: "Math",
    module: "workspace",
    shortcuts: [
      ["[ / ]", "Open or close the topic graph and history drawers"],
      ["Type the answer", "In a sprint it is taken the instant it is right, no Enter"],
      ["1–4", "Pick a choice in a multiple-choice sprint or problem"],
      ["Enter", "Check the answer; again for the next problem"],
      ["R", "Restart a finished sprint"],
      ["Ctrl + Space on home", "Open Math; from other pages, search → Mental math sprint · Next math lesson"],
    ],
  },
  {
    title: "Flashcards",
    module: "workspace",
    shortcuts: [
      ["n", "Quick-add a card to the deck in view; Ctrl + Space → New card does it from any page"],
      ["Tab / Enter in the add row", "Move to the back / save and start the next card"],
      ["Enter / Ctrl + Enter · Esc", "Save the quick-add card · close it"],
    ],
  },
  {
    title: "Sheets",
    module: "workspace",
    shortcuts: [
      ["↑ ↓ ← → / Home / End", "Move between cells"],
      ["Tab / Shift + Tab", "Next / previous cell, wrapping between rows"],
      ["Enter / F2 · type", "Edit the cell · replace it with what you type"],
      ["Enter / Tab · Esc while editing", "Save and move down / right · cancel the edit"],
      ["Delete / Backspace", "Clear the cell"],
    ],
  },
  {
    title: "Notes canvas",
    module: "workspace",
    shortcuts: [
      ["V L H P B E T N", "Select, lasso, pan, pen, highlighter, eraser, text, sticky"],
      ["R O I A C", "Rectangle, ellipse, line, arrow, connector"],
      ["+ / − · 0 · Shift + 1", "Zoom in / out · reset to 100% · fit the drawing"],
      ["Wheel · Ctrl + wheel · Space + drag", "Pan · zoom · pan"],
      ["Ctrl + Z / Ctrl + Y", "Undo / redo"],
      ["Ctrl + G / Ctrl + Shift + G", "Group / ungroup the selection"],
      ["Ctrl + F · Esc", "Full screen canvas · leave it"],
    ],
  },
  {
    title: "Browse & select",
    module: "applyai",
    shortcuts: [
      ["Ctrl / ⌘ + F", "Search jobs; company-only in Inbox"],
      ["/", "Search roles and companies"],
      ["j / ↓ / ↑", "Move between job rows"],
      ["Enter", "Open the focused job"],
      ["Space", "Mark or unmark a job"],
      ["Shift + click checkbox", "Select a range on this page"],
      ["0–9", "Choose a configured saved view"],
      ["c", "Focus the track filter"],
      ["v", "Toggle favorites filter"],
      ["w in New jobs", "Toggle 14-day / all-time window"],
      ["r", "Refresh the current view"],
    ],
  },
  {
    title: "Job decisions",
    module: "applyai",
    shortcuts: [
      ["Right-click", "Confirm deletion of a job or its selected group; submitted applications stay protected"],
      ["*", "Star selection; unstar if all are already starred"],
      ["g", "Add a track to marked or focused jobs"],
      ["t", "Choose a tier"],
      ["x", "Skip; in Prepare applications, mark not eligible"],
      ["a", "Add a posting; in Prepare applications, record submission"],
      ["o", "Open employer posting"],
      ["k", "Choose queue state"],
      ["s", "Choose application status; in Prepare applications, skip"],
      ["u", "Undo latest status transition"],
      ["d", "Set deadline"],
      ["n", "Set next action; in Prepare applications, next row"],
      ["p in Prepare applications", "Previous row"],
      ["l in Prepare applications", "Move to later"],
      ["R", "Choose resume"],
      ["e", "Edit notes"],
      ["q", "Log a screening question"],
    ],
  },
  {
    title: "Application preparation",
    module: "applyai",
    shortcuts: [
      ["Shift + F", "Review autofill for marked, opened or focused jobs"],
      ["w", "Stop browser worker; New jobs uses its time-window key"],
    ],
  },
  {
    title: "My applications",
    module: "applyai",
    shortcuts: [
      ["↑ ↓ ← →", "Move between application cards"],
      ["Enter / s / u / n / o", "Open / status / undo / next action / posting"],
      ["Shift + ← → / ↑ ↓", "Move the card to the next stage / track"],
      ["v / Shift + G", "Review mail proposals"],
      ["r", "Refresh pipeline"],
    ],
  },
  {
    title: "My resumes",
    module: "applyai",
    shortcuts: [
      ["t / Shift + T", "Next / previous track"],
      ["g", "Generate candidate"],
      ["v", "Review selected version"],
      ["o / Enter", "Open selected PDF"],
      ["p", "Review before promotion"],
      ["x", "Review before rejection"],
      ["b", "Rollback controls"],
    ],
  },
  {
    title: "Profile & sources",
    module: "applyai",
    shortcuts: [
      [
        "e / w / r / n in My profile",
        "Edit configuration / saved answer / refresh / resumes",
      ],
      ["j / k / ↑ / ↓ in Sources", "Choose source"],
      ["e / s / Enter in Sources", "Enable-disable / run selected source"],
      ["d / r in Sources", "Discover / refresh health"],
    ],
  },
  {
    title: "Find companies",
    module: "applyai",
    shortcuts: [
      ["j / k / ↑ / ↓", "Choose proposal"],
      ["a / Enter", "Review approval"],
      ["r / x", "Review rejection"],
      ["Shift + R", "Confirm finder run"],
      ["u", "Refresh proposals"],
    ],
  },
];
/** Pairs of related sections whose both ends are available. */
export function visibleRelations(enabled: Enabled): [View, View][] {
  return navigationRelations.filter(([a, b]) => viewEnabled(a, enabled) && viewEnabled(b, enabled));
}
const shortNames: Partial<Record<View, string>> = {
  calendar: "Calendar", study: "Study", notes: "Notes", schema: "Mind maps", ai: "AI",
};
/** Shortcut help for the active modules; navigation lines list only reachable targets. */
export function shortcutsFor(enabled: Enabled, external: Externals = []): ShortcutGroup[] {
  const groups = visibleGroups(enabled, external);
  const searches = enabled.includes("applyai") ? "commands, sections, and jobs" : "commands and sections";
  const targets = (Object.keys(shortNames) as View[]).filter(view => viewEnabled(view, enabled)).map(view => shortNames[view]);
  return shortcutGroups
    .filter(group => !group.module || enabled.includes(group.module))
    .map(group => {
      if (group.title !== "Navigate") return group;
      return {
        ...group,
        shortcuts: group.shortcuts.flatMap(row => {
          if (row[0] === "Ctrl + Alt" && row[1].startsWith("Plan")) return groups.some(item => item.label === "Plan") ? [row] : [];
          if (row[0] === "Ctrl + Space · Ctrl / ⌘ + K") return [[row[0], `Search ${searches}`]];
          if (row[0].startsWith("Ctrl + N") || row[0].startsWith("Ctrl + Shift + N")) return enabled.includes("workspace") ? [row] : [];
          if (row[0].startsWith("Calendar /"))
            return [[targets.join(" / "), row[1]]];
          return [row];
        }),
      };
    });
}
