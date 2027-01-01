import { api } from "./api.ts";

/**
 * Full screen: one panel, alone, on the whole screen. The panel fills the window (styles.css) and the window the screen,
 * so its menus, drawers and dialogs still open above it.
 */
export const PANEL_ATTRIBUTE = "data-kitty-panel";
/**
 * Terminal views must put data-kitty-terminal on their root, including around
 * their hidden input/textarea. Bare letter shortcuts then belong to the shell.
 * Ctrl+F toggles full screen everywhere, typing included, except in a
 * terminal (the shell's forward-char); Ctrl+Shift+F works there too. Escape
 * leaves it. Views offer the same toggle as a visible button.
 */
export const TERMINAL_ATTRIBUTE = "data-kitty-terminal";
export const FULLSCREEN_ATTRIBUTE = "data-panel-fullscreen";
/** On a page whose every letter is written into it (the calendar's line, home's): bare F is a letter there. */
export const WRITES_ATTRIBUTE = "data-writes";
/** On a field that has the keyboard before anything is typed (home's line): while it is empty the window's own keys work. */
export const WAITS_ATTRIBUTE = "data-waits";

type FocusTarget = {
  tagName: string;
  type?: string;
  isContentEditable?: boolean;
  parentElement: FocusTarget | null;
  hasAttribute(name: string): boolean;
};
function isElement(target: unknown): target is FocusTarget {
  return typeof target === "object" && target !== null && "tagName" in target && "hasAttribute" in target;
}
export type FocusContext = "terminal" | "text" | "other";
const NON_TEXT_INPUTS: Record<string, true> = { checkbox: true, radio: true, button: true, submit: true };
/** Shared focus guard for letter shortcuts. Terminal wins over its textarea; its root alone (focused when it fills the
 *  screen from outside) reads no keys, so they stay the app's. */
export function focusContext(target: unknown): FocusContext {
  if (!isElement(target)) return "other";
  for (let node = target.parentElement; node; node = node.parentElement)
    if (node.hasAttribute(TERMINAL_ATTRIBUTE)) return "terminal";
  const tag = target.tagName.toLowerCase();
  if (target.hasAttribute(WAITS_ATTRIBUTE)) return "other";
  if (tag === "textarea" || tag === "select" || target.isContentEditable) return "text";
  if (tag === "input" && !NON_TEXT_INPUTS[(target.type || "text").toLowerCase()]) return "text";
  return "other";
}

/** On a view while something small is open in it that Escape ends (what plays on a drawing page): that goes first. */
export const ESCAPE_ATTRIBUTE = "data-kitty-escape";
/** Whether Escape has something nearer to close: an open popover (ui/Popover.svelte), or what a view says. */
function escapesFirst(target: unknown): boolean {
  for (let node = isElement(target) ? target : null; node; node = node.parentElement) if (node.hasAttribute("popover") || node.hasAttribute(ESCAPE_ATTRIBUTE)) return true;
  return false;
}

type PanelEnvironment = {
  root: Pick<HTMLElement, "setAttribute" | "removeAttribute">;
  /** The page on screen, header included. */
  view(): HTMLElement | null;
  /** The panel a page is as a whole (a terminal, what is open in Notes): what fills the screen instead of the page around it. */
  pagePanel(view: HTMLElement): HTMLElement | null;
  /** Whether the page takes every letter typed on it. */
  writes?(view: HTMLElement): boolean;
  blocked(): boolean;
  activeElement(): unknown;
  changed?(panel: HTMLElement | null): void;
  /** Another panel fills the screen now. */
  moved?(): void;
};
export interface PanelFullscreen {
  active(): HTMLElement | null;
  exit(): void;
  /** Toggle the panel holding `from` (a button inside it), or exit the active one. */
  toggle(from: unknown): void;
  /** Fills the screen with `panel`, also in place of another one: the window stays as it is. Answers with that one, which still looks as it did. */
  enter(panel: HTMLElement): HTMLElement | null;
  keydownCapture(event: KeyboardEvent): void;
}
export function createPanelFullscreen(env: PanelEnvironment): PanelFullscreen {
  let current: HTMLElement | null = null;
  /** What had the focus outside the panel that took it: it gets it back. */
  let opener: { focus?: (options?: FocusOptions) => void } | null = null;
  function exit() {
    if (!current) return;
    current.removeAttribute(FULLSCREEN_ATTRIBUTE);
    env.root.removeAttribute(FULLSCREEN_ATTRIBUTE);
    const focused = env.activeElement();
    const back = current.contains(focused as Node | null) && focusContext(focused) === "other" ? opener : null;
    current = opener = null;
    env.changed?.(null);
    back?.focus?.({ preventScroll: true });
  }
  function panelFor(target: unknown): HTMLElement | null {
    const view = env.view();
    for (let node = isElement(target) ? target : null; node && node !== view; node = node.parentElement)
      if (node.hasAttribute(PANEL_ATTRIBUTE)) return node as HTMLElement;
    return view && (env.pagePanel(view) ?? view);
  }
  function toggle(from: unknown) {
    if (current) { exit(); return; }
    const panel = panelFor(from);
    if (!panel?.isConnected) return;
    current = panel;
    panel.setAttribute(FULLSCREEN_ATTRIBUTE, "");
    env.root.setAttribute(FULLSCREEN_ATTRIBUTE, "");
    const focused = env.activeElement();
    if (!panel.contains(focused as Node | null)) {
      opener = focused as HTMLElement | null;
      panel.focus({ preventScroll: true });
    }
    env.changed?.(panel);
  }
  function enter(panel: HTMLElement): HTMLElement | null {
    const before = current === panel ? null : current;
    if (!current) toggle(panel);
    else if (before) {
      current = panel;
      panel.setAttribute(FULLSCREEN_ATTRIBUTE, "");
      panel.focus({ preventScroll: true });
      env.moved?.();
    }
    return before;
  }
  function keydownCapture(event: KeyboardEvent) {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.metaKey || env.blocked()) return;
    const context = focusContext(event.target);
    const f = event.key.toLowerCase() === "f";
    const chord = event.ctrlKey && event.shiftKey;
    // Bare F never steals typing; Ctrl+F works everywhere but a terminal, the chord everywhere.
    const ctrlF = event.ctrlKey && !event.shiftKey && context !== "terminal";
    const letter = () => { const view = env.view(); return !!view && !!env.writes?.(view); };
    const switching = f && (chord || ctrlF || (context === "other" && !event.ctrlKey && !event.shiftKey && !letter()));
    // An open menu closes first. While typing, the field sees Escape first too: what it leaves, the app hands to `exit`.
    const escape = event.key === "Escape" && !event.ctrlKey && !event.shiftKey && current !== null && context !== "text" && !escapesFirst(event.target);
    if (!switching && !escape) return;
    if (!(current ?? panelFor(event.target))?.isConnected) return;
    // Own these keys before any view can reinterpret F as a page action.
    event.preventDefault();
    event.stopPropagation();
    toggle(event.target);
  }
  return { active: () => current, exit, toggle, enter, keydownCapture };
}

