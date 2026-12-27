<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import CanvasColorMenu from "./CanvasColorMenu.svelte";
  import EmptyState from "./EmptyState.svelte";
  import PageActions from "./PageActions.svelte";
  import { awaitImport, base64 } from "./notes/importFile";
  import { editedAt, shownTitle, type KindProps, type Notebook, type PageSummary } from "./notes/place";
  import { api, apiFetch, apiObjectUrl, followApiLink, type TaskRecord } from "./api";
  import AIReview from "./AIReview.svelte";
  import { activeModules } from "./modules.svelte";
  import NoteReferences from "./NoteReferences.svelte";
  import NoteOutline, { type BlocksResult } from "./NoteOutline.svelte";
  import { BLOCK_DRAG_TYPE, pageQuery } from "./BlockEditor.svelte";
  import BlockHistory from "./BlockHistory.svelte";
  import SchemaMaps from "./SchemaMaps.svelte";
  import CanvasPill from "./CanvasPill.svelte";
  import Icon from "./Icon.svelte";
  import Select from "./ui/Select.svelte";
  import OverflowMenu, { type OverflowItem } from "./ui/OverflowMenu.svelte";
  import ClassPicker from "./ClassPicker.svelte";
  import { FULLSCREEN_ATTRIBUTE, PANEL_ATTRIBUTE, PANEL_FULLSCREEN_EVENT, togglePanelFullscreen } from "./panelFullscreen";
  import EditDrawer from "./ui/EditDrawer.svelte";
  import { usePageMenu, useWorkspaceContext, type SaveStatus } from "./workspaceContext.svelte";
  import { onBlockChange } from "./live";
  import { followMirrors, mirrors } from "./mirrorStore.svelte";
  import { buildStore, setPreferences } from "./build.svelte";
  import type { OutlineBlock } from "./BlockEditor.svelte";
  import { useFocus } from "./rika/focus.svelte";
  const pane = useWorkspaceContext();
  /** A page is written (Write), drawn (Canvas) or mapped in the one mind-map editor (Map). */
  type NoteMode = "text" | "canvas" | "map";
  let noteMode = $state<NoteMode>("text");
  let outlineText = $state(""), blockReferences = $state<Record<string,string>>({}), citationCounts = $state<Record<string,number>>({});
  /** The block editor's text-flow blocks in reading order (find and the word count read them). */
  let outlineBlocks = $state.raw<OutlineBlock[]>([]);
  let historyOpen = $state(false);
  /** The Mirror pane beside the writing view: the browser tab the rika! extension mirrors. */
  let mirrorOpen = $state(false);
  let focusBlock = $state("");
  let originals = $state<{id:number;name:string}[]>([]);
  async function openBlock(id:number,bid="") {
    focusBlock="";await openPage(id);
    if(!pane.active||pageId!==id||!(await setMode("text")))return;
    // The block editor reveals the block, opening any collapsed parents.
    focusBlock=bid;
  }
  async function refreshReferences() {
    if(!pane.active||!pageId||document.hidden)return;
    const id=pageId;
    try { const result=await api<BlocksResult>(`/notes/pages/${id}/blocks`);if(id!==pageId)return;blockReferences=result.references;citationCounts=result.citation_counts;outlineText=result.blocks.map(block=>block.text).join("\n");
      if(!dirty&&!saving&&result.revision!==pageRevision)await refreshPage(id);
    } catch { /* Save errors are shown by the writing pipeline, not background refresh. */ }
  }
  // Another window changed this page: take its title and canvas without disturbing the block editor.
  async function refreshPage(id:number) {
    const page=await api<Page>(`/notes/pages/${id}`);
    if(id!==pageId||dirty||saving||gesture)return;
    title=page.title;doc=kept=page.document;pageRevision=page.revision;
    selected=selected.filter(element=>doc.elements.some(e=>e.id===element));
  }
  // The block editor's own transactions move the page revision this view saves against.
  function editorRevision(from:number,to:number,own:boolean) {
    if(own&&pageRevision===from)pageRevision=to;
  }
  async function openLinkedPage(pageBlock:string) {
    try{const found=await api<{root:{type:string;properties:{number?:number}}}>(`/blocks/page?${pageQuery({page:pageBlock})}`);
      if(found.root.type==="page"&&found.root.properties.number)await openPage(found.root.properties.number);}
    catch(cause){error=(cause as Error).message;}
  }
  async function createSubpage(): Promise<{page:string;title:string}|null> {
    const page=await api<Page>("/notes/pages",{notebook_id:notebookId,title:"Untitled page"});
    const state=await api<{page_id:string;root:{text:string}}>(`/blocks/page?${pageQuery({type:"page",number:page.id})}`);
    onchanged();
    return {page:state.page_id,title:state.root.text};
  }
  /** Blocks dragged onto another page's row in the list go to its end. */
  export async function dropBlocks(target:number,ids:string[]) {
    if(target===pageId||!noteOutline)return;
    try{if(await noteOutline.moveToPage(ids,{type:"page",number:target}))operationStatus=`Moved ${ids.length===1?"a block":`${ids.length} blocks`} to “${shownTitle(pages.find(page=>page.id===target)?.title??"the page")}”`;}
    catch(cause){error=(cause as Error).message;}
  }
  /** Map mode's embedded mind-map editor and the save state it reports (merged into the tab dot). */
  let mapEditor = $state<{flush: () => Promise<boolean>; discard: () => void; hasUnsavedChanges: () => boolean}>();
  let mapStatus = $state<SaveStatus | null>(null);
  let connectionsOpen = $state(false);
  let pageFind = $state(""), findOpen = $state(false), findFrom = "";
  /** Write: Enter jumps to the next block containing the find text. Canvas: the text outline filters by it. */
  function findNext() {
    const needle = pageFind.trim().toLocaleLowerCase();
    if (!needle) return;
    if (noteMode !== "text") { outline = true; return; }
    const matches = outlineBlocks.filter(block => block.text.toLocaleLowerCase().includes(needle));
    if (!matches.length) return;
    const next = matches[(matches.findIndex(block => block.id === findFrom) + 1) % matches.length];
    findFrom = next.id;
    focusBlock = "";
    void revealBlock(next.id);
  }
  async function resolveLink(value:string) {
    if(!value.trim() || !(await beforeSwitch()))return;
    try { const page=await api<Page>("/notes/resolve",{title:value.trim(),...(notebookId?{notebook_id:notebookId}:{})});await openPage(page.id,false,true); }
    catch(cause){error=(cause as Error).message;}
  }
  function linkMention(value:string) {
    const next=clone(doc); let changed=false;
    for(const element of next.elements)if(element.text&&!element.text.includes(`[[${value}]]`)){
      const escaped=value.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
      const pattern=new RegExp(`(^|[^\\p{L}\\p{N}_])(${escaped})(?=$|[^\\p{L}\\p{N}_])`,"iu");
      if(pattern.test(element.text)){element.text=element.text.replace(pattern,"$1[[$2]]");changed=true;}
    }
    if(changed)commit(next);
  }
  function wikiQuery(text:string) { return /\[\[([^\]]*)$/.exec(text)?.[1] ?? null; }
  function setTag(id:string,tag:string) {
    const next=clone(doc),element=next.elements.find(e=>e.id===id);
    if(!element)return;
    element.tags=tag ? [tag as "todo"|"important"|"question"|"definition"] : [];
    commit(next);
  }
  // A pane that becomes active again catches up on changes it skipped while inactive.
  $effect(() => {
    if (pane.active) untrack(() => void refreshReferences());
  });
  import {
    bounds,
    CANVAS_INK,
    clone,
    downloadBlob,
    editable,
    cutStroke,
    emptyDocument,
    expandGroups,
    exportSVG,
    finishStroke,
    fit,
    hit,
    hitTop,
    inkColor,
    inkElement,
    isStroke,
    lassoSelection,
    noteTabSwipe,
    noteTabEdge,
    pagePainter,
    paperPattern,
    pointsOf,
    removeElements,
    resizeElement,
    svgPNG,
    uid,
    world,
    zoomAt,
    type Bounds,
    type CanvasDocument,
    type CanvasElement,
    type ElementKind,
    type Point,
    type Viewport,
  } from "./notesCanvas";
  import { strikes } from "./ink/cut";
  import { PenNear, pressOf, pressureOf, samplesOf } from "./ink/press";
  import { along, edgeAt, type Ruler } from "./ink/ruler";
  import RulerEdge from "./ink/Ruler.svelte";
  import ToolMenu from "./ink/ToolMenu.svelte";
  import { Scene, onPixels } from "./ink/scene";
  import { Writing } from "./ink/writing";
  import NibMenu from "./ink/NibMenu.svelte";
  import { chosen } from "./ink/chosen.svelte";
  let {
    open, fresh = false, onopened, onchanged,
    revision = 0, demo = false, notebook = 0, pages = [], notebooks = [], allowAi = false,
  }: KindProps & {
    revision?: number;
    demo?: boolean;
    /** Where a new page goes; 0: a new notebook. */
    notebook?: number;
    pages?: PageSummary[];
    notebooks?: Notebook[];
    /** Whether AI may read what is selected on a canvas. */
    allowAi?: boolean;
  } = $props();
  type Page = {
    id: number;
    notebook_id: number;
    title: string;
    revision: number;
    viewport_revision: number;
    updated_at?: string;
    document: CanvasDocument;
    viewport: Viewport;
    subject_id: number | null;
  };
  /** The open page's class (study subject). */
  let pageSubject = $state<number | null>(null);
  async function choosePageClass(next: number | null) {
    const page = pageId, before = pageRevision;
    try {
      const saved = await api<Page>(`/notes/pages/${page}/organize`, { subject_id: next });
      if (pageId === page) {
        pageSubject = saved.subject_id;
        editorRevision(before, saved.revision, true);
      }
      onchanged();
    } catch (cause) { error = (cause as Error).message; }
  }
  type Tool = ElementKind | "select" | "lasso" | "pan" | "eraser" | "space";
  type Gesture = {
    mode:
      | "draw"
      | "move"
      | "resize"
      | "rect-select"
      | "lasso"
      | "erase"
      | "space"
      | "pan"
      | "pinch";
    pointer: number;
    start: Point;
    last: Point;
    before: CanvasDocument;
    view: Viewport;
    selected: string[];
    box?: Bounds;
    id?: string;
    distance?: number;
    centroid?: Point;
  };
  type TouchPair = {
    starts: [Point, Point]; ids: [number, number]; started: number; eligible: boolean; scaleDriftSince: number | null;
  };
  let touchPair: TouchPair | null = null;
  const touchPointers = new Set<number>(), consumedPointers = new Set<number>();
  /** A pen that came down on the narrow edge that turns the page; two taps there do, anything else is ink like everywhere. */
  type EdgeTap = {side: -1 | 1; y: number; time: number; before: CanvasDocument};
  let edgeTap: EdgeTap | null = null, lastEdgeTap: EdgeTap | null = null;
  let tabSwitchPending = false;
  let chromeShown = $state(false);
  let revealTimer: ReturnType<typeof setTimeout> | undefined;
  let heading = $state<HTMLElement>();
  /** Immersive canvas: the page's controls are a strip that slides in from the top edge and hides again. */
  function revealChrome() {
    if (!immersive) return;
    chromeShown = true;
    clearTimeout(revealTimer);
    revealTimer = setTimeout(hideChrome, 2800);
  }
  function hideChrome() {
    clearTimeout(revealTimer);
    // Kept while the pointer or the keyboard is on it, or one of its menus is open.
    if (heading?.matches(":hover, :focus-within")) { revealTimer = setTimeout(hideChrome, 1200); return; }
    chromeShown = false;
  }
  function finishActiveGesture() {
    for (const id of [...pointers.keys()]) finishPointer(id);
  }
  function resetNavigationContacts() {
    for (const id of consumedPointers) if (canvas?.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    consumedPointers.clear(); edgeTap=lastEdgeTap=null;
    chromeShown=false; clearTimeout(revealTimer);
  }
  /** The notebook's pages in library order: what a fullscreen swipe or edge tap steps through. */
  const notebookPages = () => pages.filter(page => page.notebook_id === notebookId);
  async function switchNotePage(direction: -1 | 1) {
    if (!pane.active || tabSwitchPending) return;
    const siblings = notebookPages(), index = siblings.findIndex(page => page.id === pageId), next = siblings[index + direction]?.id;
    if (index < 0 || !next) return;
    tabSwitchPending = true;
    try {
      if (await beforeSwitch()) await openPage(next,false,true);
      revealChrome();
    } finally { tabSwitchPending = false; }
  }
  const PAGE_MODES = [{ value: "text", label: "Write" }, { value: "canvas", label: "Canvas" }, { value: "map", label: "Map" }];
  /** Switches the page mode; leaving Map first saves the map, and stays if it cannot. */
  async function setMode(mode: NoteMode): Promise<boolean> {
    if (mode === noteMode) return true;
    if (noteMode === "map" && mapEditor && !(await mapEditor.flush())) {
      error ||= "The map could not save. Retry before leaving Map.";
      return false;
    }
    finishActiveGesture();
    noteMode = mode;
    if (mode !== "map") mapStatus = null;
    return true;
  }
  let fullscreenPending = false;
  let fullscreenLayout: {
    x: number; y: number; focus: HTMLElement | null;
    scroll: { element: HTMLElement; top: number; left: number }[];
  } | null = null;
  /**
   * Canvas fullscreen: the workspace in native fullscreen, or (where the host refuses it, as
   * WebKitGTK may) the CSS panel fullscreen. `panelFull` is the panel fullscreen (Ctrl+F, ⤡).
   * Either one makes the canvas immersive: it fills the window and the header becomes a strip.
   */
  let fullscreen = $state(false), fallbackFullscreen = false, panelFull = $state(false);
  let workspace = $state<HTMLElement>();
  /** The page's headings beside it: shown where there is room until the ⋯ menu says otherwise. */
  let mainWidth = $state(0), outlineOff = $state(false);
  try { outlineOff = localStorage.getItem("kitty.notes.outline") === "closed"; } catch { /* Shown. */ }
  function toggleOutline() {
    outlineOff = !outlineOff;
    try { localStorage.setItem("kitty.notes.outline", outlineOff ? "closed" : "open"); } catch { /* It still toggles. */ }
  }
  let titleField = $state<HTMLTextAreaElement>();
  let noteOutline = $state<ReturnType<typeof NoteOutline>>();
  /** Reveals a block in the editor (opening collapsed parents) even when it is already the focus target. */
  async function revealBlock(id: string) { focusBlock = ""; await tick(); focusBlock = id; }
  let layersOpen = $state(false);
  let notebookId = $state(0),
    pageId = $state(0),
    pageRevision = $state(1),
    viewRevision = $state(1),
    title = $state(""),
    pageUpdated = $state("");
  const immersive = $derived(!!pageId && noteMode === "canvas" && (fullscreen || panelFull));
  // Entering immersive hands the keyboard to the canvas, so the header strip can slide away.
  $effect(() => {
    if (immersive) untrack(() => { if (!workspace?.querySelector(".canvas-side")?.contains(document.activeElement)) canvas?.focus({ preventScroll: true }); });
  });
  useFocus(() => pageId ? { kind: "note_page", id: pageId, title: shownTitle(title.trim()) || "Untitled",
    detail: notebooks.find((book) => book.id === notebookId)?.title || undefined } : null);
  // Never changed in place: what is another object is what changed, and only that is drawn and saved again.
  let doc = $state.raw<CanvasDocument>(emptyDocument()),
    view = $state.raw<Viewport>({ x: 0, y: 0, zoom: 1 });
  let tool = $state<Tool>("pen"),
    color = $state(CANVAS_INK),
    fillColor = $state("#fff2a8"),
    lineWidth = $state(3),
    fontSize = $state(20),
    layerId = $state("default");
  let selected = $state<string[]>([]),
    outline = $state(false),
    overlay = $state.raw<Point[]>([]);
  let loading = $state(false),
    error = $state(""),
    saveStatus = $state("Saved locally"),
    viewError = $state(""),
    busy = $state(false),
    dirty = $state(false),
    viewDirty = $state(false),
    blocked = $state(false);
  /** The tab's status dot carries the save state; the page and its map merge, failed > unsaved > saved. */
  const SAVE_RANK = { failed: 2, unsaved: 1, saved: 0 } as const;
  $effect(() => {
    const page: SaveStatus = blocked ? { state: "failed", detail: saveStatus } : dirty || viewDirty ? { state: "unsaved", detail: "Unsaved changes · Ctrl S saves" } : { state: "saved" };
    const map = noteMode === "map" ? mapStatus : null;
    pane.setStatus(map && SAVE_RANK[map.state as keyof typeof SAVE_RANK] > SAVE_RANK[page.state as keyof typeof SAVE_RANK] ? map : page);
    return () => pane.setStatus(null);
  });
  export function hasUnsavedChanges(): boolean {
    return dirty || viewDirty || Boolean(saving) || Boolean(viewSaving) || blocked || Boolean(viewError) ||
      gesture !== null || Boolean(mapEditor?.hasUnsavedChanges()) || Boolean(noteOutline?.pending());
  }
  export function isCanvasFullscreen(): boolean {
    return fullscreen;
  }
  export const create = (): Promise<void> => createPage();
  let undoStack = $state.raw<CanvasDocument[]>([]),
    redoStack = $state.raw<CanvasDocument[]>([]),
    canvas = $state<HTMLCanvasElement>(),
    wetCanvas = $state<HTMLCanvasElement>(),
    stage = $state<HTMLDivElement>(),
    width = $state(900),
    height = $state(600),
    imageEpoch = $state(0);
  /** The stroke under the pen, on the canvas over the page; it joins the document when the pen lifts. */
  let live: Writing | null = null;
  /** Something was picked when it began: a tap only lets go of that. */
  let letsGo = false;
  /** What was copied from a canvas of this tab, and how often it was put down again. */
  let copied = $state.raw<{ elements: CanvasElement[]; times: number } | null>(null);
  /** The ruler on the screen, while it is out. */
  let ruler = $state.raw<Ruler | null>(null);
  /** The nib or the eraser under a hovering pen, at its size (screen px). */
  let hover = $state.raw<{ x: number; y: number; size: number; eraser: boolean } | null>(null);
  let summary = $state(""),
    summarySelection = $state("");
  let newLayer = $state(""),
    operationStatus = $state("");
  let gesture: Gesture | null = null,
    space = false,
    contentGeneration = 0,
    viewGeneration = 0,
    saveTimer: ReturnType<typeof setTimeout> | undefined,
    viewTimer: ReturnType<typeof setTimeout> | undefined;
  let saving: Promise<void> | null = null,
    viewSaving: Promise<void> | null = null;
  // The page is the theme's flat void colour; syncColors follows theme switches.
  let ink = $state(CANVAS_INK), paper = $state(getComputedStyle(document.documentElement).getPropertyValue("--solid-void").trim()), accent = $state("");
  const images = new Map<string, HTMLImageElement>(),
    pointers = new Map<number, Point>();
  // Pen mode is the build's `ui.notes.pen_only`.
  const penOnly = $derived(buildStore.build.ui.notes.pen_only);
  let penActive: number | null = null;
  const pen = new PenNear();
  const activeNotebook = $derived(notebooks.find((n) => n.id === notebookId));
  const selectedElements = $derived(
    doc.elements.filter((e) => selected.includes(e.id)),
  );
  const selectedText = $derived(
    selectedElements
      .filter((e) => e.kind === "text" || e.kind === "sticky")
      .map((e) => e.text ?? "")
      .filter(Boolean)
      .join("\n\n"),
  );
  const textElements = $derived(
    doc.elements.filter((e) => e.kind === "text" || e.kind === "sticky"),
  );
  const tools: { id: Tool; label: string; key: string }[] = [
    { id: "select", label: "Select", key: "V" },
    { id: "lasso", label: "Lasso", key: "L" },
    { id: "pan", label: "Pan", key: "H" },
    { id: "pen", label: "Pen", key: "P" },
    { id: "highlighter", label: "Highlight", key: "B" },
    { id: "eraser", label: "Eraser", key: "E" },
    { id: "text", label: "Text", key: "T" },
    { id: "sticky", label: "Sticky", key: "N" },
    { id: "rect", label: "Rectangle", key: "R" },
    { id: "ellipse", label: "Ellipse", key: "O" },
    { id: "line", label: "Line", key: "I" },
    { id: "arrow", label: "Arrow", key: "A" },
    { id: "connector", label: "Connect", key: "C" },
    { id: "space", label: "Insert space", key: "S" },
  ];
  // One tool bar (CanvasPill) at the bottom of the canvas; the rest sit in its ⋯.
  const PILL_TOOLS: Tool[] = ["select", "pen", "highlighter", "eraser", "text", "sticky"];
  const pillTools = tools.filter(item => PILL_TOOLS.includes(item.id));
  const moreTools = tools.filter(item => !PILL_TOOLS.includes(item.id));
  /** Each kind of tool keeps its own size: a fine pen, a broad marker, a roomy eraser. */
  type SizeKind = "pen" | "highlighter" | "eraser";
  const sizeKind = (id: Tool): SizeKind => (id === "highlighter" || id === "eraser" ? id : "pen");
  const STROKE_SIZES: Record<SizeKind, number[]> = { pen: [2, 4, 8], highlighter: [10, 16, 24], eraser: [6, 12, 24] };
  const toolSizes: Record<SizeKind, number> = { pen: 3, highlighter: 16, eraser: 12 };
  const PAPERS = ["blank", "lined", "grid", "dotted", "cornell"].map(value => ({ value, label: value[0].toUpperCase() + value.slice(1) }));
  const TAGS = [
    { value: "", label: "No tag" }, { value: "todo", label: "To-do" }, { value: "important", label: "Important" },
    { value: "question", label: "Question" }, { value: "definition", label: "Definition" },
  ];
  function chooseTool(id: Tool) {
    finishActiveGesture();
    toolSizes[sizeKind(tool)] = lineWidth;
    tool = id;
    lineWidth = toolSizes[sizeKind(id)];
  }
  function moveSelectionToLayer(next: string) {
    if (doc.layers.find((l) => l.id === next)?.locked) {
      error = "Target layer is locked.";
      return;
    }
    layerId = next;
    commit({
      ...doc,
      elements: doc.elements.map((v) => selected.includes(v.id) && editable(v, doc) ? { ...v, layer: next } : v),
    });
  }

  function recoveryKey(id = pageId) {
    return `kitty.notes.pending.${id}`;
  }
  /** The drawing as the server has it. */
  let kept: CanvasDocument = emptyDocument();
  /** What is not saved yet: every stroke writes this, so of a full page only what changed goes in. */
  function keepRecovery() {
    if (!pageId) return;
    const known = new Set(kept.elements), { elements, ...page } = doc;
    try {
      sessionStorage.setItem(
        recoveryKey(),
        JSON.stringify({ revision: pageRevision, title, page, order: elements.map((e) => e.id), changed: elements.filter((e) => !known.has(e)) }),
      );
    } catch {
      error =
        "Browser recovery storage is full. Save now or export before closing.";
    }
  }
  function remember(before: CanvasDocument) {
    undoStack = [...undoStack.slice(-199), before];
    redoStack = [];
  }
  function scheduleContent() {
    dirty = true;
    blocked = false;
    contentGeneration++;
    saveStatus = "Unsaved changes";
    keepRecovery();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void saveContent(), 650);
  }
  function resumeAutosave() {
    if (dirty && !blocked) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => void saveContent(), 650);
    }
    if (viewDirty && !viewError) {
      clearTimeout(viewTimer);
      viewTimer = setTimeout(() => void saveView(), 700);
    }
  }
  function commit(next: CanvasDocument, before = doc) {
    doc = next;
    remember(before);
    scheduleContent();
  }
  async function saveContent(): Promise<void> {
    if (saving) {
      await saving;
      if (dirty && !blocked) return saveContent();
      return;
    }
    if (!dirty || !pageId || gesture || blocked) return;
    const id = pageId,
      generation = contentGeneration,
      document = doc,
      pageTitle = title;
    saveStatus = "Saving locally…";
    saving = (async () => {
      try {
        // Title and canvas save over HTTP; the block editor's own transactions wait meanwhile.
        const write = async () => {
          const saved = await api<Page>(`/notes/pages/${id}`, { revision: pageRevision, title: pageTitle, document });
          if (pageId === id) pageRevision = saved.revision;
          return saved.revision;
        };
        await (noteOutline ? noteOutline.exclusive(write) : write());
        if (pageId !== id) return;
        kept = document;
        onchanged();
        pageUpdated = new Date().toISOString();
        if (generation === contentGeneration) {
          dirty = false;
          saveStatus = "Saved locally";
          try {
            sessionStorage.removeItem(recoveryKey(id));
          } catch {
            /* Recovery is best effort. */
          }
        } else {
          keepRecovery();
          saveStatus = "Unsaved changes";
        }
      } catch (cause) {
        if (pageId === id) {
          error = (cause as Error).message;
          blocked = true;
          saveStatus = "Save failed — local edits preserved; export or retry";
        }
      } finally {
        saving = null;
      }
    })();
    await saving;
    if (dirty && !blocked) await saveContent();
  }
  function scheduleView() {
    viewDirty = true;
    viewGeneration++;
    clearTimeout(viewTimer);
    viewTimer = setTimeout(() => void saveView(), 700);
  }
  async function saveView(): Promise<void> {
    if (viewSaving) {
      await viewSaving;
      if (viewDirty && !viewError) return saveView();
      return;
    }
    if (!viewDirty || !pageId || gesture || viewError) return;
    const id = pageId,
      generation = viewGeneration,
      viewport = clone(view),
      rev = viewRevision;
    viewSaving = (async () => {
      try {
        const result = await api<{ viewport_revision: number }>(
          `/notes/pages/${id}/viewport`,
          { revision: rev, viewport },
        );
        if (pageId === id) {
          viewRevision = result.viewport_revision;
          if (generation === viewGeneration) viewDirty = false;
        }
      } catch (cause) {
        viewError = (cause as Error).message;
      } finally {
        viewSaving = null;
      }
    })();
    await viewSaving;
    if (viewDirty && !viewError) await saveView();
  }
  /** The page that did not open last: it is not tried again as the newest one, only when it is asked for. */
  let refused = 0;
  /** The load under way. */
  let opening: Promise<void> = Promise.resolve();
  async function openPage(id: number, force = false, prepared = false) {
    if (!pane.active || (id === pageId && !force)) return;
    if (!prepared && id !== pageId && noteMode === "map" && mapEditor && !(await mapEditor.flush())) {
      error ||= "The map could not save. Retry before switching pages.";
      return;
    }
    if (loading) return;
    finishActiveGesture();
    await saveContent();
    await saveView();
    await noteOutline?.flush();
    if (dirty) { error ||= "Save or export these local edits before switching pages."; return; }
    opening = load(id);
    await opening;
  }
  async function load(id: number) {
    const asked = open;
    loading = true;
    error = "";
    try {
      const page = await api<Page>(`/notes/pages/${id}`);
      const blockData = await api<BlocksResult>(`/notes/pages/${id}/blocks`);
      // Another one was asked for meanwhile: that one opens next.
      if (open !== asked) return;
      refused = 0;
      if(page.revision!==blockData.revision)throw new Error("Page changed while opening; open it again to load one consistent revision.");
      outlineText=blockData.blocks.map(block=>block.text).join("\n");blockReferences=blockData.references;citationCounts=blockData.citation_counts;
      originals=[];
      void api<{originals:typeof originals}>(`/documents/originals?page_id=${id}`).then(result=>{if(pageId===id)originals=result.originals;}).catch(()=>{});
      pageId = page.id;
      pageSubject = page.subject_id ?? null;
      void api(`/notes/pages/${page.id}/organize`,{visited:true}).catch(()=>{});
      notebookId = page.notebook_id;
      title = page.title;
      pageUpdated = page.updated_at ?? "";
      pageRevision = page.revision;
      viewRevision = page.viewport_revision;
      doc = kept = page.document;
      view = page.viewport;
      layerId =
        doc.layers.find((l) => l.visible && !l.locked)?.id ?? doc.layers[0].id;
      selected = [];
      undoStack = [];
      redoStack = [];
      dirty = false;
      viewDirty = false;
      blocked = false;
      viewError = "";
      saveStatus = "Saved locally";
      summary = "";
      summarySelection = "";
      try {
        const raw = sessionStorage.getItem(recoveryKey(id));
        if (raw) {
          const pending = JSON.parse(raw);
          {
            const byId = new Map<string, CanvasElement>([...doc.elements, ...pending.changed].map((e) => [e.id, e]));
            doc = { ...pending.page, elements: pending.order.flatMap((id: string) => byId.get(id) ?? []) };
            title = pending.title;
            dirty = true;
            contentGeneration++;
            if (pending.revision !== pageRevision) {
              blocked = true;
              error =
                "Recovered edits are based on an older version. Export them before reloading; they will not overwrite the newer page.";
              saveStatus = "Recovered version conflict";
            } else {
              scheduleContent();
            }
          }
        }
      } catch {
        error =
          "Could not restore browser recovery data; the server copy is loaded.";
      }
    } catch (cause) {
      if (open !== asked) return;
      error = (cause as Error).message;
      refused = id;
    } finally {
      loading = false;
      if (open === asked) onopened(pageId || null, title);
    }
  }
  /** Saves what is pending, before another page or another kind takes this one's place. */
  export async function flush(): Promise<boolean> { return !pageId || loading || beforeSwitch(); }
  /** Lets go of what could not be saved: the page closes, so no part of it saves on its way out. */
  export async function discard(): Promise<void> {
    clearTimeout(saveTimer);
    clearTimeout(viewTimer);
    mapEditor?.discard();
    try { sessionStorage.removeItem(recoveryKey()); } catch { /* Recovery is best effort. */ }
    dirty = false;
    viewDirty = false;
    blocked = false;
    viewError = "";
    error = "";
    pageId = 0;
    await tick();
  }
  async function beforeSwitch() {
    if (!pane.active || loading || busy) return false;
    if (noteMode === "map" && mapEditor && !(await mapEditor.flush())) {
      error ||= "The map could not save. Retry before switching pages.";
      return false;
    }
    finishActiveGesture();
    await saveContent();
    await saveView();
    await noteOutline?.flush();
    if (dirty) error ||= "These edits could not save. Retry or export before switching pages.";
    else if (noteOutline?.pending()) error ||= "Block edits are still being saved. Try again in a moment.";
    return pane.active && !dirty && !noteOutline?.pending();
  }
  function finishFullscreenLayout() {
    resetNavigationContacts();
    if (gesture) {
      for (const id of [...pointers.keys()]) finishPointer(id);
    }
    fullscreen = false;
    const layout = fullscreenLayout;
    fullscreenLayout = null;
    if (!layout) return;
    requestAnimationFrame(() => {
      if (!pane.active) return;
      if (layout.focus?.isConnected) layout.focus.focus({ preventScroll: true });
      for (const { element, top, left } of layout.scroll) {
        element.scrollTop = top;
        element.scrollLeft = left;
      }
      window.scrollTo(layout.x, layout.y);
    });
  }
  /** Native fullscreen of the workspace; false where the host refuses it (WebKitGTK may) or never answers. */
  async function requestNativeFullscreen(element: HTMLElement): Promise<boolean> {
    if (!element.requestFullscreen || document.fullscreenEnabled === false) return false;
    try {
      await Promise.race([element.requestFullscreen(), new Promise((_, reject) => setTimeout(() => reject(new Error("no answer")), 1000))]);
    } catch {
      return false;
    }
    return document.fullscreenElement === element;
  }
  async function toggleFullscreen() {
    if (!pane.active || fullscreenPending) return;
    if (!fullscreen && noteMode !== "canvas") { if (!(await setMode("canvas"))) return; await tick(); }
    if (!pane.active) return;
    fullscreenPending = true;
    try {
      if (fullscreen) {
        if (gesture) for (const id of [...pointers.keys()]) finishPointer(id);
        if (document.fullscreenElement === workspace) await document.exitFullscreen();
        if (fallbackFullscreen) {
          fallbackFullscreen = false;
          if (panelFull && workspace) togglePanelFullscreen(workspace);
        }
        finishFullscreenLayout();
        void saveContent();
        void saveView();
      } else if (workspace && pageId) {
        const scroll: NonNullable<typeof fullscreenLayout>["scroll"] = [];
        for (const element of document.querySelectorAll<HTMLElement>("body *")) {
          if (element.scrollTop || element.scrollLeft)
            scroll.push({ element, top: element.scrollTop, left: element.scrollLeft });
        }
        fullscreenLayout = {
          x: window.scrollX, y: window.scrollY,
          focus: document.activeElement instanceof HTMLElement ? document.activeElement : null,
          scroll,
        };
        // The same workspace fills the screen (no remount); where the host refuses native
        // fullscreen it fills the window as the panel fullscreen instead.
        if (!(await requestNativeFullscreen(workspace)) && !panelFull) {
          fallbackFullscreen = true;
          togglePanelFullscreen(workspace);
        }
        if (!pane.active) { if (document.fullscreenElement === workspace) await document.exitFullscreen(); return; }
        fullscreen = true;
        canvas?.focus({ preventScroll: true });
      }
    } finally {
      fullscreenPending = false;
    }
  }
  async function createPage() {
    await opening;
    if (!(await beforeSwitch())) return;
    try {
      const notebook_id = notebook || (await api<Notebook>("/notes/notebooks", { title: "Notes" })).id;
      const page = await api<Page>("/notes/pages", { notebook_id, title: "Untitled page" });
      onchanged();
      await openPage(page.id,false,true);
      // New pages start on the dot grid, as an infinite canvas does; existing pages keep their paper.
      if (pageId === page.id && !doc.background && !doc.elements.length) {
        doc = { ...doc, background: "dotted" };
        scheduleContent();
      }
      await tick();
      if (pageId === page.id && noteMode === "text") titleField?.select();
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  function applyUndo(redo = false) {
    if (gesture) cancelGesture();
    const source = redo ? redoStack : undoStack;
    if (!source.length) return;
    const next = source[source.length - 1];
    if (redo) {
      redoStack = source.slice(0, -1);
      undoStack = [...undoStack, doc];
    } else {
      undoStack = source.slice(0, -1);
      redoStack = [...redoStack, doc];
    }
    doc = next;
    selected = selected.filter((id) => doc.elements.some((e) => e.id === id));
    scheduleContent();
  }
  /** The eraser's radius in screen px: its own size, also for the pen's eraser end. */
  const eraserRadius = () => (tool === "eraser" ? lineWidth : toolSizes.eraser);
  function eraseAt(p: Point) {
    const reach = eraserRadius() / view.zoom;
    if (chosen.eraser === "precise") {
      let changed = false;
      const elements = doc.elements.flatMap((e) => {
        const left = isStroke(e) && editable(e, doc) ? cutStroke(e, p, reach) : null;
        changed ||= !!left;
        return left ?? [e];
      });
      if (changed) doc = { ...doc, elements };
      return;
    }
    const ids = new Set(
      doc.elements
        .filter(
          (e) =>
            editable(e, doc) && hit(e, p, reach, doc.elements),
        )
        .map((e) => e.id),
    );
    if (ids.size) doc = removeElements(doc, ids);
  }
  function localPoint(event: PointerEvent, rect = canvas!.getBoundingClientRect()): Point {
    return [event.clientX - rect.left, event.clientY - rect.top, pressureOf(event)];
  }
  /** Capture throws for a pointer the browser no longer tracks; the gesture still works uncaptured. */
  function capture(pointerId: number) {
    try { canvas?.setPointerCapture(pointerId); } catch { /* Uncaptured: moves outside the canvas are missed. */ }
  }
  function pointerDown(event: PointerEvent) {
    if (!pane.active || !pageId || busy || loading || tabSwitchPending || !canvas) return;
    if (consumedPointers.size && event.pointerType === "touch") {
      event.preventDefault(); consumedPointers.add(event.pointerId); capture(event.pointerId); return;
    }
    hover = null;
    const press = pressOf(event, pen.near, penOnly);
    pen.note(event);
    const input = press === "erase" ? "eraser" : press === "tool" ? tool : press;
    event.preventDefault();
    if (
      input === "ignore" ||
      (event.pointerType === "pen" &&
        penActive !== null &&
        penActive !== event.pointerId)
    )
      return;
    if (event.pointerType === "pen") {
      // A palm that came first moved or drew: that was not meant.
      if (gesture) cancelGesture();
      penActive = event.pointerId;
    }
    canvas.focus({ preventScroll: true });
    const screen = localPoint(event);
    const side = event.pointerType === "pen" && immersive ? noteTabEdge(screen, width, height) : 0;
    edgeTap = side ? { side, y: screen[1], time: performance.now(), before: doc } : null;
    if (event.pointerType === "touch") touchPointers.add(event.pointerId);
    pointers.set(event.pointerId, screen);
    capture(event.pointerId);
    if (pointers.size === 2) {
      if (gesture) cancelGesture(false);
      const [a, b] = [...pointers.values()];
      const ids = [...pointers.keys()] as [number, number];
      touchPair = ids.every(id => touchPointers.has(id))
        ? {starts: [[...a], [...b]], ids, started: performance.now(), eligible: true, scaleDriftSince: null}
        : null;
      gesture = {
        mode: "pinch",
        pointer: event.pointerId,
        start: world(screen[0], screen[1], view),
        last: screen,
        before: doc,
        view,
        selected: [...selected],
        distance: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])),
        centroid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 1],
      };
      return;
    }
    if (pointers.size > 2 || gesture) { if (touchPair) touchPair.eligible = false; return; }
    const p = world(screen[0], screen[1], view);
    p[2] = screen[2];
    const picked = bounds(selectedElements), mode = space ? "pan" : input;
    const base = {
      pointer: event.pointerId,
      start: p,
      last: p,
      before: doc,
      view,
      selected: [...selected],
    };
    if (mode === "pan") {
      gesture = { ...base, mode: "pan", start: screen, last: screen };
      return;
    }
    if (
      event.pointerType !== "pen" &&
      event.pointerType !== "touch" &&
      event.button !== 0
    )
      return;
    // What is picked moves and grows under whatever is in the hand but the eraser: a loop with the pen's button, then the pen itself.
    if (picked && press === "tool" && ["select", "lasso", "pen", "highlighter"].includes(mode)) {
      const slack = 6 / view.zoom;
      if (Math.hypot(p[0] - picked.x - picked.w - 4 / view.zoom, p[1] - picked.y - picked.h - 4 / view.zoom) < 12 / view.zoom) {
        gesture = { ...base, mode: "resize", box: picked };
        return;
      }
      if (mode !== "select" && p[0] > picked.x - slack && p[0] < picked.x + picked.w + slack && p[1] > picked.y - slack && p[1] < picked.y + picked.h + slack) {
        gesture = { ...base, mode: "move" };
        return;
      }
    }
    if (mode === "select") {
      const found = hitTop(doc, p, 5 / view.zoom);
      if (found) {
        selected = expandGroups(
          doc,
          event.shiftKey
            ? [...new Set([...selected, found.id])]
            : selected.includes(found.id)
              ? selected
              : [found.id],
        );
        gesture = { ...base, mode: "move", selected: [...selected] };
      } else {
        if (!event.shiftKey) selected = [];
        gesture = { ...base, mode: "rect-select" };
        overlay = [p, p];
      }
      return;
    }
    if (mode === "lasso") {
      if (!event.shiftKey) selected = [];
      gesture = { ...base, mode: "lasso", selected };
      overlay = [p];
      return;
    }
    if (mode === "space") {
      gesture = { ...base, mode: "space" };
      overlay = levelLine(p[1]);
      return;
    }
    if (mode === "eraser") {
      gesture = { ...base, mode: "erase" };
      eraseAt(p);
      return;
    }
    const layer = doc.layers.find((l) => l.id === layerId);
    if (!layer?.visible || layer.locked) {
      error = "Choose a visible unlocked layer to draw.";
      return;
    }
    if (mode === "connector") {
      const found = hitTop(doc, p, 6 / view.zoom);
      if (!found) return;
      if (selected.length !== 1 || selected[0] === found.id) {
        selected = [found.id];
        saveStatus = "Choose the second element to connect";
        return;
      }
      const from = doc.elements.find((e) => e.id === selected[0]);
      if (!from) { selected=[found.id]; return; }
      const e: CanvasElement = {
        id: uid(),
        kind: "connector",
        layer: layerId,
        x: Math.min(from.x, found.x),
        y: Math.min(from.y, found.y),
        w: Math.abs(found.x - from.x),
        h: Math.abs(found.y - from.y),
        color,
        fill: "none",
        width: lineWidth,
        points: [
          [0, 0, 1],
          [1, 1, 1],
        ],
        from: from.id,
        to: found.id,
      };
      commit({ ...doc, elements: [...doc.elements, e] });
      selected = [e.id];
      return;
    }
    if (mode === "pen" || mode === "highlighter") {
      gesture = { ...base, mode: "draw" };
      startInk(event);
      letsGo = selected.length > 0;
      if (letsGo) selected = [];
      return;
    }
    const x = doc.snap ? Math.round(p[0] / 25) * 25 : p[0],
      y = doc.snap ? Math.round(p[1] / 25) * 25 : p[1];
    const e: CanvasElement = {
      id: uid(),
      kind: mode as ElementKind,
      layer: layerId,
      x,
      y,
      w: 0,
      h: 0,
      color,
      fill: mode === "sticky" ? fillColor : "none",
      width: lineWidth,
    };
    if (mode === "text" || mode === "sticky") {
      e.w = mode === "sticky" ? 240 : 320;
      e.h = mode === "sticky" ? 180 : 100;
      e.text = mode === "sticky" ? "New sticky note" : "New text";
      e.fontSize = fontSize;
      commit({ ...doc, elements: [...doc.elements, e] });
      selected = [e.id];
      outline = true;
      return;
    }
    e.points = [[0, 0, p[2]], [0, 0, p[2]]];
    gesture = { ...base, start: [x, y, p[2]], mode: "draw", id: e.id };
    doc = { ...doc, elements: [...doc.elements, e] };
  }
  /** Ink stays out of the document until the pen lifts: it is wet, and drawn over the page. */
  function startInk(event: PointerEvent) {
    const rect = canvas!.getBoundingClientRect(), now = view, half = (lineWidth * now.zoom) / 2, edge = ruler && edgeAt(ruler, event.clientX - rect.left, event.clientY - rect.top);
    live = new Writing(wetCanvas!, { nib: tool === "highlighter" ? "marker" : chosen.nib, width: lineWidth, color: inkColor({ kind: tool, color }, paper) }, 1 / now.zoom, event, (sample) => {
      const x = sample.clientX - rect.left, y = sample.clientY - rect.top, at = edge ? along(edge, x, y, half) : [x, y];
      return [(at[0] - now.x) / now.zoom, (at[1] - now.y) / now.zoom];
    }, () => requestPaint(false));
  }
  /** The stroke joins the page; the wet one goes in the same picture. One that let go of what was picked, or struck something out, does not. */
  function dryInk(event?: PointerEvent) {
    const wet = live!, { start: [x, y], stroke: { nib, width }, fine } = wet, { samples, scribbled, tap } = wet.end(event);
    drying = wet;
    live = null;
    requestPaint(false);
    if (tap && letsGo) return;
    const struck = scribbled ? doc.elements.filter((e) => isStroke(e) && editable(e, doc) && strikes(samples, pointsOf(e), e.x - x, e.y - y)) : [];
    if (struck.length) { doc = removeElements(doc, new Set(struck.map((e) => e.id))); return; }
    const kind = nib === "marker" ? { kind: "highlighter" as const } : { kind: "pen" as const, nib };
    doc = { ...doc, elements: [...doc.elements, inkElement({ id: uid(), ...kind, layer: layerId, color, fill: "none", width }, [x, y, 1], samples, 1 / fine)] };
  }
  function pointerMove(event: PointerEvent) {
    if (consumedPointers.has(event.pointerId)) { event.preventDefault(); return; }
    pen.note(event);
    if (!pointers.has(event.pointerId) || !canvas) { followHover(event); return; }
    const screen = localPoint(event);
    pointers.set(event.pointerId, screen);
    if (!gesture) return;
    event.preventDefault();
    if (edgeTap && Math.abs(screen[1] - edgeTap.y) + Math.abs(screen[0] - (edgeTap.side < 0 ? 0 : width)) > 34) edgeTap = null;
    if (gesture.mode === "pinch") {
      if (pointers.size < 2) return;
      const [a, b] = [...pointers.values()];
      const c: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 1],
        distance = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (touchPair) {
        if (Math.abs(c[1]-gesture.centroid![1])>45) touchPair.eligible=false;
        if (Math.abs(distance/gesture.distance!-1)>0.08) {
          touchPair.scaleDriftSince ??= performance.now();
          if (performance.now()-touchPair.scaleDriftSince>100) touchPair.eligible=false;
        } else touchPair.scaleDriftSince=null;
      }
      view = zoomAt(
        gesture.view,
        gesture.centroid![0],
        gesture.centroid![1],
        distance / gesture.distance!,
      );
      view = {
        ...view,
        x: view.x + c[0] - gesture.centroid![0],
        y: view.y + c[1] - gesture.centroid![1],
      };
      return;
    }
    if (event.pointerId !== gesture.pointer) return;
    if (gesture.mode === "pan" && event.ctrlKey) {
      view = zoomAt(gesture.view, gesture.start[0], gesture.start[1], Math.exp((gesture.start[1] - screen[1]) * 0.008));
      return;
    }
    if (gesture.mode === "pan") {
      view = {
        ...gesture.view,
        x: gesture.view.x + screen[0] - gesture.start[0],
        y: gesture.view.y + screen[1] - gesture.start[1],
      };
      return;
    }
    const p = world(screen[0], screen[1], view);
    p[2] = screen[2];
    const dx = p[0] - gesture.start[0],
      dy = p[1] - gesture.start[1];
    if (gesture.mode === "draw" && live) {
      live.move(event);
      if (live.full) { dryInk(); startInk(event); }
    } else if (gesture.mode === "draw") {
      const e = doc.elements.find((e) => e.id === gesture!.id);
      if (!e) return;
      const endX = doc.snap ? Math.round(p[0] / 25) * 25 : p[0],
        endY = doc.snap ? Math.round(p[1] / 25) * 25 : p[1],
        x = Math.min(gesture.start[0], endX),
        y = Math.min(gesture.start[1], endY);
      const next = {
        ...e,
        x,
        y,
        w: Math.abs(endX - gesture.start[0]),
        h: Math.abs(endY - gesture.start[1]),
        points: [
          [gesture.start[0] - x, gesture.start[1] - y, 1],
          [endX - x, endY - y, 1],
        ] as Point[],
      };
      doc = {
        ...doc,
        elements: doc.elements.map((v) => (v.id === e.id ? next : v)),
      };
    } else if (gesture.mode === "erase") {
      showNib(screen, true);
      const steps = Math.min(
        100,
        Math.max(
          1,
          Math.ceil(
            Math.hypot(p[0] - gesture.last[0], p[1] - gesture.last[1]) /
              (Math.max(1, eraserRadius()) / view.zoom),
          ),
        ),
      );
      for (let i = 1; i <= steps; i++)
        eraseAt([
          gesture.last[0] + ((p[0] - gesture.last[0]) * i) / steps,
          gesture.last[1] + ((p[1] - gesture.last[1]) * i) / steps,
          1,
        ]);
    } else if (gesture.mode === "move") {
      const mx = doc.snap ? Math.round(dx / 25) * 25 : dx,
        my = doc.snap ? Math.round(dy / 25) * 25 : dy;
      if (!mx && !my && doc === gesture.before) return;
      doc = {
        ...doc,
        elements: gesture.before.elements.map((e) =>
          gesture!.selected.includes(e.id)
            ? { ...e, x: e.x + mx, y: e.y + my }
            : e,
        ),
      };
    } else if (gesture.mode === "space") {
      // Everything below the line makes room, or closes up to what is above it.
      const { before, start } = gesture, from = start[1], moves = new Set(before.elements.filter((e) => editable(e, before) && e.y + e.h / 2 > from));
      const step = paperPattern(before) === "blank" ? 1 : 25, room = Math.min(Infinity, ...[...moves].map((e) => e.y)) - from, by = Math.max(-Math.max(0, room), Math.round(dy / step) * step);
      overlay = levelLine(from + by);
      if (by || doc !== before) doc = by ? { ...before, elements: before.elements.map((e) => (moves.has(e) ? { ...e, y: e.y + by } : e)) } : before;
    } else if (gesture.mode === "resize") {
      const b = gesture.box!, inkOnly = selectedElements.every(isStroke);
      // Writing keeps its proportions; Shift lets go of them.
      const k = Math.max(10 / Math.max(b.w, b.h, 1), Math.max((b.w + dx) / Math.max(b.w, 1), (b.h + dy) / Math.max(b.h, 1)));
      const next = inkOnly && !event.shiftKey ? { ...b, w: b.w * k, h: b.h * k } : { ...b, w: Math.max(10, b.w + dx), h: Math.max(10, b.h + dy) };
      doc = {
        ...doc,
        elements: gesture.before.elements.map((e) =>
          gesture!.selected.includes(e.id) && editable(e, gesture!.before)
            ? resizeElement(e, b, next)
            : e,
        ),
      };
    } else if (gesture.mode === "rect-select") {
      overlay = [
        gesture.start,
        [p[0], gesture.start[1], 1],
        p,
        [gesture.start[0], p[1], 1],
        gesture.start,
      ];
    } else if (gesture.mode === "lasso") {
      const rect = canvas.getBoundingClientRect();
      overlay = [...overlay, ...samplesOf(event).map((sample) => world(sample.clientX - rect.left, sample.clientY - rect.top, view))];
    }
    gesture.last = p;
  }
  function pointerUp(event: PointerEvent) {
    if (consumedPointers.delete(event.pointerId)) {
      event.preventDefault();
      touchPointers.delete(event.pointerId);
      if (canvas?.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      return;
    }
    if (!pointers.has(event.pointerId)) return;
    if (!live) pointerMove(event);
    if (edgeTap && performance.now() - edgeTap.time <= 260) {
      const tap = edgeTap, first = lastEdgeTap;
      edgeTap = null;
      if (first && first.side === tap.side && tap.time - first.time <= 420 && Math.abs(first.y - tap.y) <= 40) {
        // The dots of both taps go: they turned the page.
        lastEdgeTap = null;
        cancelGesture();
        if (doc !== first.before) { doc = first.before; undoStack = undoStack.slice(0, -1); scheduleContent(); }
        void switchNotePage(tap.side);
        return;
      }
      lastEdgeTap = tap;
    } else lastEdgeTap = null;
    if (gesture?.mode === "pinch" && touchPair?.eligible) {
      const [a,b]=touchPair.ids.map(id=>pointers.get(id));
      const direction=a&&b?noteTabSwipe(touchPair.starts,[a,b],width,performance.now()-touchPair.started):0;
      if (direction) {
        view=gesture.view;gesture=null;touchPair=null;
        for (const id of pointers.keys()) consumedPointers.add(id);
        pointers.clear();touchPointers.clear();overlay=[];
        consumedPointers.delete(event.pointerId);
        if (canvas?.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);
        resumeAutosave();
        void switchNotePage(direction);
        return;
      }
    }
    finishPointer(event.pointerId, event);
  }
  function finishPointer(pointerId: number, event?: PointerEvent) {
    pointers.delete(pointerId);
    touchPointers.delete(pointerId);
    if (pointerId === penActive) penActive = null;
    if (canvas?.hasPointerCapture(pointerId))
      canvas.releasePointerCapture(pointerId);
    if (!gesture) return;
    if (gesture.mode === "pinch") {
      touchPair = null;
      if (pointers.size>=2) {
        const [a,b]=[...pointers.values()];
        gesture={...gesture,view,distance:Math.max(1,Math.hypot(a[0]-b[0],a[1]-b[1])),centroid:[(a[0]+b[0])/2,(a[1]+b[1])/2,1]};
        return;
      }
      scheduleView();
      const next = [...pointers.entries()][0];
      if (next)
        gesture = {
          mode: "pan",
          pointer: next[0],
          start: next[1],
          last: next[1],
          before: doc,
          view,
          selected: [...selected],
        };
      else {
        gesture = null;
        resumeAutosave();
      }
      return;
    }
    if (gesture.pointer !== pointerId) return;
    const g = gesture;
    gesture = null;
    if (g.mode === "pan") {
      scheduleView();
      resumeAutosave();
      return;
    }
    if (g.mode === "rect-select" || g.mode === "lasso") {
      selected = expandGroups(doc, [
        ...g.selected,
        ...lassoSelection(doc, overlay),
      ]);
      overlay = [];
      resumeAutosave();
      return;
    }
    if (g.mode === "erase") hover = null;
    if (g.mode === "draw" && live) dryInk(event);
    else if (g.mode === "draw")
      doc = {
        ...doc,
        elements: doc.elements.map((e) =>
          e.id === g.id ? finishStroke(e) : e,
        ),
      };
    if (g.before !== doc) {
      remember(g.before);
      scheduleContent();
    }
    overlay = [];
    resumeAutosave();
  }
  function cancelGesture(clear = true) {
    if (gesture) {
      doc = gesture.before;
      view = gesture.view;
      selected = gesture.selected;
      gesture = null;
    }
    if (live) { live.clear(); live = null; }
    hover = null;
    overlay = [];
    if (clear) {
      penActive = null;
      for (const id of pointers.keys())
        if (canvas?.hasPointerCapture(id)) canvas.releasePointerCapture(id);
      pointers.clear();
      touchPair = null; touchPointers.clear();
    }
    resumeAutosave();
  }
  /** As on an infinite canvas: the wheel pans (Shift sideways); Ctrl or a trackpad pinch zooms. */
  function wheel(event: WheelEvent) {
    if (!pageId) return;
    event.preventDefault();
    if (gesture) return;
    const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
    const dx = event.deltaX * scale, dy = event.deltaY * scale;
    const r = canvas!.getBoundingClientRect();
    if (event.ctrlKey || event.metaKey)
      view = zoomAt(view, event.clientX - r.left, event.clientY - r.top, Math.exp(-dy * 0.01));
    else if (event.shiftKey && !dx) view = { ...view, x: view.x - dy };
    else view = { ...view, x: view.x - dx, y: view.y - dy };
    scheduleView();
  }
  /** The zoom controls (and + − 0 Shift+1) zoom about the centre of the view. */
  function zoomBy(factor: number) {
    view = zoomAt(view, width / 2, height / 2, factor);
    scheduleView();
  }
  function resetZoom() {
    const centre = world(width / 2, height / 2, view);
    view = { x: width / 2 - centre[0], y: height / 2 - centre[1], zoom: 1 };
    scheduleView();
  }
  function fitContent() {
    view = fit(doc.elements, width, height);
    scheduleView();
  }
  /** A hovering pen (or a mouse with the eraser) shows the nib or the eraser it will come down with. */
  function followHover(event: PointerEvent) {
    const press = event.pointerType === "pen" ? pressOf(event, false) : "tool", eraser = press === "erase" || (press === "tool" && tool === "eraser");
    const shows = canvas && !pointers.size && pageId && (event.pointerType === "pen" || (eraser && event.pointerType === "mouse"))
      && (eraser || (press === "tool" && (tool === "pen" || tool === "highlighter")));
    if (!shows) { if (hover) hover = null; return; }
    showNib(localPoint(event), eraser);
  }
  function showNib([x, y]: Point, eraser: boolean) {
    hover = { x, y, size: eraser ? eraserRadius() * 2 : lineWidth * view.zoom, eraser };
  }
  /** A line across the page at `y`, for what moves down from there. */
  const levelLine = (y: number): Point[] => [[-view.x / view.zoom, y, 1], [(width - view.x) / view.zoom, y, 1]];
  /** The colour of the next ink, and of what is picked. */
  function pickColor(next: string) {
    color = next;
    if (selectedElements.some((e) => editable(e, doc))) commit({ ...doc, elements: doc.elements.map((e) => (selected.includes(e.id) && editable(e, doc) ? { ...e, color: next } : e)) });
  }
  function copySelected() {
    const ids = new Set(selected);
    // A connector goes along only with both of its ends.
    if (ids.size) copied = { elements: selectedElements.filter((e) => e.kind !== "connector" || (ids.has(e.from!) && ids.has(e.to!))), times: 0 };
  }
  /** Beside what was copied where that is in sight, or else in the middle. */
  function paste() {
    const b = copied && bounds(copied.elements), layer = doc.layers.find((l) => l.id === layerId);
    if (!copied || !b || !layer?.visible || layer.locked) return;
    const ids = new Map(copied.elements.map((e) => [e.id, uid()])), groups = new Map<string, string>(), centre = world(width / 2, height / 2, view), step = 24 / view.zoom;
    const seen = b.x * view.zoom + view.x < width - 40 && (b.x + b.w) * view.zoom + view.x > 40 && b.y * view.zoom + view.y < height - 40 && (b.y + b.h) * view.zoom + view.y > 40;
    copied = { ...copied, times: copied.times + 1 };
    const [dx, dy] = seen ? [step * copied.times, step * copied.times] : [centre[0] - b.x - b.w / 2, centre[1] - b.y - b.h / 2];
    const added = copied.elements.map((e): CanvasElement => {
      if (e.group && !groups.has(e.group)) groups.set(e.group, uid());
      return { ...e, id: ids.get(e.id)!, layer: layerId, x: e.x + dx, y: e.y + dy, ...(e.group ? { group: groups.get(e.group) } : {}), ...(e.kind === "connector" ? { from: ids.get(e.from!), to: ids.get(e.to!) } : {}) };
    });
    commit({ ...doc, elements: [...doc.elements, ...added] });
    selected = added.map((e) => e.id);
  }
  function deleteSelected() {
    if (!selected.length) return;
    const ids = new Set(
      selectedElements.filter((e) => editable(e, doc)).map((e) => e.id),
    );
    commit(removeElements(doc, ids));
    selected = [];
  }
  function contextDeleteDrawing(event: MouseEvent) {
    event.preventDefault();
    // A pen held still, or its button, asks for no menu.
    if (!pageId || !canvas || busy || loading || gesture || pen.near) return;
    const rect = canvas.getBoundingClientRect();
    const found = hitTop(doc, world(event.clientX - rect.left, event.clientY - rect.top, view), 5 / view.zoom);
    if (!found || !editable(found, doc)) return;
    selected = expandGroups(doc, selected.includes(found.id) ? selected : [found.id]);
    if (pane.active && window.confirm("Delete the selected drawing? Locked layers are kept. You can undo this.")) deleteSelected();
  }
  function groupSelection(ungroup = false) {
    if (!selected.length) return;
    const group = ungroup ? undefined : uid();
    commit({
      ...doc,
      elements: doc.elements.map((e) =>
        selected.includes(e.id) && editable(e, doc) ? { ...e, group } : e,
      ),
    });
  }
  function patchText(id: string, value: string) {
    const target = doc.elements.find((e) => e.id === id);
    if (!target || !editable(target, doc)) return;
    commit({
      ...doc,
      elements: doc.elements.map((e) =>
        e.id === id ? { ...e, text: value } : e,
      ),
    });
  }
  function patchLayer(
    id: string,
    patch: Partial<CanvasDocument["layers"][number]>,
  ) {
    commit({
      ...doc,
      layers: doc.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)),
    });
    selected = selected.filter((id) => {
      const e = doc.elements.find((e) => e.id === id);
      return e && editable(e, doc);
    });
  }
  function reorderLayer(id: string, delta: number) {
    const index = doc.layers.findIndex((l) => l.id === id),
      to = index + delta;
    if (to < 0 || to >= doc.layers.length) return;
    const layers = [...doc.layers];
    [layers[index], layers[to]] = [layers[to], layers[index]];
    commit({ ...doc, layers });
  }
  function reorderSelection(front: boolean) {
    const ids = new Set(
      selectedElements.filter((e) => editable(e, doc)).map((e) => e.id),
    );
    const picked = doc.elements.filter((e) => ids.has(e.id)),
      other = doc.elements.filter((e) => !ids.has(e.id));
    commit({
      ...doc,
      elements: front ? [...other, ...picked] : [...picked, ...other],
    });
  }
  function keydown(event: KeyboardEvent) {
    if (!pane.active || event.defaultPrevented || !(event.target instanceof HTMLElement)) return;
    if(event.ctrlKey&&event.altKey&&event.key.toLowerCase()==="n"){event.preventDefault();void createPage();return;}
    if(!pageId)return;
    if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="s"){event.preventDefault();if(noteMode==="map")void mapEditor?.flush();retrySave();return;}
    const target = event.target as HTMLElement;
    if (
      ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
      target.isContentEditable ||
      target.closest("button, a, summary")
    )
      return;
    if(noteMode!=="canvas")return;
    if (event.key === " ") {
      space = true;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.key === "Escape") {
      cancelGesture();
      selected = [];
      event.stopPropagation();
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      if (event.key.toLowerCase() === "z") {
        event.preventDefault();
        event.stopPropagation();
        applyUndo(event.shiftKey);
      } else if (event.key.toLowerCase() === "y") {
        event.preventDefault();
        event.stopPropagation();
        applyUndo(true);
      } else if (event.key.toLowerCase() === "g") {
        event.preventDefault();
        event.stopPropagation();
        groupSelection(event.shiftKey);
      } else {
        const act = { c: copySelected, x: () => { copySelected(); deleteSelected(); }, d: () => { copySelected(); paste(); }, v: paste }[event.key.toLowerCase()];
        if (act && (selected.length || (event.key.toLowerCase() === "v" && copied))) {
          event.preventDefault();
          event.stopPropagation();
          act();
        }
      }
      return;
    }
    if (["Delete", "Backspace"].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      deleteSelected();
      return;
    }
    if (event.key.toLowerCase() === "u") {
      toggleRuler();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const next = tools.find(
      (t) => t.key.toLowerCase() === event.key.toLowerCase(),
    );
    if (next) {
      chooseTool(next.id);
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const key = event.shiftKey && event.code === "Digit1" ? "!" : event.key;
    const zoomKey = ({ "+": () => zoomBy(1.25), "=": () => zoomBy(1.25), "-": () => zoomBy(0.8), "0": resetZoom, "!": fitContent } as Record<string, () => void>)[key];
    if (zoomKey) {
      zoomKey();
      event.preventDefault();
      event.stopPropagation();
    }
  }
  async function importReference(event: Event) {
    const input = event.target as HTMLInputElement,
      file = input.files?.[0];
    input.value = "";
    if (!file || !pageId) return;
    if (file.size > 12 * 1024 * 1024) {
      error = "Import is limited to 12 MiB.";
      return;
    }
    const layer = doc.layers.find((l) => l.id === layerId);
    if (!layer?.visible || layer.locked) {
      error = "Choose a visible unlocked layer before importing.";
      return;
    }
    busy = true;
    error = "";
    operationStatus = "Rasterizing reference locally…";
    try {
      const result = await awaitImport<{
        attachments: { id: string; width: number; height: number }[];
      }>(await api("/notes/attachments", { data: await base64(file), name: file.name }));
      const center = world(width / 2, height / 2, view);
      let y = center[1];
      const added = result.attachments.map((a) => {
        const w = Math.min(800, a.width),
          h = (a.height * w) / a.width;
        const e: CanvasElement = {
          id: uid(),
          kind: "image",
          layer: layerId,
          x: center[0] - w / 2,
          y,
          w,
          h,
          color,
          fill: "none",
          width: 1,
          attachment: a.id,
        };
        y += h + 30;
        return e;
      });
      commit({ ...doc, elements: [...doc.elements, ...added] });
      selected = added.map((e) => e.id);
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
      operationStatus = "";
    }
  }
  async function exportPage(kind: "json" | "svg" | "png") {
    if (!pageId) return;
    busy = true;
    error = "";
    try {
      const name =
        (title || "Notebook page")
          .replace(/[^a-zA-Z0-9 _-]/g, "")
          .slice(0, 80) || "Notebook page";
      if (kind === "json") {
        // Export the actual local content even when a stale-tab save is blocked.
        const refs = [
          ...new Set(
            doc.elements
              .filter((e) => e.kind === "image")
              .map((e) => e.attachment!),
          ),
        ];
        const attachments = [];
        let bytes = 0;
        for (const id of refs) {
          const response = await apiFetch(`/notes/attachments/${id}`);
          if (!response.ok)
            throw new Error("Reference unavailable; export stopped");
          const blob = await response.blob();
          bytes += blob.size;
          if (bytes > 12 * 1024 * 1024)
            throw new Error(
              "Portable page exceeds 12 MiB of references. Split references across pages.",
            );
          const data = await new Promise<string>((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(String(r.result).split(",")[1]);
            r.onerror = () => reject(new Error("Cannot export reference"));
            r.readAsDataURL(blob);
          });
          attachments.push({ id, name: "Reference.png", data });
        }
        await noteOutline?.flush();
        const blocks = (await api<BlocksResult>(`/notes/pages/${pageId}/blocks`)).blocks;
        downloadBlob(
          new Blob(
            [
              JSON.stringify(
                {
                  format: "kitty-notes",
                  version: 1,
                  title,
                  notebook: {
                    title: activeNotebook?.title ?? "",
                    subject: activeNotebook?.subject ?? "",
                    project: activeNotebook?.project ?? "",
                  },
                  document: doc,
                  blocks,
                  viewport: view,
                  attachments,
                },
                null,
                2,
              ),
            ],
            { type: "application/json" },
          ),
          `${name}.kitty.json`,
        );
      } else {
        const svg = await exportSVG(doc, paper);
        downloadBlob(
          kind === "svg"
            ? new Blob([svg], { type: "image/svg+xml" })
            : await svgPNG(svg),
          `${name}.${kind}`,
        );
      }
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
    }
  }
  function makeFlashcards() {
    if (!selectedText) return;
    window.dispatchEvent(new CustomEvent("kitty-card-text", { detail: { text: selectedText, page_id: pageId } }));
  }
  function previewSummary() {
    if (!selectedText) return;
    if (!allowAi) {
      error =
        "Turn on “Let AI read selected text” in Storage and privacy first. Nothing was sent.";
      return;
    }
    summarySelection = selectedText;
  }
  function retrySave() {
    blocked = false;
    error = "";
    void saveContent();
  }
  function reloadSaved() {
    if (dirty && !confirm("Discard local edits and reload the saved page?")) return;
    dirty = false;
    blocked = false;
    try {
      sessionStorage.removeItem(recoveryKey());
    } catch {
      /* best effort */
    }
    void openPage(pageId, true);
  }
  /** Full screen: a canvas takes the whole screen, a page the whole window (as Ctrl + F does). */
  function goFullscreen() {
    if (noteMode === "canvas") void toggleFullscreen();
    else if (workspace) togglePanelFullscreen(workspace);
  }
  const menu = $derived<OverflowItem[]>(!pageId ? [] : [
    { label: "Mind map", checked: noteMode === "map", onselect: () => void setMode(noteMode === "map" ? "text" : "map") },
    ...(noteMode === "text" ? [
      { label: "Outline", checked: !outlineOff, onselect: toggleOutline },
      { label: mirrors.list.length ? "Browser mirror (live)" : "Browser mirror", checked: mirrorOpen, onselect: () => { mirrorOpen = !mirrorOpen; } },
    ] : []),
    { separator: true },
    ...(noteMode === "map" ? [] : [{ label: "Find in page…", onselect: () => { findOpen = true; } }]),
    { label: "Full screen", kbd: "Ctrl F", onselect: goFullscreen },
    { label: "Connections…", onselect: () => { connectionsOpen = true; } },
    { label: "History…", onselect: () => { historyOpen = true; } },
    ...(noteMode === "canvas" ? [
      { label: "Export as PNG", disabled: busy, onselect: () => void exportPage("png") },
      { label: "Export as SVG", disabled: busy, onselect: () => void exportPage("svg") },
      { label: "Pen check…", onselect: () => { penCheck = true; } },
    ] : []),
    { label: "Export page file", disabled: busy, onselect: () => void exportPage("json") },
  ]);
  usePageMenu(() => menu);
  let penCheck = $state(false);
  const toggleRuler = () => { ruler = ruler ? null : { x: width / 2, y: height / 2, turn: 0 }; };
  /** What can be done with the canvas selection besides deleting it. */
  const selectionMenu = $derived<OverflowItem[]>([
    { label: "Duplicate", kbd: "Ctrl D", onselect: () => { copySelected(); paste(); } },
    { label: "Copy", kbd: "Ctrl C", onselect: copySelected },
    { label: "Group", disabled: selected.length < 2, onselect: () => groupSelection() },
    { label: "Ungroup", disabled: !selectedElements.some((e) => e.group), onselect: () => groupSelection(true) },
    { label: "Bring to front", onselect: () => reorderSelection(true) },
    { label: "Send to back", onselect: () => reorderSelection(false) },
    ...(doc.layers.length > 1 ? [{ separator: true as const }, ...doc.layers.map((layer) => ({ label: `On ${layer.name}`,
      checked: selectedElements.every((e) => e.layer === layer.id), disabled: layer.locked, onselect: () => moveSelectionToLayer(layer.id) }))] : []),
    ...(selectedText ? [{ separator: true as const }, ...(activeModules.enabled.includes("flashcards") ? [{ label: "Make flashcards", onselect: makeFlashcards }] : []), { label: "Summarize…", onselect: previewSummary }] : []),
  ]);
  onMount(() => {
    followMirrors();
    // Live push replaces polling: a change saved in any window refreshes this one now.
    const stopLive=onBlockChange(change=>{
      if(change&&change.root?.type!=="page")return;
      if(!change||change.root?.number===pageId)void refreshReferences();
    });
    window.addEventListener("focus",refreshReferences);
    const syncColors=()=>{
      const previous=ink,style=getComputedStyle(document.documentElement);
      ink=style.getPropertyValue("--ink").trim()||CANVAS_INK;
      paper=style.getPropertyValue("--solid-void").trim();
      accent=style.getPropertyValue("--accent").trim();
      if(color===previous||color===CANVAS_INK)color=ink;
    };
    syncColors();window.addEventListener("kitty:theme",syncColors);
    const fullscreenChanged = () => {
      if (workspace && document.fullscreenElement === workspace) fullscreen = true;
      else if (!fallbackFullscreen && (fullscreen || fullscreenLayout)) {
        finishFullscreenLayout();
        void saveContent();
        void saveView();
      }
    };
    const fullscreenEscape = (event: KeyboardEvent) => {
      if (!pane.active || event.key !== "Escape" || !fullscreen) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      void toggleFullscreen();
    };
    // Ctrl+F / ⤡ (panel fullscreen) also makes the canvas immersive; leaving it ends a fallback fullscreen.
    const panelChanged = () => {
      panelFull = Boolean(workspace?.closest(`[${PANEL_ATTRIBUTE}]`)?.hasAttribute(FULLSCREEN_ATTRIBUTE));
      if (!panelFull && fallbackFullscreen) {
        fallbackFullscreen = false;
        finishFullscreenLayout();
        void saveContent();
        void saveView();
      }
    };
    panelChanged();
    window.addEventListener(PANEL_FULLSCREEN_EVENT, panelChanged);
    document.addEventListener("fullscreenchange", fullscreenChanged);
    window.addEventListener("keydown", fullscreenEscape, true);
    // The canvas backing store follows the stage's size and the screen's pixel density.
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) {
        width = Math.max(1, rect.width);
        height = Math.max(1, rect.height);
      }
    });
    if (stage) observer.observe(stage);
    let density: MediaQueryList | undefined;
    const densityChanged = () => {
      density?.removeEventListener("change", densityChanged);
      density = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      density.addEventListener("change", densityChanged);
      requestPaint();
    };
    densityChanged();
    const unload = (event: BeforeUnloadEvent) => {
      if (dirty) {
        keepRecovery();
        event.preventDefault();
        event.returnValue = "";
      }
    };
    const visibility = () => {
      if (document.hidden) {
        finishActiveGesture();
        void saveContent();
        void saveView();
      } else void refreshReferences();
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      observer.disconnect();
      stopLive();
      window.removeEventListener("focus",refreshReferences);
      window.removeEventListener("kitty:theme",syncColors);
      document.removeEventListener("fullscreenchange", fullscreenChanged);
      window.removeEventListener("keydown", fullscreenEscape, true);
      window.removeEventListener(PANEL_FULLSCREEN_EVENT, panelChanged);
      density?.removeEventListener("change", densityChanged);
      cancelAnimationFrame(frame);
      scene?.stop();
      dropFullscreen();
      finishActiveGesture();
      clearTimeout(saveTimer);
      clearTimeout(viewTimer);
      clearTimeout(revealTimer);
      if (dirty) keepRecovery();
      void saveContent();
      void saveView();
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("visibilitychange", visibility);
    };
  });
  $effect(() => {
    if (!pane.active) {
      space = false;
      finishActiveGesture();
      resetNavigationContacts();
      untrack(dropFullscreen);
    }
  });
  // What the address asks for: a page, a new one, or the newest; asked again once a load that was under way ends.
  $effect(() => {
    const id = open, make = fresh;
    if (!pane.active || loading) return;
    untrack(() => {
      if (id !== null) { if (id !== pageId) void openPage(id); }
      else if (make) void createPage();
      else if (pages.length) {
        const newest = pages.reduce((newest, page) => (page.updated_at > newest.updated_at ? page : newest)).id;
        if (newest !== refused) void openPage(newest);
      }
    });
  });
  $effect(() => {
    for (const e of doc.elements) {
      if (e.kind === "image" && e.attachment && !images.has(e.attachment)) {
        const image = new Image();
        images.set(e.attachment, image);
        const failed = () => {
          error = "A registered local reference could not load.";
        };
        // An <img> cannot carry the UI secret's header: load the bytes, then show them.
        apiObjectUrl(`/notes/attachments/${e.attachment}`).then((url) => {
          image.onload = () => { URL.revokeObjectURL(url); imageEpoch++; };
          image.onerror = () => { URL.revokeObjectURL(url); failed(); };
          image.src = url;
        }, failed);
      }
    }
  });
  /** Leaves canvas fullscreen at once (the pane closed or went to the background). */
  function dropFullscreen() {
    if (workspace && document.fullscreenElement === workspace) void document.exitFullscreen();
    if (fallbackFullscreen) {
      fallbackFullscreen = false;
      if (panelFull && workspace) togglePanelFullscreen(workspace);
    }
    if (fullscreen) finishFullscreenLayout();
  }
  // Once a picture: the page where it changed, and over it the wet ink, which alone is drawn while the pen writes.
  let frame = 0, pageStale = true, scene: Scene<CanvasElement> | undefined;
  /** The stroke that just joined the page, on the wet canvas until the page shows it. */
  let drying: Writing | null = null;
  function requestPaint(stale = true) {
    pageStale ||= stale;
    frame ||= requestAnimationFrame(paint);
  }
  function paint() {
    frame = 0;
    if (!pane.active || !canvas || !wetCanvas || !pageId || noteMode !== "canvas") return;
    const ratio = window.devicePixelRatio || 1, shown = onPixels(view, ratio);
    if (pageStale) {
      pageStale = false;
      scene ??= new Scene(canvas, requestPaint);
      scene.paint(pagePainter(doc, images, ink, paper, imageEpoch), shown, width, height, ratio);
      if (wetCanvas.width !== canvas.width || wetCanvas.height !== canvas.height) { wetCanvas.width = canvas.width; wetCanvas.height = canvas.height; }
    }
    if (drying) { drying.clear(); drying = null; }
    live?.paint(shown, ratio);
  }
  $effect(() => {
    // Every change to the page is another `doc`; the wet stroke asks for pictures itself.
    void [doc, view, width, height, ink, paper, imageEpoch, canvas, wetCanvas, pageId, noteMode, pane.active];
    requestPaint();
  });
  /** What is picked, and the loop that is being drawn, over the page in screen pixels. */
  const picked = $derived(bounds(selectedElements));
