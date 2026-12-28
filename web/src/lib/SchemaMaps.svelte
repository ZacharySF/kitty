<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { api, safeUrl } from "./api";
  import { tween } from "./motion";
  import { usePageMenu, useWorkspaceContext, type SaveStatus } from "./workspaceContext.svelte";
  import MindMapFeedback from "./MindMapFeedback.svelte";
  import { activeModules } from "./modules.svelte";
  import { inkOutline, lassoed, nearestBox, strokeHit, type InkPoint } from "./mapInk";
  import { dabsOf, lineOf } from "./ink/held";
  import type { Nib } from "./ink/inks";
  import { svgPath } from "./ink/nibs";
  import { chosen } from "./ink/chosen.svelte";
  import { strikes } from "./ink/cut";
  import { PenNear, pressOf, samplesOf } from "./ink/press";
  import { boundsOf, moved, pack, scaleFor } from "./ink/samples";
  import { Writing } from "./ink/writing";
  import { perFrame } from "./pace";
  import Icon from "./Icon.svelte";
  import CanvasPill from "./CanvasPill.svelte";
  import EmptyState from "./EmptyState.svelte";
  import SidePanel from "./SidePanel.svelte";
  import OverflowMenu, { type OverflowItem } from "./ui/OverflowMenu.svelte";
  import Select from "./ui/Select.svelte";
  import { isNoteKind, itemKey } from "./notes/place";
  import { useFocus } from "./rika/focus.svelte";
  import { studyTimer } from "./studyTimer.svelte";
  /**
   * The one mind-map editor: a map among the notes, and a note page's own map (embedded). The canvas is the page,
   * the map's name at its top left; a tool pill builds, one small panel edits what is selected, and everything rarer
   * is in the header's ⋯ menu or opens in the panel at the right. Edits save themselves.
   */
  let {
    revision = 0,
    demo = false,
    embedded = false,
    pageId = 0,
    onstatus,
    open: wanted = null,
    fresh = false,
    onopened,
    onchanged,
  }: {
    revision?: number;
    demo?: boolean;
    /** Inside Notes' Map mode: nothing in the page's header, which is the note's; the map belongs to `pageId`. */
    embedded?: boolean;
    pageId?: number;
    /** Receives the save state instead of the tab (a host that merges it with its own). */
    onstatus?: (status: SaveStatus | null) => void;
    /** Which map to show; null for the newest. (Not embedded: the list beside it chooses.) */
    open?: number | null;
    /** With `open` null: make a new map at once. */
    fresh?: boolean;
    /** It shows another map than it was asked for: the newest, made, imported or split off. */
    onopened?: (id: number | null, title: string) => void;
    /** The map's name or time changed. */
    onchanged?: () => void;
  } = $props();
  const pane = useWorkspaceContext();
  // Importing tracked jobs reads Apply AI data; it exists only while that module is active.
  const canImportJobs = $derived(activeModules.enabled.includes("applyai"));
  let container = $state<HTMLElement>();
  function confirm(message: string) {
    return pane.active && window.confirm(message);
  }
  export function hasUnsavedChanges(): boolean {
    return dirty || busy || !!saving || blocked;
  }
  /** Saves pending edits now; false when they could not be saved (the host keeps the user here). */
  export async function flush(): Promise<boolean> {
    clearTimeout(autosaveTimer);
    finishInline(false);
    if (saving) await saving;
    if (dirty && !blocked) await save();
    return !dirty && !blocked;
  }
  export function discard(): void {
    clearTimeout(autosaveTimer);
    if (current) try { localStorage.removeItem(draftKey(current.id)); } catch { /* Optional cache. */ }
    dirty = false;
    blocked = false;
    saveFailed = false;
  }
  type Source = { kind: "subject" | "job" | "company" | "calendar_task" | "note_page"; id: number | string };
  type Node = {
    id: string;
    kind: string;
    label: string;
    notes: string;
    x: number;
    y: number;
    url: string;
    source: Source | null;
    collapsed?: boolean;
    map_id?: number | null;
    /** Placed by hand (detached or free-positioned); the tree layout lays its branch out around it. */
    free?: boolean;
    /** A theme palette slot (`c1`–`c6`); absent means the automatic branch colour. */
    color?: string;
  };
  /** `cross` marks a labelled connection outside the tree; other edges may shape the tree. */
  type Edge = { id: string; from: string; to: string; label: string; kind?: "cross" };
  /** Pen ink attached to a node, from the node's top-left corner: packed (ink/samples.ts), or points from before that. */
  type Stroke = { id: string; node: string; ink?: string; nib?: Nib; points?: InkPoint[] };
  type Graph = { nodes: Node[]; edges: Edge[]; strokes?: Stroke[] };
  type View = { x: number; y: number; zoom: number };
  type Live = {
    label?: string;
    url?: string;
    status?: string;
    queue_state?: string;
    company?: string;
    closed_at?: string;
    missing?: boolean;
  };
  type MapItem = {
    id: number;
    title: string;
    mode: string;
    revision: number;
    graph: Graph;
    viewport: View;
    live: Record<string, Live>;
    can_undo: boolean;
    can_redo?: boolean;
    paired_history?: boolean;
  };
  type Summary = { id: number; title: string; mode: string; revision: number };
  type Job = {
    id: number;
    title: string;
    company: string;
    status: string | null;
    queue_state: string;
  };
  type Snapshot = { title: string; graph: Graph; viewport: View };
  type Point = { x: number; y: number };
  type Reference = {
    kind: string;
    id: number | string;
    title: string;
    snippet: string;
    view: string;
    match: "wikilink" | "mention";
    linked: boolean;
  };
  type AutoLinks = {
    map_id: number;
    revision: number;
    suggestions: { node_id: string; label: string; references: Reference[]; truncated?: boolean }[];
    scanned: Record<string, number>;
  };
  const REF_KINDS: Record<string, string> = {
    note_page: "Note page",
    study_subject: "Class",
    calendar_event: "Calendar event",
    calendar_task: "Calendar task",
    job: "Job",
    flashcard_deck: "Flashcard deck",
  };
  const LIMIT = 100000;
  // Nodes are small boxes sized to their label; parentless nodes are filled with ink.
  const PILL_H = 38, ROOT_H = 48, LABEL_MAX = 30;
  const pillWidths = new Map<string, number>();
  let measurer: CanvasRenderingContext2D | null = null, uiFont = "Inter, sans-serif";
  let fontsReady = $state(0);
  function textWidth(text: string, font: string) {
    void fontsReady;
    const key = `${font}\u0000${text}`;
    let width = pillWidths.get(key);
    if (width === undefined) {
      measurer ??= document.createElement("canvas").getContext("2d");
      if (measurer) measurer.font = font;
      width = measurer ? measurer.measureText(text).width : text.length * 7;
      pillWidths.set(key, width);
    }
    return width;
  }
  function isRoot(n: Node) { return !parents.has(n.id); }
  function pillText(n: Node) {
    if (hiddenLabel(n)) return "?";
    const text = name(n);
    return `${n.source?.kind === "note_page" ? "▤ " : ""}${text.length > LABEL_MAX ? `${text.slice(0, LABEL_MAX - 1)}…` : text}`;
  }
  function hiddenCount(n: Node) { return n.collapsed ? descendants(n.id).size - 1 : 0; }
  function box(n: Node) {
    const root = isRoot(n), fold = hiddenCount(n);
    const text = textWidth(pillText(n), root ? `650 15px ${uiFont}` : `500 13.5px ${uiFont}`);
    return {w: Math.round(Math.min(320, Math.max(root ? 96 : 64, text + (root ? 44 : 32) + (fold ? 26 : 0)))), h: root ? ROOT_H : PILL_H};
  }
  let maps = $state<Summary[]>([]),
    subjects = $state<{ id: number; name: string }[]>([]);
  let current = $state<MapItem | null>(null),
    busy = $state(false),
    dirty = $state(false),
    blocked = $state(false),
    /** Counts local edits, so an autosave that lands after a newer edit keeps the map dirty. */
    edits = $state(0),
    /** The autosave in flight; edits continue meanwhile. */
    saving = $state<Promise<void> | null>(null),
    saveFailed = $state(false);
  let autosaveTimer: ReturnType<typeof setTimeout> | undefined;
  /** Whether the list of maps has loaded (so the empty page never flashes). */
  let listed = $state(false);
  /** Embedded: whether the page's map lookup finished (so the empty state never flashes). */
  let pageChecked = $state(false);
  /** The first non-loop, non-cross edge into each node is its tree edge; any other edge is drawn as a connection. */
  const treeLinks = $derived([...(current?.graph.edges ?? [])].reverse().filter(e => e.from !== e.to && e.kind !== "cross"));
  const parents = $derived(new Map(treeLinks.map(e => [e.to, e.from])));
  const treeEdges = $derived(new Set([...new Map(treeLinks.map(e => [e.to, e.id])).values()]));
  let error = $state(""),
    newTitle = $state(""),
    forJobs = $state(false),
    newSubject = $state("");
  let selected = $state(""),
    selectedEdge = $state(""),
    search = $state("");
  let draftLabel = $state(""),
    draftNotes = $state(""),
    draftUrl = $state("");
  /** What the panel at the right shows. */
  let panel = $state<"" | "new" | "outline" | "add" | "links" | "jobs" | "ai">("");
  /** Whether the topic's panel shows its rarer fields; its actions menu, also opened by a right click. */
  let details = $state(false), topicMenu = $state(false);
  let importInput = $state<HTMLInputElement>();
  let history = $state<Snapshot[]>([]),
    future = $state<Snapshot[]>([]),
    stage = $state<SVGSVGElement>();
  let jobSearch = $state(""),
    jobs = $state<Job[]>([]),
    jobIds = $state<number[]>([]),
    jobOffset = $state(0),
    moreJobs = $state(false);
  let gesture: {
    pointer: number;
    x: number;
    y: number;
    node: string;
    before: Snapshot;
    moved: boolean;
    branch: string[];
    /** Shift-drag on empty space draws a selection box instead of panning. */
    box?: boolean;
  } | null = null;
  // Further selected topics (with `selected` among them) and the selection box in map units.
  let multi = $state<string[]>([]), marquee = $state<{x0: number; y0: number; x1: number; y1: number} | null>(null);
  const picked = $derived(new Set(multi.includes(selected) ? multi : selected ? [selected] : []));
  /** Picked topics whose ancestors are not picked: what moves, reparents or detaches as a whole. */
  function pickedTops() {
    return [...picked].filter(id => {
      for (let p = parents.get(id), seen = new Set<string>(); p !== undefined && !seen.has(p); seen.add(p), p = parents.get(p))
        if (picked.has(p)) return false;
      return true;
    });
  }
  // The node being dragged, the one it would snap into and whether D detached it.
  let dragging = $state(""), dropTarget = $state(""), detaching = $state(false);
  // The swatch row paints the node or (with Whole branch) its descendants too; copied style pastes onto others.
  const PALETTE = ["c1", "c2", "c3", "c4", "c5", "c6"];
  let paintBranch = $state(false), copiedStyle = $state<{color?: string} | null>(null), stageWidth = $state(0), stageHeight = $state(0);
  // The topic a "Connect to…" starts from, and the cross connection whose label is being typed.
  let linking = $state(""), labelling = $state(""), edgeDraft = $state("");
  // Ink mode (pen or mouse draws), the stroke under the pen, the barrel button's loop (map units), the eraser
  // pass (with whether it has erased yet), and whether the pen is near: touches are resting palms then.
  const INK_WIDTH = 3.2, MOST_STROKES = 2000;
  let inkMode = $state(false), inkCanvas = $state<HTMLCanvasElement>(),
    inking = $state.raw<{pointer: number; wet: Writing} | null>(null),
    lassoLoop = $state<{pointer: number; points: [number, number][]} | null>(null);
  let erasing: {pointer: number; erased: boolean} | null = null;
  const pen = new PenNear();
  /** The last tap (node id, `edge:` id or `stage`), so a second tap on the same spot is a double tap. */
  let lastTap = {key: "", time: 0, x: 0, y: 0};
  let autoLinks = $state<AutoLinks | null>(null),
    autoBusy = $state(false),
    autoError = $state("");
  let autoRequestedFor = 0;
  let recall = $state(false), revealed = $state<string[]>([]);
  let editing = $state(""), inlineLabel = $state("");
  let noteSearch = $state(""), notePages = $state<{id: number; title: string}[]>([]);
  /** What a new map starts with under its first topic. */
  const TEMPLATES: Record<string, string[]> = {Blank: [], Lecture: ["Key ideas", "Examples", "Questions"], Chapter: ["Overview", "Concepts", "Summary"], "Exam review": ["Topics", "Practice", "Gaps"]};
  let template = $state("Blank");
  const draftKey = (id: number) => `kitty.schema.draft.${id}`;
  /** Tree children of each node in edge order; cross connections never make a branch. */
  const childIds = $derived.by(() => {
    const map = new Map<string, string[]>();
    for (const e of current?.graph.edges ?? []) if (treeEdges.has(e.id)) map.set(e.from, [...(map.get(e.from) ?? []), e.to]);
    return map;
  });
  function descendants(id: string) {
    const ids = new Set([id]);
    for (const item of ids) for (const child of childIds.get(item) ?? []) ids.add(child);
    return ids;
  }
  function reparent(parent: string) {
    if (!current || !node || !editable) return;
    if (parent && descendants(node.id).has(parent)) { error = "A topic cannot be moved inside its own branch."; return; }
    remember();
    current.graph.edges = current.graph.edges.filter(edge => !(treeEdges.has(edge.id) && edge.to === node.id));
    if (parent) {
      current.graph.edges.push({id: crypto.randomUUID(), from: parent, to: node.id, label: ""});
      const target = current.graph.nodes.find(item => item.id === parent);
      if (target) target.collapsed = false;
    }
    relayout();
  }
  const visibleNodes = $derived.by(() => {
    if (!current) return [];
    const hidden = new Set<string>();
    const visit = (id: string, seen = new Set<string>()) => {
      if (seen.has(id)) return;
      seen.add(id);
      for (const child of childIds.get(id) ?? []) {
        if (!seen.has(child)) {hidden.add(child); visit(child, seen);}
      }
    };
    for (const n of current.graph.nodes) if (n.collapsed) visit(n.id);
    const result: Node[] = [], seen = new Set<string>();
    const byId = new Map(current.graph.nodes.map(n => [n.id, n]));
    const append = (n: Node) => {
      if (seen.has(n.id) || hidden.has(n.id)) return;
      seen.add(n.id); result.push(n);
      for (const id of childIds.get(n.id) ?? []) {
        const child = byId.get(id);
        if (child) append(child);
      }
    };
    for (const n of current.graph.nodes.filter(isRoot)) append(n);
    for (const n of current.graph.nodes) append(n);
    return result;
  });
  /** Edges whose two ends are shown, so connections fold away with either end. */
  const shownEdges = $derived.by(() => {
    const shown = new Set(visibleNodes.map(n => n.id));
    return current?.graph.edges.filter(e => shown.has(e.from) && shown.has(e.to)) ?? [];
  });
  /** Shown nodes by id: ink is drawn only on these, so it folds away with its node. */
  const shownById = $derived(new Map(visibleNodes.map(n => [n.id, n])));
  function depth(id: string) {
    const seen = new Set<string>();
    while (!seen.has(id)) {
      seen.add(id);
      const parent = parents.get(id);
      if (parent === undefined) break;
      id = parent;
    }
    return seen.size - 1;
  }
  function branchColor(n: Node) {
    let branch = n.id;
    const seen = new Set<string>();
    while (!seen.has(branch)) {
      seen.add(branch);
      const parent = parents.get(branch);
      if (parent === undefined || !parents.has(parent)) break;
      branch = parent;
    }
    const index = current?.graph.nodes.findIndex(n => n.id === branch) ?? 0;
    return `var(--c${Math.max(0, index) % 6 + 1}, var(--accent))`;
  }
  function nodeColor(n: Node) { return n.color ? `var(--${n.color})` : branchColor(n); }
  /** The nodes a style action applies to: every picked topic, with their branches under Whole branch. */
  function styleTargets(branches = paintBranch) {
    const ids = new Set<string>();
    for (const id of picked) for (const item of branches ? descendants(id) : [id]) ids.add(item);
    return current?.graph.nodes.filter(n => ids.has(n.id)) ?? [];
  }
  function paint(color: string | undefined) {
    if (!editable || !picked.size) return;
    remember();
    for (const n of styleTargets()) { if (color) n.color = color; else delete n.color; }
  }
  function copyStyle() {
    if (!node) return;
    copiedStyle = node.color ? {color: node.color} : {};
  }
  function pasteStyle() {
    if (!editable || !picked.size || !copiedStyle) return;
    const style = copiedStyle;
    remember();
    for (const n of styleTargets(false)) { if (style.color) n.color = style.color; else delete n.color; }
  }
  function hiddenLabel(n: Node) {
    return recall && parents.has(n.id) && !revealed.includes(n.id);
  }
  function collapse(n: Node) { remember(); n.collapsed = !n.collapsed; }
  async function editInline(n: Node, initial = name(n)) {
    if (!pane.active) return;
    choose(n); editing = n.id; inlineLabel = initial;
    await tick();
    if (pane.active) container?.querySelector<HTMLInputElement>(`#${CSS.escape(`${pane.id}-map-inline-label`)}`)?.focus();
  }
  function updateInline(value: string) {
    inlineLabel = value;
    const target = current?.graph.nodes.find(item => item.id === editing);
    if (!target || !value.trim() || target.label === value.trim()) return;
    remember(`label ${target.id}`); nameTopic(target, value.trim());
    if (selected === target.id) draftLabel = target.label;
  }
  function finishInline(focus = true) {
    const target = current?.graph.nodes.find(item => item.id === editing);
    if (target && inlineLabel.trim() && target.label !== inlineLabel.trim()) {
      remember(); nameTopic(target, inlineLabel.trim());
      if (selected === target.id) draftLabel = target.label;
    }
    editing = "";
    if (current?.graph.nodes.length === 1) frame();
    if (focus) focusOn(selected);
  }
  /** Adds a topic under `parent` (a root when empty), directly after the sibling `after` when given. */
  function quickAdd(parent = selected, after = "") {
    if (!current || !editable || current.graph.nodes.length >= 300) return;
    remember();
    const n: Node = {id: crypto.randomUUID(), kind: "topic", label: "Topic", notes: "", url: "", source: null, x: 0, y: 0};
    if (parent) {
      const edge = {id: crypto.randomUUID(), from: parent, to: n.id, label: ""};
      const index = after ? current.graph.edges.findIndex(e => treeEdges.has(e.id) && e.to === after) : -1;
      if (index < 0) current.graph.edges.push(edge); else current.graph.edges.splice(index + 1, 0, edge);
      const p = current.graph.nodes.find(n => n.id === parent);
      if (p) p.collapsed = false;
      current.graph.nodes.push(n);
    } else {
      const index = after ? current.graph.nodes.findIndex(item => item.id === after) : -1;
      if (index < 0) current.graph.nodes.push(n); else current.graph.nodes.splice(index + 1, 0, n);
    }
    relayout(); void editInline(n, "");
  }
  /** Lays the tree out again without a separate history step (the caller already remembered). */
  function relayout(fit = true) {
    if (!current) return;
    const positions = treeLayout(current.graph);
    for (const n of current.graph.nodes) {
      const point = positions.get(n.id)!;
      n.x = clampPosition(point.x);
      n.y = clampPosition(point.y);
    }
    if (fit) frame();
  }
  async function findNoteCards() {
    try { const result = await api<{pages: {id: number; title: string}[]}>(`/notes?search=${encodeURIComponent(noteSearch)}`); notePages = result.pages; }
    catch (e) { failure(e); }
  }
  async function addNoteCard(page: {id: number; title: string}) {
    if (!current) return;
    const parent = selected;
    await save();
    if (dirty || blocked) return;
    try {
      await remade(await api<MapItem>("/schema/add-node", {map_id: current.id, revision: current.revision, label: page.title, parent_id: parent || undefined, source: {kind: "note_page", id: page.id}}));
      arrange("tree"); notePages = []; noteSearch = "";
    } catch (e) { failure(e); }
  }
  function openCard(n: Node) {
    if (n.source?.kind === "note_page") {
      if (dirty && !confirm("Leave unsaved map edits?")) return;
      location.hash = `#notes/${n.source.id}`;
    } else if (n.map_id) void open(n.map_id);
    else void editInline(n);
  }
  async function studyBranch(purpose: "flashcards" | "quiz" = "flashcards") {
    if (!current || !node) return;
    finishInline(false);
    const ids = descendants(node.id);
    const text = current.graph.nodes.filter(n => ids.has(n.id)).map(n => `${name(n)}\n${n.notes}`).join("\n\n");
    if (dirty) await save();
    if (!pane.active || dirty || blocked) return;
    if (purpose === "flashcards") {
      try { sessionStorage.setItem("kitty.flashcards.import-text", text); } catch { /* The live event still works. */ }
      window.dispatchEvent(new CustomEvent("kitty-card-text", {detail: {text}}));
      location.hash = "#flashcards";
    } else {
      recall = true; revealed = current.graph.nodes.filter(n => !ids.has(n.id)).map(n => n.id);
    }
  }
  /** A focus on the topic, in the map's class; the sidebar shows the timer, the map why it did not start. */
  async function startBranchSession() {
    if (!current || !node) return;
    finishInline(false);
    const {graph, live} = current;
    const subject = graph.nodes.find(n => n.source?.kind === "subject" && !live[n.id]?.missing)?.source?.id;
    const notes = name(node);
    if (dirty) await save();
    if (!pane.active || dirty || blocked) return;
    await studyTimer.act("start", {subject_id: subject ? Number(subject) : null, notes});
    // The timer's own words last until it asks the server again, a moment later.
    error = studyTimer.error;
  }
  /** Makes a map and shows it: its first topic (a class, when one is chosen) in the middle, over the template's. */
  async function make(title: string, below: string[] = [], subject?: { id: number; name: string }, mode = "study") {
    if (!(await flush()) && !confirm("Discard unsaved map edits?")) return null;
    const turn = ++opening;
    busy = true;
    error = "";
    try {
      const item = await api<MapItem>("/schema/create", {title, mode});
      if (turn !== opening) return null;
      accepted(item);
    } catch (e) {
      failure(e);
      return null;
    } finally { if (turn === opening) busy = false; }
    await tick();
    const root = subject ? placeNode("class", subject.name, {kind: "subject", id: subject.id}) : placeNode("topic", title);
    for (const text of below) current!.graph.edges.push({id: crypto.randomUUID(), from: root.id, to: placeNode("topic", text).id, label: ""});
    touch();
    relayout();
    return current!.graph.nodes.find(n => n.id === root.id)!;
  }
  /** A new map, its first topic ready to be named; the map takes that name. */
  export async function create(): Promise<void> {
    const root = await make("Untitled map");
    if (!root) return;
    await save();
    await editInline(root, "");
  }
  async function fromForm() {
    const title = newTitle.trim();
    if (!title || busy) return;
    const root = await make(title, TEMPLATES[template], subjects.find(s => s.id === Number(newSubject)), forJobs && canImportJobs ? "jobs" : "study");
    if (!root) return;
    choose(root);
    panel = ""; newTitle = ""; newSubject = ""; forJobs = false;
    focusOn(root.id);
    await save();
  }
  /** What the host was last told, or asked for. */
  let shown: number | null | undefined;
  $effect(() => {
    const id = wanted;
    if (embedded || id === shown) return;
    untrack(() => {
      if (id !== null || !fresh) return void show(id);
      shown = null;
      void refresh().catch(failure);
      void create();
    });
  });
  $effect(() => {
    if (embedded || !current || current.id === shown) return;
    shown = current.id;
    untrack(() => onopened?.(current!.id, current!.title));
  });
  /** Shows the map asked for, or the newest one; when that one cannot be left, the host is told what stays. */
  async function show(id: number | null) {
    shown = id;
    const turn = ++opening;
    try { await refresh(); } catch (e) { failure(e); }
    if (turn !== opening) return;
    const next = id ?? maps[0]?.id;
    if (next === undefined) { current = null; return; }
    if (next !== current?.id) await open(next);
    if (current && current.id !== next && shown === id) { shown = current.id; onopened?.(current.id, current.title); }
  }
  /** Names a topic. A map goes by its first topic's name until the two are told apart. */
  function nameTopic(n: Node, label: string) {
    if (!embedded && current && n.label === current.title && n === current.graph.nodes.find(isRoot)) current.title = label;
    n.label = label;
  }
  function nameMap(value: string) {
    const title = value.trim();
    if (!current || !editable || !title || title === current.title) return;
    remember("title");
    const first = current.graph.nodes.find(isRoot);
    if (first && !first.source && first.label === current.title) first.label = title;
    current.title = title;
  }
  const autoView = $derived(
    autoLinks && current && autoLinks.map_id === current.id ? autoLinks : null,
  );
  const autoPending = $derived(
    autoView?.suggestions
      .filter((s) => s.references.some((r) => !r.linked))
      .map((s) => s.node_id) ?? [],
  );
  const node = $derived(current?.graph.nodes.find((n) => n.id === selected));
  /** The outline: the topics as the map shows them, or every one that matches the search. */
  const outlined = $derived.by(() => {
    const wanted = search.trim().toLowerCase();
    return wanted ? (current?.graph.nodes ?? []).filter((n) => `${name(n)} ${n.notes}`.toLowerCase().includes(wanted)) : visibleNodes;
  });
  const chosenEdge = $derived(current?.graph.edges.find((e) => e.id === selectedEdge));
  const crossLinks = $derived((current?.graph.edges ?? []).filter((e) => !treeEdges.has(e.id) && (e.from === selected || e.to === selected)));
  const editable = $derived(!!current && !busy && !blocked);
  function clone<T>(value: T): T {
    return JSON.parse(JSON.stringify(value));
  }
  function name(n: Node) {
    return (n.source ? current?.live[n.id]?.label : undefined) ?? n.label;
  }
  function snapshot(): Snapshot {
    return clone({
      title: current!.title,
      graph: current!.graph,
      viewport: current!.viewport,
    });
  }
  let typing = "", typedAt = 0;
  /** One step to undo. `field` names what is being typed in, so a run of keys is one step. */
  function remember(field = "") {
    const now = performance.now(), same = field !== "" && field === typing && now - typedAt < 1200;
    typing = field;
    typedAt = now;
    if (!same) history = [...history.slice(-29), snapshot()];
    future = [];
    touch();
  }
  /** Puts a step back; where the map is looked at from stays. */
  function restore(step: Snapshot) {
    typing = "";
    Object.assign(current!, clone(step), {viewport: current!.viewport});
    selected = ""; multi = []; selectedEdge = ""; editing = ""; labelling = "";
    touch();
  }
  /** Marks a local edit; the autosave picks it up once the map is idle. */
  function touch() {
    dirty = true;
    saveFailed = false;
    edits += 1;
  }
  function accepted(item: MapItem, restoreDraft = false, keepHistory = false) {
    current = item;
    dirty = false;
    blocked = false;
    saveFailed = false;
    if (!keepHistory) { history = []; future = []; }
    selected = "";
    selectedEdge = "";
    editing = "";
    if (restoreDraft) {
      try {
        const raw = localStorage.getItem(draftKey(item.id));
        if (raw) {
          const draft = JSON.parse(raw);
          if (draft.snapshot?.graph?.nodes && draft.snapshot?.graph?.edges) {
            Object.assign(item, draft.snapshot);
            touch();
            blocked = draft.revision !== item.revision;
            if (blocked) error = "Recovered edits, but the saved map changed elsewhere.";
          }
        }
      } catch { error = "The local map draft could not be restored."; }
    }
  }
  function failure(e: unknown) {
    error = e instanceof Error ? e.message : String(e);
  }
  async function refresh() {
    const data = await api<{
      maps: Summary[];
      subjects: { id: number; name: string }[];
    }>("/schema");
    maps = data.maps;
    subjects = data.subjects;
    listed = true;
  }
  /** Shows what the server made of the maps (split, merged, imported, undone); the list beside reads them again too. */
  async function remade(item: MapItem) {
    accepted(item);
    onchanged?.();
    await refresh();
  }
  /** Counts what was asked for, so an answer that comes after a newer wish is dropped. */
  let opening = 0;
  async function open(id: number, force = false) {
    const turn = ++opening;
    if (!force && !(await flush()) && !confirm("Discard unsaved map edits? Export them first to keep a copy.")) return;
    if (force && dirty && !confirm("Discard local edits and reload the saved map?")) return;
    if (force) { try { localStorage.removeItem(draftKey(id)); } catch { /* Optional cache. */ } }
    busy = true;
    error = "";
    try {
      const item = await api<MapItem>(`/schema/map?id=${id}`);
      if (turn !== opening) return;
      accepted(item, !force);
      await tick();
      if (outOfView()) frame();
    } catch (e) {
      if (turn === opening) failure(e);
    } finally {
      if (turn === opening) busy = false;
    }
  }
  /** Saves the open map in the background: editing goes on, and an edit made meanwhile keeps it dirty. */
  function save(): Promise<void> {
    if (saving) return saving.then(() => (dirty && !blocked ? save() : undefined));
    if (!current || !dirty || blocked || busy) return Promise.resolve();
    clearTimeout(autosaveTimer);
    const item = current, sent = edits;
    const body = {id: item.id, revision: item.revision, title: item.title, graph: clone(item.graph), viewport: clone(item.viewport)};
    const run = (async () => {
      try {
        const result = await api<MapItem>("/schema/save", body);
        if (current !== item) return;
        item.revision = result.revision;
        item.can_undo = result.can_undo;
        item.can_redo = result.can_redo;
        item.paired_history = result.paired_history;
        item.live = result.live;
        if (edits === sent) {
          dirty = false;
          try { localStorage.removeItem(draftKey(item.id)); } catch { /* Saved on server. */ }
        }
        onchanged?.();
      } catch (e) {
        failure(e);
        saveFailed = true;
        blocked = error.includes("changed in another window");
      } finally {
        saving = null;
      }
    })();
    saving = run;
    return run;
  }
  async function removeMap() {
    if (!current || !editable || !confirm(`Move “${current.title}” to Trash?`)) return;
    busy = true;
    error = "";
    try {
      await api("/schema/delete", {
        id: current.id,
        revision: current.revision,
        confirm: true,
      });
      try { localStorage.removeItem(draftKey(current.id)); } catch { /* Optional draft cache. */ }
      current = null;
      history = [];
      dirty = false;
    } catch (e) {
      failure(e);
      blocked = error.includes("changed in another window");
    } finally {
      busy = false;
    }
  }
  async function undo() {
    if (!current || !editable) return;
    if (history.length) {
      const previous = history[history.length - 1];
      future = [...future, snapshot()];
      history = history.slice(0, -1);
      restore(previous);
      return;
    }
    if (saving) await saving;
    if (dirty || !current.can_undo) return;
    busy = true;
    error = "";
    try {
      const forward = snapshot(), paired = current.paired_history;
      await remade(await api<MapItem>("/schema/undo", {id: current.id, revision: current.revision}));
      if (!paired) future = [forward];
    } catch (e) {
      failure(e);
      blocked = error.includes("changed in another window");
    } finally {
      busy = false;
    }
  }
  async function redo() {
    if (!current || !editable) return;
    if (!future.length) {
      if (saving) await saving;
      if (!current.can_redo || dirty) return;
      busy = true; error = "";
      try {
        await remade(await api<MapItem>("/schema/undo", {id: current.id, revision: current.revision, redo: true}));
      } catch (e) { failure(e); }
      finally { busy = false; }
      return;
    }
    const next = future[future.length - 1];
    history = [...history, snapshot()];
    future = future.slice(0, -1);
    restore(next);
  }
  async function transferBranch(nodeId: string, targetId?: number) {
    if (!current || !editable || !(await flush()) || !current) return;
    busy = true; error = "";
    try {
      const target = maps.find(m => m.id === targetId);
      const read = remade(await api<MapItem>("/schema/transfer", {
        id: current.id, revision: current.revision, node_id: nodeId,
        ...(target ? {target_id: target.id, target_revision: target.revision} : {}),
      }));
      frame();
      await read;
    } catch (e) { failure(e); }
    finally { busy = false; }
  }
  /** Selects `n`; a topic outside the multi-selection replaces it. */
  function choose(n: Node) {
    if (!multi.includes(n.id)) multi = [];
    selected = n.id;
    selectedEdge = "";
    draftLabel = n.label;
    draftNotes = n.notes;
    draftUrl = n.url;
  }
  /** A new topic in the middle of what is on screen. */
  function placeNode(kind: string, label: string, source: Source | null = null) {
    const rect = stage?.getBoundingClientRect(), v = current!.viewport;
    const n: Node = {id: crypto.randomUUID(), kind, label, notes: "", url: "", source,
      x: clampPosition(((rect?.width ?? 700) / 2 - v.x) / v.zoom - 60), y: clampPosition(((rect?.height ?? 500) / 2 - v.y) / v.zoom - PILL_H / 2)};
    current!.graph.nodes.push(n);
    return n;
  }
  /** Adds a study class under the selected topic, or on its own. */
  function addClass(id: string) {
    const subject = subjects.find((s) => s.id === Number(id));
    if (!current || !editable || !subject || current.graph.nodes.length >= 300) return;
    if (current.graph.nodes.some((n) => n.source?.kind === "subject" && n.source.id === subject.id)) {
      error = "This class is already in this map.";
      return;
    }
    remember();
    const parent = selected, n = placeNode("class", subject.name, {kind: "subject", id: subject.id});
    if (parent) current.graph.edges.push({id: crypto.randomUUID(), from: parent, to: n.id, label: ""});
    relayout();
    choose(n);
  }
  function updateNode() {
    if (!node || !editable || !draftLabel.trim()) return;
    remember(`topic ${node.id}`);
    nameTopic(node, draftLabel.trim());
    node.notes = draftNotes;
    node.url = draftUrl.trim();
  }
  /** Deletes every picked topic and its connections. */
  function deleteNode() {
    if (!current || !node || !editable) return;
    const gone = new Set(picked);
    remember();
    current.graph.nodes = current.graph.nodes.filter((n) => !gone.has(n.id));
    current.graph.edges = current.graph.edges.filter((e) => !gone.has(e.from) && !gone.has(e.to));
    if (current.graph.strokes) current.graph.strokes = current.graph.strokes.filter((s) => !gone.has(s.node));
    selected = "";
    multi = [];
  }
  /** A right click (or the menu key) on a topic opens its actions. */
  async function openActions(event: MouseEvent, target: Node) {
    if ((event.target as Element).closest("input")) return;
    event.preventDefault();
    // A pen's barrel button, which lassoes, and a resting palm raise this too.
    if (pen.near) return;
    multi = [];
    choose(target);
    await tick();
    topicMenu = true;
  }
  function unlink() {
    if (!node || !editable) return;
    remember();
    node.label = name(node);
    node.url = current?.live[node.id]?.url ?? node.url;
    node.source = null;
    choose(node);
  }
  /** Adds a labelled cross connection, which never changes the tree or its layout. */
  function link(from: string, to: string, text: string) {
    if (!current || !editable || current.graph.edges.length >= 600 ||
      !current.graph.nodes.some(n => n.id === from) || !current.graph.nodes.some(n => n.id === to)) return "";
    remember();
    const id = crypto.randomUUID();
    current.graph.edges.push({id, from, to, label: text, kind: "cross"});
    return id;
  }
  /** Finishes "Connect to…" on `target`, then asks for the connection's label in place. */
  async function linkTo(target: string) {
    const from = linking;
    linking = "";
    const id = target === from ? "" : link(from, target, "");
    if (!id) return;
    labelling = id; edgeDraft = "";
    await tick();
    if (pane.active) container?.querySelector<HTMLInputElement>(`#${CSS.escape(`${pane.id}-edge-label`)}`)?.focus();
  }
  async function relabel(id: string) {
    const e = current?.graph.edges.find(e => e.id === id);
    if (!e || !editable) return;
    labelling = id; edgeDraft = e.label;
    await tick();
    if (pane.active) container?.querySelector<HTMLInputElement>(`#${CSS.escape(`${pane.id}-edge-label`)}`)?.focus();
  }
  function finishLabel(keep = true, focus = false) {
    const e = current?.graph.edges.find(e => e.id === labelling);
    labelling = "";
    if (e && keep && e.label !== edgeDraft.trim()) { remember(); e.label = edgeDraft.trim(); }
    if (e && focus) focusOn(e.to);
  }
  function removeEdge(id: string) {
    if (!current || !editable) return;
    remember();
    current.graph.edges = current.graph.edges.filter((e) => e.id !== id);
    selectedEdge = "";
  }
  function labelEdge(id: string, value: string) {
    const e = current?.graph.edges.find((e) => e.id === id);
    if (!e || !editable || e.label === value.trim()) return;
    remember();
    e.label = value.trim();
  }
  /** Siblings in display order: the children of the same parent, or the parentless roots. */
  function siblingIds(id: string) {
    if (!current) return [];
    const parent = parents.get(id);
    return parent === undefined
      ? current.graph.nodes.filter(isRoot).map(n => n.id)
      : current.graph.edges.filter(e => treeEdges.has(e.id) && e.from === parent).map(e => e.to);
  }
  function focusOn(id: string) {
    void tick().then(() => { if (pane.active) stage?.querySelector<SVGGElement>(`[data-node="${CSS.escape(id)}"]`)?.focus(); });
  }
  /** Ctrl+↑/↓: swap a node with its previous/next sibling, then lay the tree out again. */
  function reorder(n: Node, direction: -1 | 1) {
    if (!current || !editable) return;
    const sibs = siblingIds(n.id), other = sibs[sibs.indexOf(n.id) + direction];
    if (!other) return;
    remember();
    const list: {id: string}[] = parents.has(n.id) ? current.graph.edges : current.graph.nodes;
    const at = (id: string) => parents.has(n.id) ? current!.graph.edges.findIndex(e => treeEdges.has(e.id) && e.to === id) : current!.graph.nodes.findIndex(item => item.id === id);
    const a = at(n.id), b = at(other);
    [list[a], list[b]] = [list[b], list[a]];
    relayout(false);
    focusOn(n.id);
  }
  /** Window keys: Escape leaves "Connect to…"; mid-drag, D breaks the branch off (press again to reattach on drop), wherever focus is. */
  function dragKey(e: KeyboardEvent) {
    lastTap.key = ""; // A key between two taps makes them two single taps.
    if (pane.active && current && editable && !gesture && (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "z") {
      e.preventDefault(); e.stopPropagation();
      if (e.shiftKey) redo(); else void undo();
      return;
    }
    if (pane.active && current && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      finishInline(false);
      void save();
      return;
    }
    if (pane.active && linking && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); linking = ""; return; }
    if (!pane.active || !gesture?.node || e.key.toLowerCase() !== "d" || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault(); e.stopPropagation();
    detaching = !detaching; dropTarget = "";
  }
  function nodeKey(e: KeyboardEvent, n: Node) {
    // A drag owns the keyboard (see dragKey); keys must not rename the dragged node.
    if (!editable || gesture?.node) return;
    // Alt+C / Alt+V copy and paste a node's style (Ctrl+Alt is the app's jump-to-Plan chord).
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.code === "KeyC" || e.code === "KeyV")) {
      e.preventDefault(); e.stopPropagation(); choose(n);
      if (e.code === "KeyC") copyStyle(); else pasteStyle();
      return;
    }
    if (e.altKey) return;
    // "Connect to…": move to the other topic and press Enter (Escape cancels, see dragKey).
    if (linking && e.key === "Enter") { e.preventDefault(); e.stopPropagation(); void linkTo(n.id); return; }
    if (e.ctrlKey || e.metaKey) {
      if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); void editInline(n); }
      else if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); e.stopPropagation(); choose(n); reorder(n, e.key === "ArrowUp" ? -1 : 1); }
      return;
    }
    if (e.key === "Escape" && selected) { e.preventDefault(); e.stopPropagation(); if (multi.length) multi = []; else selected = ""; return; }
    if (e.key === "Tab" && e.shiftKey) return;
    if (e.key === "F2") {
      e.preventDefault();
      choose(n);
      void tick().then(() => container?.querySelector<HTMLInputElement>(".topic .name")?.focus());
      return;
    }
    // Shift+arrows extend the selection to the topic the arrow moves to.
    const extend = e.shiftKey && e.key.startsWith("Arrow");
    if (!extend) choose(n);
    if (["Tab", "Enter", " ", "Delete", "Backspace", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
      e.preventDefault(); e.stopPropagation();
    }
    if (e.key === "Tab") quickAdd(n.id);
    else if (e.key === "Enter") quickAdd(parents.get(n.id) ?? "", n.id);
    else if (e.key === " ") { if (recall) revealed = [...revealed, n.id]; else collapse(n); }
    else if (e.key === "Delete" || e.key === "Backspace") deleteNode();
    else if (e.key.startsWith("Arrow")) {
      const visible = new Set(visibleNodes.map(item => item.id));
      const sibs = siblingIds(n.id).filter(id => visible.has(id)), index = visibleNodes.findIndex(item => item.id === n.id);
      const step = e.key === "ArrowUp" ? -1 : 1;
      const id = e.key === "ArrowLeft" ? parents.get(n.id)
        : e.key === "ArrowRight" ? current?.graph.edges.find(edge => treeEdges.has(edge.id) && edge.from === n.id && visible.has(edge.to))?.to
        : sibs[sibs.indexOf(n.id) + step] ?? visibleNodes[index + step]?.id;
      const target = visibleNodes.find(item => item.id === id);
      if (target && extend) {
        multi = [...new Set([...picked, n.id, target.id])];
        choose(target);
        focusOn(target.id);
      } else if (target) { choose(target); focusOn(target.id); }
    } else if (e.key.length === 1) { e.preventDefault(); e.stopPropagation(); void editInline(n, e.key); }
  }
  /** A second tap on the same spot within 450 ms is a double tap, for pen, touch and mouse alike. */
  function doubleTap(key: string, e: PointerEvent) {
    const now = performance.now(), again = key === lastTap.key && now - lastTap.time < 450 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 16;
    lastTap = again ? {key: "", time: 0, x: 0, y: 0} : {key, time: now, x: e.clientX, y: e.clientY};
    return again;
  }
  /** Every press on the map (pen, mouse or touch) starts here: palms are dropped, pen ends and ink mode draw, the rest selects, drags and pans. */
  function down(e: PointerEvent, id = "") {
    pen.note(e);
    const action = pressOf(e, pen.near), draws = inkMode && e.pointerType !== "touch" && e.button === 0;
    if (action === "pan" && e.pointerType === "pen") { start(e, "", true); return; }
    // A finger still selects and moves the map in ink mode, and so does the pen out of it.
    if (action === "pan" || (action === "tool" && !draws)) { if (id) start(e, id); else pick(e); return; }
    e.preventDefault();
    e.stopPropagation();
    if (action === "ignore" || !current || !editable || gesture || inking || lassoLoop || erasing) return;
    capture(e.pointerId);
    const p = worldPoint(e);
    if (action === "tool") startInk(e);
    else if (action === "lasso") lassoLoop = {pointer: e.pointerId, points: [[p.x, p.y]]};
    else { erasing = {pointer: e.pointerId, erased: false}; erase(e); }
  }
  /** Capture throws for a pointer the browser no longer tracks; the press still works without it. */
  function capture(pointer: number) {
    try { stage?.setPointerCapture(pointer); } catch { /* Uncaptured: moves outside the map are missed. */ }
  }
  /** The stroke is wet, on a canvas over the map, until the pen lifts. */
  function startInk(e: PointerEvent) {
    const ratio = window.devicePixelRatio || 1, canvas = inkCanvas!;
    canvas.width = Math.round(stageWidth * ratio);
    canvas.height = Math.round(stageHeight * ratio);
    inking = {pointer: e.pointerId, wet: new Writing(canvas, {nib: chosen.nib, width: INK_WIDTH, color: getComputedStyle(canvas).color}, 1 / current!.viewport.zoom, e,
      (sample) => { const p = worldPoint(sample); return [p.x, p.y]; }, () => showInk())};
  }
  const showInk = perFrame(() => { if (inking && current) inking.wet.paint(current.viewport, window.devicePixelRatio || 1); });
  /** One move of the pen: extends the stroke or lasso, or erases ink under the eraser. */
  function penMove(e: PointerEvent) {
    if (inking) {
      inking.wet.move(e);
    } else for (const sample of samplesOf(e)) {
      const p = worldPoint(sample);
      if (lassoLoop) lassoLoop.points.push([p.x, p.y]);
      else erase(sample);
    }
  }
  /** Removes every shown stroke under the eraser; topics are never touched. */
  function erase(e: PointerEvent) {
    if (!current?.graph.strokes?.length || !erasing) return;
    const p = worldPoint(e), reach = 10 / current.viewport.zoom + INK_WIDTH / 2;
    const hit = new Set(current.graph.strokes.filter(s => {
      const owner = shownById.get(s.node);
      return owner && strokeHit(s.ink ? lineOf(s.ink) : s.points!, [p.x - owner.x, p.y - owner.y], reach);
    }).map(s => s.id));
    if (!hit.size) return;
    if (!erasing.erased) { remember(); erasing.erased = true; }
    current.graph.strokes = current.graph.strokes.filter(s => !hit.has(s.id));
  }
  /** Strokes of fresh ink written since the map was opened: they settle, the others have. */
  const freshInk = new Set<string>();
  /** Attaches the lifted stroke to the nearest shown topic, relative to that topic; a scribble strikes out the ink under it. */
  function finishInk({start: [x, y], stroke, fine}: Writing, {samples, scribbled}: ReturnType<Writing["end"]>) {
    if (!current) return;
    const strokes = current.graph.strokes ?? [];
    const struck = scribbled ? new Set(strokes.filter(s => { const on = shownById.get(s.node); return on && strikes(samples, s.ink ? lineOf(s.ink) : s.points!, on.x - x, on.y - y); })) : null;
    if (struck?.size) { remember(); current.graph.strokes = strokes.filter(s => !struck.has(s)); return; }
    const area = boundsOf(samples), left = x + area.x, top = y + area.y;
    const owner = shownById.get(nearestBox(visibleNodes.map(n => ({id: n.id, x: n.x, y: n.y, ...box(n)})), [[left, top, 1], [left + area.w, top + area.h, 1]]) ?? "");
    if (!owner) { error = "Add a topic first: ink sticks to the nearest topic."; return; }
    if (strokes.length >= MOST_STROKES) { error = `A map holds at most ${MOST_STROKES} ink strokes; erase some first.`; return; }
    remember();
    const id = crypto.randomUUID();
    if (stroke.nib === "fresh") freshInk.add(id);
    current.graph.strokes = [...strokes, {id, node: owner.id, nib: stroke.nib, ink: pack(moved(samples, x - owner.x, y - owner.y), scaleFor(1 / fine))}];
  }
  /** Selects every shown topic whose centre lies inside the barrel-button loop. */
  function finishLasso(loop: [number, number][]) {
    const ids = new Set(lassoed(visibleNodes.map(n => ({id: n.id, x: n.x, y: n.y, ...box(n)})), loop));
    const hits = visibleNodes.filter(n => ids.has(n.id));
    if (hits.length) { multi = hits.map(n => n.id); choose(hits[0]); focusOn(hits[0].id); }
  }
  /** `moves`: the pen's upper button, which moves the map wherever it comes down. */
  function start(e: PointerEvent, id = "", moves = false) {
    if (!current || gesture || (e.button !== 0 && !moves)) return;
    if (!editable) {
      // While saving, a tap still selects so the inspector can show the topic.
      const n = id && current.graph.nodes.find(n => n.id === id);
      if (n) choose(n);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (linking) {
      if (id) void linkTo(id); else linking = "";
      return;
    }
    if (id && e.shiftKey) {
      // Shift-click adds a topic to (or takes it out of) the selection.
      (e.currentTarget as SVGGElement).focus();
      const ids = new Set(picked);
      if (ids.has(id) && ids.size > 1) ids.delete(id); else ids.add(id);
      multi = [...ids];
      const n = current.graph.nodes.find((n) => n.id === (ids.has(id) ? id : multi[0]))!;
      choose(n);
      return;
    }
    if (id) {
      (e.currentTarget as SVGGElement).focus();
      const n = current.graph.nodes.find((n) => n.id === id)!;
      choose(n);
    }
    const branch = new Set<string>();
    if (id) for (const top of picked.has(id) ? pickedTops() : [id]) for (const item of descendants(top)) branch.add(item);
    gesture = {
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      node: id,
      branch: [...branch],
      before: snapshot(),
      moved: false,
      box: !id && e.shiftKey,
    };
    capture(e.pointerId);
  }
  /** Map coordinates of a pointer position. */
  function worldPoint(e: PointerEvent) {
    const rect = stage!.getBoundingClientRect(), v = current!.viewport;
    return {x: (e.clientX - rect.left - v.x) / v.zoom, y: (e.clientY - rect.top - v.y) / v.zoom};
  }
  /** The pill under the pointer that a dragged branch may move into (never its own branch). */
  function dropCandidate(e: PointerEvent, branch: string[]) {
    if (!current || !stage) return undefined;
    const {x, y} = worldPoint(e);
    return visibleNodes.find(n => !branch.includes(n.id) && x >= n.x && x <= n.x + box(n).w && y >= n.y && y <= n.y + box(n).h);
  }
  function move(e: PointerEvent) {
    pen.note(e);
    if ((inking ?? lassoLoop ?? erasing)?.pointer === e.pointerId) {
      penMove(e);
      return;
    }
    if (!gesture || !current || gesture.pointer !== e.pointerId) return;
    const dx = e.clientX - gesture.x,
      dy = e.clientY - gesture.y;
    if (Math.abs(dx) + Math.abs(dy) < 2 && !gesture.moved) return;
    gesture.moved = true;
    if (gesture.node) {
      const branch = gesture.branch, origin = gesture.before.graph.nodes.find((n) => n.id === gesture!.node)!;
      const target = detaching || e.altKey ? undefined : dropCandidate(e, branch);
      let ox = dx / current.viewport.zoom, oy = dy / current.viewport.zoom;
      if (target) {
        // Preview the drop: the branch snaps to where it would land, after the target's last child.
        const size = box(target), last = visibleNodes.filter(n => parents.get(n.id) === target.id && !branch.includes(n.id)).reduce((low, n) => Math.max(low, n.y + box(n).h), -Infinity);
        ox = target.x + size.w + 56 - origin.x;
        oy = (Number.isFinite(last) ? last + 14 : target.y + size.h / 2 - box(origin).h / 2) - origin.y;
      }
      // The whole branch travels with the dragged node.
      for (const id of branch) {
        const n = current.graph.nodes.find((n) => n.id === id), old = gesture.before.graph.nodes.find((n) => n.id === id);
        if (!n || !old) continue;
        n.x = Math.max(-LIMIT, Math.min(LIMIT, old.x + ox));
        n.y = Math.max(-LIMIT, Math.min(LIMIT, old.y + oy));
      }
      dragging = gesture.node;
      dropTarget = target?.id ?? "";
    } else if (gesture.box) {
      const a = worldPoint({clientX: gesture.x, clientY: gesture.y} as PointerEvent), b = worldPoint(e);
      marquee = {x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y)};
    } else {
      current.viewport.x = Math.max(
        -1e7,
        Math.min(1e7, gesture.before.viewport.x + dx),
      );
      current.viewport.y = Math.max(
        -1e7,
        Math.min(1e7, gesture.before.viewport.y + dy),
      );
    }
  }
  /** Breaks a node (and its branch) off its parent as a floating root that keeps its place. */
  function detachBranch(n: Node) {
    if (!current) return;
    const before = box(n);
    current.graph.edges = current.graph.edges.filter(e => !(treeEdges.has(e.id) && e.to === n.id));
    n.free = true;
    // A topic on its own is drawn larger: it grows around its middle.
    const after = box(n);
    n.x = clampPosition(n.x - (after.w - before.w) / 2);
    n.y = clampPosition(n.y - (after.h - before.h) / 2);
  }
  function detachSelected() {
    if (!current || !node || !editable || isRoot(node)) return;
    remember();
    detachBranch(node);
    relayout(false);
  }
  /** A freely placed node rejoins the automatic layout. */
  function resetPosition() {
    if (!current || !node?.free || !editable) return;
    remember();
    delete node.free;
    relayout(false);
  }
  function end(e: PointerEvent, cancel = false) {
    pen.note(e);
    if ((inking ?? lassoLoop ?? erasing)?.pointer === e.pointerId) {
      const drawn = inking, loop = lassoLoop?.points;
      inking = null; lassoLoop = null; erasing = null;
      if (stage?.hasPointerCapture(e.pointerId)) stage.releasePointerCapture(e.pointerId);
      // The wet stroke goes in the picture that shows it on the map.
      if (drawn) { finishInk(drawn.wet, drawn.wet.end(e)); void tick().then(() => { if (!inking) drawn.wet.clear(); }); }
      else if (loop && !cancel) finishLasso(loop);
      return;
    }
    if (!gesture || !current || gesture.pointer !== e.pointerId) return;
    if (gesture.moved) lastTap.key = "";
    const target = dropTarget;
    // Every picked branch moves when a picked topic is dragged; otherwise just the dragged one.
    const tops = (picked.has(gesture.node) ? pickedTops() : [gesture.node]).map(id => current!.graph.nodes.find(n => n.id === id)!).filter(Boolean);
    if (cancel) Object.assign(current, clone(gesture.before));
    else if (gesture.box) {
      const area = marquee, hits = area ? visibleNodes.filter(n => n.x < area.x1 && n.x + box(n).w > area.x0 && n.y < area.y1 && n.y + box(n).h > area.y0) : [];
      if (hits.length) { multi = hits.map(n => n.id); choose(hits[0]); focusOn(hits[0].id); }
    } else if (gesture.moved && gesture.node) {
      const dragged = current.graph.nodes.find(n => n.id === gesture!.node)!;
      const free = !detaching && e.altKey;
      if (detaching || target || free || dragged.free) {
        history = [...history.slice(-29), gesture.before];
        future = [];
        for (const top of tops) {
          if (detaching) { if (!isRoot(top)) detachBranch(top); }
          else if (free) top.free = true; // Alt-drag: it keeps its parent but leaves the automatic layout.
          else if (target) {
            current.graph.edges = current.graph.edges.filter(e => !(treeEdges.has(e.id) && e.to === top.id));
            current.graph.edges.push({id: crypto.randomUUID(), from: target, to: top.id, label: ""});
            delete top.free;
          }
        }
        const parent = target ? current.graph.nodes.find(n => n.id === target) : undefined;
        if (parent) parent.collapsed = false;
        relayout(false);
        touch();
      } else Object.assign(current, clone(gesture.before)); // No target: the branch snaps back into the layout.
    } else if (gesture.node && !gesture.moved) {
      if (multi.length) multi = []; // A plain click picks just that topic.
      const tapped = current.graph.nodes.find(n => n.id === gesture!.node);
      if (tapped && doubleTap(tapped.id, e)) openCard(tapped);
    } else if (gesture.moved) touch();
    else if (!gesture.box) {
      // A press on empty space lets go of what was selected; a second one adds a topic.
      selected = ""; multi = []; selectedEdge = "";
      if (doubleTap("stage", e)) quickAdd("");
    }
    gesture = null;
    dragging = ""; dropTarget = ""; detaching = false; marquee = null;
    if (stage?.hasPointerCapture(e.pointerId))
      stage.releasePointerCapture(e.pointerId);
  }
  let stopZoom = () => {};
  function zoom(factor: number, clientX?: number, clientY?: number, glide = clientX === undefined) {
    if (!current || !editable) return;
    const rect = stage?.getBoundingClientRect(),
      x =
        clientX === undefined
          ? (rect?.width ?? 700) / 2
          : clientX - (rect?.left ?? 0),
      y =
        clientY === undefined
          ? (rect?.height ?? 500) / 2
          : clientY - (rect?.top ?? 0);
    touch();
    const v = current.viewport,
      z = Math.max(0.1, Math.min(4, v.zoom * factor));
    const from = { x: v.x, y: v.y, zoom: v.zoom };
    const to = { x: Math.max(-1e7, Math.min(1e7, x - ((x - v.x) * z) / v.zoom)), y: Math.max(-1e7, Math.min(1e7, y - ((y - v.y) * z) / v.zoom)), zoom: z };
    // The buttons and keys glide there (the Animations module); the wheel and a pinch stay direct.
    stopZoom();
    stopZoom = tween(glide ? 170 : 0, (progress) => {
      v.x = from.x + (to.x - from.x) * progress;
      v.y = from.y + (to.y - from.y) * progress;
      v.zoom = from.zoom + (to.zoom - from.zoom) * progress;
    });
  }
  function fit() {
    if (!current || !editable) return;
    touch();
    frame();
  }
  /** Where every topic can be seen at once, in the middle; null before the canvas is drawn. */
  function whole(): View | null {
    const ns = current?.graph.nodes ?? [], rect = stage?.getBoundingClientRect();
    if (!ns.length || !rect) return null;
    const left = Math.min(...ns.map((n) => n.x)),
      top = Math.min(...ns.map((n) => n.y)),
      width = Math.max(...ns.map((n) => n.x + box(n).w)) - left,
      height = Math.max(...ns.map((n) => n.y + box(n).h)) - top;
    // The tool pill keeps the canvas's foot.
    const w = rect.width, h = rect.height - 60, z = Math.max(0.1, Math.min(1, (w - 60) / width, (h - 40) / height));
    return { x: (w - width * z) / 2 - left * z, y: (h - height * z) / 2 - top * z, zoom: z };
  }
  function frame() {
    const view = whole();
    if (current && view) current.viewport = view;
  }
  /** Whether a map just opened is better seen whole: it was last looked at in another window and is cut in this one, though it fits. */
  function outOfView() {
    const rect = stage?.getBoundingClientRect(), v = current?.viewport, fits = whole();
    if (!rect || !v || !fits) return false;
    const inside = (n: Node) => {
      const size = box(n), x = n.x * v.zoom + v.x, y = n.y * v.zoom + v.y;
      return x >= 0 && y >= 0 && x + size.w * v.zoom <= rect.width && y + size.h * v.zoom <= rect.height;
    };
    return visibleNodes.length === 1 || rect.width < 500 || (fits.zoom >= 0.6 ? !visibleNodes.every(inside) : !visibleNodes.some(inside));
  }
  // The panel at the right takes its width from both sides of what is on screen.
  let lastWidth = 0;
  $effect(() => {
    const change = stageWidth - lastWidth;
    if (lastWidth && stageWidth && change) untrack(() => { if (current) current.viewport.x += change / 2; });
    lastWidth = stageWidth;
  });
  function clampPosition(value: number) {
    return Math.max(-LIMIT, Math.min(LIMIT, Math.round(value)));
  }
  /** Horizontal branch curve from parent pill `a` to child pill `b`'s facing side. */
  function branchCurve(a: Node, b: Node) {
    const as = box(a), bs = box(b);
    const ca = {x: a.x + as.w / 2, y: a.y + as.h / 2}, cb = {x: b.x + bs.w / 2, y: b.y + bs.h / 2};
    const side = cb.x >= ca.x ? 1 : -1, sx = ca.x + side * as.w / 2, ex = cb.x - side * bs.w / 2, mx = (sx + ex) / 2;
    return {d: `M ${sx} ${ca.y} C ${mx} ${ca.y}, ${mx} ${cb.y}, ${ex} ${cb.y}`, lx: mx, ly: (ca.y + cb.y) / 2 - 6};
  }
  function snapPath(parent: string, child: string) {
    const a = current?.graph.nodes.find(n => n.id === parent), b = current?.graph.nodes.find(n => n.id === child);
    return a && b ? branchCurve(a, b).d : "";
  }
  /** Point where the ray from a node box's center along (dx, dy) leaves the box. */
  function boundary(c: Point, dx: number, dy: number, size: {w: number; h: number}): Point {
    const t = Math.min(
      dx === 0 ? Infinity : size.w / 2 / Math.abs(dx),
      dy === 0 ? Infinity : size.h / 2 / Math.abs(dy),
    );
    return Number.isFinite(t) ? { x: c.x + dx * t, y: c.y + dy * t } : c;
  }
  /**
   * Edge paths. A node's tree edge is a horizontal branch curve from the parent's side to the
   * child's facing side. Other connections are arcs bent off the chord (brackets round the
   * right side when both pills share a column), fanned apart for bidirectional or parallel
   * connections, and stacked loops for self-connections, with endpoints on the pill borders so
   * arrowheads stay visible.
   */
  const geometry = $derived.by(() => {
    const shapes = new Map<string, { d: string; lx: number; ly: number; tree: boolean }>();
    if (!current) return shapes;
    const byId = new Map(current.graph.nodes.map((n) => [n.id, n])),
      pairs = new Map<string, Edge[]>();
    for (const e of current.graph.edges) {
      if (treeEdges.has(e.id)) {
        shapes.set(e.id, {...branchCurve(byId.get(e.from)!, byId.get(e.to)!), tree: true});
        continue;
      }
      const key = e.from < e.to ? `${e.from} ${e.to}` : `${e.to} ${e.from}`;
      const list = pairs.get(key);
      if (list) list.push(e);
      else pairs.set(key, [e]);
    }
    for (const list of pairs.values())
      list.forEach((e, index) => {
        const a = byId.get(e.from)!,
          b = byId.get(e.to)!,
          as = box(a),
          bs = box(b);
        if (a.id === b.id) {
          const r = 18 + index * 12,
            sx = a.x + as.w - 44,
            ex = a.x + as.w - 14;
          shapes.set(e.id, {
            d: `M ${sx} ${a.y} C ${sx - 10} ${a.y - 2.2 * r}, ${ex + 10} ${a.y - 2.2 * r}, ${ex} ${a.y}`,
            lx: (sx + ex) / 2,
            ly: a.y - 1.65 * r - 6,
            tree: false,
          });
          return;
        }
        // Pills sharing a column: bracket around their right side instead of cutting through the column.
        if (Math.abs(a.x + as.w / 2 - (b.x + bs.w / 2)) < (as.w + bs.w) / 2) {
          const sx = a.x + as.w, ex = b.x + bs.w, ay = a.y + as.h / 2, by = b.y + bs.h / 2,
            // The bracket's apex clears every shown pill in the column between its two ends.
            right = visibleNodes.reduce((edge, n) => n.y + box(n).h / 2 > Math.min(ay, by) && n.y + box(n).h / 2 < Math.max(ay, by) && n.x <= Math.max(sx, ex)
              ? Math.max(edge, n.x + box(n).w) : edge, Math.max(sx, ex)),
            rx = (right + 28 + index * 24 - 0.125 * (sx + ex)) / 0.75;
          shapes.set(e.id, {
            d: `M ${sx} ${ay} C ${rx} ${ay}, ${rx} ${by}, ${ex} ${by}`,
            lx: 0.125 * (sx + ex) + 0.75 * rx,
            ly: (ay + by) / 2 + 4,
            tree: false,
          });
          return;
        }
        const ca = { x: a.x + as.w / 2, y: a.y + as.h / 2 },
          cb = { x: b.x + bs.w / 2, y: b.y + bs.h / 2 },
          sign = e.from < e.to ? 1 : -1,
          dx = (cb.x - ca.x) * sign,
          dy = (cb.y - ca.y) * sign,
          length = Math.hypot(dx, dy) || 1,
          offset = Math.min(110, Math.max(30, length * 0.25)) + (index - (list.length - 1) / 2) * 48,
          control = {
            x: (ca.x + cb.x) / 2 - (dy / length) * offset,
            y: (ca.y + cb.y) / 2 + (dx / length) * offset,
          },
          s = boundary(ca, control.x - ca.x, control.y - ca.y, as),
          t = boundary(cb, control.x - cb.x, control.y - cb.y, bs);
        shapes.set(e.id, {
          d: `M ${s.x} ${s.y} Q ${control.x} ${control.y} ${t.x} ${t.y}`,
          lx: 0.25 * s.x + 0.5 * control.x + 0.25 * t.x,
          ly: 0.25 * s.y + 0.5 * control.y + 0.25 * t.y + 4,
          tree: false,
        });
      });
    return shapes;
  });
  /** Left-to-right tree over tree edges: roots are nodes without a parent (or, inside cycles, the busiest node); parents center beside their children; folded branches take one row. */
  function treeLayout(graph: Graph) {
    const out = new Map(graph.nodes.map((n) => [n.id, [] as string[]])),
      incoming = new Map(graph.nodes.map((n) => [n.id, 0]));
    for (const e of graph.edges)
      if (treeEdges.has(e.id)) {
        out.get(e.from)!.push(e.to);
        incoming.set(e.to, incoming.get(e.to)! + 1);
      }
    const children = new Map<string, string[]>(),
      depth = new Map<string, number>(),
      roots: string[] = [];
    const grow = (root: string) => {
      roots.push(root);
      depth.set(root, 0);
      children.set(root, []);
      const queue = [root];
      for (let i = 0; i < queue.length; i++)
        for (const next of out.get(queue[i])!)
          if (!depth.has(next)) {
            depth.set(next, depth.get(queue[i])! + 1);
            children.get(queue[i])!.push(next);
            children.set(next, []);
            queue.push(next);
          }
    };
    for (const n of graph.nodes)
      if (incoming.get(n.id) === 0 && !depth.has(n.id)) grow(n.id);
    for (const n of [...graph.nodes].sort(
      (a, b) => out.get(b.id)!.length - out.get(a.id)!.length,
    ))
      if (!depth.has(n.id)) grow(n.id);
    const positions = new Map<string, Point>(),
      byId = new Map(graph.nodes.map((n) => [n.id, n])),
      row = PILL_H + 14,
      anchors: string[] = [];
    let slot = 0;
    const place = (id: string, x: number): number => {
      const n = byId.get(id)!, size = box(n);
      // Free nodes are anchors: they keep their own place and their branch is laid out around them.
      const kids: string[] = [];
      if (!n.collapsed) for (const kid of children.get(id)!) (byId.get(kid)!.free ? anchors : kids).push(kid);
      const ys = kids.map((kid) => place(kid, x + size.w + 56));
      const cy = ys.length ? (ys[0] + ys[ys.length - 1]) / 2 : slot++ * row + row / 2;
      positions.set(id, { x, y: cy - size.h / 2 });
      return cy;
    };
    for (const root of roots) {
      if (byId.get(root)!.free) anchors.push(root);
      else {
        place(root, 0);
        slot += 0.8;
      }
    }
    for (let i = 0; i < anchors.length; i++) {
      const anchor = byId.get(anchors[i])!, placed = new Set(positions.keys());
      slot = 0;
      const shift = anchor.y + box(anchor).h / 2 - place(anchor.id, anchor.x);
      for (const [id, point] of positions) if (!placed.has(id)) point.y += shift;
    }
    return positions;
  }
  /** Deterministic Fruchterman–Reingold from current positions, then box-overlap removal. */
  function forceLayout(graph: Graph) {
    const ns = graph.nodes,
      sizes = ns.map((n) => box(n)),
      count = ns.length,
      spread = new Set(ns.map((n) => `${n.x},${n.y}`)).size === count,
      p = ns.map((n, i) =>
        spread
          ? { x: n.x + sizes[i].w / 2, y: n.y + sizes[i].h / 2 }
          : {
              x: Math.cos((2 * Math.PI * i) / count) * 60 * Math.sqrt(count),
              y: Math.sin((2 * Math.PI * i) / count) * 60 * Math.sqrt(count),
            },
      ),
      index = new Map(ns.map((n, i) => [n.id, i])),
      links = graph.edges
        .filter((e) => e.from !== e.to)
        .map((e) => [index.get(e.from)!, index.get(e.to)!]),
      k = 170;
    let temperature = 40 * Math.sqrt(count);
    for (let step = 0; step < 220; step++) {
      const d = p.map(() => ({ x: 0, y: 0 }));
      for (let i = 0; i < count; i++)
        for (let j = i + 1; j < count; j++) {
          let dx = p[i].x - p[j].x,
            dy = p[i].y - p[j].y;
          if (dx === 0 && dy === 0) {
            dx = ((i * 7919 + j) % 13) - 6 || 1;
            dy = ((i + j * 104729) % 11) - 5 || 1;
          }
          const dist = Math.max(1, Math.hypot(dx, dy)),
            force = (k * k) / dist;
          d[i].x += (dx / dist) * force;
          d[i].y += (dy / dist) * force;
          d[j].x -= (dx / dist) * force;
          d[j].y -= (dy / dist) * force;
        }
      for (const [a, b] of links) {
        const dx = p[a].x - p[b].x,
          dy = p[a].y - p[b].y,
          dist = Math.max(1, Math.hypot(dx, dy)),
          force = (dist * dist) / k;
        d[a].x -= (dx / dist) * force;
        d[a].y -= (dy / dist) * force;
        d[b].x += (dx / dist) * force;
        d[b].y += (dy / dist) * force;
      }
      // Gravity keeps disconnected nodes and components from drifting apart.
      const cx = p.reduce((sum, q) => sum + q.x, 0) / count,
        cy = p.reduce((sum, q) => sum + q.y, 0) / count;
      for (let i = 0; i < count; i++) {
        d[i].x -= (p[i].x - cx) * 0.5;
        d[i].y -= (p[i].y - cy) * 0.5;
      }
      for (let i = 0; i < count; i++) {
        const length = Math.max(1, Math.hypot(d[i].x, d[i].y)),
          move = Math.min(length, temperature);
        p[i].x += (d[i].x / length) * move;
        p[i].y += (d[i].y / length) * move;
      }
      temperature = Math.max(1, temperature * 0.975);
    }
    for (let pass = 0; pass < 60; pass++) {
      let moved = false;
      for (let i = 0; i < count; i++)
        for (let j = i + 1; j < count; j++) {
          const needX = (sizes[i].w + sizes[j].w) / 2 + 40,
            needY = (sizes[i].h + sizes[j].h) / 2 + 24,
            ox = needX - Math.abs(p[i].x - p[j].x),
            oy = needY - Math.abs(p[i].y - p[j].y);
          if (ox <= 0 || oy <= 0) continue;
          moved = true;
          if (ox / needX < oy / needY) {
            const shift = (p[i].x <= p[j].x ? -ox : ox) / 2;
            p[i].x += shift;
            p[j].x -= shift;
          } else {
            const shift = (p[i].y <= p[j].y ? -oy : oy) / 2;
            p[i].y += shift;
            p[j].y -= shift;
          }
        }
      if (!moved) break;
    }
    return new Map(
      ns.map((n, i) => [
        n.id,
        { x: p[i].x - sizes[i].w / 2, y: p[i].y - sizes[i].h / 2 },
      ]),
    );
  }
  function arrange(kind: "force" | "tree" | "radial") {
    if (!current || !editable || !current.graph.nodes.length) return;
    remember();
    let positions: Map<string, Point>;
    if (kind === "radial") {
      const levels = new Map<number, Node[]>();
      for (const n of current.graph.nodes) {
        const level = depth(n.id);
        levels.set(level, [...(levels.get(level) ?? []), n]);
      }
      positions = new Map();
      for (const [level, nodes] of levels) nodes.forEach((n, i) => {
        const angle = 2 * Math.PI * i / nodes.length;
        const radius = level === 0 && nodes.length === 1 ? 0 : (level + 1) * Math.max(220, nodes.length * 42);
        const size = box(n);
        positions.set(n.id, {x: Math.cos(angle) * radius - size.w / 2, y: Math.sin(angle) * radius - size.h / 2});
      });
    } else positions = kind === "tree" ? treeLayout(current.graph) : forceLayout(current.graph);
    for (const n of current.graph.nodes) {
      const point = positions.get(n.id)!;
      n.x = clampPosition(point.x);
      n.y = clampPosition(point.y);
    }
    frame();
  }
  /** Selects a topic, unfolds what hides it, moves the map until it is in view and focuses it. */
  async function reveal(n: Node) {
    for (let p = parents.get(n.id), seen = new Set<string>(); p !== undefined && !seen.has(p); seen.add(p), p = parents.get(p)) {
      const above = current!.graph.nodes.find((item) => item.id === p);
      if (above?.collapsed) collapse(above);
    }
    choose(n);
    await tick();
    if (!pane.active) return;
    const rect = stage?.getBoundingClientRect(),
      v = current!.viewport;
    if (rect) {
      const size = box(n),
        sx = n.x * v.zoom + v.x,
        sy = n.y * v.zoom + v.y;
      if (
        sx < 0 ||
        sy < 0 ||
        sx + size.w * v.zoom > rect.width ||
        sy + size.h * v.zoom > rect.height
      ) {
        v.x = Math.max(
          -1e7,
          Math.min(1e7, rect.width / 2 - (n.x + size.w / 2) * v.zoom),
        );
        v.y = Math.max(
          -1e7,
          Math.min(1e7, rect.height / 2 - (n.y + size.h / 2) * v.zoom),
        );
      }
    }
    stage
      ?.querySelector<SVGGElement>(`[data-node="${CSS.escape(n.id)}"]`)
      ?.focus();
  }
  function pick(e: PointerEvent) {
    const edge = (e.target as Element | null)?.getAttribute?.("data-edge");
    if (edge && !e.shiftKey) {
      selectedEdge = edge;
      selected = "";
      if (doubleTap(`edge:${edge}`, e)) void relabel(edge);
      return;
    }
    start(e);
  }
  function download() {
    if (!current) return;
    const graph = clone(current.graph);
    for (const n of graph.nodes) {
      n.label = name(n).slice(0, 200);
      n.url = (n.source ? current.live[n.id]?.url : undefined) ?? n.url;
      n.source = null;
    }
    const data = {
      format: "kitty-schema",
      version: 1,
      title: current.title,
      mode: current.mode,
      graph,
      viewport: current.viewport,
    };
    const blob = new Blob([JSON.stringify(data)], { type: "application/json" }),
      url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = url;
    a.download = `schema-${current.id}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function importFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement,
      file = input.files?.[0];
    input.value = "";
    if (
      !file ||
      busy ||
      (dirty && !confirm("Discard unsaved edits to open the imported map?"))
    )
      return;
    if (file.size > 1_000_000) {
      error = "Import must be at most 1 MB.";
      return;
    }
    busy = true;
    error = "";
    try {
      const document = JSON.parse(await file.text());
      await remade(await api<MapItem>("/schema/import", {title: document.title, mode: document.mode, document}));
    } catch (e) {
      failure(e);
    } finally {
      busy = false;
    }
  }
  async function findJobs(offset = 0) {
    if (busy) return;
    busy = true;
    error = "";
    try {
      const result = await api<{ jobs: Job[]; more: boolean }>(
        `/schema/jobs?search=${encodeURIComponent(jobSearch)}&offset=${offset}`,
      );
      jobs = result.jobs;
      moreJobs = result.more;
      jobOffset = offset;
    } catch (e) {
      failure(e);
    } finally {
      busy = false;
    }
  }
  async function importJobs() {
    if (!current || !editable || dirty || !jobIds.length) return;
    busy = true;
    error = "";
    try {
      await remade(await api<MapItem>("/schema/import-jobs", {id: current.id, revision: current.revision, job_ids: jobIds}));
      jobIds = [];
      panel = "";
    } catch (e) {
      failure(e);
      blocked = error.includes("changed in another window");
    } finally {
      busy = false;
    }
  }
  async function loadAutoLinks() {
    if (!current) return;
    const id = current.id;
    autoRequestedFor = id;
    autoBusy = true;
    autoError = "";
    try {
      const result = await api<AutoLinks>(`/schema/backlinks?map_id=${id}`);
      if (current?.id !== id) return;
      autoLinks = result;
    } catch (e) {
      autoError = e instanceof Error ? e.message : String(e);
    } finally {
      autoBusy = false;
    }
  }
  async function applyAutoLinks(nodeIds: string[]) {
    if (!current || !editable || dirty || !nodeIds.length) return;
    busy = true;
    error = "";
    try {
      await remade(await api<MapItem>("/schema/backlinks/apply", {map_id: current.id, revision: current.revision, node_ids: nodeIds}));
      await loadAutoLinks();
    } catch (e) {
      failure(e);
      blocked = error.includes("changed in another window");
    } finally {
      busy = false;
    }
  }
  function focusNode(id: string) {
    const n = current?.graph.nodes.find((n) => n.id === id);
    if (n) void reveal(n);
  }
  function leaveFor(e: MouseEvent) {
    if (dirty && !confirm("Leave with unsaved map edits? Save or export first."))
      e.preventDefault();
  }
  $effect(() => {
    const id = current?.id ?? 0;
    if (panel === "links" && id && autoRequestedFor !== id) void loadAutoLinks();
  });
  $effect(() => {
    if (!current || !dirty) return;
    const value = {revision: current.revision, snapshot: snapshot()};
    try { localStorage.setItem(draftKey(current.id), JSON.stringify(value)); }
    catch { error = "Local draft backup is unavailable; keep this tab open until saved."; }
  });
  /** Something in the workspace changed: takes a newer save of the open map, and otherwise only what its links say. */
  async function follow() {
    const item = untrack(() => current);
    if (!item || untrack(() => dirty || busy || saving)) return;
    try {
      const fresh = await api<MapItem>(`/schema/map?id=${item.id}`);
      if (current !== item || dirty || busy || saving || gesture) return;
      if (fresh.revision === item.revision) { item.live = fresh.live; return; }
      const chosen = selected;
      accepted(fresh);
      const n = fresh.graph.nodes.find((n) => n.id === chosen);
      if (n) choose(n);
    } catch { /* The next change, or a save, reports it. */ }
  }
  /** Embedded in a Notes page: open the page's own map, if it has one. */
  async function loadPageMap() {
    const id = pageId;
    pageChecked = false;
    current = null;
    dirty = false;
    blocked = false;
    history = [];
    future = [];
    if (!id) { pageChecked = true; return; }
    try {
      const { map_id } = await api<{ map_id: number | null }>(`/notes/pages/${id}/map`);
      if (id !== pageId) return;
      if (map_id) await open(map_id, true);
    } catch (e) { failure(e); }
    finally { if (id === pageId) pageChecked = true; }
  }
  async function createPageMap() {
    if (!pageId || busy) return;
    busy = true;
    error = "";
    let id = 0;
    try { ({ map_id: id } = await api<{ map_id: number }>(`/notes/pages/${pageId}/map`, {})); }
    catch (e) { failure(e); }
    finally { busy = false; }
    if (!id) return;
    await open(id, true);
    const root = current?.graph.nodes[0];
    if (root) { choose(root); focusOn(root.id); }
  }
  onMount(() => {
    const fonts = getComputedStyle(document.documentElement);
    uiFont = fonts.getPropertyValue("--font-ui").trim() || uiFont;
    void document.fonts?.ready.then(() => { pillWidths.clear(); fontsReady += 1; });
    if (embedded) void refresh().catch(failure);
    const guard = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", guard);
    return () => {
      window.removeEventListener("beforeunload", guard);
      clearTimeout(autosaveTimer);
      if (dirty && !blocked) void save();
      (onstatus ?? pane.setStatus)(null);
    };
  });
  $effect(() => {
    if (!embedded) return;
    void pageId;
    untrack(() => void loadPageMap());
  });
  // Autosave: once the map is idle (no drag, stroke or label being typed), shortly after the last edit.
  $effect(() => {
    void edits;
    if (!current || !dirty || blocked || saveFailed || busy || saving || dragging || editing || labelling || inking || lassoLoop) return;
    autosaveTimer = setTimeout(() => void save(), 600);
    return () => clearTimeout(autosaveTimer);
  });
  /** The save state is the tab's dot (or the host's, when it merges its own). */
  const saveState = $derived<SaveStatus | null>(
    !current ? null
      : blocked || saveFailed ? { state: "failed", detail: error || "Couldn't save the map" }
      : dirty || saving ? { state: "unsaved", detail: "Unsaved changes · Ctrl S saves" }
      : { state: "saved" },
  );
  $effect(() => {
    const state = saveState;
    untrack(() => (onstatus ?? pane.setStatus)(state));
  });
  let seenRevision: number | undefined;
  $effect(() => {
    if (seenRevision === undefined) seenRevision = revision;
    else if (revision !== seenRevision) {
      seenRevision = revision;
      void refresh().catch(failure);
      void follow();
    }
  });
  const otherMaps = $derived(maps.filter(m => m.id !== current?.id));
  const subjectName = $derived.by(() => {
    const n = current?.graph.nodes.find(item => item.source?.kind === "subject");
    return n ? name(n) : "";
  });
  // A note page's own map is reported as that page.
  useFocus(() => !embedded && current
    ? { kind: "map", id: current.id, title: current.title || "Untitled map",
        detail: [current.mode, subjectName, `${current.graph.nodes.length} nodes`].filter(Boolean).join(" · ") }
    : null);
  /** The topic's panel moves to the left when the topic itself stands at the right. */
  const panelLeft = $derived.by(() => {
    if (!node || !current || stageWidth < 620) return false;
    const v = current.viewport, size = box(node), right = (node.x + size.w) * v.zoom + v.x;
    return right > stageWidth - 290 && node.y * v.zoom + v.y < 260;
  });
  /** On a phone it takes the canvas's width, at the end the topic does not stand in. */
  const panelLow = $derived(!!node && !!current && node.y * current.viewport.zoom + current.viewport.y < stageHeight / 2);
  function closePanel() {
    panel = "";
    search = "";
  }
  function endQuiz() {
    recall = false;
    revealed = [];
  }
  /** Starts "Connect to…" from the selected topic: the next topic clicked (or Enter on) is the other end. */
  function startConnect() {
    if (!node || !editable) return;
    inkMode = false;
    linking = node.id;
    focusOn(node.id);
  }
  const fromTemplate = $derived<OverflowItem>({label: "New from a template…", onselect: () => { template = "Lecture"; panel = "new"; }, disabled: busy});
  const importMap = $derived<OverflowItem>({label: "Import…", onselect: () => importInput?.click(), disabled: busy});
  const mapMenu = $derived<OverflowItem[]>(current ? [
    {label: "Tree layout", onselect: () => arrange("tree"), disabled: !editable},
    {label: "Radial layout", onselect: () => arrange("radial"), disabled: !editable},
    {label: "Force layout", onselect: () => arrange("force"), disabled: !editable},
    {separator: true},
    {label: "Outline…", onselect: () => (panel = "outline")},
    {label: "Add a class or note…", onselect: () => (panel = "add"), disabled: !editable},
    {label: "Mentions…", onselect: () => (panel = "links")},
    {label: "Ask about this map…", onselect: () => (panel = "ai")},
    {label: recall ? "End quiz" : "Quiz me", onselect: () => { if (recall) endQuiz(); else recall = true; }},
    ...(current.mode === "jobs" && canImportJobs ? [{label: "Add tracked jobs…", onselect: () => { panel = "jobs"; void findJobs(); }}] : []),
    {separator: true},
    ...(embedded ? [] : [fromTemplate, importMap]),
    {label: "Export", onselect: download},
    // The list of notes deletes a map of its own.
    ...(embedded ? [{separator: true} as const, {label: "Delete map…", danger: true, onselect: removeMap, disabled: !editable}] : []),
  ] : [fromTemplate, importMap]);
  if (untrack(() => !embedded)) usePageMenu(() => mapMenu);
  const topicActions = $derived<OverflowItem[]>(node && current ? [
    {label: "Connect to…", onselect: startConnect, disabled: !editable},
    {label: node.collapsed ? "Expand branch" : "Collapse branch", kbd: "Space", onselect: () => node && collapse(node), disabled: !editable || !childIds.has(node.id)},
    {label: "Detach", onselect: detachSelected, disabled: !editable || isRoot(node)},
    {label: "Reset position", onselect: resetPosition, disabled: !editable || !node.free},
    {label: "Copy colour", kbd: "Alt C", onselect: copyStyle},
    {label: "Paste colour", kbd: "Alt V", onselect: pasteStyle, disabled: !editable || !copiedStyle},
    {separator: true},
    ...(activeModules.enabled.includes("flashcards") ? [{label: "Make flashcards", onselect: () => void studyBranch("flashcards")}] : []),
    {label: "Quiz this branch", onselect: () => void studyBranch("quiz")},
    {label: "Start a session", onselect: () => void startBranchSession(), disabled: !editable},
    ...(node.source?.kind === "note_page" || node.map_id ? [{label: node.map_id ? "Open its map" : "Open its note", onselect: () => node && openCard(node)}] : []),
    {separator: true},
    {label: "Move to its own map", onselect: () => node && void transferBranch(node.id), disabled: !editable},
    {label: "All fields", checked: details, onselect: () => (details = !details)},
  ] : []);
</script>

<svelte:window onkeydowncapture={dragKey} onpointerdowncapture={(e) => { if (!(e.target as Element).closest?.("svg.stage")) lastTap.key = ""; }} />

{#snippet swatches()}
  <div class="swatches" role="group" aria-label="Colours">
    {#each PALETTE as slot, index (slot)}<button type="button" class="swatch" style:--dot={`var(--${slot})`} aria-label={`Colour ${index + 1}`} aria-pressed={!!node && node.color === slot} disabled={!editable} onclick={() => paint(slot)}></button>{/each}
    <button type="button" class="swatch auto" aria-label="Automatic colour" title="Automatic colour" aria-pressed={!!node && !node.color} disabled={!editable} onclick={() => paint(undefined)}></button>
    {#if picked.size > 1 || (node && childIds.has(node.id))}<button type="button" class="branch" aria-pressed={paintBranch} onclick={() => (paintBranch = !paintBranch)}>Whole branch</button>{/if}
  </div>
{/snippet}

<section class="schema" data-fills-window aria-label="Mental schema maps" aria-busy={busy} data-save-state={saveState?.state ?? "none"} bind:this={container}>
  <div class="main">
    {#if error}
      <p class="notice" role="alert">
        <span>{error}</span>
        {#if blocked && current}
          <button type="button" class="button" onclick={download}>Export edits</button>
          <button type="button" class="button" onclick={() => current && void open(current.id, true)}>Reload saved</button>
        {:else if saveFailed}<button type="button" class="button" onclick={() => { saveFailed = false; error = ""; void save(); }}>Retry</button>{/if}
        <button type="button" class="icon-button" aria-label="Dismiss" onclick={() => (error = "")}><Icon name="close" size={14} /></button>
      </p>
    {/if}
    <input type="file" accept="application/json,.json" hidden bind:this={importInput} onchange={importFile} />

    {#if current}
      <div class="canvas" bind:clientWidth={stageWidth} bind:clientHeight={stageHeight}>
        {#if !embedded}<input class="map-name" aria-label="Map name" value={current.title} maxlength="200" autocomplete="off" disabled={!editable} oninput={(e) => nameMap(e.currentTarget.value)}
          onkeydown={(e) => { if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.currentTarget.blur(); } }} onblur={(e) => (e.currentTarget.value = current?.title ?? "")} />{/if}
        {#if linking}<p class="floating top" role="status">Choose the other topic</p>
        {:else if recall}
          <div class="floating top" role="toolbar" aria-label="Quiz">
            <button type="button" class="tool" disabled={!node} onclick={() => (revealed = [...revealed, selected])}>Reveal</button>
            <button type="button" class="tool" onclick={() => (revealed = current!.graph.nodes.map(n => n.id))}>Reveal all</button>
            <button type="button" class="tool" onclick={endQuiz}>End quiz</button>
          </div>
        {/if}

        <!-- The one place a topic or a connection is edited; it stands clear of what is selected. -->
        {#if node && !dragging && !linking && !labelling && !editing}
          {@const n = node}
          <aside class="floating topic" class:left={panelLeft} class:low={panelLow} aria-label="Topic">
            <div class="topic-head">
              {#if picked.size > 1}<b>{picked.size} topics</b>
              {:else}<input class="name" aria-label="Topic name" bind:value={draftLabel} maxlength="200" disabled={!editable} oninput={updateNode} onkeydown={(e) => { if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); focusOn(n.id); } }} />
                <OverflowMenu label="Topic actions" items={topicActions} bind:open={topicMenu} />{/if}
              <button type="button" class="icon-button" aria-label={picked.size > 1 ? `Delete ${picked.size} topics` : "Delete topic"} title="Delete (Del)" disabled={!editable} onclick={deleteNode}><Icon name="trash" size={15} /></button>
            </div>
            {@render swatches()}
            {#if picked.size === 1}
              <textarea aria-label="Topic notes" placeholder="Notes" bind:value={draftNotes} maxlength="10000" rows={details ? 5 : 2} disabled={!editable} oninput={updateNode}></textarea>
              {#each crossLinks as e (e.id)}
                {@const other = current.graph.nodes.find(item => item.id === (e.from === n.id ? e.to : e.from))}
                <div class="link">
                  <span>{e.from === n.id ? "to" : "from"} {other ? name(other) : "?"}</span>
                  <input aria-label={`Connection with ${other ? name(other) : "a topic"}`} value={e.label} maxlength="200" placeholder="Relation" disabled={!editable} onchange={(event) => labelEdge(e.id, event.currentTarget.value)} />
                  <button type="button" class="icon-button" aria-label={`Remove the connection with ${other ? name(other) : "a topic"}`} disabled={!editable} onclick={() => removeEdge(e.id)}><Icon name="close" size={13} /></button>
                </div>
              {/each}
              {#if details}
                {@const url = safeUrl((n.source ? current.live[n.id]?.url : undefined) ?? n.url)}
                <label class="field">Link<input type="url" bind:value={draftUrl} maxlength="4000" placeholder="https://" disabled={!editable} oninput={updateNode} /></label>
                {#if url}<a href={url} target="_blank" rel="noopener noreferrer">Open link</a>{/if}
                <div class="field"><span>Under</span><Select label="Move under" kind="search" value={parents.get(n.id) ?? ""} disabled={!editable} onchange={reparent}
                  options={[{value: "", label: "Nothing"}, ...current.graph.nodes.filter(item => !descendants(n.id).has(item.id)).map(item => ({value: item.id, label: name(item)}))]} /></div>
                {#if otherMaps.length}
                  <div class="field"><span>Opens map</span><Select label="Opens map" kind="search" value={n.map_id ? String(n.map_id) : ""} disabled={!editable} onchange={(value) => { remember(); n.map_id = value ? Number(value) : null; }}
                    options={[{value: "", label: "None"}, ...otherMaps.map(m => ({value: String(m.id), label: m.title}))]} /></div>
                  {#if isRoot(n)}<div class="field"><span>Merge into</span><Select label="Merge into" kind="search" value="" placeholder="Another map" disabled={!editable} onchange={(value) => void transferBranch(n.id, Number(value))}
                    options={otherMaps.map(m => ({value: String(m.id), label: m.title}))} /></div>{/if}
                {/if}
                {#if n.source}
                  {@const live = current.live[n.id]}
                  <div class="field"><span>Linked {n.source.kind.replace("_", " ")}</span>
                    {#if live?.missing}<p class="warn">The source was deleted.</p>{:else if n.kind === "job"}<p>{[live?.company, live?.status ?? "No application", live?.closed_at ? "Closed" : ""].filter(Boolean).join(", ")}</p>{/if}
                    <button type="button" class="button" disabled={!editable} onclick={unlink}>Unlink</button></div>
                {/if}
              {/if}
            {/if}
          </aside>
        {:else if chosenEdge && !labelling}
          {@const e = chosenEdge}
          <aside class="floating topic" aria-label="Connection">
            <div class="topic-head">
              <input class="name" aria-label="Connection name" placeholder="Relation" value={e.label} maxlength="200" disabled={!editable} onchange={(event) => labelEdge(e.id, event.currentTarget.value)} />
              <button type="button" class="icon-button" aria-label="Delete connection" title="Delete connection" disabled={!editable} onclick={() => removeEdge(e.id)}><Icon name="trash" size={15} /></button>
            </div>
          </aside>
        {/if}

        <svg
          bind:this={stage}
          class="stage"
          class:ink-mode={inkMode}
          class:far={current.viewport.zoom < 0.7}
          data-ink
          aria-label="Mind map. Tab adds a topic under this one, Enter one beside it, arrows move, Control with arrows reorders, Shift with arrows selects several, Space folds, F2 edits."
          role="group"
          onpointerdown={(e) => down(e)}
          onpointerover={(e) => pen.note(e)}
          onpointerleave={(e) => pen.note(e)}
          onpointermove={move}
          onpointerup={(e) => end(e)}
          onpointercancel={(e) => end(e, true)}
          onlostpointercapture={(e) => end(e, true)}
          onwheel={(e) => {
            e.preventDefault();
            zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX, e.clientY);
          }}
        >
          <defs
            ><marker id={`${pane.id}-schema-arrow`} markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto" markerUnits="strokeWidth"
              ><path d="M0,0 L10,4 L0,8 z" fill="var(--muted)" /></marker
            ><marker id={`${pane.id}-schema-arrow-active`} markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto" markerUnits="strokeWidth"
              ><path d="M0,0 L10,4 L0,8 z" fill="var(--accent)" /></marker
            ></defs
          >
          <g transform={`translate(${current.viewport.x},${current.viewport.y}) scale(${current.viewport.zoom})`}>
            {#each shownEdges.filter(e => !(e.to === dragging && treeEdges.has(e.id) && (detaching || (dropTarget && dropTarget !== e.from)))) as e (e.id)}
              {@const shape = geometry.get(e.id)}
              {#if shape}<path
                  d={shape.d}
                  class="edge"
                  class:branch={shape.tree}
                  class:cross={!shape.tree}
                  class:active={selectedEdge === e.id}
                  style:--b={nodeColor(current.graph.nodes.find(n => n.id === e.to)!)}
                  marker-end={shape.tree ? undefined : selectedEdge === e.id ? `url(#${pane.id}-schema-arrow-active)` : `url(#${pane.id}-schema-arrow)`}
                /><path d={shape.d} class="edge-hit" data-edge={e.id} />{/if}
            {/each}
            {#if dragging && dropTarget}<path class="snap-preview" d={snapPath(dropTarget, dragging)} />{/if}
            <!-- Labels sit under the pills so a label never blocks a topic. -->
            {#each shownEdges as e (e.id)}
              {@const shape = geometry.get(e.id)}
              {#if shape && e.label && labelling !== e.id}<text x={shape.lx} y={shape.ly} class="edge-label" class:active={selectedEdge === e.id} data-edge={e.id} text-anchor="middle"
                  >{e.label.length > 32 ? e.label.slice(0, 31) + "…" : e.label}</text
                >{/if}
            {/each}
            {#each visibleNodes as n (n.id)}
              {@const size = box(n)}
              {@const root = isRoot(n)}
              {@const folded = hiddenCount(n)}
              <g
                transform={`translate(${n.x},${n.y})`}
                data-node={n.id}
                id={`${pane.id}-node-${n.id}`}
                role="button"
                tabindex="0"
                aria-label={`${n.kind}: ${hiddenLabel(n) ? "Recall" : name(n)}${folded ? `, ${folded} hidden` : ""}${n.free && !root ? ", placed freely" : ""}`}
                class:selected={picked.has(n.id)}
                class:root
                class:drop-target={dropTarget === n.id}
                class:dragging={dragging === n.id}
                class:naming={editing === n.id}
                class:detaching={detaching && dragging === n.id}
                class:painted={!!n.color}
                class="graph-node"
                style:--b={nodeColor(n)}
                onpointerdown={(e) => down(e, n.id)}
                onkeydown={(e) => nodeKey(e, n)}
                oncontextmenu={(event) => openActions(event, n)}
              >
                <rect class="box" width={size.w} height={size.h} />
                <text class="label" x={root ? (size.w - (folded ? 26 : 0)) / 2 : 16} y={size.h / 2 + 5} text-anchor={root ? "middle" : "start"}>{pillText(n)}</text>
                {#if folded}<text class="fold" x={size.w - 10} y={size.h / 2 + 4} text-anchor="end">+{folded}</text>{/if}
                {#if editing === n.id}
                  <foreignObject x="0" y="0" width={Math.max(size.w, 160)} height={size.h}>
                    <input id={`${pane.id}-map-inline-label`} class="inline-label" aria-label="Node label" bind:value={inlineLabel} maxlength="200"
                      onpointerdown={e => e.stopPropagation()}
                      oninput={e => updateInline(e.currentTarget.value)}
                      onkeydown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Escape") {e.preventDefault(); finishInline();}
                        else if (e.key === "Tab") {e.preventDefault(); finishInline(false); quickAdd(selected);}
                        else if (e.key === "Enter") {e.preventDefault(); finishInline(false); quickAdd(parents.get(selected) ?? "", selected);}
                      }} onblur={() => {if (editing === n.id) finishInline(false);}} />
                  </foreignObject>
                {/if}
              </g>
            {/each}
            {#if labelling}
              {@const e = shownEdges.find(e => e.id === labelling)}
              {@const shape = e && geometry.get(e.id)}
              {#if e && shape}
                <foreignObject x={shape.lx - 80} y={shape.ly - 17} width="160" height="26">
                  <input id={`${pane.id}-edge-label`} class="inline-label" aria-label="Connection label" placeholder="Relation" bind:value={edgeDraft} maxlength="200"
                    onpointerdown={event => event.stopPropagation()}
                    onkeydown={(event) => {
                      event.stopPropagation();
                      if (event.key === "Enter" || event.key === "Escape") {event.preventDefault(); finishLabel(event.key === "Enter", true);}
                    }} onblur={() => {if (labelling) finishLabel();}} />
                </foreignObject>
              {/if}
            {/if}
            {#if current.graph.strokes?.length}
              <!-- Ink sits over the pills, each stroke placed at its topic so it moves and folds with it. -->
              <g class="ink" aria-hidden="true">
                {#each current.graph.strokes ?? [] as s (s.id)}
                  {@const owner = shownById.get(s.node)}
                  {#if owner}<path transform={`translate(${owner.x},${owner.y})`} d={s.ink ? svgPath(dabsOf(s.ink, s.nib ?? "fountain", INK_WIDTH)) : inkOutline(s.points!, INK_WIDTH)} class:settles={s.nib === "fresh"} class:fresh={freshInk.has(s.id)} data-stroke={s.id} data-ink-node={s.node} />{/if}
                {/each}
              </g>
            {/if}
            {#if lassoLoop}<path class="lasso" d={`M${lassoLoop.points.map(p => p.join(",")).join(" L")} Z`} />{/if}
            {#if marquee}<rect class="marquee" x={marquee.x0} y={marquee.y0} width={marquee.x1 - marquee.x0} height={marquee.y1 - marquee.y0} rx="6" />{/if}
            <!-- The dragged pill is redrawn on top so it stays visible over the pill it snaps into. -->
            {#if dragging}<use href={`#${pane.id}-node-${dragging}`} class="drag-ghost" />{/if}
          </g>
        </svg>
        <canvas class="wet" bind:this={inkCanvas} aria-hidden="true"></canvas>

        <CanvasPill label="Map tools" id={`${pane.id}-map-tools`} storageKey="kitty.schema.map-tools">
          <button type="button" class="pill-btn" aria-label="Ink" title="Ink" aria-pressed={inkMode} disabled={!editable} onclick={() => { inkMode = !inkMode; linking = ""; }}><Icon name="tool-pen" size={18} /></button>
          <button type="button" class="pill-btn" aria-label="Connect topics" title="Connect topics" aria-pressed={!!linking} disabled={!editable || !node} onclick={() => linking ? (linking = "") : startConnect()}><Icon name="tool-connector" size={18} /></button>
          <button type="button" class="pill-btn pill-word" title={node ? "Add a topic under this one (Tab)" : "Add a topic"} disabled={!editable} onclick={() => quickAdd()}>+ Topic</button>
          <span class="pill-rule" aria-hidden="true"></span>
          <button type="button" class="pill-btn" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!editable || (!history.length && (!current.can_undo || dirty))} onclick={() => void undo()}><Icon name="undo" size={17} /></button>
          <button type="button" class="pill-btn" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!editable || (!future.length && (!current.can_redo || dirty))} onclick={() => void redo()}><Icon name="redo" size={17} /></button>
          <span class="pill-rule" aria-hidden="true"></span>
          <button type="button" class="pill-btn" aria-label="Zoom out" title="Zoom out" disabled={!editable} onclick={() => zoom(1 / 1.2)}><Icon name="minus" size={17} /></button>
          <button type="button" class="pill-btn" aria-label="Fit map" title="Fit map" disabled={!editable} onclick={fit}><Icon name="zoom-fit" size={17} /></button>
          <button type="button" class="pill-btn" aria-label="Zoom in" title="Zoom in" disabled={!editable} onclick={() => zoom(1.2)}><Icon name="plus" size={17} /></button>
          {#if embedded}<OverflowMenu label="Map actions" placement="top-end" items={mapMenu} />{/if}
        </CanvasPill>
      </div>
    {:else if embedded ? pageChecked : listed && !busy}
      <div class="empty">
        <EmptyState title={embedded ? "No map yet" : "No maps yet"} level={2}>
          {#snippet actions()}
            {#if embedded}<button type="button" class="button primary" disabled={busy || !pageId} onclick={createPageMap}><Icon name="plus" size={15} />Create map</button>{/if}
          {/snippet}
        </EmptyState>
      </div>
    {/if}
  </div>

  {#if panel === "new"}
    <SidePanel title="From a template" closeLabel="Close new map" onclose={closePanel}>
      <form id={`${pane.id}-new-map`} onsubmit={(e) => { e.preventDefault(); void fromForm(); }}>
        <label class="field">Name<input bind:value={newTitle} maxlength="200" required autocomplete="off" /></label>
        <div class="field"><span>Start from</span><Select label="Start from" kind="list" bind:value={template} options={Object.keys(TEMPLATES).filter(value => value !== "Blank").map(value => ({value, label: value}))} /></div>
        {#if subjects.length}<div class="field"><span>Class</span><Select label="Class" kind="search" bind:value={newSubject} options={[{value: "", label: "No class"}, ...subjects.map(s => ({value: String(s.id), label: s.name}))]} /></div>{/if}
        {#if canImportJobs}<label class="check"><input type="checkbox" bind:checked={forJobs} />Map tracked jobs</label>{/if}
      </form>
      {#snippet footer()}
        <button type="button" class="button" onclick={closePanel}>Cancel</button>
        <button type="submit" class="button primary" form={`${pane.id}-new-map`} disabled={busy || !newTitle.trim()}>Create</button>
      {/snippet}
    </SidePanel>
  {:else if panel === "outline" && current}
    <SidePanel title="Outline" onclose={closePanel}>
      <input type="search" aria-label="Find a topic" placeholder="Find a topic" bind:value={search} />
      <ul class="rows">
        {#each outlined as n (n.id)}
          <li><button type="button" class="row" aria-current={selected === n.id ? "true" : undefined} style:--depth={search.trim() ? 0 : depth(n.id)} onclick={() => reveal(n)}>{hiddenLabel(n) ? "?" : name(n)}</button></li>
        {:else}<li class="muted">No matches</li>{/each}
      </ul>
    </SidePanel>
  {:else if panel === "add" && current}
    <SidePanel title="Add from rika!" closeLabel="Close" onclose={closePanel}>
      {#if subjects.length}<div class="field"><span>Class</span><Select label="Add a class" kind="search" value="" placeholder="Choose a class" disabled={!editable} options={subjects.map(s => ({value: String(s.id), label: s.name}))} onchange={addClass} /></div>{/if}
      <label class="field">Note page<input type="search" placeholder="Find a page" bind:value={noteSearch} oninput={findNoteCards} /></label>
      <ul class="rows">{#each noteSearch.trim() ? notePages.slice(0, 20) : [] as page (page.id)}<li><button type="button" class="row" disabled={!editable} onclick={() => void addNoteCard(page)}>{page.title}</button></li>{/each}</ul>
    </SidePanel>
  {:else if panel === "links" && current}
    <SidePanel title="Mentions" onclose={closePanel}>
      {#if autoError}<p class="problem" role="alert">{autoError}</p>{/if}
      {#if autoBusy && !autoView}<p class="muted">Looking for mentions…</p>
      {:else if autoView && !autoView.suggestions.length}<p class="muted">Nothing mentions these topics yet.</p>{/if}
      {#each autoView?.suggestions ?? [] as s (s.node_id)}
        {@const fresh = s.references.some((r) => !r.linked)}
        <section class="mention">
          <div class="mention-head"><button type="button" class="row" onclick={() => focusNode(s.node_id)}>{s.label}</button>{#if fresh}<button type="button" class="button" disabled={!editable || dirty} onclick={() => void applyAutoLinks([s.node_id])}>Link</button>{/if}</div>
          {#each s.references as r (`${r.kind}:${r.id}`)}
            <a href={`#${isNoteKind(r.view) ? itemKey({ kind: r.view, id: Number(r.id) }) : r.kind === "study_subject" ? "settings/advanced" : r.view}`} onclick={leaveFor}><span>{r.title}</span><small>{REF_KINDS[r.kind] ?? r.kind}{r.linked ? ", linked" : ""}</small></a>
          {/each}
          {#if s.truncated}<small>More not shown</small>{/if}
        </section>
      {/each}
      {#snippet footer()}
        <button type="button" class="button lead" onclick={() => void loadAutoLinks()} disabled={autoBusy}>{autoBusy ? "Looking…" : "Look again"}</button>
        <button type="button" class="button primary" onclick={() => void applyAutoLinks(autoPending)} disabled={!editable || dirty || !autoPending.length}>Link all</button>
      {/snippet}
    </SidePanel>
  {:else if panel === "jobs" && current?.mode === "jobs" && canImportJobs}
    <SidePanel title="Tracked jobs" onclose={closePanel}>
      <form class="find" onsubmit={(e) => { e.preventDefault(); void findJobs(); }}><input type="search" aria-label="Search title or company" placeholder="Title or company" bind:value={jobSearch} maxlength="200" /></form>
      <div>
        {#each jobs as job (job.id)}
          <label class="check"><input type="checkbox" checked={jobIds.includes(job.id)} disabled={busy || (!jobIds.includes(job.id) && jobIds.length >= 50)} onchange={(e) => { jobIds = e.currentTarget.checked ? [...jobIds, job.id] : jobIds.filter((id) => id !== job.id); }} /><span>{job.title}<small>{job.company}</small></span></label>
        {:else}{#if !busy}<p class="muted">No jobs found.</p>{/if}{/each}
      </div>
      {#if moreJobs || jobOffset}
        <div class="pages">
          <button type="button" class="button" onclick={() => findJobs(Math.max(0, jobOffset - 50))} disabled={busy || jobOffset === 0}>Previous</button>
          <button type="button" class="button" onclick={() => findJobs(jobOffset + 50)} disabled={busy || !moreJobs}>Next</button>
        </div>
      {/if}
      {#snippet footer()}<button type="button" class="button primary" onclick={importJobs} disabled={!editable || dirty || !jobIds.length}>Import {jobIds.length || ""}</button>{/snippet}
    </SidePanel>
  {:else if panel === "ai" && current}
    <SidePanel title="Ask about this map" closeLabel="Close map feedback" onclose={closePanel}>
      <MindMapFeedback title={current.title} {demo}
        graph={{
          nodes: current.graph.nodes.map(n => ({id: n.id, label: name(n), notes: n.notes})),
          edges: current.graph.edges.map(e => ({from: e.from, to: e.to, label: e.label})),
        }} />
    </SidePanel>
  {/if}
</section>

<style>
  .schema {
    position: relative;
    display: flex;
    min-width: 0;
    height: 100%;
    min-height: 0;
    color: var(--ink);
  }
  .main {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  .notice {
    max-width: none;
    display: flex;
    align-items: center;
    flex: none;
    gap: 8px;
    margin: 0;
    padding: 8px 12px 8px var(--page-x);
    border-bottom: 1px solid var(--hairline);
    overflow-wrap: anywhere;
  }
  .notice span {
    flex: 1;
  }
  .empty {
    display: grid;
    flex: 1;
    place-items: center;
  }

  /* ── The canvas ── */
  .canvas {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  .stage {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    touch-action: none;
    user-select: none;
    cursor: grab;
  }
  .stage.ink-mode {
    cursor: crosshair;
  }

  /* Topics: soft, each in its branch's colour; the ones with no parent are larger and fuller. */
  .graph-node {
    cursor: move;
    outline: none;
  }
  .box {
    rx: min(12px, var(--r-card));
    fill: color-mix(in srgb, var(--b) 17%, var(--solid-panel));
    stroke: transparent;
    stroke-width: 2;
    transition: fill var(--motion-ms, 140ms) ease;
  }
  .graph-node:hover .box {
    fill: color-mix(in srgb, var(--b) 26%, var(--solid-panel));
  }
  .graph-node:is(.selected, :focus-visible) .box {
    stroke: var(--b);
  }
  .label {
    fill: var(--ink);
    font: 500 13.5px var(--font-ui);
    pointer-events: none;
  }
  .root .box {
    rx: min(15px, var(--r-card));
    fill: color-mix(in srgb, var(--b) 38%, var(--solid-panel));
  }
  .root:hover .box {
    fill: color-mix(in srgb, var(--b) 46%, var(--solid-panel));
  }
  .root .label {
    font: 650 15px var(--font-ui);
  }
  .naming :is(.box, .label, .fold) {
    visibility: hidden;
  }
  .fold {
    fill: var(--muted);
    font: 500 11px var(--font-ui);
    pointer-events: none;
  }
  .graph-node.drop-target .box {
    stroke: var(--accent);
    stroke-width: 2.5;
  }
  .graph-node.dragging {
    opacity: 0.85;
    cursor: grabbing;
  }
  .graph-node.detaching .box {
    stroke: var(--accent);
    stroke-dasharray: 5 4;
  }
  .snap-preview {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.6;
    stroke-dasharray: 6 5;
    pointer-events: none;
  }
  .drag-ghost {
    pointer-events: none;
    opacity: 0.7;
  }
  .marquee,
  .lasso {
    fill: color-mix(in srgb, var(--accent) 10%, transparent);
    stroke: var(--accent);
    stroke-width: 1;
    stroke-dasharray: 4 3;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
  }
  /* Ink is a filled outline, as wide as the pen pressed; it never takes the pointer from a topic. */
  .ink {
    fill: var(--ink);
    opacity: 0.88;
    pointer-events: none;
  }
  /* Fresh ink settles into a soft grey over a minute (ink/fresh.ts), in steps too small to see. */
  .ink .settles { opacity: 0.6; }
  .ink .fresh { animation: settles 60s steps(40, end) backwards; }
  @keyframes settles { from { opacity: 1; } }
  /* Far out a line keeps a width that can be seen. */
  .far .ink {
    stroke: var(--ink);
    stroke-width: 0.7;
  }
  .far .ink path {
    vector-effect: non-scaling-stroke;
  }
  .wet {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    color: var(--ink);
    opacity: 0.88;
    pointer-events: none;
  }
  .edge {
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.4;
    pointer-events: none;
  }
  .edge.cross {
    stroke-dasharray: 5 5;
  }
  .edge.branch {
    stroke: color-mix(in srgb, var(--b) 55%, transparent);
  }
  .edge.active {
    stroke: var(--accent);
    stroke-width: 2.4;
  }
  .edge-hit {
    fill: none;
    stroke: transparent;
    stroke-width: 14;
    pointer-events: stroke;
    cursor: pointer;
  }
  .edge-label {
    fill: var(--muted);
    font: 500 11px var(--font-ui);
    paint-order: stroke;
    stroke: var(--solid-panel);
    stroke-width: 5px;
    cursor: pointer;
  }
  .edge-label.active {
    fill: var(--accent);
  }
  :global(:root:root body) .inline-label {
    width: 100%;
    height: 100%;
    padding: 0 12px;
    border: 1.5px solid var(--accent);
    border-radius: min(12px, var(--r-card));
    outline: none;
    background: var(--solid-panel);
    font: 500 13.5px var(--font-ui);
  }
  /* The map's name stands on the canvas, quiet until it is edited. */
  :global(:root:root body) .map-name {
    position: absolute;
    top: 14px;
    left: 14px;
    z-index: 2;
    width: min(420px, calc(100% - 28px));
    height: 36px;
    padding: 0 10px;
    border-color: transparent;
    background: none;
    font: 650 20px / 1.3 var(--font-ui);
    letter-spacing: -0.01em;
    text-overflow: ellipsis;
  }
  :global(:root:root body) .map-name:is(:hover, :focus) {
    background: color-mix(in srgb, var(--ink) 5%, var(--solid-panel));
  }

  /* ── What floats over it: one hairlined sheet each ── */
  .floating {
    position: absolute;
    z-index: 2;
    border: 1px solid var(--hairline);
    border-radius: var(--r-menu);
    background: var(--solid-panel);
  }
  .top {
    top: 12px;
    left: 50%;
    display: flex;
    gap: 2px;
    margin: 0;
    padding: 4px;
    transform: translateX(-50%);
    white-space: nowrap;
  }
  p.top {
    padding: 8px 14px;
    color: var(--muted);
    pointer-events: none;
  }
  .tool {
    height: var(--control-h);
    padding: 0 11px;
    border-radius: var(--r-item);
    background: none;
    color: var(--muted);
    font: 500 var(--fs-control) / 1 var(--font-ui);
  }
  .tool:hover:not(:disabled) {
    background: var(--wash);
    color: var(--ink);
  }
  .topic {
    top: 12px;
    right: 12px;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    width: 264px;
    max-height: calc(100% - 84px);
    padding: 10px;
    overflow: auto;
    animation: topic-in var(--motion-ms, 140ms) var(--motion-ease, ease);
  }
  .topic.left {
    right: auto;
    left: 12px;
    top: 58px;
  }
  @keyframes topic-in {
    from {
      opacity: 0;
    }
  }
  .topic-head {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .topic-head b {
    flex: 1;
    padding-left: 4px;
    font-weight: 600;
  }
  /* Outranks the shared field: the name reads as the panel's title until it is edited. */
  :global(:root:root body) .topic-head .name {
    flex: 1;
    min-width: 0;
    padding: 0 6px;
    border-color: transparent;
    background: none;
    font-weight: 600;
    text-overflow: ellipsis;
  }
  :global(:root:root body) .topic-head .name:is(:hover, :focus) {
    border-color: var(--hairline);
  }
  .topic textarea {
    width: 100%;
    resize: vertical;
  }
  .topic .field {
    display: grid;
    gap: 5px;
    min-width: 0;
    color: var(--muted);
    font: 500 var(--fs-label) / 1.3 var(--font-ui);
  }
  .topic .field :global(:is(input, .select-trigger)) {
    width: 100%;
    font-weight: 400;
  }
  .link {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
    align-items: center;
    gap: 6px;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .link span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .link input {
    min-width: 0;
  }
  .swatches {
    display: flex;
    align-items: center;
    gap: 0;
  }
  /* A square of colour in a target large enough to press. */
  .swatch {
    position: relative;
    flex: none;
    width: 24px;
    height: 30px;
    padding: 0;
    background: none;
  }
  .swatch::before {
    content: "";
    position: absolute;
    inset: 9px 6px;
    border-radius: min(3px, var(--r-panel));
    background: var(--dot);
  }
  .swatch.auto::before {
    border: 1px solid var(--muted);
    background: none;
  }
  .swatch:is(:hover, [aria-pressed="true"])::before {
    outline: 1px solid var(--ink);
    outline-offset: 2px;
  }
  .branch {
    height: var(--control-h);
    margin-left: auto;
    padding: 0 8px;
    border-radius: var(--r-item);
    background: none;
    color: var(--muted);
    font: 500 var(--fs-label) / 1 var(--font-ui);
    white-space: nowrap;
  }
  .branch:is(:hover, [aria-pressed="true"]) {
    background: var(--wash);
    color: var(--ink);
  }

  /* ── The right panel's lists ── */
  .rows {
    margin: 0 -8px;
    padding: 0;
    list-style: none;
  }
  .rows .muted {
    padding: 6px 8px;
  }
  .row {
    display: block;
    width: 100%;
    min-height: var(--control-h);
    padding: 5px 8px 5px calc(8px + var(--depth, 0) * 14px);
    border-radius: var(--r-item);
    background: none;
    color: var(--ink);
    font: 400 var(--fs-control) / 1.4 var(--font-ui);
    text-align: left;
    overflow-wrap: anywhere;
  }
  .row:is(:hover, [aria-current="true"]) {
    background: var(--wash);
  }
  .mention {
    display: grid;
    gap: 2px;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--hairline);
  }
  .mention:last-of-type {
    border-bottom: 0;
  }
  .mention-head {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: -8px;
  }
  .mention-head .row {
    flex: 1;
    font-weight: 600;
  }
  .mention a {
    display: grid;
    padding: 4px 0;
    color: var(--ink);
    text-decoration: none;
    overflow-wrap: anywhere;
  }
  .mention a:hover span {
    color: var(--accent);
  }
  small {
    display: block;
    color: var(--muted);
    font-size: var(--fs-label);
  }
  .pages {
    display: flex;
    gap: 8px;
  }
  .find input {
    width: 100%;
  }
  p.muted,
  .warn,
  .field p {
    margin: 0;
  }
  .warn {
    color: var(--warning);
  }
  @media (max-width: 760px) {
    .notice {
      flex-wrap: wrap;
      padding-left: 14px;
    }
    .topic,
    .topic.left {
      right: 8px;
      left: 8px;
      top: 56px;
      width: auto;
      max-height: 42%;
    }
    .topic.low {
      top: auto;
      bottom: 62px;
    }
  }
</style>
