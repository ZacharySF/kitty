import { getContext, setContext, type Snippet } from "svelte";
import type { NoteLink, View } from "./workspace";
import type { OverflowItem } from "./ui/OverflowMenu.svelte";
import type { SaveState } from "./ui/StatusDot.svelte";

/** Where a page is inside itself (a deck, a job, a map): the page header's path; the last crumb is what is open. */
export type Crumb = { label: string; onclick?: () => void };
export type WorkspaceTrail = {
  section: View | null;
  root: (() => void) | null;
  nodes: Crumb[];
};

/** Q3: a view's save state, shown as a dot beside its title and on its tab instead of status text. */
export type SaveStatus = { state: SaveState; detail?: string };

/** A page's own tabs, drawn in its header. */
export type PageTabs = {
  label: string;
  items: readonly { id: string; label: string }[];
  current: string;
  select: (id: string) => void;
};
/**
 * A list of the page's own at its left edge: the sidebar steps back for it (Sidebar.svelte). With `toggle` it folds: the
 * header's first button puts it away and brings it back, as `]` does.
 */
export type PageList = {
  /** What it lists ("notes"). */
  label: string;
  folded?: boolean;
  /** The name of what is open, which the header says while the list does not. */
  open?: string;
  toggle?: () => void;
};
/** What the page on screen puts in the header the app draws for it (PageHead.svelte). */
export type PageHeadParts = { tabs: PageTabs | null; list: PageList | null; menu: OverflowItem[]; actions: Snippet | null };

export type WorkspaceContext = {
  readonly id: string;
  readonly active: boolean;
  readonly head: PageHeadParts;
  readonly trail: WorkspaceTrail;
  setTrail: (section: View, nodes: Crumb[], root?: () => void) => void;
  clearTrail: (section?: View) => void;
  readonly status: SaveStatus | null;
  /** Reports the view's save state to its tab; `null` when it has nothing to save. */
  setStatus: (status: SaveStatus | null) => void;
  /** Opens one thing of Notes in a new app tab. */
  openTab: (link: NoteLink) => void;
  /** For a page that shows its name itself: it was pressed, `byKey` or with a pointer, and brings the sidebar. */
  callSidebar: (byKey: boolean) => void;
};

const workspaceKey = Symbol("kitty.workspace-tab");

export function provideWorkspaceContext(context: WorkspaceContext): void {
  setContext(workspaceKey, context);
}

export function useWorkspaceContext(): WorkspaceContext {
  const context = getContext<WorkspaceContext | undefined>(workspaceKey);
  if (!context) throw new Error("Workspace views require a tab context");
  return context;
}

/** Who filled each part of a header last. A page that leaves empties only what is still its own: the next page has
    already put its parts there by then. */
const holders = new WeakMap<PageHeadParts, Partial<Record<keyof PageHeadParts, symbol>>>();
function hold<K extends keyof PageHeadParts>(part: K, value: () => PageHeadParts[K], empty: PageHeadParts[K]): void {
  const { head } = useWorkspaceContext();
  const mine = Symbol(part);
  let held = holders.get(head);
  if (!held) holders.set(head, held = {});
  $effect.pre(() => {
    head[part] = value();
    held[part] = mine;
  });
  $effect.pre(() => () => { if (held[part] === mine) head[part] = empty; });
}
/** In a page's script: its tabs in the header, while it is on screen. ← / → step through them. */
export function usePageTabs(tabs: () => PageTabs | null): void {
  hold("tabs", tabs, null);
}
/** In a page's script: the list it has at its left, unless a phone shows one thing at a time. A page still loading it says so already. */
export function usePageList(list: () => PageList | null): void {
  hold("list", list, null);
}
/** In a page's script: its rarer actions, in the header's ⋯ menu. */
export function usePageMenu(items: () => OverflowItem[]): void {
  hold("menu", items, []);
}
/** In a page's script: its controls at the header's right, the one primary action last. (PageActions.svelte is the same in markup.) */
export function usePageActions(actions: () => Snippet | null): void {
  hold("actions", actions, null);
}