</script>

<svelte:window
  onkeydown={keydown}
  onkeyup={(event) => {
    if (pane.active && event.key === " ") space = false;
  }}
/>
{#snippet modes()}
  <div class="modes" role="group" aria-label="Page mode">
    <button type="button" class="icon-button" aria-label="Text" title="Text" aria-pressed={noteMode === "text"} onclick={() => void setMode("text")}><Icon name="tool-text" size={16} /></button>
    <button type="button" class="icon-button" aria-label="Canvas" title="Canvas" aria-pressed={noteMode === "canvas"} onclick={() => void setMode("canvas")}><Icon name="tool-pen" size={16} /></button>
  </div>
{/snippet}
{#snippet pageHead()}
  <!-- The title is a heading; the field is its content, and Enter goes on to the writing. -->
  <time class="edited" datetime={pageUpdated}>{pageUpdated ? editedAt(pageUpdated) : ""}</time>
  <!-- svelte-ignore a11y_missing_content -->
  <h2 class="page-title"><textarea bind:this={titleField} class="title-input" aria-label="Page title" placeholder="Untitled" rows="1" maxlength="200" value={shownTitle(title)}
      oninput={(e) => { title = e.currentTarget.value.replace(/\s*\n\s*/g, " "); if (title !== e.currentTarget.value) e.currentTarget.value = title; onopened(pageId, title); scheduleContent(); }}
      onkeydown={(event) => { if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); noteOutline?.focusStart(); } }}></textarea></h2>
  <ClassPicker value={pageSubject} onchange={(next) => void choosePageClass(next)} variant="chip" />
{/snippet}