/** Fired on the window whenever a panel enters or leaves fullscreen. */
export const PANEL_FULLSCREEN_EVENT = "kitty-panel-fullscreen";
let installed: PanelFullscreen | null = null;

/** One after the other, so the last wish stands. `held`: the browser gave the screen and we have not given it back. */
let turn: Promise<unknown> = Promise.resolve(), held = false;
/**
 * The window on the whole screen and back. The desktop app is asked to do it: WebKitGTK's own full screen ends at every
 * typed "f". A browser does it itself; one that refuses still fills its window.
 */
function wholeScreen(doc: Document, on: boolean) {
  const root = doc.documentElement;
  turn = turn.then(async () => {
    if (root.dataset.window === "transparent") return api("/desktop/command", { command: on ? "fullscreen-on" : "fullscreen-off" });
    held = false;
    if (on) {
      await root.requestFullscreen?.();
      held = doc.fullscreenElement === root;
    } else if (doc.fullscreenElement === root) await doc.exitFullscreen();
  }).catch(() => {});
}

/** The visible Full screen buttons call this with themselves; a no-op before the app installs. */
export function togglePanelFullscreen(from: Element) {
  installed?.toggle(from);
}

/** Install once at the app root; return cleanup for Svelte's mount lifecycle. */
export function installPanelFullscreen(win: Window, doc: Document) {
  const panels = createPanelFullscreen({
    root: doc.documentElement,
    view: () => doc.querySelector<HTMLElement>(`[${PANEL_ATTRIBUTE}="view"]:not([hidden])`),
    pagePanel: (view) => view.querySelector<HTMLElement>(`:scope > .page-body > [${PANEL_ATTRIBUTE}], :scope [${PANEL_ATTRIBUTE}="page"]`),
    writes: (view) => view.querySelector(`[${WRITES_ATTRIBUTE}]`) !== null,
    blocked: () => Boolean(doc.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')),
    activeElement: () => doc.activeElement,
    changed: (panel) => {
      wholeScreen(doc, panel !== null);
      win.dispatchEvent(new Event(PANEL_FULLSCREEN_EVENT));
    },
    moved: () => win.dispatchEvent(new Event(PANEL_FULLSCREEN_EVENT)),
  });
  installed = panels;
  // A browser leaves by keys of its own too (Escape, F11).
  const screenChanged = () => { if (held && !doc.fullscreenElement) panels.exit(); };
  doc.addEventListener("fullscreenchange", screenChanged);
  // Canvas surfaces are not tab stops. Clicking them focuses their panel so F
  // targets the graph rather than the enclosing workspace view.
  const focusPanel = (event: PointerEvent) => {
    if (focusContext(event.target) !== "other" || !(event.target instanceof Element)) return;
    // A popover (top layer) keeps its own focus; clicking inside one must not close it. So does a page in a frame,
    // whose presses are told as presses on the frame (Cram.svelte).
    if (event.target.closest("[popover], iframe")) return;
    if (event.target.closest("button,a,input,summary,[tabindex]") === event.target) return;
    event.target.closest<HTMLElement>(`[${PANEL_ATTRIBUTE}]`)?.focus({ preventScroll: true });
  };
  win.addEventListener("pointerdown", focusPanel);
  win.addEventListener("keydown", panels.keydownCapture, true);
  return {
    panels,
    dispose() {
      win.removeEventListener("keydown", panels.keydownCapture, true);
      win.removeEventListener("pointerdown", focusPanel);
      doc.removeEventListener("fullscreenchange", screenChanged);
      panels.exit();
      if (installed === panels) installed = null;
    },
  };
}
