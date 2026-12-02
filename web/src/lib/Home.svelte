<script lang="ts">
  import { tick } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { cubicOut } from "svelte/easing";
  import { prefersReducedMotion } from "./appearance";
  import ChatStart from "./home/ChatStart.svelte";
  import HomeWidget from "./home/HomeWidget.svelte";
  import Icon from "./Icon.svelte";
  import LayoutPanel from "./home/LayoutPanel.svelte";
  import WidgetMenu from "./home/WidgetMenu.svelte";
  import WidgetTools from "./home/WidgetTools.svelte";
  import type { Bootstrap } from "./api";
  import { buildStore, setPreferences } from "./build.svelte";
  import { DEFAULT_BUILD } from "./buildCore";
  import { FLOAT_LIMITS, HEIGHT_LIMITS, HOME_WIDGETS, MAX_COLUMNS, RIKA_LIMITS, TOP_ZONE, WIDTH_LIMITS, chatRail, columnShares, floatBox, floatValue, homeLook, isHalf, moveFloat, nextRikaSide, placeWidget, resolveHome, rikaShare, rikaSide, rikaSideAt, savedHome, snapHeight, spareWidgets, splitWidths, widgetHeight, withHeight, withSpan, type HomeLook, type HomeWidgetId, type RikaSide } from "./home/layout";
  import { homeBoard, homeEditor, templatePicker } from "./home/templatePicker.svelte";
  import { pickLook, withLook } from "./home/looks/pick";
  import { looksFor } from "./home/looks/registry";
  import { DEFAULT_TILE, TILES } from "./home/looks/tiles/index";
  import { chatChoices, chatStart, type ChatAfter, type ChatLook, type ChatWidgets, type HomeStart } from "./home/templates";
  import { TONES, toneColor, withTone } from "./home/tones";
  import TemplateSuggestion from "./home/TemplateSuggestion.svelte";
  import { activeModules } from "./modules.svelte";
  import RikaPanel from "./rika/RikaPanel.svelte";
  import { rika } from "./rika/session.svelte";
  import Popover from "./ui/Popover.svelte";
  import Select from "./ui/Select.svelte";
  import type { View } from "./workspace";
  import { useWorkspaceContext } from "./workspaceContext.svelte";

  /**
   * Home (design review): less going on. Rika fills a column of its own, on the left unless
   * moved; beside it today, a quick note and what is up next. The morning brief lives in Rika's panel,
   * sections in search (Ctrl K); agents show only while a session runs. With every module off,
   * one quiet line says so. Which widgets show, and where, is the build's `ui.home`
   * (home/layout.ts); a template (home/templates.ts) rearranges it from Rika's panel.
   * Ctrl + Shift + Space (or "Edit home" in search) unlocks them: drag one by its
   * handle (a preview rides under the pointer while its place opens where it will land), or
   * move it with the arrow keys; drag its bottom edge (or Shift + Up/Down on the handle) to
   * set its height, double-click the edge for its own height back. Each widget's toolbar gives it a
   * colour, half or full width (two halves in a column share a row) and Remove; the Widgets menu of
   * the bar at the bottom brings one in (press it, or drag it to its place). The bar's Layout sets
   * spacing, frames (a widget without a colour drawn open, on a pane or outlined), corners and Reset home.
   * The bar also holds the colours, where Rika stands (Left, Middle, Right, Top, Floating), what home opens on
   * (with a chat start's choices under Chat), Hide Rika, Undo and Redo (Ctrl Z, Ctrl Shift Z), Cancel, which
   * drops every change, and Done, which saves the arrangement. In edit
   * mode a splitter between the two columns, and one beside Rika's column, sets how the
   * width is shared (drag, arrow keys, Shift + Left/Right on a handle, double-click to reset),
   * and Rika's column (held anywhere, or by its handle) moves between the two widget columns, to their right
   * or above them (and back to the left, where it starts): while it is held, labelled drop zones show the
   * thirds of home under a band along its top, it lands in the one it is let go over (or Left/Right on the handle), and
   * `ui.home.rika_side` keeps it. On top Rika is a short, wide band, the field under its latest message; floating, it is a
   * window over the board that drags by its title bar or moves 16px an arrow key on its handle, kept inside
   * home, its place `ui.home.rika_float`. A phone stacks both like the others. A home that opens on Rika
   * (`ui.home.start: "chat"`, home/ChatStart.svelte) shows her alone in the look `ui.home.chat_look` picks;
   * after the first message the conversation stays alone, gives way to the board (Rika's panel carries it)
   * or takes the widgets in as a rail (`ui.home.chat_after`); the board comes in for the session from the
   * Widgets button or Alt + W, or sits below the question (`ui.home.chat_widgets`). Edit mode always shows the board.
   */
  let { revision, counts, onview }: { revision: number; counts?: Bootstrap["counts"]; onview: (view: View) => unknown } = $props();
  const pane = useWorkspaceContext();
  const homeId = `home-${pane.id}`;

  const enabled = $derived(activeModules.enabled);
  const saved = $derived(resolveHome(buildStore.build.ui.home, enabled));
  /** The arrangement while editing; null when home is locked. */
  let draft = $state<HomeWidgetId[][] | null>(null);
  const editing = $derived(draft !== null);
  const columns = $derived(draft ?? saved);
  const spare = $derived(draft ? spareWidgets(draft, enabled) : []);
  let dragged = $state<HomeWidgetId | null>(null);
  /** The shares while editing (the build's `ui.home.widths` and `ui.home.rika` otherwise). */
  let draftWidths = $state<number[] | null>(null);
  let draftRika = $state<number | null>(null);
  const shares = $derived(columnShares(draftWidths ?? buildStore.build.ui.home.widths, columns.length));
  const rikaWidth = $derived(draftRika ?? buildStore.build.ui.home.rika);
  /** Where Rika's column stands while editing (the build's `ui.home.rika_side` otherwise). */
  let draftSide = $state<RikaSide | null>(null);
  const side = $derived(rikaSide(draftSide ?? buildStore.build.ui.home.rika_side, columns.length));
  /** How many widget columns stand side by side right now: two only in a window wide enough for both. */
  const wideWindow = new MediaQuery("min-width: 1200px");
  const across = () => (columns.length >= 2 && wideWindow.current ? 2 : 1);
  /** The side Rika is drawn on: a middle without two columns side by side is the left. */
  const drawn = () => rikaSide(side, across());
  /** Phone widths stack Rika over the widgets, wherever it stands. */
  const phone = new MediaQuery("max-width: 599.98px");
  /** Home's size: a floating Rika's window stays inside it. */
  let roomWidth = $state(0);
  let roomHeight = $state(0);
  const room = $derived({ width: roomWidth || FLOAT_LIMITS.width, height: roomHeight || FLOAT_LIMITS.height });
  /** A floating Rika's window while it is dragged (the build's `ui.home.rika_float` otherwise). */
  let floatDraft = $state<string | null>(null);
  const floatAt = $derived(floatBox(floatDraft ?? buildStore.build.ui.home.rika_float, room));
  const floating = $derived(side === "floating" && !phone.current);
  let floatHold: { dx: number; dy: number; pointer: number } | null = null;
  function keepFloat(value: string) {
    floatDraft = null;
    void setPreferences({ ui: { home: { rika_float: value } } });
  }
  /** The window's title bar (or its handle) held: the window follows the pointer, inside home. */
  function holdFloat(event: PointerEvent) {
    const target = event.target as HTMLElement;
    if (!floating || event.button !== 0 || !home) return;
    if (!target.closest('[data-handle="rika-float"]') && (!target.closest(".home-widget > header") || target.closest("button, input, [role='combobox']"))) return;
    event.preventDefault();
    const box = home.getBoundingClientRect();
    floatHold = { dx: event.clientX - box.left - floatAt.x, dy: event.clientY - box.top - floatAt.y, pointer: event.pointerId };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }
  function moveHeld(event: PointerEvent) {
    if (!floatHold || event.pointerId !== floatHold.pointer || !home) return;
    const box = home.getBoundingClientRect();
    const at = floatAt;
    floatDraft = floatValue(moveFloat(at, event.clientX - box.left - floatHold.dx - at.x, event.clientY - box.top - floatHold.dy - at.y, room));
  }
  function dropFloat(event: PointerEvent) {
    if (!floatHold || event.pointerId !== floatHold.pointer) return;
    floatHold = null;
    if (floatDraft !== null) keepFloat(floatDraft);
  }
  /** Arrow keys on the window's handle: 16px that way, inside home. */
  function nudgeFloat(event: KeyboardEvent) {
    const steps: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    keepFloat(floatValue(moveFloat(floatAt, step[0] * FLOAT_LIMITS.step, step[1] * FLOAT_LIMITS.step, room)));
  }
  /** The edit bar's Rika control: a side picked there, said on the bar's status line. */
  function placeRika(value: string) {
    checkpoint();
    draftSide = rikaSide(value, 2);
    said = `Rika: ${draftSide}`;
  }
  /** Rika's panel can leave home too: "rika" among the build's hidden widgets. The drawer still opens with Ctrl + J. */
  let draftPanel = $state<boolean | null>(null);
  const panel = $derived(draftPanel ?? !buildStore.build.ui.home.hidden.includes("rika"));
  /** What home opens on: its widgets, or Rika alone (the saved `ui.home.start`; the bar's choice while editing). */
  let draftStart = $state<HomeStart | null>(null);
  const savedStart = $derived<HomeStart>(buildStore.build.ui.home.start === "chat" ? "chat" : "widgets");
  /** A chat start's look, what follows its first message and the way to its widgets (the bar's Chat choices while editing). */
  let draftChat = $state<{ look: ChatLook; after: ChatAfter; widgets: ChatWidgets } | null>(null);
  const chat = $derived(draftChat ?? chatChoices(buildStore.build.ui.home));
  function pickChat(next: { chat_look?: string; chat_after?: string; chat_widgets?: string }, words: string) {
    checkpoint();
    draftChat = chatChoices({ chat_look: chat.look, chat_after: chat.after, chat_widgets: chat.widgets, ...next });
    said = words;
  }
  const LOOKS: { value: ChatLook; label: string }[] = [
    { value: "centred", label: "Centred" }, { value: "composer", label: "Field at the foot" }, { value: "rail", label: "With a rail" },
    { value: "cards", label: "Prompt cards" }, { value: "command", label: "Command line" },
  ];
  const AFTERS: { value: ChatAfter; label: string }[] = [{ value: "stay", label: "Stay" }, { value: "widgets", label: "Widgets" }, { value: "rail", label: "Rail" }];
  const WAYS: { value: ChatWidgets; label: string }[] = [{ value: "button", label: "Button" }, { value: "below", label: "Below" }, { value: "key", label: "Alt + W" }];
  /** Nothing said to Rika yet: no conversation, brain dump transcript or Agents cards to show. */
  const fresh = $derived(!rika.entries.length && !(rika.listening && rika.voice.mode === "dump") && rika.drawer.section !== "agents");
  const opensChat = $derived(!editing && savedStart === "chat");
  /** After the first message, a chat start that gives way to the board (with Rika's panel to carry the conversation). */
  const handedOver = $derived(opensChat && chat.after === "widgets" && !fresh && panel);
  /** Rika alone: until the board is brought in (never with the board below the question) or the first message hands over. */
  const chatting = $derived(opensChat && !handedOver && (chat.widgets === "below" || !homeBoard.shown));
  /** The Widgets button at the top right: a chat start that reaches its board by button, until the first message hands over. */
  const toggled = $derived(opensChat && chat.widgets === "button" && !handedOver);
  const asked = $derived(chatStart(buildStore.build.ui.home.template ?? ""));
  /** A chat start's rail: the board's widgets once the first message brings them in, else Today and Up next on the rail look. */
  const railJoins = $derived(chat.after === "rail" && !fresh);
  const railWidgets = $derived<HomeWidgetId[]>(railJoins ? columns.flat() : chat.look === "rail" ? chatRail(enabled) : []);
  // The field the reader was in goes when Rika alone gives way to the board, or comes back: the one now shown takes the focus.
  let wasChatting: boolean | null = null;
  $effect(() => {
    const now = chatting;
    if (wasChatting === null || wasChatting === now || !pane.active) {
      wasChatting = now;
      return;
    }
    wasChatting = now;
    void tick().then(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      home?.querySelector<HTMLElement>('[aria-label="Ask Rika"]')?.focus();
    });
  });
  /** Alt + W on a chat start brings the board in or takes it out (not with the board below the question). */
  function boardKey(event: KeyboardEvent) {
    if (!pane.active || !opensChat || handedOver || chat.widgets === "below") return;
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || (event.code !== "KeyW" && event.key.toLowerCase() !== "w")) return;
    if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
    event.preventDefault();
    if (!event.repeat) homeBoard.shown = !homeBoard.shown;
  }
  /** Colour-coding: a tone dragged from the palette onto a widget, or picked there and then pressed onto one. */
  let draftTones = $state<string[] | null>(null);
  const tones = $derived(draftTones ?? buildStore.build.ui.home.tones);
  /** The tone in hand: its id, or "" for the one that clears; null when none is. */
  let toneInHand = $state<string | null>(null);
  let toneOver = $state<string | null>(null);
  function paint(widget: string, tone: string | null = toneInHand) {
    if (tone === null) return;
    checkpoint();
    draftTones = withTone(tones, widget, tone || null);
  }
  /** Colour-coded (or framed) widgets make the board a grid of panes: one gutter both ways, every column ending on the same line. */
  const paned = $derived(columns.some((column) => column.some((id) => tiled(id))));
  let board = $state<HTMLElement>();
  let home = $state<HTMLElement>();
  /** Which splitter the pointer holds. */
  let sizing: "columns" | "rika" | null = null;
  /** Heights set by hand while editing (the build's `ui.home.heights` otherwise). */
  let draftHeights = $state<string[] | null>(null);
  const heights = $derived(draftHeights ?? buildStore.build.ui.home.heights ?? []);
  /** What edit mode last did, for screen readers (the bar's status line). */
  let said = $state("");
  /** Widths set by hand (`ui.home.spans`) and home's look (`density`, `frame`, `corners`, `tile`) while editing. */
  let draftSpans = $state<string[] | null>(null);
  const spans = $derived(draftSpans ?? buildStore.build.ui.home.spans ?? []);
  let draftLook = $state<HomeLook | null>(null);
  const look = $derived(draftLook ?? homeLook(buildStore.build.ui.home));
  /** The Widget looks module: with it on, each widget's Style (`ui.home.looks`) and Layout's Look (the tile system) are picked here. */
  const looksOn = $derived(buildStore.build.ui.looks?.on ?? false);
  let draftLooks = $state<string[] | null>(null);
  const widgetLooks = $derived(draftLooks ?? buildStore.build.ui.home.looks ?? []);
  /** The tile system drawn: the picked one while the module is on, else the default. */
  const tile = $derived(looksOn ? look.tile : DEFAULT_TILE);
  /** A widget drawn as a tile: every widget under a tile system other than Classic; there, coloured, or framed by the look. */
  const tiled = (widget: HomeWidgetId) => tile !== "classic" || look.frame !== "open" || !!toneColor(tones, widget);
  const half = (widget: HomeWidgetId) => isHalf(spans, widget, tiled(widget));
  /** A widget's Style: its look id, the default (its first) kept as no entry. */
  function setWidgetLook(widget: HomeWidgetId, id: string) {
    checkpoint();
    const looks = looksFor(widget);
    draftLooks = withLook(widgetLooks, widget, id === looks[0]?.id ? null : id);
    said = `${titleOf(widget)}: ${looks.find((item) => item.id === id)?.label ?? id}`;
  }
  function setWidth(widget: HomeWidgetId, wantHalf: boolean) {
    checkpoint();
    // The usual width needs no entry: a small tile's half, everyone else's full.
    const natural = isHalf([], widget, tiled(widget));
    draftSpans = withSpan(spans, widget, wantHalf === natural ? null : wantHalf ? "half" : "full");
    said = `${titleOf(widget)}: ${wantHalf ? "half" : "full"} width`;
  }

  /** Every edit as it stood before the change: Undo (Ctrl Z) steps back through them, Ctrl Shift Z forward. */
  type Snapshot = {
    draft: HomeWidgetId[][]; widths: number[]; rika: number; side: RikaSide; panel: boolean; tones: string[]; heights: string[]; spans: string[]; look: HomeLook;
    looks: string[]; start: HomeStart; chat: { look: ChatLook; after: ChatAfter; widgets: ChatWidgets };
  };
  let past = $state.raw<Snapshot[]>([]);
  let future = $state.raw<Snapshot[]>([]);
  const snapshot = (): Snapshot => ({
    draft: $state.snapshot(draft) ?? [], widths: $state.snapshot(shares), rika: rikaWidth,
    // The side as picked, not as drawn: a middle kept while the window is narrow stays a middle.
    side: rikaSide(draftSide ?? buildStore.build.ui.home.rika_side, 2), panel,
    tones: $state.snapshot(tones), heights: $state.snapshot(heights), spans: $state.snapshot(spans), look: { ...look }, looks: $state.snapshot(widgetLooks),
    start: draftStart ?? savedStart, chat: { ...chat },
  });
  const same = (a: Snapshot, b: Snapshot) => JSON.stringify(a) === JSON.stringify(b);
  /** Called before each change (a drag's start counts as one). */
  function checkpoint() {
    if (!draft) return;
    const now = snapshot();
    if (past.length && same(past[past.length - 1], now)) return;
    past = [...past.slice(-99), now];
    future = [];
  }
  function restore(state: Snapshot) {
    draft = state.draft;
    draftWidths = state.widths;
    draftRika = state.rika;
    draftSide = state.side;
    draftPanel = state.panel;
    draftTones = state.tones;
    draftHeights = state.heights;
    draftSpans = state.spans;
    draftLook = state.look;
    draftLooks = state.looks;
    // A start (or chat choices) back as saved counts as not picked, so Done leaves the board as it was.
    draftStart = state.start === savedStart ? null : state.start;
    draftChat = JSON.stringify(state.chat) === JSON.stringify(chatChoices(buildStore.build.ui.home)) ? null : state.chat;
  }
  /** One step back (or forward); a checkpoint a drag left without changing anything is skipped. */
  function travelHistory(back: boolean) {
    let from = back ? [...past] : [...future];
    const to = back ? [...future] : [...past];
    const now = snapshot();
    while (from.length && same(from[from.length - 1], now)) from = from.slice(0, -1);
    const state = from.pop();
    if (!state) {
      if (back) past = from;
      else future = from;
      return;
    }
    to.push(now);
    if (back) [past, future] = [from, to];
    else [future, past] = [from, to];
    restore(state);
    said = back ? "Undone" : "Redone";
  }
  /** Ctrl Z and Ctrl Shift Z (workspace.ts lists them) while editing, except in a text field, which keeps its own. */
  function historyKey(event: KeyboardEvent) {
    if (!draft || !pane.active || !(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "z") return;
    if ((event.target as HTMLElement | null)?.closest?.("input, textarea, [contenteditable]")) return;
    event.preventDefault();
    travelHistory(!event.shiftKey);
  }
  function setLook(change: Partial<HomeLook>) {
    checkpoint();
    draftLook = { ...look, ...change };
    if (change.tile) said = `Look: ${TILES.find((item) => item.id === change.tile)?.label ?? change.tile}`;
  }
  /** Layout's Reset home: the arrangement, sizes, colours, start and look a new workspace starts with (Undo brings yours back). */
  function resetHome() {
    checkpoint();
    const start = DEFAULT_BUILD.ui.home;
    restore({
      draft: resolveHome({ columns: start.columns, hidden: [] }, enabled), widths: [...start.widths], rika: start.rika, side: start.rika_side,
      panel: true, tones: [], heights: [], spans: [], look: homeLook(start), looks: [], start: start.start, chat: chatChoices(start),
    });
    said = "Home reset";
  }
  /** The edit bar's height: home keeps that much room (and the gap under the bar) free at its foot. */
  let barHeight = $state(0);
  /** Widgets glide to new places after a move (never when edit mode opens or a size changes), unless motion is reduced. */
  let moving = false;
  const glide = (_node: Element, { from, to }: { from: DOMRect; to: DOMRect }) => {
    if (!moving || prefersReducedMotion()) return { duration: 0 };
    const dx = from.left - to.left, dy = from.top - to.top;
    return { duration: 180, easing: cubicOut, css: (_t: number, u: number) => `transform: translate(${u * dx}px, ${u * dy}px)` };
  };

  function size(event: PointerEvent) {
    if (sizing === "columns" && board) {
      const box = board.getBoundingClientRect();
      draftWidths = splitWidths((event.clientX - box.left) / box.width);
    } else if (sizing === "rika" && home) {
      const box = home.getBoundingClientRect();
      const column = home.querySelector(".rika-column")?.getBoundingClientRect();
      // On the right Rika's inner edge is its left one; elsewhere the splitter holds its right edge.
      if (column) draftRika = rikaShare((drawn() === "right" ? column.right - event.clientX : event.clientX - column.left) / box.width);
    }
  }
  function grab(event: PointerEvent, which: "columns" | "rika") {
    checkpoint();
    sizing = which;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }
  /** Arrow keys move a splitter one step; Home and End go to its ends. */
  function step(event: KeyboardEvent, which: "columns" | "rika") {
    const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (which === "columns") {
      const now = shares[0];
      const next = event.key === "Home" ? WIDTH_LIMITS.min : event.key === "End" ? WIDTH_LIMITS.max : direction ? now + direction * WIDTH_LIMITS.step : null;
      if (next === null) return;
      checkpoint();
      draftWidths = splitWidths(next / 2);
    } else {
      const now = rikaWidth || 0.3;
      // On the right Rika's column grows to the left; elsewhere to the right.
      const outward = drawn() === "right" ? -1 : 1;
      const [near, far] = outward < 0 ? [RIKA_LIMITS.max, RIKA_LIMITS.min] : [RIKA_LIMITS.min, RIKA_LIMITS.max];
      const next = event.key === "Home" ? near : event.key === "End" ? far : direction ? now + direction * outward * 0.02 : null;
      if (next === null) return;
      checkpoint();
      draftRika = rikaShare(next);
    }
    event.preventDefault();
  }
  let failure = $state("");
  const titleOf = (id: HomeWidgetId | "rika") => (id === "rika" ? "Rika" : HOME_WIDGETS.find((widget) => widget.id === id)!.title);

  $effect(() => {
    if (homeEditor.on && !draft) draft = saved.map((column) => [...column]);
  });
  // Ctrl + Shift + Space (App): the page edit shortcut opens and closes home's own edit mode.
  $effect(() => {
    const toggle = () => {
      if (!pane.active) return;
      if (draft) void done();
      else homeEditor.on = true;
    };
    window.addEventListener("kitty:edit-home", toggle);
    return () => window.removeEventListener("kitty:edit-home", toggle);
  });
  async function done() {
    failure = "";
    // Plain copies: the draft and the build are reactive proxies, which the save cannot clone.
    const next = savedHome($state.snapshot(draft) ?? [], $state.snapshot(buildStore.build.ui.home), enabled);
    const sized = { widths: draftWidths ? $state.snapshot(draftWidths) : $state.snapshot(buildStore.build.ui.home.widths), rika: draftRika ?? buildStore.build.ui.home.rika };
    const hidden = [...next.hidden.filter((id) => id !== "rika"), ...(panel ? [] : ["rika"])];
    const placed = { rika_side: draftSide ?? buildStore.build.ui.home.rika_side, start: draftStart ?? savedStart };
    const talk = draftChat ? { chat_look: draftChat.look, chat_after: draftChat.after, chat_widgets: draftChat.widgets } : {};
    const styled = { tones: $state.snapshot(tones), heights: $state.snapshot(heights), spans: $state.snapshot(spans), looks: $state.snapshot(widgetLooks), ...look };
    if (!(await setPreferences({ ui: { home: { ...next, hidden, ...sized, ...placed, ...talk, ...styled } } }))) {
      failure = "Could not save the arrangement.";
      return;
    }
    // A start (or its choices) just chosen shows itself.
    if (draftStart || draftChat) homeBoard.shown = false;
    leave();
  }
  /** Cancel (and the end of Done): home as the build has it; Cancel saves nothing. */
  function leave() {
    draft = null;
    draftWidths = null;
    draftHeights = null;
    draftSpans = null;
    draftLook = null;
    draftLooks = null;
    said = "";
    failure = "";
    draftRika = null;
    draftSide = null;
    draftStart = null;
    draftChat = null;
    draftPanel = null;
    draftTones = null;
    toneInHand = null;
    past = [];
    future = [];
    homeEditor.on = false;
  }
  function place(id: HomeWidgetId, column: number, before?: HomeWidgetId) {
    if (!draft) return;
    const next = placeWidget(draft, id, column, before);
    if (JSON.stringify(next) === JSON.stringify(draft)) return;
    moving = true;
    draft = next;
    void tick().then(() => (moving = false));
  }
  /** Dragging over a widget: the dragged one lands above or below it, by which half the pointer is in. */
  function over(event: DragEvent, column: number, index: number) {
    if (!dragged || !draft) return;
    event.preventDefault();
    event.stopPropagation();
    const target = draft[column][index];
    if (target === dragged) return;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const below = event.clientY > box.top + box.height / 2;
    const others = draft[column].filter((id) => id !== dragged);
    place(dragged, column, below ? others[others.indexOf(target) + 1] : target);
  }
  /** Arrow keys on a handle: up and down within the column, left and right across columns. */
  function nudge(event: KeyboardEvent, id: HomeWidgetId, column: number, index: number) {
    if (resizeByKey(event, id, column)) return;
    if (!draft || event.shiftKey || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    checkpoint();
    const items = draft[column];
    if (event.key === "ArrowUp" && index > 0) place(id, column, items[index - 1]);
    else if (event.key === "ArrowDown" && index < items.length - 1) place(id, column, items[index + 2]);
    else if (event.key === "ArrowLeft" && column > 0) place(id, column - 1);
    else if (event.key === "ArrowRight" && column < MAX_COLUMNS - 1) place(id, column + 1);
    else return;
    // A move across columns redraws the widget: its handle takes the focus back.
    void tick().then(() => {
      document.querySelector<HTMLElement>(`[data-handle="${id}"]`)?.focus();
      const at = draft?.findIndex((items) => items.includes(id)) ?? -1;
      if (at >= 0 && draft) said = `${titleOf(id)}: column ${at + 1}, ${draft[at].indexOf(id) + 1} of ${draft[at].length}`;
    });
  }
  /** Shift + arrows on a handle: Up and Down set the widget's height, Left and Right its column's width. */
  function resizeByKey(event: KeyboardEvent, id: HomeWidgetId, column: number) {
    if (!draft || !event.shiftKey || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return false;
    event.preventDefault();
    checkpoint();
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      const box = board?.querySelector(`[data-widget="${id}"] .home-widget`)?.getBoundingClientRect();
      const now = widgetHeight(heights, id) ?? box?.height ?? HEIGHT_LIMITS.min;
      const next = snapHeight(now + (event.key === "ArrowDown" ? 1 : -1) * HEIGHT_LIMITS.key);
      draftHeights = withHeight(heights, id, next);
      said = `${titleOf(id)}: ${next} pixels tall`;
    } else if (columns.length === 2) {
      // Right widens the widget's own column, Left narrows it.
      const grow = (event.key === "ArrowRight" ? 1 : -1) * (column === 0 ? 1 : -1);
      draftWidths = splitWidths((shares[0] + grow * WIDTH_LIMITS.step) / 2);
      const own = draftWidths[column];
      said = `${titleOf(id)}: column ${column + 1} is ${Math.round((own / 2) * 100)}% of the board`;
    }
    return true;
  }

  /** A widget (or Rika's column) held by its handle (Rika's anywhere): a preview rides under the pointer and its place opens where it would land. */
  let carrying = $state<{ id: HomeWidgetId | "rika"; x: number; y: number; pointer: number } | null>(null);
  /** Rika's drop zones while its column is held: a band along home's top, under it the thirds of home, or its halves without a middle. */
  const SIDE_LABELS: Record<RikaSide, string> = { left: "Left", middle: "Middle", right: "Right", top: "Top", floating: "Floating" };
  const zones = $derived<RikaSide[]>(carrying?.id !== "rika" ? [] : across() < 2 ? ["top", "left", "right"] : ["top", "left", "middle", "right"]);
  function carry(event: PointerEvent, id: HomeWidgetId | "rika") {
    if (!draft || event.button !== 0) return;
    event.preventDefault();
    checkpoint();
    carrying = { id, x: event.clientX, y: event.clientY, pointer: event.pointerId };
    if (id !== "rika") dragged = id;
  }
  /** Arrow keys on Rika's handle: one place to the left or the right. */
  function nudgeRika(event: KeyboardEvent) {
    const direction = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!direction) return;
    event.preventDefault();
    checkpoint();
    draftSide = nextRikaSide(side, direction, across());
    said = `Rika: ${draftSide}`;
    // On the left Rika stands before the widgets in the page, so a move there redraws it: its handle takes the focus back.
    void tick().then(() => document.querySelector<HTMLElement>('[data-handle="rika"]')?.focus());
  }
  // The window hears the rest of the drag: a move across columns redraws the widget, handle and all.
  const holding = $derived(carrying?.pointer ?? null);
  $effect(() => {
    if (holding === null) return;
    window.addEventListener("pointermove", travel);
    window.addEventListener("pointerup", letGo);
    window.addEventListener("pointercancel", letGo);
    return () => {
      window.removeEventListener("pointermove", travel);
      window.removeEventListener("pointerup", letGo);
      window.removeEventListener("pointercancel", letGo);
    };
  });
  function travel(event: PointerEvent) {
    if (!carrying || event.pointerId !== carrying.pointer || !draft) return;
    carrying = { ...carrying, x: event.clientX, y: event.clientY };
    const held = carrying.id;
    if (held === "rika") {
      // Rika lands on top over the band along home's top, else in the third of home the pointer is over.
      const box = home?.getBoundingClientRect();
      if (box) draftSide = rikaSideAt((event.clientX - box.left) / box.width, across(), (event.clientY - box.top) / box.height);
      return;
    }
    const hits = document.elementsFromPoint(event.clientX, event.clientY);
    const slot = hits.find((node) => node instanceof HTMLElement && node.dataset.widget && board?.contains(node)) as HTMLElement | undefined;
    const column = hits.find((node) => node instanceof HTMLElement && node.dataset.column !== undefined && board?.contains(node)) as HTMLElement | undefined;
    if (slot) {
      const target = slot.dataset.widget as HomeWidgetId;
      if (target === held) return;
      const at = draft.findIndex((items) => items.includes(target));
      const box = slot.getBoundingClientRect();
      const others = draft[at].filter((item) => item !== held);
      place(held, at, event.clientY > box.top + box.height / 2 ? others[others.indexOf(target) + 1] : target);
    } else if (column) {
      // Below a column's last widget (or in the free column): the end of that column.
      const index = Number(column.dataset.column);
      const last = column.querySelector<HTMLElement>("[data-widget]:last-of-type");
      if (!last || event.clientY > last.getBoundingClientRect().bottom) place(held, index);
    }
  }
  function letGo(event: PointerEvent) {
    if (!carrying || event.pointerId !== carrying.pointer) return;
    const id = carrying.id;
    carrying = null;
    dragged = null;
    if (id === "rika") {
      said = `Rika: ${side}`;
      return;
    }
    const at = draft?.findIndex((items) => items.includes(id)) ?? -1;
    if (at >= 0 && draft) said = `${titleOf(id)}: column ${at + 1}, ${draft[at].indexOf(id) + 1} of ${draft[at].length}`;
  }

  /** A widget's bottom edge held by the pointer: its height follows, on the 8px grid. */
  let stretching: { id: HomeWidgetId; from: number; start: number; pointer: number } | null = null;
  function grabEdge(event: PointerEvent, id: HomeWidgetId) {
    if (event.button !== 0) return;
    const box = board?.querySelector(`[data-widget="${id}"] .home-widget`)?.getBoundingClientRect();
    if (!box) return;
    event.preventDefault();
    checkpoint();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    stretching = { id, from: event.clientY, start: box.height, pointer: event.pointerId };
  }
  function stretch(event: PointerEvent) {
    if (!stretching || event.pointerId !== stretching.pointer) return;
    draftHeights = withHeight(heights, stretching.id, snapHeight(stretching.start + event.clientY - stretching.from));
  }
  function letEdgeGo(event: PointerEvent) {
    if (!stretching || event.pointerId !== stretching.pointer) return;
    const pixels = widgetHeight(heights, stretching.id);
    if (pixels !== null) said = `${titleOf(stretching.id)}: ${pixels} pixels tall`;
    stretching = null;
  }
  /** A new widget joins the shortest column. */
  function add(id: HomeWidgetId) {
    if (!draft) return;
    checkpoint();
    const shortest = draft.length ? draft.reduce((best, column, index) => (column.length < draft![best].length ? index : best), 0) : 0;
    place(id, shortest);
  }

  /** "/" asks Rika. */
  export function focusSearch() {
    if (pane.active) rika.showDrawer();
  }
  /** "Open module settings" lands on Settings' Modules page (`#settings/modules`). */
  function openModuleSettings() {
    onview("settings");
    if (location.hash === "#settings") history.replaceState(history.state, "", "#settings/modules");
  }
</script>

<svelte:window onkeydown={(event) => { boardKey(event); historyKey(event); }} />

<!-- A floating Rika's handle, at the right of its title row: the arrow keys move the window. -->
{#snippet floatHandle()}
  <button type="button" class="handle" data-handle="rika-float" aria-label="Move Rika: drag the title bar, or use the arrow keys" title="Drag, or use the arrow keys" onkeydown={nudgeFloat}>
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M5 3.5h.01M5 8h.01M5 12.5h.01M11 3.5h.01M11 8h.01M11 12.5h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>
  </button>
{/snippet}

<!-- A chat start's rail: Today and Up next, or the board's widgets once the first message brings them in. -->
{#snippet chatRailWidgets()}
  {#each railWidgets as widget (widget)}
    <HomeWidget {widget} idPrefix={`${homeId}-rail`} {revision} {onview} />
  {/each}
{/snippet}

<!-- While editing Rika keeps its column, dimmed and still like a widget's content, under its own handle;
     the whole column drags. With the panel off home, the template offer (the palette's Templates) still shows in it. -->
{#snippet rikaColumn()}
  {#if panel || templatePicker.open}
    <!-- The keyboard way is the handle's arrow keys, or the bar's Rika control. -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="rika-column" class:editing class:held={carrying?.id === "rika"} class:floating
      style:left={floating ? `${floatAt.x}px` : null} style:top={floating ? `${floatAt.y}px` : null}
      style:width={floating ? `${floatAt.w}px` : null} style:height={floating ? `${floatAt.h}px` : null}
      onpointerdown={(event) => (editing ? carry(event, "rika") : holdFloat(event))} onpointermove={moveHeld} onpointerup={dropFloat} onpointercancel={dropFloat}>
      {#if editing}
        <div class="tools">
          <button type="button" class="handle" data-handle="rika" aria-label="Move Rika: drag, or use the arrow keys" onkeydown={nudgeRika}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M5 3.5h.01M5 8h.01M5 12.5h.01M11 3.5h.01M11 8h.01M11 12.5h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>
          </button>
        </div>
      {/if}
      <div class="rika-slot" inert={editing}>
        <RikaPanel id={`${homeId}-rika`} active={pane.active}>
          {#snippet lead()}<TemplateSuggestion {counts} />{/snippet}
          <!-- Her own page (Chat, Agents, Customise, Memory…) opens from here, since the bar's Rika button is home;
               floating on home, the title row is also her drag handle. -->
          {#snippet tail()}<span class="rika-title-tools">{#if floating && !editing}{@render floatHandle()}{/if}<button type="button" class="icon-button" aria-label="Open Rika's page" title="Open Rika's page"
              onclick={() => onview("rika")}><Icon name="expand" size={16} /></button></span>{/snippet}
        </RikaPanel>
      </div>
    </div>
    {#if editing && side !== "top" && side !== "floating"}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <div class="splitter rika" role="separator" aria-orientation="vertical" aria-label="Width of Rika's column" tabindex="0"
        aria-valuemin={RIKA_LIMITS.min * 100} aria-valuemax={RIKA_LIMITS.max * 100} aria-valuenow={Math.round((rikaWidth || 0.3) * 100)}
        onpointerdown={(event) => grab(event, "rika")} onpointermove={size} onpointerup={() => (sizing = null)} onpointercancel={() => (sizing = null)}
        onkeydown={(event) => step(event, "rika")} ondblclick={() => { checkpoint(); draftRika = 0; }}></div>
    {/if}
  {/if}
{/snippet}

{#snippet boardRegion()}
  <div class="board" class:editing class:paned class:sized={columns.length === 2} bind:this={board} role="region" aria-label="Home widgets"
    style:--board-columns={columns.length === 2 ? `minmax(0, ${shares[0]}fr) minmax(0, ${shares[1]}fr)` : null}>
    {#each columns as column, index (index)}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="column" data-column={index} ondragover={(event) => { if (dragged && !carrying) { event.preventDefault(); place(dragged, index); } }}>
        {#each column as widget, row (widget)}
          {@const height = widgetHeight(heights, widget)}
          {@const drawn = pickLook(looksFor(widget), widgetLooks, widget, looksOn)?.id}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <div class="slot" data-widget={widget} data-look={drawn} data-span={half(widget) ? "half" : null} class:dragged={dragged === widget} class:toned={!!toneColor(tones, widget)} class:tone-over={toneOver === widget}
            class:tile={tiled(widget)}
            class:sized={height !== null} style:--tone={toneColor(tones, widget)} style:--widget-height={height === null ? null : `${height}px`}
            animate:glide
            ondragover={(event) => { if (toneInHand !== null && !dragged) { event.preventDefault(); toneOver = widget; } else over(event, index, row); }}
            ondragleave={() => { if (toneOver === widget) toneOver = null; }}
            ondrop={(event) => { event.preventDefault(); if (toneInHand !== null && !dragged) { paint(widget); toneOver = null; toneInHand = null; } }}
            onclick={() => { if (editing && toneInHand !== null) paint(widget); }}
            onpointerdown={(event) => { if (editing && toneInHand === null && !(event.target as HTMLElement).closest("button, input, textarea, select, a, [data-resize], .widget-tools")) carry(event, widget); }}>
            {#if editing}
              <WidgetTools id={widget} title={titleOf(widget)} tone={tones.find((item) => item.startsWith(`${widget}:`))?.slice(widget.length + 1) ?? ""} half={half(widget)}
                looks={looksOn ? looksFor(widget) : []} look={drawn ?? ""}
                onhandlekey={(event) => nudge(event, widget, index, row)} onhandledown={(event) => carry(event, widget)}
                ontone={(tone) => paint(widget, tone)} onwidth={(wantHalf) => setWidth(widget, wantHalf)} onlook={(id) => setWidgetLook(widget, id)}
                onremove={() => { if (!draft) return; checkpoint(); draft = draft.map((items) => items.filter((id) => id !== widget)); said = `${titleOf(widget)} removed`; }} />
            {/if}
            <div class="content" inert={editing}>
              <HomeWidget {widget} idPrefix={homeId} {revision} {onview} placeholder={editing} looks={widgetLooks} />
            </div>
            {#if editing}
              <!-- The keyboard way is Shift + Up/Down on the handle. -->
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <div class="resize" data-resize="height" aria-hidden="true" title="Drag to set the height; double-click for its own"
                onpointerdown={(event) => grabEdge(event, widget)} onpointermove={stretch} onpointerup={letEdgeGo} onpointercancel={letEdgeGo}
                ondblclick={() => { checkpoint(); draftHeights = withHeight(heights, widget, null); said = `${titleOf(widget)}: its own height`; }}></div>
            {/if}
          </div>
        {/each}
        {#if editing && index === 0 && columns.length === 2}
          <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
          <div class="splitter" role="separator" aria-orientation="vertical" aria-label="Width of the two widget columns" tabindex="0"
            aria-valuemin={WIDTH_LIMITS.min * 50} aria-valuemax={WIDTH_LIMITS.max * 50} aria-valuenow={Math.round(shares[0] * 50)}
            onpointerdown={(event) => grab(event, "columns")} onpointermove={size} onpointerup={() => (sizing = null)} onpointercancel={() => (sizing = null)}
            onkeydown={(event) => step(event, "columns")} ondblclick={() => { checkpoint(); draftWidths = [1, 1]; }}></div>
        {/if}
      </div>
    {/each}
    {#if editing && columns.length < MAX_COLUMNS}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="column spare" data-column={columns.length} ondragover={(event) => { if (dragged && !carrying) { event.preventDefault(); place(dragged, columns.length); } }}></div>
    {/if}
    {#if !enabled.length}
      <p class="quiet">Modules are off. <button type="button" class="text-button" onclick={openModuleSettings}>Turn some on</button></p>
    {/if}
  </div>
{/snippet}

<div class="home" class:paned class:editing class:solo={!panel && !templatePicker.open} class:chat={chatting} class:below={chatting && chat.widgets === "below"} class:opens-chat={toggled}
  data-tutorial="home" data-rika={side} data-density={look.density} data-frame={look.frame} data-corners={look.corners} data-tile={tile}
  bind:this={home} bind:clientWidth={roomWidth} bind:clientHeight={roomHeight}
  style:--rika-column={rikaWidth ? `${Math.round(rikaWidth * 100)}%` : null} style:--rika-inline={rikaWidth ? `${Math.round(rikaWidth * 100)}cqi` : null}
  style:--home-columns={columns.length === 2 ? `minmax(0, ${shares[0]}fr) var(--rika-column) minmax(0, ${shares[1]}fr)` : null}
  style:--edit-room={editing && barHeight ? `${barHeight + 38}px` : null}>
  {#if toggled}
    <button type="button" class="text-button widgets-toggle" aria-pressed={homeBoard.shown} title="Alt + W" onclick={() => (homeBoard.shown = !homeBoard.shown)}>Widgets</button>
  {/if}
  {#if chatting}
    <ChatStart active={pane.active} ask={asked.ask} prompts={asked.prompts} hints={asked.hints} look={chat.look} {fresh}
      rail={railWidgets.length ? chatRailWidgets : undefined} railLabel={railJoins ? "Widgets" : "Today and up next"} joins={railJoins}>
      {#snippet lead()}<TemplateSuggestion {counts} />{/snippet}
    </ChatStart>
    {#if chat.widgets === "below"}{@render boardRegion()}{/if}
  {:else}
    <!-- Unless it is on the right Rika comes first in the page too, so Tab follows what is seen. -->
    {#if side !== "right"}{@render rikaColumn()}{/if}
    {@render boardRegion()}
    {#if side === "right"}{@render rikaColumn()}{/if}
  {/if}
  {#if editing}
    <div class="edit-bar" role="toolbar" aria-label="Home editing" bind:offsetHeight={barHeight}>
      <span class="count">Editing home</span>
      <span class="sr-only" role="status">{said}</span>
      <i class="rule"></i>
      <WidgetMenu widgets={spare} placement="top" onpick={add} ondrag={(id) => { if (id) checkpoint(); dragged = id; }} />
      <LayoutPanel {look} tiles={looksOn ? TILES : []} onlook={setLook} onreset={resetHome} />
      <div class="swatches" role="group" aria-label="Colours">
        {#each [{ id: "", label: "None", color: "" }, ...TONES] as tone (tone.id)}
          <button type="button" class="swatch" class:none={!tone.id} draggable="true" aria-pressed={toneInHand === tone.id} aria-label={tone.label} title={tone.label}
            style:--tone={tone.color || null}
            ondragstart={(event) => { toneInHand = tone.id; event.dataTransfer?.setData("text/plain", tone.label); if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy"; }}
            ondragend={() => { toneInHand = null; toneOver = null; }}
            onclick={() => (toneInHand = toneInHand === tone.id ? null : tone.id)}></button>
        {/each}
      </div>
      <i class="rule"></i>
      <span class="bar-label" aria-hidden="true">Rika</span>
      <Select kind="list" label="Rika" value={drawn()} onchange={placeRika}
        options={[{ value: "left", label: "Left" }, { value: "middle", label: "Middle", disabled: across() < 2, hint: across() < 2 ? "Needs two columns" : undefined },
          { value: "right", label: "Right" }, { value: "top", label: "Top" }, { value: "floating", label: "Floating" }]} />
      <span class="bar-label" aria-hidden="true">Opens on</span>
      <Select kind="segments" label="Opens on" value={draftStart ?? savedStart}
        onchange={(value) => { checkpoint(); draftStart = value === "chat" ? "chat" : "widgets"; said = `Opens on: ${value === "chat" ? "Chat" : "Widgets"}`; }}
        options={[{ value: "widgets", label: "Widgets" }, { value: "chat", label: "Chat" }]} />
      {#if (draftStart ?? savedStart) === "chat"}
        <Popover label="Chat start" placement="top-start">
          {#snippet trigger(props)}
            <button type="button" class="text-button chat-choices" aria-label="Chat start" title="How the chat start looks and leads to the widgets" {...props}>Chat<span class="chev" aria-hidden="true"></span></button>
          {/snippet}
          <div class="choices">
            <span class="choice-label" aria-hidden="true">Look</span>
            <Select kind="list" label="Look" value={chat.look} options={LOOKS}
              onchange={(value) => pickChat({ chat_look: value }, `Look: ${LOOKS.find((item) => item.value === value)?.label}`)} />
            <span class="choice-label" aria-hidden="true">After first message</span>
            <Select kind="segments" label="After first message" value={chat.after} options={AFTERS}
              onchange={(value) => pickChat({ chat_after: value }, `After first message: ${AFTERS.find((item) => item.value === value)?.label}`)} />
            <span class="choice-label" aria-hidden="true">Widgets</span>
            <Select kind="segments" label="Widgets" value={chat.widgets} options={WAYS}
              onchange={(value) => pickChat({ chat_widgets: value }, `Widgets: ${WAYS.find((item) => item.value === value)?.label}`)} />
          </div>
        </Popover>
      {/if}
      <i class="rule"></i>
      <button type="button" class="text-button" onclick={() => { checkpoint(); draftPanel = !panel; }}>{panel ? "Hide Rika" : "Show Rika"}</button>
      <i class="rule"></i>
      <button type="button" class="bar-icon" aria-label="Undo" title="Undo (Ctrl Z)" disabled={!past.length} onclick={() => travelHistory(true)}>
        <Icon name="undo" size={16} />
      </button>
      <button type="button" class="bar-icon" aria-label="Redo" title="Redo (Ctrl Shift Z)" disabled={!future.length} onclick={() => travelHistory(false)}>
        <Icon name="redo" size={16} />
      </button>
      {#if failure}<span class="failure" role="alert">{failure}</span>{/if}
      <button type="button" class="text-button" onclick={leave}>Cancel</button>
      <button type="button" class="pill primary" onclick={done}>Done</button>
    </div>
  {/if}
  {#if zones.length}
    <div class="drop-zones" aria-hidden="true" style:--zones={zones.length - 1} style:--top-zone={`${TOP_ZONE * 100}%`}>
      {#each zones as place (place)}
        <div class="zone" class:top={place === "top"} data-drop-zone={place} data-over={String(drawn() === place)}><span>{SIDE_LABELS[place]}</span></div>
      {/each}
    </div>
  {/if}
  {#if carrying}
    <div class="drag-preview" data-drag-preview aria-hidden="true" style:left={`${carrying.x - 110}px`} style:top={`${carrying.y - 24}px`}>{titleOf(carrying.id)}</div>
  {/if}
</div>

<style>
  .rika-title-tools {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  /* Fills the room App gives it (zero basis: a widget never sizes the row); the board and
     Rika scroll on their own, so the page itself never does. Side margins match main's. */
  .home {
    --rika-column: clamp(340px, 30vw, 460px);
    /* Rika's width as a length the tiles can subtract (a share set by hand comes in the board's own units). */
    --rika-inline: clamp(340px, 30vw, 460px);
    /* Spacing (ui.home.density): open widgets' gutters and rows, tiles' gaps and padding; corners (ui.home.corners): the tiles' radius.
       A tile system (looks/tiles/tiles.css) sets its own `--tile-sys-*`; Comfortable and Rounded keep them, the others scale or replace them. */
    --open-rail: 48px;
    --open-gutter: 48px;
    --open-row: 28px;
    --tile-rail: 28px;
    --tile-gap: var(--tile-sys-gap, 20px);
    --tile-pad: var(--tile-sys-pad, 18px);
    --tile-radius: var(--tile-sys-radius, 22px);
    --rail-gap: var(--open-rail);
    flex: 1 1 0px;
    min-height: 120px;
    width: 100%;
    max-width: 1560px;
    margin-inline: auto;
    padding: 12px 26px 0;
    box-sizing: border-box;
    display: grid;
    grid-template-columns: var(--rika-column) minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    gap: var(--rail-gap);
  }
  .home.solo {
    grid-template-columns: minmax(0, 1fr);
  }
  .board {
    --gutter: var(--open-gutter);
    --row-gap: var(--open-row);
    container-type: inline-size;
    min-width: 0;
    min-height: 0;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
    align-content: start;
    gap: 20px var(--gutter);
    padding-right: 4px;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: var(--hairline) transparent;
  }
  /* A column is rows of widgets. A widget takes a whole row, a half (a small tile, or one
     set to half width) half of it, so two halves next to each other stand side by side and
     a half with no half beside it still fills its row. */
  .column {
    min-width: 0;
    display: flex;
    flex-flow: row wrap;
    align-content: flex-start;
    gap: var(--row-gap);
  }
  .slot {
    flex: 1 1 100%;
    min-width: 0;
  }
  .slot[data-span="half"] {
    flex-basis: calc(50% - var(--row-gap) / 2);
  }
  /* Half a column must still hold a widget: on a board too narrow for that (a phone, or two
     columns in a small window) a half takes its whole row like the others. */
  @container (max-width: 439.98px) {
    .slot[data-span="half"] {
      flex-basis: 100%;
    }
  }
  @media (min-width: 1200px) {
    @container (max-width: 899.98px) {
      .board.sized .slot[data-span="half"] {
        flex-basis: 100%;
      }
    }
  }
  /* Tiles sit closer than open widgets do, and as far from each other down as across. */
  .home.paned {
    --rail-gap: var(--tile-rail);
  }
  .board.paned {
    --gutter: var(--tile-gap);
    --row-gap: var(--tile-gap);
  }
  .home[data-density="compact"] {
    --open-rail: 32px;
    --open-gutter: 32px;
    --open-row: 16px;
    --tile-rail: 18px;
    --tile-gap: calc(var(--tile-sys-gap, 20px) * 0.6);
    --tile-pad: calc(var(--tile-sys-pad, 18px) * 0.78);
  }
  .home[data-density="spacious"] {
    --open-rail: 64px;
    --open-gutter: 64px;
    --open-row: 40px;
    --tile-rail: 40px;
    --tile-gap: calc(var(--tile-sys-gap, 20px) * 1.4);
    --tile-pad: calc(var(--tile-sys-pad, 18px) * 4 / 3);
  }
  .home[data-corners="square"] {
    --tile-radius: 6px;
  }
  .home[data-corners="round"] {
    --tile-radius: 34px;
  }
  /* Two columns share the room as the build says (even unless resized), once both fit side by side. */
  @media (min-width: 1200px) {
    .board.sized {
      grid-template-columns: var(--board-columns);
    }
  }
  /* A splitter: a hairline down the gap with a short grip, wide enough to catch. */
  .home {
    position: relative;
  }
  .board.editing .column {
    position: relative;
  }
  .splitter {
    position: absolute;
    top: 0;
    bottom: 0;
    right: calc(var(--gutter) / -2 - 5.5px);
    width: 11px;
    cursor: col-resize;
    touch-action: none;
    background:
      linear-gradient(var(--muted), var(--muted)) center / 3px 44px no-repeat,
      linear-gradient(var(--hairline), var(--hairline)) center / 1px 100% no-repeat;
  }
  /* Rika's splitter stands in Rika's own track, on its inner edge: right of it, or left of it when Rika is on the right. */
  .splitter.rika {
    position: relative;
    top: auto;
    bottom: auto;
    right: auto;
    z-index: 2;
    grid-column: 1;
    grid-row: 1;
    justify-self: end;
    margin-right: calc(var(--rail-gap) / -2 - 5.5px);
  }
  .home[data-rika="right"] .splitter.rika {
    grid-column: 2;
    justify-self: start;
    margin-right: 0;
    margin-left: calc(var(--rail-gap) / -2 - 5.5px);
  }
  .splitter:hover,
  .splitter:focus-visible {
    outline: none;
    background:
      linear-gradient(var(--ink), var(--ink)) center / 3px 44px no-repeat,
      linear-gradient(var(--muted), var(--muted)) center / 1px 100% no-repeat;
  }
  @media (max-width: 1199.98px) {
    .board .splitter {
      display: none;
    }
  }
  /* Edit mode: each widget gains its toolbar and a faint dashed outline and stops taking clicks; a dashed box marks a free column.
     Home stops above the bar (its height, its distance from the window's foot and a gap), so it covers no widget. */
  .home.editing {
    padding-bottom: var(--edit-room, 96px);
  }
  .board.editing .column {
    min-height: 120px;
  }
  .column.spare {
    border: 1px dashed var(--hairline);
    border-radius: var(--tile-radius);
  }
  .board.editing .slot {
    outline: 1px dashed color-mix(in srgb, var(--ink) 16%, transparent);
    outline-offset: 4px;
    border-radius: var(--tile-radius);
  }
  .board.editing .slot:hover,
  .board.editing .slot:focus-within {
    outline-color: color-mix(in srgb, var(--ink) 38%, transparent);
  }
  .slot.dragged {
    opacity: 0.4;
  }
  /* Classic tiles: a colour-coded widget is a tile, as a phone's or a desktop's widgets are: a pane of its
     tone mixed into the page colour, no outline (dark glass with a lit top edge, or one flat
     fill on a theme whose surfaces are flat). The Panels and Outline frames make every other
     widget a tile too. Every other tile system (looks/tiles/) makes every widget a tile, painted
     from its `--tile-*` tokens, its tone mixed in; Outline adds a hairline. The widget's own top rule goes; the pane is its frame. */
  /* A widget with nothing to show right now (Agents with no session) keeps no empty pane. */
  .board:not(.editing) .slot.tile:not(:has(:global(.home-widget))) {
    display: none;
  }
  /* Every tile is one height (a share of an even column's width), so rows line up across
     columns and the tiles' top edge is the board's (and Rika's) top line; one with more to
     show grows, and one sized by hand keeps its height. */
  .slot.tile {
    display: flex;
    flex-direction: column;
    padding: var(--tile-pad);
    border-radius: var(--tile-radius);
  }
  .home[data-tile="classic"] .slot.toned {
    background:
      linear-gradient(180deg, color-mix(in srgb, var(--ink) 5%, transparent), transparent 42%),
      color-mix(in srgb, var(--tone) 22%, var(--solid-void, #000));
    box-shadow: inset 0 1px 0 color-mix(in srgb, var(--ink) 9%, transparent);
  }
  .home[data-tile="classic"][data-frame="panel"] .slot.tile:not(.toned) {
    background: color-mix(in srgb, var(--ink) 5%, var(--solid-void, #000));
    box-shadow: inset 0 1px 0 color-mix(in srgb, var(--ink) 7%, transparent);
  }
  .home[data-tile="classic"][data-frame="outline"] .slot.tile:not(.toned) {
    box-shadow: inset 0 0 0 1px var(--hairline);
  }
  :global(:root[data-theme-surface="flat"]) .home[data-tile="classic"] .slot.toned {
    background: color-mix(in srgb, var(--tone) 18%, var(--solid-void, #000));
    box-shadow: none;
  }
  .home:not([data-tile="classic"]) .slot.tile {
    background: var(--tile-surface);
    box-shadow: var(--tile-edge);
    color: var(--tile-ink);
    backdrop-filter: var(--tile-blur);
    -webkit-backdrop-filter: var(--tile-blur);
  }
  .home:not([data-tile="classic"]) .slot.tile.toned {
    background: var(--tile-toned-surface);
  }
  .home:not([data-tile="classic"])[data-frame="outline"] .slot.tile {
    box-shadow: var(--tile-edge), inset 0 0 0 1px var(--hairline);
  }
  /* The tile is the widget's pane: a theme's own pane under a widget (one over busy art) goes, so no box
     sits in a box. At the themes' weight (`:root[data-theme] body …`), which they set on .home-widget. */
  :global(:root body) .home:not([data-tile="classic"]) .slot.tile :global(.home-widget) {
    border: 0;
    border-radius: 0;
    background: none;
    box-shadow: none;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
  .slot.tile:not(.sized) {
    box-sizing: border-box;
    min-height: calc((100cqi - var(--gutter)) / 4.2);
  }
  .slot.tile .content {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .slot.tile:not(.sized) .content > :global(.home-widget) {
    flex: 1 1 auto;
  }
  .slot.tile :global(.home-widget) {
    border-top: 0;
    padding: 0;
  }
  /* A tile that opens a page lifts a little under the pointer. */
  .home[data-tile="classic"] .board:not(.editing) .slot.toned:has(:global(.open:hover)) {
    background: color-mix(in srgb, var(--tone) 25%, var(--solid-void, #000));
  }
  .home[data-tile="classic"][data-frame="panel"] .board:not(.editing) .slot.tile:not(.toned):has(:global(.open:hover)) {
    background: color-mix(in srgb, var(--ink) 8%, var(--solid-void, #000));
  }
  .home[data-tile="classic"][data-frame="outline"] .board:not(.editing) .slot.tile:not(.toned):has(:global(.open:hover)) {
    box-shadow: inset 0 0 0 1px var(--border);
  }
  .home:not([data-tile="classic"]) .board:not(.editing) .slot.tile:has(:global(.open:hover)) {
    box-shadow: var(--tile-edge), inset 0 0 0 1px var(--border);
  }
  .board.editing .slot.tone-over {
    outline: 2px dashed color-mix(in srgb, var(--ink) 55%, transparent);
    outline-offset: 2px;
    border-radius: 18px;
  }
  .swatches {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 4px;
  }
  :global(:root body) .swatch {
    width: 24px;
    height: 24px;
    min-height: 0;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background:
      linear-gradient(180deg, color-mix(in srgb, var(--ink) 10%, transparent), transparent 55%),
      color-mix(in srgb, var(--tone) 36%, var(--solid-void, #000));
    box-shadow: inset 0 1px 0 color-mix(in srgb, var(--ink) 14%, transparent);
    cursor: grab;
  }
  :global(:root body) .swatch.none {
    background: transparent;
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--ink) 40%, transparent);
  }
  :global(:root body) .swatch[aria-pressed="true"] {
    outline: 2px solid var(--ink);
    outline-offset: 3px;
  }
  :global(:root body) .swatch:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }
  /* In edit mode a widget is grabbed anywhere on it (its controls and bottom edge keep their own jobs). */
  .board.editing .slot {
    position: relative;
    cursor: grab;
    touch-action: none;
  }
  .board.editing .slot.dragged {
    cursor: grabbing;
  }
  .handle {
    touch-action: none;
  }
  /* A widget given a height keeps it; what does not fit scrolls inside. */
  .slot.sized .content > :global(.home-widget),
  .slot.sized .content > :global(* > .home-widget) {
    box-sizing: border-box;
    height: var(--widget-height);
    overflow-y: auto;
  }
  /* The bottom edge, centred on the widget's last line: a short grip, wide enough to catch. */
  .resize {
    position: relative;
    z-index: 2;
    height: 10px;
    margin-top: -5px;
    cursor: row-resize;
    touch-action: none;
    background: linear-gradient(var(--muted), var(--muted)) center / 44px 3px no-repeat;
    border-radius: 999px;
    opacity: 0.5;
  }
  .resize:hover {
    opacity: 1;
  }
  .drag-preview {
    position: fixed;
    z-index: 60;
    display: grid;
    place-items: center;
    width: 220px;
    height: 48px;
    border: 1px solid var(--hairline);
    border-radius: 14px;
    background: color-mix(in srgb, var(--solid-panel, #1c1c1c) 92%, transparent);
    box-shadow: var(--overlay-shadow);
    color: var(--ink);
    font: 600 14px var(--font-ui);
    pointer-events: none;
  }
  .tools {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 6px;
  }
  .handle {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    margin-left: -6px;
    padding: 0;
    border: 0;
    border-radius: 8px;
    background: none;
    color: var(--muted);
    cursor: grab;
  }
  .handle:hover,
  .handle:focus-visible {
    color: var(--ink);
  }
  .board.editing .content,
  .rika-column.editing .rika-slot {
    opacity: 0.55;
    pointer-events: none;
  }
  /* Rika's column: its handle while editing, then the panel as tall as the room. */
  .rika-column {
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .rika-slot {
    flex: 1 1 0px;
    min-height: 0;
  }
  /* Where each stands: Rika then the widgets; the widgets then Rika when it is on the right;
     and in a window wide enough for two widget columns side by side, Rika between them: the
     board then spans home and borrows its three tracks, leaving the middle one to Rika. */
  @media (min-width: 600px) {
    .board,
    .rika-column {
      grid-row: 1;
    }
    .rika-column,
    .home.solo .board,
    .home[data-rika="right"] .board {
      grid-column: 1;
    }
    .board,
    .home[data-rika="right"] .rika-column {
      grid-column: 2;
    }
    .home[data-rika="right"]:not(.solo) {
      grid-template-columns: minmax(0, 1fr) var(--rika-column);
    }
  }
  @media (min-width: 1200px) {
    .home[data-rika="middle"]:not(.solo) {
      grid-template-columns: var(--home-columns);
    }
    .home[data-rika="middle"]:not(.solo) .board {
      grid-column: 1 / -1;
      grid-template-columns: subgrid;
      column-gap: var(--rail-gap);
    }
    .home[data-rika="middle"]:not(.solo) .board > .column + .column {
      grid-column: 3;
    }
    .home[data-rika="middle"]:not(.solo) .rika-column {
      grid-column: 2;
      z-index: 1;
    }
    .home[data-rika="middle"]:not(.solo) .splitter.rika {
      grid-column: 2;
    }
    /* The widget columns' own splitter would stand on Rika; Shift + Left/Right on a handle still sets their widths. */
    .home[data-rika="middle"]:not(.solo) .board .splitter {
      display: none;
    }
    .home[data-rika="middle"]:not(.solo) .slot.tile:not(.sized) {
      min-height: calc((100cqi - var(--rika-inline) - var(--rail-gap) * 2) / 4.2);
    }
  }
  .failure {
    color: var(--muted);
  }
  /* Undo and Redo in the bar: round icon buttons, dimmed with nothing to step to. */
  .bar-icon {
    display: grid;
    place-items: center;
    width: var(--control-h, 28px);
    height: var(--control-h, 28px);
    min-height: 0;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: none;
    color: var(--ink);
    cursor: pointer;
  }
  .bar-icon:hover:not(:disabled),
  .bar-icon:focus-visible {
    background: color-mix(in srgb, var(--ink) 9%, transparent);
  }
  .bar-icon:disabled {
    color: var(--muted);
    opacity: 0.5;
    cursor: default;
  }
  .quiet {
    margin: 12px 0 0;
    color: var(--muted);
    font-size: 16px;
  }
  /* Phone widths stack, Rika first; the page scrolls. The desktop minimum window (760×500)
     stays side by side even when display scaling lays it out narrower in CSS pixels. */
  @media (max-width: 599.98px) {
    .home {
      flex: none;
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: none;
    }
    .rika-column {
      order: -1;
    }
    .rika-slot {
      flex: none;
    }
    .home :global(.rika-panel) {
      height: 70vh;
      min-height: 360px;
    }
    .splitter.rika {
      display: none;
    }
    .board {
      overflow: visible;
    }
  }
  /* A home that opens on Rika: Widgets at its top right, the board's and Rika's top line under
     it; while Rika is alone she takes the whole width (home/ChatStart.svelte centres her). */
  .home.opens-chat {
    padding-top: calc(12px + var(--control-h) + 8px);
  }
  .home.chat[data-rika] {
    grid-template-columns: minmax(0, 1fr);
  }
  .widgets-toggle {
    position: absolute;
    top: 12px;
    right: 26px;
    z-index: 2;
  }
  .widgets-toggle[aria-pressed="true"] {
    color: var(--ink);
  }
  /* Rika on top: a short, wide band above the widgets, which keep their columns under it. */
  @media (min-width: 600px) {
    .home[data-rika="top"]:not(.solo):not(.chat) {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: clamp(220px, 34vh, 360px) minmax(0, 1fr);
      row-gap: 28px;
    }
    .home[data-rika="top"]:not(.solo) .rika-column {
      grid-column: 1;
      grid-row: 1;
    }
    .home[data-rika="top"]:not(.solo) .board {
      grid-column: 1;
      grid-row: 2;
    }
    /* Floating: the board takes the whole width; Rika is a window over it. */
    .home[data-rika="floating"]:not(.solo):not(.chat) {
      grid-template-columns: minmax(0, 1fr);
    }
    .home[data-rika="floating"]:not(.solo) .board {
      grid-column: 1;
    }
  }
  /* Out of the grid's tracks, so its place counts from home's own top left. */
  .rika-column.floating {
    position: absolute;
    z-index: 20;
    grid-area: auto;
    box-sizing: border-box;
    padding: 4px 16px 0;
    border: 1px solid var(--border);
    border-radius: var(--r-menu);
    background: var(--surface-raised);
    box-shadow: var(--overlay-shadow);
  }
  .rika-column.floating:not(.editing) :global(.home-widget > header) {
    cursor: grab;
    touch-action: none;
  }
  /* The board below the question (`chat_widgets: below`): home scrolls, the question fills its first screen. */
  .home.below {
    display: block;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: var(--hairline) transparent;
  }
  /* The question's screen stops short of home's foot, so the board's first line peeks under it. */
  .home.below > :global(.chat-start) {
    height: calc(100% - 7rem);
  }
  .home.below .board {
    margin-top: 12px;
    padding: 24px 4px 28px 0;
    border-top: 1px solid var(--hairline);
    overflow: visible;
  }
  /* The bar's Chat: a popover of the chat start's three choices, a label before each. */
  .chat-choices {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .chat-choices .chev {
    width: 6px;
    height: 6px;
    margin-top: 3px;
    border-right: 1.5px solid currentColor;
    border-bottom: 1.5px solid currentColor;
    rotate: 225deg;
  }
  .choices {
    display: grid;
    grid-template-columns: auto auto;
    align-items: center;
    gap: 10px 14px;
    padding: 14px 16px;
  }
  .choice-label {
    color: var(--ink);
    font: 600 var(--fs-control) var(--font-ui);
    white-space: nowrap;
  }
  @media (max-width: 599.98px) {
    .choices {
      grid-template-columns: minmax(0, 1fr);
      gap: 6px;
    }
  }
  /* Edit mode: Rika's column drags from anywhere on it. */
  .rika-column.editing {
    cursor: grab;
    touch-action: none;
  }
  .rika-column.held {
    cursor: grabbing;
  }
  /* While Rika is held: where it can land, the place under the pointer lit. Only opacity moves. */
  .drop-zones {
    position: absolute;
    inset: 12px 0 0;
    z-index: 40;
    display: grid;
    grid-template-columns: repeat(var(--zones), minmax(0, 1fr));
    grid-template-rows: var(--top-zone) minmax(0, 1fr);
    row-gap: 12px;
    padding-bottom: var(--edit-room, 96px);
    pointer-events: none;
    animation: zones-in var(--motion-ms, 120ms) ease-out both;
  }
  .zone {
    position: relative;
    display: grid;
    place-items: center;
    margin: 0 6px;
    border: 1px dashed var(--border);
    border-radius: 22px;
  }
  .zone.top {
    grid-column: 1 / -1;
  }
  .zone::before {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: color-mix(in srgb, var(--accent) 14%, transparent);
    opacity: 0;
    transition: opacity var(--motion-ms, 120ms) var(--motion-ease, ease);
  }
  .zone[data-over="true"] {
    border: 1px solid var(--accent);
  }
  .zone[data-over="true"]::before {
    opacity: 1;
  }
  .zone span {
    position: relative;
    padding: 6px 14px;
    border: 1px solid var(--border);
    border-radius: var(--r-control);
    background: var(--surface-raised);
    color: var(--muted);
    font: 600 var(--fs-control) var(--font-ui);
  }
  .zone[data-over="true"] span {
    color: var(--ink);
  }
  @keyframes zones-in {
    from {
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .drop-zones {
      animation: none;
    }
    .zone::before {
      transition: none;
    }
  }
  :global(:root[data-motion="reduced"]) .drop-zones {
    animation: none;
  }
  :global(:root[data-motion="reduced"]) .zone::before {
    transition: none;
  }
  .bar-label {
    color: var(--muted);
    font-weight: 600;
  }
  /* The bar's Rika and Opens on controls widen it: below a wide window it wraps onto a second line, still centred. */
  @media (max-width: 1279.98px) {
    .edit-bar {
      left: 16px;
      right: 16px;
      width: fit-content;
      margin-inline: auto;
      flex-wrap: wrap;
      justify-content: center;
      row-gap: 6px;
      border-radius: 24px;
      transform: none;
    }
  }
</style>