{#if pageId}<PageActions>{@render modes()}</PageActions>{/if}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section class="notes-workspace" class:immersive class:chrome-shown={chromeShown}
  aria-label="Notes workspace" bind:this={workspace}
  onpointermove={(event) => { if (immersive && event.pointerType !== "touch" && event.clientY < 16) revealChrome(); }}>
  {#if immersive}
    <!-- A full-screen canvas covers the page header, so its controls wait above the top edge. Hover and focus only keep them there. -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <header class="canvas-strip" bind:this={heading} onpointerenter={revealChrome} onpointerleave={hideChrome} onfocusin={revealChrome} onfocusout={() => setTimeout(hideChrome, 0)}>
      <nav class="strip-pages" aria-label="Pages in this notebook">
        {#each notebookPages() as summary (summary.id)}
          <button class="choice" aria-current={summary.id === pageId ? "page" : undefined} onclick={() => void openPage(summary.id, false, true)}>{shownTitle(summary.id === pageId ? title : summary.title) || "Untitled"}</button>
        {/each}
      </nav>
      <button class="icon-button" aria-label="New page" title="New page · Ctrl T" disabled={busy || loading} onclick={() => void createPage()}><Icon name="plus" size={15} /></button>
      {@render modes()}
      <button class="icon-button" aria-label="Exit full screen" title="Exit full screen · Esc"
        onclick={() => { if (fullscreen) void toggleFullscreen(); else if (workspace) togglePanelFullscreen(workspace); }}><Icon name="collapse" size={15} /></button>
      <OverflowMenu items={menu} label="More" />
    </header>
    <button class="chrome-handle" aria-label="Show page controls" aria-expanded={chromeShown} title="Page controls" onclick={revealChrome}><span aria-hidden="true"></span></button>
  {/if}
  <div class="note-main" bind:clientWidth={mainWidth}>
      {#if findOpen}<div class="find"><Icon name="search" size={14} /><!-- svelte-ignore a11y_autofocus -->
          <input type="search" autofocus aria-label="Find text" placeholder="Find in page" bind:value={pageFind}
            oninput={() => { findFrom = ""; if (pageFind && noteMode === "canvas") outline = true; }}
            onkeydown={(event) => { if (event.key === "Enter") { event.preventDefault(); findNext(); } else if (event.key === "Escape") { event.stopPropagation(); findOpen = false; } }} />
          <button type="button" class="icon-button" aria-label="Close find" onclick={() => (findOpen = false)}><Icon name="close" size={13} /></button></div>{/if}
      <div class="notices">
        {#if operationStatus}<p role="status">{operationStatus}</p>{/if}
        {#if error || blocked}<div class="error-banner" role="alert">
            <span>{error || "This page could not save. Your edits are kept here."}</span>
            {#if blocked}<button class="button" onclick={retrySave}>Retry save</button><button class="button" onclick={reloadSaved}>Load saved page</button>{/if}
            {#if error}<button class="icon-button" onclick={() => (error = "")} aria-label="Dismiss notes error"><Icon name="close" size={13} /></button>{/if}
          </div>{/if}
        {#if viewError}<div class="error-banner" role="alert"><span>The canvas position could not save: {viewError}</span>
            <button class="button" onclick={() => { viewError = ""; void saveView(); }}>Retry</button></div>{/if}
      </div>
      {#if !pageId && !pages.length && !loading}<EmptyState title="No pages yet" />{/if}
      <div class="editor-shell" hidden={!pageId} inert={loading}>
        <div class="writing-view" hidden={noteMode !== "text"}>
          {#if pageId}{#key pageId}<NoteOutline bind:this={noteOutline} {pageId} head={pageHead} references={blockReferences} counts={citationCounts} pages={pages} {focusBlock} outline={!outlineOff && mainWidth >= 960}
              onpage={value=>void resolveLink(value)} onopen={openBlock} onopenpage={pageBlock=>void openLinkedPage(pageBlock)} oncreatepage={createSubpage}
              mirror={mirrorOpen} onclosemirror={()=>mirrorOpen=false} onblocks={list=>outlineBlocks=list}
              onrevision={editorRevision} onerror={message=>error=message}/>{/key}{/if}
        </div>
        {#if noteMode === "map" && pageId}
          <!-- Map is the one mind-map editor, edge to edge; it loads the page's own map. -->
          <div class="map-stage" role="region" aria-label="Page map">
            <SchemaMaps bind:this={mapEditor} embedded pageId={pageId} {revision} {demo} onstatus={(status) => mapStatus = status} />
          </div>
        {/if}
        <div class="canvas-panel" hidden={noteMode !== "canvas"}>
          <div class="canvas-stage" class:hovering={hover} bind:this={stage} onpointerdowncapture={event=>{if(event.pointerType==="touch")revealChrome();}}>
            <canvas
              bind:this={canvas}
              data-ink
              aria-label="Infinite drawing canvas. Write with a pressure-sensitive pen. Two-finger horizontal swipe turns to the notebook's next or previous page. In fullscreen, pen double-tap the middle of the far left or right edge to turn the page; that narrow edge is reserved. Use drawing tools or the accessible text outline for notes."
              tabindex="0"
              onblur={() => {
                space = false;
              }}
              onpointerdown={pointerDown}
              onpointermove={pointerMove}
              onpointerup={pointerUp}
              onpointercancel={(e) => {
                pen.note(e);
                consumedPointers.delete(e.pointerId);
                // A finger called off was a palm; what a pen wrote until then stays.
                if (pointers.has(e.pointerId)) { if (live && e.pointerType === "pen") finishPointer(e.pointerId); else cancelGesture(); }
              }}
              onlostpointercapture={(e) => {
                consumedPointers.delete(e.pointerId);
                if (gesture?.pointer === e.pointerId && pointers.has(e.pointerId)) { if (live && e.pointerType === "pen") finishPointer(e.pointerId); else cancelGesture(); }
              }}
              onpointerleave={(e) => { pen.note(e); hover = null; }}
              onwheel={wheel}
              oncontextmenu={contextDeleteDrawing}
            ></canvas>
            <canvas class="wet" bind:this={wetCanvas} aria-hidden="true"></canvas>
            {#if picked || overlay.length}
              <svg class="marks" aria-hidden="true">
                {#if picked}
                  <rect x={picked.x * view.zoom + view.x - 4} y={picked.y * view.zoom + view.y - 4} width={picked.w * view.zoom + 8} height={picked.h * view.zoom + 8} />
                  <circle cx={(picked.x + picked.w) * view.zoom + view.x + 4} cy={(picked.y + picked.h) * view.zoom + view.y + 4} r="5" />
                {/if}
                {#if overlay.length}<polyline points={overlay.map((p) => `${(p[0] * view.zoom + view.x).toFixed(1)},${(p[1] * view.zoom + view.y).toFixed(1)}`).join(" ")} />{/if}
              </svg>
            {/if}
            {#if ruler}<RulerEdge bind:ruler />{/if}
            {#if hover}<div class="ink-cursor" class:nib={!hover.eraser} aria-hidden="true" style:transform={`translate(${hover.x}px, ${hover.y}px)`}
              style:width={`${Math.max(3, hover.size)}px`} style:height={`${Math.max(3, hover.size)}px`} style:--nib={inkColor({ kind: tool, color }, paper)}></div>{/if}
            <div class="zoom-stack" role="group" aria-label="Zoom">
              <button class="icon-button" aria-label="Zoom in" aria-keyshortcuts="+" title="Zoom in · +" onclick={() => zoomBy(1.25)}><Icon name="plus" size={15}/></button>
              <button class="icon-button" aria-label="Zoom out" aria-keyshortcuts="-" title="Zoom out · −" onclick={() => zoomBy(0.8)}><Icon name="minus" size={15}/></button>
              <button class="icon-button zoom-level" aria-label={`Reset zoom, now ${Math.round(view.zoom * 100)}%`} aria-keyshortcuts="0" title="Reset zoom · 0" onclick={resetZoom}>{Math.round(view.zoom * 100)}%</button>
              <button class="icon-button" aria-label="Fit to content" aria-keyshortcuts="Shift+1" title="Fit to content · Shift 1" onclick={fitContent}><Icon name="zoom-fit" size={15}/></button>
            </div>
            <CanvasPill label="Drawing tools" id={`${pane.id}-drawing-tools`} storageKey="kitty.notes.canvas-tools" moreLabel="More canvas tools" menuLabel="Canvas options" stageHeight={height}>
              {#each pillTools as item (item.id)}
                {#if item.id === "pen"}<NibMenu label={item.label} key={item.key} active={tool === "pen"} width={lineWidth} onchoose={() => chooseTool("pen")} />
                {:else if item.id === "eraser"}<ToolMenu label={item.label} key={item.key} icon="tool-eraser" active={tool === "eraser"} choices="Eraser" onchoose={() => chooseTool("eraser")}>
                    {#snippet children(close)}
                      {#each [["stroke", "Whole strokes"], ["precise", "Only what it touches"]] as const as [value, name] (value)}
                        <button type="button" class="pill-menu-item" aria-pressed={chosen.eraser === value} onclick={() => { chosen.eraser = value; close(); }}>{name}</button>
                      {/each}
                    {/snippet}
                  </ToolMenu>
                {:else}<button class="pill-btn" aria-label={item.label} aria-keyshortcuts={item.key} aria-pressed={tool === item.id} title={`${item.label} · ${item.key}`} onclick={() => chooseTool(item.id)}><Icon name={`tool-${item.id}`} size={17}/></button>{/if}
              {/each}
              <span class="pill-rule" aria-hidden="true"></span>
              <CanvasColorMenu label="Ink" bind:value={() => color, pickColor}/>
              <span class="pill-rule" aria-hidden="true"></span>
              <button class="pill-btn" aria-label={`Stroke size ${lineWidth}`} title="Stroke size" onclick={() => { const sizes = STROKE_SIZES[sizeKind(tool)]; lineWidth = sizes.find(size => size > lineWidth) ?? sizes[0]; }}><span class="stroke-dot" style:width={`${Math.min(lineWidth, 14) + 2}px`} style:height={`${Math.min(lineWidth, 14) + 2}px`}></span></button>
              <button class="pill-btn" aria-label="Pen only" aria-pressed={penOnly} title="Pen only: fingers pan and zoom" onclick={() => void setPreferences({ ui: { notes: { pen_only: !penOnly } } })}><Icon name="pen-only" size={17}/></button>
              <span class="pill-rule" aria-hidden="true"></span>
              <button class="pill-btn" aria-label="Undo" aria-keyshortcuts="Control+Z" title="Undo · Ctrl Z" disabled={!undoStack.length} onclick={() => applyUndo()}><Icon name="undo" size={16}/></button>
              <button class="pill-btn" aria-label="Redo" aria-keyshortcuts="Control+Y" title="Redo · Ctrl Y" disabled={!redoStack.length} onclick={() => applyUndo(true)}><Icon name="redo" size={16}/></button>
              {#snippet more(close)}
                <div class="pill-menu-tools">
                  {#each moreTools as item (item.id)}
                    <button aria-label={item.label} aria-keyshortcuts={item.key} aria-pressed={tool === item.id} title={`${item.label} · ${item.key}`} onclick={() => { chooseTool(item.id); close(); }}><Icon name={`tool-${item.id}`} size={16}/>{item.label}</button>
                  {/each}
                  <button aria-label="Ruler" aria-keyshortcuts="U" aria-pressed={!!ruler} title="Ruler · U" onclick={() => { toggleRuler(); close(); }}><Icon name="tool-ruler" size={16}/>Ruler</button>
                </div>
                {#if ["sticky","rect","ellipse"].includes(tool)}
                  <span class="eyebrow">Fill</span>
                  <CanvasColorMenu label="Fill" placement="inline" bind:value={fillColor}/>
                {/if}
                <hr />
                <label class="pill-range">{tool === "eraser" ? "Eraser" : "Stroke"}<span><input type="range" min="1" max="60" aria-label={tool === "eraser" ? "Eraser radius" : "Stroke width"} bind:value={lineWidth}/><output>{lineWidth}</output></span></label>
                <label class="pill-range">Text size<span><input type="number" min="8" max="120" bind:value={fontSize}/></span></label>
                <div class="pill-range">Paper<Select label="Paper" kind="list" options={PAPERS}
                  bind:value={() => paperPattern(doc), (next: string) => commit({...doc, background: next as CanvasDocument["background"]})} /></div>
                <label class="pill-range">Snap to grid<input type="checkbox" checked={doc.snap} onchange={(e) => commit({ ...doc, snap: e.currentTarget.checked })}/></label>
                <hr />
                <label class="pill-menu-item file-button">Add image or PDF…<input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" disabled={busy} onchange={(event) => { close(); void importReference(event); }} /></label>
                {#if copied}<button class="pill-menu-item" onclick={() => { close(); paste(); }}>Paste</button>{/if}
                <button class="pill-menu-item" onclick={() => { close(); layersOpen = true; }}>Layers…</button>
                <button class="pill-menu-item" aria-pressed={outline} onclick={() => { close(); outline = !outline; }}>Text outline</button>
              {/snippet}
            </CanvasPill>
          </div>
          {#if selected.length}<div class="selection-actions" role="group" aria-label="Selected element actions">
            <button class="icon-button" aria-label="Delete selection" title="Delete" onclick={deleteSelected}><Icon name="trash" size={15}/></button>
            <OverflowMenu items={selectionMenu} label="Selection actions" />
          </div>{/if}
          {#if (summarySelection && allowAi) || summary || outline}<div class="canvas-side">
            {#if summarySelection && allowAi}<section aria-label="Review selected-text AI request">
                <header><h3>Summarize this text</h3><button class="icon-button" aria-label="Close summary" onclick={() => (summarySelection = "")}><Icon name="close" size={13}/></button></header>
                <AIReview purpose="summarize" text={summarySelection} {demo} onresult={(draft) => { summary = draft; summarySelection = ""; }} />
              </section>{/if}
            {#if summary}<section aria-label="Summary">
                <header><h3>Summary</h3><button class="icon-button" aria-label="Dismiss summary" onclick={() => (summary = "")}><Icon name="close" size={13}/></button></header>
                <p class="summary">{summary}</p>
              </section>{/if}
            {#if outline}<section aria-label="Accessible editable text outline">
                <header><h3>Text</h3><button class="icon-button" aria-label="Close text outline" onclick={() => (outline = false)}><Icon name="close" size={13}/></button></header>
                {#each textElements.filter(element=>!pageFind||element.text?.toLocaleLowerCase().includes(pageFind.toLocaleLowerCase())) as element (element.id)}<article>
                    <div class="outline-row">
                      <label class="check"><input type="checkbox" checked={selected.includes(element.id)}
                          onchange={(e) => (selected = e.currentTarget.checked ? [...new Set([...selected, element.id])] : selected.filter((id) => id !== element.id))} />{element.kind === "sticky" ? "Sticky note" : "Text"}</label>
                      <button class="text-button" onclick={() => { selected = [element.id]; view = fit([element], width, height); scheduleView(); }}>Show</button>
                      <Select label="Tag" kind="list" options={TAGS} bind:value={() => element.tags?.[0] || "", (next: string) => setTag(element.id, next)} />
                    </div>
                    <textarea aria-label={`Edit ${element.kind} ${element.id.slice(0, 8)}`} rows="3" maxlength="20000" readonly={!editable(element, doc)} value={element.text ?? ""}
                      oninput={(e) => patchText(element.id, e.currentTarget.value)}></textarea>
                    {#if wikiQuery(element.text||"")!==null}
                      <div class="wiki-links">{#each pages.filter(page=>page.title.toLocaleLowerCase().includes((wikiQuery(element.text||"")||"").toLocaleLowerCase())).slice(0,6) as page (page.id)}
                        <button class="button" onclick={()=>patchText(element.id,(element.text||"").replace(/\[\[[^\]]*$/,`[[${page.title}]]`))}>{page.title}</button>
                      {/each}</div>
                    {/if}
                    <div class="wiki-links">{#each [...(element.text||"").matchAll(/\[\[([^\]]+)\]\]/g)] as match}<button class="text-button" onclick={()=>void resolveLink(match[1])}>{match[1]}</button>{/each}</div>
                  </article>{:else}<p class="muted">No text on this canvas.</p>{/each}
              </section>{/if}
          </div>{/if}
        </div>
      </div>
  </div>

  {#if penCheck}{#await import("./ink/PenCheck.svelte") then { default: PenCheck }}<PenCheck onclose={() => (penCheck = false)} />{/await}{/if}
  {#if historyOpen && pageId}<BlockHistory page={{type:"page",number:pageId}} title={title} onclose={()=>historyOpen=false}/>{/if}
  {#if connectionsOpen && pageId}
    <EditDrawer title="Connections" autofocus={false} onclose={() => (connectionsOpen = false)}>
      <NoteReferences {pageId} text={`${title}\n${textElements.map(e=>e.text||"").join("\n")}\n${outlineText}`} onopen={id=>void openPage(id)} onlink={noteMode === "canvas" ? linkMention : undefined}/>
      {#if originals.length}
        <section aria-label="Imported from"><h3 class="eyebrow">Imported from</h3>
          {#each originals as original (original.id)}<p><a href={`/api/documents/originals/${original.id}`} download onclick={followApiLink}>{original.name}</a></p>{/each}
        </section>
      {/if}
    </EditDrawer>
  {/if}
  {#if layersOpen}
    <EditDrawer title="Layers" onclose={() => (layersOpen = false)}>
      <div>
        {#each doc.layers as layer, i (layer.id)}<div class="layer-row">
            <input type="radio" name={`${pane.id}-notes-layer`} aria-label={`Draw on ${layer.name}`} title="Draw on this layer" checked={layerId === layer.id} onchange={() => (layerId = layer.id)} />
            <input aria-label="Layer name" maxlength="100" value={layer.name} onchange={(e) => patchLayer(layer.id, { name: e.currentTarget.value })} />
            <label class="check"><input type="checkbox" checked={layer.visible} onchange={(e) => patchLayer(layer.id, { visible: e.currentTarget.checked })} />Show</label>
            <label class="check"><input type="checkbox" checked={layer.locked} onchange={(e) => patchLayer(layer.id, { locked: e.currentTarget.checked })} />Lock</label>
            {#if doc.layers.length > 1}<OverflowMenu label={`Order of ${layer.name}`} items={[{ label: "Move down", disabled: i === 0, onselect: () => reorderLayer(layer.id, -1) }, { label: "Move up", disabled: i === doc.layers.length - 1, onselect: () => reorderLayer(layer.id, 1) }]} />{/if}
          </div>{/each}
      </div>
      <form class="drawer-row" onsubmit={(e) => {
          e.preventDefault();
          if (doc.layers.length >= 32) return;
          const id = uid();
          commit({ ...doc, layers: [...doc.layers, { id, name: newLayer || "New layer", visible: true, locked: false }] });
          layerId = id;
          newLayer = "";
        }}>
        <input aria-label="New layer name" placeholder="New layer" maxlength="100" bind:value={newLayer} />
        <button class="button" disabled={doc.layers.length >= 32}>Add layer</button>
      </form>
    </EditDrawer>
  {/if}
</section>

<style>
  .notes-workspace { display: flex; flex-direction: column; min-width: 0; height: 100%; min-height: 0; }
  .note-main { position: relative; display: flex; flex: 1; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; }
  .notices { flex: none; }
  .notices > * { margin: 8px 12px 0; }
  .error-banner > span { flex: 1; }
  .editor-shell { display: flex; flex: 1; flex-direction: column; min-height: 0; }
  .writing-view, .map-stage { flex: 1; min-height: 0; }
  .map-stage { display: flex; flex-direction: column; overflow: hidden; }
  .map-stage > :global(*) { flex: 1; min-height: 0; }
  :is(.editor-shell, .writing-view, .canvas-panel)[hidden] { display: none; }

  .modes { display: flex; gap: 2px; }
  .find { position: absolute; top: 12px; right: 12px; z-index: 5; display: flex; align-items: center; gap: 6px; padding: 5px 6px 5px 12px; border: 1px solid var(--hairline); border-radius: min(10px, var(--r-panel)); background: var(--solid-panel); color: var(--muted); }
  :global(:root body) .notes-workspace .find input { width: 190px; padding: 0; border: 0; background: none; }
  .find input:focus-visible { outline: none; }
  .edited { display: block; margin-bottom: 20px; color: var(--subtle); font-size: 13px; line-height: 1.4; text-align: center; }
  .page-title { margin: 0; line-height: 0; }
  /* Outranks the shared field: the title is text, not a box. */
  :global(:root body) .page-title .title-input {
    display: block;
    width: 100%;
    min-height: 0;
    padding: 0;
    overflow: hidden;
    border: 0;
    border-radius: 0;
    background: none;
    resize: none;
    field-sizing: content;
    font: 680 34px / 1.2 var(--font-ui);
    letter-spacing: -0.022em;
  }
  .title-input:focus-visible { outline: none; box-shadow: none; }
  .page-title + :global(.class-picker) { margin: 10px 0 16px; }

  /* The pane's edge is drawn under the page, so what is filled stops short of it. */
  /* Canvas: one infinite surface to every edge; its controls stand on it, hairlined. */
  .canvas-panel { position: relative; display: flex; flex: 1; flex-direction: column; min-height: 0; }
  .canvas-stage { position: relative; flex: 1; min-width: 0; min-height: 0; overflow: hidden; background: var(--solid-void); }
  .canvas-stage > :global(canvas) { position: absolute; inset: 0; display: block; width: 100%; height: 100%; touch-action: none; cursor: crosshair; outline-offset: -3px; }
  .canvas-stage.hovering > :global(canvas) { cursor: none; }
  .canvas-stage :is(.wet, .marks) { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .marks { fill: none; stroke: var(--accent); }
  .marks rect { stroke-width: 1.5; }
  /* The resize handle: an accent dot ringed in the paper's colour. */
  .marks circle { fill: var(--accent); stroke: var(--solid-void); stroke-width: 1.5; }
  .marks polyline { stroke-dasharray: 5 4; }
  /* What the pen comes down with: the nib in its ink, or a ring the size of the eraser. */
  .ink-cursor { position: absolute; top: 0; left: 0; translate: -50% -50%; border: 1px solid color-mix(in srgb, var(--ink) 75%, transparent); border-radius: 50%; pointer-events: none; }
  .ink-cursor.nib { border: 0; background: var(--nib); }
  .stroke-dot { display: block; border-radius: 50%; background: currentColor; }
  .file-button { position: relative; overflow: hidden; }
  .file-button input { position: absolute; inset: 0; width: 100%; opacity: 0; cursor: pointer; }
  :global(.pill-menu) hr { width: calc(100% - 16px); margin: 2px 8px; border: 0; border-top: 1px solid var(--hairline); }
  .pill-range :global(.select-trigger) { min-width: 110px; }
  .zoom-stack, .selection-actions, .canvas-side { position: absolute; z-index: 3; border: 1px solid var(--hairline); border-radius: min(10px, var(--r-panel)); background: var(--solid-panel); }
  .zoom-stack { top: 12px; right: 12px; display: grid; gap: 1px; padding: 4px; }
  .zoom-stack .icon-button { width: 38px; }
  .zoom-level { font: 500 var(--fs-chrome) / 1 var(--font-ui); font-variant-numeric: tabular-nums; }
  .selection-actions { top: 12px; left: 50%; display: flex; gap: 2px; padding: 4px; translate: -50% 0; }
  .canvas-side { top: 12px; bottom: 76px; left: 12px; z-index: 4; width: min(320px, calc(100% - 24px)); overflow: auto; }
  .canvas-side > section { padding: 10px 14px 14px; }
  .canvas-side > section + section { border-top: 1px solid var(--hairline); }
  .canvas-side header { display: flex; align-items: center; justify-content: space-between; margin-right: -6px; }
  .canvas-side h3 { margin: 0; }
  .canvas-side article { display: grid; gap: 8px; padding: 12px 0; border-top: 1px solid var(--hairline); }
  .canvas-side textarea { width: 100%; resize: vertical; }
  .outline-row { display: flex; align-items: center; gap: 10px; }
  .outline-row .check { flex: 1; }
  .wiki-links { display: flex; flex-wrap: wrap; gap: 4px 10px; }
  .wiki-links:empty { display: none; }
  .summary { margin: 0; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; }

  /* Full-screen canvas: it covers the window, and the strip slides in when the pointer or the keyboard reaches the top edge. */
  .immersive { position: fixed; inset: 0; z-index: 60; background: var(--solid-void); }
  .canvas-strip {
    position: absolute; inset: 0 0 auto; z-index: 8;
    display: flex; align-items: center; gap: 6px; height: 48px; padding: 0 12px;
    border-bottom: 1px solid var(--hairline);
    background: var(--solid-panel);
    transform: translateY(-100%); opacity: 0;
    transition: transform var(--motion-ms, 160ms) var(--motion-ease, ease-out), opacity var(--motion-ms, 160ms) var(--motion-ease, ease-out);
  }
  .chrome-shown > .canvas-strip, .canvas-strip:focus-within { transform: none; opacity: 1; }
  .strip-pages { display: flex; flex: 1; gap: 2px; min-width: 0; overflow-x: auto; scrollbar-width: none; }
  .strip-pages button { flex: none; max-width: 200px; height: var(--control-h); padding: 0 11px; overflow: hidden; border-radius: var(--r-control); background: none; color: var(--muted); font: 500 var(--fs-control) / 1.4 var(--font-ui); text-overflow: ellipsis; white-space: nowrap; }
  .strip-pages button:is(:hover, [aria-current="page"]) { color: var(--ink); }
  .chrome-handle { position: absolute; top: 0; left: 50%; z-index: 7; display: grid; place-items: center; width: 64px; height: 14px; padding: 0; translate: -50% 0; background: none; }
  .chrome-handle span { width: 32px; height: 2px; background: var(--subtle); }
  .chrome-handle:is(:hover, :focus-visible) span { background: var(--accent); }
  .chrome-shown > .chrome-handle { opacity: 0; }
  .immersive .notices { position: absolute; top: 56px; left: 50%; z-index: 9; width: min(560px, calc(100% - 24px)); translate: -50% 0; background: var(--solid-panel); }
  .immersive :is(.zoom-stack, .selection-actions) { top: 20px; transition: transform var(--motion-ms, 160ms) var(--motion-ease, ease-out); }
  /* The strip slides over the top: what stands there steps down out of its way. */
  .immersive:is(.chrome-shown, :has(> .canvas-strip:focus-within)) :is(.zoom-stack, .selection-actions) { transform: translateY(44px); }

  .check { display: flex; align-items: center; gap: 8px; }
  .drawer-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  .drawer-row > input { flex: 1; min-width: 0; }
  .layer-row { display: flex; align-items: center; gap: 10px; min-height: 46px; border-bottom: 1px solid var(--hairline); }
  .layer-row > input:not([type="radio"]) { flex: 1; min-width: 0; }

  @media (max-width: 760px) {
    :global(:root body) .page-title .title-input { font-size: 28px; }
    .strip-pages { display: none; }
    .canvas-strip { justify-content: flex-end; }
  }
</style>
